// Small things the home screen needs from modes that load later (loader.js): the player's drone and Board Games settings,
// the board games' names, and whether the tutorial was done. Kept apart so that opening the menu doesn't load those modes.
// Nothing here may import anything.

// ---------- FPV drones: the player's settings (settings.drone) ----------
export const STICK_MODES = {
  mode2: { lx: 'yaw', ly: 'thr', rx: 'roll', ry: 'pitch' },
  mode1: { lx: 'yaw', ly: 'pitch', rx: 'roll', ry: 'thr' },
  mode3: { lx: 'roll', ly: 'pitch', rx: 'yaw', ry: 'thr' },
  mode4: { lx: 'roll', ly: 'thr', rx: 'yaw', ry: 'pitch' },
};
// (tilt 25° like a real FPV drone; Casual uses 60 % of it, ~15°. thrMid / thrExpo: the throttle curve; rate (°/s) / expo: Acro)
export const DRONE_DEFAULTS = {
  fly: 'easy', cam: 'fpv', tilt: 25, fov: 90, sticks: 'mode2', thrMid: 0.5, thrExpo: 0.35, rate: 600, expo: 0.55,
  axes: { lx: 'yaw', ly: 'thr', rx: 'roll', ry: 'pitch' }, inv: { lx: false, ly: false, rx: false, ry: false },
  spring: false, pad: 'pad', size: 1,
};
export function droneSettings(settings) {
  const d = settings.drone && typeof settings.drone === 'object' ? settings.drone : {};
  return { ...DRONE_DEFAULTS, ...d, axes: { ...DRONE_DEFAULTS.axes, ...(d.axes || {}) }, inv: { ...DRONE_DEFAULTS.inv, ...(d.inv || {}) } };
}
// which stick axis does what (the touch layout): { lx, ly, rx, ry } → 'thr' | 'yaw' | 'pitch' | 'roll' | 'none'
export function stickAxes(ds) { return ds.sticks === 'custom' ? ds.axes : STICK_MODES[ds.sticks] || STICK_MODES.mode2; }

// ---------- Board Games: names and the player's settings (settings.bgs) ----------
export const BG_NAMES = { chess: 'Chess', check: 'Checkers', c4: 'Connect 4', ships: 'Battleship', estates: 'Estates' };
export const BG_SETTINGS_DEFAULTS = { autoQueen: false, showLegal: true, pieces: 'classic', board: 'wood', camSens: 1 };

// ---------- the tutorial ----------
export const TUTORIAL_KEY = 'siteline-tutorial';      // '1' once the tutorial was finished or skipped on this device
export function tutorialDone() { try { return localStorage.getItem(TUTORIAL_KEY) === '1'; } catch (e) { return false; } }
