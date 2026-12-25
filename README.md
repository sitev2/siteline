# SITELINE

A free tactical shooter that runs in the browser, and a dozen other game modes around it: co-op horror, medieval strategy, drone racing, board games and more. It works on phones, iPads and PCs with nothing to install.

**Play it here: https://sitev2.github.io/siteline/**

The game is a static website, so it can be hosted for free on GitHub Pages. Online games run on a small **game server** (see `server/`), or directly between the players' browsers when no server answers.

**In this file:** [Game modes](#game-modes) · [The 2v2 shooter](#the-2v2-shooter) · [Accounts, friends and skins](#accounts-friends-and-skins) · [Playing with friends](#playing-with-friends) · [Controls](#controls) · [Practice and bots](#practice-and-bots) · [Settings](#settings) · [Host your own copy](#host-your-own-copy) · [For developers](#for-developers) · [Credits](#credits)

## Game modes

Every mode is open to everyone, can be played online or alone in Practice, and has touch controls as well as keyboard and mouse.

| Mode | Players online | What you do |
| --- | --- | --- |
| **2v2 Bomb** | 2–4 | Plant the bomb or stop it. First to 9 rounds. |
| **Deathmatch** | 2–8 | Everyone for themselves. First to 30 kills, or the most after 10 minutes. |
| **The Backrooms** | 2–6 | Find the way out together, without guns, while something hunts you. |
| **Blend In** | 2–8 | One player hunts with a pistol and 3 tries. Everyone else hides in a crowd of townspeople. |
| **Deathrun** | 2–7 | Run a trap course while one player, the Killer, fires the traps. |
| **Kingdoms** | 2–8 | Build a medieval kingdom, train an army and be the last castle standing. |
| **FPV Drones** | 1–6 | Fly a small drone freely, or race it through gates. |
| **Laser Drones** | 2–6 | Drones with lasers. The last one flying wins the round. |
| **Carts vs Drones** | 2–8 | One team drives golf carts to the finish, the other blows them up with kamikaze drones. |
| **Board Games** | 2 play, up to 4 watch | Chess, checkers, Connect 4 and Battleship at a 3D table. |
| **Estates** | 2–6 | A property-trading board game on a sunny island. |
| **Hexlands** | 2–6 | Settle a hex island, trade resources and build. First to 10 points. |

More about each one:

- **The Backrooms** has five levels, each in easy, normal or hard:
  - **Level 0**, the yellow rooms: a new random maze every game. Open the heavy door, find the key, cross the pit hall, pull the levers, get out.
  - **Level 1**, the garage: find four fuses, wind up the shutter and ride the lift. Not everyone who looks like a teammate is one.
  - **The Courtyard**: find the keys and open the trapdoor.
  - **The Poolrooms**: raise the bridge, heat the Great Pool, drain it and leave through the hatch.
  - **Green Hills**: cross a huge open land to the door on the farthest hill. When it gets dark, hide in a closet until morning. There are golf carts for two.
  - Escaping Level 0 unlocks Level 1, escaping Level 1 unlocks the Courtyard and the Poolrooms, and escaping the Poolrooms unlocks Green Hills.
- **Blend In** has two ways to play: *Task mode* (do the jobs on your list) and *Gem grab* (collect gems). There are five maps: Market Square, Harbour, City Park, Winter Fair and Grand Station. Everyone takes turns hunting and picks one ability for hiding and one for hunting.
- **Deathrun** has three courses with 13 traps each: Steelworks, Sunken Temple and Frozen Peak.
- **Kingdoms** has three maps: Crown Isle, Twin Shores and Seven Isles. Everyone in the lobby votes for the map. There are workers, walls, research, siege engines and ships, and no time limit.
- **FPV Drones** has three places to fly freely (Bando, Skyline, Valley), three race circuits (Meadow Cup, Hangar, Canyon Run) and most of the game's other maps to fly over. Choose Casual, Angle or Acro flying, with a keyboard, game controller, RC radio or touch sticks. The **Drone leaderboard** keeps the best laps.
- **Laser Drones** is played in rounds on the Laser Arena, with one laser shot every 3 seconds. Lasers are off for the first 5 seconds of each round.
- **Carts vs Drones** is played on Ridgeway, a long winding road. The teams swap sides at half time.
- **Estates** has auctions, trades, houses and hotels, and an optional 30- or 60-minute limit.
- **Hexlands** uses a bigger island when 5 or 6 play.

## The 2v2 shooter

Two teams of two, one bomb site, 14 guns and a full money system.

- **Attackers** plant the bomb on the site and protect it until it explodes. **Defenders** stop the plant or defuse the bomb. Wiping out the other team also wins the round, unless the bomb is already planted: then the defenders still have to defuse it.
- **First to 9 rounds** wins. The teams swap sides after round 8, and 8–8 is a draw. Rounds last 1:55, and the buy menu is open for the first 20 seconds.
- **Guns:** Glock-18, USP-S, Tec-9, Desert Eagle, MAC-10, MP9, MAG-7, XM1014, Galil AR, AK-47, M4A4, M4A1-S, SSG 08 and AWP. Some are for attackers only, some for defenders only, some for both. You can also buy **Kevlar**, a **helmet** and the **defuse kit**.
- **Money:** you start each half with $800 and can hold $16,000. You earn it by winning rounds, planting, defusing, kills (each gun pays differently), headshots, assists, damage, surviving and more. A team that keeps losing gets a bigger bonus each round.
- **Shooting:** every automatic gun has its own fixed spray pattern. You are only accurate when you (nearly) stand still, armour reduces damage, and damage drops with distance.
- **Movement:** your speed depends on the gun in your hands, tapping the opposite key stops you at once, and walking (Shift) is silent. Well-timed jumps keep your speed. Jump onto a teammate's head for a **boost**. There is no crouching.
- **Bomb:** planting takes 3.2 s, and it explodes 40 s later. Defusing takes 10 s, or 5 s with a kit. Walls block the blast. While the bomb ticks, the floor glows where it would hurt you, and your health bar shows how much you would lose.
- **Drops:** the dead drop their gun and defuse kit. Walk over a gun to take it if you have no gun of that kind, or press E to swap.
- **Night mode:** the host can make the map dark. Everyone has a flashlight, and the others can see its light.

**Maps**

- **Outpost**: a desert trading post with a two-storey depot, a balcony and a covered gate.
- **Foundry**: a steel works. The site is inside the main hall, ringed by catwalks you can also reach by outside stairs.
- **Frostline**: a snowy research station. The site is a courtyard overlooked by a two-storey lab.
- **Canal**: a sunny hill village split by a narrow canal. The site is the church piazza under the bell tower. Wading is slow, and every step splashes.
- **Flame**: a Tuscan hill town. The site sits in the corner of an L-shaped block, with a roofed passage and a balcony over a small truck.

**Deathmatch** has three maps of its own, **Quarry**, **Railyard** and **Backrooms**, each with a small version (2 players) and a large one (4–8). With exactly 3 players it is played on the 2v2 maps. Every gun is free, and you are back about a second after you die.

**Replays:** after every 2v2 and deathmatch you can watch the **Highlights** or the **Full replay**, with six cameras. Your last match also stays on the home screen and in the lobby until you play another one or close the game.

## Accounts, friends and skins

Accounts are optional: guests can play every mode. An account needs only a username and a password, no email. The owner has to switch accounts on once, which is explained in **[SUPABASE.md](SUPABASE.md)**.

With an account you get:

- **Stats and settings** that follow you to every device.
- **Friends:** add people by username, see who is online, chat, invite them and join their game.
- **Notifications** for friend messages and game invites, even with the game closed. On an iPad or iPhone, first add SITELINE to the Home Screen, then turn them on in the lobby or on the Friends screen.
- **A balance:** finished games pay 25 cents to $1.00, bot games in Practice included, and there is a daily reward that grows when you come back every day.
- **Gun skins:** spend your balance on cases with 48 skins, from common to mythic. You can put skins on your guns, trade them with friends, trade up 10 of one rarity for 1 of the next, or bet your balance in a few games of chance.

The balance is only ever **earned by playing**. It can't be bought with real money and can't be cashed out.

## Playing with friends

1. One player taps **Host a game** and gets a room code.
2. The others type the code and tap **Join**. The host can also tap **Copy invite link** and send it.
3. The host picks a mode and a map, and in the team modes the players pick a side.
4. The host presses **Start match**.

Good to know:

- **No friends online?** **Open games** on the home screen lists rooms that anyone can join. Your own room stays private unless you tick **Open game** in the lobby.
- **Waiting for players?** **Warm up while you wait** opens the practice range while you stay in the room.
- **Lost your connection?** Your place is kept for about half a minute and the game reconnects by itself. After that, **Rejoin your last game** on the home screen brings you back.
- The host can remove a player, in the lobby or from the pause menu.
- **Ping** is on the scoreboard: green is under 80 ms, yellow under 160 ms, and red is higher.

**Two kinds of rooms**

- **On a game server** (6-character code): the normal way. The match runs on the server, so it goes on if the host leaves or their phone goes to sleep. The first game server in `config.js` that answers is used. A free server may be asleep and take a minute or so to wake up; the home screen shows when it is ready.
- **Direct** (5-character code): used when no game server answers, and for inviting friends into Practice. The host's own browser runs the match, so the host has to keep the game open and in front. If the host leaves, the match ends for everyone. Some school, office and mobile networks block direct rooms.

If joining doesn't work, use **Check this Wi-Fi** in the error message. It tests what your network lets through.

## Controls

**New here?** Tap **Tutorial** on the home screen. It teaches you the basics step by step and works offline.

The shooter:

| PC | Phone / iPad |
| --- | --- |
| **W A S D** move, **mouse** aim | Left thumb on the left half moves, drag on the right half aims |
| **Left click** shoot | Fire button (drag it to aim while firing) |
| **Right click** or **Q** scope, silencer or burst | Scope button |
| **Space** jump, **Shift** walk quietly | Jump button; push the stick gently to walk |
| **R** reload, **F** inspect | Reload and inspect buttons |
| **Hold E** plant or defuse, **tap E** pick up | Hand button (it appears when you can use it) |
| **B** buy menu | Cart button |
| **1 / 2 / 5** or the wheel: main gun, pistol, bomb | Switch button |
| **G** drop your gun or the bomb | Drop button |
| **L** flashlight (night mode) | Flashlight button |
| **Y** chat, **U** team chat | Chat button |
| **Tab** scoreboard, **Esc** menu | List and pause buttons |

Other modes:

- **Backrooms:** you walk by default. Shift sprints, which is loud. F is the flashlight, N leaves a note and M opens your map.
- **Deathrun:** C slides.
- **Kingdoms** has a **How to play** button in the game.
- **Drones:** the keys and the touch sticks are explained in Settings → Drones.
- **A game controller** works in the menus, the shooter, the Backrooms, Blend In, Kingdoms, Board Games and with drones.

On an iPhone, use Safari's **Share → Add to Home Screen** and open the game from that icon to play full screen. Hold the phone sideways.

## Practice and bots

**Practice & bots** on the home screen works without internet. Bots only play here, never in online matches, and come in easy, normal and hard.

- **Practice range:** walk any 2v2 map and try every gun for free. Up to 8 bots stand still, move around or shoot back. A spray wall shows where your bullets go.
- **Bot match:** a full 2v2 match, you and a bot against two bots.
- **Bot deathmatch:** you against 1–7 bots.
- **Every other mode** is there too:
  - The Backrooms, alone.
  - Drone free flight and time trials.
  - Deathrun with a bot Killer, or **Learn the course** with no traps and a timer.
  - Kingdoms against up to 7 bot kingdoms, or building in peace.
  - Bots to play against in Laser Drones, Carts vs Drones, Blend In, Board Games, Estates and Hexlands.

**Invite friends:** the pause menu shows a room code and a **Copy invite link** button. A friend who joins takes a bot's place.

## Settings

- **Controls:** every key can be changed.
- **Crosshair:** an editor with codes you can share.
- **Phone layout:** move, resize and fade every button.
- **Graphics:** Low, Medium, High, Ultra or your own mix. If the game runs slowly, choose **Low**.
- **Appearance:** the new or the original menu style, nine theme colours or your own.
- **Drones** and **Board games** have their own pages.

The game updates itself while you are on the home screen or in a lobby, never during a match. What changed is in the **Patch notes** on the home screen.

## Host your own copy

1. Log in to GitHub, open this repository and click **Fork**, then **Create fork**.
2. In your copy, go to **Settings → Pages**. Under *Build and deployment* choose **Deploy from a branch**, branch **main**, folder **/ (root)**, and click **Save**.
3. After a minute or two your game is at `https://<your-username>.github.io/<repo-name>/`.

Then open `config.js` and put in your own addresses, because it still points at the original game's:

- `servers`: your game servers. Leave the list empty to use direct rooms only.
- `supabaseUrl` and `supabaseAnonKey`: your accounts database (see [SUPABASE.md](SUPABASE.md)). Leave both empty for guests only.

**Running a game server** (optional). Pick the guide for your computer:

| Where | Guide |
| --- | --- |
| Windows PC | [server/README.txt](server/README.txt) |
| Linux | [server/LINUX.txt](server/LINUX.txt) |
| ZimaOS | [server/ZIMAOS.txt](server/ZIMAOS.txt) |
| Render (free, sleeps when nobody plays) | build command `cd server && npm install`, start command `node server/server.mjs` |

## For developers

There is no build step: plain JavaScript modules, with [three.js](https://threejs.org) for the 3D. Opening `index.html` straight from your disk doesn't work, so start a small web server in this folder:

```bash
python3 -m http.server 8080
```

Then open `http://localhost:8080`. To play on a game server of your own at the same time:

```bash
cd server && npm install && node server.mjs
```

and open `http://localhost:8080/?server=ws://localhost:8787`.

### Checks

```bash
node check_all.mjs     # the rules of every mode, without graphics (a few minutes)
node check_files.mjs   # every file is listed, version number and patch notes match (seconds)
node check_page.mjs    # opens the real page and starts every mode (needs Playwright and Chrome)
```

They also run by themselves on every pull request (`.github/workflows/checks.yml`). `node check_all.mjs --list` shows the single checks, which can be run on their own.

### Where things are

All website files sit side by side in the top folder. The most important ones:

| Files | What they do |
| --- | --- |
| `index.html`, `style.css`, `ui.css` | the page, the menus, the HUD and their look |
| `main.js`, `loader.js` | menus, lobby, starting games; loading the game in parts |
| `config.js` | network settings and match rules |
| `game.js`, `hud.js`, `input.js`, `buy.js` | the shooter on your screen |
| `server.js` | the match rules (run on the game server or in the host's browser) |
| `net.js`, `server/` | connections; the game server |
| `weapons.js` | gun stats, prices, money, spray patterns, armour |
| `world.js`, `maps.js`, `mapview.js`, `mapfx.js`, `surfaces.js` | the maps: collision, layouts, how they are drawn |
| `models.js`, `gloves.js`, `anim.js`, `vmclips.js` | characters, guns, hands and their animations |
| `audio.js`, `recorded.js`, `soundlist.js`, `snd-*.mp3` | sound |
| `bots.js` | bots for the shooter's practice games |
| `replay*.js` | replays and highlights |
| `accounts.js`, `friends.js`, `shop.js`, `skins.js`, `push.js`, `supabase.sql` | accounts, friends, skins, notifications and their database |
| `patchnotes.js`, `patchdetails.js`, `update.js` | patch notes and automatic updates |
| `br*.js`, `monster.js`, `gar*.js`, `shift*.js`, `cy*.js`, `fig*.js`, `pool*.js`, `gh*.js` | the Backrooms levels |
| `hd*.js` | Blend In |
| `dr` + `game`, `host`, `maps`, `model`, `phys`, `traps`, `view` | Deathrun |
| `kd*.js` | Kingdoms |
| `drone*.js`, `laserhost.js`, `cd*.js` | FPV Drones, Laser Drones, Carts vs Drones |
| `bg*.js`, `chessrules.js`, `checkrules.js`, `c4rules.js`, `shiprules.js` | Board Games |
| `es*.js` | Estates |
| `hx*.js` | Hexlands |
| `check_*.mjs` | the checks |

`CLAUDE.md` describes every part in much more detail.

### Making your own maps

Maps live in `maps.js` as small build scripts measured in metres (x runs west → east, z runs north → south). The world starts as solid rock and the script carves it out:

```js
b.open(2, 17, 13, 31);                      // walkable ground
b.wall(18, 23, 38, 23.5, 7.2, 'building');  // wall (x0, z0, x1, z1, height, material)
b.cut(26, 23, 28.5, 23.5, 3.6, 5.8);        // door/window through it (y from, y to)
b.slab(22, 19.5, 31, 23, 3.6);              // upper floor or balcony at 3.6 m
b.stairs(25.5, 37, 31, 39.5, '+x', 0, 3.6); // stairs climbing toward +x
b.roof(13, 3, 20, 8, 3.4);                  // roof overhead
b.box(27.5, 12.5, 29, 14);                  // 1 m box (shoot-through, jumpable)
b.crate(40, 13, 41.5, 14.5);                // tall crate (shoot-through, not climbable)
b.barrel(29, 7.5);                          // barrel (shoot-through, jumpable)
b.truck(30, 7, 37.5, 9.5, '+x');            // truck facing east
b.site('A', 28, 3, 42, 16);                 // bomb site
b.spawn('atk', 5, 21, -Math.PI / 2);        // spawn facing east
```

- Keep coordinates on 0.5 m steps, corridors at least 1.5 m wide, and stairs rising no more than 0.4 m per 0.5 m.
- Boxes, crates and barrels can be shot through. Damage drops the more of them a bullet crosses, and `pen` in `weapons.js` says how much each gun gets through. Walls, floors and the truck stop everything.
- Add at least 3 `b.spawn('dm', x, z, yaw)` points to a 2v2 map, so it can host a 3-player deathmatch.
- Deathmatch maps have `mode: 'dm'`, a `sizes: { small: [w, d], large: [w, d] }` entry and `build(b, size)`, which builds the small or the large version. They need at least 8 `dm` spawns.

Then check that every spawn, the site and any `checkPoints` you list can be reached on foot. The last argument is a top-down picture it writes:

```bash
node check_map.mjs outpost preview.ppm
node check_map.mjs quarry large preview.ppm
```

## Credits

- [three.js](https://threejs.org) — MIT License (`THREE-LICENSE.txt`)
- [PeerJS](https://peerjs.com) — MIT License (`PEERJS-LICENSE.txt`)
- [cannon-es](https://github.com/pmndrs/cannon-es) 0.20.0 — MIT License (`CANNON-LICENSE.txt`)
- Recorded sounds (`snd-*.mp3`; all but the ones in the next line), CC0 / public domain: [Kenney](https://kenney.nl), Ben Jaszczak and team (The Free Firearm Sound Library),
  rubberduck, Ben Burnes, CaptSubtle, NazdyNate, MissLav, Team Forbidden (Warfork), garsipal, jcallison, dave.des, qubodup
- Footsteps, landings and the pool's splash, stroke and gurgle (also in `snd-*.mp3`): made with [ElevenLabs](https://elevenlabs.io)
- All models, textures and the other sounds are generated in code.

SITELINE itself is under the MIT License (`LICENSE`).
