// Patch notes on the home screen (owner's request, v6.7): every update so far, newest first, in plain words.
// Add an entry at the TOP with every update (the same number as NUMBER in index.html). Shown by renderPatchNotes()
// in the top-left corner of the home screen (open on wide screens, a button on phones). Plain text only (no emojis).
// Everyone gets a "Detailed" switch (setPatchDetail, from main.js; it can be limited to some accounts again): it shows PATCH_DETAILS (patchdetails.js, loaded
// only then) instead of the short lines. Add a detailed entry there too with every update.
export const PATCH_NOTES = [
  { v: '16.7', date: '2027-01-01', items: ['FPV drones: the stick settings work. Change what any stick direction does (for example the right stick up and down) and it takes effect straight away; the layout switches to Custom by itself.', 'FPV drones: a game controller now follows your stick layout and Invert settings too.'] },
  { v: '16.6', date: '2026-12-25', items: ['A big clean-up of flickering walls and broken models in every mode.', 'Blend In: the townspeople and the hunter have been rebuilt. Heads sit on a neck, shoes, hair and hats fit, and trousers and shirts no longer poke through jackets and coats.', 'Kingdoms: you could look straight through the near side of every pitched roof and through the boats. Both are solid now. Battering rams, horses and archers are repaired too.', 'No more flickering on trapdoors, sliding doors and the finish arch in Deathrun, on containers and the park in the drone maps, on the kiosks in Blend In, in the lift of the Courtyard, and on the stairs and window frames in Green Hills.', 'The hangar for drones has real shelves with crates on them instead of plain blue blocks, and the train in Skyline has its roof the right way round.', 'Estates and Hexlands: the rocket, the teapot, the hotels and the towns are repaired.'] },
  { v: '16.5', date: '2026-12-25', items: ['The edge of the balcony on Frostline and Outpost no longer flickers when you move. The same fault is fixed in a few corners of Foundry, Quarry and Railyard, and on the Sandbar map for drones.'] },
  { v: '16.4', date: '2026-12-25', items: ['It now snows on the winter maps, on and off. On Frostline, and on Summit when you fly a drone there, a snow shower comes along every four to five minutes and lasts one to two minutes. Clouds cover the sun, shadows go soft, and fresh snow settles on crates, barrels and steps and melts again afterwards.', 'The Winter Fair in Blend In and the Frozen Peak in Deathrun have proper snow too, with a few flakes in the air all the time and the same showers now and then.', 'Everybody in a match gets the same shower at the same moment, and it never snows under a roof. You can still see and hear other players just as well.', 'You see it with Effects quality on Medium or High (Settings, Graphics). There is no snowfall on Low.', 'Highlights: once in a while the camera stood still while the last kill was shown again in slow motion. It now always moves.'] },
  { v: '16.3', date: '2026-12-25', items: ['Laser Drones: every starting pad now stands in its own start bay, with a wall on each side and a shield in front. Nobody can see you on your pad any more, and you can\'t see them. Follow the orange arrows out to the left or right, or fly over the top or out of the back.', 'Names no longer show through walls in a round of Laser Drones, so hiding behind something really hides you.'] },
  { v: '16.2', date: '2026-12-25', items: ['The bricks, rocks, cobbles, planks, crates and corrugated metal on the 2v2 and deathmatch maps now have real depth. Walk along a wall and you look into the joints between the stones, and when the sun is on them, they throw small shadows on each other.', 'Rough stone looks like broken rock, some bricks stick out or have lost a piece, and the corners of walls are worn round. It is only the look: the walls are exactly where they were.', 'You see it with Effects quality on Medium or High. Phones and iPads get it too, a little less far away.'] },
  { v: '16.1', date: '2026-12-25', items: ['Small behind-the-scenes changes.'] },
  { v: '16.0', date: '2026-12-25', items: ['Drone maps: the barn in Valley no longer floats. Barns and houses in Valley and Ridgeway stand on a stone base that follows the slope, and they now have doors, windows, white trim and proper roofs.', 'The mountains in Valley and the hillsides of Ridgeway show clear rock and grass instead of a blur, and the ploughed field no longer climbs up the mountain.', 'Launch pads, a wind turbine, some race arches, the wooden bridge in Canyon Run and a few things in Bando now reach the ground properly as well.'] },
  { v: '15.9', date: '2026-12-25', items: ['Laser Drones: nobody can shoot in the first 5 seconds of a round. Everyone gets time to fly off and find cover, so you can no longer be blown up on your starting pad. The top of the screen counts down until the lasers work.', 'On small phones, the line at the top of Laser Drones no longer disappears behind the buttons.'] },
  { v: '15.8', date: '2026-12-25', items: ['The drone maps look completely new: Bando, Skyline, Valley, Meadow Cup, Hangar, Canyon Run, the Laser Arena, and Ridgeway from Carts vs Drones. Real grass that moves in the wind, trees made of leaves, brick, rock, rust and asphalt you can see up close, drifting clouds, soft shadows, haze and beams of sunlight.', 'Skyline has rooms behind its windows, streets with crossings, and a city that goes on to the horizon. Water in Valley ripples and reflects, and so do the floors of the Hangar and the Laser Arena.', 'Flying, gates and everything you can bump into are exactly as before. You see the new look from Medium graphics up; Low stays as light as it was. If it runs slowly on your device, choose Low in Settings, Graphics.'] },
  { v: '15.7', date: '2026-12-25', items: ['The 2v2 and deathmatch maps have a completely new look: real stone, brick, planks, sand, snow and metal up close, soft shade in corners and under roofs, clouds in the sky and windows that reflect. Nothing was added or moved: every wall, crate and hiding place is exactly where it was.', 'Canal has real water with moving reflections, and Foundry and Railyard have puddles.', 'Phones and iPads now have sun shadows on these maps too.', 'You see it with Effects quality on Medium or High (Settings, Graphics). On Low the maps look and run as before.'] },
  { v: '15.6', date: '2026-12-25', items: ['New footsteps. All nine kinds of ground have new steps and landings: sand, gravel, snow, stone, metal, grass, wood, damp tiles and shallow water. Each one sounds different, so listen for what somebody is walking on.', 'The Poolrooms have a new splash, swimming stroke and gurgling pipe, the tall machine in the Backrooms has a heavier step, and pieces in the board games are set down with a new sound.', 'Footsteps are as loud as before, and you can still hear them through walls.'] },
  { v: '15.5', date: '2026-12-25', items: ['Replays: in the slow-motion replay of a kill, the player being hit no longer vanishes while the bullet is on its way. This could happen above all on iPads and iPhones, where only their gun was left hanging in the air.', 'A falling body no longer flashes up in the wrong place for a moment as it starts to fall in slow motion.', 'If somebody is hit right beside a wall or a crate, the camera of that replay no longer hops forward in the middle of the shot.'] },
  { v: '15.4', date: '2026-12-25', items: ['New sound effects. More than 150 sounds in SITELINE have been replaced: all 14 guns, reloading, bullets hitting walls, hits and kills, the bomb, doors, the creatures of the Backrooms, and many sounds in Deathrun, Kingdoms, Board Games, Estates, Hexlands and the drones.', 'Your guns are about as loud as they were, so you can still hear somebody coming. Footsteps, landings and swimming have not changed yet; new ones are being made.'] },
  { v: '15.3', date: '2026-12-25', items: ['Deathrun: the signs over the Killer\'s buttons are easy to read now. The name of the trap used to be squashed into the top of the board and the rest was black.', 'Runners can read them too. From down on the course the names used to be back to front.'] },
  { v: '15.2', date: '2026-12-24', items: ['Replays and highlights: you can now tell who is who. Everybody has a thin outline in their team\'s colour, and the player you are watching has a white one with a name plate and an arrow over their head. If it is you, it says You.', 'The instant replay of the last kill shows the name of whoever was hit.', 'Prefer the plain picture? Camera button, then Names and outlines (or N on a computer) switches it off.'] },
  { v: '15.1', date: '2026-12-24', items: ['New after every 2v2 and deathmatch, online or against bots: Highlights. The best moments of the match play one after the other, with the play of the match at the end. The camera flies down into the player\'s head, and then you see the last kill once more from outside: time stands still while you ride along behind the bullet.', 'Full replay shows the whole match. Pause it, skip to any round, slow it down or speed it up, and switch to any player.', 'Six cameras in both: the director picks the angles for you, or choose first person, from behind, from above, TV cameras around the map, or a free camera you fly anywhere.', 'Missed it? Your last match is also on the home screen and in the lobby, until you play another one or close the game. If your room starts the next match while you watch, you go straight into it.'] },
  { v: '15.0', date: '2026-12-23', items: ['Waiting for players? Every lobby now has a "Warm up while you wait" button: shoot targets on the practice range while you stay in the room. If you are alone in your own room, you come back to the lobby by yourself when somebody joins. In somebody else\'s room you go straight into the match when the host starts it.'] },
  { v: '14.9', date: '2026-12-23', items: ['The bomb has a completely new look: four paper-wrapped blocks in a steel tray, held by orange straps, with a numbered keypad, a digit screen, an arming switch under a red cover, a key, and wires that really go somewhere.', 'Once it is planted, a red lamp in a steel cage glows and the screen flashes red on every beep. Planting, defusing, the timer and the blast are exactly as before.'] },
  { v: '14.8', date: '2026-12-23', items: ['Backrooms Level 0 is much lighter, above all on phones and iPads: it starts sooner and runs smoother. It looks the same as before.', 'The Backrooms deathmatch map runs smoother too.'] },
  { v: '14.7', date: '2026-12-23', items: ['You can now play game after game without the page filling up your device\'s memory. Every game used to leave its whole 3D picture behind, until an iPad or phone slowed down or closed the page.', 'Switching to another app and back: if your device cleared the 3D picture meanwhile, the game now looks exactly as it did before. Outpost and the other 2v2 maps came back darker, and the Poolrooms without their sunlight.'] },
  { v: '14.6', date: '2026-12-23', items: ['A bad connection no longer breaks the home screen. If your internet dropped for a moment while SITELINE was opening, the menu could appear with buttons that did nothing. Now it fetches what is missing by itself, and if that fails it tells you and gives you a "Try again" button.', 'Playing Practice by yourself? You are now told when somebody has an open game waiting for players, and you can join it from the pause menu. You can switch this off in Settings, General.'] },
  { v: '14.5', date: '2026-12-23', items: ['New on the home screen: Open games. It lists rooms anyone can join, so you can play online without knowing somebody\'s room code. Tap Join and you are in.', 'Hosting? Rooms stay private, as they always were. Tick "Open game" in the lobby or the pause menu to put yours on the list, and untick it any time.', 'Hosts can now remove a player from the room, in the lobby or during a game (pause menu, Players). Whoever is removed can\'t come straight back in.', 'The lobby tells you when somebody joins, with a sound, and in the browser tab\'s title if you are looking at something else.', 'Phones: when joining a game fails, the home screen now scrolls to the reason. It was often below the edge of the screen.'] },
  { v: '14.4', date: '2026-12-23', items: ['Flame is finished and no longer in beta. Some window shutters flickered against their frames there and on Canal; that is fixed.', 'Phones: some buttons lay on top of each other when you hold the phone sideways. In 2v2 the Drop button reached into the pause button, in Green Hills the lock button covered the note and flashlight buttons, and in the Garage the crank ring was half hidden. Every button has its own place now.', 'Phones: the daily reward fits on the screen when you hold the phone sideways, Collect button and all.'] },
  { v: '14.3', date: '2026-12-23', items: ['Practice bots now aim at the part of you they can see. When only your head showed over a crate they kept shooting at your chest behind it, so every bullet hit the crate. On Quarry they could end up staring at each other with empty guns for minutes. Hard bots on Quarry are a bit tougher now.', 'Kingdoms: when you send troops to a boat on Seven Isles, it now comes to the shore they can walk to quickest. It sometimes picked a spot across the water, so they set off on a very long walk round the bay and gave up.', 'Blend In: gems that spill out when someone is caught or steps on a trap no longer vanish now and then in tight spots.', 'A few small fixes behind the scenes after a full check of every mode.'] },
  { v: '14.2', date: '2026-12-23', items: ['The game opens much faster, most of all on phones. The menu used to wait for every mode to download first; now it is ready almost at once and the rest arrives quietly behind it. On a slow phone connection that is about 2 seconds instead of 12.', 'The home screen no longer waits for the website the lettering comes from, which some school networks block.'] },
  { v: '14.1', date: '2026-12-22', items: ['Fixed Flame\'s buildings sometimes lagging one update behind: right after an update, some players could get the new game with the old building files.', 'Every update is now tested automatically before it goes out: the rules of every mode, and whether every mode starts.'] },
  { v: '14.0', date: '2026-12-22', items: ['Fixed the crosshair on phones and iPads. After turning your device it could stay far away from the middle of the screen for the rest of the game. It is back in the middle, where your bullets go.'] },
  { v: '13.9', date: '2026-12-22', items: ['Minigames and Volleyball have been removed from the game.', 'The Pool Hall, Sandbar, Piazza and Summit are still there to fly round with FPV drones.'] },
  { v: '13.8', date: '2026-12-22', items: ['Fixed the crosshair on laptops. On screens set to 150 % size (very common on Windows laptops) it was stretched, cut in half and far below the middle of the screen. It is back in the middle, where your bullets go.', 'The crosshair is now sharp at every screen size setting and browser zoom. At 125 % and 175 % its lines used to look blurry.'] },
  { v: '13.7', date: '2026-12-22', items: ['Skins now stay on guns that are dropped. A gun on the floor keeps the look of the player who bought it, so you can spot a rare one lying there. The pick-up message tells you the name of the skin and how rare it is.', 'Pick it up and it keeps that skin in your hands for as long as you carry it. The skin still belongs to its owner: it does not go into your inventory.', 'You can now see other players and bots reload. Before, they just held the gun still. Now they take the magazine out, fetch a new one from their vest, push it in and rack an empty gun, the same moves you see on your own gun.', 'So watch your enemies: a magazine coming out means they cannot shoot back for a moment.', 'Other players hold long guns better: hands stay on the gun and elbows no longer sink into the vest.'] },
  { v: '13.6', date: '2026-12-22', items: ['A small experimental change, test account only.'] },
  { v: '13.5', date: '2026-12-22', items: ['New gloves. The blocky old hands are gone: the new ones are properly shaped, with a moulded knuckle guard, padded fingers, stitched seams and a strap at the wrist. You see them on your own hands and on every other player.', 'Hands now fit each gun. The fingers close round its own grip and handguard instead of cutting through it, and your first finger sits on the trigger.', 'New reload animations for every gun. Your hand reaches for the magazine, takes it out, fetches a fresh one and pushes it home, moving the way a real hand does.', 'Racking is now a proper part of it. Reload an empty gun and your hand grips the slide or handle, pulls it back and lets it fly; the AWP and SSG 08 get their bolt worked, and the XM1014 is racked after its last shell. Reload with bullets left and you skip it.', 'New inspect animations for every gun. The Desert Eagle has the best one: a look down the slide, then it spins round your finger twice forwards and once back.', 'Reload sounds now match what your hands are doing. Reload times are the same as before.', 'Players with empty hands now let them hang naturally.', 'Fixed: you could see straight through the inside edges of some trigger guards.'] },
  { v: '13.3', date: '2026-12-18', items: ['Small behind-the-scenes changes.'] },
  { v: '13.1', date: '2026-12-18', items: ['New mode: Hexlands, a trading board game on a hex island for 2 to 6 players. Collect timber, clay, wool, grain and stone from the tiles around your villages, then build roads, villages and towns. First to 10 points wins.', 'Roll a 7 and the Bandit wakes: anyone holding more than 7 cards hands back half, and you move the Bandit to block a tile and take a card from someone there. Trade with players, the bank or harbours, and buy charters for knights, free roads and more.', 'With 5 or 6 players the island is bigger and everyone gets a builders\' round after each turn. Pieces drop onto the island as they are built and the cards you collect fly into your hand.', 'Play it online with friends or in Practice against 1 to 5 bots.'] },
  { v: '13.0', date: '2026-12-18', items: ['New to SITELINE? There is a new Tutorial button on the home screen. It takes you through 10 short steps on the Outpost practice range: looking around, moving, jumping, walking quietly, shooting, reloading, buying a gun, switching weapons, and planting and defusing the bomb. It works on computers and phones, and you can skip any step or leave whenever you like.'] },
  { v: '12.9', date: '2026-12-18', items: ['The first-person hands and weapon animations are back to how they were in 12.4. The hand, arm, racking, inspect and finger changes from updates 12.5 to 12.8 have been rolled back.'] },
  { v: '12.4', date: '2026-12-18', items: ['Flame: the buildings no longer look like copies of each other. Each one is its own kind of building, a grand palazzo, a narrow townhouse, a rough stone farmhouse, a house with an open loggia on top, a brick workshop or a tall tower house, with its own height, roof, walls, windows, doors and trim, and no house looks like the one next to it. The rooms you walk through have plaster walls, wooden or tiled floors and beamed ceilings, and washing lines hang over some streets. The layout, cover and routes are unchanged.'] },
  { v: '12.3', date: '2026-12-18', items: ['The game now updates itself: when a new version comes out while you are on the home screen or waiting in a room\'s lobby, a note counts down from 5 and the page reloads to the new version. In a room you are put straight back in the same room, and the room leader stays the leader. It never updates during a match: then it waits until you are back in the lobby or on the home screen.'] },
  { v: '12.2', date: '2026-12-17', items: ['The SSG 08 has a new, more detailed look, drawn from the real rifle: a slim chassis with cut slots down the sides, a ribbed pistol grip, a fluted barrel with a muzzle brake, a longer scope on two rings, a folding bipod, and a skeleton stock with a cheek rest, a thick butt and a small foot underneath. The scope works as before, and your SSG 08 skins still fit.'] },
  { v: '12.1', date: '2026-12-17', items: ['The strap under the MAC-10 swings much less: it still moves a little when you move, turn, fire and reload, but it no longer flails around, and it settles hanging straight down again within about a second.'] },
  { v: '12.0', date: '2026-12-17', items: ['The MAC-10 has a new, more detailed look, drawn from the real gun: a boxy body with two long ribs, a threaded barrel, the cocking knob on top, front sight ears, a folded wire stock with its butt plate, and a strap with a buckle that hangs under the front and swings as you move, turn, fire and reload. You now hold it with your left hand cupping your right. Your MAC-10 skins still fit.'] },
  { v: '11.9', date: '2026-12-17', items: ['The XM1014 is bigger: it was drawn too small, so it is now a bit longer than the AK-47, like the real shotgun. Its shape and your XM1014 skins are unchanged.'] },
  { v: '11.8', date: '2026-12-17', items: ['The MAG-7 looks closer to the real shotgun: an angled front sight, a smoother pump with a plain front, a thin curved trigger in a rounder guard, a magazine with a ribbed side plate and a base plate, a ramp rear sight, a small sling ring at the back, and slots that are cut right through the sides. The pump now sits flush against the body. Your MAG-7 skins still fit.'] },
  { v: '11.7', date: '2026-12-17', items: ['The Glock-18 has a new, more detailed look, drawn from the real pistol: a slide with grip grooves at the back, the round selector switch on its left side, sights with white dots and the ejection port, the frame with its rail and slide stop, a squared trigger guard with a curved trigger, a grip with finger grooves and textured panels, and a magazine with an extended base. Your Glock-18 skins still fit'] },
  { v: '11.6', date: '2026-12-17', items: ['The Tec-9 has a new, more detailed look, drawn from the real pistol: a round barrel shroud full of holes with a short threaded muzzle, the cocking knob on top, a long magazine well in front of the trigger with a long straight magazine, a thin trigger guard bar and a chequered grip. Your Tec-9 skins still fit.'] },
  { v: '11.5', date: '2026-12-17', items: ['The XM1014 has a new, more detailed look, drawn from the real shotgun: a slim receiver with a top rail and a ring rear sight, a ribbed forend, a tube magazine with barrel bands and an end cap, a raked pistol grip and a skeleton stock with a cheek rest and rubber butt pad. Your XM1014 skins still fit.'] },
  { v: '11.4', date: '2026-12-17', items: ['The MAG-7 has a new, more detailed look, closer to the real compact shotgun: a long dark gunmetal receiver with slots down its sides, a short barrel in a slotted shroud, a pump with a hooked grip under the front, the magazine going up through a raked pistol grip, and the folded stock at the back. Your MAG-7 skins still fit.'] },
  { v: '11.3', date: '2026-12-17', items: ['The Desert Eagle is now a darker brushed stainless grey instead of near-white, so its slide grooves, rail and edges stand out. Your Desert Eagle skins still look the same.'] },
  { v: '11.2', date: '2026-12-17', items: ['The AWP has a new, more detailed look, drawn from the real rifle: a green thumbhole stock with a long forend, a squared butt pad and cheek rest, the bolt and its handle, a box magazine ahead of the trigger guard, a folded bipod under the forend, a slotted muzzle brake, and a long scope sitting low on its rail with two rings and turrets. Your AWP skins still fit'] },
  { v: '11.1', date: '2026-12-17', items: ['The Desert Eagle has a new, more detailed look, drawn from the real pistol: a ported muzzle block, a rail along the top of the barrel and one underneath, the tall slide with its slanted grip grooves, the safety and rear sight, a full hammer, a slim trigger guard with a curved trigger, the beavertail and the black grip panels. Your Desert Eagle skins still fit'] },
  { v: '11.0', date: '2026-12-17', items: ['The USP-S has a new, more detailed look, drawn from the real pistol: a slide with angled grip serrations, three-dot sights and the ejection port, the frame with its accessory rail and slide stop, the decocker and magazine release, a rounded trigger guard, a stippled grip, the magazine base plate and a longer two-part silencer with a ring around its middle. Your USP-S skins still fit, and their grip colours now show on the grip'] },
  { v: '10.9', date: '2026-12-17', items: ['The MP9 has a new, more detailed look, drawn from the real gun: a ribbed muzzle cap, a grooved boxy body with a rail on top, the charging handle at the back, an angled front grip, a ribbed pistol grip with the magazine inside, a long straight magazine and a thin folding stock. Your MP9 skins still fit'] },
  { v: '10.8', date: '2026-12-17', items: ['Gambling: fixed betting fast getting stuck, and you can now bet up to 120 times a minute (was 30) before being asked to slow down'] },
  { v: '10.7', date: '2026-12-17', items: ['Daily rewards are now 2.5 times bigger: 25 cents to $1.00 on normal days, and every 7th day in a row pays $2.50, $3.75, $5.00, then $6.25'] },
  { v: '10.6', date: '2026-12-17', items: ['Daily reward: log in every day to collect a little money. Each day in a row pays a bit more, and every 7th day (day 7, 14, 21 and so on) pays a big bonus, up to $2.50. Miss a day and the streak starts again'] },
  { v: '10.5', date: '2026-12-16', items: ['Trade up: a new tab on the Skins screen. Trade 10 skins of the same rarity for 1 skin of the next rarity up (Common to Uncommon, Uncommon to Rare, and so on up to Mythic). It shows what you could get and the chances first', 'Three new games under Skins → Games: Roulette (bet on a colour, even or odd, a half or one number), Rocket (pick when to cash out before the rocket blows up) and Slots (three reels, up to 250× your bet)', 'Every mode now pays money into your balance when a game ends, Practice and games against bots too: 25 cents for playing, more for winning and for playing well (up to 75 cents; at most once every 2 minutes). Online 2v2, deathmatch, Blend In and Carts vs Drones matches pay as before', 'Blend In, Gem grab: the townspeople no longer pick up gems. Only players can take them', 'Fixed one player showing up twice after leaving a game and joining again'] },
  { v: '10.4', date: '2026-12-16', items: ['The Galil AR has a new, more detailed look, drawn from the real rifle: a stepped steel body with its charging knob on the left, two short rails on top, a round aperture rear sight, a round ribbed handguard, the tall front sight, a longer barrel with a slotted flash hider, a grip shaped for the hand, a sliding stock and a ribbed curved magazine. Your Galil AR skins still fit'] },
  { v: '10.3', date: '2026-12-16', items: ['The M4A4 has a new, more detailed look, drawn from the real rifle: a railed handguard with ribbed covers, the tall front sight with its sling loop, a flat top with a small folding rear sight, the classic grip, a sliding stock and a ribbed magazine. Your M4A4 skins still fit'] },
  { v: '10.2', date: '2026-12-16', items: ['The M4A1-S has a new, more detailed look, drawn from the real rifle: carry handle with its rear sight, ribbed round handguard, tall front sight, a longer suppressor with rows of holes, the classic grip, a sliding stock and a ribbed magazine. Your M4A1-S skins still fit'] },
  { v: '10.1', date: '2026-12-16', items: ['The AK-47 has a new, more detailed look, drawn from the real rifle: longer wooden stock, ribbed dust cover, rivets, a long selector lever, wooden handguards, slanted gas block, tall front sight and a ribbed curved magazine. Your AK-47 skins still fit'] },
  { v: '10.0', date: '2026-12-16', items: ['Version 10.0: a round number for a big update with two new modes', 'New mode: Blend In. One player hunts with a pistol and 3 tries, everyone else hides in a crowd of townspeople, each in random clothes. Do your jobs (Task mode) or grab gems (Gem grab) without being spotted; the hunter takes turns. Pick an ability for hiding (smoke screen, change outfit, trap mine) and one for hunting (see through walls, a hint, an extra life). 5 maps, 5, 8 or 12 rounds, online for 2 to 8 players or in Practice with bots', 'New mode: Carts vs Drones. One team drives golf carts down a long country road to the finish, the other flies kamikaze drones that blow up on contact; the sides swap at half time. Online for 2 to 8 players or in Practice with bots', 'Kingdoms: boats work properly now. Troops board reliably, ships steer smoothly and land troops where you send them, and on phones and iPads you can tap your boat to board it or use the new Board boat and Land troops buttons. New boat and warship models', 'Kingdoms can be played with a game controller: the sticks move and turn the map, a ring in the middle is the pointer, A selects, X sends troops, LB builds and RB researches'] },
  { v: '9.8', date: '2026-12-15', items: ['Skins and cases: open the new Skins screen from the menu. Your saved balance is now worth something: spend it on cases ($0.50 each), keep them, trade them or open them when you like, and put the skins you win on your guns', 'Six cases with 48 skins, from plain paint (common) up to patterns, metal finishes and glowing lines (rare to mythic). Three cases are in the shop each day, the same for everyone, and one very rare case can be bought only once a week in the whole game', 'Every online match now pays 25 cents to $1.00, more for a win, kills, damage, headshots and rounds won', 'Trade skins and unopened cases with your friends (Skins, Trades). Balance itself can\'t be traded', 'Games tab: bet your balance on a coin flip, dice, or a duel against another player ($0.05 to $5.00 a bet). The balance is earned only by playing: it can never be bought with real money or cashed out', 'Others see the skins on your guns, and you see theirs', 'New look for the menus, with a choice of theme colours (Settings, Appearance). Prefer the old look? Pick Original style there', 'Home screen: Account, Friends and Settings are buttons in the top-right corner. Friends shows how many requests and messages are waiting', 'Players wear real glasses now, metal looks like metal in Deathrun, Board games and Estates, and a few models that were not drawn (a drone map field, a Courtyard roof) are fixed'] },
  { v: '9.7', date: '2026-12-15', items: ['Direct rooms (practice invites, or games made when no game server answers): if your connection drops for a moment, or you lock your phone or iPad, you keep your place for about 35 seconds and reconnect by yourself without missing anything, just like on the game server', 'Kingdoms Practice: bot kingdoms on Seven Isles no longer get stuck without farms or an army (a building could cut their small island in two), and every bot starts its research sooner', 'Kingdoms and FPV drones no longer say they are "still being tested" when a room cannot start them', 'Flame: the map menu no longer calls it a beta layout'] },
  { v: '9.6', date: '2026-12-14', items: ['Phones and iPads: the Deathrun slide button no longer shows up in the Backrooms (or any other game) after you have played Deathrun'] },
  { v: '9.5', date: '2026-12-14', items: ['Every gun has its own sound now: the AK-47 is heavy and rough, the M4s are tight and bright, the Desert Eagle booms, the AWP rolls on like thunder. Guns are just as loud as before, so footsteps stay easy to hear', 'You can hear what you hit: a body shot is a dull thwack, a headshot without a helmet a dry crack, and a headshot through a helmet a bright steel ring', 'Bullets hitting the world look and sound different on stone, metal (sparks), wood (splinters), water (a splash), sand or dirt, and snow; now and then a bullet whines off stone or metal'] },
  { v: '9.4', date: '2026-12-14', items: ['Deathmatch lobby: it now shows the real player count instead of a bit of code', 'Kingdoms lobby: no longer marked "test", it is open to everyone', 'Game server: one game hitting a problem no longer shuts the whole server down for everyone else'] },
  { v: '9.3', date: '2026-12-14', items: ['Weapon balance check: every gun was compared with the usual tactical-shooter numbers. The XM1014 now has a tighter spread (it lands about one more pellet at 10 m) and pays $900 a kill like the MAG-7', 'Getting shot slows you down according to how hard the hit was: a pistol bullet through armour slows you a bit less than before, a rifle or sniper hit as much as before'] },
  { v: '9.2', date: '2026-12-14', items: ['Every automatic gun now has its own spray pattern: the AK-47 climbs hard then pulls left and right, the M4s climb less and drift gently, the SMGs stay small and jittery, the XM1014 and Galil AR have their own shapes', 'Each automatic gun resets its spray at its own speed when you stop firing, so tapping and short bursts feel different per gun. The first bullet always lands exactly on the crosshair when you stand still', 'Practice range: a spray wall in front of where you start. Your bullet holes stay on it until you reload or switch guns, with a faint outline of the gun\'s ideal pattern beside them (switch the outline off in the Practice menu)', 'Watching someone spray: their view now kicks with their gun\'s pattern, and if they use "follow recoil" their crosshair follows it too'] },
  { v: '9.1', date: '2026-12-09', items: ['Estates: removed the picture at the top of its lobby and Practice menus', 'Kingdoms: fixed the Practice menu looking zoomed in and sliding sideways on phones (a long map name made the page wider than the screen)', 'Kingdoms: fixed the game screen sometimes looking zoomed in after turning a phone or iPad'] },
  { v: '9.0', date: '2026-12-10', items: ['Kingdoms now has no time limit: a match goes on until only one castle is left standing'] },
  { v: '8.9', date: '2026-12-10', items: ['New mode: Estates, a property-trading board game on a sunny island. Roll the dice, buy streets, stations and power works, build houses and hotels, trade with the others and collect rent until everyone else runs out of money', 'Online for 2 to 6 players, or Practice against 1 to 5 bots (easy, normal or hard). Options: play to the end or a 30 / 60 minute game (the richest wins), a short game that deals a few streets at the start, a turn timer, and taxes going into a Picnic Park jackpot', 'Estates is played with touch, mouse or keyboard'] },
  { v: '8.8', date: '2026-12-09', items: ['Locking your iPad or phone for a moment no longer kicks you out of an online game: you keep your place for about 30 seconds and reconnect by yourself when you come back'] },
  { v: '8.7', date: '2026-12-09', items: ['Play again button on every results screen: in an online game the host can start the same game again with the same settings in one tap (Back to lobby is still there)'] },
  { v: '8.6', date: '2026-12-09', items: ['Board Games: Battleship. Place your five ships by hand (or press Randomise), press Ready, then take turns firing at the other sea; shells splash or burst, sunk ships settle in the water. Online with a friend or in Practice against a bot (easy, normal or hard)'] },
  { v: '8.5', date: '2026-12-09', items: ['New mode: Board Games. Play chess, checkers or Connect 4 at a cosy 3D table, online with a friend (up to 4 more can watch and chat) or in Practice against a bot (easy, normal or hard)', 'Turn the camera by dragging, zoom with a pinch or the wheel, tap a piece and then where it goes. Clocks for chess and checkers, a move timer for Connect 4, draw offers, resigning, quick messages', 'Settings has a Board games tab: show legal moves, always promote to a queen, two chess piece sets, three board colours, camera speed', 'Battleship and a new property-trading game, Estates, are coming next'] },
  { v: '8.4', date: '2026-12-09', items: ['Kingdoms: a tidier screen. The kingdoms list can be hidden (and stays hidden), resources are bigger with their names under them (tap one to see where it comes from), the main buttons have names, and a new How to play card explains everything'] },
  { v: '8.3', date: '2026-12-08', items: ['Kingdoms Practice: play against 1 to 7 bot kingdoms (easy, normal or hard) in a 20-minute match on any of the three maps, or keep building alone', 'Kingdoms: workers no longer get stuck trying to reach a building site they cannot get to'] },
  { v: '8.2', date: '2026-12-08', items: ['Kingdoms: two new maps to vote for, Twin Shores (two islands joined by one sandbar) and Seven Isles (a ring of islands linked by narrow causeways)', 'Kingdoms: you no longer choose where your castle starts; the setup is now a short look round before the match'] },
  { v: '8.1', date: '2026-12-08', items: ['Kingdoms is open to everyone: a medieval strategy mode for 2 to 8 players (lobby and Practice)'] },
  { v: '8.0', date: '2026-12-08', items: [
    'Kingdoms (experimental, test account only): war. Troops fight with counters (spears beat horses, horses beat archers, archers beat foot soldiers), walls and gates hold until broken, siege engines, ships, research, towers and castles that shoot back, joining another kingdom after yours falls, and stats on your account',
  ] },
  { v: '7.9', date: '2026-12-08', items: [
    'Kingdoms (experimental, test account only): buildings and resources. Gold, wood, stone and food; place houses, farms, mines, barracks, towers, walls and gates, a blacksmith, a market, a port and a siege workshop anywhere on your land; three tiers each; workers build, farm, mine and chop on their own',
  ] },
  { v: '7.8', date: '2026-12-08', items: [
    'Kingdoms (experimental, test account only): troops. Workers, swordsmen, spearmen and archers that wander and stand guard on their own; select them (click, box or double click) and send them anywhere in formation; train more at your castle; click any troop or castle to see its stats',
  ] },
  { v: '7.7', date: '2026-12-08', items: [
    'Kingdoms (experimental, test account only): a new medieval strategy mode seen from above, replacing Empires. This first part: the Crown Isle map with a castle for every player, the camera, the setup at the start, quick messages, and voting for the map in the lobby',
  ] },
  { v: '7.6', date: '2026-12-08', items: ['Detailed patch notes for everyone: tick the box at the top of this list'] },
  { v: '7.5', date: '2026-12-08', items: ['Patch notes: a detailed view with a longer description of every update (selected accounts only)'] },
  { v: '7.4', date: '2026-12-08', items: [
    'Empires (experimental, test account only): you can see the troops. Soldiers march where an attack is pushing, with the number still in that attack, and every nation\'s army always shows on the map',
  ] },
  { v: '7.3', date: '2026-12-08', items: [
    'Empires (experimental, test account only): a 20-minute war of up to 16 nations for 1 to 8 players. Research, missiles, nukes, warships and alliances',
  ] },
  { v: '7.2', date: '2026-12-08', items: ['Deathrun: an experimental test course and speed readout (test account only)'] },
  { v: '7.1', date: '2026-12-08', items: [
    'Drone leaderboard (Menu → Drone leaderboard): best laps on every race circuit, and Laser Drones wins and kills. Log in to get on it',
    'Drone maps look better: new trees, bushes on the grass, shopfronts and rooftops in the city, proper cars and a real train, detailed tanks, containers and the hangar\'s plane, smoother turbine blades and broken red rock in the canyon',
  ] },
  { v: '7.0', date: '2026-12-08', items: ['Behind the scenes: the game now keeps track of playtime for logged-in players'] },
  { v: '6.9', date: '2026-12-08', items: [
    'Green Hills houses: no more getting wedged between the stairs and the floor above',
    '2v2: money for nearly everything: headshots, the first kill, assists, killing the bomb carrier or a defuser, an ace, damage dealt, surviving, a clutch and the round MVP',
  ] },
  { v: '6.8', date: '2026-12-08', items: ['Conquest (the experimental test mode) removed'] },
  { v: '6.7', date: '2026-12-07', items: [
    'Conquest (experimental, being tested): a new mode on a flat map. Grow your nation, build cities, forts and ports, sail boats and invade the others',
    'Patch notes on the home screen (this list)',
  ] },
  { v: '6.6', date: '2026-12-07', items: ['Deathrun takes up to 7 players: 6 runners and the Killer'] },
  { v: '6.4', date: '2026-12-07', items: ['Deathmatch takes up to 8 players'] },
  { v: '6.3', date: '2026-12-07', items: [
    'Deathrun: a glass pane in front of the Killer\'s walkway instead of a railing, so the Killer can see the course',
    'Notifications on iPad and phone (with SITELINE on the Home Screen): friend messages and game invites, even with the game closed. Switch them on in the lobby',
  ] },
  { v: '6.2', date: '2026-12-02', items: ['Laser Drones: round-based laser battles on a new neon arena, with bots in Practice and a waiting room for players who are out'] },
  { v: '6.1', date: '2026-12-02', items: ['FPV drones: a much better camera behind the drone (steady, never in a wall)'] },
  { v: '6.0', date: '2026-12-01', items: ['Deathrun: other players move smoothly (no more freezing and jumping)'] },
  { v: '5.9', date: '2026-12-01', items: ['Deathrun is open to everyone'] },
  { v: '5.8', date: '2026-12-01', items: ['Deathrun: two new courses, the Sunken Temple and Frozen Peak'] },
  { v: '5.7', date: '2026-12-01', items: ['Deathrun (testing): run a trap course while one player is the Killer firing the traps. Steelworks course, rounds and points'] },
  { v: '5.6', date: '2026-12-01', items: ['FPV drones on PC: the keyboard throttle works in Angle and Acro, smoother frames'] },
  { v: '5.5', date: '2026-12-01', items: ['Green Hills: one particular driver\'s golf cart sometimes blows up, with a big explosion'] },
  { v: '5.4', date: '2026-12-01', items: ['Green Hills: golf carts for two, with 2 minutes of fuel'] },
  { v: '5.3', date: '2026-12-01', items: ['FPV drones: change the map from the pause menu'] },
  { v: '5.2', date: '2026-12-01', items: ['Play the game with a controller'] },
  { v: '5.1', date: '2026-12-01', items: ['The menus work with a game controller'] },
  { v: '5.0', date: '2026-12-01', items: ['Green Hills houses: wider stairs with head room (no more getting stuck)', 'FPV drones open to everyone, and a controller button for the flight mode'] },
  { v: '4.9', date: '2026-12-01', items: ['Garage: dark corners, rough concrete, wet floor reflecting the lamps, puddles with real shapes'] },
  { v: '4.8', date: '2026-12-01', items: ['Backrooms Level 0 looks better: dark corners, raised wallpaper pattern, glow round the lights'] },
  { v: '4.7', date: '2026-11-30', items: ['FPV drones: smoother flying, a steadier camera, better touch sticks'] },
  { v: '4.6', date: '2026-11-30', items: ['Green Hills is open to everyone (escape the Poolrooms first)'] },
  { v: '4.5', date: '2026-11-30', items: ['Green Hills: real wind-swept grass, haze, clouds and sunlight'] },
  { v: '4.4', date: '2026-11-30', items: ['Green Hills: lighter yellow-green grass'] },
  { v: '4.3', date: '2026-11-30', items: ['Green Hills: new grass colours and texture'] },
  { v: '4.2', date: '2026-11-30', items: ['Green Hills: the run carries on into it from the Poolrooms'] },
  { v: '4.1', date: '2026-11-30', items: ['Green Hills: day and night, and the things that drop from the sky at night'] },
  { v: '4.0', date: '2026-11-30', items: ['Green Hills: hide in closets, lock front doors'] },
  { v: '3.9', date: '2026-11-30', items: ['Green Hills (testing): a huge grassy land with houses and a door on the farthest hill'] },
  { v: '3.8', date: '2026-11-29', items: ['The Courtyard is open to everyone (escape Level 1 first)'] },
  { v: '3.7', date: '2026-11-29', items: ['Garage: fixed a hole in the lift shutter'] },
  { v: '3.6', date: '2026-11-29', items: ['The Courtyard: choose it in the lobby, and the run goes on into it from the garage'] },
  { v: '3.5', date: '2026-11-29', items: ['The Courtyard: the figure that hunts you, and fewer rooms'] },
  { v: '3.4', date: '2026-11-29', items: ['The Courtyard: arrive by lift, find the keys, open the trapdoor'] },
  { v: '3.3', date: '2026-11-29', items: ['The Courtyard (testing): a new Backrooms level'] },
  { v: '3.2', date: '2026-11-29', items: ['Minigames and Volleyball are being tested (hidden for now)'] },
  { v: '3.1', date: '2026-11-25', items: ['FPV drones: a heavier, more realistic feel'] },
  { v: '3.0', date: '2026-11-25', items: ['FPV drones (testing): free flight and races through gates, with friends'] },
  { v: '2.9', date: '2026-11-24', items: ['Garage: the backs of the car ramps are no longer see-through'] },
  { v: '2.8', date: '2026-11-24', items: ['Volleyball: its own mode with 3 maps, and a fifth minigame'] },
  { v: '2.7', date: '2026-11-24', items: ['Minigames: party games with the floaties in the new Pool Hall'] },
  { v: '2.6', date: '2026-11-24', items: ['Backrooms deathmatch: doors open by themselves'] },
  { v: '2.5', date: '2026-11-24', items: ['A Backrooms deathmatch map, small and large, with doors'] },
  { v: '2.4', date: '2026-11-24', items: ['The bar for switching who you watch uses line icons'] },
  { v: '2.3', date: '2026-11-24', items: ['The camera stays under the Backrooms ceiling', 'Leaving and coming back costs one life', 'Switch who you watch on phones', 'Graphics changes apply straight away in a game'] },
  { v: '2.2', date: '2026-11-23', items: ['Garage: things keep their colour in a flashlight instead of turning white'] },
  { v: '2.1', date: '2026-11-23', items: ['Poolrooms: no more getting stuck after dropping into the drained pool'] },
  { v: '2.0', date: '2026-11-23', items: ['Level 1 reworked: a fake teammate, fuses to find, a crank rhythm game', 'Flashlights stop at walls'] },
  { v: '1.9', date: '2026-11-23', items: ['Backrooms map: each player has their own pointer colour'] },
  { v: '1.8', date: '2026-11-23', items: ['No more flashlight battery in Level 1'] },
  { v: '1.7', date: '2026-11-23', items: ['Poolrooms: the valves are just turned, and stay open'] },
  { v: '1.6', date: '2026-11-23', items: ['Poolrooms: the dirty tiles are gone'] },
  { v: '1.5', date: '2026-11-22', items: ['Poolrooms: the exit tunnel\'s sides are drawn', 'Connections: the relay was removed (the game server is used instead)'] },
  { v: '1.4', date: '2026-11-22', items: ['Poolrooms: the exit tunnel shows in the drained Great Pool'] },
  { v: '1.3', date: '2026-11-22', items: ['Game servers help with connections'] },
  { v: '1.2', date: '2026-11-22', items: ['Fix pass after playtesting: "drag to look" where the mouse can\'t be locked, Poolrooms shapes and tiles, visuals'] },
  { v: '1.1', date: '2026-11-22', items: ['The Backrooms and deathmatch take up to 6 players'] },
  { v: '1.0', date: '2026-11-22', items: ['Version numbers: the version and date at the bottom of the home page'] },
  // ---- before version numbers ----
  { date: '2026-11-22', items: ['Poolrooms: the task list on the side, like the other levels'] },
  { date: '2026-11-17', items: [
    'Backrooms Levels 1 and 2 open to everyone',
    'Poolrooms: lots of fixes (windows, stair tower, arches, see-through faces, sky behind windows), climb out by ladders and steps only, no getting stuck in the water',
    'Backrooms Level 0: four sections in a row, the monster stays in the section of your current task',
    '3 lives each in the Backrooms; the level starts again if everyone is caught',
    'The Backrooms map is shared and fills in what you have seen',
  ] },
  { date: '2026-11-16', items: [
    'Backrooms Level 2, the Poolrooms: the map, swimming, the puzzles, slides, floaties and the ending',
    'Backrooms arrows: fewer, and they point the real way',
    'Notes work on upper floors',
  ] },
  { date: '2026-11-15', items: ['Backrooms Level 1, the garage: fuse box, crank and lift; the run carries on from Level 0', 'The Backrooms online with 2–4 players'] },
  { date: '2026-11-14', items: ['Backrooms: a task list instead of the top bar'] },
  { date: '2026-11-13', items: [
    'The Backrooms: a tall metal creature replaces the old monster',
    'One fixed order of tasks: heavy door, key, locked door, pit room, two levers, exit',
    'Ceiling holes look like a tile that has just shifted; lights in dark areas are off',
    'Picture shaders for the whole game',
    'Spectating shows the watched player\'s gun, scope and crosshair',
    'Phones: the pause menu no longer shuts at once',
    'Friends: fixed everyone showing offline',
  ] },
  { date: '2026-11-12', items: [
    'The Backrooms open to everyone',
    'Explorer logs, a map you draw by walking, an ending scene',
    'Doors the monster kicks in, pit rooms, darker dark areas, a better flashlight',
    'Head bobbing setting, slower walking, a scarier monster',
    'Footsteps 40% quieter on Outpost and Flame',
  ] },
  { date: '2026-11-11', items: [
    'The Backrooms: a co-op escape with a random maze and a monster, hazmat suits, notes, doors',
    'White line icons instead of emojis; crouching removed',
    'No more black screens after updates',
    'Join a friend\'s game from the Friends list, even mid-match; their messages show in game',
    'Smoother gun inspects, no gun drift after reloads',
  ] },
  { date: '2026-11-10', items: [
    'Accounts (username and password), friends, chat, game invites',
    'Game servers with automatic fallback, and a Wake server button',
    'Bigger bomb blast; the round ends when all defenders are down after a plant',
    'Phones: fixed half-black screens and zooming; rejoin your last game',
    'Sturdier joining on school Wi-Fi, and a Connection check',
    'Flame (beta): a warm hill-town look, a roofed arcade, porch and walls',
  ] },
  { date: '2026-11-09', items: ['SITELINE: 2v2 bomb defusal in the browser'] },
];

