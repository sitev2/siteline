// Soft reflections for metal. A metal material (metalness ≥ ~0.3) gets almost all of its look from what it
// reflects: with nothing to reflect it renders nearly black, whatever its colour (saws, spikes, gold
// kings, gun barrels…). skyEnv() bakes a tiny sky-and-sun scene once into a reflection texture.
// game.js and drone.js put it on the whole scene; the modes with their own look (Deathrun, Board Games,
// Estates) only give it to their metal materials with metalEnv(), so nothing else there gets brighter.
import * as THREE from 'three';

export function skyEnv(renderer, { night = false, top, mid, low, sun } = {}) {
  const pm = new THREE.PMREMGenerator(renderer);
  const envScene = new THREE.Scene();
  const geo = new THREE.SphereGeometry(10, 24, 12);
  const T = new THREE.Color(top || (night ? '#1a2238' : '#d6e6ff')), M = new THREE.Color(mid || (night ? '#2a2a30' : '#b8a888')), L = new THREE.Color(low || (night ? '#0c0c10' : '#4a3e30'));
  const cols = [];
  for (let i = 0; i < geo.attributes.position.count; i++) {
    const y = geo.attributes.position.getY(i) / 10;
    const c = y > 0 ? M.clone().lerp(T, y) : M.clone().lerp(L, -y);
    cols.push(c.r, c.g, c.b);
  }
  geo.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
  envScene.add(new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide })));
  const sunPanel = new THREE.Mesh(new THREE.PlaneGeometry(4, 4), new THREE.MeshBasicMaterial({ color: sun || (night ? '#6a7fb0' : '#fff6e0'), side: THREE.DoubleSide }));
  sunPanel.position.set(4, 7, 3); sunPanel.lookAt(0, 0, 0);
  envScene.add(sunPanel);
  const tex = pm.fromScene(envScene, 0.04).texture;
  pm.dispose();
  geo.dispose();
  return tex;
}

// A phone or iPad may take the whole 3D picture away while you are in another app, and give it back empty. three.js then
// sends everything again by itself, except what was drawn only once at the start (a reflection, the Poolrooms' sunlight):
// whenBack(renderer, draw) draws that again.
export const whenBack = (renderer, draw) => renderer.domElement.addEventListener('webglcontextrestored', draw);
// skyEnv for the whole game: put(texture) now, and again with a new one each time the picture comes back
export function keptEnv(renderer, opts, put) {
  let tex = null;
  const draw = () => { if (tex) { tex.userData.gone = true; tex.dispose(); } put(tex = skyEnv(renderer, opts)); };
  draw();
  whenBack(renderer, draw);
}

// Give every metal Standard material in `root` that has no reflections of its own the texture `env`
// (cheap: run it after building, and now and then for pieces made later). Returns how many it changed.
export function metalEnv(root, env, min = 0.3, intensity = 1) {
  if (!root || !env) return 0;
  let n = 0;
  root.traverse(o => {
    const list = Array.isArray(o.material) ? o.material : o.material ? [o.material] : [];
    for (const m of list) {
      if (m.envMap && m.envMap.userData.gone) { m.envMap = env; n++; continue; }      // (the one before the picture was taken away)
      if (!m.isMeshStandardMaterial || m.envMap || m.metalness < min || m.userData.noEnv) continue;
      m.envMap = env; m.envMapIntensity = intensity; m.needsUpdate = true; n++;
    }
  });
  return n;
}
