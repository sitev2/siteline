// The snow showers on the winter maps (snowfall.js, weather() in mapfx.js): `node check_snow.mjs` (~1 s, no graphics).
// - when it snows: now and then, not all the time; the same for everybody at the same moment; nothing ever jumps
// - what it does to the light: nobody gets harder to see (thin haze, nothing in the shade gets darker), and all of it goes again
// How the flakes look and where they fall is checked in a browser: `node check_page.mjs snow`.
import { register } from 'node:module';
const lib = new URL('./three.module.js', import.meta.url).href;
register('data:text/javascript,' + encodeURIComponent(`export async function resolve(s, c, n) { return s === 'three' ? { url: ${JSON.stringify(lib)}, shortCircuit: true } : n(s, c); }`));
const THREE = await import('three'), { SHOWER, Snowfall, plainShade, shower, snowWeather } = await import('./snowfall.js'), { weather } = await import('./mapfx.js');

let bad = 0;
const ok = (c, text) => { if (!c) bad++; console.log(`${c ? ' ok ' : 'FAIL'} ${text}`); };
const DAY = Date.UTC(2026, 11, 25);

// ---------- when ----------
{
  const N = 5000, k0 = Math.floor(DAY / 1000 / SHOWER.every), len = [], gap = [], hard = [];
  for (let k = k0; k < k0 + N; k++) { const a = shower(k), b = shower(k + 1); len.push(a.to - a.from); gap.push(b.from - a.to); hard.push(a.strong); }
  const lo = (a) => Math.min(...a), hi = (a) => Math.max(...a), r = (v) => Math.round(v), mean = (a) => a.reduce((s, v) => s + v, 0) / a.length;
  ok(lo(len) >= 60 && hi(len) <= 120, `a shower takes one to two minutes (${r(lo(len))} … ${r(hi(len))} s)`);
  ok(lo(gap) >= 90 && hi(gap) <= 270, `then it is dry for two to four minutes (${r(lo(gap))} … ${r(hi(gap))} s)`);
  ok(lo(hard) >= 0.5 && hi(hard) <= 1 && hi(hard) - lo(hard) > 0.4, `some are lighter, some harder (${lo(hard).toFixed(2)} … ${hi(hard).toFixed(2)})`);
  const share = mean(len) / SHOWER.every;
  ok(share > 0.2 && share < 0.4, `it snows ${r(share * 100)} % of the time`);
  // every match gets to see one: rounds last up to two minutes, a match many
  let step = 0, stepLay = 0, out = false, white = 0, dry = 0, last = snowWeather(DAY);
  for (let ms = DAY + 100; ms < DAY + 6 * 3600e3; ms += 100) {
    const w = snowWeather(ms);
    step = Math.max(step, Math.abs(w.fall - last.fall)); stepLay = Math.max(stepLay, Math.abs(w.lay - last.lay));
    if (!(w.fall >= 0 && w.fall <= 1 && w.lay >= 0 && w.lay <= 1 && Math.hypot(...w.wind) < 2)) out = true;
    if (w.fall === 0 && w.lay > 0.3) white++; if (w.fall === 0 && w.lay < 0.01) dry++;
    last = w;
  }
  ok(!out, 'never less than none or more than full, and only a light wind');
  ok(step < 0.02 && stepLay < 0.02, `it comes and goes slowly (at most ${(step * 1000).toFixed(0)} and ${(stepLay * 1000).toFixed(0)} thousandths in a tenth of a second)`);
  ok(white > 0 && dry > 0, `fresh snow stays a while after a shower (${r(white / 600)} of 360 minutes), then it has melted (${r(dry / 600)})`);
  const a = JSON.stringify(snowWeather(DAY + 12345678)); snowWeather(DAY); ok(a === JSON.stringify(snowWeather(DAY + 12345678)), 'the same moment is the same weather on every screen');
}