const esc = (s) => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const day = (d) => { const [y, m, dd] = d.split('-').map(Number); return `${dd} ${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][m - 1]} ${y}`; };

// fill the home screen's patch-notes box (#patch-notes): a header that folds it, then every update
let box = null, details = null, canDetail = false, loading = null;
const detailOn = () => localStorage.getItem('siteline-patch-detail') === '1';
function fillList() {
  if (!box) return;
  const list = box.querySelector('.pn-list'), detail = canDetail && detailOn() && details;
  box.classList.toggle('detail', !!detail);
  let before = false;
  const entries = PATCH_NOTES.map(n => {
    const head = n.v ? `<b>Version ${esc(n.v)}</b>` : `<b>${esc(day(n.date))}</b>`;
    const sep = !n.v && !before ? (before = true, '<div class="pn-sep">Before version numbers</div>') : '';
    const items = (detail && details[n.v || n.date]) || n.items;
    return `${sep}<div class="pn-entry">${head}${n.v ? `<small>${esc(day(n.date))}</small>` : ''}<ul>${items.map(i => `<li>${esc(i)}</li>`).join('')}</ul></div>`;
  }).join('');
  // the switch (only for the accounts that may have it): short notes or a longer description of every update
  const sw = canDetail ? `<label class="pn-detail"><input type="checkbox"${detailOn() ? ' checked' : ''}> <span>Detailed patch notes</span></label>` : '';
  list.innerHTML = sw + entries;
  const cb = list.querySelector('.pn-detail input');
  if (cb) cb.addEventListener('change', () => { localStorage.setItem('siteline-patch-detail', cb.checked ? '1' : '0'); load(); fillList(); });
}
// the detailed notes are a separate file, only fetched once they are wanted
function load() {
  if (details || loading || !canDetail || !detailOn()) return;
  loading = import('./patchdetails.js').then(m => { details = m.PATCH_DETAILS; fillList(); }).catch(() => {}).finally(() => { loading = null; });
}
// main.js says whether the player's account may switch to the detailed notes (checked again on login / logout)
export function setPatchDetail(allowed) {
  if (canDetail === !!allowed) return;
  canDetail = !!allowed;
  load();
  fillList();
}
export function renderPatchNotes(el) {
  if (!el) return;
  box = el;
  el.innerHTML = `<button type="button" class="pn-head" aria-expanded="false"><span>Patch notes</span><small>v${esc(PATCH_NOTES[0].v)}</small><i class="pn-arrow" aria-hidden="true"></i></button><div class="pn-list"></div>`;
  fillList();
  load();
  const head = el.querySelector('.pn-head');
  // open on wide screens, folded on phones (it would cover the menu); the player's own choice is kept
  const wide = () => window.innerWidth >= 1200;
  const set = (open) => { el.classList.toggle('open', open); head.setAttribute('aria-expanded', String(open)); };
  set(wide() && localStorage.getItem('siteline-patch-open') !== '0');
  head.addEventListener('click', () => { const open = !el.classList.contains('open'); set(open); if (wide()) localStorage.setItem('siteline-patch-open', open ? '1' : '0'); });
}
