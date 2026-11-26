// Hidden magic. Every item and block carries a magic number the player never sees; individual stacks
// carry a small personal deviation; what you place around you adds up to an aura. Nothing in the UI shows
// any of it. Enchanting, books, knowledge and light/dark magic will read it later.
import { ITEMS } from './blocks.js';
import { hash3, seedFromString } from './noise.js';

// polarity: + light, - dark. Hints by material; everything else falls out of the name hash.
const HINTS = [
  [/skycrystal|azurite|sunshard|glow|lumen|dawn|quartz|gold|crystal|lamp/, 0.6, 0.5],
  [/void|obsidian|rift|ember|cinder|magma|bone|spore|ash/, 0.55, -0.6],
  [/flower|sapling|seeds|wheat|leaves|reeds|wool|apple|bread/, 0.25, 0.3],
  [/iron|stone|cobble|brick|planks|log|dirt|sand|gravel/, 0.08, 0],
  [/book|arcane|lectern|enchanted/, 0.7, 0.1],
];

export function magicOf(id) {
  const d = ITEMS[id]; if (!d) return { power: 0, polarity: 0 };
  if (d._magic) return d._magic;
  const h = seedFromString(d.name);
  let power = 0.05 + ((h >>> 3) % 1000) / 1000 * 0.25, polarity = (((h >>> 13) % 2001) - 1000) / 1000 * 0.3;
  for (const [re, p, pol] of HINTS) if (re.test(d.name)) { power = Math.max(power, p * (0.8 + ((h >>> 7) % 400) / 1000)); polarity = pol + polarity * 0.4; break; }
  return (d._magic = { power: +power.toFixed(4), polarity: +Math.max(-1, Math.min(1, polarity)).toFixed(4) });
}

// a stack is born with its own small deviation (crafting, drops, loot); stored as s.m, never displayed
export function attune(stack, x = 0, y = 0, z = 0, salt = 0) {
  if (!stack || stack.m !== undefined) return stack;
  stack.m = +((hash3(x | 0, y | 0, z | 0, (stack.id * 977 + salt + Date.now()) | 0) - 0.5) * 0.2).toFixed(4);
  return stack;
}

// aura of a place: sum of nearby placed blocks' magic, weighted by distance. Sampled rarely.
export function auraAt(world, x, y, z, r = 6) {
  let power = 0, polarity = 0;
  for (let dy = -r; dy <= r; dy += 2) for (let dz = -r; dz <= r; dz += 2) for (let dx = -r; dx <= r; dx += 2) {
    const b = world.get(x + dx, y + dy, z + dz);
    if (b <= 0) continue;
    const m = magicOf(b), w = 1 / (1 + Math.hypot(dx, dy, dz));
    power += m.power * w; polarity += m.polarity * m.power * w;
  }
  return { power: +power.toFixed(3), polarity: +(power ? polarity / power : 0).toFixed(3) };
}
