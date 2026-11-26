// fake worldgen harness: terrain + biomes from noise, plants every column through plantColumn
await import('../src/gameplay_blocks.js');
const F = await import('../src/flora.js');
const { Simplex, hash3 } = await import('../src/noise.js');
const { BY_NAME: B } = await import('../src/blocks.js');
export const WORLD_H = 384, SEA = 120;
export function makeWorld(seed, biomeOverride) {
  const n = new Simplex(seed), n2 = new Simplex(seed + 1);
  const BIOMES = ['forest', 'magical_forest', 'rainforest', 'pine_taiga', 'swamp', 'savanna', 'dark_forest', 'birch_forest', 'meadow', 'plains', 'desert', 'snowy_tundra'];
  function sample(x, z) {
    const h = Math.floor(SEA + 6 + n.n2(x / 90, z / 90) * 10 + n.n2(x / 25, z / 25) * 3);
    const temp = n2.n2(x / 400, z / 400), humid = n2.n2(z / 380 + 50, x / 380), magic = (n.n2(x / 300 + 9, z / 300) + 1) / 2;
    const biome = biomeOverride ? biomeOverride(x, z) : BIOMES[Math.floor((n2.n2(x / 160 + 7, z / 160 - 3) + 1) / 2 * BIOMES.length) % BIOMES.length];
    const surfaceBlock = /desert/.test(biome) ? B.sand : /snow/.test(biome) ? B.snowy_grass : B.grass;
    return { surfaceY: h, biome, climate: { temp, humid, magic }, surfaceBlock, water: h < SEA ? SEA : -1 };
  }
  function chunk(cx, cz) {
    const d = new Uint16Array(16 * 16 * WORLD_H);
    const idx = (x, y, z) => x + (z << 4) + (y << 8);
    const cols = [];
    for (let z = 0; z < 16; z++) for (let x = 0; x < 16; x++) {
      const s = sample(cx * 16 + x, cz * 16 + z); cols.push(s);
      for (let y = 0; y <= s.surfaceY; y++) d[idx(x, y, z)] = y === s.surfaceY ? s.surfaceBlock : B.dirt;
      for (let y = s.surfaceY + 1; y <= SEA; y++) d[idx(x, y, z)] = B.water;
    }
    let t0 = performance.now();
    for (let z = 0; z < 16; z++) for (let x = 0; x < 16; x++) {
      const s = cols[z * 16 + x], wx = cx * 16 + x, wz = cz * 16 + z;
      F.plantColumn({ seed, dim: 'overworld', wx, wz, lx: x, lz: z, surfaceY: s.surfaceY, surfaceBlock: s.surfaceBlock, biome: s.biome, climate: s.climate,
        set: (lx, y, lz, id) => { if (y >= 0 && y < WORLD_H) d[idx(lx, y, lz)] = id; }, get: (lx, y, lz) => y < 0 || y >= WORLD_H ? 0 : d[idx(lx, y, lz)],
        rand: k => hash3(wx, k, wz, seed), sample });
    }
    return { d, ms: performance.now() - t0 };
  }
  return { sample, chunk };
}
