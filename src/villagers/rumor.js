// Beacons of rumour (Leif's approved idea 6): your deeds travel the roads (realm/standing.js sends word from place to
// place); a village that has heard well of you lights a lantern on a post by its bell. One look every five seconds at
// the settlements near you; one lantern a village, on free natural ground only, never on anything you built.
import { BLOCKS, BY_NAME as B } from '../blocks.js';
import { system } from '../registry.js';
import { bucket, keyOf, pkeyOf, ST } from '../realm/standing.js';
import { VS } from './index.js';

export const RUMOR = { every: 100, near: 72, known: 0.15 };
// has this place heard well of the player?
export function heardWell(g, sid) {
  const rec = bucket(g, pkeyOf(g)).recs[keyOf(g, 's:' + sid)];
  return !!rec && rec.k >= RUMOR.known && rec.r > ST.stranger.r;
}
const natural = (id) => /^(grass|dirt|coarse_dirt|snowy_grass|podzol|sand|gravel|trodden_path)$/.test(BLOCKS[id]?.name || '');
// a free spot beside the bell: natural ground with three clear blocks over it
export function lanternSpot(w, claims, [bx, by, bz]) {
  for (const [dx, dz] of [[2, 0], [0, 2], [-2, 0], [0, -2], [2, 2], [-2, -2], [2, -2], [-2, 2]]) {
    const x = bx + dx, z = bz + dz;
    for (let y = by + 2; y >= by - 3; y--) {
      if (!natural(w.get(x, y, z))) continue;
      const clear = [1, 2, 3].every((h) => { const id = w.get(x, y + h, z); return (id === 0 || (id > 0 && BLOCKS[id]?.replaceable && !BLOCKS[id].liquid)) && claims.free(w, x, y + h, z); });
      if (clear) return [x, y, z];
      break;
    }
  }
  return null;
}
export function raiseLantern(w, claims, bell) {
  const at = lanternSpot(w, claims, bell); if (!at) return null;
  const [x, y, z] = at, parts = [B.oak_fence, B.oak_fence, B.old_lantern ?? B.lantern];
  parts.forEach((id, i) => { w.set(x, y + 1 + i, z, id); claims.mark(x, y + 1 + i, z); });
  return [x, y + 3, z];
}
export function tickRumor(g, claims = VS.claims) {
  const p = g.player?.pos; if (!p || (g.world.dim | 0) !== 0) return;
  for (const s of Object.values(g.folk?.state?.settlements || {})) {
    if (!s.bell || !s.vx || s.vx.lantern || s.dormant) continue;
    if (Math.hypot(s.bell[0] - p.x, s.bell[2] - p.z) > RUMOR.near || g.world.get(...s.bell) < 0 || !heardWell(g, s.id)) continue;
    const at = raiseLantern(g.world, claims, s.bell); if (!at) continue;
    s.vx.lantern = at;
    g.particles?.glints?.(at[0] + 0.5, at[1] + 0.5, at[2] + 0.5, 0xffc860, 12, 0.6);
    g.ui?.toast?.('They have heard of you here: a lantern is lit by the bell.');
    g.events?.emit?.('folk', 'lantern', s.id);
  }
}
export const rumorSystem = system({ name: 'rumour_lanterns', tick(g) { if (g.ticks % RUMOR.every === 0) tickRumor(g); } });
