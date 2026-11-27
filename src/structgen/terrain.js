// Terrain views for structgen. A plan reads the land only through this small interface, so it can run
// against the real WorldGen or against a synthetic heightmap in tests and renders.
//   ground(x, z) -> y of the top solid block;  water(x, z) -> water surface y or -1;  biome(x, z) -> name
import { hash3 } from '../noise.js';

export function worldTerrain(gen) {
  return {
    ground: (x, z) => gen.col(x, z).h,
    water: (x, z) => { const c = gen.col(x, z); return c.water > c.h ? c.water : -1; },
    biome: (x, z) => gen.biomes[gen.col(x, z).biome].name,
    gen,   // the world (its 2D plan: town.js reads the plan's castle placement)
  };
}
// smooth value noise for synthetic land
function vn(x, z, s, seed) {
  const xi = Math.floor(x / s), zi = Math.floor(z / s), fx = x / s - xi, fz = z / s - zi;
  const sm = t => t * t * (3 - 2 * t), u = sm(fx), v = sm(fz);
  const a = hash3(xi, 0, zi, seed), b = hash3(xi + 1, 0, zi, seed), c = hash3(xi, 0, zi + 1, seed), d = hash3(xi + 1, 0, zi + 1, seed);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
// rolling synthetic land: base y, amplitude, optional hill {x, z, r, h}
export function fakeTerrain(o = {}) {
  const base = o.base ?? 140, amp = o.amp ?? 6, seed = o.seed ?? 1, hill = o.hill, biome = o.biome || 'plains';
  const cache = new Map();
  const ground = (x, z) => {
    const k = x * 65536 + z; let v = cache.get(k); if (v !== undefined) return v;
    let h = base + (vn(x, z, 48, seed) - 0.5) * 2 * amp + (vn(x, z, 13, seed + 1) - 0.5) * amp * 0.4;
    if (hill) { const d = Math.hypot(x - hill.x, z - hill.z) / hill.r; h += hill.h * Math.exp(-d * d * 1.6); }
    v = Math.floor(h); if (cache.size > 400000) cache.clear(); cache.set(k, v); return v;
  };
  return { ground, water: () => -1, biome: () => biome };
}
