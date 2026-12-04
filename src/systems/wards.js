// Soul-Candle & Threshold Wards (dark fantasy magic; docs/DARK-FANTASY-IDEAS-2026-12-05.md 7.3).
// Placing Skull Candles, Soul Lanterns, Soul Torches, Soul Campfires, or Funeral Bells by a doorway or hearth
// creates a tangible, wordless threshold ward: ghosts and minor undead (never elites or bosses) hesitate when
// stepping near them, taking a brief slowness chill and a gentle pushback, while a player carrying the 'ward'
// blessing (from Pilgrim's Ash or Grave Offerings) carries a faint personal ward against ghosts and minor undead.
// Runs once per second (20 ticks), checking only nearby non-boss undead/ghosts within 18 blocks of the player.
import { system } from '../registry.js';
import { BY_NAME as B } from '../blocks.js';

export const WARD_CFG = {
  every: 20,
  playerScanR: 18,
  blockR: 3,
  personalR: 4,
  slowTicks: 35,
  push: 0.035,
};

const WARD_NAMES = ['skull_candle', 'soul_lantern', 'soul_torch', 'soul_campfire', 'funeral_bell'];
let wardIds = null;
export function wardBlockIds() {
  if (wardIds) return wardIds;
  wardIds = new Set();
  for (const n of WARD_NAMES) if (B[n] > 0) wardIds.add(B[n]);
  return wardIds;
}

// is mob `e` susceptible to threshold wards? (ghosts, minor undead, redmaw; never bosses or elites)
export function isWardable(e) {
  if (!e || e.dead || !e.pos || !e.def?.hostile) return false;
  if (e.def.boss || e.elite) return false;
  return !!(e.def.undead || e.type === 'ghost' || e.type === 'redmaw');
}

// find the nearest ward block within WARD_CFG.blockR horizontally around (x, y, z) -> [wx, wy, wz, id] or null
export function wardNear(w, x, y, z, r = WARD_CFG.blockR) {
  if (!w?.get) return null;
  const ids = wardBlockIds();
  if (!ids.size) return null;
  const bx = Math.floor(x), by = Math.floor(y), bz = Math.floor(z);
  let best = null, bestD = 1e9;
  for (let dy = -1; dy <= 2; dy++) {
    for (let dx = -r; dx <= r; dx++) {
      for (let dz = -r; dz <= r; dz++) {
        const d2 = dx * dx + dz * dz;
        if (d2 > r * r) continue;
        const id = w.get(bx + dx, by + dy, bz + dz);
        if (!ids.has(id)) continue;
        const dist = d2 + dy * dy;
        if (dist < bestD) { bestD = dist; best = [bx + dx + 0.5, by + dy + 0.5, bz + dz + 0.5, id]; }
      }
    }
  }
  return best;
}

function repel(g, e, ox, oy, oz, color) {
  e.fx?.add?.('slow', 1, WARD_CFG.slowTicks);
  const dx = e.pos.x - ox, dz = e.pos.z - oz, d = Math.hypot(dx, dz) || 1;
  if (e.vel) {
    e.vel.x += (dx / d) * WARD_CFG.push;
    e.vel.z += (dz / d) * WARD_CFG.push;
  }
  g.particles?.glints?.(ox, oy + 0.4, oz, color, 2, 0.25);
  g.events?.emit?.('ward', { mob: e.type, x: ox, y: oy, z: oz });
}

export function tickWards(g) {
  const p = g?.player, w = g?.world, list = g?.entities?.list;
  if (!p?.pos || !w || !list?.length) return 0;
  const hasPersonalWard = (p.fx?.level?.('ward') || 0) > 0;
  let warded = 0;
  for (const e of list) {
    if (!isWardable(e)) continue;
    const pd = Math.hypot(e.pos.x - p.pos.x, e.pos.y - p.pos.y, e.pos.z - p.pos.z);
    if (pd > WARD_CFG.playerScanR) continue;
    const blk = wardNear(w, e.pos.x, e.pos.y, e.pos.z);
    if (blk) {
      repel(g, e, blk[0], blk[1], blk[2], blk[3] === B.skull_candle ? 0xffe090 : 0x70d8f0);
      warded++;
      continue;
    }
    if (hasPersonalWard && pd <= WARD_CFG.personalR) {
      repel(g, e, p.pos.x, p.pos.y + 1, p.pos.z, 0xffe4a0);
      warded++;
    }
  }
  return warded;
}

export const wards = system({
  name: 'wards',
  tick(g) { if (g.ticks % WARD_CFG.every === 9) tickWards(g); },
});
