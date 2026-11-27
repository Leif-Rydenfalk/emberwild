// Biome map: a top-down render of the overworld coloured by biome, plus area shares per biome.
//   node bench/biomemap.mjs [--seed 42] [--size 16384] [--px 800] [--out map.png] [--json stats.json] [--x 0 --z 0]
// Colours follow the classic biome-map palette (names are ours). Unknown names get a hashed colour.
// Water biomes are shaded by depth, land by height, so terrain reads too. Shoreline/river lines are kept.
import fs from 'fs';
import zlib from 'zlib';

const argv = process.argv.slice(2), opt = (k, d) => { const i = argv.indexOf('--' + k); return i >= 0 ? argv[i + 1] : d; };
const seed = +opt('seed', 42), size = +opt('size', 16384), PX = +opt('px', 800), out = opt('out', 'biomemap.png'), cx0 = +opt('x', 0), cz0 = +opt('z', 0);
const { WorldGen, BIOMES, SEA } = await import('../src/worldgen.js');
const g = new WorldGen(seed);

export const MAP_COL = {
  ocean: '#000070', deep_ocean: '#000030', warm_ocean: '#0000ac', lukewarm_ocean: '#000090', deep_lukewarm_ocean: '#000040',
  cold_ocean: '#202070', deep_cold_ocean: '#202038', frozen_ocean: '#7070d6', deep_frozen_ocean: '#404090',
  river: '#0000ff', frozen_river: '#a0a0ff', beach: '#fade55', snowy_beach: '#faf0c0', stony_shore: '#a2a284',
  plains: '#8db360', sunflower_plains: '#b5db88', snowy_tundra: '#ffffff', frost_spires: '#b4dcdc', desert: '#fa9418',
  swamp: '#07f9b2', mangrove_swamp: '#67c27a', forest: '#056621', flower_forest: '#2d8e49', birch_forest: '#307444',
  old_birch_forest: '#589c6c', dark_forest: '#40511a', pine_taiga: '#0b6659', old_pine_taiga: '#596651', old_spruce_taiga: '#818e79',
  snowy_taiga: '#31554a', savanna: '#bdb25f', savanna_plateau: '#a79d64', windswept_savanna: '#e5da87', windswept_hills: '#606060',
  windswept_gravel: '#888888', windswept_forest: '#507050', rainforest: '#537b09', sparse_rainforest: '#628b17', bamboo_thicket: '#768e14',
  badlands: '#d94515', eroded_badlands: '#ff6d3d', wooded_badlands: '#b09765', meadow: '#83bb6d', cherry_grove: '#ffb7d5',
  fir_grove: '#476c56', snowy_slopes: '#c4c4c4', snowy_peaks: '#a0b0ff', jagged_peaks: '#dcdcf0', stony_peaks: '#7b8f74',
  mushroom_isles: '#ff00ff', gloamwood: '#3aa0a8', elderwood: '#2a5020', veilwood: '#9a60c0', riparian_forest: '#3c8a3c',
  oasis: '#70c050', ash_field: '#5a5450', blighted_woods: '#8a8050', meadow_default: '#83bb6d',
};
const hex = h => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
const colOf = (name) => { if (MAP_COL[name]) return hex(MAP_COL[name]); let h = 2166136261; for (const c of name) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return [h & 255, (h >> 8) & 255, (h >> 16) & 255]; };

const step = size / PX, img = Buffer.alloc(PX * PX * 3), count = new Map(), t0 = performance.now();
let land = 0;
for (let j = 0; j < PX; j++) for (let i = 0; i < PX; i++) {
  const x = Math.floor(cx0 - size / 2 + i * step), z = Math.floor(cz0 - size / 2 + j * step);
  const c = g._compute(x, z), name = BIOMES[c.biome].name;
  count.set(name, (count.get(name) || 0) + 1);
  const wet = c.water > c.h;
  if (!wet) land++;
  const k = wet ? 1 : 0.78 + Math.min(0.32, Math.max(-0.2, (c.h - SEA - 30) / 300));
  const col = colOf(name), o = (i + j * PX) * 3;
  for (let q = 0; q < 3; q++) img[o + q] = Math.max(0, Math.min(255, col[q] * k));
}
const ms = performance.now() - t0;
// png (rgb, no filter)
const raw = Buffer.alloc((PX * 3 + 1) * PX);
for (let y = 0; y < PX; y++) { raw[y * (PX * 3 + 1)] = 0; img.copy(raw, y * (PX * 3 + 1) + 1, y * PX * 3, (y + 1) * PX * 3); }
const crc = (b) => { let c = ~0; for (const v of b) { c ^= v; for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1)); } return ~c >>> 0; };
const chunk = (t, d) => { const l = Buffer.alloc(4); l.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(t), d]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([l, td, c]); };
const ih = Buffer.alloc(13); ih.writeUInt32BE(PX, 0); ih.writeUInt32BE(PX, 4); ih[8] = 8; ih[9] = 2;
fs.writeFileSync(out, Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ih), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]));
const tot = PX * PX, rows = [...count.entries()].sort((a, b) => b[1] - a[1]).map(([n, v]) => ({ biome: n, pct: +(100 * v / tot).toFixed(2) }));
console.log(`map ${out}: ${size}x${size} blocks, ${PX}px, ${rows.length} biomes, land ${(100 * land / tot).toFixed(1)}%, ${(ms / tot * 1000).toFixed(1)} us/column`);
for (const r of rows) console.log(`  ${r.biome.padEnd(22)} ${r.pct.toFixed(2).padStart(6)}%`);
if (opt('json')) fs.writeFileSync(opt('json'), JSON.stringify({ seed, size, px: PX, land: land / tot, rows }, null, 1));