// ---------- the light ----------
// how much of somebody's contrast against what is behind them is left at 45 m, further than anybody sees on Frostline
const clear = (fog) => 1 - Math.max(0, Math.min(1, (45 - fog.near) / (fog.far - fog.near)));
const lum = (v) => 0.2126 * (v.x ?? v.r) + 0.7152 * (v.y ?? v.g) + 0.0722 * (v.z ?? v.b);
{
  const u = (value) => ({ value }), C = (c) => new THREE.Color(c);
  const U = { uFresh: u(0), uSkyE: u(new THREE.Vector3(0.8, 0.85, 0.9)), uSkyTop: u(C('#8fb5dc')), uSkyHor: u(C('#dfe9f2')), uHaze: u(C('#e6edf4')), uClouds: u(0.46), uBounce: u(1.5) };
  const sun = { intensity: 2.2 }, hemi = { intensity: 1 }, snow = { fog: new THREE.Fog('#e3e9ef', 35, 140), shade: weather(U, sun, hemi, false, new THREE.Group()) };
  const now = () => JSON.stringify([U, sun, hemi, snow.fog]), before = now(), c0 = clear(snow.fog), sky0 = lum(U.uSkyE.value);
  snow.shade(0, 0); ok(now() === before, 'Frostline: between the showers everything is as it was');
  snow.shade(1, 1);
  ok(clear(snow.fog) > c0 - 0.08, `Frostline: hardly any haze even in the hardest shower (at 45 m ${Math.round(clear(snow.fog) * 100)} % clear, ${Math.round(c0 * 100)} % when dry)`);
  ok(lum(U.uSkyE.value) > sky0, 'Frostline: nothing in the shade gets darker');
  ok(sun.intensity < 1.3 && sun.intensity > 0.8, `Frostline: the sun is softer, and still there (${sun.intensity.toFixed(2)} of 2.2)`);
  snow.shade(0, 0); ok(now() === before, 'Frostline: and afterwards all of that has gone again');
  // at night nothing about the light changes: only what is lit can be seen, as always
  const N = { uFresh: u(0), uSkyE: u(new THREE.Vector3(0.03, 0.04, 0.08)), uSkyTop: u(C('#02040a')), uSkyHor: u(C('#141c2c')), uHaze: u(C('#141c2c')), uClouds: u(0), uBounce: u(1.5) };
  const dark = { fog: new THREE.Fog('#070a12', 6, 70), shade: weather(N, sun, hemi, true, new THREE.Group()) }, all = () => JSON.stringify([{ ...N, uFresh: 0 }, sun, hemi, dark.fog]), n0 = all();
  dark.shade(1, 1); ok(all() === n0, 'at night a shower changes neither the light nor how far you see');
}
{
  const sky = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial()), sun = { intensity: 2 }, hemi = { intensity: 1 }, fog = new THREE.Fog('#dfe9f1', 56, 160);
  const shade = plainShade({ fog, sun, hemi, sky }), before = JSON.stringify([fog, sun, hemi]), c0 = clear(fog);
  shade(1); ok(clear(fog) > c0 - 0.08 && hemi.intensity > 1 && sun.intensity >= 1, 'Winter Fair and Frozen Peak: a softer sun, more light from the sky, hardly any haze');
  shade(0); ok(JSON.stringify([fog, sun, hemi]) === before, 'Winter Fair and Frozen Peak: and all of it goes again');
}

// ---------- the flakes, as far as that goes without a graphics chip ----------
{
  const renderer = { domElement: { addEventListener() {} }, shadowMap: {}, getRenderTarget: () => null, setRenderTarget() {}, clear() {}, render() {} };
  const light = { amb: [1, 1, 1], sun: [0, 0, 0], sunDir: new THREE.Vector3(0, 1, 0) }, box = { x0: 0, z0: 0, x1: 60, z1: 56, top: 40 }, make = (o) => new Snowfall(renderer, new THREE.Group(), box, { light, ...o });
  const day = make({ many: true }), fair = make({ many: true, base: 0.22 }), phone = make({});
  let most = 0, none = 0, few = 1e9, t = DAY;
  for (let i = 0; i < 60 * 20; i++, t += 1000) { day.update(0.016, t); fair.update(0.016, t); most = Math.max(most, day.geo.instanceCount); if (!day.mesh.visible) none++; few = Math.min(few, fair.geo.instanceCount); }
  ok(most > 5000 && most <= day.n && none > 300, `Frostline: up to ${most} flakes, and none at all for ${Math.round(none / 60)} of 20 minutes`);
  ok(few > 500 && few < day.n * 0.2, `Winter Fair and Frozen Peak: always a few (${few})`);
  ok(phone.n < day.n / 2, `phones draw fewer (${phone.n} instead of ${day.n})`);
  // a replay that stands still: so does the snow
  const at = () => JSON.stringify([day.U.uFallen.value, day.U.uDrift.value, day.U.uTime.value]), still = at(); day.update(0, t); ok(at() === still, 'while time stands still in a replay, the snow hangs in the air');
}
console.log(bad ? `${bad} FAILED` : 'all fine');
process.exit(bad ? 1 : 0);
