// Lived-in traces (Leif's approved idea 1): the land shows who lives on it.
//   paths     grass that villagers keep walking over wears into a trodden path
//   woodpiles a village's woodpile (store pile the world made) burns down at night, much faster in snow and cold, and
//             is stacked up again by day
//   weeds     a village field with nobody left to tend it grows over
// Only what the world or the folk made is ever changed: a voxel the player placed or broke, and a pile the player has
// opened (it has a block entity), stay as they are. Nothing here costs a frame when there are no folk: paths look at
// the folk every 10 ticks, the rest rides on the random ticks and returns at once for every other block.
import { BLOCKS, BY_NAME as B } from '../blocks.js';
import { system } from '../registry.js';
import { storeOf, storeIdFor } from '../storepile.js';
import { climateAt, precipAt } from '../weather.js';
import { VS } from './index.js';

export const LIVED = {
  every: 10, wear: 24, remember: 3000,   // a cell wears through after `wear` steps onto it
  near: 48,                              // folk this close keep a pile and a field
  burn: 0.12, burnCold: 0.45, stack: 0.12, stackMax: 5, weed: 0.05,
};
const worn = new Map();                  // 'x,y,z' -> steps
const last = new WeakMap();              // folk -> the cell it last stood on
const fullAt = new Map();                // 'x,y,z' -> how high a burning woodpile stood: restacked no higher (no wood from nothing)

const folkOf = (g) => (g.entities?.list || []).filter((e) => !e.dead && (e.folk || e.def?.folk));
const folkNear = (g, x, z, r) => (g.entities?.list || []).some((e) => !e.dead && (e.folk || e.def?.folk) && Math.abs(e.pos.x - x) <= r && Math.abs(e.pos.z - z) <= r);

// one step of one walker onto the ground cell (x, y, z); true when the grass wore through
export function tread(w, claims, x, y, z) {
  if (w.get(x, y, z) !== B.grass || !claims.free(w, x, y, z)) return false;
  const above = w.get(x, y + 1, z);
  if (above !== 0 && !(BLOCKS[above]?.replaceable && !BLOCKS[above].liquid)) return false;
  const k = x + ',' + y + ',' + z, n = (worn.get(k) || 0) + 1;
  if (n < LIVED.wear) {
    worn.set(k, n);
    if (worn.size > LIVED.remember) worn.delete(worn.keys().next().value);   // the oldest trace fades
    return false;
  }
  worn.delete(k);
  if (above !== 0) { w.set(x, y + 1, z, 0); claims.mark(x, y + 1, z); }
  w.set(x, y, z, B.trodden_path); claims.mark(x, y, z);
  return true;
}

// a random tick on a village woodpile: returns its new level, or null when it is left alone
export function woodTick(g, claims, x, y, z, id, rnd = Math.random) {
  const at = storeOf(id); if (!at || at.kind !== 'woodpile' || !at.level) return null;
  if (!claims.free(g.world, x, y, z) || g.blockEntities?.has(g.beKey(x, y, z))) return null;   // the player's, or touched by them
  if (!folkNear(g, x, z, LIVED.near)) return null;
  const snow = precipAt(g, x, y + 1, z) === 'snow', cold = snow || climateAt(g, x, z).temp < -0.15;
  const night = ((g.time ?? 0) % 24000 + 24000) % 24000 >= 12000;
  let level = at.level;
  const k = x + ',' + y + ',' + z, full = Math.max(at.level, fullAt.get(k) || 0);
  if (night || snow) { if (level > 1 && rnd() < (cold ? LIVED.burnCold : LIVED.burn)) level--; }
  else if (level < Math.min(full, LIVED.stackMax) && rnd() < LIVED.stack) level++;
  if (level === at.level) return null;
  fullAt.set(k, full);
  g.world.set(x, y, z, storeIdFor('woodpile', level, at.axis)); claims.mark(x, y, z);
  return level;
}

// a random tick on a bare village field nobody tends: weeds come up (break them, till again)
export function weedTick(g, claims, x, y, z, rnd = Math.random) {
  const w = g.world;
  if (w.get(x, y + 1, z) !== 0 || B.tall_grass === undefined) return false;
  if (claims.edit(w, x, y, z) !== undefined && !claims.mine(x, y, z)) return false;   // a field the player tilled
  if (claims.edit(w, x, y + 1, z) !== undefined && !claims.mine(x, y + 1, z)) return false;
  if (rnd() >= LIVED.weed || folkNear(g, x, z, LIVED.near)) return false;
  w.set(x, y + 1, z, B.tall_grass); claims.mark(x, y + 1, z);
  return true;
}

export const livedIn = system({
  name: 'livedin',
  tick(g) {
    if (g.ticks % LIVED.every || (g.world.dim | 0) !== 0) return;
    for (const e of folkOf(g)) {
      const x = Math.floor(e.pos.x), y = Math.floor(e.pos.y - 0.5), z = Math.floor(e.pos.z), k = x + ',' + y + ',' + z;
      if (last.get(e) === k) continue;
      last.set(e, k);
      tread(g.world, VS.claims, x, y, z);
    }
  },
  randomTick(g, x, y, z, id) {
    if (BLOCKS[id].store) woodTick(g, VS.claims, x, y, z, id);
    else if (id === B.farmland || id === B.farmland_wet) weedTick(g, VS.claims, x, y, z);
    return false;   // never takes the tick from the others
  },
  save: () => ({ worn: [...worn].slice(-1000), full: [...fullAt].slice(-1000) }),
  load(o) { worn.clear(); for (const [k, n] of o?.worn || []) worn.set(k, n); fullAt.clear(); for (const [k, n] of o?.full || []) fullAt.set(k, n); },
});
