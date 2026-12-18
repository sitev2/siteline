// Network + game tuning. Edit freely.

const params = new URLSearchParams(typeof location !== 'undefined' ? location.search : '');

// PeerJS signalling server. null = the free public PeerJS cloud server.
// To use your own (e.g. `npx peerjs --port 9000`), set it here or pass
// ?peerhost=example.com&peerport=443&peerpath=/&peersecure=1 in the URL.
let peerServer = null;
if (params.get('peerhost')) {
  peerServer = {
    host: params.get('peerhost'),
    port: Number(params.get('peerport') || 443),
    path: params.get('peerpath') || '/',
    secure: params.get('peersecure') !== '0',
  };
}

export const CONFIG = {
  peerPrefix: 'siteline-v1-',
  peerServer,
  // STUN finds a direct route between players (direct rooms: practice invites, or a
  // room made when no game server answers). There is no relay any more (the owner
  // removed Metered): online games go through the game servers below.
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
  ],
  // Your own game servers (see the server folder), best first. Hosting uses the
  // first one that answers; if none does, it makes a direct (peer-to-peer) room.
  // Paste each address with wss:// in front, e.g.
  //   { name: 'Home', url: 'wss://gamebox.tail1234.ts.net' },
  //   { name: 'Render', url: 'wss://siteline-server.onrender.com' },
  servers: [
    // HOME PC first. TODO (owner): put your home server's address between the quotes, with wss://
    // in front, e.g. 'wss://yourpc.tail1234.ts.net' (the "Game link" the server install prints, or
    // run `tailscale funnel status` on the home PC). While it is empty it is skipped on purpose,
    // so the game just uses Render.
    { name: 'Home', url: '' },
    // Backup: free Render sleeps, so the first player may wait up to 90 s for it to wake.
    { name: 'Render', url: 'wss://siteline-server.onrender.com' },
  ],
  // Test one server on its own with ?server=wss://... in the page address
  // (then only that server is used).
  serverUrl: params.get('server') || '',

  // Player accounts (optional, free): create a Supabase project, then paste its Project URL
  // and its publishable key (sb_publishable_…) or legacy anon key (eyJ…) here — step-by-step
  // in SUPABASE.md. Leave both empty for guest-only play.
  supabaseUrl: 'https://jignmwagssltldjbswgq.supabase.co',
  supabaseAnonKey: 'sb_publishable_rJbvid44mJsPkGubIZZYBg_o6pGas39',
  maxPlayers: 4,     // wingman: 2 v 2 (deathmatch and the Backrooms take more: RULES.dm / RULES.br, Server.roomMax())
  debug: params.has('debug'),
};

export const RULES = {
  freezeTime: 6,     // seconds you can't move at round start
  buyTime: 20,       // seconds from round start (freeze time included) the buy menu stays open
  roundTime: 115,    // 1:55 to plant before the defenders win
  bombTime: 40,      // seconds from plant to explosion
  plantTime: 3.2,
  defuseTime: 10,    // without a kit
  defuseKitTime: 5,  // with a defuse kit
  endTime: 6,        // pause between rounds
  winRounds: 9,      // 2v2 wingman: first to 9 rounds wins
  halftimeAfter: 8,  // teams switch sides after this many rounds
  maxRounds: 16,     // 8–8 after 16 rounds is a draw
  teamSize: 2,       // players per team
  friendlyFire: 1 / 3, // teammates take a third of normal damage
  // bomb blast: certain death within lethalRadius, fading to nothing at maxRadius (metres of path,
  // walls block it and it bends round corners); armour halves it
  blastLethal: 14.3,
  blastMax: 44.2,
  blastArmor: 0.5,
  // deathmatch: free-for-all for 2–8 players, first to killLimit or timeLimit seconds
  dm: { killLimit: 30, timeLimit: 600, respawn: 1, minPlayers: 2, maxPlayers: 8 },
  // the Backrooms online: 2–6 players together (alone it is played from Practice)
  br: { minPlayers: 2, maxPlayers: 6 },
  // the Minigames online: 2–6 players (alone, from Practice with bots)
  mg: { minPlayers: 2, maxPlayers: 6 },
  // FPV drones online: 1–6 pilots (free flight or a race; dronehost.js)
  fpv: { minPlayers: 1, maxPlayers: 6 },
  // Laser drones online: 2–6 pilots (alone, from Practice against bots). Its round rules are LZ in laserhost.js
  lz: { minPlayers: 2, maxPlayers: 6 },
  // Carts vs Drones online: 2–8 players in two teams of up to 4 (alone, from Practice against a bot team). Its round
  // rules (2:30 rounds, half time, blasts) are CD in cdhost.js
  cd: { minPlayers: 2, maxPlayers: 8, teamSize: 4 },
  // Deathrun online: 2–6 players, one of them the Killer each round (alone, from Practice against the bot Killer).
  // The round rules (2:30 rounds, the countdown, points) are DR in drhost.js; the traps' timings are in drtraps.js
  dr: { minPlayers: 2, maxPlayers: 7 },
  // Kingdoms online (public): 2–8 players, free-for-all, no bots online (alone, from Practice).
  // No time limit, last castle standing; its rules are KD in kdhost.js
  kd: { minPlayers: 2, maxPlayers: 8 },
  // Board Games (bghost.js): 2–6 people in the room; the first in join order take the game's seats, the rest watch
  bg: { minPlayers: 2, maxPlayers: 6 },
  // Estates (eshost.js): 2–6 players online, no bots online (alone, from Practice against 1–5 bots)
  es: { minPlayers: 2, maxPlayers: 6 },
  hx: { minPlayers: 2, maxPlayers: 6 },     // Hexlands (hxhost.js): 2–4 the island, 5–6 the big island with a builders' round
  // Blend In (hdhost.js): 2–8 players online, one hunter a round (everyone takes turns), the rest hide among the NPCs.
  // No bots online (alone, from Practice: bots hunt and hide). Its round rules are HD in hdlogic.js
  hd: { minPlayers: 2, maxPlayers: 8 },
};
