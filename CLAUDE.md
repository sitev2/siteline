# SITELINE — notes for Claude

SITELINE is a browser 2v2 tactical shooter (wingman bomb defusal), published with
GitHub Pages at https://sitev2.github.io/siteline/. The owner is not a developer:
explain changes in plain language and keep instructions click-by-click.
The owner asked for finished, tested pull requests to be **merged automatically** (no need to ask first).
Still say what changed and anything they must do themselves (e.g. re-run `supabase.sql`, update the home server).

## Layout — keep it flat
Every website file sits at the repo root (no folders). `index.html` loads them by
bare name (`main.js`, `style.css`, `three.module.js`…), so new files go in the root too.
The only folders are `server/` (the optional home game server) and `.github/` (the automatic checks, see **Testing**).

- `index.html`, `style.css` — page, menus, HUD, touch controls. A small script at the top of `index.html` loads `style.css`, `main.js`
  and every game module with `?v=<page publish time>` (`document.lastModified`, import map), so an update never mixes new and saved
  old files (that crashed to a black screen). **Add every new game .js file to its lists**: `home` (what `main.js` imports at its top; the menu
  waits for these) or `rest` (everything else, in the order it is fetched). The same script fills the small "Version 1.0 · 2026.11.22" line at the bottom of the home page (`#version`, owner's request). The number is `NUMBER` in that script: **raise it with every update you merge** (1.0 → 1.1 → …; owner asked for numbered versions); the date is the publish time, automatic.
- UI style system (UI revamp; owner: one consistent look, "slick like before but updated", NOT soft / glassy / glowing):
  `ui.css` (loaded after `style.css`, link in `index.html`) = 1. tokens `--ui-*` (colours, rarity `--ui-r-common…mythic`, fonts,
  sizes, spacing, radii, `--ui-cut` clipped corner, `--ui-tap` 44 px), 2. shared pieces `.ui-*` for NEW screens (shop, cases,
  skins, trading, new modes): `.ui-panel`, `.ui-card(.selected)`, `.ui-item[data-rarity]` (+ `.ui-item-pic`), `.ui-badge(.accent/
  .good/.warn/.bad)`, `.ui-chip`, `.ui-price` (coin + number), `.ui-money`, `.ui-stat`, `.ui-seg` + `.ui-seg-btn`, `.ui-list`,
  `.ui-progress > i`, `.ui-skeleton`, `.ui-icon-btn`, `.ui-row/.ui-stack/.ui-grid(--min)/.ui-head/.ui-divider`, `.ui-empty` —
  together with the usual `.primary/.secondary/.ghost/.danger/.link`, `.field`, `.check`, `.panel`, `.overlay`, `.tabs`; they work in
  both styles and follow the theme colour; `?uikit` shows them all (`showUiKit()` in uitheme.js). 3. the new style:
  every rule under `:where(html[data-ui="modern"])` (zero specificity, so style.css's state rules still win): sharp 3–8 px corners,
  flat colours, hairlines, the grid backdrop, caps Chakra Petch labels, clipped-corner main buttons, underlined tabs, square tick
  boxes. Colours / borders / type only, never what is shown or how anything plays. The ORIGINAL style (`data-ui="classic"`) is
  style.css alone, pixel-for-pixel as before (keep it that way; new `.ui-mi` icons are hidden there).
  `uitheme.js`: `UI_STYLES` (modern "New style" / classic "Original style"), `UI_THEMES` (ember = the old orange, azure, jade, violet,
  crimson, rose, cyan, gold, silver) + a custom colour, `UI_DEFAULTS`, `uiCfg`, `themeVars` (→ `--accent`, `--accent-rgb`, `--accent-2`,
  `--accent-ink` (black or white text on it), `--glow-2-rgb`; only in the new style), `applyUi` (sets `<html data-ui>` + the colours,
  saves them in localStorage `siteline-ui` so the inline script at the top of `index.html` paints them before anything loads),
  `bindAppearance` (Settings → Appearance tab `#ui-appearance`: style, swatches, own colour, preview, "Back to the default look").
  Saved per player: `settings.ui` = `{ style, theme, custom }`, in `SYNCED` (synced to the account like the other settings).
  Home screen (new style), laid out like an app (owner: "its own button, not straight text", "like it would be on a real app"):
  Account / Friends / Settings are a top bar in the top-right corner (CSS `position: fixed` out of `.menu-links`, so the original
  style's DOM order is untouched): Account shows `.ui-ms` (your username or "Log in", set next to `.ui-ml` in main.js; icon only
  under 480 px), Friends shows a badge from `data-n` (requests + new messages, set in friends.js `updateBadge`, full words in
  `title`), Settings a gear. Drone leaderboard, Admin and (only when the connection fails) Connection check stay under the
  server status as equal buttons.
  Use `var(--accent)` / `rgba(var(--accent-rgb), a)` for highlights, never a fixed orange. Menu buttons with icons:
  `<i data-icon="…" class="ui-mi"></i><span class="ui-ml">words</span>` (code that changes the words writes to `.ui-ml`).
- `update.js` — the game updates itself (owner's request, v12.3: "make it so that the game autoupdates when in lobby"). `initAutoUpdate`
  (from `startAutoUpdate()` at the end of `init()` in main.js) reads the published page (`<page>?vcheck=<time>`, `cache: 'no-store'`)
  20 s after opening, then every 2 min while the page shows (and when it shows again), and takes its version from the line
  `var NUMBER = '…';` in `index.html` (keep that form; the inline script also sets `window.SITELINE_NUMBER`). Only a HIGHER number
  counts. Where it may update is `updateSpot()` in main.js: the home screen (`menu`, no room) or a room lobby as a guest (game-server
  rooms, direct-room guests: `{ kind: 'room', code }`); a match / practice (`wait`, silent), hosting a direct room (`wait`, 'host':
  one toast, a reload would close the room) and anything else open (other menu screens, loading, pause, results, case opening,
  invite pop-up) wait; a key in the last 15 s puts it off. Then a toast counts down 5 s and it reloads to `?upd=<version>` (a fresh
  copy past every cache; the files follow with the new page's `?v=`); `app.updating` makes `beforeunload` skip `cleanup()`, so no
  `bye`: the seat is held 35 s and the new page joins `app.code` again with the same name (`joinRoom` in server/server.mjs drops the
  held namesake seat, and a held seat that LED the room hands the lead to the new seat without a "you are now the leader" toast).
  sessionStorage `siteline-update` = `{ to, n, t, room }`: the new page says "Updated to version X", rejoins if the reload took
  < 90 s, and takes `?upd` out of the address; a reload that brings the old page again is tried at most 3 times in 15 min (no loop).
  `node check_update.mjs` (pretend page and clock), `node check_update_room.mjs` (the real server.mjs with a pretend `ws`).
- `patchnotes.js` — the "Patch notes" panel at the top left of the home screen (owner's request, v6.7: "put inside every update you've done
  so far"): `PATCH_NOTES` (newest first: `{ v, date, items }`; entries from before version numbers have no `v`), `renderPatchNotes(el)` into
  `#patch-notes` (from `init()` in main.js). Open on screens ≥ 1200 px wide (closing it is remembered: localStorage `siteline-patch-open`),
  a fold-out button on smaller ones. **Add an entry at the TOP with every update you merge** (same number as `NUMBER`), in plain words for
  players. Never mention the secret spoon or test-account-only things by more than "experimental, test account only".
  Detailed patch notes (owner's request, v7.5; **for everyone since v7.6**, owner: "make the detailed patch notes for everyone"):
  `PATCH_DETAIL_OPEN = true` in `main.js` (set it to false to limit it to `PATCH_DETAIL_ACCOUNTS` again: `yikes`, `test123`, any capitals),
  so every player, logged in or not, gets a "Detailed patch notes" switch at the top of the list (`setPatchDetail(allowed)` from `hideBackrooms()`, so it follows login /
  logout; the choice is kept in localStorage `siteline-patch-detail`). Switched on, each entry shows its longer description from
  `patchdetails.js` (`PATCH_DETAILS`, keyed by version, or by date for entries without one; loaded with a dynamic import only then).
  **Add a detailed entry there too with every update** (a few lines on what changed and how it works, numbers welcome), same rules:
  plain words, no emojis, no spoon, test-only things only as "experimental, test account only" (never name the test account).
- `loader.js` — the game opens in parts (v14.2; before, the menu waited for all ~140 files: 12 s on a slow phone line, now under 2).
  `main.js` imports at its top ONLY what the home screen needs (the `home` list, < 200 kB zipped: `check_files.mjs` fails above that or if a
  file is in the wrong list). Everything else is a part in `setParts({…})` at the top of main.js: `menus` (maps, courses, rules, audio, shop,
  leaderboard, admin: what the Practice menu, lobby and results list), `server` (match rules for games hosted on this device), and one per kind
  of game (`game`, `drone`, `dr`, `hd`, `kd`, `bg`, `es`, `hx`, `tutorial`; `GAME_PART`). Their names are plain `let`s, empty until the part is
  here: `await ready('menus')` before opening anything that uses them (host, join, practice and the menu buttons do; it shows the loading box,
  Cancel works), and `beginGame` waits for the game's own part (messages queue in `app.starting`). `loadRest` then fetches all the other files
  quietly (`modulepreload`; Safari before 17: imports them one by one), so an update published meanwhile can't mix versions and a mode starts
  at once, even offline. **A new mode = a new part**; small constants the home screen needs from a mode go in `menudata.js` (imports nothing).
  A part that fails: tried again once, then a message, or (internet fine, file stuck) the page opens itself again, once a minute at most.
  A connection that drops while the page OPENS (v14.6; before, one lost file of `home` left a menu whose buttons were dead): the first script in `index.html` hears the failed `main.js` /
  style sheet, waits until the website answers (`?vcheck=`) and reloads, ≤ 3 times in 2 min (sessionStorage `siteline-boot`), then `#boot-note` with "Try again" (also after 20 s of nothing);
  main.js calls `SITELINE_BOOTED()` once the menu works. `loadRest` fetches lost files again after `WAITS`. `node check_page.mjs blip opening openingold` checks all of it.
  Sound arrives with `menus`: `initAudio()` in main.js remembers it was asked for, `unlockAudio` retries on every tap until it really runs.
  `minimap.js` = the map pictures (radar, lobby cards). `shop.js` brings in three.js only when the Skins screen opens (`needPics`).
- `main.js` — menus, lobby, hosting/joining, starting games
- `game.js` — 3D client: movement, shooting, effects, HUD updates
- `server.js` — match rules (rounds, halftime swap, bomb, damage, hit checks). Runs in the
  host's browser AND on the home server. `Server.receive` drops any message with an impossibly big number in it (`scrambled`, v14.3:
  rounded for the snapshot it became "not a number" on the other screens)
- `net.js` — connections: PeerJS peer-to-peer (direct rooms: practice invites, or a room made when no game server answers) and
  WebSocket server mode. NO relay: the owner removed Metered (Nov 2026, "I use the cloud server"): no TURN, no `turnApp` /
  `turnApiKey` / `?relay`, no `/turn` on the server; direct rooms use STUN only (`CONFIG.iceServers`), and a join is one try of 20 s.
  On strict networks direct rooms may fail; games on the game server still work. Errors stay on the menu (`#net-error`).
  Short drops (v8.8, owner: an iPad locked for a few seconds was kicked): `server/server.mjs` keeps a dropped player's seat
  `RESUME_GRACE` 35 s (`room.held`: everything the game sends them is kept, max 8 MB) and their page's `ServerNet` reconnects by
  itself (`{t:'resume', code, id, key}`, key from the `room` message; tries for 30 s; also when the page shows again after ≥ 4 s
  hidden) and gets the kept messages in order, so `server.js` never sees them leave.
  Direct P2P rooms have it too (owner's request) while the host stays: `HostNet` gives each player a seat key (`{t:'session', id,
  key}`, eaten by `ClientNet`, never reaches the game), keeps every message to them for `KEEP_MS` 40 s (all of it, max 8 MB, while
  the seat is held `RESUME_GRACE` 35 s: a dead WebRTC link can look open for ~30 s) and only calls `onLeave` when the time is up;
  `ClientNet` reconnects with a fresh Peer (`{t:'resume', id, key, got}`, got = messages it had; tries for 30 s) when the link
  closes, is ICE-'disconnected' 4 s (host: 6 s), or nothing arrives within 3 s of the page showing after ≥ 4 s hidden; the host
  replays from `got` (`{t:'resumed'}` first, `{t:'noresume'}` = refused). Leaving on purpose sends `{t:'bye'}`: no seat kept.
  Held seats count toward the room size. `node check_p2p.mjs` (pretend PeerJS + clock).
  No doubles (v10.5, owner: "multiple of the same player after they leave and rejoin"): `ServerNet.destroy` now sends `{t:'bye'}`
  too (server.mjs drops the seat at once; before, leaving on purpose held it 35 s and rejoining added a second copy), and a join
  whose name (`cleanName`, exported from server.js, any capitals) matches a HELD seat drops that seat first (server.mjs `joinRoom`,
  keeping the room open; `HostNet` hello via `seat.name`). Only held seats: a live player is never replaced by a namesake.
- Game servers: `CONFIG.servers` = [{ name, url }] best first (owner's plan: home PC first, Render as backup); `?server=wss://…` uses only
  that one. Host picks the first that answers (4 s check), else waits up to 90 s for one to wake (free Render sleeps), else makes a
  direct P2P room. Server room codes are 6 chars with the server's list position in front ("1ABCDE" = first server, `roomRoute()` in
  `main.js`); P2P codes stay 5. The menu row `#server-wake` shows which server is ready. Empty list + no `?server` = P2P only, as before.
- **Open games** (v14.5; the owner said "you choose what to improve next"): the home screen's `#btn-open` (badge `#open-n`) → `#opengames` screen = rooms on the
  game servers anyone may join. `opengames.js` (in the `home` list): asks every server that is up for `GET /rooms` (`server/server.mjs` `openRooms()`: code, leader's name,
  mode, `what` = map / level / board game, n, max, on; nobody else's name, no ids), every 20 s on the home screen, 5 s with the list open, not after 10 min with no input;
  `describeRoom()` in main.js words a row. ROOMS START CLOSED; only the leader opens one: `{t:'openRoom', on}` (server.js, any mode, lobby or in a game) → `settings.open`
  (lobby `#lobby-openbox`, pause menu `#pause-openbox`, or "Open a game" = `create` with `open: true`). Direct rooms can't be open. Never list a room by default.
  Told in Practice (v14.6): somebody playing Practice alone (`playingAlone()`: no tutorial, no friend in it) gets one toast per room that is waiting (`waiting()`), and `#btn-pause-open` in the
  pause menu joins it after asking the server again (`stillOpen`); Settings → General `#set-opentell` (`settings.openTell`, synced).
  Removing a player: `{t:'kick', id}` (leader only; `Server.kick` → `{t:'kicked'}` to them → `onKick`: server.mjs `kickPlayer` / `HostNet.kick`); `removeButton()` in main.js
  (lobby lists, pause menu "Players" `#pause-room`), asks "Sure?" first. The room remembers the removed DEVICE (`deviceId()` in net.js, a random number in localStorage
  `siteline-dev`, sent with create / join / hello), also used so a namesake on another device never gets a held seat. Game servers from before v14.5 send no `settings.open`: the
  switch and the buttons stay hidden. `node check_open.mjs` (~3 s, the real server.mjs with a pretend `ws`, every mode), `check_p2p.mjs` for direct rooms.
- **Warm up while you wait** (v15.0; owner said yes to it): the lobby's `#btn-warm` (every mode, host and guests) = the practice range on this device while you stay in the room.
  main.js `startWarm()`: `app.warm = { server, back }` is a second, local `Server` next to the room's connection; its messages go to `deliverWarm`, the `Game` gets its own `transport` and
  id 'host'; the room's messages keep going through `deliver()` (roster → the pause menu's player list, never to the range). `app.mode` stays the room's ('client' / 'host'), so
  **code that means "in the room's own game" must check `!app.warm`** besides `app.game`. Ways out: the match starts (`deliver` 'start' → `stopWarm()`), a host who was alone gets
  company (`someoneJoined`, 5 s, not if they are gone again), the pause menu's "Back to the lobby" (`warmToLobby`), leaving / kicked / lost (`cleanup`). Friends still see "In a lobby".
  Nothing in server.js: works with every game server and in direct rooms. No bots ever join the room. `node check_page.mjs warmup warmguest` plays all of it in a browser against the
  real server/server.mjs (`realServer()`, `friend(code, name)` in check_page.mjs: use them for other lobby checks too).
- **Replays and highlights** (v15.1; owner: "add replays and highlights for after a match"): 2v2 and deathmatch, online and against bots (`recordable()`; not the range, tutorial, warm-up
  or other modes). Results screen `#over-replay` (`#btn-reel` "Highlights", `#btn-replay` "Full replay"), home screen `#btn-last`, lobby `#btn-last-lobby`. Every player's own screen records
  the messages it gets anyway: **nothing in server.js, nothing sent or saved**; `app.tape` = the last finished match, in memory only (~4 MB for 15 min).
  - `replay.js` (no three.js): `Recorder` (`message(m, now)`, `sent(m, now)` = my own shots, which the host never sends back; `finish(over)`), `Recording` (`at(t)`, `msg(i)` = the snapshot as the
    host sent it, `pose(id, t)` = smooth between snapshots, `events`, `rounds`). A new message type that changes what is seen goes in its `EVENTS`. `finish` smooths out internet hiccups and, for a
    deathmatch (over on the winning kill itself), adds `TAIL` 1.5 s of standing still. `findHighlights` = points per moment (`REEL` = the numbers), best one last, your own best always in it, never a
    word about the spoon; `reelTrack` / `fullTrack` = which pieces of tape in which order (`Track`), `marksOf` = the timeline's marks. Every highlight ends with a cut `again` = its last kill once
    more, with `hold` = the tape stands still at the shot (`timeIn`, `holding`) while the timeline and the camera go on; other cameras than the director skip these cuts.
    `finish` puts every shot at least 1 ms before the kill it made (v15.5): where the clock counts whole milliseconds (iPad, iPhone, Firefox) or after a hiccup both got the same time, and the
    victim was gone while time stood still.
  - `replaycam.js` `Cameras` (owner: "not just first person, other places too, like above or idk, make it look really cool"): `CAMS` = auto "Director" (the default) / eyes / follow / top / film "TV cameras"
    / free. `choose()` picks the camera once a picture (the director: highlights = `intro` flying down into their head → eyes → `kill`; whole match = eyes round every shot, kill, plant (`between`), else
    above / TV / behind), `view()` says where it is (null = exactly their eyes). `plan()` = how a kill is shown: along with the bullet on the shot's real line, round both when under 6.5 m, a TV camera when
    something was in between. Everything is looked for with rays (`pull`, `sees`, `look`; `glide` = it stays put when a wall is suddenly in between, v15.5; so `plan()` walks the way round (`round()`) first and takes one that isn't cut short, or it stood still all through the standstill, v16.4), so the camera isn't in a wall and the player isn't hidden: measure that after a change (every kill of a match on
    every map, `g.loop` without drawing, like `window.__undrawn` in check_page.mjs), pictures alone don't show it. `body.rp-film` = no radar / health, `body.rp-clean` = black bars, nothing but the picture.
  - `replaymarks.js` `Marks` (v15.2; owner, after seeing a video of it: "make it so you can distinguish the player"): a line round everybody in their team's colour, white and thicker round the watched one
    (each part of the body once more, `hull()`, from its inside and drawn 25 cm behind itself; hangs on the model's `rag` parts, so a ragdoll keeps it; never through walls), and names as page elements in
    `#rp-tags` (`.star` = the watched one's plate with an arrow, "You" if it is you; `.hit` = whom the instant replay is about, with a skull once the bullet has arrived; `.far` = behind something).
    Through somebody's eyes: only the lines, and the names they saw. On / off: `#rp-names` in the list of cameras, N; localStorage `siteline-rp-marks`. Replays only, never in a match.
  - `replayplay.js`: `ReplayGame extends Game` = the match through the game's own spectating view, nobody at the controls. Hooks in game.js for it: `makeInput`, `now()` (every time that belongs to
    the match: use it, not `performance.now()`), `pace(dt)`, `freeCamera(dt)`, `hudTarget()`; `ragdolls.between` = bodies move between physics steps (slow motion). `seek(p)` puts everything back as it was at
    any place (players, doors, dropped guns, bodies, score). Something new in a 2v2 / deathmatch that lasts longer than a moment must be put back there too. `Replay` = the buttons (`#replay`, `rp-*`,
    `body.replay-mode`, `rp-idle` = buttons away after 3 s), keys, touch, controller (padnav.js + `pads()`).
  - main.js: `record(msg)` at the top of `deliver` (its errors never stop a match), `recordSent`, `openReplay(kind)`, `closeReplay(back)`. `app.replay` is set and `app.game` is null while watching (one 3D
    picture at a time: the finished game ends first). `start` closes it and the match begins; `lobby` waits behind it (`app.replayFrom`).
  - `node check_replay.mjs [seed]` (~8 s, real bot games, and the camera on 6000 made-up kills), `node check_page.mjs replay replaydm replaylobby` (jumping about against the tape, every camera, the instant replays, every button on nine screen sizes, all the ways out).
- `netlog.js` — connection log: every host/join/server attempt saves its steps (matchmaking, ICE states, routes
  offered/tried from getStats, errors, drops, page hidden/offline) in localStorage (last 20). Copy via the error box
  (“Copy details”) or Connection check (“Copy everything”). Practice invite rooms only log when a friend connects.
- `nettest.js` — Menu → Connection check (the menu button `#btn-nettest` only shows when something is wrong — offline, the server row
  'failed', or `#net-error` up; `watchNetTestButton()` in main.js; owner: "keep it only if the internet fails"; the error box's
  "Check this Wi-Fi" opens it too): tests the game server(s) (status page, up to a minute: Render may be asleep), matchmaking
  (PeerJS) and direct UDP; plain-language verdict + Copy results (for school/work Wi-Fi problems)
- `world.js` (multi-level map model, collision, wall-bang penetration; `blocked` also refuses a step up that leaves no head room — v6.9, players got wedged between Green Hills' stairs and the floor above), `maps.js` (map
  build scripts), `mapview.js` (3D scene; a wall's top/underside is hidden only by a VISIBLE wall touching it — invisible '_' spans and
  props don't count, they left see-through strips, e.g. Flame's upstairs floor edge under the '_rail'; v16.5: a piece wholly inside another one isn't drawn (`within` in `meshSpans`: a floor's edge inside its railing, two walls crossing in a corner), or both lie in the same place and flicker; `node check_flicker.mjs` (~2 s) looks for that and for holes on every map), `mapdeco.js` (visual-only dressing read from the span grid: wall caps, windows/doors, lamps, pipes, decals, distant scenery — no collision), `houses.js` (village houses: tiled roofs, windows, shutters, balconies, church/tower/inn details), `models.js` (characters with arm IK + gun models with moving parts, all built in code), `textures.js`, `audio.js` (all sound, recorded or made in code: 3D positional, per-map reverb, wall muffling, layered gunshots, surface footsteps (per-map loudness: `STEP_VOLUME` in `game.js` → `setStepVolume`; outpost and flame 0.6 = 40 % quieter, owner's request, landings too), reload/bolt/pump sequences timed to `anim.js`, ambience; `__test` renders buffers for checks),
  `input.js` (keyboard/mouse + touch; where a browser refuses pointer lock — some embedded browsers/webviews refuse every
  `requestPointerLock` — `lockUnavailable` turns on "drag to look": hold the RIGHT button and move the mouse, left still fires,
  the lock is still asked for on each click; `onLockError` → `hud.lockHint` toast once a session), `hud.js`, `weapons.js` (weapon stats)
- `config.js` — network settings and match RULES (2v2 wingman: first to 9, sides swap after round 8, 8–8 draw,
  1:55 rounds, 20 s buy time, bomb/defuse timers, blast size). After a plant, the round ends at once for the attackers
  when every defender is dead (no waiting for the explosion). The bomb preview has no text: the part of the health bar the
  blast would take is striped (`#hp-ghost`), and the bar glows red if it would kill you.
- `buy.js` — buy menu UI. Weapon stats, prices, money rules, spray patterns and armour maths live in `weapons.js`
- Spray patterns (v9.2, owner's request): every automatic gun has its own hand-shaped table `spray` in `weapons.js` (cumulative [right, up]
  in milliradians per bullet; our own CS2-style shapes: AK-47 climbs ~10 bullets then left then right, M4s climb less, SMGs small and
  jittery); `makePattern()` (climb + sine wobble) is only the fallback for an auto gun without a table. `reset: [wait, rate]` per gun =
  seconds after the last bullet before the spray comes down, and bullets a second it comes down at (`recoilRecover`, used by game.js for
  you and for spectated players' `sprayIdx`). An auto gun's first bullet with the spray reset goes exactly on the crosshair when standing
  still (`Game.standingStill`). Spectating: the camera shows half the watched player's pattern, and their "follow recoil" crosshair follows it.
- `check_weapons.mjs` (v9.3, weapons polish 2/3) — `node check_weapons.mjs`: shots / time to kill per gun at 10 m and 30 m (body / head, bare / Kevlar + helmet) with the real
  `rawDamage` + `applyArmor`, damage per hit and money, movement spread, tagging, and the musts (AK-47 + Deagle one-tap helmets out to 40 m,
  AWP one body shot through Kevlar, SSG 08 headshots, nothing else one-taps a helmet; exit code 1 if one fails). `--plain` = the kill table only.
  Tagging (getting shot slows you, `me.tag` in game.js) is `TAGGING` / `tagAmount(dmg)` in `weapons.js`: up to 45 % slower, scaled by the hit's damage (full from 30), gone in 0.5 s.
- Gun sounds, hits and impacts made in code (v9.5, weapons polish 3/3; all in `audio.js`; since v15.4 heard only when a recording isn't there): each gun has its own voice in `VOICE` (keyed by gun id:
  `crack` N-wave + hiss, `body` resonant noise bands, `blast`, `boom`, `mech` ringing metal partials + `clicks`, `tail` with far `slaps`,
  `grit` = drive), built by `gunBuffer`; `matchLoud` scales each shot so its first 0.35 s is exactly as loud as the old shots per kind
  (`LOUD`: pistol 0.295, smg 0.32, rifle 0.38, shotgun 0.448, sniper 0.487, silenced 0.117) — keep it, so footsteps stay audible.
  `weapons.js` `sound.gain` is still the playing volume; its freq / decay / thump are no longer used by the sound. Hits: the host's
  `hit` / `hurt` messages carry `helm` (a headshot the helmet took, `t.helm` in `Server` shooting) → `playHit(head, helm)` /
  `playKill(head, helm)`: 'hitBody' (dull thwack), 'hitHead' (bare: dry crack + crunch), 'hitHelmet' (steel ring), 'killHead' /
  'killHelmet'; `playHurt(part, helm)` adds a muffled ring when your helmet stops one. Impacts: `Game.impactSurface(x, y, z)` (stone /
  metal / wood / water / dirt / snow / null, from the span at the point: theme mats like `surfaceAt`, props, '_' names by keyword, the
  map's ground) → `Game.impactFx(x, y, z, normal, { own, sound })`: puffs + `addChips` (Points, chips / splinters / droplets) +
  `addSparks` (additive streaks + glowing heads) updated in `updateDebris`, and `sfx.playImpact(surface, pos)` (`IMPACT` in audio.js,
  12 % ricochet whine off stone / metal; at most 3 per 60 ms, within 32 m). `__test.gun`, `__test.impact(s, rico)`, `__test.surfaces()`.
- **Recorded sounds** (v15.4; owner: "i want to update the sound effects"; before, everything was made in code): 176 sounds (v15.6) the owner picked one by one on a listening page (old next
  to new). `snd-guns.mp3` (guns, reloads, hits, impacts), `snd-rooms.mp3` (doors, Backrooms, pool), `snd-modes.mp3` (drones, Deathrun, Kingdoms, board games, Estates / Hexlands)
  + `soundlist.js` (what is where) are WRITTEN by `node pack_sounds.mjs id=a.wav,b.wav …` (needs ffmpeg; `--list file.json`, `--drop id`; other sounds keep their bytes): never edit them by hand.
  Ids: `gun_<weapon>`, `make_<MAKERS name>`, `mag_` / `action_` (own reload parts of AKs, M4s, pistols: `OWN` in audio.js), `imp_<surface>[Rico]`, `step_` / `land_<surface>`, `door_`, `br_`, `mon_`,
  `pool_`, `dr_`, `run_`, `kd_`, `bg_`, `es_<kind>` = the kinds of the tables in audio.js. A new sound with such an id is played at once, no other code needed.
  - `recorded.js`: `take(id)` = a variation, or null → audio.js plays the one made in code (**keep those**: they play until the files are here, or when they never come).
    `setRoom(theme, kind)` gets ready what that kind of game needs (`NEEDS`) and forgets the rest; the files come after everything else (`fetchSounds` after `loadRest`), and again only when
    their own fingerprint changes (`PACKS[…].v`), not with every update. Each sound starts with a tick at `MARK`: browsers add a different silence in front of an mp3, the tick shows how much.
  - Loudness: a new sound must be as loud as the one it replaces (guns: see `matchLoud` above), or footsteps get drowned. Steps and landings also after a 650 Hz low-pass (what a wall leaves of them,
    `play` in audio.js): hissy ones (sand, grass) were 10–15 dB too quiet there and got a soft thud under them. Every ground must stay easy to tell apart.
  - Not recorded: menus, beeps, motors, hums, music, the whisper.
  - Footsteps, landings and `pool_splash` / `stroke` / `gurgle` were made with ElevenLabs on the owner's account (owner: "for footsteps use eleven labs"; v15.6). Keep their credit in `README.md`: the free plan
    asks for it, and does not allow commercial use of what it made. The free recordings tried first for these were all rejected ("find another").
  - `node check_page.mjs sounds` (~3 s): all unpack at 44.1 and 48 kHz and start on time, every one is really played by the game, and nothing is silent without the files.
- `spraywall.js` — the practice range's spray wall (v9.2): a visual-only board ~8 m in front of your first spawn (`Game.sprayWall`, range
  only); bullets that hit it stop there (your screen only) and leave holes; a faint blue outline of the ideal pattern from the spray's first
  bullet sits beside them (`settings.practice.sprayGuide`, Practice menu `#p-sprayguide`); reloading or switching guns clears it.
- Money from nearly everything (owner's request, v6.9): `MONEY.extra` in `weapons.js` — headshot kill, the round's first kill, assist
  (40+ damage on someone a teammate killed), killing the bomb carrier / a defuser, an ace, $1 per damage point, surviving, a clutch, the
  round MVP. `Server.rDmg` / `rHits` / `rKills` (reset in `newRound`), paid in `kill` and `endRound`; only in 2v2 rounds (`inRound()`).
- Game rules follow the owner's design brief (CS-style numbers; 1 game unit = 0.0254 m). No grenades, taser or knife (the owner removed the knife).
- Secret spoon (the owner asked for it): a melee weapon that works like a CS knife, only for players named `y1kes` or `test123`
  (any capitals; `SPOON_OWNERS` / `SPOON` in `weapons.js`, kept OUT of `WEAPONS` so it is never bought, dropped or counted in stats).
  The host sets `p.spoon` from the name in `Server.addPlayer` and checks every swing in `onMelee` (`melee` message; others get `swing`).
  Key 3 / mouse wheel / touch ⇄ to hold it; fire = slash (40, then 25; 90 from behind), alt / 🥄 button = stab (65; 180 from behind).
  Keep it secret: no buy-menu entry, no entry in the key settings (`w3` is a hidden fallback in `keys.js`).
  Only its owner sees a 10 s reminder ("[[spoon]] Press 3 for the spoon") the first time it turns up in a game. `reverseMap` ignores
  saved key settings for actions that no longer exist (an old one on key 3 used to block the spoon).
- `ghmap.js`, `ghview.js`, `ghgrass.js`, `ghhost.js`, `ghplay.js` — Green Hills (see **Green Hills** below; `check_greenhills.mjs`)
- `cymap.js`, `cyphoto.js`, `cyview.js` — the Courtyard; `figure.js` (its figure's brain, host) + `figmodel.js` (its look) (see **The Courtyard** below;
  `check_courtyard.mjs`, `check_cy_order.mjs`, `check_figure.mjs`, `check_cy_run.mjs`)
- `drone.js`, `dronehost.js`, `dronemaps.js`, `dronephys.js`, `droneview.js` — FPV drones (public since v5.0; see **FPV drones** below)
- `cdphys.js`, `cdhost.js`, `cdclient.js` — Carts vs Drones (see **Carts vs Drones** below; `check_cartdrones.mjs`)
- `laserhost.js` (host) + `dronelaser.js` (screen) — Laser drones (v6.2; see **Laser drones** below; `check_laser.mjs`)
- `drgame.js`, `drhost.js`, `drmaps.js`, `drmodel.js`, `drphys.js`, `drtraps.js`, `drview.js` — Deathrun (public since v5.9; see **Deathrun** below; `check_deathrun.mjs`)
- `kdbot.js`, `kdbuild.js`, `kdgame.js`, `kdhost.js`, `kdmap.js`, `kdmodels.js`, `kdunits.js`, `kdview.js`, `kdwar.js` — Kingdoms, the medieval strategy mode (public; see **Kingdoms** below; `check_kingdoms.mjs`)
- `hdlogic.js`, `hdmaps.js`, `hdhost.js`, `hdmodel.js`, `hdview.js`, `hdgame.js` — Blend In, the hide-in-the-crowd mode (see **Blend In** below; `check_hide.mjs`)
- `bots.js` — bots for practice games only (range / bot match / bot deathmatch): `NavGrid` walking grid + `BotBrain`.
  Runs on the host; `Server.startBotGame(cfg)` starts them. Friends who join take a bot's place. Never add bots to normal matches.
  Bots hear footsteps / gunfire / the bomb (`Ears`), remember and share sightings, pre-aim, counter-strafe, use cover, and read
  each bomb map once (`tactics()`: routes into the site, hidden gathering points, holding spots). Difficulty knobs in `BOT_LEVELS`.
  `node check_bots.mjs foundry hard 5` plays fast bot-vs-bot matches with no graphics (add `dm` for deathmatch).
  They aim at a part of you they can see (`aimHeight`, v14.3: over a crate only the head shows; aiming at the chest anyway emptied every gun into
  the crate and ended in minutes-long standoffs), and outside bomb matches a bot with no bullets left in either gun gets new magazines
  (`updateWeapon`). `node check_bots.mjs aim [seed]` (~10 s) checks both.
- `accounts.js` (+ `supabase.sql`, `SUPABASE.md`) — optional Supabase accounts; `config.js` `supabaseUrl` / `supabaseAnonKey`
  (empty = guest only). Username + password only, no real email (owner's choice): `loginEmail()` turns a username into
  `name@players.siteline.invalid` (Supabase "Confirm email" must be OFF; input with '@' = an older email account). No email resets:
  "Forgot password?" tells players to ask the owner, who runs `select public.owner_reset_password('Name', 'temp')` in the SQL Editor
  (revoked from everyone else); players then use Change password (`setNewPassword`). Admin accounts get the Admin screen (stats only) and the in-game admin panel (`adminpanel.js`, below); no power over money, cases, trades or other players' accounts. Stats only change through the `report_match` SQL function; practice / bot games never report (since v10.5 they still pay money through `earn_play`, never stats).
- `friends.js` — Friends screen (logged-in only): add by username + accept, online dot + activity (`activityText()` in `main.js`), friends'
  stats, Invite button (sends `app.code`) → friend gets the `#invite-pop` "Join" pop-up. `heartbeat(activity, room)` also saves your room
  code (`profiles.room`, only shown to friends via `friend_list`) → friends see a Join button and can join mid-match (joining in buy time
  spawns you at once, `snapScore.now`; later you wait for the next round). `accounts.heartbeat` falls back to the old one-argument call when the database hasn't got the newer one (it must test `e.raw` / `e.status` from `call()`, NOT `e.message`: that is the friendly text, and testing it made every heartbeat fail silently — everyone showed offline and invites never arrived). A failing heartbeat now shows on the Friends screen (`beatError`).
  Friend messages show in game: heartbeat's `latest` (`unread_latest()`, newest 5 unread, NOT marked read) → `hooks.friendMessage` →
  the usual toast, now with the text ("💬 New message from Name: text"), in game and in the menus. All via Supabase RPCs in `supabase.sql`
  (`heartbeat` every 20 s returns requests + invites; online = seen in the last 90 s; tables `friends`, `game_invites` have no direct
  access). Chat: Chat button → `#fchat-view` (ids `fchat-*`; `chat-*` belong to the in-match chat), polls `chat_history` every 3 s while
  open, `cleanChat(text, 200)` on send and display; `messages` deleted after 7 days or on unfriend; heartbeat returns `unread` per friend.
  The owner must re-run `supabase.sql` in Supabase after SQL changes (steps in `SUPABASE.md`). No avatars (owner's choice).
- Notifications (owner's request, v6.3: friend messages with their text + game invites as a notification on an iPad / phone with SITELINE on the
  Home Screen, switchable in the lobby): real Web Push, so it works with the game closed. `sw.js` (service worker: only shows the push and handles
  the tap, caches nothing, no `fetch` handler; tells open pages `{t:'beat'}` so the Join pop-up shows at once), `push.js` (the switch: every
  `.push-toggle` button = lobby `.lobby-share` + Friends screen, every `.push-note` line; permission asked first thing in the tap (iPad refuses
  later), `pushManager.subscribe` with the public key from the function, `accounts.pushSave` / `pushRemove` → RPCs `push_save` / `push_remove`;
  per device AND account: localStorage `siteline-push` = the account id that turned it on; `releaseDevice()` runs before logout; `resync()` at
  start-up / login), `push-function.js` (the Supabase Edge Function `push`, pasted in by the owner: GET = public key (it makes the VAPID key pair
  itself, kept in `push_keys`), POST `{kind:'msg'|'invite', id}` from the `supabase.sql` triggers (`push_after_insert`, pg_net) = claims the row
  with `pushed_at` (once only), builds "Name" + text / "Name invited you to play", encrypts (RFC 8291) + signs (VAPID) with the browser's own crypto
  and sends to the receiver's `push_subs`, deleting 404/410 ones; Verify JWT must be OFF because the publishable key isn't a JWT). The function
  file is NOT loaded by the game and not in the `files` list. `node check_push.mjs` (RFC 8291 test vector, VAPID check, whole function on a
  pretend database). iPad: only from the Home Screen (iPadOS 16.4+), manifest `display` must stay `fullscreen` / `standalone`; every push must
  show a notification there, so there is no "skip it while the game is open". The owner has to do the Supabase steps in SUPABASE.md
  ("Notifications") once; `push-function.js` and the new `supabase.sql` part are not part of the home server.
- `admin.js` — read-only Admin screen (menu link only for admins): game-wide numbers, game servers' status, every player's stats/online, playtime (v7.0).
  Playtime: `heartbeat` (now `heartbeat(activity, room, device)`; `accounts.heartbeat` falls back 3 → 2 → 1 arguments on an older database)
  adds the time since the player's last heartbeat (≤ 60 s; > 5 min away = a new session) to `profiles.play_seconds`, `game_seconds` (not menu /
  lobby), `mode_seconds` (per activity text, ≤ 40 keys), `sessions`, `longest_session`, `device` (phone / tablet / pc), the day's row in
  `play_days`, and the day's most-online in `online_peaks`. Admin screen: tiles (players, playtime, matches & friends), a 30-day chart
  (playtime / players / most online / new), time per mode, devices, Backrooms progress, a sortable player table, and a detail view per player
  (click a row; `admin_player(name)`: playtime per day, friends' names, request counts). Logged-in players only.
  Admins = `public.admins`, filled by `supabase.sql` from the username `test123` only (owner's test account; others are removed from `admins`) at the time it's run.
  `admin_overview()` / `admin_players()` check `is_admin()`. Never expose emails, passwords or chat text (owner agreed).
- `adminpanel.js` — the in-game admin panel (owner's request: "give the account test123 an admin panel that gives wall hacks, aim
  Hidden since v13.3 (owner, Dec 18: "dont show ANYTHING REVEALING it"): never mention it in patch notes, patch details or anything other players see; its pause-menu section is built in main.js only after the host confirms the admin account.
  hacks…"): a section `#pause-admin` in the pause menu with `CHEATS` wall (red see-through figures over enemies, `Game.updateXray`), aim
  (`Game.adminAim`: nearest enemy head within 25° that no wall hides, recoil allowed for), ammo (`fireOnce` keeps the mag), recoil (no spread /
  pattern / kick), god (host-side: `p.god` in `Server.damage` and `explode`), speed (`SPEED_K` 1.6 on the wish speed and on the `MAX_SPEED` cap, which
  otherwise held it near 1.3). `adminTargets` counts the practice range's dummies too (the range and the lobby warm-up have nothing else). The warm-up range
  (`app.warm.server`) is a host of its own: `deliverWarm` runs the same code check against it (`adminClaim(n, warmSend)`), and `{t:'cheat'}` goes to both
  hosts, so god mode works there too. Only for `public.admins`
  (test123), checked server-side, never by name: `Server.addPlayer` sends that seat alone `{t:'admNonce', n}` (24 random chars); main.js
  `adminClaim` (only when `acct.isAdmin()`) registers it with `admin_claim` (admins only) and sends `{t:'adm'}`; the host calls
  `admin_check(nonce)` (anon, single use, 10 min; `checkAdminNonce` in server.js, fetch to Supabase, works on the home server too) and only then
  sets `p.admin` and sends `{t:'admOk'}` → `adminp.setVerified(true)`; `cheat(k)` is false until then; every `welcome` resets it.
  `{t:'cheat', god}` only counts when `p.admin`. Fair play (owner's default): a game in which any cheat was on (`adminp.usedThisGame()`,
  set in `beginGame` → `newGame()` and on each switch) pays no coins and reports no stats (`reportToAccount` returns at once with a toast).
  `node check_admin.mjs` (real server.js, pretend database); `node check_page.mjs admin` tries every switch in the real page with a pretend database
  (practice range, practice match, lobby warm-up, online match on the real server.mjs, where a second player's hit must do nothing with god mode on).
- `icons.js` — white line icons (SVG drawn in code) used INSTEAD of emojis everywhere (owner's choice): `<i data-icon="cart">` in HTML
  (`fillIcons()` at start-up), `[[cart]]` tokens in hint / centre / toast text (`iconHTML()` escapes the rest), `icon(name)` in code.
  Don't add emojis to the UI; add an icon to `PATHS` instead. New game .js files must also go in a file list in `index.html`. Plain text marks (✓ ✕ → arrows) are fine.
- No crouching (the owner removed it): no crouch key/button, no `duck` anywhere; everyone is always standing (`PLAYER_HEIGHT`, `EYE`).
- `padnav.js` — menus with a game controller (owner's request, v5.1): while no game is being played (menus, pause, results) the D-pad / left stick moves a white highlight (`.pad-focus`) to the nearest button / field that way (inside the top open `.overlay`, else the page), A presses, B = the screen's `.back` button (else Esc), left/right changes drop-downs and sliders, Start = Resume in the pause menu or opens it in a game (not drones: they use Start themselves). `initPadNav` in `main.js` (also active while the buy menu is open).
- Playing with a controller (v5.2): `Input.pollPad` (input.js, read once a frame from `takeLook`): left stick move, right stick look (`PAD_LOOK`), RT fire, LT/RB scope, A jump, X reload, B use, Y next weapon, D-pad right previous, LB flashlight (held: run in the Poolrooms), R3 inspect, L3 toggles walk/sprint, View scoreboard, D-pad up buy / down drop / left map; Start = pause (padnav). No lock-error hint while a controller is in use.
- `keys.js` (rebindable keys; turnL / turnR / lookU / lookD = , . PgUp PgDn turn the camera with keys, 2.5 rad/s × sensitivity,
  for browsers without mouse lock; `me.yaw` is wrapped to −π…π after each turn), `crosshair.js` (incl. "follow recoil": HUD moves it to the next bullet's spot; drawn and placed in whole SCREEN pixels, `crosshairScale` / `crosshairEdge`, so it is sharp at any display scaling; v13.8: on 150 % laptops it was stretched and ~100 px too low, because an untouched canvas is 300 × 150 and only its width was compared with the 300 it needed: when resizing any canvas check BOTH sides; v14.0: placed by the page's size from a `ResizeObserver` on `#hud` (`pageSize()` in hud.js), never measured when the window's size changes: a phone being turned still has its old layout then, and the crosshair stayed off the middle; centring it with CSS 50 % instead blurs it on laptops; `node check_crosshair.mjs`), `touchlayout.js` (phone button layout), `graphics.js` (presets),
  `post.js` (own AO / bloom / FXAA, no three.js add-ons; plus the 'look' shaders in the composite pass (owner: "add shaders to make the game look better"; graphics option `look` "Picture shaders", on from Medium up: a little sharpening, a gentle S-curve + 10 % more colour, warm highlights / cool shadows, a faint colour fringe and a soft vignette in the corners, less-than-one-step dither against banding — NOT film grain, the owner removed grain —, and one wider bloom round); the scene and FXAA targets are sRGB 8-bit (`colorSpace: SRGBColorSpace`): plain
  8-bit linear had only a few steps near black, so dark areas showed hard bands and dark yellow broke into red streaks), `anim.js` (draw + inspect poses, `poseViewModel`: plays the clips of `vmclips.js` on hands, magazines, slides, bolts, pumps), `filter.js` (chat filter)
- **Reloads and inspects** (v13.5, owner: "make better reload and inspect animations", "remember racking the gun, make sure the hand moves in a slick
  human way and the hand doesn't crumple", "the deagle should have the Super good animations"; he called every earlier set "terrible", so don't go back):
  written as DATA in `vmclips.js` (its header explains the format: gun poses, knocks, where each hand is when, both magazines, slide / bolt / handle,
  first finger, sounds). `RELOAD[gun]` = `tac` (rounds left: no racking) and `empty` (racked with a hand on the slide / handle; M4s slap the catch or
  pull the T handle, snipers work the bolt); `xm1014` = `shell` (a loop) + `rack` (1.15 s after a reload that began empty, for show only: you can
  shoot at once). `INSPECT[gun]` for every gun, the bomb and `spoon`; the Desert Eagle's is the longest (5 s: slide pulled, one hand, a double forward
  spin, a back spin). Clips are stretched to the gun's own `reload` time: they never change how long anything takes.
  `anim.js` plays them (`poseViewModel`; `st.inspect` = seconds in, `st.show` 'rack' or null = inspect, `me.show` in game.js; `inspectLength`): the
  gun is a weight on springs following its poses (`bakeGun`), hands lift off palm first, swing round the gun, turn and close as they arrive
  (`travel`); a clip cut short (shot, switch, scope) is soaked up, never jumps. Sounds come from the same data (`reloadSequence(id, empty)` /
  `inspectSequence` in audio.js). First-person hands are ONE jointed glove (`rigGlove` + `bendFingers(g, 25 angles)` in gloves.js).
  EVERYONE ELSE RELOADS WITH THE SAME CLIPS (owner's request, v13.7): anim.js `play(d, st)` is the clip player (gun, parts, magazines, both hands);
  `poseViewModel` uses it for your own gun, `poseHeld` for the gun in another player's hands (models.js `reloadHands`, from `animateModel`'s
  `state.reload` = `{ name: 'tac' | 'empty' | 'shell' | 'rack', k }`). game.js `reloadOf(r)` turns the snapshot's flags into that (the time runs from when it
  is first seen). There the hands are `rigGlove({ size: 'far' })` ('rig' in `wearGlove`), `TUCK` = how the gun comes in, `VEST` = where the magazines are,
  `reachIn` / `shorten` keep a hand within its arm's reach (sliding back along the gun), `elbowOut` keeps elbows out of the vest (also when just holding).
  No sound for others' reloads (it would tell enemies). `node check_reload.mjs [gun] [-v]` (~3 s) measures it: hands on their arms, elbows out of the body, no
  jumps, cut short anywhere, all back at rest. Never give a hand from `play` a field called `p` (`soak` would take it for its place).
  `vmpaths.js` = each hand's way round each gun, made by `node check_anim.mjs --paths` (~20 s), never edited by hand. After changing a clip, a
  hold or a gun's shape: run `--paths`, then `node check_anim.mjs` (~15 s, all guns: starts and ends at rest, hand / finger speeds a person can
  manage, joints within limits, hands not through the gun or each other, a hand on the slide while it moves, magazines only appear off screen,
  sounds in time, cut short anywhere without a jump). `<gun> --tune`, `--finger`, `--place <clip> <index>` print numbers for anim.js / the clips.
- Switching who you watch while dead (v2.3; it didn't work on phones): click / mouse wheel down = next, right-click / wheel up = the one
  before, and a `#spec-bar` (`prev` icon, name, `next` icon — icons, not ◀ ▶ characters, which phones draw as emojis; outside `#touch`, z-index above it, plain click handlers) under the death text on every device
  (`Game.spectatable()` / `cycleSpectate(dir)`; not on the practice range or in deathmatch, which respawn you).
- Graphics changed in a game apply at once (owner's request, v2.3): main.js `liveGfx()` → `Game.applyGraphics(G)`: render scale, FPS cap,
  AA / AO / bloom / picture shaders (a new `PostFX`; MSAA then goes through PostFX, the screen's own MSAA is fixed at start, `nativeAA`),
  shadows (renderer + lamps + every material `needsUpdate`), effects. 2v2 / deathmatch maps: shadows, textures, view distance, model detail
  or effects rebuild the map picture (`Game.rebuildMap`, collision untouched). Backrooms levels keep their baked look (only texture
  sharpness changes live; their state lives in the scene).
- Backrooms Level 0 look (v4.8, owner: "make it look like it has shaders", like the Poolrooms): `addLook` in `brview.js`, Effects
  Medium and up (`fancy`; Low keeps the old look), also on the Backrooms deathmatch map. Per pixel on top of the baked light: dark corners
  (`brAO`: each full-height solid cell within 0.5 m adds the angle it covers, so the shade is smooth along walls and round their ends —
  sorting cells into 4 directions made zig-zag triangles; on a wall only what is in front counts; plus the floor / ceiling at a wall's foot
  / top), embossed wallpaper (two texture samples up/down), a halo on the ceiling round each steadily lit panel (`brGlow`, `uPanels` = a
  room-sized texture; flickering ones get none), and `brTone` on every material in the place except the lit panels (bright light rolls off
  to white instead of clipping, deeper shadows, a faint green in the shade). The solid-cell texture needs `unpackAlignment = 1`.
  `lookUniforms({ solids, Wc, Dc, upper, clear, emboss })` builds the uniforms (floors stacked in one texture, `uLevels`); `LOOK_GLSL` /
  `TONE_GLSL` are exported for garview.js.
- Garage look (v4.9, Level 1, Medium up, `soft` in `garview.js`): the same `addLook` (dark corners on both floors, rough concrete walls:
  emboss on 'conc' only, tone on all but the lamps) + wet concrete (`addWet`, `WET_GLSL`): the 12 lamps nearest you on your floor
  (`uLampP` / `uLampC`, picked every frame in `update`; tubes as bright as they are now) shine on the deck as view-dependent highlights,
  blocked by walls/pillars (`garSeen`: exact cell walk, stops by distance; a tube checks both ends + middle; faint ones skipped smoothly).
  Puddles (owner: "fix the puddles"): the deck is drawn over them and `pudSdf` (a noisy rounded box inside each puddle's rectangle)
  cuts the hole (`discard`), so the edges are uneven and round; a dark wet band round them (no rim decals); the water plane is dark
  (more see-through when looked at low) with sharp lamp reflections + the same soft glow as the wet band. Low keeps the old rectangles.
  Next (owner's order): the Courtyard, then the Poolrooms on Low.
- Backrooms Levels 0 and 1: the camera is kept 15 cm under the ceiling over it (`updateCamera`, after `fx.camera`; owner saw the screen go
  into the ceiling, e.g. lifted by the tall one, `caughtCamera`). Not during a ceiling-hole snatch (`fx.mine`, on purpose) or in the Poolrooms.
- Spectating shows the watched player's view: their gun in first person (`this.specTarget` / `this.view` in `updateCamera`; the
  view-model block reads `V` = me or a stand-in built from the remote: weapon, scope level, reloading, last shot, spoon swings),
  their scope, their crosshair style (sent as a share code in a `xh` message → `p.xh` in the roster) and their health/armour/gun
  name in the HUD (no ammo numbers). Clients send `zm`/`rl` with `st`; the snapshot flags carry them (bits 4–5 zoom, 64 reloading, 256 = from empty; `rl` is 0 / 1 / 2, bots set `p.rl` in bots.js `updateWeapon`).
- Night mode: `settings.night` (host lobby toggle / practice option); flashlights synced via `light` messages
- `flashshadow.js` — flashlights stop at walls (owner's request, v2.0; before, other people's light shone through walls and their
  visible beam poked out the other side). For every OTHER player's lamp that is on (up to 8, nearest first), `FlashShadow` traces
  512 rays round it on the grid at the lamp's height and keeps how far each gets before something solid (open racks '_shelf', desks
  and the sky don't count): a "shadow ring", one row of a small texture (16-bit depths over 64 m). Redone only when the lamp moved
  > 12 cm or a door opened / shut (`World.ver`), at most two a frame. Used by: the Backrooms' / garage's baked surfaces (brview.js
  `addFlash`: `FLASH.uFlashRow / uFlashRing / uFlashYR`, filled in brfx.js; `flashSeen()` in `FLASH_GLSL`), the visible beam of
  others' flashlights (game.js `flashlightFor`), and in the garage a lamp only lights its own floor (`Game.flashHeights`: the deck
  between the floors). Your OWN lamp needs no ring (it only lights what you can see). Every lamp's three.js SpotLight (people, props)
  reaches no further than its middle's first wall (× 1.25 + 1.5 m). 2v2 night maps with shadows switched on: the lamps cast real
  shadows too (`lampShadows`). Not in the Poolrooms (no flashlight there).
- `gloves.js`, `glovefits.js`, `check_gloves.mjs` — the gloves on every hand (owner's request, v13.5: "make me new gloves models to replace the old
  ones", "make sure that the finger doesn't go through the gun and actually on the trigger"). `gloves.js` sculpts a glove as one smooth surface
  (tapered bones melted together → `surface`, a mesh; `toGeometry`: seam uv, baked shade) + its padding (`makePads`: knuckle guard, finger plates)
  and caches it. Hand space: the grip runs along y, fingers wrap the front (−z), the back of the right hand faces +x; the left is its mirror
  image. `makeGlove({ side, pose, m, colors, rubber, size: 'near' | 'far', hi })`, poses `fit` / `tray` (the bomb) / `relax` / `flat` / `hook`;
  `gunGlove({ weapon, side, hold })` looks the hold up in `glovefits.js` (weapon + R / L, B = the right hand on a sniper's bolt);
  it makes the still gloves of other players and the fits, first person uses `rigGlove`; `makeCuff` = its own piece, follows the forearm (`aimForearm`); `laidGlove` (swimming hands);
  `warmGloves(hi)` = built ahead of time, a few ms a frame, from `Game.loop`. Players: `wearGlove(hand, pose)` in models.js.
  **Nothing is measured while playing**: the holds are fitted offline by `node check_gloves.mjs --fit [gun …]` (writes `glovefits.js`, don't edit it by
  hand): R / L hold the gun, B the bolt, M the left hand on the magazine, C on the slide / handle, I the first finger off the trigger (these are made
  with `--work [--M|--C|--I] [--as=<gun>]`). RUN IT for a new gun or after changing a gun's grip, trigger, guard, handguard, bolt or scope, then `node check_gloves.mjs` (~30 s: every
  gun, both hands, High and Low: finger on the trigger within 1.2 mm, fingers at most 2.5 mm and the palm 5 mm into the gun). `check_solid.mjs` =
  what both checks share (page stand-ins, guns as solids). Every trigger `profile()` key must
  contain "trig" (`findTrigger`). Earlier hands that fitted themselves live every frame (v12.5–12.8) were rolled back at the owner's request: don't
  bring them back.
  `rightWayOut` in models.js: three.js builds the inside walls of a `profile()` hole inside out when outline and hole both run clockwise.
- `bombmodel.js` — the bomb's look (v14.9; the owner compared it with the old one first, then said "add it to the game"): `makeBombModel({ hi })` (on the ground; `userData.light` = the armed
  screen, the lit lamp and its glow, switched on for each beep by `Game.updateBomb`; `userData.setPlanted(on)` = the screen between beeps) and `bombBody(hi)` (in hands, 0.55 of the size, `bombInHand` in models.js). One painted picture (1024 px, Low 512) +
  one metal mesh, built once and shared by every bomb: never dispose or recolour its geometry / materials. The screen must never show the real time left (it would give the timer away).
  Keep the footprint (0.38 × 0.26 m, stands on y = 0, read from +z) or the hands need new fits. Maps with no bomb site don't build one.
- `ragdoll.js` — death ragdolls (cannon-es physics), client only; the host never runs it. A ragdoll can be held by one end (`hold`): the Backrooms entity swings it about; `keepTogether` closes every joint again after each physics step while it is held (+2.5 s), because swung hard the joints stretched and limbs came away from the body (owner saw it)
- `three.module.js`, `three.core.js`, `peerjs.min.js`, `cannon-es.js` — bundled libraries, don't edit
- Gun skin slots: every gun mesh in `models.js` carries `userData.slot` (one of `GUN_SKIN_SLOTS`: body, furniture,
  mag, metal, detail, optic, suppressor, rubber; glass and ammo are never skinned) and `userData.finish` (the `G` finish it was built
  from). `GUN_FINISH` says per gun which finish is its 'body' (glock poly, ak47 steel…); `FINISH_SLOT` maps the rest. `skinGun(gun, skin)`
  recolours a built gun (view model or world model): `skin = { body: '#hex' | { color, map, metal, rough, emissive }, … }`, `null` puts
  the original back. Keep new gun parts on a `G` finish (never a one-off `mat()`), so they land in a slot.
- **Skins and cases** (owner's request, Dec 2026; released in v9.8 with trading and gambling, 48 skins in 6 cases, our own
  designs: each case a theme (Field military, Neon city night, Arctic ice, Ember fire, Dusk evening sky, Vault precious stone and
  metal) and each tier clearly flashier: common plain paint, uncommon a two-colour pattern, rare three colours over body + mag,
  epic pattern + metal finish, legendary glowing accent lines, mythic a glow that MOVES). Patterns are drawn by shader code in
  `skinfx.js` (`paintPattern`, kinds camo / digital / stripes / tiger / hex / marble / carbon / wave / damascus / circuit / flame /
  crystal / splatter / aurora; laid out in the gun's own space, no textures; works on Lambert / Low too); a slot's look may hold
  `{ pat, a, b, c, scale, glow, anim }`. Skin ids never change (players own them); names live in skins.js AND supabase.sql. Money = the account's existing `profiles.balance_cents`
  (players' saved balances were kept as they were). Earn-only: never bought with real money, never cashed out (say so wherever it
  shows). `report_match` pays EVERY reported match 25 to 100 cents by performance (25 + 25 a win + 2 a kill (≤ 10) + 1 per 100
  damage (≤ 15) + 2 a headshot (≤ 3) + 1 a round won in 2v2 (or a kill past 10 in deathmatch, ≤ 9)), from the numbers it already
  caps; the 2-minute limit is unchanged.
  - MONEY FOR EVERY MODE (owner's request, v10.5: "money from every gamemode even when playing against bots in practice"):
    whatever `report_match` doesn't cover (Practice / bot games of any mode, the Backrooms, drone races /
    free flight, Laser Drones, Deathrun, Kingdoms, Board Games, Estates, Practice Blend In / Carts vs Drones) calls the RPC
    `earn_play(mode, won, points)` when the game ends: 25 + 25 a win + points (≤ 25) = 25–75 cents, its own 2-minute limit
    (`profiles.last_earn`), money only, no stats. main.js `reportToAccount` → `earnForPlay` / `playReward(msg)` (the mode's points:
    kills, place, pts…); games shorter than 45 s (`app.playStart`, set in `startGame`) pay nothing. accounts.js `earnPlay`.
  - TRADE-UPS (owner's request, v10.5): Skins → "Trade up" tab (`#shop-up`, shop.js `renderUp` / `doTradeUp`): pick `TRADE_UP` 10
    skins of one rarity (or "Pick 10 for me": unequipped and most-copied first) → RPC `trade_up(items[])`: own skins, exactly 10, one
    rarity, not mythic; one of the 10 at random, then evenly a skin of the NEXT rarity (common → uncommon → … → mythic) from a case
    that skin is in (any of that rarity if none); the 10 are deleted (their loadout rows go with them), `skin_log` kind 'tradeup',
    source 'tradeup'. skins.js `nextRarity` / `tradeUpOdds` show the same odds; the result plays on the case reel (`showReel(null,
    item, title, filler)`).
  - `skins.js` (no three.js): `RARITIES` (common 550, uncommon 270, rare 120, epic 45, legendary 12, mythic 3 out of 1000; colours
    `--ui-r-*`), `SKINS` (id → gun, name, rarity, `look` = slots for `skinGun`), `CASES` (field / neon / arctic / ember / dusk + the rare weekly `vault` (rare skins and up only), $0.50 each, 8 skins; case colours stay MILD, muted greyish tones: owner's request),
    `caseOdds`, `fakeRoll` (ONLY for the reel's filler), my loadout (`setMyLoadout` / `mySkin(gun)`), my ticket (`skinTicket`), and
    others' skins (`wantLoadouts(tickets)` → `otherSkin(ticket, gun)`, asked through `setLoadoutFetcher`, cached a minute).
    **supabase.sql holds a copy of the catalogue: change both together; `node check_skins.mjs` checks they match** (and the payout).
  - supabase.sql "gun skins and cases": tables `skin_rarities`, `skin_cases`, `skin_catalog`, `skin_case_items`, `skin_owned_cases`,
    `skin_items` (one row per skin owned, `seed` 0–999 for patterns later, `source`), `skin_loadout` (user, gun → item), `skin_log`
    (every buy / open), `profiles.skin_ticket`; no browser access to any of them. RPCs: `skins_mine`, `buy_case(case, 1–10)`,
    `case_stock()` (anyone: `{ day, cases, next }`) = DAILY STOCK (owner's request): every UTC day 3 of the active cases, picked at random
    but the same for every player (`case_stock_ids(date)`: md5 of id + date, first 3); `buy_case` / `open_case(…, buy)` refuse the
    others; owned cases from other days still open and trade; `skins_mine` returns `stock`; the Cases tab shows only those 3 with
    "New cases in …" (shop.js `stock`, re-asked after midnight UTC). RARE WEEKLY CASE (owner's request): `skin_cases.weekly` = how many the WHOLE GAME may buy each week (Monday 00:00 UTC,
    `skin_weekly_sales` per case + week, taken in one step in `buy_case`: two players can never both get the last); `vault` has
    weekly 1 (`update ... set weekly = case id when 'vault' then 1 end`, `weekly: 1` in skins.js; check_skins compares them);
    weekly cases are never in the daily 3; `case_stock().weekly` = [{ id, left, next }]; the Cases tab shows "This week's rare
    case" (left this week / Sold out, time to Monday) above today's 3.
    `open_case(case, buy)` (the roll: `skin_rand` from gen_random_uuid; a tier by weight over the tiers the case has, then a skin
    evenly), `equip_skin(item)`, `unequip_skin(gun)`, `skin_loadouts(tickets ≤ 16)` (anyone). 2000 skins an account at most. Old
    cases / skins are marked inactive, never deleted.
  - TRADING (owner's request): FRIENDS ONLY, skins and unopened cases, NEVER balance (earn-only, can't be passed on). Table
    `skin_trades` (from, to, give_items / give_cases = the offerer's, get_items / get_cases = the friend's, status open / done /
    declined / cancelled / failed / expired; 7 days), RPCs `trade_inventory(name)` (a friend's skins + cases), `trade_offer(to,
    give, give_cases, get, get_cases)` (≤ 20 skins a side, ≤ 50 of a case, ≤ 10 open offers, 6 a minute), `trade_list()`
    (incoming / outgoing with `ok` = still possible / past 20), `trade_accept(id)` (locks both profiles + the skins, re-checks
    everything with `trade_problem`, moves it all at once or marks it 'failed' with `{ok:false, error}`; a moved skin comes off
    its old owner's gun by trigger `skin_item_moved`; one `skin_log` row 'trade' per side), `trade_close(id)` (decline / cancel),
    `trade_waiting()` ({waiting, last}: the game asks once a minute → a toast for new offers, re-sync when a trade went through);
    `skins_mine` also returns `trades` (offers waiting). shop.js "Trades" tab (`#shop-trades`): pick a friend → New trade (two
    sides: You give / NAME gives, tap skins, − / + for cases) → Send offer; Offers to you (Accept / Decline, "No longer possible"
    when something changed hands), Your offers (Cancel), Recent trades.
  - GAMBLING (owner's request; Skins → "Games" tab `#shop-games`, logged-in only): bets with the earn-only balance, every
    outcome and every cent moved by the database (supabase.sql "games of chance"): `gamble_min()` 5 / `gamble_max()` 500 cents
    a bet; `gamble_take` (no direct access) locks the profile, checks the limits + balance, 120 bets a minute, takes the bet.
    House games: `gamble_coin(bet, heads|tails)` pays 1.9× (95 % back), `gamble_dice(bet, chance 5–90)` rolls 0–9999 and pays
    bet × 95 ÷ chance under chance × 100 (≤ 95 % back). Player vs player: `duel_create(bet, friend | null)` (≤ 3 open, a named
    one must be a friend; the bet is taken at once), `duel_accept(id)` (both profiles locked in id order, same bet in, a coin,
    the winner gets 2×), `duel_cancel(id)`, open duels go back after 10 min (`duel_expire`), `duel_list()` (min, max, open,
    mine, past, history). Tables `gamble_log`, `gamble_duels` (no browser access). accounts.js `gambleCoin` / `gambleDice` /
    `duel*`. v10.5 (owner: "add 3 more games"): `gamble_roulette(bet, pick)` (0–36, one green 0; red / black / even / odd / low /
    high pay 1.95×, a number '0'–'36' pays 35×), `gamble_rocket(bet, target)` (target in hundredths 110–5000; crash point
    = max(100, 95000000 ÷ (rand(1e6) + 1)) hundredths, so P(reaching x) = 0.95 ÷ x; win = bet × target), `gamble_slots(bet)`
    (`slot_reel()` weights 8/6/3/2/1 of 20 for coin / bell / gem / star / trophy — icons, not emojis; three of a kind 5 / 10 / 30 /
    80 / 250×, two gems 1×, two stars 2×, two trophies 4×: 94.2 %); accounts.js `gambleRoulette` / `gambleRocket` / `gambleSlots`. `check_skins.mjs` checks the grants, limits and payouts.
  - `shop.js`: Menu → "Skins" (`#btn-shop`, `#shop` screen, tabs Cases / Inventory / Trade up / Trades / Games): Cases tab (crate pictures drawn on a canvas, Buy / Buy 5 / Open (n),
    Contents = each tier's odds and skins). BUYING NEVER OPENS (owner: buy cases, keep them, trade them or open them later): bought
    cases wait in `skin_owned_cases` (a count per case: trading can move them later) and the Inventory tab's "Your cases" opens them
    (`open_case(case, false)`; the database's buy-and-open option is unused). Inventory tab: your cases, then one tile per skin owned
    (×count, tap = equip on its gun / tap again = off, filter by gun), and the `#case-open` overlay: the database rolls FIRST, then a 52-tile reel slides 5.5 s to the won skin at
    tile 44 (ticks, a reveal sound by rarity: `playCase` in audio.js), Skip / Esc jumps to the end; Equip, Open another, Done. Gun
    pictures: each gun rendered once off screen (`makeGunModel` in models.js + `skinGun`). Guests see the cases and odds only.
  - In game (game.js): your view model and your own ragdoll wear your skin (`skinOf`, the skin id is part of `vmKey`); others' guns
    in their hands (`setModelSkin` in models.js) and while spectating them. Each logged-in player's game sends `{t:'sk', k: ticket}`;
    `server.js` checks its shape, keeps `p.sk` and puts it in the roster as `sk`; every screen asks the database what those tickets
    have equipped, so nobody can show a skin they don't own. Bots never have skins.
    DROPPED GUNS keep the skin of whoever BOUGHT them (owner's request, v13.7): the host remembers the buyer's ticket, never a skin id: `d.sk` on a
    drop (`dropsMsg`, 8th value) and `p.gs = { slot: { w, sk } }` for a gun a player carries that was somebody else's (null = a plain gun: a bot's or a
    guest's; `gunTicket`, `gunsOf` → the roster's `gs: { slot: [gun, ticket] }`, sent before `inv` so the wrong skin never flashes). Your own gun back,
    buying or a fresh loadout clears it. Screens: `Game.skinOf(who, gun)` looks at `gs` first, `ticketSkin(ticket, gun)`, `askSkins()` also asks for the
    tickets of guns lying about; the pick-up hint names the skin and its rarity (`skinTitle`). An older game server sends none of it: plain, as before.
    `node check_drops.mjs` (~1 s, the real server.js: drop, swap, die, pick up again, buy, give back; and the reload flags).
- **Graphics memory** (v14.7): every game makes its own renderer; `freeGraphics()` in main.js (from `endGame`) hands it back (`forceContextLoss`, canvas 0 × 0), because
  `renderer.dispose()` alone left ~50 MB a game behind (textures / shapes that all games share still point at it). A new mode only has to keep its renderer in `game.renderer`.
  Phones may take the picture away (another app open) and give it back empty: three.js sends everything again except what was drawn ONCE at the start, so draw such a thing in a
  function and pass it to `whenBack(renderer, draw)` (envmap.js) too (`keptEnv` = the reflection, `drawSun` in poolview.js); `watchPicture()` tells the player when it never comes back.
  `node check_page.mjs inarow taken` checks both.
- **Level 0 draws only what can be seen** (v14.8; before, all ~440k triangles of the maze and the ~100-piece monster went to the graphics chip for every picture): `brview.js`
  `seeCells(solid, W, D, x, z, seen, mark, out)` = every 0.5 m cell a line of sight from (x, z) touches (2D, walls only: doors count as open, so it never leaves out anything
  you could see). `byPiece` / `cutUp` cut each surface into one piece a room (`PIECE`; all share one set of points), kept in the group `rooms`; doors, the key, levers etc. are `things`
  with the cells they cover. `look(cam)` (from `userData.update` when it gets the camera) shows the ones in sight; the first two pictures, and a camera in the ceiling or in a wall,
  show everything (`userData.showAll`). **Something new in the maze that isn't on a wall / floor / ceiling: add it to `things` or keep it always drawn.** `userData.sees(x, z, r)` →
  `Game.hideUnseen()`: people and the monster behind walls are hidden just while the picture is drawn (`root.visible` is put back right after; their lamps hang on the scene, not on
  them). The Backrooms deathmatch map gets all of it. Also: no view model is built in the Backrooms (`this.br`), the lamps' buzz is read from one drawn-up wave (`ambienceBed`),
  and `backroomsMap` remembers which try of a seed passed. `node check_page.mjs rooms` = the same picture with and without, from many spots, and every line of sight covered.
- `envmap.js` — `skyEnv(renderer, { night })` = the sky + sun reflection picture (PMREM) the 3D client uses for metal (moved out of
  game.js); `metalEnv(scene, env)` gives it to every metallic material that has none (Deathrun, Board games and Estates call it once a
  second; without it their steel drew nearly black). `userData.noEnv` on a material opts out.
- **The detailed look of the 2v2 / deathmatch maps** (v15.7, real depth v16.2; owner: "make the maps look better, i dont want to add objects, just more detailed, like what was done to the poolrooms"): Effects quality Medium
  and up (`wantsFx(gfx)`); Low is the plain look, to the pixel as before (keep it so). Also on the drone-only maps, and when drones fly over any of them. NOT the Backrooms levels or `backroomsdm`. Drawing only: no object added, no collision touched.
  - `surfaces.js`: `KINDS` = 24 surfaces (blocks, brick, cobble, planks, metal, snow…) as shader code `surf(p)` (p in metres → colour factor, "under" mask, gloss, cavity, height), painted ONCE on the graphics chip into two
    tileable pictures each (`surfacePainter(renderer, px, aniso)`: `get(kind)`, `noise()`; 1024 px on High, 512 on Medium; kept per renderer, painted again after a lost picture). The map's own colours stay: a surface only multiplies them.
  - `mapfx.js`: `dressFx()` goes over the finished map (end of `buildMapScene`) and gives every Lambert material the shader pieces `SURF` / `DONE` / `TONE`. `LOOK` = per theme dust, streaks, puddles (`wet`), clouds, haze, brightness (`expo`).
    `bakeLight` = sky and bounced light for every half metre in two 3D pictures (~0.2 s); `uMin` / `skyE` / `uExpo` keep it as bright as the old look (measured: day and night, nobody may be harder to see in the shade; measure again after a change).
    `sunPicture` = the sun's shadows as one picture (live shadows off: phones). `fxWater` = the canal (on High a mirror picture; the part under the water is cut off by tilting the near side, not by a clipping plane, which would double every shader).
    `depthFirst` = a first pass with only depths, so hidden surfaces cost nothing (a third less work); `fxSky`. A material says what it is with `material.userData.fx = { kind, keep, glass, far, turn, gloss }`; otherwise the kind comes from its
    texture (`texture.userData.kind`, textures.js) or the theme's material name (`fxKinds`, `NAMED`). A colour with `.part = 'glass' | 'wood'` (houses.js, housestyles.js, mapdeco.js) goes to a mesh of its own.
    "Is this the ground" in the shader means lower than 6.5 cm: a step of exactly the limit flickered.
  - Depth (v16.2; owner: "add depth to the bricks, rocks, ect"): a kind with `deep: [lowest, highest, gloss down there, gloss on top]` keeps its real height in the 2nd picture's alpha (instead of the gloss: no 3rd picture, because with 8
    lamps' shadows 15 or all 16 of the 16 pictures a chip allows are in use). `FX_DEEP` in `SURF` follows the line of sight down into it (High 18 steps to 14 m, Medium 8 to 7.5 m), then goes from there towards the sun (`fxSelf` = the next stone's shadow);
    `fxShift` moves the place where the big shadows are looked up to where that light came through the wall's face, so their edges bend over the stones (never look them up below the face: the wall would shade itself). `fxLean` = in the shade
    the tops of stones are lighter than their undersides. `FX_WORN` + `WORN` = rounded, bitten corners and wall tops. Collision and outlines stay flat: only the picture inside a wall's face has depth.
  - `planTextures(true)` (textures.js) = `makeTexture` gives an undrawn picture that only says its kind and colour. `meshSpans(world, theme, fx)` leaves out the painted-on shade then and adds `aEdge` (foot and top of each wall, and how far it is to a corner that sticks out on the left / right).
- **Snow showers on the winter maps** (v16.4; owner: "add occasional snowing to the winter maps"; "feel free to use them as needed, i don't know much so don't listen to everything i say"): `snowfall.js`. Frostline and Summit (theme `snow`,
  also when drones fly there), the Winter Fair (hdview.js) and the Frozen Peak (drview.js); Effects Medium and up, nothing on Low. Drawing only: nothing on the host, nothing sent.
  - When: `snowWeather(ms)` works it out from the clock on the wall (`shower(k)`, numbers in `SHOWER`: one shower of 65–115 s every 270 s) → `fall`, `lay` (fresh snow lying about, melts after), `wind`: the same for everybody. `Game.skyTime()` =
    `Date.now()`; a replay has the match's (`Recorder.wall`). See it at once: `?snow` in the address = always; checks: `window.__snow` 0 … 1 with `?debug`.
  - `Snowfall(renderer, group, box, opts)`: one instanced shape, every flake's place worked out in the vertex shader, in two boxes round the camera; `coverPicture` = the finished map from straight above, once (again when a lost picture
    comes back): no flake under a roof. `base` = how hard it always snows (0.22 on the Fair and the Peak). `soften(post)` = less colour fringe (post.js `fringe`), or flakes near the corners turn into rainbows. At night they are lit by
    `lamps()` (`Game.snowLamps`, through flashshadow.js' rings: snow must never give anybody away) and the map's lamps (`group.userData.lamps`).
  - What a shower does to the light: `weather()` in mapfx.js (softer sun, more sky light, clouds, `FX_FRESH` = fresh snow on what lies open to the sky), `plainShade()` for the two plain skies. **Nobody may get harder to see**: thin haze, the shade
    never darker, footsteps untouched, no footprints (they would show where people went).
  - Fresh snow needs one more picture (`uTop`) in the map's shaders: at night 7 for the surface + 9 shadows = all 16 a chip allows, so a material that still has a picture of its own goes without (`FX_FRESH` in mapfx.js; the `snow` check counts them).
  - `node check_snow.mjs` (~1 s: when, and the light), `node check_page.mjs snow` (~1 min: the same picture with and without flakes on all four maps; in the open there must be some, under a roof none).
- Canal is a sunny hill village (theme `village`; own layout, generic Mediterranean style — not a copy of any CS map).
  `village: {...}` in a map def makes `World.fillHouses` split all leftover mass into separate houses (`world.houses`, `houseAt`),
  each with its own height, colour, wall finish, roof and window style; `b.house(...)` places landmarks by hand (church, bell tower,
  inn, arch houses). `houses.js` draws roofs, facades and landmark details. One shallow canal: `b.water(...)` + `world.waterAt(x, z)`
  (wading ×0.72 speed, splashes even when walking, bots path around it). Props `b.cart`, `b.well`; visual-only
  `b.deco('canalbridge'|'arch'|'paving', ...)`. Materials starting with `_` are invisible collision (bridge parapets).
- `flame` = "Flame" (out of beta since v14.4): built from the owner's own drawn plan (1 px = 12.5 cm, lines straightened);
  `tuscan` theme (own Tuscan hill-town look, no copied assets/signs; no grass tufts): flaking 'oldplaster' + stone, 'ply' crates on pallets,
  wooden barrels, small blue pickup (`truck.mini`), drainpipes/aerials (`theme.pipes/antennas`),
  deco 'shopfront' (stone arcade built 0.5 m out, own sign "CANTINA FIAMMA"; its piers + stone above the arches are
  '_stone' collision in the map), 'railing', 'corbels', 'painta', 'gate', 'bucket', 'stairarch', 'curb', 'shrubs', 'pot', 'arcade' (long roofed arcade
  along the site's west side, pillars incl. the old 1 m block at 39.5–40.5 × 29.5–30.5; walls/pillars/roof are '_stone'/'_roof' collision in the map),
  paving 'terracotta'; ground texture 'setts'. Wood barrels (`theme.woodBarrels`) are closed lathe bodies + lid + 4 hoops.
  Upstairs floor H 3.2 m; barrel → truck (bed 1.3, cab 2.4) → balcony jump route (tested in game).
  Flame's village has `variety: true` (Flame only; other village maps build exactly as before, keep it that way):
  `World.fillHouses` makes narrower houses and splits deep blocks back to back, and `styleHouse` gives each house a
  building type (palazzo/townhouse/rustic/loggia/workshop/tower/plain, never the same as a house it touches)
  that `housestyles.js` draws (own facades, doors, windows, cornices, lamps). Interiors: `mapview.js` draws cream
  room walls with skirting, plank or cotto floors and pale ceilings (`inwall/infloor/incotto/inceil`); visual-only
  deco 'beams' (timber ceilings) and 'laundry' (washing lines) in `houses.js` villageDeco.
  The owner does NOT want furniture inside the buildings or shops/shopfronts on Flame (Dec 2026): don't add them back.
- Maps: 2v2 `outpost`, `foundry`, `frostline`, `canal`, `flame` (one bomb site each, plus `dm` spawns for 3-player deathmatch);
  deathmatch `quarry`, `railyard` (`mode: 'dm'`, small/large variants via `build(b, size)`; `resolveMap()` in `maps.js`)
- `backroomsdm` = "Backrooms" deathmatch map (owner's request, v2.5): `brdm.js` (`brDmPlan(size)` / `brDmDef`; MAPS entry has
  `resolve(v)`, which `resolveMap` calls). ONE fixed layout per size (fixed seeds in `BRDM_SIZES`), drawn by `brview.js` (theme
  'backrooms', `def.br` = the plan with `dm: true`; lighter fog, no dark zones / pits / monster). Owner: roomier than Level 0 ("more
  spaced out") and keep doors; big one no bigger than Railyard's large: small 9 × 7 rooms = 38 × 30 m (8 spawns, 7 doors), large
  14 × 12 = 58 × 50 m (16 spawns, 16 doors). Halls of 2×2…3×3 rooms, wide openings, plain doorways and doorways with doors, pillar halls
  and short free-standing walls; light colour by quarter (LOOKS). Deathmatch doors are AUTOMATIC (owner's request, v2.6): the host's
  `autoDoors()` (every tick in phase 'dm') opens a door when anyone alive is within `AUTO_DOOR.reach` 2.6 m of it (early enough that
  nobody runs into it, even with some lag) and shuts it once nobody has been that close for `AUTO_DOOR.shut` 3 s; no E / hand button
  for them (the host ignores `{t:'door'}` outside the Backrooms). `startDeathmatch` builds the bots' NavGrid with every door open, then
  shuts the ones that start shut; the start message carries `doors`. Its doors have `pen: true`: bullets go through a shut door (half damage) but it still blocks bots' sight. Night mode is ignored on it,
  and graphics changes don't rebuild it (baked, like the Backrooms levels). `world.cellKind` treats '_ceiling' as overhead (minimap).
- Deathmatch rules: `RULES.dm` in `config.js` (2–8 players; 3 = a 2v2 map, 2 = small, 4–8 = large, which has 16 spawns;
  Practice allows up to 5 bots); server phase `'dm'`, everyone on team `'ffa'` during the match
- The Backrooms (`settings.mode = 'br'`; server phase `'br'`, `this.br`): **public** (the owner made it public after testing):
  `BACKROOMS_OPEN = true` in `main.js`. Setting it to false hides the lobby and Practice buttons from everyone but the test accounts
  (`BACKROOMS_TESTERS` = `test123`; `backroomsAllowed()` / `hideBackrooms()`, re-checked on login/logout). Co-op (online 2–6, Practice alone),
  no guns (`p.w = 'none'`, empty hands), find the exit door. Three difficulties (`BR_LEVELS` in `brmap.js`: easy / normal / hard; lobby
  `#lobby-level` → `settings.level`, Practice uses `#p-level`): walkway width in pit rooms (1.5 / 1 / 0.5 m), ceiling holes
  (4 / 6 / 7: the owner halved them), dark areas (4 / 6 / 8: doubled with the maze's area), arrows, and the monster (`lv`): chase speed = your sprint × 1.05 / 1.10 / 1.15 (owner's choice),
  sight / chaseSight (it loses you sooner on easy), fov, `lose` (s before it gives up seeing you), `lead`, hearing, search spots, wake time.
  Controls in the Backrooms only (owner's choice; 2v2/DM unchanged): you WALK by default (`BR.walk` 2.7 m/s, quiet; was 3.2 — owner asked for slower, may still tune), Shift (the 'walk'
  key) or holding the jump button on phones (it shows the `run` icon; `input.jumpHeld`) SPRINTS (`BR.sprint` 4.5 m/s, was 5.3, loud; the monster's speeds were cut ~15 % too; `Game.sprinting()`),
  no jumping, F (the inspect key) is the flashlight as well as L.
  A new random layout every game: `brmap.js` (`planMaze(seed, level)` / `backroomsMap(variant)`;
  NOT in `MAPS`, `resolveMap('backrooms', variant)`; the variant is "seed:level" (`brVariant` / `parseBrVariant`, a plain number = normal)).
  LINEAR (owner's layout, so players don't get lost; it replaced one 28×28 maze cut into diagonal areas): FOUR SECTIONS IN A ROW,
  west → east, on 44 × 22 rooms of 4 m (`BR.cols` / `BR.rows`, `SECTIONS`; about the old area; ~10 % slower to load than the old maze):
  A start (11 × 22, start in a west corner) | B key (11 × 22) | C pits (11 wide but only 11 rows, `plan.cz0`…`cz1`, about centred, solid
  wall above and below; its west 6 columns a short maze, its east 5 the PIT HALL) | D levers + exit (11 × 22). `plan.sec[z][x]` = 0–3
  (-1 solid); `brSection(plan, x, z)` (metres) also gives 4 for the exit room. Each section is its own maze: a growing tree (`NEWEST` 0.75:
  mostly from the newest room, sometimes an older one), no dead-end corridor longer than `DEAD_END` 4 rooms (its far end is opened into a
  neighbour), `LOOPS` 5 % extra openings (~6 % in all; never zero: players need something to run round), bigger rooms (as many per area as
  before), ONE pillar hall (in A, B or D, repeating 1 m pillars, 3–5 rooms a side), a few free pillars (12 %, never across a section
  edge), NO single pitfalls (owner removed them). The pit hall (`plan.hall`, `hallHoles(plan)`): entered by ONE doorway (a gap, no door:
  `plan.hallDoor`) from C's maze onto a landing of 1.5 m+, then the 2.5 m holes with the level's walkway width; across it they reach the
  north and south walls (owner's choice: no walking round by the wall; the floor left over is thicker wall, `padN` / `padS`); its east
  side is open all along into D (no wall, no gate) with 1 m+ of floor kept on D's side (the walls between D's rooms end there; with
  less, some of D's rooms could only be reached the long way). The exit (owner: "going all left mustn't find it"): a door in a small room
  at D's far east end (columns W−4…W−2, not on an edge), as far as it can be from the pit hall; the 8 walls meeting that room's corners from
  outside are knocked out and it gets its own 4 walls but one (the way in, random), so its walls are an island: keeping a hand on one
  wall (always left / always right) never gets there. The door is on the inside of the wall facing the way in (`b.exit` → `world.exit`,
  n points into the room; the host only counts you through it from in front: `ahead > -0.3`). No pit rooms or doors in the 3×3 rooms
  round it (`byExit`), and no pillar hall within a room of it (a pillar on its corner would join it to the rest). Small pit rooms (extras besides the pit hall; owner's reference picture; "composed of square holes", the room itself may be a
  rectangle): one in B and one in D, 2×3 / 3×2 / 3×3 rooms (8×12 / 12×8 / 12×12 m), set across the way through that section; a regular grid of identical
  2.5 m square holes (`PIT_HOLE`, `pitHoles()`; `b.pit` → `world.pitGrid`, `isPit`: no floor, you fall; below y −3 the host kills you)
  with walkways of the level's width between them; at each end of a row the strip by the wall is either none (the holes touch the wall)
  or at least 1 m — never a thinner ledge, which nobody could walk along; a side with a way in always keeps its strip (`pitHoles(…, needLo,
  needHi)`; the plan stores the layout in `r.xs` / `r.zs`), or the way in opened straight onto a hole. Big black spray-painted arrows (`plan.arrows`, drawn in `brview.js` from `arrowTexture`): just lines, big but skinny (owner: a ~3.3 × 1.6 m quad, the size of a wall, 5 cm lines: a shaft + an open head, overspray, drips); few and USEFUL (owner: "make the arrows actually useful and put less of them"): one in the start room plus at most `arrowMax` (5 / 4 / 3 by difficulty) in rooms where the way splits (3+ openings), at least 6 rooms apart; each points the real way — the first step of the shortest walk to the exit through the gates, so along the strip, generally east (`arrowAt` in `brmap.js`), no longer the vague compass direction. Doorways: `L.doors` = 28 / 20 / 12 a maze by difficulty (easy / normal / hard; owner: "enough doors to evade the monster" — it was 3), at least 4 rooms apart, each where going round is a real detour (6+ rooms, `goodDoor`) and nothing is
  ever sealed off with every door shut (`walkShut`); a wall with a
  1.5 × 2.2 m gap; the wall above is a `wallpaper` span from 2.2 m. Walls fill the
  cell [line, line + 0.5) east/south of each room line. `backroomsMap` checks every maze (`mazeOk`: player start→exit, monster→start with
  3×3 clearance, and on to D across the pit hall; `brTest.mazeOk` says why one fails) and deterministically tries seed variations if one
  fails (in 300 seeds none needs to). `node check_br.mjs 300` checks many seeds (all three levels; see Testing). On easy only (owner's choice
  so far), a faint worn trail in the carpet (`plan.guide`, `wear()` in `brview.js`: ~20 % darker, ~1 m wide) runs task by task: start →
  heavy door → the key → the locked door → the pit hall's doorway → (none across holes) → the levers → the lever door → the exit. Each
  section has its own LIGHT colour (`LOOKS` in `brview.js`: A warm white as before, B greenish white, C cold blue-white, D amber; the panels,
  the baked light, the haze via `userData.fogAt` → brfx), so you always know where you are; the walls and the floor stay the same colour
  everywhere (owner). The NavGrid treats a
  hole next to a cell as no wall (walk along its edge).
  Doors open and shut (`b.door` → `world.doors`; kind 'way' = double doors in a doorway; every door leads somewhere — the old 'blank' doors
  onto bricks were removed at the owner's request, the code for them is unused). The door frame covers the wall's cut edges (5 cm into the
  gap) and the leaves hang just inside it, so nothing clips. The world is built with every door open (so mazes/NavGrid treat doors as passable); the host then shuts the ones that start
  shut (`world.setDoor(i, open)` adds/removes '_door' spans in the gap). Players: E / hand button within ~1.9 m (`Game.doorTarget`,
  `{t:'door', i}`); host `toggleDoor` (range 2.4 m, 0.45 s cooldown) broadcasts
  `{t:'door', i, open, swing}` (swings away from whoever moved it); doors shut even with someone in the doorway (owner's rule):
  `world.pushOutOfDoor` moves them out to the side they're more on (players on their own screen in game.js, the monster on the host); door states travel in the start message (`doors`). The monster can't
  open doors (owner's rule): it KICKS shut ones in (`KICK_TIME` 2 s, owner's choice, `kicking` / `kickStep` in `monster.js`, mode 'kick'; a
  `{t:'doorKick', i, swing}` boom every 0.75 s — the leaves jump, `kickDoor` in `brview.js`), then `Server.breakDoor`: the door is
  `broken`, open for good, both leaves torn off and flat on the floor (`setDoor(..., broken)`, sound 'break'); players can't shut a
  broken door (toast; start message sends 2 for broken). Its routes weigh a shut door as `KICK_TIME` of running (`NavGrid.path(a, b, max, cost)`
  with `doorCost`), so it goes round when that's quicker; `straight()` stops at '_door' spans; shut doors block its sight. Opened by a player mid-kick: it stops and walks through. It hears doors within 14 m.
  `brview.js` `group.userData.setDoor` animates the leaves on hinges.
  Snatches (owner's design): ceiling holes (`plan.holes`, by difficulty; drawn in `brview.js` as a tile that has just SHIFTED, owner: "nothing
  obvious" — the ceiling's own material/baked light at that spot ×0.9, slid 8–14 cm over its neighbour 12 mm below the ceiling plane,
  a thin black gap where it came from; the ceiling mesh has no hole, so everything hangs just below it) — walk under one
  (reach 0.63 m from its middle: 50 % more than before, owner's request) and the host `snatch(p, 'ceiling', …)` takes you, every time;
  2.5 s later it spits the victim's head back out (`brfx.updateHeads`: the hazmat hood from `makePlayerModel(...).rag.head.seg` drops,
  bounces, rolls and lies visor-up on the carpet for the rest of the game; sounds `spit`, `thud`; client only, no gore); the corner snatch (`cornerSnatch`, at most once a game, after 45 s):
  2+ players, the one behind (1.5–8 m) watching the one in front while walking, passes within 0.85 m of an outside wall corner
  (`outerCorners()` in `monster.js`), a spot just round it that they couldn't see a moment ago, nobody at all looking at that spot,
  15 % per corner. Both broadcast `{t:'snatch', id, kind, x, z}` then a kill with weapon 'ceiling' / 'corner' (no kill feed, no
  ragdoll: the body is gone). `brfx.js` animates the arm (`makeSnatchArm` in `models.js`), the victim's body and the victim's
  own camera (fades to `#br-black`).
  Dark areas: `plan.darkZones` (blocks of rooms with every light off; the panels there are drawn OFF — owner's request: a 'dead' panel is a grey diffuser tinted per instance by the baked light where it hangs (`setColorAt`) with the flashlight hook (`addFlash`), so in the dark it is as dark as the ceiling and only shows in a beam; before, dead panels were a fixed pale grey that looked lit — no flickering ones in there either, owner's request; `darkK` fades the light from 2 m before the edge to 4 m inside
  (`FADE_OUT` / `FADE_IN`) in even-looking steps (`DARK_MIN ** smoothstep`, owner: "blend more"), down to `DARK_MIN` 2 %, nearly pitch
  black — owner asked for darker twice; people dim to 2.5 % and the haze to 1.5 % there; `keepHue()` in the
  shader keeps very dim baked light in the surface's own colour, just darker (owner: walls must not lose their colour in the dark; plain
  dim bounce light turned the wallpaper/carpet into dark-red streaks). The wallpaper is 5 % darker (`material.userData.base` 0.95, owner's
  request). Flashlights work in the Backrooms (F or L / light button) and reach further there (shader: a small cone whose edge melts into the
  dark, core = smoothstep 0.86–0.995 squared + a faint spill, 1.84 / (1 + 0.022 d²) — owner asked for a smaller circle that blends better, then 20 % dimmer;
  SpotLight for people 12.8 / 11.2 intensity, others' beam cone at 0.8, 48 / 42 m, 0.36 rad, penumbra 0.9; 2v2 night mode keeps the old flashlight); the baked surfaces get flashlight cones through a shader hook (`addFlash` / `FLASH`
  uniforms in `brview.js`, filled by `brfx.js`); people and the haze dim with the light where you stand (`lightAt`, `dimPeople`).
  Flickering panels throw sparks + a zap when they stutter back on (`userData.update(dt, dread, cam)`, `onSpark`).
  THE ORDER (owner's design; it replaced the optional team shortcuts): everyone has to finish the Backrooms in one order, one task per
  section. The only opening in the wall between two sections is its gate (`plan.locked`: a real opening at a random row, with a locked
  'way' door in it; into C at one of C's rows):
  A (start) → 'heavy' door (riveted steel; two players press E within 1.5 s) → B, where the key hangs (`plan.key`, a BRASS
  key now, owner asked for a normal colour) on its high shelf: climb on a teammate's shoulders (`{t:'boost'}` → `tryBoost`) → 'red'
  door (only its name in the code: it is an ordinary dark door with a brass lock plate; the key opens it) → C → across the PIT HALL (no
  door: it is the gate, the only way into D; done once someone is in D: the host's `brCrossed` → `{t:'crossed'}`, the start message
  carries `crossed`) → D with the lever room (`plan.switches`: both levers in ONE room, on two walls, pulled within 2 s, a few rooms from
  the exit) → 'twin' door (hazard stripes) on the exit room's one way in → the exit. Solo (`Server.brSolo()`: fewer than 2
  players alive inside): the heavy door opens for one, E under the shelf just takes the key, and a pulled lever stays down so one
  player pulls one then the other. Instead of the top bar (hidden in `br-mode`), a task list sits middle left (vertically centred, sized by the screen: `max(10px, 1.75vh)`, all in em) as plain text, no box (`#br-tasks`,
  owner's request): all six tasks in order (Open the heavy door / Find the key / Unlock the door / Cross the pit hall / Pull both levers
  together / Get out), finished ones ticked and crossed out, the current one highlighted
  (`hud.setBackrooms([{ text, done }])`, filled from the gates' `open`, `keyTaken` and `brCrossed` in `Game.updateHud`).
  The monster's HOME (owner's rules, `monster.js`): the section of the current task (`Server.brStage()`: 0 A until the heavy door is open,
  1 B until the locked door is open, 2 C until someone has crossed, 3 D). It starts in A (`plan.monster`, well away from the start; wakes
  after `lv.wake` s as before) and can't pass a shut gate (`MonsterBrain.region` = `brSection`, `canReach`; gates [heavy, red, none, twin]).
  `updateHome()`: its home only moves on once a player is in a later section or standing in the open gateway (never ahead of the
  players: a gate opened with them still behind it, it stays put; it never teleports, it walks through). It wanders, peeks, backs off and
  searches only in its home (`inHome`, `wanderGoal`: towards the nearest player in there); past its home it only goes after someone it has
  seen there (`ahead()` turns it back). Players who go back through an open gate can be chased back as anyone is (seen, heard: chase,
  stalk, pursue, search; across the pit hall on the walkways too); once it has lost them it goes home again (`startSearch` outside home →
  wander → home). Split players: whoever it hears or sees first, else the nearest one at home. A seed that can't be laid out sets
  `plan.bad` and `backroomsMap` tries the next (up to 40); `mazeOk` now also checks, on the real floor with every ordinary door shut
  and the gates open, that the exit, the key and the lever room can be walked to (a wall end can pinch a 1 m pit walkway shut).
  `check_br.mjs` checks the order (see Testing). Once open the gates stay open. The key goes back on its shelf if its holder dies, escapes or
  leaves (`dropKey`, `{t:'keyBack'}`); the start message carries `key`. E / the hand button picks the target with `Game.useTarget()` (key spot,
  lever, then door), with hints for each. Explorer logs 9–11 explain them, taped up near each.
  Explorer logs (owner's pick): `plan.logs` (brmap step 10, `LOG_COUNT` 7 a maze: clue 0 always in the start room, the rest spread out
  ≥ 6 rooms apart, never on a wall with an arrow) → `brfx.startNotes` adds them as wall notes (ids −1…, `log` = clue index, 0.42 m) drawn
  by `paintNote` with the clue's text + its own pencil drawing (`LOGS` in `brfx.js`: our own words/pictures; signatures `WHO`; 9–11 = the team shortcuts); read close
  up like any note. Map pointer colours (owner's request, v1.9): each player has a different arrowhead colour on the map (`MAP_COLORS` in `brfx.js`, 6 colours). Settings → General "Your pointer colour on the Backrooms map" (`settings.mapColor`, this device only) → `{t:'mcol', c}` → the host's `Server.mapColors()` keeps your pick if free, else the first free colour in join order → roster field `mc` (`Game.mapCol`, `rem.mapCol`). Self-drawn map (owner's pick): M (`map` key) / `#btn-map` → `#br-map`: only cells you've been within 2.4 m of AND could
  see (2D ray through `mapKind`), drawn like pencil on paper (`initMap` / `mapStep` / `drawMap`: floor, walls, holes, your trail in blue,
  you as a red arrowhead, EXIT once you've seen its door); client only. Ending scene (owner's pick): your own `escaped` →
  `Game.escapeScene` (game clock): you step into the doorway, turn round for a last look back (`updateCamera`), the screen goes white
  (`#br-escape`) and shows "You got out." + your time; the host waits 7 s (not 2) before the results when the last one out just escaped.
  Notes: N / note button → `#note-editor` (draw on a canvas + up to 140 characters), put on the floor or taped to the wall in front
  of you; host `onNote` (rate + count limits, text through `cleanChat`, drawing as a PNG data URL < 60 KB) broadcasts `{t:'note'}`;
  notes travel in the start message; `#note-read` shows the one you're looking at close up. Drawings can't be filtered.
  Hallucinations (`brfx.js`, client only — nobody else sees or hears them): footsteps behind you, whispers, knocking, a distant
  screech, lights going mad, a figure (the monster) standing far off that vanishes when looked at or approached; more often alone
  or in the dark. No fake teammates, and no skin-wearing any more (the owner removed the shape-shifting when the tall one came in).
  It, the main entity (owner's design brief; it REPLACED the old thin black shadow monster, which is gone): a tall stiff machine,
  `makeTallModel` in `models.js` (`makeMonsterModel()`).
  - Looks: ~2.8 m (root scale 0.88; ceiling 2.9), all black worn metal, like an animatronic: flat bars, rams, rivets, an open rib cage
    round a motor drum, cables, arms to its knees with four flat fingers, two face plates out of line with a deep socket each, a hinged
    jaw of slats. Each joint's fixed parts are merged (`mergeStatic`) — about 100 meshes. Eyes: pale pin-points, RED once it has
    spotted you (notice / run / catching); `setGlow(k)` from `brfx.eyeGlow` still adds the dark / flashlight glow (`m.eyes(k, red)`).
  - Moves (`animateTall`; `animateMonster` picks it by `m.tall`): nothing eases. Every joint is a motor (`sv`) turning at a fixed speed
    to its next position and stopping dead; positions change on a step clock that keeps time with its real speed. Walking = 3
    positions a step (`TALL_WALK_KEYS`, owner asked for the extra one; 2 = the first version), running = 2 with bigger strides, both
    arms out in front with the elbows a bit bent (owner). Standing it is dead still, then one part clicks. NO crawling (removed), and
    game.js doesn't drop frames for it. Ducks through doorways (`duck`), kicks
    doors (mode 'kick'), peeks, and freezes mid-step when a stalked player turns round (mode 'freeze' = dt 0).
  - The stare (owner): the moment it sees someone (`MonsterBrain.spot`) it stops dead, its head snaps onto them (the host sends the
    angle to its target in the monster's `pitch` field → `lookYaw`) and it stares for `STARE` 1 s (mode 'notice': a head tilt, the jaw
    drops, eyes red, sound 'servo'), then chases. Not again within `STARE_AGAIN` 8 s of a chase. Its speeds are unchanged.
  - No darkness round it (owner removed it): `FLASH.uDark` stays 0, the lights don't dip when it is near.
  - Sound: a metal 'clank' per footstep (from its own step clock, `model.stepHit`), 'servo' on the head snap, 'slam' on each hit
    (all `BRS` in audio.js); your heartbeat (`playHeart`) within 22 m; breathing right behind you; hallucinated breathing and
    footsteps (`follow`); lures (`{t:'lure'}`). Within 10 m the screen shakes and the rumble swells (`brfx.staticK`, `sfx.setDread`).
  - Catching someone (owner's design; `MonsterBrain.planCatch` / `startCatch` / `catchStep`, `Server.monsterKill`): it grabs them by a
    leg or an arm (50/50), lifts them, and slams them 1 or 2 times (50/50) on the floor, or into a wall when one is 1.2–1.7 m from
    it (then 50/50; it turns so the wall is on its right). Modes seize → hoist → slam / slamWall with 4 key frames each (swung up,
    halfway, the hit, the settle; the key travels as the mode's number) → then, one roll (owner's numbers): 1/3 'hang' (`wallSpot`
    within 7 m, state 'hangGo', mode 'hang' 1.6 s, `{t:'hangBody'}`: pinned up by two spikes; no wall = drag), 1/3 'drag' (until it
    sees its next victim or 120 s: `{t:'dropBody'}`), otherwise left where it fell. No blood. The kill message carries
    `{ fate: 'slam'|'drag'|'hang', by, on, n, wall }`. On the players' screens the body is the real hazmat RAGDOLL (`ragdoll.js`
    `hold` / `moveHold` / `release`: one ankle or wrist pinned to a point) held in its right hand for as long as the host names it
    in the mode string (`m:<mode>:<n>:<body id>` → `dragId`; `brfx.takeBody` / `updateBodies`); `setCeiling` keeps it under 2.9 m.
    The victim sees it through the ragdoll's eyes (`caughtMe` / `caughtCamera`), then black, then the usual death view. When the last
    player is caught the host waits 6 s (not 2) before the results. Bodies are only on screens that saw the kill.
  The Listener (a second, blind creature) was REMOVED at the owner's request: no option, brain, model or sounds for it any more.
  Monster peeking: now and then it picks one player (the most alone), finds a spot by an outside corner 7–16 m away where its body is
  hidden but its head leaning out is clearly visible (`findPeek`), leans out (mode `peek:±1`), and leaves 0.5 s after that player
  looks at its head (also if they come within 6 m, see its body, or after 15 s); after a few peeks it may charge them next time.
  Its animation mode travels in its weapon field: `p.w = 'm:<idle|listen|walk|stalk|search|run|notice|kick|freeze|seize|hoist|slam|slamWall|hang|drag>:<n>[:bodyId]'` (or `m:peek:±1`).
  In the Backrooms players wear hazmat suits (`makePlayerModel(team, name, false, 'hazmat')`: yellow rubber, black boots/gloves/tape,
  hood with a dark visor and a respirator) with their name printed on a patch on the back instead of a name tag over the head.
  Suit legs: round hip joints, the thigh runs on past the knee + a knee sphere, so joints never open up when they bend. The torso shell's
  front/back are ~0.14 m from its middle (zip flap and name patch sit there).
  2v2 and deathmatch keep the team uniforms and name tags.
  `brview.js` draws it with baked lighting (per-vertex light from every ceiling panel with 2D wall shadows, soft edges, bounce, AO;
  MeshBasic + vertex colours, so it's cheap), canvas textures (chevron wallpaper, carpet, ceiling tiles, panels, doors, outlets, own EXIT
  sign), pits, skirting boards (the board on the x-facing face runs past outside corners and gets an end cap, so corners close), the wall
  above doorways, door frames, doors, wall outlets, flicker (`group.userData.update`; it no longer dims when the monster is near). Hand-held camera sway in `Game.updateCamera` (Backrooms only, more when running or near the
  monster), strength = `settings.camShake` (Settings → General "Camera shake in the Backrooms", default 0.5, 0 = off). Head bobbing while you walk
  (Backrooms only, owner's request): `settings.headBob` (Settings → General "Head bobbing in the Backrooms", default 0.5, 0 = off; synced
  to the account), step-paced rise/fall + sway + a little roll in `Game.updateCamera`. `monster.js` = the monster's brain on the host (player
  id `'monster'`, team `'monster'` = snapshot team index 3, `use` = chasing): waits `lv.wake` s; its route search may cover the whole walking grid (`nav.n * 1.2`: the longest ways across the big maze need up to ~65 % of it; ~35 ms at worst); states chase (aims ahead of a running
  target), stalk (creeps up on someone far away looking the other way, charges when they turn or it's within 9 m), pursue (runs to where you
  were heading), search (4 nearby spots, in your direction first, listening at each), wander (towards players, more surely the longer it has
  no clue; stops to listen now and then). Hears sprinting (> 3.5 m/s) within `lv.hear` and walking within `lv.hearWalk`; catches on contact (`monsterKill`). The models in
  `models.js` are OUR OWN designs (the owner once asked for a known character from someone else's Backrooms videos; we declined to copy it).
  Sounds in `audio.js` (fluorescent buzz bed, clank/servo/slam, screech/grab). Account stats are not reported for this mode.
- Backrooms lives (PR #77): in Level 0 and Level 1 everyone has 3 lives (`BR_LIVES` in `server.js`): caught or fallen, you are back in the
  start room after 7 s; the game ends when everyone is out of lives, escaped or gone, and when everyone is dead the same level starts again
  5 s after the results. NOT in the Poolrooms: there, when everyone is dead, the Poolrooms start again (`brCheck`, `check_pool.mjs`).
  Leaving and coming back (owner's rule, v2.3) just costs ONE life (`brGone` remembers the leaver, `Server.brRejoin`): alive when you left =
  one life less, then back in the start room if any are left; caught and waiting to come back when you left = back in the start room (no
  extra loss); out of lives / escaped = you watch. In the Poolrooms (no lives) whoever was alive comes back in at the start; new
  friends still only watch there. `node check_rejoin.mjs` checks it on the real host code.
- Backrooms online takes 2–6 players (owner's rule; was 2–4): `RULES.br` in `config.js`. The lobby's Start is off outside that and says so, and `Server.startMatch` refuses too.
  Room size depends on the mode: `Server.roomMax()` (6 for the Backrooms and deathmatch, `CONFIG.maxPlayers` 4 for 2v2) — `HostNet` (`capacity`)
  and `server/server.mjs` turn the next joiner away; a room of 5–6 switched to 2v2 can't start ("2v2 takes 4 players at most").
  Every Backrooms level has 6 start spots (`brmap.js`, `garmap.js`, `poolmap.js`).
  Practice can still be played alone; Level 0's solo rules (`brSolo`) stay for solo Practice and for the last one alive. The HUD has no
  timer and no alive counter in the Backrooms (the top bar is hidden; only the task list shows).
- **Backrooms Level 1: the garage.** `LEVEL1_OPEN = true` in `main.js` (owner made Levels 1 and 2 public; set false to limit them to `LEVEL1_TESTERS` (`test123`) again)
  get a "Level" choice (Practice and lobby) and the run-on from Level 0's exit. Nobody else can reach it (`Server.startGarage()`).
  DONE: everything in the owner's brief except stage 8 (the final real-device test and hand-over).
  - `garmap.js` — ONE fixed layout (`resolveMap('garage', difficulty)`, theme `garage`, `world.def.gar` = the plan): 64 × 52 m, two floors
    (lower "P2" y 0, upper "P1" y `GAR.FL` 3.4; 3 m clear), about half Level 0's area. Rows of 0.5 × 1 m pillars, parking bays, two car
    ramps (`plan.ramps`, collision = 11 cm steps, drawn smooth; garview also draws a ramp's sides where it meets no more ramp — the tall back end under the top, seen from the lower floor, was see-through until v2.9), two stairwells, 7 side rooms (`plan.rooms`: attendant booths / storerooms,
    each with windows and a door; NEVER call them "safe rooms"), puddles on the lower floor (`b.water`), and the places for the order:
    `plan.fuse` (lower, north wall), `plan.crank` + `plan.shutter` (a door with `lock: 'shutter'`) + `plan.lift` (upper, north-west),
    `plan.start` (upper, south-east), `plan.log`, plus cars / cones / drain pipes. Each side room has furniture (`r.furn`: steel
    racks '_shelf' h 1.85, desks '_desk' h 0.76 — invisible collision, drawn by garview — and hook boards, drawn only) and fuse spots
    (`r.spots`: { x, z, y above the floor, on: shelf | desk | hook }).
    Doors have a floor now: `door.y` (`World.setDoor`, `pushOutOfDoor`, the host's reach check and `Game.doorTarget` all use it).
    Doors on different floors can share map cells (the roller shutter is right over store room 0's door; the Courtyard's flats are
    stacked): `World.setDoor` only adds / removes the '_door' span on its own floor (v3.7; it used to clear every door's in those cells,
    so opening that store room's door left half the shut shutter open: the creature walked into the lift and stood there for good).
    `node check_gar.mjs` (add `map` to print both floors): start, fuse box, crank, lift, every side room can be walked to; with every
    ordinary door shut the fuse box, the crank and every side room's door still can; with a room's door open each of its fuse spots is in
    reach from inside it (any 4 of the 7 rooms can hold the fuses); ramps alone and stairs alone both join the floors; the lift is shut
    off while the shutter is down, and the shutter stays whole when the store room's door under it opens or shuts (and that door when the
    shutter goes up).
  - `garview.js` (+ `garprops.js`: car / cone / pipe / rack / desk / hook board / fuse / fuse box shapes) — baked lighting like
    `brview.js`, per floor. Orange sodium lamps are baked into the vertex colours (always on); the white tubes' light is a separate
    attribute (`aTube`, one number per flicker group) switched by the `uTube` uniform, so tubes can be off / on / flickering with their
    light on the walls (`userData.setPower(on)`: OFF until all four fuses are in). No fog, no dark zones. Puddles: the floor is cut away
    and an upside-down copy of the ceiling, lamps, pillars and nearby cars lies under dark water (a cheap true reflection; people are
    not reflected, the copy neither). Also `setShutter(0…1)`, `setDoor`, `kickDoor`, `lightAt(x, z, y)`, `propLight` / `litGeo` /
    `propMat` (props keep their paint in a separate `aAlb` attribute, `garMaterial(params, true)`: their vertex colours are paint × baked light, and the flashlight used to take them as white — owner: "flash your light on objects, it turns white", v2.2), drips, `placeFuses(list)` / `showFuse(i, on)` (the fuses in their rooms, drawn 1.3× life size so they can be spotted),
    `setFuses(n)` (the box's 4 slot lamps: dark red → green, a fuse standing in each filled slot), `crankTurn(±1)` (the handle spins a
    whole turn for a good press, jerks back for a mistake).
  - The thing in the garage (owner's design, Nov 2026; it REPLACED the prop-disguise shapeshifter: no cars / cones / pipes, no "heap of
    lumps" true form, no tells). `shifter.js` — its brain on the host and the home server (`ShifterBrain`; Level 0 keeps `monster.js`).
    It only ever looks like a player in the game — a perfect copy: their suit, name patch, walk, footsteps, flashlight (on and off
    with theirs), even a fuse in their hand. Difficulty (`GAR_LEVELS`) changes only `first` (how long before it first strikes),
    `again` (how long it pretends after a take-over or a chase it gave up) and `chase` (how far, in metres, it chases), never tells.
    States: `pretend` (walks with a "mark" at a teammate's distance 3.5–9 m, sometimes stands at the edge of sight 14–24 m like a
    teammate who got lost; waits outside a side room its mark went into; jogs when they get away) → `stalk` (picks a victim:
    preferably alone / back turned / close / in a side room, never required; walks up like a teammate) → `chase` (lunges at 4.5 m, Level
    0's chase speeds `BR_LEVELS`, ramps and stairs, side rooms and forcing shut doors in 1.5 s; it may strike in full view of others)
    → `pursue` / `search` → `slip` (out of everyone's sight) → `form` (1.2 s, re-forms as someone else nobody is watching) → `pretend`.
    Rules: never in view of the player it copies (it lunges at them if they are within 6 m, else slips away; `seesMeSoon` also looks
    0.25 s ahead along both their ways, v3.7: it thinks every 0.12 s, and walking along a pillar's shadow edge it was in view between
    its looks and out of it at each one); it moves off if someone can
    see it and the real one together; it only takes a NEW look from someone it may copy (alive, inside); after a take-over it keeps the
    victim's look (they are dead). Side rooms are out of bounds (route cost ∞) unless it is stalking / chasing. The goods lift is always
    out of bounds. It hears doors, the fuse box, the crank (`hearNoise(x, z, range, y, loud)`): a noise while it pretends makes it walk
    with whoever made it and strike sooner. Its look travels in its weapon field: `s:copy:<id>:<still|walk|hunt|force>` (`~Name` = a
    made-up teammate), `s:take:<victim>:<was>`, `s:form:<new>:<was>`; `p.use` / `p.light` too.
    The take-over ("pulled inside", `SHIFTER.take` 3 s): `Server.monsterKill` → `brain.startCatch(q)` + kill weapon `shifter`
    (`{ take: 1 }`): no ragdoll, no kill feed, the victim loses a life (3, back in the start room after 7 s), their fuse goes back to
    its room. It stands still, then steps into where they stood and walks off as them. Nothing can stop it.
    Solo (one player in the game): a made-up teammate (`FAKE_NAMES` in shifter.js: Mara, Jonah, Tess…, never the player's name, the same
    one all game) walks with you and strikes the same way; after taking you it re-forms straight back into that teammate. If a friend
    joins, it slips out of sight and becomes a copy of a real player.
    `node check_shifter.mjs [easy|normal|hard] [minutes = 40] [seed = 1]` plays it fast (3 players, 2 players, solo; seeded random
    numbers, so a run can be repeated) and checks: only real players
    copied (made-up one only solo, never a real name), never long in view of the one it copies, strikes in view and out of view, take-overs
    last 3 s and it stands up as the victim, the victim back in the start room after 7 s, the HUD count unchanged, no side rooms while
    pretending, both floors used, solo walks near you, never stuck in one spot (2 min), never in the goods lift; and a player hiding in a side
    room with the door shut: it forces the door and takes them. Short runs skip what needs a long one, and say so: how often it strikes (10+
    min: on easy the 2nd strike can take 5 min), in view / out of view (15+ take-overs), how near the made-up teammate walks (a minute of it).
  - `shiftmodel.js` — how it looks (OUR OWN design): always `makePlayerModel('atk', name, false, 'hazmat')` animated by `animateModel`
    from the same movement as a real remote player (game.js `updateShifter` also plays its footsteps through the players' own
    `remoteSteps`, and its flashlight is drawn and lights the walls like anyone's). The take-over (`TAKE` timings, real clock, so a slow
    frame rate doesn't slow it): grab 0 s (four dark tendrils out of its chest, round the victim) · open 0.55 s (the upper body becomes a
    shell that splits down the front, two halves hinged at the back, wet black inside with ridges, strands across) · swallow 1.2 s (the
    victim pulled in and shrinking: game.js moves their model on the creature's own clock, `takePull`) · close 2.0 s · re-form 2.45 s
    (a ripple; at 2.7 s it has the victim's name on its back) · 3.0 s walks off. A sound for each stage (`takeGrab`, `takeOpen`,
    `takeSwallow`, `takeClose`, `takeForm` in `audio.js` `BRS`). If the host finishes first, the screen still plays it to the end. The
    victim's own screen: grabbed, looking at it, pulled towards the dark, black, then the usual death view. Re-forming unseen: a short
    ripple (`shiftSettle`). Only once it shows itself (hunting, forcing a door, a take-over) is it "felt": heartbeat, shake
    (`r.revealed`); never while it is a copy. The scoreboard shows whoever it looks like as alive and no catches.
  - HUD (game.js `updateHud`, hud.js `setMates` / `setCarry`): by the task list, a teammate count (`team` icon + number) = everyone alive
    and inside plus whoever it looks like (a made-up teammate only while you are alone): after a take-over the number does NOT drop (on
    purpose, it misleads); solo it shows 2. Under it the `fuse` icon while you carry one. Both sized by the screen like the task list.
  - The order (owner's design, Nov 2026): find 4 fuses → fuse box → crank → lift. Any one player can do each step. `Server.garSt` =
    `{ power, crank, fuses, inBox, rings }`; late joiners get `gar: { power, crank, n, fuses: [[room, spot, state, holder]] }` in the
    start message (state 0 in its room, 1 carried, 2 in the box).
    1 the fuses (`FUSES` 4): each game the host puts them in 4 of the 7 side rooms at random, each on one of that room's spots. E / the
    hand button within reach takes one (`{t:'fuseTake', i}` → host checks reach (2 m), one at a time → `{t:'fuseTake', i, id}`); you
    carry ONE (first person: your gloved hand holding it, bottom right, `setupCarry` in game.js; others see it in your right hand,
    `setHandFuse`). Taken, left or escaped: it goes back to its room (`Server.garDrop` → `{t:'fuseBack', i}`). At the box, E puts it in
    (`{t:'fuseIn'}` → `{t:'fuseIn', i, id, n}`), one at a time; E with no fuse only shows "Press E to put in a fuse". The fourth one in
    → `garPower` → `{t:'power'}`: the white tubes come on, the lift's lamp goes green.
    2 the crank: a rhythm game (owner's design). Without power: the brake (toast). With power, E / the hand button opens a ring
    (`{t:'crankOn'}` → the host makes this player's ring and answers `{t:'crankRing', zone, w, lap, turns}`; the ring starts when it
    arrives): a mark goes round once a `lap`, a bright arc (`zone` … `zone + w`) is the good part. Each press (E, a click or a tap; sent
    the moment it happens — `Input.onPress` — not on the next frame) is `{t:'crankTap'}`; the HOST judges it against its own clock for
    that ring (minus the player's ping and `ago` — how long the key / tap waited for a busy frame, from the event's timeStamp, at most
    0.12 s —, + 50 ms slack; presses less than 0.15 s apart are ignored; one turn per trip round; a missed trip is only counted
    0.12 s after the arc, so a held-back press can still make it): good = one
    turn (`1 / turns`, `{t:'crankTap', ok: 1}` + `{t:'crank', p}`), anything else = a mistake: the shutter slips back one turn (alone
    0.6 of one) with a loud clank (`{t:'crankSlip', id, p}`, sound `crankSlip`), it hears it from 35 m for 2 s. A trip with no press
    (from the second trip on) is a small mistake (half a turn). Never below 0 or above 1. Turns = `GAR_LEVELS.crank / lap` (8 / 13 /
    18 turns at 1.25 / 1.1 / 1.0 s a trip: 10 / 14 / 18 s for a steady good player); the arc is 17 / 12 / 8 % of the ring, 1.5× wider
    alone (`crankRule(level, solo)`). ANY number of players can crank at once, each with their own ring; every good press adds to the
    same shutter (two wind about twice as fast). The ring shuts when you walk away (> 2.3 m) and the shutter stays where it is. Anyone
    cranking is heard once a second (26 m). The ring (game.js `drawRing`, canvas `#crank-ring`): track, the bright arc, the mark, an
    inner line for how far up the shutter is; green flash for a good turn, red + shake for a mistake. Phones: the ring sits round ONE
    big tap button (`#btn-crank`, data-act use) in the hand button's place (the hand button hides meanwhile).
    3 the lift: with power on and the shutter up, standing in `plan.lift` = escaped (`{t:'escaped', lift: 1}`). Ending: you step in and
    turn round, the lift's own doors shut (`setLiftDoors`), it rides up, then the white "You got out." screen (`escapeScene.lift`,
    `delay`); the host waits 9.5 s before the results. The task list: Find the fuses (x of 4) (x = carried or in the box) / Switch the
    power on / Wind the shutter up / Get out. ONE explorer log (`LOGS[12]` in `brfx.js`: the fuses, the crank in time, "count us") on
    the wall by the start.
    `node check_gar_order.mjs` plays all of it on the real host code (1 and 2 players, every difficulty): fuses (reach, one at a time,
    back to the room when the carrier is taken, power only with four in), the crank (brake, good presses, a badly timed or too
    frequent press, slips, misses, never below 0 / above 1, walking away, two players twice as fast, alone with 4 good presses in 5
    still finishing), the lift, and Level 0 → Level 1.
  - Unlock and level flow. Escaping Level 0 yourself unlocks Level 1: `Game` calls `onEscape(0)` → `unlockBrLevel(1)` in `main.js` saves
    it on the device (localStorage `siteline-br-level`) and, logged in, on the account (`profiles.br_level`, only through the RPC
    `unlock_br_level` in `supabase.sql`; `syncUnlock()` on login copies it both ways; guests only have the device). Choosing Level 1:
    `#p-stage` (Practice) and `#lobby-stage` (lobby; the host's choice, `settings.stage`), shown only where Level 1 is allowed
    (`level1Allowed()`: `LEVEL1_OPEN` or the tester account) and locked ("escape Level 0 first") until the chooser has it unlocked. The
    host's game tells the room whether Level 1 may be played (`{t:'settings', l1}` → `settings.l1`; Practice: `cfg.l1`). With that set,
    escaping Level 0 carries straight on as one run: `Server.brCheck` → `startGarage(true)` 7 s later instead of the results (same
    players and room, the clock keeps going, everyone alive again, also those who died in Level 0). Stats are never reported.
  - No flashlight battery (the owner removed it): the flashlight in Level 1 never runs down, as in Level 0. No batteries on the floor, no battery bar, no `batt` message.
  - Level 1 is public (`LEVEL1_OPEN = true`, the owner's choice). Never done: its stage 8, a full test on a real phone and PC with
    real players (two-player run from Level 0's exit to the lift).
- **Backrooms Level 2: The Poolrooms (all three stages done).** Since the Courtyard went public (v3.7) the run ends in the Courtyard
  instead, and the Poolrooms are their own choice. Where Green Hills exists for the host (`ghOk`: everyone since v4.6), escaping the
  Poolrooms carries the run on into Green Hills (see **Green Hills**). Who can reach it: wherever Level 1 can be played (`level1Allowed()`: `LEVEL1_OPEN`,
  which is true, so everyone). Two ways in: (1) escaping Level 1 carries straight on into it as ONE run ONLY where the Courtyard doesn't
  exist for the host (`settings.cyOk` / `cfg.cyOk` false, i.e. `COURTYARD_OPEN = false` and not its tester; otherwise the run goes on
  into the Courtyard) (`Server.brCheck` → `startPool(true)`
  9.5 s after the last one takes the lift: same players and room, the clock keeps going, everyone alive again); (2) its own choice
  "Level 2: The Poolrooms" in the Level chooser (Practice `#p-stage`, lobby `#lobby-stage`), locked ("escape Level 1 first") until the
  chooser has escaped Level 1 (`level2Unlocked()`; the tester account can always pick it). The host checks it: the host's game sends
  `{t:'settings', l2}` and `Server` only accepts stage 2 when `settings.l2` (Practice: `cfg.l2`). Escaping the Poolrooms earns a small
  "✓ escaped" tick after its name (`stageName()`, `poolEscaped()`).
  Progress (one number, `brProgress()` in main.js): 1 = escaped Level 0, 2 = escaped Level 1, 3 = escaped the Poolrooms. Saved on the
  device (localStorage `siteline-br-level`, now the number) and on the account (`profiles.br_level` through the RPC `unlock_br_level`,
  capped at 3 — it was 1 before, so the owner had to re-run `supabase.sql`); `syncUnlock()` copies the higher one both ways on login.
  `Game.onEscape(n)` → `unlockBrLevel(n + 1)` (Level 0 → 1, the lift → 2, the hatch → 3).
  "Run complete": the host keeps each level's time in the run (`levelStart()` / `this.run`, `levelEnd` = when the last one got out; a
  restart after everyone died doesn't start a new level) and sends `run` + `runTotal` (the run's clock when the last one got out, rides
  between levels included) with `over`; `showBrOver` shows "Run complete", each level's time, the whole run, then the players.
  No joining mid-game: a friend who joins while the Poolrooms run watches (not spawned, `brDeath = 'late'`, "Joined to watch"); they
  play from the next start (a restart after everyone died). Account stats are not reported. Online it takes 2–6 players like the rest.
  - `poolmap.js` — ONE fixed, hand-made layout (`resolveMap('pool', difficulty)`, theme `pool`, `world.def.pool` = the plan), 64 × 52 m:
    ground floor deck at `POOL.G` 3 m (pools go down from there; their water at `POOL.WY` 2.88), flooded rooms (knee-deep, floor `POOL.SH`),
    upper floor at `POOL.U` 10 m (7 m higher), roof underside `POOL.ROOF` 12.8. West side (start): lane hall (Picture B: slanted wall with
    capsule windows), flooded hall + vaulted tunnels + dark dead ends (Picture C), kidney hall (Picture A), the start hallway (Level 1's lift
    doors at its east end, shut). East side (needs the bridge across the deep channel, stage 2): atrium with the Great Pool (open to the roof),
    slide hall + plunge pool, round stair tower (curved stair, `towerH`), galleries upstairs with NO railings, slide platform (three mouths),
    the grotto (only by the green slide), the exit tunnel under the Great Pool (opens when it is drained, stage 2). No doors anywhere.
    New world hooks (also used by the host): `b.body(info)` + `b.wet(...)` = bodies of water with their own level (`world.bodies`,
    `world.bodyAt(x, z)`; `waterAt` answers from them), and `mapDef.solid(x, z, r, y, step, h)` = shapes that aren't boxes (round pillars,
    round rooms, the pools' smooth curved edges), checked in `World.blocked`. Pillars never stand in the water (checked).
  - `poolview.js` (+ `poolfx.js` shaders, `poolprops.js`: valve wheels, the drain stand + gauges, floaties, the hatch) — the look: every surface's soft light is baked at load (white sky in windows/skylights + the
    sun's landing patches as lamps, with shadows, blurred fill) and then adapted to how bright the place is overall (`EXPO`: bright halls
    turned down as a whole so sun patches still stand out); the low sun (fixed, `POOL.sun`) comes through ONE shadow picture taken at load.
    The 5 cm mosaic (and faint 6×6 sheet seams) is drawn by the tile shader (exact grout filtering per direction: no shimmer, and a
    wall seen side-on keeps its 5 cm rows), damp shiny floor near water,
    caustics under water and dancing light on walls/ceilings above it (Medium up), teal depth tint, soft haze. Water: gentle swell + rings
    from people (`addRipple`), a real mirror picture on Medium up (`preRender`; Low uses the baked ceiling light instead), sun glints.
    Light shafts + dust specks (Medium up), people's shadows in the sun (Medium up: a small second shadow picture, layer `castLayer`).
    Curved parts are built on top of the grid: rounded pool lips + overflow gutters, round pillars, arches/capsules (`shapedHole`), vaults,
    coves where ceilings curve into walls, the slanted window wall, steel ladders, round floor drains, coloured slide mouths.
    Tiling is in WORLD metres everywhere (playtest fix pass, SL-xxx in the commits): flat faces use world (x, z) / (z, y) / (x, y)
    (stair treads, landing and slab undersides too, no more polar uv); pool edges use the world coordinate along straight stretches
    (`edgeU`, shifted by whole 30 cm sheets) and distance round bends; soffits run in the world coordinate through the wall. Tile
    sizes are constants in poolfx.js: `MOSAIC` 0.05, `CEIL_TILE` 0.15 (rooms with `ceil: 'big'`: hallway, atrium, slide hall,
    upstairs; plaster rooms keep plaster). The deck is cut with each pool's shape clipped to its room (`sdfDeck`; the Great Pool's box
    runs into the grotto), collision still uses the raw shapes. Skylights snap to the 0.5 m grid (the tower's four are 2 m circles),
    and one white sheet on the roof (ROOFT) closes every skylight shaft. No coves inside round rooms. The tower's top doorway floor
    stops exactly on the landing's outline (they overlapped at y = 10 and z-fought). Tone curve: fitted ACES (exposure 0.8) +
    a faint sickly grade (`uGrade`, with 'Picture shaders'). Baked AO (16 grid probes per vertex, `occlusion`, also `aOcc` for
    grime). High up only (`WEAR` define, per pixel): grime in closed-in places, puddles on damp floor. No missing / cracked /
    stained tiles (the owner removed them: "remove the dirty tiles"). Medium up: mist on the water, cove skirting at wall bases, frames round square skylights, rust decals under fittings
    (multiply blending).
  - `poolplay.js` — your first-person arms (`PoolHands`: breaststroke while swimming, hand over hand on a ladder's rails), `poolTint`
    (people's parts under the surface are seen through the water; `setWet`: a soaked suit is darker and shinier, dries over 90 s) and
    `PoolClient` (the level on your screen: applies the host's `{t:'pool', s}` state, plays `{t:'pfx'}` events, the use target and hold-E
    sends, throwing, the slide ride + its camera, floaties' bobbing, steam hiss; no wet footprints: removed at the owner's request, footstep sounds unchanged).
  - THE ORDER (Claude's design; the owner asked for 4 water-based steps, no hints, no logs, no map; later he asked for the side task list: Cross the channel / Heat the pool / Drain the pool / Get out, ticked from `PoolClient.done` in `poolplay.js` and kept ticked, names only, no how-to). Host side: `poolhost.js`
    (`PoolHost`, made in `Server.startPool`; runs in the host's browser and on the home server). Any one player can do each step.
    1 the bridge: pressure plates (`plan.bridges[].plates`, 1 m squares of blue tiles that sink 3 cm) raise a tiled bridge across the deep
      channel (`'need'`) while someone stands on one; alone (`brSolo`) it stays up `POOL_LEVELS.hold` s (9 / 7 / 5.5) after you step off.
      It never rises onto a swimmer; sinking with someone on it drops them into the water (safe, they swim round). `setBridge()` in poolmap.js
      adds/removes '_bridge' spans (host and players). A second, optional bridge (`'view'`) crosses the lane pool to the apse under its
      light well (`plan.well`): only a view.
    2 the steam: three valves (`plan.valves`: atrium wall, upstairs gallery on a post, the grotto — only reached by the GREEN slide), RED
      handwheels on brass pipes (owner's request). HOLD E / the hand button (sent every 150 ms of real time, counts 0.4 s) turns one over
      `POOL_LEVELS.turn` s (2 / 3 / 4); let go half way and it stays there. Owner: "just turn the valve" — NO puzzle any more: each valve
      heats its own lane of the Great Pool (`hotLanes(open)`: valve i → lane i; atrium = the drain wheel's side, upstairs = middle, grotto =
      the grotto's side), and once turned all the way it stays OPEN for good (can't be turned back; the E prompt goes away). All three are
      needed, so the green slide is always on the way. Soft wisps of steam rise off hot lanes (`steamMaterial`), and the grotto's basin
      always steams a little; three gauges on the drain stand show each lane's heat.
    3 the drain: every lane hot = the brass catch on the drain wheel swings away (`unlocked`); HOLD E turns it (`turn × 2.5` s, stays where
      left; locked it rattles, no words). Then the Great Pool empties over 10 s for good (`DRAIN_SECS`, host sets `great.y`), revealing the
      tunnel in its south wall.
    4 the exit: through the tunnel, up the exit ladder in the shaft (`plan.exit`), out through the white hatch (feet ≥ `hatch.out`):
      `{t:'escaped', hatch: 1}` → `Game.escapeScene.hatch` (you rise into the light, white "You got out.", the water sounds give way to wind
      and birds: ambience `poolout`). Each player gets out on their own; the others see them climb into the light.
    Falls: more than 6 m (`FALL_KILL`) onto a hard floor kills — your game sends `{t:'fell', h}` on landing, the host checks you really were
    that high in the last 4 s and that you didn't land in water at least waist deep (a drained pool doesn't count) → kill weapon
    `poolfall` (ragdoll, no blood, "You fell too far"). Everyone dead → the Poolrooms start again 5 s later (the run's clock keeps going).
    Slides (`plan.slides`, `slideCurve()`): walk into a mouth on the slide platform → a ~5 s first-person ride down the tube (`RIDE_SECS`,
    camera leans into the bends, dark inside with joints flashing by, light at the end), then you shoot out over the water (red → kidney
    hall, blue → plunge pool, green → the grotto). The tubes run inside solid wall all the way (checked); the outlets are built along the
    same path. Others: the rider vanishes into the tube (`{t:'slide'}`) and shoots out ~5 s later.
    Floaties (`plan.floaties`: a red-and-white ring, a yellow one): host physics in `PoolHost.ringStep` (drift + bob on water, pushed by
    swimmers, thrown arcs that bounce off walls and pillars, rest on floors, lost for good on the roof); E / hand button picks one up,
    fire / the aim button (shown in `pool-ring` mode) throws it. Rubber squeak / thump sounds.
    Sounds (all synthesised, `POOLS` + `playPool` in audio.js): plate clunk, stone grind (bridges), valve squeak + clank + pipe gurgle,
    steam hiss, catch unlock, drain rush, slide whoosh + rushing water, splashes, strokes, rubber, wet tile footsteps (`STEP.tile`).
    Interaction prompts only say how ("Hold E to turn the wheel", "Press E to pick it up"), never what to do.
  - Movement (game.js `poolWater` / `poolFloat` / `poolLadder`): walk 2.7 / sprint 4.5 as in the Backrooms, knee-deep water hardly slows
    you, deep water = swimming at 80 % of a walk (head up, the camera bobs; falling in is a splash, never a landing), you climb out at
    ladders (push towards one) or the lane pool's steps ONLY — climbing out over a pool's edge is OFF (owner's later request; `EDGE_CLIMB = false` in `Game.move`, the code below is kept unused; `Game.poolUnstick` moves you to the nearest free water if you fall in right by a pool's side or a wall — you used to land inside the edge and could not swim; the same for a DRY drop (v2.1, owner: "jumping into the empty pool on the ledge makes you stuck": off the drained Great Pool's lip you landed inside its curved side, which only blocks below the deck): after every move, below the deck in a pool and boxed in → the nearest free spot (`poolUnstickSpot` in poolmap.js, shared with `check_pool.mjs`, which drops in from all round the drained pool); `Game.poolEdge`: swim up against the
    side and keep pushing: hands on the edge, up and over in 0.8 s) except onto the three edges the order needs (`plan.noClimb`: the
    channel's far bank, the grotto from the Great Pool, the apse's deck; `check_pool.mjs` models edge climbs and proves the order still holds). Jumping IS allowed here (normal jump). Phones: the jump button jumps; the run
    button (`#btn-inspect`, moved next to it in `pool-mode`) sprints while held (`input.runHeld`). No flashlight, no map, no hints (the task list at the left shows the four steps)
    (only the move keys for the first seconds). Others see you swim (breaststroke, frog kick) or climb (`animateModel` `swim` / `climb`).
  - `node check_pool.mjs [map]` walks and swims the whole map with no graphics: the start side is all reachable, nothing past the channel
    without the bridge, everything (both floors, every ladder, plate spot, valve spot, slide mouth) with it, the grotto only by the green
    slide and you can get out of it, nobody can get stuck anywhere, the exit only once the Great Pool is drained. `map` prints both floors.
    It also checks every slide tube runs inside solid wall, and plays the whole order on the real host code with pretend players (1 and 2,
    every difficulty): plates and bridges (solo hold, never onto a swimmer), wrong valves don't unlock, undo, the drain, the hatch, falls
    (deadly onto floor, safe into water), floaties, slides, everyone dead = start again.
- **The Courtyard (built in four stages from the owner's brief; v3.3 = stage 1: the place and its look; v3.4 = stage 2: the arrival,
  the keys, the trapdoor; v3.5 = stage 3: the figure, and fewer rooms; v3.6 = stage 4: the lobby choice and the run; v3.7 =
  released).** A Backrooms level after Level 1 (the garage): run order Level 0 → Level 1 → the Courtyard (the Poolrooms stay their
  own choice). **PUBLIC since v3.7 (owner: "release" it)** — the photo layout: `COURTYARD_OPEN = true` / `courtyardAllowed()` /
  `courtyardOpen()` (allowed + Level 1 escaped) in `main.js`; still locked for each player until they have escaped Level 1. Setting
  `COURTYARD_OPEN = false` limits it to `COURTYARD_TESTERS` (`test123`) again. **The galleries layout is test-account only** (owner:
  "make the old courtyard only for test123"): `GALLERIES_TESTERS` (`test123`) / `galleriesAllowed()`.
  Where to choose it: the Level choosers, Practice `#p-stage` and lobby `#lobby-stage`: "The Courtyard" = stage 3 (the photo layout),
  "The Courtyard (galleries)" = stage 4 (hidden unless `galleriesAllowed()`; lobby: unless the room's `settings.cyGal`); "locked
  (escape Level 1 first)" until `courtyardOpen()`. The room's settings (only the host's game sends them; friends in a host's room play
  along): `cyOk` = the Courtyard exists for this host, `l3` = the host may start in it, `cyGal` = its galleries version (needs cyOk;
  cyOk needs l1; dropping l1 drops them all; the server takes stage 3 only with l3, stage 4 only with l3 + cyGal (dropping cyGal
  turns a stage 4 choice into 3), and starts it from `startMatch`). Practice: `cfg.cyOk` / `cfg.l3` / `cfg.cyGal` (stage 4 without
  cyGal starts the photo layout). THE RUN: where cyOk
  is set, the garage's lift carries the run on into the Courtyard (`Server.brCheck` → `startCourtyard(true, false, 'photo')` 9.5 s
  after the last one takes the lift: same players and room, the clock keeps going, everyone alive again with 3 lives, the arrival
  plays); without it, into the Poolrooms as before. Escaping the Courtyard ends the run ("Run complete" with each level's time,
  `showBrOver`); `Game.onEscape(3)` → a "✓ escaped" tick after its name (localStorage `siteline-cy-escaped`, this device only: the
  account's `br_level` is untouched). `Server.startCourtyard(carry, again, style)` (`this.cy`, `this.cyStyle`). Online 2–6 players
  (`RULES.br`, `roomMax()` 6), Practice alone; 3 lives, leaving costs one (back in the lift, no arrival); stats never reported.
  `node check_cy_run.mjs` (~5 s, seeded): the room's settings, 2–6 online and both layouts from the lobby, the garage lift → the
  Courtyard (and → the Poolrooms without cyOk), one whole run alone (Level 0 → garage → Courtyard → "Run complete", levels 0, 1, 3),
  leaving and coming back, and 18 whole games with the figure loose (1, 2, 4 players × every difficulty × both layouts; pretend
  players who just fetch the keys win about 3 in 4) checking nobody is caught in the lift car or just after coming back, the figure
  never stands on the open trapdoor, no key stays in a caught hand. `this.cy` (server and `game.js`) must be excluded wherever code
  means "Level 0" (`!this.gar && !this.pool && !this.cy && !this.gh`).
  THE ORDER (owner's design; stage 2): task list "Find the keys (x of N)" (x = carried or in the trapdoor) / "Take the keys to the
  trapdoor" / "Open the trapdoor" / "Get out". N = `keysFor(players)` = 2 per player at the start (a late joiner doesn't change it).
  The host (`startCourtyard`: `this.cySt = { keys, total, n, open }`, `pickKeys`) hides them in different rooms, the floors in turn in a
  random order (2 keys = 2 floors, 4+ = every floor), a flat with no key first, each on one of its room's spots. A player holds ONE key
  at a time: `{t:'keyTake', i}` (host: still there, nobody's carrying one, within `KEY_REACH` 2 m, height −0.3…2.3) → `{t:'keyTake', i,
  id}`; `{t:'keyIn'}` within `TRAP_REACH` 2.4 m of the trapdoor's middle → `{t:'keyIn', i, id, n}`; the carrier caught, leaving or
  out → the key goes back to its room (`cyDrop` → `{t:'keyBack', i}`). The last key in → `TRAP_DELAY` 1.4 s → `cyOpen` →
  `{t:'trap', open: 1}`; `setTrapOpen(world)` makes its square a pit (host and players: you fall in) and `cyTick` counts anyone over it
  (centre within the square less 0.2 m, y ≤ 0.5) as out: `{t:'escaped', trap: 1}` (standing on it as it opens = through it). Start
  message: `cy: { keys: [[room, spot, state, holder]], n, total, open }` (state 0 in its room, 1 carried, 2 in the trapdoor). Client
  (`game.js`): `cySt`, `myKey()`, `keyHeldBy()`, `keyTarget()` (1.55 m, in front), `useTarget` kinds 'ckey' / 'trap' (2.1 m; NOT 'key',
  that is Level 0's), hints "Press E to take the key" / "Press E to put the key in" / at the trapdoor empty-handed only "Keys: x of N";
  the key in your gloved hand (`setupCarry(keyMesh)`) and in others' right hands (`setHandKey`), HUD carry icon `key` (icons.js).
  cyview.js: `keyMesh()` (brass), `placeKeys(list)` / `showKey(i, on)` (1.45× life size), `setTrapKeys(n, total)` (a ring of keyholes on
  the lock plate, a key standing in each filled one), `setTrap(k)` (game.js swings it up 0.9 s after the `trap` message: the bolts first,
  sound `trapOpen`), a 30 m open-topped shaft under it. Ending (`escapeScene.trap`): over the hole, down through it looking down, then up
  at its square of light shrinking away, the white "You got out." (`… in the Courtyard`); the host waits 7 s before the results. Sounds
  `keyPick`, `keyIn`, `trapOpen`, `liftArrive`, `liftDoors` (audio.js `BRS`).
  THE ARRIVAL (owner's design; stage 2): only from the start message's `arrive: 1` (`Server.cyArrive`, set just for that broadcast: the
  level's start and every restart; never a respawn after a catch, never a late joiner). `Game.arriveStart/arriveStep/arriveEnd`, timings
  `ARRIVE` in game.js (~5.7 s): the car starts 8 m down the shaft and slows to a dead stop level with the courtyard (`setCar(y)`, the
  camera rides it: `arrive.carY`; anyone else standing in the car rides up with it on your screen), a clunk + shake, its doors (each leaf
  has a tall window by the meeting edge: you see the shaft's beams and the garage's P2 / P1 landing doors go by, then the courtyard
  come into view) slide open (`setCarDoors`), you step 2.8 m out and look up at the walls and back down. No control meanwhile (all
  input eaten in `updateLocal`; Esc still pauses); after 2 s any key, click or tap skips to the end (`arriveSkip` listeners; "Press any
  key to skip" / "Tap to skip"). Its clock only runs while not paused (it waits behind the "Ready?" menu). `body.cy-arrive` hides the
  HUD and touch buttons. The courtyard ambience starts at the end (not in the constructor). Spawns are 6 spots in the car, facing out.
  TWO LAYOUTS (owner: "keep the other version", then "remake it like the photo"): variant `"<style>:<difficulty>"` (`cyVariant`,
  `cyStyle` in `cymap.js`; `resolveMap('courtyard', v)` in `maps.js` picks the file):
  - `photo` (the default, `cyphoto.js`, from the owner's reference photo): plain pale walls, 8 storeys of 1 × 1 m windows in an even
    grid 2.5 m apart (most dark, ~10 % lit warm), a frosted glass roof at 25.6 m, grass panels with paths (corners → a path round the
    circle, a cross through the middle; one ground picture `courtTex`), the wooden circle with the trapdoor (`plan.trap` 31–33 × 26–28).
    No balconies or outside stairs: each block (11 m deep) is wall 0–0.5 · rooms 0.5–5 · corridor 5.5–7.5 (`plan.halls`, a ring round
    the building on every floor) · back rooms 8–10.5 (none any more: `back` is never set). Four stairwells (`plan.wells`, two flats' width, a doorway onto the
    courtyard at the bottom and onto the corridor on every floor, lane A by the windows to a half landing, lane B back; a railing on
    the top floor where lane A would start). Flats you can enter: ONE a side per floor (owner: "make less rooms", v3.5; `plan.units`
    `open`), door from the corridor, real window holes onto the courtyard; the rest are locked (solid behind a pane). 16 rooms.
  - `galleries` (the first version, `cymap.js`): roof at 20 m with skylights, galleries round floors 1–3 with railings, two long open
    stairs (west, east), a closed stairwell in the north block, raised grass beds, trees, bushes, benches, lamp posts; 16 rooms (one
    flat a side per floor, its front room only: `hasBack: false`, v3.5; it was 64).
  Both: 64 × 54 m, courtyard walls x 12/52, z 12/42; floors f 0–3 at 3.2 m (`floorY`, `floorOf`); flats 5 m wide (`rectOf` /
  `pointOf` / `outward`: a block's own frame, u along the wall, w into the block); furniture is '_furn' collision with key spots
  (`room.spots`, hook boards `room.hook`); doors are world doors (`door.unit`, `door.part`); the lift car (3 × 3 m, `plan.lift`) in the
  middle of the south wall is the start room (6 spawns), its shaft runs up the wall behind '_glass' (see-through, `pen`).
  `keysFor(players)` = 2 each (stage 2 hides them). `cyview.js` draws both (theme `courtyard`, `mapview.js`): baked light from a
  0.5 × 0.25 × 0.5 m voxel copy of the world (`occ`; '_post'/'_trunk'/pen spans/doors don't block; the photo's '_ceiling' doesn't
  either): sky rays (24, or 4 inside the blocks; the photo's courtyard is solved without stepping: `skyRay`), lamps (`plan.lights`:
  bulbs, lit windows, wall lamps, posts; lamp lists per 4 m square `near4`), bounce spread through open space per storey; `cyMaterial`
  (vertex colours + `aAlb` paint for the flashlight). `userData`: `setDoor`, `kickDoor`, `lightAt`, `dimPeople`, `propLight`, `setTrap(k)`,
  `setCar(y)`, `setCarDoors(k)`, `car`. NOT `setKey` (that is Level 0's brass key). Loads in ~1.5 s on a PC. Audio: `ROOMS.courtyard`,
  `AMB.courtyard`. `node check_courtyard.mjs [map] [galleries]` checks both layouts × 3 difficulties: start, trapdoor, every room and key
  spot, every corridor / gallery, doors shut, each way up alone joins every floor, a player-sized walk (0.25 m steps, real collision)
  never falls > 1 m, the figure's routes. `node check_cy_order.mjs` plays the order on the real host code (1, 2, 4 players; both
  layouts; every difficulty): key count and spread, reach, one at a time, a carried key can't be taken, caught / leaving carriers' keys
  go back, lives (caught = back in the lift after 7 s, no arrival again), late joiners (no arrival, the same N), the trapdoor only from
  beside it, opening only after the last key and the delay, dropping through it, the results (run time incl. level 3), and everyone
  out of lives → results → the Courtyard again 5 s later with the arrival (the figure is kept still there).
  THE FIGURE (owner's brief; stage 3, v3.5): our own design, NOT Level 0's tall machine. `figure.js` = its brain (`FigureBrain`, host and
  home server; player id 'monster', made in `startCourtyard` BEFORE the doors are shut, so its walking grid has them open; starts at
  `plan.monster`, high up and far from the lift). `FIG_LEVELS` by difficulty: chase speed = your sprint × 1.05 / 1.10 / 1.15 (like
  Level 0), sight 18 / 24 / 30 m (chaseSight, fov), `lose`, hearing sprinting 13 / 17 / 21 m and walking 3 / 4 / 5 m (a floor between
  halves it), wake 30 / 20 / 12 s, search spots, `warn` (s between window warnings). `FIG`: walk 1.6 m/s, search 2.7, lunge ×1.1, reach 1 m,
  eyes 2.35 m, the stare 0.6 s, forcing a door 1 s / opening one 0.8 s, standing over a catch 2.4 s, 7 s at a window, `safe` 4 s, `leave` 18 m.
  States: wait → roam (random places on every floor, often near a player, 35 % into a flat; more so the longer it has no clue) /
  investigate (a sound) → notice (stops dead, head snaps round, `{t:'spotted'}` → sound `figSee`) → chase (aims ahead) → pursue (where
  you were heading) → search (`lv.search` places there, the way you went first, stopping to listen) → roam. It sees through window
  holes and open doors (`world.los`; a flashlight makes you visible 1.3× further). Window warning (owner: "sometimes stands in a lit
  window as a warning"): every `warn` s it walks to a LIT flat's real window near a player (one they can see, if possible; never a
  dark one: black on black is invisible) and stands bent down looking out (mode 'window') for 7 s; it only comes for someone who
  gets close meanwhile. Doors: roaming, it opens a shut door its route goes through quietly (`toggleDoor`); after someone, it bangs
  on it (`doorKick`) and forces it (`forceDoor`) in 1 s. It hears doors, a key going into the trapdoor (16 m) and the trapdoor opening
  (40 m) (`hearNoise`). THE LIFT CAR IS SAFE: it never goes in (route cost ∞) and can't see, hear or catch anyone inside; someone
  just back up (`p.spawnedAt`, set in `brSpawn`) is left alone `FIG.safe` s after stepping out, and after a catch it walks `FIG.leave`
  m away (state 'leave') — without that it camped the lift doors and caught people as they came back. It never goes onto the open
  trapdoor (`overTrap`; if it swings open under it, it steps off the nearest edge: `offTrap`), and only grabs with a clear line at chest AND knee height (never through a window, over the sill).
  Its mode travels in its weapon field `m:<idle|look|walk|search|run|notice|open|force|window|catch>:1`, its head angle in `pitch`.
  The catch: `Server.monsterKill` (cy branch) → `brain.startCatch` + kill weapon 'figure' with `{ rip: 1, yaw }` (a life lost as
  usual; `brCaught` = 6 s before the results if it was the last one). On every screen (`game.js` `ripStart` / `ripStep`, timings `RIP`):
  the victim's ragdoll is gripped STIFF (`ragdoll.js` `grip` / `carry` / `letGo`: every part kinematic — pinned by one point a limp
  body flipped over the pin), lifted by the shoulders to in front of it (1.55 m up, 0.95 m out; at most 4 m/s so a slow frame can't
  throw it), shaken, and at 0.72 s let go and pulled apart: `ragdoll.dismember(id, yaw)` drops the shoulder and hip joints and flings
  the arms out to its sides and the legs down and away; the torso and head topple away. No blood. Sound `rip`; `figSee`, `figStep`
  (from its own step clock, `model.stepHit`) in `audio.js` `BRS`. The victim's own screen (`ripMe` in `updateCamera`): from their
  ragdoll's head, looking up at its head, black from 0.68 s, the usual death view at 2.4 s. Kill feed: skull icon. `figmodel.js`:
  `makeFigureModel()` (~2.6 m of matt black flat-shaded facets, too thin, arms past its knees, three-fingered hands, a faceless
  shard of a head tipped to one side; `monster: true, figure: true`, `handL` / `handR`) and `animateFigure(m, dt, { speed, mode, duck,
  lookYaw })` (an even long stride with the step clock, both arms reaching out when it runs, dead still then a sharp head twitch,
  bent at a window, ducking under door frames, hammering doors, the catch pose in step with `RIP`). Heartbeat / shake / rumble come
  from `brfx.updateDread` (its distance now counts a floor between as well). `node check_figure.mjs` (~3 s, seeded) checks both layouts:
  the wake time; 10 min of roaming (every floor, flats, the stairs, doors opened quietly, never the lift car, never falling); sight
  through a window, not behind its back; hearing; chase speed per difficulty; the catch (kill 'figure' + rip, a life, back in the lift);
  walking away after; the lift car safe; forcing a shut door to get someone; no catch through a window; the window warning; the open
  trapdoor; four wandering players for 6 min (never caught in the lift car or just after coming back); how long its thinking takes.
- **Green Hills (a Backrooms level after the Poolrooms; owner's brief, built in 4 stages; v3.9 = stage 1: the place, its
  look and the door out; v4.0 = stage 2: closets and locks; v4.1 = stage 3: day and night, the things from the sky, one
  life a night; v4.2 = stage 4: the run from the Poolrooms — all four stages done; v4.6 = released).** **PUBLIC since v4.6
  (owner: "release green hills")**: `GREENHILLS_OPEN = true` / `greenhillsAllowed()` / `greenhillsOpen()` (allowed + the Poolrooms
  escaped; the tester `GREENHILLS_TESTERS` = `test123` always) in `main.js`; still locked for each player until they have escaped
  the Poolrooms. Setting `GREENHILLS_OPEN = false` limits it to the tester again (the same pattern as the Courtyard). Level
  choosers: stage **5** "Green Hills" (Practice `#p-stage`, lobby `#lobby-stage`; "locked (escape the Poolrooms first)" until
  `greenhillsOpen()`). The room's settings
  (only the host's game sends them; friends in the host's room play along): `ghOk` = Green Hills exists for this host (needs
  l1), `l5` = the host may start in it (needs ghOk); the server takes stage 5 only with l5 (dropping l1 / ghOk / l5 drops it).
  Practice: `cfg.ghOk` / `cfg.l5`. `Server.startGreenHills(carry, again)` (`this.gh`; run level **4** in "Run complete": NAMES[4]
  in `showBrOver`); escaping it → `Game.onEscape(5)` → a "✓ escaped" tick (localStorage `siteline-gh-escaped`). Online 2–6
  (`RULES.br`), Practice alone; stats never reported. THE RUN (stage 4): where the host's game says Green Hills exists
  (`settings.ghOk` / Practice `cfg.ghOk`), escaping the Poolrooms carries straight on into it as one run (`Server.brCheck` →
  `startGreenHills(true)` 7 s after the last one out of the hatch: same players and room, the clock keeps going, everyone in
  again, noon on the first day; the lobby's Poolrooms line says "then on into Green Hills"); without ghOk the run ends in the
  Poolrooms as before (now only if `GREENHILLS_OPEN` is set back to false). Out through the door → "Run complete" with the
  Poolrooms (2) and Green Hills (4). Never done: a full test on a real phone and PC with real players.
  - Day and night (stage 3, owner's design): `ghhost.js` `GhHost` (host; made in `startGreenHills`, `Server.ghTick(dt)` ticks
    it): phases day → warn (the last `GH_CLOCK.warn` 20 s of a day: `GH_DAY` 300 / 240 / 180 s by difficulty, warning
    included) → dusk 2.5 s (the sun drops) → night 20 s → vanish 1.4 s (they go) → dawn 3.2 s (the sun comes back) → day;
    `{t:'ghTime', ph, dur, n}` at each change (n = nights so far); the start message's `gh.time` = `state()` for late
    joiners. The sun stays at its noon peak all day; the ONLY warning is the sky's low rumble (BRS 'skyRumble', 21 s) —
    no clock, nothing on screen. Night: `GH_MON.levels` 44 / 50 / 56 of them (speed 6.4 / 7.2 / 8 m/s; you sprint 4.5)
    drop from 45 m: 8 round each player outside (25–70 m off), most of the rest round houses where someone hides (they
    walk its halls to and fro past the closets: `HOUSE_NAV.loops`, stopping outside them), others near the players. Each
    goes for the nearest player not in a closet (prowlers only within 30 m), round houses outside (`steer`: the corners of a
    house's box 1.4 m out), over fences (they step 1.3 m), into a house only by its front door (`door()`: shut → opened at
    once; locked → `doorKick` every 0.75 s and broken open after `GH_MON.bash` 3 s, unlocked), then along `HOUSE_NAV` (21
    places in the house's frame, shortest walks precomputed: `NEXT`) at ≤ 5.2 m/s. Touching (≤ 0.8 m, same house or both
    outside) = `Server.ghCatch` → kill weapon 'ghmon'. Closets: never opened, never targeted. Sent as `{t:'ghm', m:[x·10,
    y·10, z·10, yaw·100, state]…}` 10 times a second (state 0 waiting, 1 falling, 2 about, 3 gone).
  - One life a night: caught → `respawning`, `ghWait = 'night'`, `ghBack` = where you fell; at the morning (`GhHost.morning`)
    back there (`Server.ghRespawn` → 'spawn'). Everyone still in the hills caught in the same night → the level is lost
    (`brCheck` → "Nobody made it out" / "Some of you escaped", starts again 5 s later). Joining (or coming back) by day:
    next to a teammate (`ghMateSpot`); in the dark: in the morning (`ghWait = 'late'`). No lives otherwise (leaving costs
    nothing but time).
  - Screens (`ghplay.js` `GhClient`, `game.ghc`): the sun's height and the daylight per phase → `ghview` `setSun(elev, k,
    warm)` (sun + sky + hemisphere + fog to black; a short red glow as it drops / rises), `scene.environmentIntensity`; the
    rumble at 'warn', the wind stops at dusk and comes back by day; them: an InstancedMesh of tall black figures (only
    seen in a torch beam) and red eyes as Points (fog-free, at least 4.5 px, a red streak above them while they fall),
    0.12 s behind the host's updates; landing thuds, footsteps of the 3 nearest, a scream where someone is caught, your
    heartbeat within 22 m (`near` → `monsterDist`). The closet's gap shows their eyes going past; its slats show no light at
    night (`--slat`). Flashlights brighter here (20 / 17); hint "Pitch black: press F for your flashlight"; dead: "They got
    you. You'll be back in the morning". Ragdolls lie on the hills (ragdoll.js: a slab along the slope under each 5 m
    square, `addMapAround`).
  - Closets (stage 2, owner's design): E / the hand button at a free closet's door (≤ 1.8 m, its own floor) → `{t:'hide', i}`
    → the host puts you inside (`p.hide` = the closet door's index, `ghSt.hide` Map door → player; your position, light off),
    broadcasts `{t:'hide', id, i}`; ONE player a closet ("Someone is already hiding in there"); closet doors are never
    toggled (`ghDoor` ignores them) and stay shut in the world, so nobody walks in. While hidden the host ignores your
    position (`onState`), no flashlight (`light`), snapshot flag 128 (others don't draw you, `r.hidden`). E again →
    `{t:'unhide'}` → out in the hall in front of it (`hx(h, 6, 5.25)`). Caught / left / back at the start frees it
    (`ghRelease` → `{t:'unhide', gone: 1}`). Your screen (`ghHideMsg`, `ghView`, `ghHold`): the camera in the closet's doorway
    looking out, its own leaf not drawn for you (`userData.hideDoorLeaf`), `#gh-closet` = black with a thin gap by the
    door's edge (and faint slats) — the gap shows what passes outside (stage 3: red eyes); you can turn your head ±0.6 rad
    to peek; the closet door opens and shuts on everyone's screen (picture only). Hint "Hidden in the closet · E to come out".
  - Locks (stage 2): a house's front door, once shut, can be locked from inside: R (the reload key) or the padlock button on
    phones (`#btn-lock`, data-act reload; shown while `Game.lockTarget()` ≥ 0) → `{t:'lock', i}` → host `ghLock` (only
    `ghInside(p, house)`: within its footprint, on its floors — hiding in its closets counts) → `{t:'lock', i, on}` (sound
    'bolt'), `door.locked`. Locked: from outside it won't open ("Locked from inside" + rattle) or unlock; from inside E opens
    it (drawing the bolt first) and R unlocks it. A locked house with nobody alive inside unlocks itself after 3 s
    (`ghSt.empty`). Start message `gh: { hide: [[door, id]], locks: [door] }` for late joiners. (Stage 3: it holds the
    things back only 3 s.)
  - `ghmap.js` — ONE fixed layout (seeded; `resolveMap('greenhills', difficulty)`, theme `greenhills`, `world.def.gh` = the plan).
    The land is 3000 × 1000 m (x west → east). The ground is a height grid every 2 m (`plan.H`, `heightAt` = bilinear): separate
    round domes h·(1 − 3d² + 2d³) on a jittered 150 m grid (owner: "nice and round, not bumps"), moved off the main road so
    it winds between them (`mainCtrl`), + a long swell; the west edge is a plain
    where the hills begin, the door's hill in the far east is the highest. Then carved in: the roads (a main road winding east
    from beyond the west edge to the foot of the door's hill, side roads off it ending among houses; a road's height = the hills
    smoothed along it; flat to the kerb, then a bank back to the hillside), each house's pad, the water tower's and the door's
    hilltops. Heights are quantised to 0.1 mm and only + − × ÷ sqrt decide where things go (`len2`, not Math.hypot): the same
    map in every browser and on the home server. `def.ground` = heightAt and `def.sparse` (see world.js below). `baseAt` /
    `plan.outsideAt` = the hills round the land (drawn, out of reach). Houses: hamlets of 2–4 along the main road (facing it),
    2–3 at each side road's end, ~10 alone on the hills; each faces one of 4 ways on the 0.5 m grid; `rank` decides which stand
    (`GH_LEVELS`: easy all ~49, normal ~41, hard ~30; the first of every hamlet always). `HOUSE` = the one plan for every house
    (its own frame: u along the front 0…10, w front → back 0…8; `hx` / `hz` / `hrect`): two storeys (`GH.storey` 3 m), a hall
    with the stairs on its left (v5.0: 1.5 m wide, u 3.5…5, 8 steps of 0.375 m, w 1…5; the stair hole runs from the front wall, w 0.5…4.5, so there is head room all the way up — players got stuck between the ceiling and the stairs; the upstairs walkway is u 5.5…6.5 beside a rail at u 5…5.5), living room / kitchen downstairs, landing + walkway (railing round
    the stair hole) + two bedrooms upstairs, and exactly TWO closets (`HOUSE.closet`, 1 × 1 m inside, door 1 m wide facing the
    front, `closetDoor`) at the back of the hall, one on each floor in the same spot. World doors per house: the front door
    (`role: 'front'`) and the two closets (`role: 'closet'`, `floor`, `inside`), all start shut; `closetsOf(world)`. White
    picket fences ('_fence' cells, 0.95 m: no stepping over, no jumping here) round about half the yards (a gate at the door) and
    along stretches of the main road; stop signs where side roads meet the main road and at its end ('_post'); the water tower
    (legs '_post'). The way out (`plan.door`, `world.exit`, `role: 'exit'` door, frame '_frame'): a door standing alone on the
    farthest hilltop, facing west (n = −x). Spawns: 6 on the main road 34 m in from the west edge (with y).
  - `ghview.js` — the look (owner's 3 pictures, our own version): the ground in 4 nested grids (2 m round you, 4 m, 16 m for the
    land + 960 m round it, 64 m far hills), each hiding its middle where a finer one is drawn (`uHole`, vertices dropped) and
    skirted; the two near ones follow the camera (`follow`). Low graphics: smaller/coarser near grids. Grass (v4.3 owner's photo for the
    texture; v4.4 the colour from the owner's picture of sunny hills by a road, which replaced five colours given in v4.3):
    `grassTex` is a real colour picture in `GRASS_PAL` (light yellow-green 110,116,56 / sage 106,120,66 mid, 82,90,40 dark,
    74,76,36 olive, 152,152,58 yellow sheen) with the photo's look: longer grass lying over one way = soft streaky clumps
    along u, faint blades, a few pale specks; sampled at 2.8 m and (coarser) 23 m, in two directions blended by `patchTex` (never
    stripes); far off its average (`uAvg`); `GH_SAT` 0.87 takes a little saturation off so the screen shows the owner's colours
    (on screen at High: mean ≈ 110,115,53, like the owner's picture). Vertex colours (`GRASS`) only lighten / darken it across the hills; big soft patches
    (`patchTex`). No mowing bands any more.
    v4.5 (owner: "make it look really good like in the image", a picture of sunny grassy hills by a winding road):
    - `ghgrass.js` — real grass blades round you (`buildGrass`, `RINGS` by `gfx.effects`: High 3 rings out to 60 m, ~100k blades
      in view; Medium 2 rings to 30 m, ~40k; Low 2 rings to 22 m, ~20k). Each ring = one patch of blades (a tile 2 / 4 / 8 m
      square, `InstancedBufferGeometry`) drawn once per tile the camera can see (CPU frustum test per tile every frame; tiles fixed
      in the world, each flipped / turned its own way by a hash). Everything else in the vertex shader: height from a float picture
      of the land (2 m, the same heights the ground is drawn with, `texelFetch` bilinear, + 128 m past the edges); one RGBA picture
      with the ground's slope (rg) and how far it is from a road's / kerb's / house's edge (b: none within ~0.5 m, none inside
      houses); the ground's own colour under it (the same sums as the ground's shader); long blades (0.3–0.6 m) bending over in
      the same two directions as the ground's streaks, gusts running across the hills (`uTime`); darker at the root, sunlit
      yellow tips; far ones melt into the ground's colour and are never thinner than ~2 px (thinner ones flickered as specks).
      The geometry MUST have a `normal` attribute (zeros are fine: the shader sets it), or three.js lights it flat-shaded and half
      the blades go black. Lambert, double-sided, receives the sun's shadows, no `faceDirection` flip. The ground under the blades
      is darker near you (`uUnder` in the ground's shader: the shade between them, `grassReach`). `Game.mapUpdate` now also gets
      the camera (4th argument).
    - Light: the sun a little lower (~58°, `SUN`) and stronger, less sky light (`SUN_I` 2.5, `HEMI_I` 0.9), so slopes show their shape.
    - Haze: plain exponential `1 − e^(−d/620)` (a quarter at 180 m, half at 430 m), patched into every material of the scene by
      `hazeAll` (three.js' FogExp2 formula is squared: clear up close, then a wall); `fog.density` = 1/620.
    - Sky: clouds drawn in the sky shader from layered noise on a cloud layer seen in perspective (puffy, lumpy "billow" edges,
      greyer undersides, brighter towards the sun, slowly drifting; `OCT` 5 octaves on High, 4 otherwise); `cloudTex` is gone.
    Sky: washed-out
    blue, a bright hazy sun.
    Roads: darker asphalt ribbons with a worn yellow centre line and thin edge lines (`asphaltTex`), a dark kerb along
    both edges (visual only, 20 cm). Picket fences = see-through textured panels + instanced posts. Houses: every part of the
    plan is ONE InstancedMesh for all houses (walls with window holes + reveals, gables, roofs (two ridge directions), white
    trim, glass, plinth, the insides: walls/ceilings (`indoor()` material: almost no sun, the sky's light grey) and wood
    floors/stairs); near houses (≤ 240 m, ≤ 16) full, the rest a plain box with painted windows (`lod`). Doors: front doors
    and closet doors are instanced leaves (front opens in, closets out), `setDoor(i, open, swing, instant)`; the way out is
    its own group: open, its doorway shows white light (only from the front), the leaf swings away. `userData.update`
    (from `Game.mapUpdate`): the near grids, the sun's shadow box round you, house LOD, doors swinging.
  - world.js: `def.sparse` → `this.spans` is a chunked store (32 × 32 cells; the builders read/write through a Proxy,
    `cellSpans` reads the chunks; empty cells share a frozen `EMPTY`); `def.ground(x, z)` → `groundAt` never lets you below
    it, `blocked` stops you where it rises more than a step, `trace` stops rays at it. hud.js: no radar picture for sparse maps.
  - Golf carts (v5.4, owner's request: "scarcely golf carts that can carry 2 people, drive on road and grass, fuel for 2 min of
    driving"): `ghcart.js` (no three.js: `CART` numbers, `cartStep` driving, `cartBlocked` (three circles on the World's collision:
    houses, fences, banks steeper than ~0.6 stop it), `exitSpot`, `pushOutOfCart`) + `ghcartview.js` (`GhCarts`, `game.carts`: our own
    cart model, others' carts drawn 0.1 s behind the host, my driving, engine sound `cartVoice` in audio.js). `plan.carts` (ghmap.js
    step 5b): 6, beside rank-0 houses (outside a fenced yard), ≥ 330 m apart, none near the start; the same on every difficulty.
    Road top speed 10 m/s, grass 7.2, reverse 3.5. E within 2.4 m: `{t:'cartIn', i}` → first in drives (seat 0, left), second rides
    (seat 1), a third is told it is full; `p.cart = { i, seat }`. The driver's game steps it and sends `{t:'cart', x, y, z, yaw, v, g}`
    20×/s (g = pedal down); the host (`cartMsg`) takes it if it isn't a jump too far, puts both riders on their seats (their own `st`
    positions are ignored, like a closet), counts fuel down only while g (`CART.fuel` 120 s), and `ghTick` broadcasts moved carts
    `{t:'carts', c:[[i, x, y, z, yaw, v, fuel, driver, passenger]]}`. Empty tank: the pedal does nothing, it rolls to a stop. E again
    → `{t:'cartOut'}` → out beside your seat (`cartSeat` with `out`). Caught / leaving / back at the start frees the seat (`ghRelease`
    → `cartLeave`). No doors, closets or locks from a cart. Others sit on its seat (`animateModel` `sit`). HUD: `#gh-fuel` (icon
    `fuel` + bar, `hud.setFuel`). Start message `gh.carts`. `node check_carts.mjs` checks the spots, driving (onto a road from every
    spot, top speeds, brakes/reverse, houses, fences, the 2-minute tank) and the host rules.
    The owner's joke (v5.5): a player called FDD (any capitals; `CART_BOOM` / `isCartJinx` in ghcart.js) who takes the wheel has a
    1 in 10 chance (`p.cartJinx`, rolled as they get in as driver) that the cart blows up the moment they put their foot down
    (`Server.cartBoom` → `{t:'cartBoom', i, x, y, z}`): the cart is a burnt-out wreck for good (row flag 9, nobody can get in), the
    driver is killed (weapon 'cartboom', thrown by the blast) and by day is back on his feet beside the wreck 6 s later (`ghWait 'boom'`;
    at night, in the morning as usual); whoever sat beside him is thrown clear, unhurt. The owner asked for "a real explosion, big and
    boom": `GhCarts.boom` (white flash, ~8 m fireball, ground shockwave ring, a column of black smoke, burning chunks + the roof flung
    into the air, a scorched patch; the game's `blastLight`, never a new light: that rebuilds every material), `playBigBoom` in audio.js,
    a shake felt out to ~130 m. Checked in `check_carts.mjs`.
  - Host: `startGreenHills` (doors shut, spawns at their y), `ghTick`: you are out when your path between two updates
    crosses the doorway (within 0.55 m of its middle) from the front, with the door open (E opens it; reach 1.9 m) →
    `{t:'escaped', door: 1}`; the door shuts 0.9 s after, and by itself after 6 s with nobody within 4 m. Client: `this.gh`,
    camera near 0.1 (far 4200), task list "Cross the hills" (ticked within 160 m of the door) / "Go through the door on the
    farthest hill", hints, footsteps grass / road ('hard') / wood (houses), the usual doorway ending (`escapeScene` with the
    door's y), ambience `greenhills` = soft wind (no birds: nothing alive), reverb `greenhills`.
  - `node check_greenhills.mjs` (~4 s): the layout (same twice, houses fewer by difficulty, the door the highest point, start on
    the road); a 1 m walking grid over the whole land on the real collision (start → door, every house's front door, the
    tower); every house walked with World.move (shut front door keeps you out; hall, kitchen, living room, up the stairs,
    landing, both bedrooms, both closets (shut keeps you out, one fits), back down and out); the room's settings (ghOk / l5 /
    stage 5, only the host, l1 drops them), 2–6 online, Practice alone (Hard), the way out (shut, round its side, from behind
    don't count; from the front does; it shuts behind you and by itself), the results with level 4; closets (reach, floor,
    one each, never opened or walked into, held inside, no flashlight, the snapshot flag, out in front, freed by leaving /
    dying, late joiners told) and locks (inside only, shut only, outsiders can't open or unlock, opening from inside
    unlocks, hiding counts as inside, empty house unlocks after 3 s, late joiners told); day and night (the clock on every
    difficulty, ~50 landing on the ground, caught standing or sprinting, a closet safe all night and walked past, a locked
    door holding them 3.0 s, the others in that house caught, one life a night twice, everyone caught = the level again,
    a friend joining at night comes in by a teammate in the morning, the host's time per tick, the trip: 2 / 3 / 4 nights);
    the run (out of the Poolrooms → Green Hills 7 s later only with ghOk, Practice and online with two, then "Run complete"
    with levels 2 and 4; without ghOk the Poolrooms end the run as before).
- Minigames and Volleyball (party games with floaties, v2.7 / v2.8; hidden since v3.2) were REMOVED at the owner's request (v13.9, "delete mini games and
  volleyball"); their files are gone, don't bring them back. What is left of them:
  - `flymaps.js` — the four maps built for them, now only flown over by FPV drones (`existingMaps()` in dronemaps.js; `mode: 'fly'`, `isFlyMap()` in maps.js:
    never offered for 2v2 / deathmatch / the range, no map card): `arena` "The Pool Hall" (`arenaMap()`, 44 × 18 m, theme `pool`; `world.def.pool` = a plan in the
    Poolrooms' shape with `arena: true`, drawn by poolview.js: no exit / tower / slant / well / lift / drain / steam; `plan.outdoors`, `plan.sunBox`,
    `plan.stripes` = painted lines) and `FLY_MAPS`: `sandbar` (theme `beach`: THEMES in mapview.js, `DRESS.beach` + backdrop `'sea'` in mapdeco.js, ambience /
    reverb `beach` in audio.js, which other modes use too), `piazza` (village) and `summit` (snow), each 44 × 34 m.
  - `playCue(kind)` in audio.js (`CUES`: count, go, whistle, horn): the countdown and round signals of Deathrun, Blend In, the drones and the carts.
  - `earn_play` in `supabase.sql` still accepts the mode names 'mg' and 'vb' (harmless; no re-run needed).
- **FPV drones** (owner's request, v3.0; `settings.mode = 'fpv'`, server phase `'fpv'`, `this.fpv`, `this.droneHost`): **PUBLIC since v5.0** (owner's request; `DRONES_OPEN = true`; set it false to limit them to `test123` again / `DRONE_TESTERS` / `dronesAllowed()` in `main.js`: the mode buttons in the lobby and Practice
  and the Settings → Drones tab are hidden for everyone else, re-checked on login/logout in `hideBackrooms()`). Friends who join a tester's
  room fly along (the lock is in the page, like the Backrooms' was): the host's game tells the room `{t:'settings', fpvOk}` and `Server`
  only accepts mode 'fpv' / starts it with `settings.fpvOk` (Practice: always). Set `DRONES_OPEN = true` to open it to everyone.
  1–6 pilots (`RULES.fpv`, `roomMax()` 6), no bots, no account stats. Its own client, NOT `Game`: `main.js startGame` makes a `DroneGame`
  (drone.js) for `msg.mode === 'fpv'` (same interface: onMessage, destroy, paused, input.requestLock, onLoaded, applyGraphics; `fpvMode`).
  - `dronephys.js` (no three.js; host, screens, checks): the drone is a sphere (`DRONE.r` 0.17 m) with a quaternion ([x,y,z,w], forward −Z),
    thrust along its up axis, linear + quadratic drag (+ extra along its up axis), motor lag. **Tuned to feel like the heavy FPV drone in
    the game Bodycam** (owner's request, v3.1; only the feel — nothing of theirs copied): `DRONE.thrust` 19.9 m/s² ≈ 2 g, so it hovers at
    ~half throttle (`DRONE.hover` ≈ 0.49 = the middle of the stick), drag2 0.012 / dragUp 0.02 (≈ 97 km/h flat out, coasts, slides in
    turns), spool 0.05 s, and in Acro its turning follows the sticks over `rateLag` 0.035 s (weight) instead of snapping. (v3.0 was a light
    4 g racing quad.) `throttleCurve(stick, mid, expo)` = a real drone's Throttle Mid / Expo (through (mid, mid), gentler round it; Angle
    and Acro). `FLIGHT`: **easy, shown as "Casual"** (Bodycam's name; the settings key stays 'easy'; self-levelling; the sticks ask for a
    SPEED — forward 20 / sideways 12 m/s — and it tilts to get there and brakes when let go, holding its place; the throttle is a climb
    rate and the height holds itself), **angle** (self-levelling, you hold the throttle), **acro** (rates with expo, keeps its attitude;
    the real thing; rate / expo from Settings → Drones, default 600 °/s / 0.55). `stepDrone(d, inp, dt, mode, col, t)` in small sub-steps (≤ 12 cm), returns
    `{ crash, bump }`: straight into anything at > `DRONE.crash` 7 m/s (the normal part of the speed) or touching water = crash; glancing
    hits bounce. Turtle mode: upside down on the ground, any stick flips it back. `MapCollider` (drone maps: boxes turned about Y, upright
    cylinders and cones, capsules, spheres, the height field, water rects, map edges + ceiling = soft walls, wind-turbine blades that spin
    with the clock, `rotorBlades`) and `GridCollider` (the game's other maps: every world.js span is a box; `world.solid` shapes pushed out
    the open way; water = `world.waterAt`). `gateCross(g, a, b)`: the segment a→b went through gate g front to back.
  - `dronemaps.js` — the maps (all our own): free flight **Bando** (factory yard: roofless hall with window holes, a 4-storey concrete frame,
    chimney, tanks + pipe rack, water tower, containers, pylons), **Skyline** (5×5 city blocks, twin towers with a sky bridge, a car park,
    a building site with a tower crane, a spire, a park with the pads, a railway on stilts), **Valley** (river with a waterfall step,
    stone bridge, farm, lake, 3 wind turbines whose blades are solid, a rock arch, ~500 trees); circuits **Meadow Cup** (12 gates incl.
    a ring, arches and a dive gate on a scaffold), **Hangar** (indoor, 11 LED gates: under the cargo plane's wing, over the crane beam,
    a dive, a container tunnel, under and on the catwalk), **Canyon Run** (14 gates round a gorge loop: a rock arch, a rock-roof tunnel,
    a trestle bridge). Built from `box/cyl/cone/sph/cap` helpers + `gate()` / `course()` (gate 0 = start/finish; a gate's legs and frame
    are capsules). `loadDroneMap(id)` (cached) builds the height field, the collider and spawns; for the game's other maps (every `MAPS`
    id + arena, pool, garage: `existingMaps()`) it builds the `World` (dm maps 'large') and lifts its spawns onto the lowest floor, adding
    pads round them up to 6. `gateRespawn(md, i)`: just past gate i facing the next.
  - `droneview.js` — the look: sky dome, sun (its shadow box follows the camera), vertex-coloured terrain (`GROUND`: yard / grass / desert
    strata), merged meshes per material with textures in metres (`MATS`, canvas textures: facades with lit windows, corrugated metal…),
    instanced trees, water, the hangar's shell, deco (pads, roofs, waterfall, flags, tents, cars…), turbine rotors, gates (`addGates`:
    a glowing tube; `paintGates`: next = orange with a pulsing halo, passed = green, the rest blue-white; chequered banner on the start),
    and `makeDroneModel(colour, name)` (a 5-inch quad: X frame, motors, props that blur into discs, camera, battery, LEDs, a coloured dot
    and name tag for others). The other maps are drawn by `buildMapScene` as usual (garage with its power on, Poolrooms' water mirror).
  - **Smoothness pass (v4.7, owner: "the game is very clanky and the joysticks don't work well"):** the flight model runs in FIXED
    steps of 1/120 s (`STEP`, at most `MAX_STEPS` 10 a frame; `DroneGame.fly`: `acc`, mouse turns shared out over the steps,
    gates checked per step) and the picture is drawn between the last two steps (`prevP` / `prevQ` → `rp` / `rq`: model, camera,
    listener, OSD); before, one step a frame made it lurch on uneven frames. Casual's FPV camera is steadied like a camera drone's
    gimbal (`gim`: it turns with the drone but takes 25 % of its pitch and 30 % of its roll, smoothed over 0.15 s; the view used to swing
    ~40° every time it sped up or braked); Angle / Acro stay fixed to the drone. No more random camera flicker every frame (a hit
    shakes it smoothly). Turning eases in and out (`FLIGHT.yawLag` 0.12 / 0.08 s, `d.yr`; a mouse turn is still direct). Sticks go
    through `shapeStick(v, dead, expo)` (dronephys.js): touch 8 % dead zone + curve (0.4 Casual / 0.3) + 45 ms smoothing
    (`DroneInput.ts`), Casual's up/down 10 % dead zone, a springing throttle 6 % round the hover; game controllers 12 % (they drift)
    + curve; radios 3 %, no curve. Touch sticks are bigger: radius = 19 % of the screen's short side (58–110 px) × Stick size. Others'
    drones are placed in time by their pilot's own clock: `ds` carries `performance.now()` ms as its 10th number, the host passes it on
    as each `dsnap` entry's 11th (`p.ts`, −1 if none); clients keep `off` = the shortest trip seen (creeping up 0.3 ms a sample), skip a
    sample the host sends twice, draw 0.1 s behind (`INTERP`) and carry a drone on along its last move for up to 0.12 s if the next is
    late (before: arrival times, which jump about through the host's 20 Hz relay: they stopped and jumped). Older hosts: arrival times,
    repeats skipped. Dynamic resolution (`perfStep`): frames slower than 1.3× the target for 2 s → 15 % fewer pixels a step, down to
    `perf.min` (phones: 1× pixel ratio), back up 8 % a step when there is room.
  - PC fixes (v5.6, owner: "laggy or jerky, the throttle doesn't work"): the touch sticks' "throttle stays where you leave it"
    (`keepThrottle`, `thrHeld`) only counts on a touch screen (`settings.touch`) or with a thumb on the stick — on a PC it took over
    the keyboard's throttle in Angle / Acro and held it at half, so W / Space did nothing. The FPS cap now draws every k-th screen
    refresh (`vsync` = the measured refresh, k = round(cap frame time ÷ refresh); 60 on 144 Hz = 72, on 75 Hz = 75): before, a
    75 Hz screen with the cap at 60 drew at 37 fps and others at uneven gaps. Dynamic resolution (`perfStep`) no longer see-saws
    (each size change is a hitch): 8 s of good frames before a step up, never back up to a size that was too slow in the last 30 s.
  - Behind-the-drone camera (C; v6.1, owner: "fix the third person view … make it more comfortable"): `updateCamera`'s 'chase' branch
    sits at a FIXED spot 1.45 m behind / 0.55 m above the drone (+ up to 0.5 m with speed), from the drawn (between-steps) position — it
    used to chase a world position with a lag (drone a speck at speed, swooping across the map after a reset). Only its turning is eased
    (`camYaw`, 0.12 s; in Acro it holds while the nose is near vertical, so a flip doesn't swing it round). A line from the drone to the
    camera is walked in 8 cm steps (`col.free`, r 0.1) and it pulls in before anything solid (at once; lets out over 0.25 s, `camDist`).
    Comfort: never rolls; looks a little the way it is going (`camPitch` dive/climb, `camLead` towards a sideways slide); field of view
    at most 85° + up to 8° with speed (`camFov`); FPV keeps the player's fov. `camSnap` (set by `place()` and while in FPV) starts it right behind.
  - `drone.js` — `DroneGame`: flies your drone (sends `{t:'ds', s:[x,y,z,qx,qy,qz,qw,f%,flags,ms]}` every 40 ms), draws the others 0.1 s
    behind (their pilot's clock, see the smoothness pass), camera FPV (`settings.drone.tilt` uptilt, `fov`) or behind the drone (C), a goggles-style
    OSD on `#fpv-osd` (mode, throttle bar with the hover mark, speed, height, artificial horizon, lap / race time / place / best lap,
    the next gate boxed or an arrow towards it, standings, countdown, "SIGNAL LOST" + `#fpv-static` after a crash, then back after 1.6 s:
    in a race just past your last gate, otherwise on your pad; R any time), crash sparks, chat (#chat-box, `#fpv-feed`), sounds
    (`droneVoice` motor whine following the throttle, wind, `playDrone` crash / bump / gate / lap / finish / static; the 4 nearest
    others heard). Controls (`DroneInput`): **Casual** W/S forward/back, A/D sideways, mouse or ←/→ turn, Space/Shift up/down;
    **Angle/Acro** W or Space throttle up, S or Shift down (letting go = the middle of the stick, `HOVER_STICK` 0.5 ≈ a hover; sitting on
    the ground = motors off), A/D yaw, arrows (or the mouse: Acro turns directly, Angle moves a stick that springs back) pitch/roll; R reset,
    C camera, F (inspect key) cycles the flight mode, Y chat, Tab pilots. Every throttle (keys, gamepad, touch) is a stick position 0…1
    that goes through the player's throttle curve (`fly()` passes `mid` / `texpo` / `rate` / `expo` from `settings.drone`).
    Game controller (Gamepad API: buttons A reset, X flight mode, Y camera, Start menu; 'pad' Mode 2, centre = mid-stick) or an RC radio over USB ('radio', AETR axes). **Touch: two floating sticks
    (left / right half of the screen) whose jobs the player chooses (owner's request): Settings → Drones → Layout Mode 1/2/3/4 or Custom
    (each of the four directions: throttle / turn / tilt / roll / nothing, + Invert; picking a job moves the axis that had it; the four boxes are
    always open, and changing one while on Mode 1–4 turns the layout into Custom from that mode (Dec 2026: greyed out before, a change did nothing);
    a game controller ('pad') follows the same layout and Invert boxes (Dec 2026: always Mode 2 before); a radio keeps AETR), a picture
    of the sticks (`drawStickPreview` in main.js), "throttle springs back" (Angle/Acro; else it stays where you leave it, like a radio),
    stick size.** Settings → Drones also has Throttle mid / expo and Acro rate / expo (`thrMid`, `thrExpo`, `rate` °/s, `expo`); camera
    tilt default 25° (Bodycam's guides: 15 for beginners, 25–35 for a real FPV feel), Casual uses 60 % of it (~15°).
    Buttons top right: reset, camera, pilots, chat, menu. `settings.drone` (`DRONE_DEFAULTS`, synced to the account);
    changes apply at once; the pause menu has a Flight mode picker (`#pause-fly`) and a Map picker (`#pause-fpvmap`, v5.3, owner's request: change map without leaving; the leader online or you in Practice → `{t:'fpvMap', map}` → the host's `startDrones()` again on that map, same room), and Settings opens on the Drones tab while flying.
  - `dronehost.js` — `DroneHost` (made in `Server.startDrones`): pads (`slots`), passes everyone's drone on (`dsnap` every tick), crashes
    (`fpvfx`). Races: 'wait' (until every pilot's game has loaded, `fpvReady`, at most 12 s) → 'count' (5 s) → 'race' → over. A pilot's
    progress is `n` gates passed in order (gate = (n−1) % gates; passing gate 0 again after all the others = a lap). The host takes a
    claimed gate (`{t:'gate', n}`) only if it is the next one and their positions of the last 2 s came within `FPV.near` 6 m (+ the gate's
    size), else `{k:'reject'}`. Laps 1/2/3/5 (`fpvLaps`); lap times from GO, best lap; places = finished by time, then most gates; once
    the first finishes the rest get `FPV.tail` 45 s; everyone done → `Server.fpvOver(results)` → `over` (mode 'fpv'; `showFpvOver`).
    Someone joining during a race flies but isn't placed (`late`). Free flight never ends by itself: the leader's pause menu has
    "End free flight" (`{t:'fpvEnd'}`). Lobby: `#fpv-maps` cards + `#lobby-fpvother` (the other maps) + `#lobby-fpvlaps`; Practice:
    `#p-fpvmap` (optgroups), `#p-fpvlaps`, `#p-fpvfly`.
  - `node check_drones.mjs` (~2 s): pads clear on every map and a drone stays on them; room to take off; every gate's opening clear with
    room before/after, counted only front to back through it; a 3D route through the air from the pads to gate 0 and from every gate to
    the next (roomy where there is room); a Casual-mode autopilot flies a lap of each circuit with the real flight model, no crash (it
    follows the route by distance along it, slows for bends and gates, lines up and settles in front of a gate before going through, goes
    back round if it misses one); the flight model (height hold, braking, soft/hard landings, a post at 16 m/s, a glancing wall, the lake,
    Acro rates and stopping, turtle; the Bodycam-like feel: hover at ~half throttle, mid-stick ≈ hover, the throttle curve, ~100 km/h;
    v4.7: the stick dead zone and curve, turning that eases in and stops when let go, the pilot's time passed on in `dsnap`); full races on the real host code with
    pretend pilots (countdown, out-of-order / far-away gates turned down, laps, places, the 45 s, late joiners, leaving, Play again, free
    flight online, fpvOk, the room size, ending free flight). Changes to `server.js`, `config.js` or the drone files need the home server updated.
- Drone leaderboard (owner's request, v7.1): `droneboard.js` (Menu → "Drone leaderboard", `#dboard` screen, `#btn-dboard` shown wherever
  `dronesAllowed()`): tabs for each race circuit (`DRONE_MAPS` kind 'race': best lap, fastest first) + Laser Drones (wins, then kills).
  Supabase (`supabase.sql`): tables `drone_laps` (best lap per player per map) / `drone_laser`, RPCs `drone_lap(map, ms)` (≥ 4 s, keeps
  the best, returns best + rank), `drone_laser_report(won, rounds, kills)` (once a minute, clamped), `drone_board(map | 'laser')` (top
  25 + your line; guests can read). `submitDroneResult` runs from main.js's drone results screens (`boardLine`): races (Practice too) send
  your best lap; Laser Drones only online with no bots. Needs the owner to re-run `supabase.sql`.
- **Look of the drone maps** (v15.8; owner's list: displacement, procedural textures, alpha cut foliage, instancing, soft shadows, subsurface scattering, planar reflection, animated normals, volumetric
  fog, emissive bloom, "don't listen to everything i say"): drawn only, from Medium effects AND textures up (`fancy` in droneview.js); Low is the old look, pixel for pixel (keep it that way: compare pictures).
  Only the drone maps' own places; the game's other maps flown over are drawn as in their own modes. Nothing of it is on the host (`dronemaps.js` = what a drone hits; a change there needs the home server updated).
  - `dronelook.js`: `LOOK` = each map's mood in numbers (sky, sun direction, haze, mist, clouds `cover`, `rays`; start here to change one), `SURF` / `FRONTS` = what each material key looks like (surface, metres
    a tile, colour, second colour, relief, gloss). `Look` = one map's light: `mat(key)`, `dress(material, opts)` (any Lambert / Phong / Standard / unlit material gets the same haze, sun shadow, corner shade and
    tone; what comes later, drones and carts, through `g.dress(root)` in drone.js, AFTER cloning materials: clones lose it), `bake` = the sun's shadow of the whole map, drawn once at load (so phones have it;
    only things with `userData.moves` and drones / carts still draw live shadows), `skyView` = how much sky a spot sees, `lampMap` = lamps' pools of light (hangar, arena), `Mirror` = water and polished floors
    (High), `rays` = sunbeams (High, post.js opts `rays`). `dmTone` keeps lit things under white, so with `bloomAt` 0.93 only what really shines glows.
  - `dronetex.js`: textures made in code, packed (r light, g second colour, b / a relief), 512 px High, 256 Medium, kept for the whole visit. Straight-edged cells look like cracked mud: use `wander`.
    Sharpness from the side (`aniso`) is the dearest thing on a phone: 4 on High, 2 on Medium.
  - `dronenature.js`: ground (steep squares are cut up and pushed INWARDS, never out: a drone may never hit what it can't see; far pieces are drawn plainer, `look.lod`), trees, bushes, blades of grass (`RINGS`), water, falls.
    `dronebuilt.js`: house fronts (rooms behind the glass are drawn by the shader), Skyline's streets and far city, hangar shell, polished floors, Ridgeway's road.
  - On a slope (v16.0, a screenshot from the owner: Valley's barn hung ~3 m over the grass): what stands on the ground starts at `lowest(m, x, z, sx, sz, ry)` (dronemaps.js), never at the height under its middle;
    `house()` has a 'stone' base down to there; `check_drones.mjs` fails on anything that hangs. `farmHouse` (dronebuilt.js) draws roofs, gables, doors and windows from the 'roof' deco. Textures laid on from above smear on steep ground:
    use the way the slope faces (`s1`, `s2`, `dmTri` in dronenature.js).
  - After a change: `node check_page.mjs dronemaps` (every map on High, Medium, Low; a shader a graphics chip refuses shows up there) and look at pictures from High AND Medium.
- Drone map models (v7.1; since v15.8 the trees, bushes and ledges here are Low's only; owner: "update the models for the drone maps"): `dronemodels.js`, drawn only (collision unchanged): `addTrees`
  (5-tier pines, clustered crowns, branching dead trees), `addDetails` (tank bands + ladders, container frames + door bars, wall copings,
  building cornices / shopfronts (`shop` texture) / ledges, the hangar plane's windows, stripe, gear and engine rings, low bushes on grass
  away from pads, gates, water and buildings), `carGeometry`, `trainCars`, `turbineBlade`; `rockBoxGeo` in droneview.js (broken rock
  blocks; the canyon's rocks use `redrock`). Model detail Low drops ladders, door bars, ledges and the bushes.
- **Laser drones** (owner's request, v6.2; `settings.mode = 'lz'`, its own lobby + Practice button "Laser Drones", shown wherever FPV drones
  are (`dronesAllowed()`, the same `fpvOk`). Runs on the FPV drone engine: server `this.fpv` + `this.lz`, phase 'fpv', start message
  mode 'fpv' on map `laserarena` (`LASER_MAP`); `droneHost` is a `LaserHost` (laserhost.js) instead of a `DroneHost`; on screens
  `DroneGame` with `this.lz` and `this.lzc` = `LaserClient` (dronelaser.js). Online 2–6 (`RULES.lz`), Practice alone with 1–5 bot
  drones (`LaserBot` logic in `LaserHost.botStep`, `LZ_BOT` easy/normal/hard; a friend joining a full Practice takes a bot's place). No stats.
  - Rules (`LZ` in laserhost.js): a match of 3, 5 or 8 rounds (`settings.lzRounds`, lobby `#lobby-lzrounds`, Practice `#p-lzrounds`);
    phases wait (everyone loaded, ≤ 12 s) → count (4 s on the arena pads, locked) → fight (2:30; its first `LZ.safe` 5 s without lasers) → end (8 s break) → … → `Server.lzOver` →
    `over { mode: 'fpv', lz: 1, standings, rounds, of }` (`showLzOver`: rounds won, kills, deaths). A laser every `LZ.cool` 3 s; one hit
    blows a drone up and it is OUT until the round ends (owner's rule): the round ends when one drone is left (it wins the round) or at
    2:30 (a draw). Most rounds won wins the match, then kills. Joining mid-round = waiting room until the next round (joining in the
    countdown = in). Leaving keeps your points if you come back by the same name.
  - No shooting off the start (owner's request, v15.9: "you cant shoot other drones … off the start of the game"): for `LZ.safe` 5 s of
    every round nobody's laser works. The host refuses shots (`safeLeft()`; they don't use up the 3 s) and bots fly off without looking for anyone; the screen says GO!, "LASERS IN n" in the top line,
    the ring fills up, the phone button is faded (`.lz-safe`), then FIGHT! (`LaserClient.safeLeft` works it out itself too, so it also holds on an older game server).
    `topX` keeps the top line clear of the phone's top buttons.
  - Start bays (owner's request, v16.3: "maybe make the spawn less visible"; before, over half the lines between two pads were open): `startBay()` / `BAY` in dronemaps.js puts a wall on each side of
    every arena pad and a shield 7.6 m in front with orange arrows, NO roof (nobody can sit in one unseen) and an open back. Out in ~3 s, left / right / over / back; `spawn.ways` = those routes for the
    bots (`b.way`). If a wall is shortened, somebody sees in past the shield's end: `check_laser.mjs` measures it (no pad sees a pad, a pad is seen from < 15 % of the arena). Names
    (`LaserClient.nameShown`) show only while you can see the drone, not through walls; watching / in the waiting room always.
  - Shots: the screen sends `{t:'zap', o, d, hit}`; the host checks the 3 s (− 0.35 s slack), that `o` is within 3.5 m of the shooter's
    drone, that the target was alive and one of its positions of the last 0.9 s (bots: + now) lies within `LZ.tol` 1.9 m of the beam
    before anything solid (`rayDist` in dronephys.js, `rayPoint`) → `fpvfx` 'zap' (to the others: the beam) and 'boom' (everyone);
    'round' when a round ends. Bots aim with an error (`LZ_BOT.err`), react after `react` s, keep 11–22 m off and strafe, hunt round
    the arena on clear straight lines (`clear`), never into anything (checked). Bot snapshots carry the host's clock (ts) like pilots'.
  - Flying (owner: "easier and slower"): `FLIGHT.laser` in dronephys.js = Casual, ~40 % of its speed (8 / 6 m/s), gentler tilt and
    turning, and `noCrash` (walls only bounce). Always this mode on the Laser Arena (no flight-mode choice). The mouse turns AND aims
    up/down (`lzc.aim`, the camera's pitch; arrows ↑↓ too); click fires (`mousedown` while locked), RT/RB on a controller, the big red
    `#fpv-fire` button on phones (a little aim help on phones/controllers: `ASSIST`). Your own beam starts 1.2 m ahead and thinner.
  - Out of a round: after 2 s you WATCH (`where = 'spec'`, a chase camera behind a living drone pulled in by `rayDist` so walls never
    hide it; click / the arrow button = next pilot) or press E / the people button to fly in the WAITING ROOM (owner's request: "a
    lobby for people who don't want to spectate"); E / the camera button goes back to watching. Between rounds everyone is moved into
    the waiting room 2.5 s after the round ends; each round starts with everyone on an arena pad. Hidden drones send flag 4 in `ds`.
    Lasers in the waiting room do no harm (the host ignores them; the glass stops them anyway).
  - Screen text kept to a minimum (owner: "limit how much text is on the screen"): no speed/height/throttle corners, one top line
    (round · time · drones left), the crosshair ring that fills as the laser recharges (cyan = ready), one word in the middle (the
    countdown, FIGHT!, HIT!, DESTROYED, X WINS, DRAW), one line at the bottom only while watching / in the waiting room mid-round, a
    3-line kill feed (5 s), the standings only on the scoreboard key / list button, a one-line tip for the first 7 s.
  - The pause menu's "Game" choice (`#pause-fpvgame`, the leader or you in Practice) switches between Laser drones and the normal FPV
    drones (free flight / races) in the same room (`{t:'fpvGame', game: 'lz'|'fpv'}` → `startDrones()` again; Practice keeps its bots).
    The leader's "End the match" shows the results.
  - The Laser Arena (`laserarena` in dronemaps.js, kind 'laser': never offered for free flight / races; owner: "make the map really
    good"): a neon stadium at dusk, our own design. Arena x 0–100 × z 0–100: 6 m panel walls with a hazard band and neon, an energy
    barrier (hex field, `field` deco) above them up to the sky's edge (26 m); a core tower with a wide glowing top and a pink ring
    above it to fly through (collision capsules), two bridges at 9 m, four container stacks, three pylons, an open 3-floor concrete
    frame (holes to fly up through), goal arches, four hovering platforms, low hazard barriers; 6 pads round the middle, each in a start bay. East: a
    building with a big "LASER ARENA" screen on the roof and the WAITING ROOM (x 102–140, z 30–70, 10 m high; `md.room` = its 6 pads,
    `inRoom`) behind a long glass window ('_glass' novis solid + `glass` deco; a novis barrier above the building). Outside, drawn only
    (`nocol`): crowd stands under canopies, four floodlight towers, a city skyline with red beacons, a dark apron. Decos in droneview.js:
    `neon` (glowing tube + halo, merged by colour), `torus`, `field`, `screen`, `carpet`, `glow`, `beacon`, `flood`, `floorring`,
    `clamp`, `apron`, `glass`; textures `panelTex`, `hazardTex`, `crowdTex`, `arenaFloorTex`, `fieldTex`; the floor: dark plates with
    glowing lines every 20 m and rings round the core. Sounds `laser`, `boom`, `ready` (audio.js `DRS`).
  - `node check_laser.mjs` (~1 s): the map (pads, start bays and their ways out, the waiting room sealed off, lasers stop at the glass), the rules with pretend pilots
    (countdown, no lasers for the first 5 s, 3 s, through-the-tower / far-away / wrong-spot hits refused, out until the round ends, last one flying wins, 2:30 draw,
    the next round, late joiners, leaving, 3 / 5 / 8 rounds and the results, online needs 2, fpvOk, switching game both ways), and a
    whole Practice match against bots on every difficulty (they hit, never fly into anything, stay in the arena, Play again).
    Changes to these files or `server.js` / `config.js` need the home server updated.
- **Carts vs Drones** (owner's request, Dec 2026; released in v10.0 with Blend In and the Kingdoms boats fix; `settings.mode = 'cd'`, its own lobby + Practice button "Carts vs Drones", shown wherever FPV drones are
  (`dronesAllowed()`, the same `fpvOk`)). Two teams (lobby teams Orange 'atk' = A drives first, Blue 'def' = B flies first): one
  team drives golf carts in third person down a long winding road to the finish, the other flies kamikaze drones that blow up on
  contact. The sides swap at half time. Runs on the FPV drone engine: server `this.fpv` + `this.cd`, phase 'fpv', start message mode
  'fpv' on map `cartrun` (`CD_MAP`); `droneHost` is a `CartHost` (cdhost.js); on screens `DroneGame` with `this.cd` and `this.cdc` =
  `CartClient` (cdclient.js), flight mode 'kami' (`FLIGHT.kami` in dronephys.js, shown as Casual). Online 2–8, at most 4 a team
  (`RULES.cd`), both teams need someone; Practice with bots ('cdb#', `#p-cdsize` 1–4 a team, `#p-cdside` your first side, `#p-cdhalf`).
  - `cdphys.js` (no three.js; host, screens, checks): `CD_CART` (road 15 m/s, grass 9.5, boost 24 / 13 on grass, reverse 5, a boost
    meter that empties in 4 s and fills in ~12 s, 100 health), `cartStep(c, {thr, steer, boost, lock}, dt, col, road)` (bicycle
    steering, follows the ground, stopped by the map's collider), the road (`buildRoad` / `indexRoad` / `roadNear` / `roadAt`: distance
    along it `s`), `BLAST` + `blastDamage` (within 1.2 m = wrecked at once; 1.2–6.5 m falls from 75 to 8), `cartDist` (a drone within
    0.45 m of a cart's body has hit it).
  - `cdhost.js` `CartHost` (`CD`: `halves` 1 / 2 / 3 rounds a side (`settings.cdHalf`, lobby `#lobby-cdhalf`), wait 12 s, count 5 s,
    a round 2:30, end 6 s, half time 8 s, a wreck burns 4 s then the cart is back at its last checkpoint (every 140 m), a new drone 3 s
    after a blast at the pad nearest the carts (`cdPads`), a drone's battery 45 s). A round: the carts win when the first one
    crosses the finish; the drones win at time up (or when every driver left). The match: most rounds, then the furthest a cart
    team got (`prog`); it ends early once it is decided. Messages: client → 'ds' (drones), 'cs' [x y z yaw v steer flags ms] (the
    driver's own cart, checked against `speedCap`), 'boom' {x y z} (checked: a live drone, within `near` 8 m of where it was),
    'reset'; host → 'fpv' {s: state(), incl. `place[id]` = [x y z yaw air seq] to put a player somewhere}, 'csnap' (carts), 'fpvfx'
    'boom' {hits, kills} / 'round'. Bots: `CD_BOT` easy / normal / hard (drivers keep to the road and boost, dodge drones; pilots lead
    the carts). `over { mode: 'fpv', cd: 1, standings, score, winner 'A'|'B'|null, online }` → `showCdOver` in main.js.
  - `cdclient.js` `CartClient`: driving (fixed 1/120 s steps, W / S or the right stick = pedal, A / D or the left stick = steer,
    Space / Shift / the cyan boost button `#fpv-boost` = boost, C = near / far camera, R = back to the last checkpoint), the chase camera
    (pulls in before walls), drone kamikaze (touching a cart, the ground or a wall, or the red button `#fpv-fire` / click = blow up
    on purpose), explosions, wrecks, the HUD on `#fpv-osd` (round, clock, score, a progress strip, health / boost / speed, a DRONE
    warning arrow, battery bar, target boxes, "NEW DRONE IN n"), a spectator camera while waiting, others' carts drawn 0.1 s behind
    by the driver's clock. Cart model = `makeCartModel` from ghcartview.js. `body`/`#fpv` classes `cd`, `cd-cart`, `cd-drone`.
  - Ridgeway (`cartrun` in dronemaps.js, kind 'cart': never offered for free flight / races / laser): a ~1.4 km country road through
    green hills (tunnels, a covered bridge, farms, woods), start / finish arches, checkpoint posts; drawn in droneview.js (`addRoad`,
    `cdarch`, `cdpost`; Low graphics = a plain road).
  - Money: online matches only (never Practice / bots): `acct.reportMatch` with mode 'cd' → `report_match` in supabase.sql pays the
    usual 25–100 cents (kills = carts blown up, rounds won = the team's score, no headshots) and counts `cd_played`, `cd_won`,
    `cd_wrecked`, `cd_lost` (shown in the account's stats). The owner has to re-run `supabase.sql`.
  - `node check_cartdrones.mjs` (~2 s, seeded): the map (road, pads, start / finish, the autopilot reaches the finish), the blast
    maths, and on the real `server.js` with pretend players: the mode lock, teams and the cap, wait / countdown, driving checks,
    blasts (used-up drones, far-away blasts refused), wrecks and checkpoints, time up, the finish, half time and the swap, late
    joiners, leaving, the results, and Practice bot matches on every difficulty (with a friend joining). Changes to `cdhost.js`,
    `cdphys.js`, `dronemaps.js`, `dronephys.js`, `server.js` or `config.js` need the home server updated.
- **Deathrun** (owner's brief, Dec 2026; `settings.mode = 'dr'`, server phase `'dr'`, `this.dr`, `this.drHost`): **PUBLIC since v5.9**
  (owner: "release it"; built in stages: v5.7 Steelworks + the Killer, rounds, points; v5.8 the other two courses): `DEATHRUN_OPEN = true`
  in `main.js`. Setting it to false hides the lobby + Practice buttons (named just "Deathrun", no subtitle) from everyone but
  `DEATHRUN_TESTERS` (`test123`) again (`deathrunAllowed()`, re-checked on login/logout in `hideBackrooms()`); the host's game tells its room
  `{t:'settings', drOk}` and `Server` only takes mode 'dr' with `settings.drOk` (Practice: always).
  Runners race a trap course; each round ONE player is the Killer, up on a walkway, firing the traps. Its own client like the drones: `main.js
  startGame` makes a `DeathrunGame` (drgame.js, `drMode`) for `msg.mode === 'dr'`; it reuses `Input` (input.js) and the `#touch` root
  (`body.dr-mode` shows only jump, `#btn-slide`, `#btn-trigger` (the Killer at a button), chat, scoreboard, menu, and in Learn mode
  `#btn-reload` = start again), its own HUD `#drun` (`dr-*` ids: timer top middle, round, runners still running, the Killer's name with a
  skull, big centre text, hint line, kill feed naming the trap, chat, scoreboard on Tab, white finish flash, `#dr-spec` prev/next bar), a small dot
  crosshair, the chat box like the drones. Online 2–7 (`RULES.dr`, `roomMax()` 7: 6 runners + the Killer, 6 start spots); Practice alone. No account stats, no leaderboard.
  - `drphys.js` (no three.js; host, screens, checks): the world is boxes (`Collider`, 4 m buckets; `m` = who it blocks: 1 runners, 2 the
    Killer, 3 both; `lad` = ladder volume with `n` pointing away from its wall) plus the traps' moving boxes. `stepRunner(r, inp, dt, env)`
    (fixed 1/120 s steps on screens): `RUN` speed 9 m/s always (no sprint), accel 80, jump 8.7 m/s (≈ 1.9 m), gravity 20, a little air control
    (turns you, never adds speed), bunny hopping (a FRESH jump press within `hopWin` 0.14 s of landing (or up to 0.12 s before) keeps your
    speed + `hopGain` 0.6 up to `hopMax` 12.6; holding jump hops again without the gain; extra speed bleeds 10 m/s² after 0.12 s on the ground),
    the slide (C, `slide` key in keys.js; 0.8 s, height 0.95, +2.4 m/s, stays down under something low), ledge climbing (in the air, pushing
    forward into a top 0.4–1.5 m above your feet, and only while not falling fast: `v[1] > -4`, or falling into a trap pit would climb out),
    ladders, steps ≤ 0.5 m, no fall damage. Other runners are solid but you can only block YOURSELF (`bump`: walking into someone stops you;
    someone walking into you moves you aside at 1.2 m/s only where there is floor), so nobody can shove anyone into a trap; the Killer is not
    solid to runners. `KILLER`: 11.5 m/s, lower jump, no slide/climb. `Pilot` = the autopilot (bot runners, the checks) along `course.route`
    (nodes with `a: 'jump' | 'slide' | 'ladder'`, `safe: trapIndex` = a spot to wait while that trap goes off).
  - `drtraps.js`: every trap is a function of its own clock t (0 = it goes off, `WARN` 0.3 s of clicking after the button; idle t < 0 or ≥ its
    `dur`; `COOLDOWN` 6.5 s from a press until that button works again, every `dur` < 6.5): `solids` (moving boxes), `kill(tr, t, runner)`,
    `zone` (carried: belts, fans, the turntable; thrown: launch pads, pistons; `tele`: the Return Gate). Pits under traps are `course.hazards`
    (deadly, credited to their trap: the Killer's point if it went off in the last `CREDIT` 5 s). Types: pit (trapdoor), spikes, wallspikes, press,
    walls (closing), blade (pendulums), spinbar, boulder (alcoves to hide in), fire, lasers (low beams to jump, high PAIRS 1.25 + 2.05 m to slide
    under, 9 m apart), conveyor, fans, flippers, bridge, crates (style crate / rock / icicle), pad (launch), doors (slammers), saws, electric
    (chequer), tele (sends you back to the start, not a kill: owner's clash resolved that way), flood (kills on contact, stepping stones
    above it: the clash resolved that way), and our own pistons, darts, turntable. `name` / `verb` for the feed ("Mara was crushed by the
    Press"), `react` (what a bot runner does on the click), `lead` (the bot Killer's timing). Maps rename them (`tr.name`, `tr.verb`).
  - `drmaps.js`: the courses run along +x (corridor z −4…4) from a start room (gate at x 0, `course.gate`, shut until GO) to `course.finish`;
    the Killer's walkway is z −8.6…−5.6 at `WY` 8 (killer-only boxes), each trap's button by its glass edge (see-through, so the Killer can watch the course) (`tr.btn`, `BTN_REACH` 2.2 m);
    invisible walls (no material, `null`) up to y 80 between course and walkway, round the course and ABOVE EVERY SIDE WALL (`sides()`:
    nobody climbs or is thrown on to a wall to skip a trap). Built from pieces: `P.start / run (hurdle, bar to slide under, wall to climb) /
    climb (ladder) / drop / finish` and one `T.<trap>` per trap type (floor, walls, the trap, its pit, stripes, route nodes, a section).
    Indoor sections get a roof at y 12 (`roof()`, tall far wall). `DR_MAPS`: **Steelworks** (factory), **Sunken Temple** (temple),
    **Frozen Peak** (ice; it snows there only) — 13 traps each, every trap the owner asked for on at least one course, rest spots between,
    ~430–445 m, a clean autopilot run 52–56 s. Courses are cached (`loadCourse`).
  - `drhost.js` `DeathrunHost` (made in `Server.startDeathrun(cfg)`; host's browser and home server; `Server.tick` hands it everything in
    phase 'dr'): phases wait (first round: everyone's `drReady`, ≤ 12 s) → count (`DR.count` 5 s, runners locked behind the gate) → run
    (`DR.roundTime` 150 s) → end (5 s) → the next round (a RANDOM course each round, not the same twice running) … → `Server.drOver` → `over`
    `{ mode: 'dr', standings }` (`showDrOver`; a tie at the top is a shared win; Practice: "Play again"). Its clock follows real time
    (`performance.now`), not the server's capped dt (the traps' timing on every screen depends on it). The Killer: everyone in a shuffled queue,
    so all take turns about equally, never twice in a row (`nextKiller`); Practice alone = the bot Killer "BOT Reaper"; a friend joining
    Practice makes humans take turns. The runners win the round when the first one crosses the finish (the others get `DR.tail` 30 s more);
    the Killer wins when every runner is dead or time runs out with nobody through. Points: finish 1st/2nd/3rd = 3/2/1, the Killer 1 a kill.
    The Killer leaving → the runners get the round; every runner leaving → the Killer gets it; a Killer who doesn't move for `DR.afk` 30 s → the
    runners get it (owner's clash resolved that way); online with fewer than 2 people → the results. Joining mid-round = watching until the next
    round (role 'w'); leaving and coming back by the same name keeps your points (`gone`). Messages: client → `dst` (25/s: x y z yaw pitch
    vx vy vz flags ms), `drFire {i}` (host checks Killer, reach, cooldown, phase), `drDie {i, pit, v}` (the runner's own screen decides its
    death; the host checks the trap really went off then; pits always believed), `drFin` (host checks you are at the line), `drTele`,
    `drReady`; host → `dr {s, fresh}` (state: roles, spots, alive, dead, fin, score, times, press…), `drs` (snapshots every tick, 20/s, with the
    host clock `hc`), `drTrap {i, at, hc}` (go-off time on the host clock; screens map it with `hoff` = the shortest (arrival − hc) over
    the LAST 3 s only (`clockSample`): an all-time minimum got stuck when the host's clock stalled (it starts at the host's creation:
    `realAt`), which made the others freeze and jump ("5 fps", v6.0) and could show a trap already going off with no warning click).
    Others are drawn `r.delay` in the past, adapting to their update gaps and lateness (0.06–0.4 s), carried on up to 0.25 s if an
    update is late, eased (no pops), legs from their real speed; per-remote clocks use the same 3 s minimum (`r.offS`), `drKill`, `drFin`,
    `drFx` (tele), `drSec` (to the Killer: runners reached a new section → a ping). Bots (Practice): the bot Killer walks the walkway to
    the next ready trap ahead of the leading runner and fires when a runner will be in it (`BOT_LEVEL` easy / normal / hard = how often it
    tries and how good its timing is); bot runners (0–4, Practice option) run the route with the real physics on the host, wait out traps at
    their safe spots, react to the click (jump / slide / back off / alcove).
  - `drview.js` (scene: one merged mesh per material, textures in metres, themes factory / temple / ice, faint warning stripes, buttons with
    the trap's name, the gate, snow on the ice course, each trap's moving parts from the same numbers as drtraps.js), `drmodel.js` (our own
    people: runners in running kit in shades of blue, the Killer a hooded figure in a dark red robe with two dim eyes; the same segment names as
    models.js so ragdoll.js works; `animateDr` run / air / slide / ladder / climb), audio.js `playRun` (every trap's sound, the click, death,
    finish, ping, slide) + `startRunMusic` / `stopRunMusic` (a quiet tense 16 s loop through the ambience volume), `ROOMS` / `AMB` `temple`.
  - Practice (`#p-dr*`): "Learn the course" (no Killer, no traps, a timer from the gate, best time per course in localStorage
    `siteline-dr-best-<map>`, R / restart button starts again; a course choice) or a match against the bot Killer (bot runners, rounds,
    difficulty). Lobby: `#lobby-drrounds` (`settings.drRounds`, `DR.rounds` 4…20, default 10).
  - `node check_deathrun.mjs` (~4 s): per course: every trap has a button, a safe spot, is over before its button recharges, no trap twice,
    rest spots, nobody gets up on the walls or out (jumping/climbing at the walls from every route node, and thrown), the autopilot finishes
    (about a minute), waiting out every trap at its safe spot is safe, the jump / slide traps can be beaten by jumping / sliding, every killing
    trap kills a runner who runs straight in at the wrong moment, the Return Gate sends you back; then the real host code with pretend players:
    the mode lock and room sizes, the Killer's turns (5 players × 20 rounds: 4 each, never twice running), points (3/2/1 + 1 a kill, far-away
    finishes and traps that didn't go off rejected, button reach and cooldown), time up, the AFK Killer, the Killer leaving, every runner
    leaving, late joiners watching, rejoining keeping points, a whole Practice match with bots, Learn mode. Changes to these files or
    `server.js` / `config.js` need the home server updated.
- Conquest (a conquer-and-invade test mode, v6.7) was REMOVED at the owner's request (v6.8); its files are gone.
- **Kingdoms** (owner's request, v7.7; it REPLACED Empires, whose code, maps, nukes and diplomacy are all gone): a real-time 3D
  medieval strategy mode, "Medieval Strategie" style (our own look and numbers, nothing copied). Free-for-all, 2–8 humans online
  (`RULES.kd`, `roomMax()` 8), NO bots online; bots only in Practice. No time limit since v9.0 (a match lasts until one castle is left); phone, iPad and PC. **PUBLIC since v8.1** (owner: "make it public"):
  `KINGDOMS_OPEN = true` (set false to limit it again) / `KINGDOMS_TESTERS` (`test123`) / `kingdomsAllowed()` in `main.js` hide the lobby + Practice "Kingdoms"
  buttons (`data-mode` / `data-pmode` 'kd'), re-checked in `hideBackrooms()`; the host's game tells its room `{t:'settings', kdOk}` and
  `Server` only takes mode 'kd' with `settings.kdOk` (Practice: always). `settings.mode = 'kd'`, server phase `'kd'`, `this.kd`,
  `this.kdHost` (`startKingdoms(cfg)`, `kdEnd`, `kdOver`). Its own client: `main.js startGame` makes a `KingdomsGame` (kdgame.js,
  `kdMode`) for `msg.mode === 'kd'`; HUD in `#kdm` (kd-* classes in style.css), `body.kd-mode` hides the 3D HUD and touch buttons.
  BUILT IN STAGES (owner's order, merge each): 1 (v7.7, DONE) remove Empires; one map with castles, the camera, lobby voting ·
  2 (v7.8, DONE) troops (detailed little 3D characters, ~80 a player, wander / work on their own like WorldBox, select + command, click = stats,
  no health bars, they visibly fall) · 3 (v7.9, DONE) buildings (placed freely: houses, farms, mines, barracks, towers, walls + gates,
  blacksmith, market, port, siege workshop; tiers; costs; money for doing things), resources and workers · 4 (v8.0, DONE) combat (counters per
  WorldBox / Medieval Strategie), walls and gates block until broken, siege weapons, ships, research; eliminated players can ask
  to join another (who must accept); account stats (no leaderboard) · 5 (DONE) the other two maps (v8.2; castles no longer moved) and the Practice bot mode (v8.3). All medieval:
  no magic, heroes or grenades. Chat + quick messages, no diplomacy.
  - `kdmap.js` (no three.js; host, screens, checks): `KD_SIZE` 320 m square, height grid every `KD_CELL` 2 m (`KD_N` 161), sea level
    y 0; kinds WATER / SAND / GRASS / FOREST / ROCK; seeded integer-hash value noise (only + − × ÷ sqrt: the same map everywhere);
    the map's edge is always sea. `KD_MAPS` (name + desc; `kdReady(id)` = a known map): **Crown Isle** ('crown': a big island, a lake in its heart,
    4 islets in the corners), **Twin Shores** ('twin', v8.2: two long islands, x 90 / 230, a strait down x 160 that only a sandbar
    crosses (|z − 160| < 11); spots listed round the map so spot i and i + 4 are on different islands) and **Seven Isles** ('reach',
    v8.2: 8 `SLOTS` on a ring of 102 m round the bay, slots 0 + 1 one long island, the rest round islands, neighbours joined by
    ~8 m sand causeways (`segDist`), a rocky islet in the bay only boats reach). Each map's `seed` was picked so every castle spot can walk to every other and has rocks within 55 m
    (checked). `loadKdMap(id)` (cached; heights `H`, kinds `K`, 8 castle `spots`, `trees` [x, z, size, type], `rocks`),
    `heightAt`, `kindAt`, `groundOk` / `castleOk` (dry, not rock, height spread < 2.6 m in `CASTLE_R` 10 m, `CASTLE_GAP` 46 m from
    every other castle), `findSpot`, `spotsFor(map, n, turn)` (n castles spread evenly round the 8), `paintKdPreview` (the vote cards).
  - `kdhost.js` `KingdomHost` (host's browser and home server; `Server.tick` → `kdHost.tick()`, which follows real time; numbers in
    `KD`): 'setup' (`KD.setup` 15 s: a look round; castles CAN'T be moved (owner, v8.2: you don't choose where you start; no `kdMove`);
    `{t:'kdReady', on}`: everyone ready = 3 s left) → 'play' (no clock since v9.0, `t` −1) → 'over'.
    Kingdoms `{ i, id, name, col, x, z, hp, max (KD.castleHp 6000), bld, out, outAt, gone, ready, bot }`, colours `KD_COLORS` (8).
    `damage(i, amount, by)` (stage 4's troops / siege will use it; the checks do now): 0 health = out (`kdEv` 'out'). Ends (online,
    not the sandbox): one kingdom left standing (out or gone counts as beaten) = 'last'; standings sort standing
    first, then the last to fall, then score = castle health in % + 1 a building (`score()`); → `Server.kdOver` → `over {mode: 'kd',
    standings, reason, winner, map, time}` (`showKdOver`). Joining in the setup = a castle (`freeSpot`); later = watching; leaving keeps
    your castle (`gone`) and coming back by the same name gives it back. Quick messages `KD_SAYS` (10; `{t:'kdSay', i}`, `KD.sayGap`
    1.2 s apart) → `kdEv` 'say' to everyone. To screens: `start.kd` / `{t:'kd', s}` = `state()` (phase, clock, every castle) on every
    change, `{t:'kdt', ph, pt, c}` once a second, `kdEv` (go, bad, say, left, out).
  - Troops (stage 2): `kdunits.js` (no three.js) — `KD_UNITS` (worker, swordsman, spearman, archer: hp, atk, arm, range, rate,
    speed, sight, train s, strong / weak lists, desc; `knight` is named in counters already, it comes with research), `ST` codes
    (idle 0, wander 1, march 2, work 3, fight 4, dead 5; `ST_NAME` for the card), `NavGrid` (one cell per 2 m: sea (y < 0.1),
    ROCK or steep (> 1.7 m over a cell) closed; `mark(x, z, r, ±1)` blocks / frees cells — castles `KD.castleR` 13 m; `flow(x, z)` =
    a Dijkstra flow field to the nearest free cell (10 / 14 costs, no corner cutting, the last 12 cached until `ver` changes),
    `next`, `left` (walking metres), `reach`, `line`, `nearestFree(x, z, max, skip)`), `formation()` (rows facing the march,
    foot soldiers in front, archers, then workers; a spot on closed ground or on another's cell moves to the nearest unused free
    cell). Host (`KingdomHost`): each kingdom's band `KD.start` (4 workers, 3 swordsmen, 2 spearmen, 2 archers) lines up by its gate
    when 'play' begins (`startBand`; the gate faces the island's middle: `gateOf(k, out)`); troops step every `KD.step` 0.1 s
    (`stepUnit`: 'march' follows the field then walks straight to its slot, giving up after 5 s without getting closer ALONG THE
    WAY (`nav.left`) — straight-line distance made them give up going round the lake; 'guard' waits then 'stroll's to a random
    free spot within `KD.guardR` 4.5 m (soldiers) / `KD.workR` 13 m (workers) of its anchor; slides along walls), then `separate()`
    (2 m buckets, nobody closer than ~0.95 m, standing troops give way less). Orders `{t:'kdCmd', k: 'move'|'stop'|'home', ids, x,
    z}` (own troops only, `KD.orders` 8 a second; only troops that can walk there go — another island needs ships (stage 4); none
    can → `kdEv` 'noway'). Training `{t:'kdTrain', u}` / `{t:'kdUntrain', i}`: `KD.train` types at the castle, paid for since stage 3 (`KD_UNITS[].cost`), queue `KD.queue` 5, `KD.unitCap` 80 a kingdom (the queue waits at the cap), out of the gate (`kdEv` 'trained').
    To screens: `start.kd.units` (every troop) and `{t:'kdu', a, m, r}` every `KD.unitSync` 0.2 s — only new (8 numbers: id,
    kingdom, type index, x·10, z·10, heading byte `h8`, ST, hp), changed (6: id, x·10, z·10, h8, ST, hp) and gone (2: id, how)
    troops; ~55 KB/s per screen with 640 marching. State per kingdom adds `n` (troops), `q` (queue: type indexes), `qt` (s left
    on the first).
  - `kdmodels.js` `TroopView` (screens): each type is a few InstancedMeshes, one per bone (body, legL, legR, armL, armR) × (fixed
    colours | tinted white parts × the kingdom's colour via instanceColor); `design(type)` builds them from boxes / cylinders /
    icosahedrons (`mergeParts`); `POSE` = how each type holds its arms; `update(rings, grow)` writes every troop's matrices from
    its drawn spot (`rx/ry/rz/rh`), walk phase and swing (`walk`, `amp`, later `act` for work / fighting and `fall` for falling)
    + the selection rings. `UNIT_SCALE` 1.25, × `grow` (1–2.2 with the camera's distance, so they read from far away). 640 troops
    cost < 1 ms of JavaScript a frame.
  - Screen (kdgame.js): troops slide over one update's time to their newest spot (`stepUnits`), the walk follows their real
    speed. Controls changed: PC left click selects (Shift adds), left drag = box, double click = all of that kind on screen,
    right click = send them (on your castle: home), right drag = move the map, middle drag / Q / E turn; keys F army, Ctrl+A all,
    X stop, V home, C your castle's card, Esc clears the selection first. Touch: tap selects / sends, the box button
    (`select` icon, `.kd-touchonly`) turns the next drag into a box, the swords button = army. The card (`.kd-sel`, bottom left):
    one troop's stats (any kingdom's: health, attack, armour, range, speed, sight, strong / weak against, what it is doing), a
    group (counts by kind, tap one to keep only those, Stop / Home / ✕), or a castle (health, troops, training buttons + the queue
    with a progress bar; numbers updated in place by `updateCard` so buttons keep working). A green ring marks where troops were
    sent. The feed moved to the right, above the buttons.
  - Buildings and resources (stage 3): `kdbuild.js` (no three.js) — `RES` gold / wood / stone / food (`START_RES` 150 / 200 /
    100 / 200), `KD_BUILD` (house, farm, mine, barracks, tower, wall, gate, blacksmith, market, port, workshop: `cost` per tier
    (1 = building it, 2–3 = upgrades), `hp` (+35 % a tier, `hpOf`), `w` × `d` footprint (quarter turns `rot` 0–3; front = +z
    turned by rot·π/2; `halfSize` swaps w / d for odd turns), `solid` [w, d, back offset] = the part nobody walks through (a
    farm's barn, a port's land end; the rest is open), `time` worker-seconds (× the tier for upgrades), and what each does:
    house `cap`, farm / mine `jobs` + `rate` (+ mine `gold`), barracks `train` + `speed`, tower `range`, blacksmith `boost`,
    market `income` + `trade`, port `fish`; `rock` = must touch rock, `coast` = on the coast), `placeProblem()` (why it can't
    go: edge / land / busy / water / rock / steep / coast / norock; land = `ownLand`: within `REACH.castle` 62 m of your castle or
    `REACH.building` 24 m of your non-wall buildings, never within 0.75 × 62 m of another castle or 26 m of others' buildings),
    `PLACE_WHY` (the screen's words), `solidRect`, `rectCells`, `wallCells` (4-connected: no corner gaps), `besideSpot`,
    `costOf` / `canAfford` / `pay` / `refund` / `costText`, `CAP` (base 15, max 80), `GOLD_FOR` (+2 a load carried home, +10 a
    building, +20 an upgrade, +0.5 / s from the castle), `NODE` (a tree 40 wood, a rock 70 stone, trees grow back after 240 s,
    2 / 3 workers a tree / rock, loads of 10, 2 wood / 1.5 stone a second), `BUILDERS` 4. Troops cost now (`KD_UNITS[].cost`,
    paid when queued, paid back when taken off). The castle trains workers only (`KD.train`); soldiers come from barracks.
    Host (`KingdomHost`): `place()` (`{t:'kdBuild', type, x, z, rot}`; walls `{x, z, x2, z2}` = one 'wall' building a cell,
    paid per piece; `KD.builds` 6 a second) → `addBuilding` (tier 0 = a site, blocks its solid cells (`nav.markCells`), moves
    troops off it, removes trees / rocks under it) → builders → `finishBuilding` (tier 1 / next tier, gold, `kdEv` built /
    upgraded) → `afterBuilt` (a finished gate becomes `nav.setGate(cells, k)`: open for its kingdom only — `NavGrid.freeCell(c,
    k)`, flow fields keyed by target AND kingdom) and `recount` (k.bld = finished non-wall buildings (the score), k.cap from
    houses, k.boost from the best blacksmith). `{t:'kdUpgrade', b}`, `{t:'kdDemolish', b}` (refund: all if unfinished, half
    of tier 1 otherwise, a running upgrade in full), `{t:'kdTrade', r, buy}` (needs a finished market: sell `KD.trade` 50 for
    50 × trade[tier] gold, buy for 50 × (1.2 − trade)), `{t:'kdTrain', u, b}` / `{t:'kdUntrain', i, b}` (b = a building's
    queue, none = the castle's). Workers (`autoJob`, when idle and `u.hold` has passed — a move / stop order sets it
    `KD.hold` 20 s ahead): building sites / upgrades within `KD.jobReach` 90 m (≤ `BUILDERS`), then farms / mines with a free
    place, then trees or rocks (whichever the kingdom has less of: stone when stone + 40 < wood × 0.6) by the shortest round
    trip (worker → tree + walk home from the castle gate's flow field; a node a kingdom's worker failed to reach is skipped
    by that kingdom for 60 s: `node.bad`). `{t:'kdCmd', k:'work', ids, b | tree | rock}` sends workers. Jobs `u.job = { kind:
    build | farm | mine | tree | rock, phase: go | work | carry }` (`setJob` / `dropJob` keep `b.builders` / `b.workers` /
    `node.jobs` right), `walk()` (straight when clear, else the flow field; within 1.6 m and blocked by someone 1.2 s =
    arrived — two workers on one tree used to push each other away for ever; 6 s without getting closer = fail). Each tree
    worker stands on its own side of the tree. Farms / mines pay per worker per second; trees / rocks fill a load, then it
    is carried to the castle gate or a finished house (`dropSpot`) for the resource + `GOLD_FOR.load`. `stepEconomy`: castle
    income, markets, ports' fishing, trees growing back (not under buildings). To screens: `kdu` also carries `b` (changed
    buildings: id, kingdom, type index, x·10, z·10, rot, tier, upgrading, progress %, hp), `rb` (gone), `tr` / `rk` (tree / rock
    index, 0 gone / 1 back), `res` (kingdom, gold, wood, stone, food — only when changed); the state adds per kingdom `res`,
    `cap`, `boost` and `bq` (buildings' queues); the start message also `blds`, `trees`, `rocks` (used up). New ST codes:
    build 6, farm 7, dig 8, carryWood 9, carryStone 10, walk 11 (to work); `WORKING` = the ones that swing a tool.
    The map (kdmap.js) plants at least 30 trees within 42 m of every castle spot (one spot had hardly any wood).
  - Screen (stage 3): `kdview.js` `makeBuilding(type, tier, colour)` (one merged mesh per building, low-poly, roofs / banners
    in the kingdom's colour, tiers add parts), `makeScaffold` (a site's frame; the building grows up out of the ground with
    its progress), `makeWallMesh` (every wall piece in one InstancedMesh), trees / rocks used up are hidden (`setTree`,
    `setRock`, `flushTrees`). `kdmodels.js`: workers carry a bundle of logs / a stone block on their back (ST 9 / 10) and swing
    their tool while working (`u.act`). kdgame.js: the resource bar (`.kd-res`, top left above the kingdoms), the hammer
    button / B (`.kd-build` menu: every building with its cost, unaffordable ones in red), placing (`this.place`: a
    see-through building (`ghostMat`) + a green / red outline that follows the mouse (touch: tap moves it, the Build button
    confirms), R / Turn, Esc / right click / ✕ stops, Shift keeps building; walls: a start, then an end, preview of every
    piece, the next wall starts where the last ended; the client checks `placeProblem` on its own copy of the walking grid
    (`cnav`, rebuilt from the castles and buildings when they change) and the cost first; the host checks again), building
    cards (click any building: health, tier, being built / upgrading %, what it does, workers, the barracks' training, the
    market's trade buttons, Upgrade, Pull down (asks "Sure?" first)), a white / red outline round the chosen building,
    right click (touch: tap with workers selected) on a tree, rock or your site / farm / mine = work there.
  - War (stage 4): `kdunits.js` adds knight (role horse, `need` 'horses', a tier 2 barracks), crossbowman (`pierce`: armour
    counts half), ram (`onlyBld`), catapult (`splash` 3, `min` 6), trebuchet (range 46, `unitMul` 0.25), boat (`carry` 10, no
    attack), warship (archers); every type has `vs` (the counters: spear ×3 vs knight, knight ×2 vs archers / crossbowmen /
    workers / catapults, archer ×1.6 vs swordsman / spearman, swordsman ×1.5 vs spearman…) and `bld` (× against buildings and
    castles: rams 3, trebuchets 2.5, catapults 2, archers 0.08…); `hitDamage(att, target, attBoost, defBoost)` = (atk + boost) ×
    counter × 10 / (10 + armour); ST adds aboard 12, sail 13, attack 14 (going to fight); `NavGrid` has `owner` (whose building
    stands on a cell), `breachable(c, k)` and `flow(x, z, k, breach)` (others' walls / gates / buildings passable at +70 a cell:
    soldiers sent past walls go round when that's shorter, else through), and `{ sea: true }` = the ships' grid (water deeper
    than 0.6 m). `kdbuild.js`: barracks train + crossbowman / knight, port trains boat / warship, workshop ram / catapult /
    trebuchet (all `speed` per tier), tower `shot` / `rate`, `RESEARCH` (masonry, architecture, fletching, crossbows, horses,
    plate, siegecraft, trebuchets, shipbuilding, warships, farming, mining: cost, time, `need`), `TIER_NEEDS` (tier 2 needs
    Masonry, tier 3 Architecture), `GOLD_FOR` kill (4 + 10 % of its cost) / wreck (15 % of the building's cost) / research.
    `kdwar.js` (`WAR_METHODS`, put onto KingdomHost: `Object.assign(KingdomHost.prototype, WAR_METHODS)` at the end of kdhost.js):
    `stepWar` (castles: range 26 + 13.5, 18 a shot every 1.2 s; finished towers: tier range / shot / rate; research ticking;
    old join requests dropped), `lookRound` (idle / strolling soldiers: the nearest enemy troop within sight; siege engines and
    warships only shoot what is in range and stay put; workers never start fights), `stepAttack` (to the target's edge: a
    troop, a building (`rectDist`, `besideSpot`), a castle (`WAR.castleR` 13.5 m from its middle — just past the ground it blocks;
    spots round its walls, `u.side` tries further round when one doesn't reach: a ram used to stop just out of reach for ever);
    in range: face it, strike every `rate`; auto fights give up 28 m (`WAR.leash`) from their spot), `strike` (shots →
    `this.shots` → `kdu.f`: kind 0 arrow, 1 bolt, 2 stone, 3 trebuchet rock, 4 tower / castle arrow; splash hurts troops,
    buildings and castles round the spot), `hurt` (hit back: idle soldiers, and workers hit up close), `kill` (st dead, `dels`
    [id, 1] = fell, kills / lost counted, gold to the killer, a sunk boat's cargo dies), `hurtBuilding` (0 health: `kdEv`
    'wrecked', `removeBuilding(b, false)`, gold to whoever did it), `hurtCastle` → `damage()` → `fall(k)` (its troops fall, its
    buildings collapse, `k.mates` cleared). `walk(…, breach)` and the march: the next cell another kingdom's → `wallInWay`:
    that building becomes the target (`u.back` = the march to go back to; inside an attack `u.tgtStack`). Orders (`kdCmd` k):
    'attack' (unit | b | castle), 'board' (ship) and 'unload' (x, z; none = the shore nearest the boat) — boats fixed in a
    later pass (owner: "buggy, don't work on mobile"): `dockNear` picks a place to lie (`s.dock` = water `x, z` + the shore
    spot `lx, lz`): water the BOAT can sail to (the sea's flow field from it; the inland lake / closed bays are other water)
    with dry land within 9 m the TROOPS can walk to; for boarding the shortest WALK decides, not the straight line (v14.3: on
    Seven Isles they were sent up to 590 m round the bay and gave up). Boarding troops walk to that fixed shore spot
    (they used to chase the moving boat and give up mid-way) and get on once the boat lies there (`getOn`), or whenever they
    are within 5.5 m of it; no such place → `kdEv` boatfar at once; a boat sent elsewhere meanwhile (`shipTo` clears
    `s.dock`) → they stop waiting; `u.boardBy` 150 s at most. Ships steer along the field with look-ahead (`NavGrid.ahead`:
    the farthest point straight ahead, ≤ 18 m), slow in turns and coming in, slide round corners, retry once when held up
    (`s.retry`); the troops on board move with their boat (`carry`, also after `separateShips`, which keeps ships
    `SHIP_GAP` apart (boat 3, warship 4.2 a side) with a gentle shove). Unloading puts each on a free cell of its own; a
    warship that can't get in range from the water gives up (`kdEv` noreach). Orders never move troops that are aboard.
    'move' with ships = `shipMove` (sail). Research `{t:'kdResearch', id}` (one at a time, paid; `kdEv`
    researched; farming / mining +30 %, plate +2 armour, fletching +3 m range and +2 attack for ranged / towers / castles).
    Joining: `{t:'kdAsk', n}` (only a player whose own castle fell, to a standing kingdom with a player) → that player gets
    `kdEv` ask → `{t:'kdAnswer', from, yes}` → `k.mates` gets them: `kingOf(id)` returns that kingdom for them (they give
    orders, build…); the results' `winners` include the mates. State per kingdom adds `tech`, `rs` [id, s left], `kills`,
    `mates`; standings add kills / lost / wrecked / built / mates; `over.online`. Idle workers that find nothing within 80 m
    look further (150 m) before giving up.
  - War on the screen (kdgame.js): `me` = the kingdom I rule (mine, or the one I joined). Fallen troops (`r` how 1) topple
    (`u.fall`, siege engines collapse, ships tilt and sink), lie 6 s, sink away (`this.dying`); aboard ones are hidden
    (`u.hide`). `shotsMsg` / `stepFlying` (InstancedMesh arrows / stones on arcs), `puff` / `stepPuffs` (smoke from damaged
    buildings and castles, fire below 30–40 %, dust when something falls down), a fallen castle sinks into ruins. Right click /
    touch tap with troops selected: `warOrder` (enemy troop / building / castle = attack (red ring); own boat = board (touch:
    a tap on your boat with land troops selected boards it; a second tap selects it); boats selected + dry land = unload (the
    rest of the selection walks there); ships + water = sail). Card buttons (`actsHTML`): "Board boat" (the nearest boat of
    mine with room, `boardBoat`) and "Land troops" (unload at the nearest shore); `shipTip` says how per device. Picking skips
    hidden passengers (they used to be picked instead of their boat) and measures a ship by its hull's line on screen; box /
    double-click / Ctrl+A / army selection skip them too; ships get a ring round the whole hull. Models: `hullGeo` /
    `deckGeo` (tapered hull: pointed bow, rounded stern, keel, sheer; inside in lighter wood) and `stick` (oars) in
    kdmodels.js: a longboat (benches, stem post, three oars a side, steering oar) and a cog (fore and stern castles, rails,
    shields, a sail with a cross, a pennant). The flask button / U = the research panel (`.kd-research`); train and
    upgrade buttons say what research they need; `alarm()` (a horn + `.kd-alert` "under attack" button that flies you there,
    at most every 20 s); `.kd-out` (your castle fell: ask a kingdom to let you in) and `.kd-asks` (someone asks you: Let them
    in / No). `kdmodels.js` `RIG` per type (bone pivots; 'foot', 'horse' with four legs in diagonal pairs, 'siege' arm / log
    swinging with `u.act` when it fires, 'ship'), the new models (`design()`; people stay in `designFoot()`). Sounds
    `playKd` (clash, bow, thud, crumble, fall, horn) in audio.js.
  - Account stats (stage 4): online matches only (`over.online`, never Practice / bot games): `acct.kdReport(won, kills, lost,
    built, wrecked)` → `kd_report` RPC (supabase.sql: profiles `kd_matches`, `kd_wins`, `kd_kills`, `kd_lost`, `kd_built`,
    `kd_wrecked`, at most once every 2 minutes, clamped) → shown in the account's stats once played. The owner has to re-run
    `supabase.sql`. No leaderboard (owner's choice).
  - Map vote (lobby): every player (not only the leader) taps a card (`#kd-vote`, `renderKdVote()` in main.js) → `{t:'kdVote', map}`
    (tap your vote again = `map: null`); the server keeps `p.kdVote` (only ready maps) and sends it in the roster as `kv`;
    `startKingdoms` plays `tallyVotes()` (kdhost.js: most votes; a tie or no votes = one of them at random).
  - HUD layout (v8.4, owner: "hide the leaderboard", "less cluttered on phones / iPads", "resources more visible", "easier to understand"):
    top left = the resource bar (`.kd-res`: one button per resource with its name under the number; a tap = `RES_HELP` hint; troops red
    at the cap) and under it the kingdoms list (`.kd-board`: header button `.kd-lhead` Hide / Show → `setListHidden`, class
    `kd-list-hide`, localStorage `siteline-kd-list`, folded at first when narrow; Tab still opens it); bottom right = main actions with
    names (`.kd-btns`: Build, Research, Army, Box select (touch), Castle); top right = small buttons (`.kd-corner`: How to play, quick
    messages, chat, menu; quick messages open under them). `kd-narrow` = width < 760 OR height < 500 (phones in landscape): the clock
    moves under the top-right buttons, no line under it, the list folds while a card is open (`kd-has-sel`), card tips hidden. How to
    play (`toggleHelp`, `.kd-help`, icon `help`): goal, resources, getting started, controls for touch or PC; opens by itself the first
    game on a device (localStorage `siteline-kd-help`). Castle name labels sit under every panel (`.kd-labels` z-index −1).
  - Controller (`pollPad` in kdgame.js, same conventions as the board games): left stick moves the map, right stick turns (x) and
    zooms (y), LT / RT zoom; a ring in the middle of the screen (`.kd-reticle`, `padAim`; a mouse move / touch hides it) is the
    pointer: A = left click there (select, twice = all of a kind; places a building, walls start / end), X = right click (send /
    attack / work), B = stop placing / clear, Y = army (setup: Ready), LB build menu, RB research (turns while placing), L3 castle,
    View the kingdoms list, Start pause (padnav). D-pad = the on-screen buttons (`padUI`): `get buyOpen()` (padUI or a panel open:
    build, research, help, quick messages — those carry role="dialog" so the highlight stays inside) makes padnav.js drive them;
    its B is an untrusted Escape sent to window AND document (only the first within 60 ms counts, `synEsc`), which with no
    panel open leaves the buttons. How to play lists the controller once one is seen (`padSeen`).
  - `kdview.js` (screens): `buildKdWorld(map, G)` = the ground (one flat-shaded mesh, colour per grid point so coasts blend,
    each triangle a touch lighter / darker), a sea floor plane the colour of deep water, a see-through sea, trees (2 kinds) and rocks
    as InstancedMeshes (`clearTrees([{x, z, r}])` hides the ones under castles); `makeCastle(colour)` (one merged mesh: plinth, curtain
    walls with merlons, 4 corner towers and the gatehouse with roofs in the kingdom's colour, the keep with a hip roof and a round
    tower, banners, a well; + a waving flag: `userData.update(t)`), `mergeParts`, `makeGroundRing`.
  - `kdgame.js` `KingdomsGame`: the camera looks at (x, z) from `dist` 22–260 m (`ZOOM_MIN` / `ZOOM_MAX`), tilting more top-down when
    zoomed out, turned by `yaw`. PC: left-drag pans (the point under the mouse stays under it), right-drag turns (and zooms), wheel
    zooms towards the mouse, W A S D / arrows pan, Q / E turn, + / − zoom, Space / H home, G quick messages (then 1–0), Enter / T / Y
    chat, Tab the list, Esc pause. Touch: one finger pans, two pinch-zoom and twist-turn, a tap acts. A click / tap in the setup does
    nothing (castles stay where they are put). HUD: phase + clock (top), Ready (setup), the kingdoms list (castle %, buildings; tap = fly there; behind a button on
    narrow screens), buttons home / quick messages / chat / list / menu (bottom right), name labels over castles with speech bubbles,
    a feed (chat + events), big centre text, hints. Sound: the beach ambience.
  - Practice bots (stage 5, v8.3): `kdbot.js` `KdBot` (host only; one per bot kingdom, made in the `KingdomHost` constructor from
    `opts.bots` / `opts.level`; Practice only — online `bots` is always 0). Practice menu: `#p-kdbots` (0 = "None: build alone" =
    the sandbox, 1–7 bot kingdoms) and `#p-kdlevel` (`settings.practice.kdBots` / `kdLevel`) → `practice({kind:'kd', map, sandbox:
    !bots, bots, level})`. Bot kingdoms are kingdoms with `bot: true`, ids `kdbot<i>`, names `KD_BOT_NAMES` (Ironvale, Ashford…; the
    list shows "(bot)"), spread round the map with the player by `spotsFor`; not players in the room; nobody can ask to join one.
    With bots there is no clock, and the match ends ('fallen', "your castle fell") as soon as no player's kingdom stands.
    A bot plays by the players' rules through the same host functions (`place`, `enqueue`, `upgrade`, `research`, `order`; `enqueue` /
    `upgrade` were split out of the `kdTrain` / `kdUpgrade` messages for it), stepped with the troops (`step(KD.step)`, thinking every
    `KD_BOT[level].think` s): `defend` (enemy SOLDIERS, or anyone attacking its things, within 48 m of its castle / 22 m of its
    buildings → its soldiers not out on a wave attack them; a neighbour's workers are ignored), `research` (its `tech` list in order;
    overdue 3 min+ (the first one: as soon as it is due, from 3 min) it stops building until it can pay), `build` (needs in order: a house when room ≤ 3, farms (1 + workers / 6, up to
    `farms`; more when short of food with wood to spare), barracks, a mine, blacksmith, towers (towards the nearest enemy), market,
    2nd barracks (hard), workshop (after Siegecraft); saves up for the first it can't pay; `findPlace`: rings round the castle, facing
    it, rings 2.5 m apart (a small island's usable ground can be a thin band), ≥ 3 m from other buildings, never on the gate's road, only where its workers can walk (`nav.reach` from the gate) and never where it would cut its own ground in two (`cutsOff`: a walk from the gate with and without it, e.g. a mine across Seven Isles' causeway shut the farm off and the bot starved); a site
    untouched for 2 min is pulled down; upgrades after 6 min), `train` (workers up to `workers` + 1 / 2 min, soldiers by the `mix`
    weights at each barracks, rams / catapults at the workshop; never more soldiers than 1.4 × the wave + 4), `attack` (from `wave` s
    with `army` soldiers: every soldier (rams too) at the nearest kingdom's castle (a player's slightly preferred); idle wave members are
    sent on again; most of the wave gone or the target fallen → home, `again` s later, + `grow` soldiers). Levels (`KD_BOT`): easy
    first wave ~10 min with 9, 2 farms, little research, no towers; normal ~6.7 min with 13; hard ~4.7 min with 15, more workers,
    two barracks, knights / crossbows / rams. With an idle player: easy leaves you standing at 20 min, normal / hard take the castle
    at ~9 / ~8 min. Workers (everyone's, kdhost.js): a builder whose nearest side of a site is boxed in picks the nearest side it can
    walk to (`buildSpot`); a site nobody can reach is skipped for 30 s (`b.bad`), so workers keep gathering. Buildings have `at`.
  - `node check_kingdoms.mjs [seed]` (~9 s; seeded random numbers, so a failing run can be repeated with its seed): Practice bots (kingdoms, names, spread, the clock; after 6 min each bot has houses, farms, barracks, 10+ workers, research, no debt, no overlapping buildings, a step < 3 ms; they attack within 12 min; the player's castle falling ends it with a bot winning; no joining a bot; hard does more than easy; Twin Shores and Seven Isles; no bots online; the sandbox empty); war (the
    counters; a duel; archers from range; idle soldiers going for enemies and giving up far away; workers only fighting back;
    castles shooting; knocking a house down for gold; walls blocking and broken through; a ram and a catapult on a castle; a
    castle falling with its troops and buildings; research order, time and what it opens; a port's boat, boarding, sailing to
    an islet and landing; a warship sinking a boat with its cargo; asking to join, the answer, ruling together, winning
    together), a battle of 640 troops (step time, bandwidth, falls, kills = losses); buildings
    and workers (placing: land, water, someone else's land, money; sites block the ground; workers build it by themselves and
    it pays gold; house room; upgrades; farm fields open, farm workers and food; a mine needs rocks; chopping, carrying home,
    wood and gold, trees used up and growing back; pulling down (refund, ground open, room gone, not someone else's); walls
    (per piece, blocking); gates (blocking while built, then open only to their side); the barracks trains soldiers (paid),
    not workers; the market's trade and income; the blacksmith; a coast for ports; idle workers find work, moved ones wait;
    late joiners get it all; 5 minutes of nobody touching it with nobody on closed ground); troops (the band, wandering on open ground near their spot, nobody inside anybody,
    marching in formation and arriving, front / back order, no orders to others' troops, the sea and islets refused, stop,
    home, the order limit, the queue, training times, the cap, step time with 160 and 640 troops, all 640 arriving from all
    round the island, still troops not re-sent); the maps (land share, sea edge, 8 spots that fit, spread for 2–8 kingdoms, every spot walkable from every other, Twin Shores crossed only by its sandbar, Seven Isles' bay, trees off the sea
    and the castle spots), the vote, and on the real `server.js` with pretend players: the mode lock, room size, castles for everyone,
    castles never moved, quick messages and their limit, joining in the setup / later, ready = early
    start, the clock, a castle falling, leaving and coming back, last castle standing, Practice (no clock, Play
    again). Changes to kdhost.js, kdmap.js, `server.js` or `config.js` need the home server updated.
- **Board Games** (owner's brief, v8.5 = stage 1: chess, checkers, Connect 4; v8.6 = stage 2: Battleship; Estates became its own
  mode instead, see **Estates** below): a 3D table in a dim room. **PUBLIC**: `BOARDGAMES_OPEN = true` / `BOARDGAMES_TESTERS`
  (`test123`) / `boardgamesAllowed()` in `main.js` (lobby `data-mode="bg"`, Practice `data-pmode="bg"`, re-checked in `hideBackrooms()`);
  the host's game tells its room `{t:'settings', bgOk}` and `Server` only takes mode 'bg' with `settings.bgOk` (Practice: always).
  `settings.mode = 'bg'`, server phase `'bg'`, `this.bg`, `this.bgHost` (`startBoardGames(cfg)`, `bgEnd`, `bgOver`); settings `bgGame`,
  `bgClock` (0 / 300 / 600 s each), `bgMove` (0 / 20 s a move), `bgTurn` (Estates, later), `bgColor` ('random' | 'host' = who sits
  first). `this.bg` is excluded wherever code means 2v2 (rememberLeaver / restoreLeaver / replaceBotWith / refill). Room: online 2–6
  (`RULES.bg`, `roomMax()` 6), the first N humans in join order sit (lobby list: "plays" / "watches"), the rest watch; Practice alone
  against a bot (`practice({kind:'bg', game, level, bots: 1, clock, move})`); a friend joining Practice takes the bot's seat (leaving
  gives it back). No bots online. Its own client: `main.js startGame` makes a `BoardGame` (bggame.js, `bgMode`) for `msg.mode === 'bg'`;
  HUD in `#bgm` (bg-* classes), `body.bg-mode` hides the shooter HUD and touch buttons.
  - Rules files (no three.js; host, home server, checks), one interface: `init(seats, opts, rng)`, `view(state, seat)` (what a seat may
    see), `act(state, seat, intent)` → `{ ok, error, events }` (mutates the state), `current(state)` (seats to act), `result(state)`
    (`{ winner: seat | -1, reason }`), `plies`, `timeout(state, seat)`, optional `timeoutMove`, `botDraw`, `standings`, `resign`, `leave`,
    and `bot(state, seat, level, rng)` → one intent. `chessrules.js` (mailbox board, perft-checked move generator, SAN, intents `{ m:
    'e7e8q' }`; reasons checkmate / stalemate / repetition / fifty / material / time / time-draw; bots: easy 1 ply + random slips,
    normal 2 ply, hard 3 ply + quiescence + a small opening book), `checkrules.js` (seat 0 red at the bottom moves first; forced
    jumps, one jump per intent `{ f, t }` with `jumping` = the square that must go on; reasons captured / blocked / quiet (40 moves each
    with no capture or promotion) / time; bots easy random, normal 2-ply, hard 5-ply), `c4rules.js` (7 × 6, `{ c }`, `win` = the four
    cells; reasons four / full; bots easy random + block, normal 4-ply, hard 8-ply with a node budget). Thinking stays < 250 ms.
  - `bghost.js` `BoardHost` (`BG_GAMES` = rules, seats, which options; `addBgGame` for the next games; `BG_SAYS` 8 quick messages;
    `BG` numbers: wait 12 s, grace 30 s, 10 intents a second; `BG_REASONS` = the words for each result). Phases wait (every seat's
    `bgReady`, ≤ 12 s) → play → over (1.8 s later `Server.bgOver(overMsg())` → `{t:'over', mode:'bg', game, winner, winnerName,
    winSeat, reason, draw, standings, moves, seats, online}`). Clocks / move timers on real time (`performance.now`). Messages: client →
    `bgReady`, `bgSync`, `bgSay {i}`, `bgAct {a}` (watchers get `bgNo`), `bgResign`, `bgDraw {k: offer|yes|no}` (chess / checkers, one
    offer per 20 plies, bots answer by `botDraw`); host → `{t:'bg', n, s}` (s = `stateFor(id)`: that player's own view, `me` = their
    seat or −1), `{t:'bgfx', n, k…}` (the events of that state, sent first: moves, captures, drops), `bgt` (clocks once a second),
    `bgEv` (go, say, left, back, took, timeout), `bgNo {text}`. The start message carries `bg: stateFor(id)` per player (never one
    broadcast: Battleship's fleets will be secret). Leaving: the seat waits `BG.grace` 30 s for the same name to come back (`join` →
    'back'), then the other player wins ('left'); nobody left to play = it ends at once. Play again = `restart` → `startBotGame`.
  - Screens: `bgview.js` (the room `buildRoom(G)`: table, felt, legs, rug, walls, the lamp = a SpotLight with shadows unless Low, a
    hemisphere + two soft fills; `makeBoard8(style)` with a–h / 1–8 both ways round, `BOARD_COLORS` wood / green / blue; `Marks` (sel,
    move ring, cap frame, last, check, hover, win); `Anims` (arc, tumble, drop; `finish()` jumps to the end, state never waits);
    `mergeGeo`, `lathe`), one view per game with the same interface (`camDefault(seat)`, `setState(st, fx)`, `pickables`, `hoverAt`,
    `tap(hit)`, `padMove` / `padPress` / `padBack`, `moveList`, `update`, `dispose`): `bgchess.js` (Classic lathe set + Modern set,
    promotion chooser through `game.choose`, captured pieces on trays beside the board), `bgcheck.js` (kings = two men + a gold band;
    a multi-jump keeps the piece selected), `bgc4.js` (the standing frame, ghost disc, drop + bounce, the winning four glow).
    `bggame.js` `BoardGame`: orbit camera (`cam` x y z yaw pitch dist; pitch 0.12–1.5, never under the table), drag / one finger
    turns, right drag / two fingers move, wheel / pinch zoom, Top view (V) / Reset (H), keys A D W S Q E turn, G quick messages
    (1–8), Enter chat, M moves, Esc deselect then pause; a tap = moved < 7 px; controller: right stick turns, triggers zoom, D-pad /
    left stick cursor, A pick, B let go, X reset, Y top view. HUD: two player chips (colour dot, name, bot / you, clock), whose turn,
    corner buttons (quick messages, chat, menu), bottom buttons (Top view, Reset, Moves, Offer draw, Resign "Sure?" 4 s), the draw
    offer Accept / Decline, the chooser, feed, hint, big text. Settings → Board games (`settings.bgs`, synced: `showLegal`,
    `autoQueen`, `pieces` classic / modern, `board`, `camSens`; `applyBgSettings` rebuilds at once). The pause menu has Resign
    (`#btn-bg-resign`, asks first). Sounds `playBg(kind)` (`BGS` in audio.js; room reverb `house`). `bgpics.js` = the game cards'
    pictures (`BG_CARDS`, `paintBgCard`), lobby `#bg-pick` (leader picks) + `#lobby-bgclock` / `-bgmove` / `-bgcolor`, Practice
    `#p-bgpick`, `#p-bglevel`, `#p-bgclock`, `#p-bgmove` (`settings.practice.bgGame` / `bgLevel` / `bgClock` / `bgMove`). Results:
    `showBgOver`; friends see "Playing chess" etc. (`activityText`).
  - Account stats: online games only (`over.online`: no Practice, no bot): `acct.bgReport(game, won, draw)` → RPC `bg_report` in
    `supabase.sql` (profiles `bg_<game>_played` / `_won` for chess, check, c4, ships, estates, `bg_draws`; at most once every 20 s);
    shown in the account's stats once played. The owner has to re-run `supabase.sql`. No leaderboard.
  - Battleship (v8.6): `shiprules.js` (`SHIPS` Flagship 5, Frigate 4, Corvette 3, Gunboat 3, Patrol boat 2; `N` 10; cell = y·10 + x;
    a ship = [x, y, d] (d 0 along x, 1 along y); `fleetProblem`, `randomFleet`, `shipsBot`). Phases 'place' (both seats at once:
    `{ fleet: [[x, y, d] × 5] }` = Ready, `{ unready: 1 }` takes it back until the other is ready) → 'fire' (seat 0 first, one shot a
    turn `{ c }`, no extra shot for a hit) → reason 'fleet'. Events ready / unready / battle / shot {by, c, hit, sunk, name, ship}.
    `view(s, seat)`: your own fleet; of the other only sunk ships (all at the end); watchers only sunk ships. No clock / move
    timer. Bots: easy random, normal hunt-and-target + parity, hard probability density. `bgships.js` `ShipsView`: two trays
    (`Z0` ±3.95, seat 1's turned round, `S` 0.62 m a square, labels A–J / 1–10 in the sea texture), our own ship models (extruded
    hull + merged top per ship), a dock beside your tray while setting up (tap a ship, tap a square: centred there, kept inside;
    tap a placed ship to pick it up; ghost green / red on hover), pegs (InstancedMesh white / red), shells (arc 0.65 s, the new peg
    waits for it), splash / burst + smoke, sunk ships settle (dark, listing). The camera follows the sea being fired at
    (`autoFocus`); the swap button. View hooks bggame.js now uses for any game: `turnSeat(v)`, `turnText()`, `chipExtra(seat)`
    (the five fleet bars), `buttons()` → `[act, icon, label, disabled]` in `.bg-vbtns` + `hudAct(act)`, `rotate()` (R / RB),
    `padAlt()` (controller View = Ready); bggame `renderViewBtns()`.
  - `node check_boardgames.mjs [seed]` (~8 s, seeded): chess perft (start + 3 tricky positions), mate / stalemate / repetition / 50
    moves / material, checkers (forced and multi-jumps, kings, blocked = loss, the quiet draw), Connect 4 (every line, full board,
    full column refused), Battleship (bad fleets refused, 300 random fleets fit, setting up and taking it back, turns,
    hits / sinking / winning, fleets never in another seat's or a watcher's view or in any message online, bots get better by level),
    and the host on the real `server.js` with pretend players (the mode lock, room size, seats and watchers,
    wait / ready, illegal moves and watchers refused, clocks and the move timer, late joiners, quick messages and their limit, draw
    offers, resign, leaving and coming back, the grace running out, back to the lobby, bot-vs-bot games at every level within the
    time budget, Practice with a friend joining and leaving, Play again). Changes to the rules files, `bghost.js`, `server.js` or
    `config.js` need the home server updated.
- **Estates** (owner's brief, Dec 2026; stage 1 = the whole rules, the host, bots, lobby + Practice, a bright playable board,
  every screen, basic sounds, stats, checks (released in v8.9). The planned stage 2 (toy look, more animations, music) and stage 3
  (game controller, quick reactions, "skip animations" switch) are NO LONGER PLANNED (v9.7: the v8.9 patch note promising them was reworded)). A property-trading board game: a faithful copy of the classic game's RULES only, with our OWN names, cards,
  art and look (never the classic game's name, street names, logo, mascot, card text or art; `check_estates.mjs` greps the board
  for the classic names). Its OWN mode (not in the Board Games picker): **PUBLIC** `ESTATES_OPEN = true` / `ESTATES_TESTERS` (`test123`)
  / `estatesAllowed()` in `main.js` (lobby `data-mode="es"`, Practice `data-pmode="es"`, re-checked in `hideBackrooms()`); the host's
  game tells its room `{t:'settings', esOk}` and `Server` only takes mode 'es' with `settings.esOk` (Practice: always).
  `settings.mode = 'es'`, server phase `'es'`, `this.es`, `this.esHost` (`startEstates(cfg)`, `esEnd`, `esOver`); `this.es` is excluded
  wherever code means 2v2 (rememberLeaver / restoreLeaver / replaceBotWith / refill). Settings `esTime` (0 / 30 / 60 min), `esTurn`
  (0 / 60 / 120 s a step), `esShort`, `esPark`. Online 2–6 (`RULES.es`, `roomMax()` 6), no bots online; Practice alone against 1–5 bots
  (`practice({kind:'es', bots, level, time, short, park})`; a friend joining takes a bot's seat). Its own client: `main.js startGame`
  makes an `EstatesGame` (esgame.js, `esMode`) for `msg.mode === 'es'`; HUD in `#esm` (es-* classes; `#esm .ico` inherits its colour:
  the global `.ico` is white), `body.es-mode` hides the shooter HUD and touch buttons. Lobby card picture `#es-pic`, Practice `#p-espic`
  (`paintEsCard` in esview.js); results `showEsOver`; friends see "Playing Estates"; the pause menu's `#btn-bg-resign` = "Give up".
  - `estatesrules.js` (no three.js; host, home server, checks): `ES` numbers ($1500 start, $200 Start, $50 jail, 32 houses / 12
    hotels, `short` [3, 2] streets dealt per player for 2 / more players, paid for from the start money), `SQUARES` (40; own names: Pebble Lane … Starlight Point),
    `GROUPS` (cocoa, sky, bubblegum, tangerine, cherry, lemon, mint, blueberry: 2-3-3-3-3-3-3-2), `STATIONS` 5/15/25/35
    (`STATION_RENT` 25/50/100/200), `UTILITIES` 12/28 (dice × 4 / × 10), taxes at 4 ($200) and 38 ($100), Fortune 7/22/36 and Council
    2/17/33 (`FORTUNE` / `COUNCIL`, 16 cards each, our own text; effects go / back / near / cash / each / repair / jail / free; a card
    goes back under its pile, a kept Get out of Jail card only once used), jail 10, Go to Jail 30, Picnic Park 20 (with `opts.park` it
    pays out the taxes and fines collected). Seeded dice (`init(n, opts, rng)`, `s.seed`): the same seed replays the same game.
    `act(s, seat, intent)` → `{ ok, error, events }`; intents roll, jailpay, jailcard, buy, decline (→ auction to everyone), bid
    {amount}, pass, build / sell / mortgage / unmortgage {sq}, sellAll {g}, pay, bankrupt, end, offer {to, give, get} (props, cash,
    cards), accept / reject / cancel {id}. Even building (`buildProblem` / `sellProblem`), no building with a mortgaged street in the
    group, mortgage = half the price, unmortgage +10 % (`unmortgageCost`), a mortgaged street taken in a trade / bankruptcy costs its
    10 % fee (`feeOf`). Debts (`s.debts`): sell / mortgage until you can `pay`, or `bankrupt` (to a player: everything, cards too; to the
    bank: the streets are auctioned one by one). Doubles throw again, three = jail; jail = pay, card, or 3 tries (the third miss pays and
    moves). `view(s, seat)` hides the seed and the decks. Bots `bot(s, seat, level, rng)`: easy buys at random, normal buys most and
    builds when it can, hard values groups, keeps a cash buffer, builds where it pays and trades sensibly (`< 250 ms`, worst ~8 ms).
  - `eshost.js` `EstatesHost` (host's browser and home server; `EH` numbers: wait 12 s, grace 30 s, 12 intents a second, auction 12 s
    (+ at least 6 s after a bid), offers 45 s, `times`, `turns`, results 2.5 s after the end). `esPace(events)` = how long screens take
    to show them (bots wait for it; esgame plays the events at the same pace). Messages: client → `esReady`, `esSync`, `esSay {i}`
    (`ES_SAYS` 8, 1.2 s apart), `esAct {a}`, `esQuit`; host → `{t:'es', n, s}` (`stateFor(id)`: that player's view, `me` = seat or −1),
    `{t:'esfx', n, ev}` (sent before the state it leads to), `est` (clocks), `esEv` (go, say, left, back, gone…), `esNo {text}`.
    Seats: `ES_TOKENS` lantern / kite / key / teapot / sailboat / rocket, `ES_COLORS`. Leaving: the seat waits 30 s for the same name
    (`join` → back), then `drop`: their things go back to the bank and the game goes on; joining mid-game = watching. Ends: last one with
    money ('last'), the clock ('time': the richest by `worth`), or `ES.longTurns` ('long'). `over {mode: 'es', winner, standings, reason,
    turns, time, seats, online}`.
  - Screens: `esview.js` (the island world: sky, sea, trees, clouds; the cream board painted on a canvas; `squareAt`, `tokenSpot`,
    `buildSpot`, `flagSpot`, `paintEsCard`), `esmodels.js` (tokens, dice, houses, hotels, flags), `esgame.js` (orbit camera like the
    board games; an event queue played at `esPace` speed (faster when it piles up), `reconcile()` snaps to the host's state; the state
    never waits for an animation; `settings.ess` = `{ skip, follow, music }` (`ES_SETTINGS_DEFAULTS`; the switches belong to stage 3);
    chips with cash counting smoothly, whose turn, big Roll / Buy / Auction / End turn buttons, auction / debt / offer panels, the deed
    card (tap any square), My properties (build / sell / mortgage per street), Trade (pick a player, streets, money, cards), Fortune /
    Council cards, feed, hint, "Sold!" stamp; keys Space roll / end, B buy, N auction, P properties, T trade, V top view, H reset, G
    quick messages + 1–8, Enter chat). Sounds `playEs(kind)` in audio.js (room `sunny`, ambience 'beach').
  - Account stats: online games only (`over.online`): `acct.esReport(won, rank)` → RPC `es_report` (`supabase.sql`: profiles
    `es_played`, `es_won`, `es_podium`, at most once a minute). The owner has to re-run `supabase.sql`. No leaderboard.
  - `node check_estates.mjs [seed] [-v]` (~1 s): the board (counts, groups, decks, no classic names), every rent table, moving / Start /
    doubles, jail (all ways out), buying and auctions, building evenly, the bank's houses, selling, hotels, mortgages, taxes, Picnic Park,
    every card kind, debts and bankruptcy (to a player and to the bank), trades, the short game, seed replays, hidden views; bot games at
    every level within 250 ms a move; and the host on the real `server.js` with pretend players (mode lock, options, room 2–6, wrong
    player refused, watchers, quick messages, the intent limit, auctions and offers on the clock, leaving and coming back, the grace
    running out, timed games, the turn timer, a whole online game, Practice with a friend joining and leaving, Play again). Changes to
    `estatesrules.js`, `eshost.js`, `server.js` or `config.js` need the home server updated.
- **Hexlands** (owner's brief, Dec 2026, v13.1: "remake the original hex trading board game, its rules, an expansion for more
  players, animations for building and for cards you pick up"). The classic hex-island trading game's RULES only, with our OWN
  name, resources, cards, pieces, art and words (never the original's name, logo, card art, piece designs or rulebook text).
  Its own mode: **PUBLIC** `HEXLANDS_OPEN = true` / `HEXLANDS_TESTERS` (`test123`) / `hexlandsAllowed()` in `main.js` (lobby
  `data-mode="hx"`, Practice `data-pmode="hx"`); the host's game tells its room `{t:'settings', hxOk}` and `Server` only takes mode
  'hx' with `settings.hxOk` (Practice: always). `settings.mode = 'hx'`, server phase `'hx'`, `this.hx`, `this.hxHost`
  (`startHexlands(cfg)`, `hxEnd`, `hxOver`); `this.hx` is excluded wherever code means 2v2. Setting `hxTurn` (0 / 60 / 120 s a step,
  `#lobby-hxturn`). Online 2–6 (`RULES.hx`), no bots online; Practice alone against 1–5 bots (`practice({kind:'hx', bots, level,
  turn})`). 2–4 seats: the standard island (19 tiles); 5–6 seats (`bigFor(n)`): the big island (30 tiles, more harbours, bigger
  bank) and the **builders' round** after every turn (each other player in turn may build or buy, no trading or playing cards).
  Rewards: Hexlands pays out with `playReward` under mode `'bg'` (money only; `earn_play` has no 'hx'), so no `supabase.sql` rerun.
  - `hxrules.js` (no three.js; host, home server, checks): resources Timber `t`, Clay `c`, Wool `w`, Grain `g`, Stone `s`
    (`RES`, `RES_NAMES`, `RES_COLORS`), terrain incl. the Badlands (desert), `COST` (road t+c, village t+c+w+g, town 2g+3s, charter
    w+g+s), `HX` numbers (10 points to win on your own turn, 15 roads / 5 villages / 4 towns, a 7 makes everyone over 7 cards hand back
    half, the Great Road ≥ 5 roads, the Ranger Corps ≥ 3 Rangers, 2 points each), charters (`CARDS`: ranger = move the Bandit,
    monument = 1 point, roadworks = 2 free roads, windfall = any 2 from the bank, market = name a resource, take all of it; not played
    the turn bought, one a turn, monuments count hidden), `makeBoard(big, seed)` (seeded tiles, numbers with no 6/8 next to each
    other, harbours 3:1 and 2:1), snake setup (the second village pays its tiles), distance rule, `rate()` (4:1 / 3:1 / 2:1),
    player offers (`offerProblem`), the bank running short (several owed: nobody gets that resource; one owed: what is left), longest road with
    breaks through other villages, `view(s, seat)` (hidden hands and charters), `standings`, bots `bot(s, seat, level, rng)` and
    `answer(...)` (easy / normal / hard), `autoAct` (a timed-out step done for you).
  - `hxhost.js` `HexlandsHost` (host's browser and home server; `HH`: wait 12 s, grace 45 s, 14 intents a second, offers 45 s
    (a bot's 14 s), `turns`, results 3 s after the end). `hxPace(events)` = how long the screens take to show them (bots wait;
    hxgame plays them at the same pace). Messages: client → `hxReady`, `hxSync`, `hxSay {i}` (`HX_SAYS` 8, 1.2 s apart),
    `hxAct {a}`, `hxQuit`; host → `{t:'hx', n, s}` (that player's view), `{t:'hxfx', n, ev}` (sent before the state it leads to),
    `hxt` (timers), `hxEv` (go, say, left, back, gone…), `hxNo {text}`. Leaving: the seat waits 45 s for the same name, then `drop`:
    its pieces come off the island and the game goes on; joining mid-game = watching. `over {mode: 'hx', winner, standings, reason,
    turns, time, seats, big, online}` → `showHxOver` in main.js.
  - Screens: `hxview.js` (the island: tiles with low-poly forests, clay pits, sheep, fields, rocks, number discs, harbours, sea,
    sky), `hxmodels.js` (roads, villages, towns, the Bandit, dice; `PIECE` sizes), `hxgame.js` `HexlandsGame` (`hxMode`, HUD in `#hxm`,
    hx-* classes in style.css, `body.hx-mode`; `.hx-narrow` phones, `.hx-short` phones on their side; orbit camera with a view offset
    that keeps the island above the hand; an event queue played at `hxPace` speed, `reconcile()` snaps to the host's state; pieces
    drop / grow / slide in with dust and sparkles, resource and charter cards fly from the tile (or the bank, or a player) to your hand
    and only count once they land (`pend`), dice on a tray, number discs bounce, the Bandit hops; picks: glowing spots, a ghost piece
    under the mouse, two taps or "Build here" on touch; trade / bank / discard / windfall / market / costs panels; keys Space, 1–3 or R
    build, 4 / C charter, T trade, V top view, H reset, G quick messages, Enter chat; `timeScale` slows everything down for testing).
  - `node check_hexlands.mjs [seed]`: the boards (both sizes, numbers, harbours), costs, setup and the snake order, the distance rule,
    production and the bank running out, 7s / discards / the Bandit / stealing, every charter, trades (offers, bank, harbours), the
    Great Road (incl. breaks) and the Ranger Corps, winning, hidden views, the builders' round, bot games for 2–6 players, and the host
    on the real `server.js` with pretend players (room size, watchers, quick messages, secret charters, offers running out, leaving
    and coming back, the grace running out, the turn timer, Practice at every level and on the big island, Play again). Changes to `hxrules.js`, `hxhost.js`, `server.js` or `config.js` need the home server updated.
- **Blend In** (owner's brief, Dec 2026: a hide-among-the-NPCs mode in the spirit of Roblox's Dingus, our own game, nothing
  copied; released in v10.0, open to everyone (`HIDE_OPEN`), together with Carts vs Drones, the Kingdoms boats fix and
  Kingdoms controller support). `settings.mode = 'hd'`, server phase `'hd'`, `this.hd`, `this.hdHost` (`startHide(cfg)`,
  `hdEnd`, `hdOver`). `HIDE_OPEN = true` / `HIDE_TESTERS` (`test123`) / `hideAllowed()` in `main.js` (lobby `data-mode="hd"`,
  Practice `data-pmode="hd"`, re-checked in `hideBackrooms()`); the host's game tells its room `{t:'settings', hdOk}` and `Server` only
  takes mode 'hd' with `settings.hdOk` (Practice: always). Lobby: `#lobby-hdmode` (Task mode / Gem grab), `#lobby-hdmap` (a map or a
  different one each round), `#lobby-hdrounds` 5 / 8 / 12 (`settings.hdMode` / `hdMap` / `hdRounds`). Online 2–8 humans
  (`RULES.hd`, `roomMax()` 8), NO bots online; Practice alone with 1–5 bots (`#p-hdmode`, `#p-hdmap`, `#p-hdbots`, `#p-hdrounds`,
  difficulty `#p-level`; bots hunt, hide and the townspeople fill the rest). Its own client like Deathrun: `main.js startGame` makes a
  `HideGame` (hdgame.js, `hdMode`) for `msg.mode === 'hd'`; HUD in `#hdm` (hd-* classes in style.css + modern rules in ui.css),
  `body.hd-mode` + `hd-hide` / `hd-hunt` / `hd-watching` / `hd-menu` (NOT `hd-spec`: `.hd-spec` is the spectator bar's class, and
  on the body it shrank the page to a strip).
  - The game: each round ONE hunter (first person, a pistol, `HD.tries` 3 tries a round), everyone else hides as one of the crowd
    (third person, over the shoulder). Free-for-all points: catching a hider 3 (+2 for the last one), a job on your list 1 (+1 for
    the whole list, then a new list), a gem 1 / gold gem 3 (carried; paid only if you survive, spilled on the ground when caught),
    surviving the round 3, your trap mine catching someone 1 (`HD.points`). Most points after the last round wins (`over` →
    `showHdOver`). A round ends at the time (Task mode 180 s, Gem grab 150 s) or when every hider is caught. A shot on a
    townsperson uses a try; out of tries = no more shots and the round is cut to 20 s. Caught hiders watch (over the shoulder of
    the hunter or anyone still hiding: click / arrows / `#spec-bar`-like `.hd-spec` bar) until the next round.
  - Who hunts: a shuffled queue (bots too in Practice), never the same one twice running, a newcomer slotted into what is left of
    the queue (`nextHunter`). Joining mid-round = watching (role 'w') until the next round; leaving keeps your points by name
    online (`gone`); the hunter leaving ends the round ('left'); online with fewer than 2 humans the match ends. A hider who leaves:
    their figure walks on as a townsperson.
  - ANONYMITY: everyone in the crowd is a "figure" with a number shuffled every round (`crowd()`); screens are told positions and
    looks only (`hds` snapshots: figure number, x y z yaw anim arg speed; `hd` state: figures' outfit seeds). Who is who is never
    sent while it matters: your own figure comes in your private `hdMe` (`meFor`), caught players and watchers get `reveal`, the end
    of a round reveals everyone. The hunter is blind in the intro (`HD.intro` 7 s: their snapshots are empty, `.hd-blind`).
  - Looks: no fixed characters. `outfit(seed, theme)` (hdlogic.js) picks hair, hat (cap, beanie, trilby, bucket hat, beret,
    headphones), top (t-shirt, hoodie, open jacket, jumper, shirt, long coat, waistcoat), trousers / jeans / shorts / skirt, shoes,
    colours, patterns, glasses / sunglasses / scarf / backpack / bag / tie, height and build, weighted by the map's theme (scarves and
    hats in the snow). `hdmodel.js` (shapes redone in v16.6: `rev` = turned round an axis, `shell` = cloth with a thickness, `loft`, `ribbon`; what hangs over the belt needs the waist to go in under it, see `waist`; look at
    every top × every kind of legs, girth 0.9 and 1.12, front and back, after a change) builds a person from it (one mesh per body segment with vertex colours: one material for the whole
    crowd; same segment names as models.js, so ragdoll.js drops them) + `animatePerson` (walk, the job poses `POSES`: use, sit,
    crouch, read, sweep, water, drink, warm, scope, reach, fish, call; gestures `EMOTES` phone / wave / stretch / look; pick up; stuck;
    jump) + `makeHunter` (long dark coat, hat).
  - Jobs (Task mode): `TASKS` in hdlogic.js (name, pose, seconds), task spots ('stations') on each map; townspeople walk between them
    and do them too, so doing your list blends in. E / the hand button / B starts the one in reach (`hdTask`, host checks reach 1.3 m
    and that nobody is using it), moving off stops it. Gems (Gem grab): appear on `gemSpots`, fade after 18–34 s; townspeople NEVER
    take them (owner's rule, v10.5: `choose` no longer sends them to gems, `takeGem` refuses a figure with no player), only players
    and Practice bot hiders; E grabs (`hdGemTake`, 1.6 m).
  - Abilities (the owner's word; `POWERS` / `hdPower` in the code): picked on the abilities screen before the first round (one for
    hiding, one for hunting), work from `HD.powerDelay` 10 s into a round, `HD.cooldown` 45 s. Hiders: smoke screen (9 s cloud,
    `HD.smoke`; shots stop in it: `raySmoke`), change outfit (new seed for everyone to see, with a puff), trap mine (at your feet,
    armed after 1.2 s, only its owner sees it, at most 3; another hider stepping on it is stuck `HD.stuck` 3.5 s and in Gem grab drops
    `HD.mineDrop` 3 gems; never the owner or the hunter). Hunter: see through walls (4.5 s, hiders behind walls outlined; `hdX` to the
    hunter only), hint (a ring of 13 m within 8 m of one hider for 12 s; that hider is warned), extra life (one more try, once a
    round). Q / right mouse / RB / LT / the touch ability button (`#btn-alt`).
  - Shots (`hdShot {o, d, f}`): the host believes the hunter's screen's claimed figure if it was on the line in the last 0.75 s
    (positions kept per figure, 0.14 m slack) with no wall or smoke first, else whoever the line meets now; 0.85 s between shots.
  - Bots (`BOT_LEVEL` in hdhost.js, easy / normal / hard): hunters notice running, jumping, someone stuck in a mine or frozen on the
    spot far longer than any townsperson (`stillT` > 12 s), and build a slower hunch about real hiders, only for the 4 nearest
    people in view within 18 m (less while they do a job); they shoot past nobody (`lineClear`) and get more careful after an
    innocent. Bot hiders do their list / chase gems, sometimes sprint (a give-away), and use their abilities sensibly.
  - Maps (`hdmaps.js`, our own designs, ~60 × 50 m; only the Grand Station has a roof): **Market Square** (stalls, café, fountain,
    noticeboard), **Harbour** (quay, three piers, a lighthouse pier, boats, crane, fish stalls), **City Park** (paths, pond with ducks,
    trees, playground, ice-cream van, picnic tables, statue), **Winter Fair** (log cabins, a big tree, fire pit, snowmen, hot chocolate;
    it snows), **Grand Station** (indoors: platforms with a train, ticket hall, departures board, kiosk, coffee, luggage). Built from
    `b.building` / `b.prop` / `b.station` / `b.pool` (water nobody walks into); `loadHdMap(id)` adds the walking grid `HdNav` (0.5 m
    cells, A*), drops task spots nobody can reach (`dropped`, must be 0), and picks gem spots. `hdview.js` draws them (merged meshes
    with vertex colours, a handful of draw calls; moving things: pigeons, ducks, boats, the fountain, fire, snow, the clock) and the
    round's things (gems, smoke, hint ring, mines).
  - Controls: PC W A S D, mouse, E job / gem, Shift run (hiders: it gives you away), 1–4 gestures, Q ability, wheel zooms (the
    wheel and the D-pad both send 'prev' / 'next': `Input.lastWheel` tells them apart), click shoots. Touch: the move stick, the
    hand button, run (`#btn-inspect`), the gesture button `#btn-emote` (data-act `hdEmote`, a bar of four), ability (`#btn-alt`),
    fire. Controller: sticks, A jump, B job / gem, LB run, D-pad gestures, Y zoom, RB / LT ability, RT shoot; the abilities screen
    with the D-pad and A. Sounds `playHide(kind)` in audio.js (+ ambiences hdmarket / hdharbour / hdpark / hdwinter / hdstation).
  - Account: online matches pay through `report_match` with p_mode 'hd' (balance only, never the shooter stats: 25 + 25 a win
    + 2 a catch (≤ 10) + 1 a round survived (≤ 9), 25–100 cents; `reportToAccount` in main.js). Practice never reports (it pays through `earn_play` instead, v10.5). The owner
    has to re-run `supabase.sql`.
  - `node check_hide.mjs [seed]` (~20 s): the maps (one indoors, sizes, every task / gem spot reachable, the hunter's spot free, one
    walking area), every rule above on the real `server.js` with pretend players (mode lock, room 2–8, loading / abilities / ready,
    turns fair and never twice running, the hunter blind and still in the intro, points, tries, walls and smoke stopping shots,
    jobs, gems, every ability and its cooldown, mines, nobody given away, joining, leaving), and whole Practice matches against bots
    (both modes, every difficulty; tick time, bytes a screen). Changes to the hd files, `server.js` or `config.js` need the home
    server updated.
- `check_map.mjs` — `node check_map.mjs outpost` / `node check_map.mjs quarry large` checks every area and spawn is reachable
- `check_br.mjs` — `node check_br.mjs 300` (or `node check_br.mjs 300 0 hard` for one level; `node check_br.mjs 1 <seed>` prints a map) checks
  Level 0 layouts on the real floor: start, key, levers and exit reachable with every ordinary door shut; every room reachable; each gate the
  only way between its sections; C → D only across the pit hall (block the hall: D unreachable); no section a dead end; exit room an
  island; no dead end longer than 4 rooms; the monster starts in A, can only get into sections whose gates are open at each stage, reaches
  every room of the current section, and (doors shut) can follow players back into earlier sections; its home logic (`MonsterBrain`).
- `check_br_monster.mjs` — `node check_br_monster.mjs [easy|normal|hard] [seed = 1]` (seeded: the maze and every choice) plays Level 0 fast with no graphics: two pretend (uncatchable)
  players go through the stages; checks the monster stays in A when a gate opens with them still behind it, follows them into B, C, D (across
  the pit hall), never gets ahead of them, and walks home after chasing someone back.

- Rejoin: the last room joined as a guest is kept in localStorage for 30 min (`siteline-lastroom`); the menu shows
  "Rejoin your last game (CODE)". The host remembers leavers by name (`rememberLeaver` / `restoreLeaver` in `server.js`): team,
  score and money come back. If a whole team leaves a 2v2, the clocks stop for `REJOIN_WAIT` (60 s, `this.hold`) and the round is
  replayed when they are back; after that it is a forfeit. A host who leaves a peer-to-peer room closes it (no rejoin).
- Tutorial (`tutorial.js`, home button `#btn-tutorial` with a "New? Start here" tag until `localStorage['siteline-tutorial']` is '1'):
  a hands-on run on the Outpost practice range, offline and alone (no invite room, no spray wall: `game.noSprayWall`), instead of a
  "How to play" screen. A coach card (`#tut`, top centre; `body.tut-mode` hides `#topbar`) asks for one thing at a time and moves on by
  itself: look, move, jump ×3, walk quietly, shoot 3 still targets (added to the local server in front of you, `spawnTargets`), reload,
  buy a rifle, switch weapons, plant at A (a column of light over the site), defuse; then a centred card with the match rules (from
  RULES / MONEY) and Play a bot match / Stay here / Main menu. Enter (desktop) or Skip (phones) skips a step; ✕ jumps to the last
  card. It only reads `app.game` / `app.server` and gets the server's messages from `deliver()`: no server.js change, nothing online.
  Phones get a one-row header so the card stays clear of the crosshair and the buttons. Test-only modes are never mentioned in it.
  `node check_tutorial.mjs` checks the host side (empty range, still targets count as your kills, planting at A).
- Menus: no "How to play" screen and no tagline under the logo (owner removed both). Loading screen while a game is built
  (`#game-loading`, `beginGame()` in `main.js`: map name, mode, steps on a bar, fades out after the first frames are drawn); messages
  that arrive meanwhile wait in `app.starting` and are handled in order once the game exists (so your spawn is never lost).
- `Game.loop` clamps dt to ≥ 0: a first frame stamped before loading finished used to wind the game clock back by seconds (monsters' jerky
  steps froze until it caught up).
- Phones held upright in a game get the "Turn your device sideways" pop-up (`#rotate`). A self-turning page (`turn.js`) was tried and
  REMOVED at the owner's request; don't bring it back.
- Pause menu on phones: the tap on the pause button also arrived as a click on the dark background (which resumes), so the menu shut
  at once and Leave was unreachable; background taps are ignored for 0.5 s after it opens (`app.pauseAt`). Overlays scroll when taller
  than the screen, and the pause menu is compact (2 columns) when the screen is under 500 px tall.
- Phones: the canvas always fills the page by CSS; `renderer.setSize(w, h, false)` only (never let three.js write a pixel size
  on the canvas, that caused half-black screens after turning the phone). `Game.loop` re-checks the window size 3×/s.
  `stopPageZoom()` in `main.js` blocks pinch / double-tap zoom.

## Must keep working
- Phone, iPad and PC: every feature needs a touch control as well as a keyboard/mouse one.
- `config.js` holds the owner's game servers (`servers`) and Supabase settings. Never blank or remove these values.
  (The Metered relay settings were removed at the owner's request; don't bring them back unless asked.)
- Originals only: no maps, characters, logos or assets copied from existing games
  (for example, no recreations of CS maps).
- All art is generated in code; there are no image files. Sounds: recordings the owner picked (`snd-*.mp3`, see **Recorded sounds**), the rest
  made in code. Only add recordings that are CC0 / public domain or that the owner has the rights to, and credit them in `README.md`.
- No vines/ivy anywhere, and no dry-grass tufts or dirt patches on Flame (the owner removed them).

## Home server (`server/`)
Node + `ws`. `server/server.mjs` imports the root `server.js` and `config.js`, so changes
to the rules, maps or weapons also need the home server updated: the owner re-downloads
the repo ZIP and restarts `server/start.bat`. On Windows (`server/README.txt`; owner's request) `start.bat` runs `server/windows-run.ps1` in a restart loop: at start and every 30 min
(`UPDATE_CHECK_SECONDS`) it asks the GitHub API for the newest commit of `sitev2/siteline` **main** (repo + branch are hard-coded in the script, no setting),
downloads that exact commit's ZIP from codeload (no Git needed) into `server/_update`, checks it holds the key files, then waits until the status page says
`Rooms: 0` and `Players online: 0` (twice, 5 s apart; a server that doesn't answer for 2 min counts as idle), stops node, copies the files over (nothing is deleted;
`node_modules` / `.git` skipped), runs `npm install`, writes the commit to `server/installed-version.txt` and exits so `start.bat` starts it again. At start the
same happens with no waiting. An empty `server/auto-update-off.txt` switches it off; log in `server/update.log`; the owner's own settings go in
`server/my-settings.bat` (read by `start.bat`, never overwritten, because `start.bat` itself is). Keep `windows-run.ps1` working in Windows PowerShell 5.1 (ASCII only,
no `?.` / `??` / `&&`) and keep `start.bat`'s loop as ONE parenthesised block with nothing after it (an update replaces `start.bat` while `cmd` is running it).
Switching over from the old ZIP setup is a one-time ZIP download copied over the old folder (steps in `README.txt`). Don't use it on the Linux / ZimaOS setups.
On Linux (`server/LINUX.txt`, `server/install-linux.sh`: systemd service +
Tailscale Funnel) it updates itself: every (re)start runs `git pull`, and a timer restarts it nightly at 04:30.
On ZimaOS (owner's plan; `server/ZIMAOS.txt`) it is a custom app from `server/zimaos-compose.yml`: `node:22` container running
`server/docker-run.sh` (clones the repo, checks GitHub every 30 min, restarts for an update only when "Players online: 0") + a
`tailscale/tailscale` container (userspace, Funnel via TS_SERVE_CONFIG → http://game:8787). The same server can run on Render (build `cd server && npm install`, start `node server/server.mjs`; free plan sleeps,
the menu's Wake server row handles that). Say so whenever a change touches
`server.js`, `world.js`, `maps.js`, `weapons.js` or `config.js`, or any file they import (`flymaps.js`, the Backrooms' map and creature files:
`brmap.js`, `monster.js`, `garmap.js`, `shifter.js`, `poolmap.js`, `poolhost.js`, `cymap.js`, `cyphoto.js`, `figure.js`, `ghmap.js`, `ghhost.js`,
Deathrun's `drhost.js`, `drmaps.js`, `drtraps.js`, `drphys.js`, Kingdoms' `kdhost.js`, `kdmap.js`, `kdunits.js`, `kdbuild.js`, `kdwar.js`, Carts vs Drones' `cdhost.js`, `cdphys.js`, Board Games' `bghost.js`, `chessrules.js`, `checkrules.js`, `c4rules.js`, `shiprules.js`, Estates' `eshost.js`, `estatesrules.js`, Hexlands' `hxhost.js`, `hxrules.js`, Blend In's `hdhost.js`, `hdlogic.js`, `hdmaps.js`, …).

## Testing
- **Automatic checks (v14.1).** `.github/workflows/checks.yml` runs on every pull request and on main: "Rules 1–3" (`check_all.mjs --part n/3`)
  and "Browser 1–4" (`check_page.mjs --part n/4`). **Merge only when all of them are green** (the owner wants updates merged without being
  asked, so this is what stands between a mistake and the players). A red one: read its log, find out whether the game or the check is
  wrong, fix that; never loosen a check without showing it was the check.
- `node check_all.mjs` (~2 min on 4 cores) = every check with no graphics, side by side; `--part 1/3`, `--list`, names pick some
  (`node check_all.mjs kingdoms cy_`). The random numbers are fixed (`--seed 5` for others), so a failure repeats; checks marked timed (they
  measure the host's thinking time) get a second try alone. A new `check_*.mjs` runs by itself with no arguments; give it a line in `JOBS` if it
  needs some or takes long, or put it in `NOT` if it isn't a check. Every check must exit 1 when it fails.
- `node check_files.mjs` (~2 s) = the things easy to forget: every file reads, every game file is in a file list of `index.html` and the `home` list is right and small,
  `NUMBER` = the newest patch note and has its detailed one.
- `node check_page.mjs [names] [--part 1/3] [--shots folder] [--list]` opens the real page in a browser (nothing reaches the internet) and
  starts every mode, map kind and Backrooms level: no errors, and the picture isn't blank; `opening` / `openingold` = the menu before the rest has
  arrived (loader.js); `buttons` = the touch buttons of every kind of game on six screen sizes (568 × 320 … iPad): none on top of another or off the
  screen (v14.4); `rooms` = Level 0 leaves out nothing you should see (v14.8); `dronemaps` = the drone maps on High, Medium and Low (v15.8); `snow` = the winter maps while it snows (v16.4); `warmup` / `warmguest` = the lobby's warm-up (v15.0); `replay` / `replaydm` / `replaylobby` = replays and highlights (v15.1). Phones under 370 px high (an iPhone sideways in Safari) have their own places for Drop / Switch weapon in style.css; a new
  touch button goes in `TOUCH` there. Run it in parts side by side (~2 min in 3 parts).
  **Add a line to its `GAMES` for a new mode or map.**
- **Flickering surfaces** (v16.6; owner: "go find bugs flickers, and go fix models"): two surfaces in exactly the same plane flicker as you move. `node check_page.mjs flicker1 flicker2 flicker3 flicker4` (~2 min each,
  run them side by side; `SHOW=1` = one line a map; `flickerScan` in `check_planes.mjs`) finds every pair on 27 maps / boards, then looks at it from a spot in the open and moves the near plane a hair: only what really flickers changes.
  A pair seen only from inside a wall or a roof is no fault (that fooled us at first: "all windows of Foundry"). `check_flicker.mjs` = the quick one for the wall grid of the 2v2 / deathmatch maps, no browser.
  Green Hills is not in it (3 min by itself): after a change to its houses, run `flickerScan` there by hand. How to fix one: boxes that go into each other = `keepApart(boxes)` in `apart.js` (drawn 1–1.5 cm smaller,
  collision untouched; droneview.js and drview.js send all their boxes through it); paint on a floor = `polygonOffset` (droneview's `line`); anything else = a few mm proud or shorter, never exactly level.
- `python3 -m http.server 8080` in the root, then open http://localhost:8080
- `?debug` exposes `window.__app` / `window.__game`; practice and bot games need no network (invites do)
- `?server=ws://localhost:8787` uses a local game server
  (`cd server && npm install && node server.mjs`)
