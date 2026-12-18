// White line icons used instead of emojis everywhere in the game (all drawn here, no image files).
// In HTML: <i data-icon="cart"></i> (filled in by fillIcons). In text from code: "Tap [[cart]] to buy"
// through iconHTML() / setIconText(), which escape everything else, so names and chat stay plain text.
const S = 'fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"';
const F = 'fill="currentColor" stroke="none"';
const L = (w) => `fill="none" stroke="currentColor" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"`;

const PATHS = {
  // Blend In (hdgame.js): a mask (the mode), the hiders' powers (smoke, a shirt = change outfit, a mine), the hunter's
  // (an eye = see through walls; 'target' = hint, 'heart' = extra try), a gem, a waving hand (emotes), a pistol, a tick list
  mask: `<path ${S} d="M3 7c3-1.6 6-1.6 9 0 3-1.6 6-1.6 9 0 0 6-2.6 10-6 10-1.6 0-2.4-1.4-3-3-.6 1.6-1.4 3-3 3-3.4 0-6-4-6-10z"/><path ${S} d="M6.2 10.2c.9-.8 2.3-.8 3.2 0M14.6 10.2c.9-.8 2.3-.8 3.2 0"/>`,
  smoke: `<path ${S} d="M6.5 18a4 4 0 0 1-.6-7.95A5.5 5.5 0 0 1 16.6 8.4 4.3 4.3 0 0 1 17.5 18z"/><path ${S} d="M8 21h8M10.5 14.5c.8-.8 2.2-.8 3 0"/>`,
  shirt: `<path ${S} d="M8.5 3.5L3.5 6.5l2 4 2-1V20.5h9V9.5l2 1 2-4-5-3c-.5 1.6-1.9 2.6-3.5 2.6S9 5.1 8.5 3.5z"/>`,
  mine: `<ellipse ${S} cx="12" cy="15" rx="8" ry="3.5"/><path ${S} d="M4 15v1.5c0 1.9 3.6 3.5 8 3.5s8-1.6 8-3.5V15M10 11.6V9.5h4v2.1M12 9.5V7M9.5 4.5l1 1.5M14.5 4.5l-1 1.5M12 3.5V5"/>`,
  eye: `<path ${S} d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><circle ${S} cx="12" cy="12" r="3.2"/><circle ${F} cx="12" cy="12" r="1.2"/>`,
  gem: `<path ${S} d="M6.5 4h11l3.5 5-9 11L3 9zM3 9h18M9.5 4L8 9l4 11 4-11-1.5-5"/>`,
  wave: `<path ${S} d="M8 13.5V6a1.5 1.5 0 0 1 3 0v5.5M11 11V4.5a1.5 1.5 0 0 1 3 0V11M14 11V5.5a1.5 1.5 0 0 1 3 0V13M17 9a1.5 1.5 0 0 1 3 0v5c0 4-2.7 7-6.5 7-2.7 0-4.3-1.2-5.7-3.2L4.6 14c-.7-1-.4-2.2.6-2.6.8-.4 1.7-.1 2.3.6L8 13.5"/><path ${S} d="M3.5 6.5c.3-1.3 1-2.4 2-3.1"/>`,
  pistol: `<path ${S} d="M3 6.5h17.5V10H11l-1 2.2V19H5.2l1.6-8.8H3z"/><path ${S} d="M10 12.2h2.6c.5 0 .9-.4.9-.9V10M17 6.5V5"/>`,
  checks: `<path ${S} d="M3.5 6.5l1.6 1.6L8 5M3.5 12.5l1.6 1.6L8 11M3.5 18.5l1.6 1.6L8 17M11 6.5h9.5M11 12.5h9.5M11 18.5h9.5"/>`,
  // Board Games (bggame.js): a chess knight (the mode), board / top view, centre the view, a handshake (draw offer),
  // a white flag (resign), a list of moves, the promotion pieces (queen, rook, bishop, knight), dice, a target (fire)
  boards: `<rect ${S} x="3.5" y="3.5" width="17" height="17" rx="1"/><path ${F} d="M3.5 3.5h4.25v4.25H3.5zM12 3.5h4.25v4.25H12zM7.75 7.75H12V12H7.75zM16.25 7.75h4.25V12h-4.25zM3.5 12h4.25v4.25H3.5zM12 12h4.25v4.25H12zM7.75 16.25H12v4.25H7.75zM16.25 16.25h4.25v4.25h-4.25z"/>`,
  topview: `<path ${S} d="M12 3v4M12 17v4M3 12h4M17 12h4"/><rect ${S} x="7.5" y="7.5" width="9" height="9" rx="1"/><path ${S} d="M9.5 3.8L12 2l2.5 1.8"/>`,
  recenter: `<circle ${S} cx="12" cy="12" r="3"/><path ${S} d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>`,
  handshake: `<path ${S} d="M2 11l4-4 4 1.5 3-1.5 5 0 4 4M2 11l3 3M22 11l-3 3M8.5 12.5l2.5 2.5a1.4 1.4 0 0 0 2-2l-3-3M11 15l1.5 1.5a1.4 1.4 0 0 0 2-2M13.5 16.5l.7.7a1.4 1.4 0 0 0 2-2l-1.2-1.2M16 15l.6.6a1.4 1.4 0 0 0 2-2L14 9"/>`,
  resign: `<path ${S} d="M6 21V3.5"/><path ${S} d="M6 4c3-1.6 5 1.4 8 0s4-.8 5 0v8.5c-1-.8-2-1.4-5 0s-5-1.6-8 0"/>`,
  moves: `<path ${S} d="M9 6h11M9 12h11M9 18h11"/><path ${S} d="M4 5l1.5-1v4M3.5 12.5a1.3 1.3 0 0 1 2.4.4c0 .9-2.4 1.6-2.4 2.6h2.6M3.6 17.2a1.3 1.3 0 0 1 2.3.5c0 .6-.6.9-1.2.9.7 0 1.3.4 1.3 1a1.3 1.3 0 0 1-2.4.5"/>`,
  queen: `<path ${S} d="M6 20h12M7 17h10l1.5-9-3.5 4L12 6l-3 6-3.5-4z"/><circle ${F} cx="5.5" cy="7" r="1.3"/><circle ${F} cx="12" cy="4.6" r="1.3"/><circle ${F} cx="18.5" cy="7" r="1.3"/>`,
  rook: `<path ${S} d="M6 20h12M7.5 17h9l-1-8h-7zM7 9V4.5h2.2V6h1.8V4.5h2V6h1.8V4.5H17V9z"/>`,
  bishop: `<path ${S} d="M6 20h12M8 17h8l-1-4c1.7-1.3 2-3.5.7-5.6L12 3.8 8.3 7.4C7 9.5 7.3 11.7 9 13zM12 8.5l2 2"/>`,
  knight: `<path ${S} d="M6 20h12M8 17h9c.5-4-1.2-7.5-4-10.5L12 4l-1.5 2.2C8 7.2 6 10 6.5 12.5l2.8-.8L11 13l-3 4z"/><circle ${F} cx="11" cy="8.5" r=".9"/>`,
  dice: `<rect ${S} x="3.5" y="3.5" width="17" height="17" rx="3"/><circle ${F} cx="8" cy="8" r="1.5"/><circle ${F} cx="16" cy="16" r="1.5"/><circle ${F} cx="12" cy="12" r="1.5"/><circle ${F} cx="16" cy="8" r="1.5"/><circle ${F} cx="8" cy="16" r="1.5"/>`,
  target: `<circle ${S} cx="12" cy="12" r="8.5"/><circle ${S} cx="12" cy="12" r="4.5"/><circle ${F} cx="12" cy="12" r="1.6"/>`,
  // Estates (esgame.js): a house (build), a gavel (auction), a bank, a deed card (my properties), a thumbs up, a clock,
  // a heart, a laughing face drawn in lines (quick reactions: no emojis), two arrows swapping (trade: 'swap' exists)
  house: `<path ${S} d="M3.5 11L12 4l8.5 7"/><path ${S} d="M6 9.5V20h12V9.5M10 20v-5h4v5"/>`,
  gavel: `<path ${S} d="M13.5 3.5l6 6M11 6l6 6M12.25 4.75l-4.5 4.5 6 6 4.5-4.5M9.5 13L3 19.5M4 21h9"/>`,
  bank: `<path ${S} d="M3 9.5L12 4l9 5.5zM5 10v7M9.5 10v7M14.5 10v7M19 10v7M3 20h18M4 17.5h16"/>`,
  deed: `<rect ${S} x="4" y="3" width="16" height="18" rx="2.5"/><path ${S} d="M4 8h16M8 12h8M8 15.5h8M8 19h5"/>`,
  thumb: `<path ${S} d="M7 11v9H4v-9zM7 11l4-7.5c1.4 0 2.3 1 2 2.6L12.5 10H19a1.8 1.8 0 0 1 1.8 2.1l-1.2 6.2A2 2 0 0 1 17.6 20H7"/>`,
  clock: `<circle ${S} cx="12" cy="12" r="8.5"/><path ${S} d="M12 7v5l3.5 2"/>`,
  heart: `<path ${S} d="M12 20s-7.5-4.6-7.5-10A4.2 4.2 0 0 1 12 7.4 4.2 4.2 0 0 1 19.5 10c0 5.4-7.5 10-7.5 10z"/>`,
  laugh: `<circle ${S} cx="12" cy="12" r="8.5"/><path ${S} d="M7.5 13h9a4.5 4.5 0 0 1-9 0zM8.5 9.5l1.5-1 1 1M13 9.5l1-1 1.5 1"/>`,
  oops: `<circle ${S} cx="12" cy="12" r="8.5"/><circle ${F} cx="9" cy="10" r="1.1"/><circle ${F} cx="15" cy="10" r="1.1"/><circle ${S} cx="12" cy="15.5" r="1.8"/>`,
  // the Estates tokens (the player chips): a lantern, a kite, a teapot, a sailboat, a rocket (the key is 'key')
  lantern: `<path ${S} d="M9 6.5h6M8 20h8M8.5 6.5l-.5 2.5v8.5l.5 2.5M15.5 6.5l.5 2.5v8.5l-.5 2.5M10 6.5a2 2 0 0 1 4 0"/><path ${S} d="M12 11v4"/>`,
  kite: `<path ${S} d="M12 2.5l5.5 7L12 18l-5.5-8.5zM12 2.5V18M6.5 9.5h11"/><path ${S} d="M12 18c-1 1.5 1 2-0.5 3.5"/>`,
  teapot: `<path ${S} d="M5.5 11h11a5.5 5 0 0 1-11 0zM16.5 12l3.5-3M5.5 12.5a2.2 2.2 0 1 1 0-3.5M9 8.5h4M11 6.5v2M4 20h14"/>`,
  sailboat: `<path ${S} d="M3.5 16.5h17l-2.5 4h-12zM12 16.5V3l6.5 10.5H12M10 6l-5 8.5h5"/>`,
  rocket: `<path ${S} d="M12 2.5c3 2.5 4 6 3.5 11h-7c-.5-5 .5-8.5 3.5-11zM8.5 13.5l-3 3V19l3-2M15.5 13.5l3 3V19l-3-2M10.5 17v3M13.5 17v3"/><circle ${S} cx="12" cy="9" r="1.6"/>`,
  // Kingdoms (kdgame.js): two crossed swords (attack), a city, a fort / castle (a tower with battlements), a port (an anchor),
  // a boat, a warship, a flask (research), a dashed box with a pointer (box-select troops)
  swords: `<path ${S} d="M4 4l10.5 10.5M20 4L9.5 14.5M13 16l3 3M11 16l-3 3M15.5 14.5l4 4M8.5 14.5l-4 4M17 21l4-4M7 21l-4-4"/>`,
  city: `<path ${S} d="M3 21V11l5-4 5 4v10zM13 21V6l4-3 4 3v15M2 21h20"/><path ${S} d="M7 15h2M7 18h2M16 9h2M16 13h2M16 17h2"/>`,
  fort: `<path ${S} d="M5 21V8h2.5v2h2.5V8h4v2h2.5V8H19v13zM3 21h18"/><path ${S} d="M10 21v-4a2 2 0 0 1 4 0v4"/>`,
  anchor: `<circle ${S} cx="12" cy="5" r="2"/><path ${S} d="M12 7v14M8 11h8M4.5 13.5A7.5 7.5 0 0 0 12 21a7.5 7.5 0 0 0 7.5-7.5"/>`,
  boat: `<path ${S} d="M3 15h18l-3 5H6zM12 15V3l6 9h-6"/>`,
  ship: `<path ${S} d="M2 15h20l-3 5H5zM6 15v-3h9v3M9 12V9h4v3M13 10.5h5"/>`,
  flask: `<path ${S} d="M9 3h6M10 3v6l-5.5 9.5A1.7 1.7 0 0 0 6 21h12a1.7 1.7 0 0 0 1.5-2.5L14 9V3M7.5 15h9"/>`,
  // Kingdoms' resources and building tools: a coin (gold), logs (wood), a stone block (stone), an ear of wheat (food), a
  // hammer (build), an arrow up (upgrade)
  coin: `<circle ${S} cx="12" cy="12" r="8.5"/><path ${S} d="M14.5 9a2.5 2 0 0 0-2.5-1.5c-1.6 0-2.6.9-2.6 2s1 1.6 2.6 2 2.6.9 2.6 2-1 2-2.6 2a2.6 2 0 0 1-2.6-1.5M12 6v1.5M12 16.5V18"/>`,
  wood: `<path ${S} d="M5 9h12M5 15h12"/><ellipse ${S} cx="5" cy="12" rx="2" ry="3"/><path ${S} d="M17 9a2 3 0 0 1 0 6M4 21l2-3M20 6l-3 2"/><circle ${S} cx="5" cy="12" r=".6"/>`,
  stone: `<path ${S} d="M4 17l2-7 6-3 6 2 2 7-6 3z M6 10l6 3 8 3M12 13l2 7"/>`,
  food: `<path ${S} d="M12 21V8M12 8c-2-1-2.5-3-2-5 2 .5 2.5 3 2 5zM12 8c2-1 2.5-3 2-5-2 .5-2.5 3-2 5zM12 13c-2.4-.5-3.6-2.4-3.4-4.6 2.3.2 3.5 2.2 3.4 4.6zM12 13c2.4-.5 3.6-2.4 3.4-4.6-2.3.2-3.5 2.2-3.4 4.6zM12 18c-2.4-.5-3.6-2.4-3.4-4.6 2.3.2 3.5 2.2 3.4 4.6zM12 18c2.4-.5 3.6-2.4 3.4-4.6-2.3.2-3.5 2.2-3.4 4.6z"/>`,
  hammer: `<path ${S} d="M13 4l7 7-2.5 2.5-7-7zM12 8l-8.5 8.5a1.6 1.6 0 0 0 2.3 2.3L14.3 10.3M15 5l2-2 4 4-2 2"/>`,
  up: `<path ${S} d="M12 20V5M6 11l6-6 6 6"/>`,
  select: `<path ${S} stroke-dasharray="3 2.2" d="M3 3h14v10H3z"/><path ${S} d="M12 10l2.2 10 2.4-3.6 3.6 3.6 1.6-1.6-3.6-3.6 3.6-2.4z"/>`,
  chat: `<path ${S} d="M4 5h16v11H10l-5 4v-4H4z"/>`,
  // a bell (notifications)
  bell: `<path ${S} d="M6 17V11a6 6 0 0 1 12 0v6l1.5 2h-15z"/><path ${S} d="M10 21h4"/>`,
  cart: `<path ${S} d="M3 4h2.5l2.2 10h10.1L20 7H6.4"/><circle ${S} cx="9" cy="19" r="1.4"/><circle ${S} cx="16.5" cy="19" r="1.4"/>`,
  // the bomb as it looks in the game: four blocks with a strap, the timer box on top (screen + keypad), wires
  bomb: `<rect ${L(1.6)} x="2" y="10.5" width="20" height="9.5" rx="1.2"/><path ${L(1.1)} d="M7 10.5v9.5M12 10.5v9.5M17 10.5v9.5"/>`
    + `<path ${F} d="M2 14.2h20v2.2H2z"/><rect ${F} x="10" y="4" width="10.5" height="6.5" rx=".7"/>`
    + `<path fill="#000" fill-opacity=".75" d="M11.3 5.3h5.6v1.9h-5.6zM11.4 8.3h1.4v1.1h-1.4zM13.6 8.3h1.4v1.1h-1.4zM15.8 8.3h1.4v1.1h-1.4zM18.1 5.3h1.2v4.1h-1.2z"/>`
    + `<path ${L(1.1)} d="M10 5.8c-3.4 0-4.8 1.7-4.8 4.7M10 8.2c-2 0-3 .9-3 2.3"/>`,
  blast: `<path ${S} d="M12 2.5l1.8 5.3 5-2.6-2.4 5 5.1 1.8-5.1 1.8 2.4 5-5-2.6-1.8 5.3-1.8-5.3-5 2.6 2.4-5-5.1-1.8 5.1-1.8-2.4-5 5 2.6z"/>`,
  spoon: `<ellipse ${S} cx="15.5" cy="8.5" rx="3.4" ry="4.8" transform="rotate(45 15.5 8.5)"/><path ${S} d="M12.8 11.2L4 20"/>`,
  // the defuse kit as it looks in the game: a flat case seen at an angle, tan patch on top, black strap round one end
  kit: `<path ${L(1.5)} d="M2 12l5.5-5H22l-5.5 5zM2 12h14.5v5H2zM16.5 12L22 7v5l-5.5 5"/>`
    + `<path ${F} d="M4.8 11l1.9-1.8h4.4L9.2 11z"/><path ${F} d="M11.6 12l5.5-5h2.1l-5.5 5zM11.6 12h2.1v5h-2.1z"/>`,
  map: `<path ${S} d="M3 6l6-2.5 6 2.5 6-2.5v14.5l-6 2.5-6-2.5-6 2.5z"/><path ${S} d="M9 3.5V18M15 6v14.5"/>`,
  note: `<path ${S} d="M5 3h10l4 4v14H5z"/><path ${S} d="M15 3v4h4M8 11h8M8 14.5h8M8 18h5"/>`,
  search: `<circle ${S} cx="10.5" cy="10.5" r="6"/><path ${S} d="M15 15l5.5 5.5"/>`,
  light: `<path ${S} d="M6 3h12l-2.5 6h-7z"/><path ${S} d="M8.5 9h7v12h-7z"/><path ${S} d="M12 12.5v3"/>`,
  // two people, one a step behind the other (the garage's teammate count)
  team: `<circle ${S} cx="9" cy="7" r="3"/><path ${S} d="M3 20v-1.5A5 5 0 0 1 8 13.5h2a5 5 0 0 1 5 5V20"/><path ${S} d="M15.5 4.3a3 3 0 0 1 0 5.4M17.5 13.7a5 5 0 0 1 3.5 4.8V20"/>`,
  // a cartridge fuse: a body with a band, end caps and blades (the garage's fuses)
  fuse: `<rect ${S} x="7.5" y="8" width="9" height="8" rx="1"/><path ${F} d="M4 6.5h3.5v11H4zM16.5 6.5H20v11h-3.5zM11 8h2v8h-2z"/><path ${L(2.4)} d="M1.5 12H4M20 12h2.5"/>`,
  // a fuel pump (Green Hills: the golf cart's fuel gauge)
  fuel: `<rect ${S} x="4" y="3" width="10" height="18" rx="1.5"/><path ${S} d="M6.5 6.5h5v4h-5zM14 9h2.5a1.5 1.5 0 011.5 1.5V17a1.5 1.5 0 003 0V8l-2.5-2.5M2.5 21h13"/>`,
  // a padlock, shut and open (Green Hills: lock / unlock a front door)
  lock: `<rect ${S} x="5" y="10.5" width="14" height="10" rx="1.6"/><path ${S} d="M8 10.5V7.5a4 4 0 0 1 8 0v3M12 14.5v2.5"/>`,
  unlock: `<rect ${S} x="5" y="10.5" width="14" height="10" rx="1.6"/><path ${S} d="M8 10.5V7.5a4 4 0 0 1 7.6-1.8M12 14.5v2.5"/>`,
  // an old door key (the Courtyard's keys)
  key: `<circle ${S} cx="7" cy="12" r="3.6"/><path ${S} d="M10.6 12H21.5M17.6 12v3.4M20.6 12v4"/>`,
  hand: `<path ${S} d="M8 13V6.5a1.5 1.5 0 0 1 3 0V11M11 11V4.5a1.5 1.5 0 0 1 3 0V11M14 11V6a1.5 1.5 0 0 1 3 0v6M17 12V9.5a1.5 1.5 0 0 1 3 0V14a7 7 0 0 1-7 7h-1a6 6 0 0 1-4.9-2.6l-2.8-4a1.5 1.5 0 0 1 2.4-1.8L8 14.5"/>`,
  moon: `<path ${S} d="M20 14.5A8.5 8.5 0 1 1 9.5 4a6.8 6.8 0 0 0 10.5 10.5z"/>`,
  skull: `<path ${S} d="M12 3a7 7 0 0 0-7 7c0 2.4 1.2 4.3 3 5.4V19h8v-3.6c1.8-1.1 3-3 3-5.4a7 7 0 0 0-7-7z"/><circle ${F} cx="9.3" cy="10.5" r="1.6"/><circle ${F} cx="14.7" cy="10.5" r="1.6"/><path ${S} d="M10.5 19v2M13.5 19v2"/>`,
  warn: `<path ${S} d="M12 3.5L2.5 20h19z"/><path ${S} d="M12 10v4.5M12 17.2v.3"/>`,
  // Hexlands (hxgame.js): clay bricks, a sheep (wool), a charter scroll, a road, the island of hexes (the mode), the Bandit
  brick: `<path ${S} d="M3 9h8v5H3zM13 9h8v5h-8zM7 14h10v5H7zM3 19h4M17 19h4M7 4h10v5H7z"/>`,
  sheep: `<path ${S} d="M7 16.5a3 3 0 0 1-1.4-5.6A3.2 3.2 0 0 1 10 7.6a3.3 3.3 0 0 1 5.6.9 3 3 0 0 1 2.2 5.6 3 3 0 0 1-3.3 2.4z"/><path ${S} d="M9 16.5V20M14.5 16.5V20M17.8 11.2l2.2-.7c.6 1 .4 2.3-.6 2.8"/>`,
  scroll: `<path ${S} d="M6.5 4h11a2 2 0 0 1 2 2v.5h-2M17.5 6v12a2 2 0 0 1-2 2h-11a2 2 0 0 1-2-2v-.5h11V18a2 2 0 0 0 2 2M6.5 4a2 2 0 0 0-2 2v11.5"/><path ${S} d="M8 9h6M8 12.5h6"/>`,
  road: `<path ${S} d="M8 3L4 21M16 3l4 18M12 4v3M12 10.5v3M12 17v3"/>`,
  hexes: `<path ${S} d="M7 3.5l3.5 2v4L7 11.5l-3.5-2v-4zM14 3.5l3.5 2v4l-3.5 2-3.5-2M10.5 9.5l3.5 2v4l-3.5 2-3.5-2v-4M17.5 9.5l3 1.8v4l-3.5 2-3.5-2"/>`,
  bandit: `<path ${S} d="M6 21c0-5 2.4-9 6-9s6 4 6 9zM8.5 10.5a3.5 4 0 1 1 7 0M8.5 9.5h7"/><circle ${F} cx="10.5" cy="9.6" r=".9"/><circle ${F} cx="13.5" cy="9.6" r=".9"/>`,
  swap: `<path ${S} d="M4 8h15l-3.5-3.5M20 16H5l3.5 3.5"/>`,
  reload: `<path ${S} d="M19.5 12a7.5 7.5 0 1 1-2.3-5.4"/><path ${S} d="M18 2.5V7h-4.5"/>`,
  scope: `<circle ${S} cx="12" cy="12" r="7"/><path ${S} d="M12 2v6M12 16v6M2 12h6M16 12h6"/>`,
  boost: `<path ${S} d="M4 6l6 6-6 6M12 6l6 6-6 6"/>`,
  burst: `<circle ${F} cx="5" cy="12" r="2.2"/><circle ${F} cx="12" cy="12" r="2.2"/><circle ${F} cx="19" cy="12" r="2.2"/>`,
  drop: `<path ${S} d="M12 3.5V15M7 10l5 5 5-5M5 20h14"/>`,
  jump: `<path ${S} d="M12 21V9M7 14l5-5 5 5M5 4h14"/>`,
  aim: `<circle ${S} cx="12" cy="12" r="7"/><path ${S} d="M12 2v6M12 16v6M2 12h6M16 12h6"/>`,
  run: `<circle ${S} cx="15.5" cy="4.5" r="2"/><path ${S} d="M13.6 8.6L11 14.2M13.6 8.6l3.2 3 2.7-.6M13.6 8.6L9.4 9.8l-2 3M11 14.2l3.6 2.4-1.4 4.6M11 14.2l-2.6 3.2H4.5"/>`,
  prev: `<path ${S} d="M15 4.5L7.5 12l7.5 7.5"/>`,
  next: `<path ${S} d="M9 4.5l7.5 7.5L9 19.5"/>`,
  help: `<circle ${S} cx="12" cy="12" r="9"/><path ${S} d="M9.5 9.3a2.6 2.6 0 0 1 5 .9c0 1.8-2.5 2.2-2.5 3.8"/><circle ${F} cx="12" cy="17" r="1.1"/>`,
  list: `<path ${S} d="M4 6h16M4 12h16M4 18h16"/>`,
  pause: `<path ${F} d="M6.5 4.5h4v15h-4zM13.5 4.5h4v15h-4z"/>`,
  plus: `<path ${F} d="M9 3h6v6h6v6h-6v6H9v-6H3V9h6z"/>`,
  shield: `<path ${S} d="M12 3l8 3v6c0 4.6-3.4 8-8 9-4.6-1-8-4.4-8-9V6z"/>`,
  helmet: `<path ${S} d="M3.5 16a8.5 8.5 0 0 1 17 0z"/><path ${S} d="M12 7.5v4.5M2.5 16h19v2.5h-19z"/>`,
  star: `<path ${F} d="M12 2l2.6 7.4L22 12l-7.4 2.6L12 22l-2.6-7.4L2 12l7.4-2.6z"/>`,
  // the Minigames: a floatie (a striped swim ring) and a trophy (the standings)
  ring: `<circle ${S} cx="12" cy="12" r="8.5"/><circle ${S} cx="12" cy="12" r="3.6"/><path ${L(2.4)} d="M12 3.5v4.9M12 15.6v4.9M3.5 12h4.9M15.6 12h4.9"/>`,
  // a volleyball: a ball with its curved panel seams (Volleyball: who serves)
  ball: `<circle ${S} cx="12" cy="12" r="8.5"/><path ${S} d="M12 3.5c-1.5 3.5-1.2 7 1 9.5M20.3 13.5c-3.6-.6-6.6.2-8.3 2.9M5.6 17.8c2.2-2.9 3.4-6.2 2.6-9.8"/>`,
  trophy: `<path ${S} d="M7 4h10v5a5 5 0 0 1-10 0z"/><path ${S} d="M7 6H4v1.5A3.5 3.5 0 0 0 7.5 11M17 6h3v1.5a3.5 3.5 0 0 1-3.5 3.5M12 14v3.5M8 20.5h8M9.5 17.5h5v3h-5z"/>`,
  // FPV drones: a quad seen from above, a camera, a chequered flag
  drone: `<circle ${S} cx="5.5" cy="5.5" r="3"/><circle ${S} cx="18.5" cy="5.5" r="3"/><circle ${S} cx="5.5" cy="18.5" r="3"/><circle ${S} cx="18.5" cy="18.5" r="3"/><path ${S} d="M7.6 7.6l2.4 2.4M16.4 7.6L14 10M7.6 16.4L10 14M16.4 16.4L14 14"/><rect ${S} x="9.5" y="9.5" width="5" height="5" rx="1"/>`,
  camera: `<path ${S} d="M3 7.5h4l1.6-2.5h6.8L17 7.5h4v11.5H3z"/><circle ${S} cx="12" cy="13" r="3.6"/>`,
  // Deathrun: sliding feet first (the slide button), a big push button (the Killer's trigger)
  slide: `<circle ${S} cx="17.5" cy="6" r="2"/><path ${S} d="M16 9.5l-4 4.5-6.5 1.5M12 14l3 3.5H21M3 20.5h18"/>`,
  trigger: `<path ${S} d="M4 17h16v3.5H4z"/><path ${S} d="M7 17v-2.5h10V17"/><ellipse ${F} cx="12" cy="11.5" rx="4.5" ry="2.6"/><path ${S} d="M7.5 11.5v3M16.5 11.5v3"/>`,
  flag: `<path ${S} d="M5 21V3.5"/><path ${S} d="M5 4h13.5v9H5"/><path ${F} d="M5 4h4.5v4.5H5zM14 4h4.5v4.5H14zM9.5 8.5H14V13H9.5z"/>`,
  // menus (UI revamp)
  user: `<circle ${S} cx="12" cy="8" r="4"/><path ${S} d="M4 21v-1a6 6 0 0 1 6-6h4a6 6 0 0 1 6 6v1"/>`,
  gear: `<circle ${S} cx="12" cy="12" r="3.2"/><path ${S} d="M12 2.5v2.6M12 18.9v2.6M21.5 12h-2.6M5.1 12H2.5M18.7 5.3l-1.8 1.8M7.1 16.9l-1.8 1.8M18.7 18.7l-1.8-1.8M7.1 7.1L5.3 5.3"/><circle ${S} cx="12" cy="12" r="6.6"/>`,
  signal: `<path ${S} d="M4 20v-3M9 20v-7M14 20V9M19 20V4"/>`,
  play: `<path ${F} d="M7 4.5v15l12.5-7.5z"/>`,
  palette: `<path ${S} d="M12 3a9 9 0 1 0 0 18c1.4 0 2-1 1.6-2.1-.5-1.3.3-2.4 1.7-2.4H18a3 3 0 0 0 3-3A9 9 0 0 0 12 3z"/><circle ${F} cx="7.5" cy="11" r="1.3"/><circle ${F} cx="10" cy="7" r="1.3"/><circle ${F} cx="15" cy="7.3" r="1.3"/>`,
  enter: `<path ${S} d="M14 4h4.5A1.5 1.5 0 0 1 20 5.5v13a1.5 1.5 0 0 1-1.5 1.5H14"/><path ${S} d="M3.5 12H14M10 8l4 4-4 4"/>`,
};

export function icon(name) {
  const p = PATHS[name];
  return p ? `<svg class="ico" viewBox="0 0 24 24" aria-hidden="true">${p}</svg>` : '';
}

const esc = (s) => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// plain text with [[name]] icon tokens → safe HTML
export function iconHTML(text) {
  return String(text == null ? '' : text).split(/(\[\[[a-z]+\]\])/).map(part => {
    const m = /^\[\[([a-z]+)\]\]$/.exec(part);
    return m && PATHS[m[1]] ? icon(m[1]) : esc(part);
  }).join('');
}

export function setIconText(el, text) { el.innerHTML = iconHTML(text); }

// <i data-icon="name"></i> → the icon
export function fillIcons(root = document) {
  for (const el of root.querySelectorAll('[data-icon]')) el.innerHTML = icon(el.dataset.icon);
}
