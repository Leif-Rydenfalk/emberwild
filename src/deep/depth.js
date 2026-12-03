// The descent (Leif's approved idea 9): how deep you are can be told by the light, the sound and the trade.
//   band 0 (down to y -2000)   warm lanterns, a high bell, plain barter
//   band 1 (down to y -3200)   cold cursed lamps, a lower bell, hagglers add azurite or old coins
//   band 2 (below)             red lamps, a deep bell, hagglers add sky crystals, heartstone or embersteel
// The lamps are worldgen (index.js, worlds since siteRules 4). The bell and the words come from a system that looks once
// every two seconds and only does anything below the floor of the world.
import { system } from '../registry.js';
import { SEAL_TOP } from './plan.js';

export const BANDS = [
  { to: -2000, lamp: 'lantern', bell: 18, finds: [], chance: 0, say: 'Under the floor of the world. The lamps burn warm and the bell rings high. The stairs lead back up.' },
  { to: -3200, lamp: 'cursed_lantern', bell: 10, finds: ['azurite', 'old_coin'], chance: 0.3, say: 'The lamps turn cold and the bell sinks. Traders this deep add rarer things. The stairs lead back up.' },
  { to: -Infinity, lamp: 'blood_lantern', bell: 3, finds: ['skycrystal', 'heartstone', 'embersteel_scrap'], chance: 0.5, say: 'Red lamps, a deep bell: very far down. The richest trade and the hardest folk. The stairs lead back up.' },
];
export const bandOf = (y) => y > SEAL_TOP ? -1 : BANDS.findIndex((b) => y > b.to);
// what a haggler at depth y adds to a barter (an item name, or null)
export function depthFind(y, rnd = Math.random) {
  const b = BANDS[bandOf(y)];
  return b && rnd() < b.chance ? b.finds[Math.floor(rnd() * b.finds.length)] : null;
}

let band = -1, told = new Set();
export function tickDepth(g, rnd = Math.random) {
  const p = g.player?.pos; if (!p || (g.world?.dim | 0) !== 0) return;
  const b = bandOf(p.y);
  if (b !== band) {
    band = b;
    if (b >= 0 && !told.has(b)) { told.add(b); g.ui?.toast?.(BANDS[b].say); g.audio?.note?.('bell', BANDS[b].bell); return; }
  }
  if (b >= 0 && rnd() < 0.04) g.audio?.note?.('bell', BANDS[b].bell, { x: p.x + (rnd() - 0.5) * 30, y: p.y - 4, z: p.z + (rnd() - 0.5) * 30 });
}
system({ name: 'descent', tick(g) { if (g.ticks % 40 === 7) tickDepth(g); }, load() { band = -1; told = new Set(); } });
