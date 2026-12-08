// Detailed patch notes (owner's request, v7.5; for everyone since v7.6): a longer description of every update in PATCH_NOTES
// (patchnotes.js), shown instead of the short lines when the "Detailed" switch in the patch-notes box is on (patchDetailAllowed()
// in main.js decides who gets the switch). This file is only loaded once someone switches it on. Keyed by version, or by date for the updates from
// before version numbers. Add an entry with every update, the same as in PATCH_NOTES. Plain words for players, no emojis;
// test-account-only things only as "experimental, test account only" (never name the account), and never the secret spoon.
export const PATCH_DETAILS = {
  '7.9': [
    'Kingdoms (experimental, test account only), part 3 of 5: buildings, resources and workers',
    'Four resources, shown at the top left with your troops and how much room you have: gold, wood, stone and food. Everyone starts with 150 gold, 200 wood, 100 stone and 200 food',
    'The hammer button (or B) opens the build menu: house, farm, mine, barracks, tower, wall, gate, blacksmith, market, port and siege workshop, each with its cost. A see-through building follows the mouse, green where it fits and red where it does not (with the reason). R turns it; a click puts it down (Shift keeps building more). On a phone: tap where it goes, then Build. Walls go in a line: click where it starts, then where it ends',
    'Your land is round your castle and round your other buildings, so building outwards lets you build further. Nothing can go on someone else\'s land, in the water or on the rocks; a mine has to touch rocks, a port has to sit on the coast with its pier over the water',
    'Workers look after themselves: they build what you put down, then work the farms and mines, and otherwise chop trees and dig rocks (whichever you have less of), carrying each load home to the castle or a house. Select workers and right-click (or tap) a tree, rock, building site, farm or mine to send them there. A worker you move waits 20 seconds before going back to work. Chopped trees grow back after 4 minutes',
    'Every building has three tiers: click it to see what it does, upgrade it (workers build the upgrade) or pull it down (half the cost back, or everything if it was never finished)',
    'What they do: houses give room for 5 more troops (then +4, +4); farms grow food (2 to 4 workers); mines give stone and some gold (3 to 5 workers); the barracks trains swordsmen, spearmen and archers (faster when upgraded), while the castle now trains workers; the blacksmith gives every troop +1 attack and armour (up to +3); the market brings in gold by itself and trades wood, stone and food for gold and back; the port\'s fishing boats bring food; walls block everyone, and your gates let only your own troops through. Towers, ships and the siege workshop start working in the next update',
    'Money for doing things: every load a worker carries home, every building finished and every upgrade earns gold, and the castle brings in a little gold by itself',
    'Troops cost something now (workers food; soldiers food plus gold or wood), paid when you queue them and paid back if you take them off the queue. Clicking a worker shows what it is doing (chopping, carrying wood home, farming, building…)',
  ],
  '7.8': [
    'Kingdoms (experimental, test account only), part 2 of 5: troops',
    'Four kinds, each a little 3D person you can tell apart at a glance: a worker in a straw hat with an axe, a swordsman in mail with a helmet, sword and kite shield, a spearman with a kettle hat, a long spear and a round shield, and an archer in a hood with a bow and a quiver. Their tunics, hoods and shields are in your kingdom\'s colour',
    'Every kingdom starts with 11 (4 workers, 3 swordsmen, 2 spearmen, 2 archers) and can have up to 80. Click or tap your castle (or press C) to train more: they come out of the gate one after another (6 to 11 seconds each, up to 5 waiting)',
    'Left alone they look after themselves: soldiers stand guard and stroll round their spot, workers wander further. Gathering comes with buildings in the next update',
    'Selecting: click a troop (Shift adds more), drag a box round several, double click one to pick every one of that kind on the screen, or press the swords button (F) for your whole army. On a phone, tap a troop, or use the box button and drag',
    'Orders: right-click (or tap) the ground and the selected troops march there in formation, soldiers in front, archers behind, workers at the back. They find their way round the lake, rocks and castles; they can\'t cross the sea yet. Stop (X) and Home (V) are on the card',
    'Click any troop or castle, yours or someone else\'s, to see its stats: health, attack, armour, range, speed, sight, what it is strong and weak against, and what it is doing. Fighting comes in part 4',
    'The camera: right-drag (or one finger) moves the map now that left-drag selects',
  ],
  '7.7': [
    'Kingdoms (experimental, test account only): the first part of a new real-time strategy mode for 2 to 8 players, everyone for themselves. Empires has been removed and Kingdoms takes its place',
    'You look down on a bright 3D island world from above. Drag (or W A S D) to move round, the mouse wheel or a pinch to zoom, Q and E or a two-finger twist to turn, Space or the castle button to fly back home',
    'Everyone starts with a castle. A short setup (30 seconds) comes first: click or tap the island to move your castle somewhere else (dry, flat ground, away from the other castles), then press Ready. When everyone is ready it starts in 3 seconds',
    'The aim: the last castle standing wins. If several are still standing after 20 minutes, the best score wins: castle health in % plus one point for every building',
    'In the lobby everyone votes for the map by tapping its card; the one with the most votes is played (a tie: one of them at random). Crown Isle is ready; two more maps come later',
    'Chat and ten quick messages (the bell button, or G then a number) show as speech bubbles over your castle',
    'Practice: build alone on an empty map with no clock. Troops, buildings, workers, battles, siege, ships, research and bot kingdoms come in the next updates',
  ],
  '7.6': [
    'Detailed patch notes for everyone: the "Detailed patch notes" box at the top of this list now shows for every player, logged in or not',
    'Tick it and every update shows a longer description of what changed and how it works, instead of the short line. Your choice is remembered on this device',
  ],
  '7.5': [
    'Patch notes: a "Detailed patch notes" switch at the top of this list, for selected accounts. With it on, every update shows a longer description like this one instead of the short line',
    'Your choice is remembered on this device',
  ],
  '7.4': [
    'Empires (experimental, test account only): you can now see the troops',
    'Little soldiers march on the land an attack has just taken, in the attacking nation\'s colour: helmet, coat, rifle and walking legs, about a dozen at each front',
    'They stay while the attack lasts, even when the front stalls, and fade out about 1.5 seconds after it ends',
    'A badge at each front shows how many troops are still in that attack. It turns red when the attack is coming at you',
    'Bot nations\' wars show their soldiers too, so you can watch fights anywhere on the map',
    'Every nation\'s army always shows: under its name, or in a small badge of its colour when you are zoomed out too far for the name',
  ],
  '7.3': [
    'Empires (experimental, test account only): a new mode for 1 to 8 players online, or alone in Practice. Bot nations fill up to 6, 8, 10, 12 or 16 nations',
    'A flat map seen from above: a new random world every game, or Pangaea, Three Realms, Kingsbay, Thousand Isles, The Inland Sea or The Straits',
    '20 seconds to pick where you start, then 20 minutes of war. Click land to send part of your army (the slider or the keys 1 to 0 set how much). Hills and mountains cost more troops to take',
    'Buildings: cities (more troops and gold), forts (land nearby is more than twice as hard to take), ports (boats across the sea), missile silos and SAM sites. Each one costs more than the last',
    '13 research upgrades bought with gold, from faster-growing troops, more gold and stronger walls up to radar, rocketry, the nuke and the H-bomb',
    'Missiles wreck buildings. Nukes and H-bombs wipe out a whole area and leave fallout nobody can take for 45 or 60 seconds. Everyone hears when a nuke is launched, and the target gets a siren',
    'SAM sites shoot down 90% of missiles, 70% of nukes and 45% of H-bombs that fly over them',
    'Warships, built at a port, chase down and sink invasion boats (a boat under fire slows right down) and fight other warships',
    'Diplomacy: alliances of up to 2 partners (breaking one makes you a traitor for a minute), gifts of gold and troops to allies, embargoes, trade bonuses with neighbours, and quick messages',
    'Win by holding 80% of the land, or have the most land after 20 minutes (your allies win with you). If everyone left is allied, they all win together',
  ],
  '7.2': [
    'Deathrun: a flat test course with hurdles, climb walls, slide bars, gaps, steps and ladder towers, and a speed readout (experimental, test account only)',
  ],
  '7.1': [
    'Drone leaderboard (Menu, then Drone leaderboard): a tab for each race circuit with everyone\'s best lap, fastest first, and a Laser Drones tab with wins and kills from online matches without bots',
    'Log in to get on it: your result is sent when a race or match ends, and the results screen shows your best and your place. Guests can look but don\'t appear',
    'Drone maps look better: layered pine trees, bushes on the grass, shopfronts and rooftop details in the city, proper cars and a real train, detailed tanks and containers, the hangar\'s plane, smoother turbine blades and broken red rock in the canyon',
    'Only the looks changed: what you can crash into is the same as before',
  ],
  '7.0': [
    'Behind the scenes: playtime is now counted for logged-in players (time in games and in menus, time in each mode, sessions and the kind of device) for the owner\'s statistics',
    'Nothing changes in how you play',
  ],
  '6.9': [
    'Green Hills houses: walking up the stairs at an angle could wedge you between the stairs and the floor above. You can now only step up where your head fits. Tested with about 9,500 runs round the stairs: none got wedged (66 did before)',
    '2v2: extra money for nearly everything you do in a round: headshots (+$100), the first kill of the round, assists, killing the bomb carrier or a defuser, an ace, damage dealt, surviving, winning a clutch and being the round\'s MVP',
  ],
  '6.8': [
    'The experimental Conquest mode was removed. Everything else stays as it was',
  ],
  '6.7': [
    'Conquest (experimental, test account only): a conquer-and-invade game on a flat map with up to 12 nations: build cities, forts and ports, send boats and make alliances. Most land after 10 minutes wins. (Removed again in version 6.8)',
    'Patch notes on the home screen: every update so far, newest first. Open on big screens, a button on phones, and it remembers when you close it',
  ],
  '6.6': [
    'Deathrun rooms take 2 to 7 players: 6 runners plus the Killer (it was 6 players in all)',
  ],
  '6.4': [
    'Deathmatch takes 2 to 8 players (it was 6). With 4 or more you play the large version of the map, which has 16 spawn spots',
    'Practice deathmatch allows up to 7 bots',
  ],
  '6.3': [
    'Deathrun: the posts and rails on the Killer\'s walkway are now a clear glass pane with a faint top edge, so the Killer can watch the course. What you can bump into is unchanged',
    'Notifications: a Notifications button in the lobby and on the Friends screen. With it on, a device with SITELINE on its Home Screen (iPad, iPhone or Android) gets a notification when a friend messages you (with their name and the message) or invites you to a game, even with the game closed',
    'On iPad and iPhone it only works from the Home Screen app (iOS / iPadOS 16.4 or newer). It is switched on per device and per account',
  ],
  '6.2': [
    'Laser Drones: a new mode for 2 to 6 pilots online, or alone in Practice against 1 to 5 bot drones (easy, normal or hard)',
    'A laser shot every 3 seconds. One hit blows a drone up, and it stays out until the round ends',
    'A round ends when only one drone is left (it wins the round) or after 2:30 (a draw). Play 3, 5 or 8 rounds: most rounds won wins the match, then most kills',
    'Slower, easier flying on this map (about 40% of Casual\'s speed), and walls only bounce you off. The mouse turns and aims, a click fires (the big red button on phones, the triggers on a controller)',
    'The Laser Arena: a neon stadium at dusk with a glowing core tower and a ring above it, bridges, container stacks, an open 3-floor concrete frame, hovering platforms and crowds in the stands',
    'Out of the round? Watch a drone that is still flying, or fly about in the waiting room behind the big glass window',
    'The pause menu can switch the room between Laser Drones and the normal FPV drones',
  ],
  '6.1': [
    'FPV drones: the camera behind the drone (C or the camera button) now sits at a fixed spot behind and above it, instead of falling further back the faster you fly',
    'It no longer swoops across the map after a reset, never ends up behind a wall (it pulls in closer) and doesn\'t whip round during flips',
    'More comfortable: the horizon never tilts, it looks a little the way you are heading, and the view widens slightly at speed',
  ],
  '6.0': [
    'Deathrun: other players were drawn from old positions, so they froze and jumped ("like 5 fps"). Your game now matches its clock with the host\'s over the last few seconds only, so everyone moves smoothly',
    'A trap can no longer seem to go off without its warning click',
    'Others are drawn a moment in the past, adapting to the connection, and carried on smoothly if an update is late',
  ],
  '5.9': [
    'Deathrun is open to everyone: its buttons show in the lobby and in Practice for every player, logged in or not',
  ],
  '5.8': [
    'Deathrun: two new courses. The Sunken Temple: sandstone halls with floor spikes, spear walls, swinging pendulums, fire jets, a rope bridge that breaks, slamming stone doors, a dart wall, a boulder rolling down a tunnel (hide in the side alcoves), a flood with stepping stones, crushing walls and falling rocks',
    'Frozen Peak: an icy mountain course where it snows, with falling icicles among its traps',
    'Each round picks one of the three courses at random, never the same one twice in a row',
  ],
  '5.7': [
    'Deathrun (being tested then): runners race a trap course to the finish line while one player, the Killer, walks a walkway above and fires the traps with buttons (E, or the Trigger button on phones)',
    'Everyone takes turns as the Killer about equally, never twice in a row. Alone in Practice you face a bot Killer',
    'Movement: always 9 m/s, jumps about 1.9 m high, bunny hopping keeps your speed up, slide under low bars with C, climb ledges and ladders. Other runners can\'t push you into a trap',
    'The Steelworks course with 13 traps: trapdoors, spikes, presses, closing walls, blades, lasers, conveyor belts, fans, saws, electric floors and more',
    'Points: 3, 2 and 1 for finishing first, second and third. The Killer scores 1 for each kill. Rounds last 2:30, and a match is 10 rounds (4 to 20)',
    'Practice: "Learn the course" (no Killer, no traps, a timer and your best time) or a match against the bot Killer with bot runners',
  ],
  '5.6': [
    'FPV drones on PC: the keyboard throttle works again in Angle and Acro (a setting meant for phone sticks was holding it at half)',
    'The FPS cap now counts whole screen refreshes, so frames come at even gaps (75 fps instead of 37 on a 75 Hz screen with the cap at 60)',
    'The automatic picture size no longer keeps switching up and down; every switch caused a hitch',
  ],
  '5.5': [
    'Green Hills: one particular player\'s golf cart has a 1 in 10 chance of blowing up the moment they put their foot down',
    'A big explosion: a white flash, a fireball, a shockwave across the ground, a column of black smoke, burning debris and the roof flung into the air, a scorch mark and a deep boom felt far away',
    'The cart stays a burnt-out wreck. The driver is back on their feet beside it 6 seconds later (by day), and a passenger is thrown clear unhurt',
  ],
  '5.4': [
    'Green Hills: six golf carts parked beside houses, far apart across the hills',
    'Two seats: the first one in drives, the second rides along. E gets you in and out',
    'Top speed 10 m/s on roads, 7.2 on grass, 3.5 in reverse. Houses, fences and steep banks stop it',
    '2 minutes of fuel, used only while the pedal is down. A fuel bar shows while you drive',
  ],
  '5.3': [
    'FPV drones: a Map picker in the pause menu (the room\'s leader online, or you in Practice). The drone game starts again on the new map in the same room',
  ],
  '5.2': [
    'Play with a game controller: left stick moves, right stick looks, RT fires, LT or RB scopes, A jumps, X reloads, B uses, Y switches to the next weapon',
    'LB is the flashlight (hold it to run in the Poolrooms), R3 inspects, L3 switches walking and sprinting, View shows the scoreboard, and the D-pad buys (up), drops (down) and opens the map (left)',
    'Start pauses, and the buy menu works with the controller too',
  ],
  '5.1': [
    'The menus work with a game controller: the D-pad or left stick moves a white highlight to the nearest button, A presses it, B goes back, left and right change drop-downs and sliders',
    'Start opens or closes the pause menu',
  ],
  '5.0': [
    'Green Hills houses: the stairs are 1.5 m wide and the stair hole reaches the front wall, so there is head room all the way up (players got stuck under the ceiling)',
    'FPV drones are open to everyone',
    'On a controller, X switches the drone\'s flight mode',
  ],
  '4.9': [
    'Garage (Medium graphics and up): dark corners on both floors where walls, pillars, the floor and the ceiling meet',
    'Rough-looking concrete walls',
    'A wet, sealed floor: the nearest lamps shine on it as soft highlights that slide along as you walk, blocked by walls and pillars and flickering with the tubes',
    'Puddles with uneven, rounded shapes, a dark wet band round them and sharp lamp reflections in the water',
    'Low graphics keeps the old look',
  ],
  '4.8': [
    'Backrooms Level 0 (Medium graphics and up): dark corners where floors, walls and ceilings meet, round wall ends and pillars too',
    'The chevron wallpaper looks slightly raised, lit from above',
    'A soft glow on the ceiling round every steady light panel',
    'Bright light fades to white instead of flat yellow, shadows are a little deeper, with a faint green in the shade',
    'Low graphics keeps the old look',
  ],
  '4.7': [
    'FPV drones: the flying now runs in tiny fixed steps and is drawn between them, so it is smooth at any frame rate (it used to lurch)',
    'In Casual the camera is steadied like a camera drone\'s gimbal, instead of swinging about 40 degrees every time you speed up or brake',
    'Turning eases in and out, and the sticks have dead zones and a gentle curve (tuned separately for touch, controllers and radios)',
    'Bigger touch sticks, sized to your screen',
    'Other pilots\' drones move smoothly, placed by their own clock',
    'If frames get slow, the picture size drops a little by itself and comes back when there is room',
  ],
  '4.6': [
    'Green Hills is open to everyone. Each player unlocks it by escaping the Poolrooms ("locked (escape the Poolrooms first)" until then)',
    'Escaping the Poolrooms now carries the run straight on into Green Hills, and through its door to "Run complete"',
  ],
  '4.5': [
    'Green Hills: real 3D grass blades round you, long and lying over in the wind, swaying in gusts that run across the hills, with sunlit yellow tips. None on the roads or inside houses',
    'How far the grass reaches depends on the graphics setting: about 60 m on High, 30 m on Medium, 22 m on Low',
    'A soft haze that thickens with distance, drifting clouds in the sky, and a slightly lower, stronger sun so the slopes show their shape',
  ],
  '4.4': [
    'Green Hills: the grass is a light yellow-green, sage-green in places and bright yellow where the sun catches it, with darker olive clumps',
    'The streaky, wind-swept texture is unchanged',
  ],
  '4.3': [
    'Green Hills: new grass colours, and a texture painted from a photo: long grass lying over one way, soft streaky clumps, faint blades and a few pale specks',
    'The streaks run two ways, blended across the fields, so they never look like stripes',
  ],
  '4.2': [
    'Green Hills (being tested then): escaping the Poolrooms carries the run straight on into it, 7 seconds after the last player is out of the hatch, at noon on the first day',
    'Through the door on the far hill: "Run complete", with the time of each level',
  ],
  '4.1': [
    'Green Hills: a day lasts 5, 4 or 3 minutes (easy, normal, hard) with the sun at its peak. The only warning: a low rumble from the sky in the last 20 seconds',
    'Then it is pitch black, and about 50 tall black things with red eyes (44, 50 or 56) drop out of the sky. They hunt anyone outside, faster than you can sprint',
    'They get into houses by the front door; a locked door holds them about 3 seconds. Nobody finds you in a closet',
    'Caught at night: you come back where you fell when morning comes. If everyone is caught in the same night, the level starts again',
    'Your flashlight (F) helps in the dark, and your heartbeat warns you when one is close',
  ],
  '4.0': [
    'Green Hills: press E (or the hand button) at a free closet to hide inside. One player per closet, and nobody can open it',
    'Inside it is black except for a thin gap by the door to peek through, and you can turn your head a little. E again to step out',
    'Lock a house\'s front door from inside with R (the padlock button on phones). People outside can\'t open or unlock it; a house with nobody inside unlocks itself after 3 seconds',
  ],
  '3.9': [
    'Green Hills (being tested then): about 3 km of rounded green hills with winding roads, hamlets of houses, picket fences, stop signs and a water tower',
    'Every house has two storeys and two closets',
    'The way out is a single door standing alone on the farthest, highest hill. Walk through it from the front',
    'Fewer houses on harder difficulties (about 49, 41 or 30)',
  ],
  '3.8': [
    'The Courtyard is open to everyone, once you have escaped Level 1 (the garage)',
    'The garage\'s lift now carries every run on into the Courtyard; the Poolrooms are their own choice in the Level list',
    'Its older galleries layout stays hidden (experimental, test account only)',
  ],
  '3.7': [
    'Garage: opening or shutting the store room door under the roller shutter left a hole in the shutter, and the creature could walk into the lift and stay there. Fixed',
    'Behind the scenes: the creature tests now give the same result every time they run, which helped find that bug',
  ],
  '3.6': [
    'The Courtyard can be chosen from the lobby\'s Level list as well as in Practice',
    'The run goes on from the garage\'s lift into the Courtyard, and escaping it ends the run with "Run complete" and each level\'s time',
    'Escaping it puts a tick after its name',
  ],
  '3.5': [
    'The Courtyard: the figure, a tall, too-thin black creature with a faceless head, roams every floor, the stairwells and the flats',
    'It hears sprinting from far off and walking only up close, and sees through window holes and open doors (a flashlight makes you easier to spot)',
    'When it spots you it stops dead and stares, then chases. It opens doors quietly, or bangs them open in a second when it is after you',
    'Now and then it stands in a lit window as a warning',
    'Caught, you lose a life (no blood). The lift car is safe: it never goes in, and it leaves you alone for a few seconds after you come back',
    'Fewer rooms: one flat you can enter on each wall, per floor (16 in all)',
  ],
  '3.4': [
    'The Courtyard: you arrive by lift. It rises up the shaft (the garage\'s landing doors go by through its windows), stops with a clunk, opens, and you step out and look up at the walls. After 2 seconds any key or tap skips it',
    'Find the keys: 2 for each player, hidden in flats on different floors. You carry one at a time, and if the carrier is caught it goes back',
    'Take them to the trapdoor in the wooden circle in the middle. The last key opens it, and you drop through to escape',
  ],
  '3.3': [
    'The Courtyard (being tested then): a tall building round an inner courtyard under a frosted glass roof, with 8 storeys of windows, grass and paths, and a wooden circle with a trapdoor',
    'Corridors round every floor, four stairwells and furnished flats',
    'Soft light from the sky and from lit windows',
  ],
  '3.2': [
    'Minigames and Volleyball were hidden for now (experimental, test account only). Friends who join that room still play along',
  ],
  '3.1': [
    'FPV drones feel heavier and more realistic: it hovers at about half throttle, keeps its momentum, slides more in turns, and tops out at about 97 km/h (it was about 140)',
    'The motors take a moment to spin up, and in Acro it eases into turns',
    'New settings: throttle mid and expo, Acro rate and expo; the camera tilt starts at 25 degrees',
  ],
  '3.0': [
    'FPV drones (being tested then): 1 to 6 pilots, online or in Practice',
    'Free flight on three maps: Bando (a factory yard), Skyline (city blocks with a sky bridge and a crane) and Valley (a river with a waterfall, a farm and wind turbines). You can also fly round the game\'s other maps',
    'Races through gates on three circuits: Meadow Cup, Hangar and Canyon Run, with 1, 2, 3 or 5 laps, best laps and places',
    'Three flight modes: Casual (easy, holds its place when you let go), Angle (levels itself) and Acro (like a real racing drone)',
    'Touch sticks you can lay out your own way, game controllers, and real RC radios over USB',
  ],
  '2.9': [
    'Garage: the tall back ends of the car ramps were see-through from the lower floor. They are drawn now',
  ],
  '2.8': [
    'Volleyball for 2 to 6 players in two teams: its own mode, and the fifth minigame',
    'Three new maps, all with the same court: Sandbar (a beach with huts and a lighthouse out at sea), Piazza (a village square) and Summit (snowy mountains)',
    'A standard 12 by 6 m court with the net 2.24 m high. E, a click or the aim button hits the ball the way you look; jump at the net and look down to spike',
    'Rally scoring: one set to 11 (win by 2, or first to 15), or best of 3 or 5 sets. Three touches a side, and nobody may touch it twice in a row',
    'Bots fill in in Practice; an uneven team online gets an extra touch',
  ],
  '2.7': [
    'Minigames: 2 to 6 players, no guns, short party games with floaties in the new Pool Hall',
    'Floatie Dodgeball (catch one just as it reaches you), Keep Away, Hot Potato and Pool Ball (goals at each end of the pool)',
    'A party run of 5 random games, or one game for 1 to 5 rounds. 3, 2 and 1 points each round; most points wins',
    'Bots join in Practice',
  ],
  '2.6': [
    'Backrooms deathmatch: doors open by themselves when anyone comes within 2.6 m, and shut 3 seconds after everyone has gone',
    'No "Press E" for doors there. Bullets still go through a shut door at half damage',
  ],
  '2.5': [
    'A new deathmatch map, Backrooms: yellow wallpaper, damp carpet and buzzing lights, now with guns',
    'Small (38 by 30 m, 8 spawns, 7 doors) for 2 or 3 players, large (58 by 50 m, 16 spawns, 16 doors) for 4 or more',
    'Big halls, wide openings, pillar halls and short walls for cover. The light colour changes in each quarter of the map, so you know where you are',
  ],
  '2.4': [
    'The bar for switching who you watch uses the game\'s white arrow icons (the old arrows showed as coloured emojis on some phones)',
  ],
  '2.3': [
    'Backrooms Levels 0 and 1: the camera never goes into the ceiling any more (except when a ceiling hole takes you, on purpose)',
    'Leaving the Backrooms and coming back costs one life',
    'When dead, switch who you watch on every device: click or scroll for the next player, right-click for the one before, or the arrows under the death text',
    'Graphics changes made during a game apply at once',
  ],
  '2.2': [
    'Garage: shining your flashlight on cars, cones, shelves and fuses no longer turns them bright white; they keep their colours',
  ],
  '2.1': [
    'Poolrooms: dropping off the lip into the drained pool could land you inside its curved side, stuck. Now you are moved clear as you fall',
  ],
  '2.0': [
    'Level 1 (the garage): the thing in there only ever looks like one of you, a perfect copy with the suit, the name, the walk, the footsteps and the flashlight',
    'It walks along like a teammate, then strikes, and it never stays in view of the player it is copying. Alone, a made-up teammate walks with you',
    'When it takes someone it pulls them inside itself and walks off as them, and the teammate count doesn\'t drop',
    'Find 4 fuses in the side rooms and put them in the fuse box to switch the power on',
    'The crank is a rhythm game: press as the mark passes the bright arc. Mistakes let the shutter slip back; more players crank faster',
    'Flashlights stop at walls: other players\' light no longer shines through them',
  ],
  '1.9': [
    'Backrooms map: each player\'s arrow has its own colour (6 colours). Pick yours in Settings; if two players pick the same, the next free colour is used',
  ],
  '1.8': [
    'Level 1 (the garage): the flashlight battery is gone. Your flashlight never runs out, and there are no batteries to pick up',
  ],
  '1.7': [
    'Poolrooms: each valve heats its own lane of the Great Pool. Turn it all the way and it stays open for good; all three unlock the drain',
    'No more valve puzzle',
  ],
  '1.6': [
    'Poolrooms: the odd missing, cracked or stained tile (small dark squares on High) is gone. The grime in corners, the puddles and the rust stains stay',
  ],
  '1.5': [
    'Poolrooms: the first stretch of the exit tunnel now has its sides and roof (grey bands showed round the opening)',
    'Connections: the paid relay service is no longer used; games go through the game server instead',
  ],
  '1.4': [
    'Poolrooms: the tiled wall was drawn across the exit tunnel\'s mouth, so the way out looked like solid wall. The opening now shows in the drained pool',
  ],
  '1.3': [
    'Behind the scenes: the game servers could hand out the login for the connection relay (removed again in 1.5)',
  ],
  '1.2': [
    'Where a browser refuses to lock the mouse: hold the right button and move the mouse to look (left still fires). A one-time tip explains it',
    'New keys to turn the camera without a mouse: comma and full stop turn left and right, Page Up and Page Down look up and down',
    'Poolrooms: many shapes and tiles fixed (tiles line up everywhere, stair treads, pool edges, skylights), plus other visual fixes',
  ],
  '1.1': [
    'The Backrooms (every level) take 2 to 6 players online (it was 4). Deathmatch takes 2 to 6, with 4 or more on the large map',
    'Every Backrooms level has 6 start spots',
  ],
  '1.0': [
    'A small line at the bottom of the home page: the version number and the date the game was last updated',
  ],
  // ---- before version numbers (by date) ----
  '2026-11-22': [
    'Poolrooms: the task list at the left, like the other levels: Cross the channel, Heat the pool, Drain the pool, Get out. Finished steps are ticked',
  ],
  '2026-11-17': [
    'Backrooms Levels 1 and 2 are open to everyone; each one unlocks by escaping the one before',
    'Poolrooms fixes: the stair tower\'s top doorway, windows lined up with their holes, no see-through sides or white slits, window sills, the hole at the top of the tower stairs, arches no longer hanging into rooms, no landing bang on small steps',
    'Leaving a pool: only by ladders and the lane pool\'s steps, and falling in right by a pool\'s side no longer leaves you stuck',
    'Level 0: four sections in a row (start, key, pits, levers and exit), each with its own light colour; the monster stays in the section of your current task',
    '3 lives each in the Backrooms: caught or fallen, you are back in the start room after 7 seconds. If everyone is caught, the level starts again',
    'The Level 0 map is shared: everyone adds what they see',
  ],
  '2026-11-16': [
    'The Poolrooms (Level 2): tiled halls and pools on two floors, sunlight through windows and skylights, swimming, ladders and slides',
    'Its puzzles: pressure plates raise a bridge across the deep channel, three valves heat the Great Pool, the drain wheel empties it, and a tunnel and a ladder lead up to the hatch out',
    'Three slides (red, blue and green) and floaties you can pick up and throw',
    'Level 0 arrows: fewer of them, and each one points the real way to the exit',
    'Notes (N) work on upper floors',
  ],
  '2026-11-15': [
    'Level 1, the garage: a two-floor underground car park with ramps, stairwells, side rooms, old cars and puddles',
    'Fix the power at the fuse box, wind the shutter up with the crank, and take the lift out',
    'Escaping Level 0 unlocks Level 1 (saved on your account) and carries the run straight on into it',
    'The Backrooms online need 2 to 4 players; Practice still works alone',
  ],
  '2026-11-14': [
    'Backrooms: a task list at the middle of the left edge replaces the top bar. It lists every task in order, ticks off finished ones and grows with your screen',
  ],
  '2026-11-13': [
    'Backrooms: a new creature, a 2.8 m machine of worn black metal. Its eyes turn red when it spots you, it stares for a second, then chases. It moves in sudden stiff steps, ducks through doorways and kicks doors in',
    'When it catches you it grabs a leg or an arm and slams you down, then may drag the body away or pin it to a wall (no blood)',
    'One fixed order: the heavy door (two players push together), the key on a high shelf (climb on a teammate\'s shoulders), the locked door, the big pit room, two levers pulled together, then the exit',
    'More doors to escape it, by difficulty: 28, 20 or 12 a maze',
    'Ceiling holes look like a tile that has just shifted, nothing obvious; lights in dark areas are switched off',
    'Picture shaders for the whole game (Medium and up): a little sharpening, gentler contrast, warm highlights, cool shadows and a soft vignette',
    'Spectating shows the watched player\'s gun, scope, crosshair, health and armour',
    'Phones: the pause menu no longer shuts as soon as it opens. Friends: fixed everyone showing offline and invites not arriving',
    'A blind second creature that hunted by sound was tried, and removed again',
  ],
  '2026-11-12': [
    'The Backrooms open to everyone',
    'Explorer logs (notes with clues and drawings), a map you draw by walking (M), and an ending scene: you step into the doorway, look back, and "You got out."',
    'Doors you open and shut with E; the monster kicks shut doors in (about 2 seconds) and can\'t open them',
    'Pit rooms: grids of square holes with narrow walkways between them; the walkways are narrower on harder difficulties',
    'Dark areas almost pitch black with soft edges; the flashlight reaches further, with a smaller, softer circle',
    'A head bobbing setting (Settings, General), walking and running about 15% slower, and a much scarier monster',
    'Footsteps 40% quieter on Outpost and Flame',
  ],
  '2026-11-11': [
    'The Backrooms: a co-op escape with no guns. A new random maze every game, a monster, hazmat suits with your name on the back, notes you can leave, and doors',
    'Ceiling holes that snatch you, dark areas, things that aren\'t really there, and flickering lights with sparks',
    'Three difficulties: walkway width over the pits, how many dark areas, and the monster\'s speed and senses',
    'White line icons instead of emojis everywhere; crouching removed',
    'No more black screens after an update: the game always loads a matching set of files',
    'Join a friend\'s game from the Friends list, even after it has started (in buy time you spawn at once); friends\' messages pop up in game with their text',
    'Guns: no more drift after reloads on slower devices, smoother inspects, and the Deagle spins forwards round your finger',
    'Chat works on phones; the bomb and kit icons look like the real ones',
  ],
  '2026-11-10': [
    'Accounts with just a username and password, no email. A forgotten password is reset by the owner',
    'Friends: add them by username, see who is online and what they are doing, look at their stats, invite them to your game and chat (messages are kept 7 days)',
    'Game servers: the home server first, a cloud server as backup, a direct connection as the last resort, and a Wake server row for a server that is asleep',
    'Bomb: the round ends at once if every defender dies after a plant, and the blast is much bigger (deadly within 14 m, reaching 44 m)',
    'Phones: no more half-black screens or accidental zoom; health, ammo, money and hints no longer sit under the buttons; rejoin your last game for 30 minutes',
    'Sturdier joining on school Wi-Fi, and a Connection check in the menu',
    'Flame (beta): a warm hill-town look with a roofed arcade, a porch and walls',
  ],
  '2026-11-09': [
    'SITELINE: 2v2 bomb defusal in the browser, on phone, iPad and PC',
    'First to 9 rounds, sides swap after round 8, 1:55 rounds with 20 seconds to buy',
    'Maps for 2v2 and deathmatch, a practice range and bot matches; play with friends by room code',
  ],
};
