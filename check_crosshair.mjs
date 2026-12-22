// node check_crosshair.mjs — the crosshair at every display scaling (laptops: 125 / 150 / 175 %) and browser zoom, on a
// pretend canvas that starts 300 x 150 like a real one: square, in the middle, four equal arms, whole pixels only.
import { drawCrosshair, crosshairEdge, crosshairScale, DEFAULT_CROSSHAIR } from './crosshair.js';

let bad = 0, n = 0;
const ok = (cond, msg) => { n++; if (!cond) { bad++; if (bad <= 20) console.log('FAIL', msg); } };
const pretend = (css) => {
  const rects = [], g = { setTransform() {}, clearRect() { rects.length = 0; }, fillRect(x, y, w, h) { rects.push({ x, y, w, h, c: g.fillStyle }); } };
  return { width: 300, height: 150, clientWidth: css, getContext: () => g, rects };
};
globalThis.window = { devicePixelRatio: 1 };

const styles = [{}, { thickness: 1 }, { thickness: 3, gap: 0 }, { gap: -5, length: 12 }, { length: 0, dot: true }, { length: 30, thickness: 8, gap: 20, dot: true }, { outline: false, dynamic: false }];
for (const dpr of [0.5, 0.67, 0.75, 0.8, 0.9, 1, 1.1, 1.25, 4 / 3, 1.5, 1.75, 1.875, 2, 2.25, 2.5, 3, 3.5]) {
  window.devicePixelRatio = dpr;
  for (const st of styles) for (const spread of [0, 7, 60]) {
    const cfg = { ...DEFAULT_CROSSHAIR, ...st }, cv = pretend(200), tag = `${Math.round(dpr * 100)} % ${JSON.stringify(st)} spread ${spread}`;
    drawCrosshair(cv, cfg, spread);
    const N = Math.round(200 * dpr), k = (st.length === 0 ? 0 : 4) + (cfg.dot ? 1 : 0);
    ok(cv.width === N && cv.height === N, `${tag}: canvas ${cv.width} x ${cv.height}, should be ${N} x ${N}`);
    ok(cv.rects.length === k * (cfg.outline ? 2 : 1), `${tag}: ${cv.rects.length} pieces`);
    ok(cv.rects.every(r => [r.x, r.y, r.w, r.h].every(Number.isInteger)), `${tag}: between two pixels`);
    const fg = cv.rects.slice(-k);
    if (k >= 4) {
      const [top, bottom, left, right] = fg, mx = top.x + top.w / 2, my = left.y + left.h / 2;
      ok(Math.abs(mx - N / 2) <= 0.5 && Math.abs(my - N / 2) <= 0.5, `${tag}: middle at ${mx}, ${my} of ${N}`);
      ok(top.w === left.h && top.h === bottom.h && top.h === left.w && left.w === right.w, `${tag}: arms not equal`);
      ok(my - (top.y + top.h) === bottom.y - my && mx - (left.x + left.w) === right.x - mx && my - (top.y + top.h) === mx - (left.x + left.w), `${tag}: gaps not equal`);
    }
  }
  // on the page: on a whole screen pixel, at most one screen pixel from the middle; "follow recoil" moves it as asked
  for (const size of [1366, 1365, 1097, 1092.8, 853.3333, 585, 584.6667]) for (const shift of [0, 13.37, -80.2]) {
    const s = crosshairScale(), N = Math.round(200 * s), e = crosshairEdge(size, N, s, shift);
    ok(Math.abs(e * s - Math.round(e * s)) < 1e-6, `${dpr} ${size}: edge between two pixels`);
    ok(Math.abs((e + N / s / 2) - (size / 2 + shift)) * s <= 0.5 + 1e-6, `${dpr} ${size} ${shift}: off the middle`);
  }
}
console.log(bad ? `${bad} of ${n} checks failed` : `All ${n} checks passed`);
process.exit(bad ? 1 : 0);
