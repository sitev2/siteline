// Top-down picture of a map: ground, upper floors, walls, cover, roofs, bomb site (the radar in a game, the lobby's map cards).
import { CELL } from './world.js';

export function drawMinimap(canvas, world) {
  const size = canvas.width;
  const g = canvas.getContext('2d');
  const scale = size / Math.max(world.width, world.depth);
  const ox = (size - world.width * scale) / 2, oy = (size - world.depth * scale) / 2;
  const colors = ['rgba(230,225,210,.6)', 'rgba(160,190,130,.75)', null, 'rgba(160,130,90,.8)', 'rgba(200,120,80,.55)'];
  const cs = CELL * scale;
  for (let iz = 0; iz < world.h; iz++) for (let ix = 0; ix < world.w; ix++) {
    const col = colors[world.cellKind(ix, iz)];
    if (!col) continue;
    g.fillStyle = col;
    g.fillRect(ox + ix * cs, oy + iz * cs, cs + 0.5, cs + 0.5);
  }
  // canals
  for (const w of world.water || []) {
    g.fillStyle = 'rgba(70,140,175,.8)';
    g.fillRect(ox + w.x0 * scale, oy + w.z0 * scale, (w.x1 - w.x0) * scale, (w.z1 - w.z0) * scale);
  }
  for (const r of world.siteRects) {
    g.fillStyle = 'rgba(240,110,80,.22)';
    g.fillRect(ox + r.x0 * scale, oy + r.z0 * scale, (r.x1 - r.x0) * scale, (r.z1 - r.z0) * scale);
    g.strokeStyle = 'rgba(240,110,80,.9)'; g.lineWidth = Math.max(1, size / 200);
    g.strokeRect(ox + r.x0 * scale, oy + r.z0 * scale, (r.x1 - r.x0) * scale, (r.z1 - r.z0) * scale);
    g.font = `bold ${Math.round(size / 10)}px system-ui`;
    g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = '#fff';
    g.fillText(r.name, ox + world.sites[r.name].x * scale, oy + world.sites[r.name].z * scale);
  }
}
