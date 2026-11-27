// Scenes for the home aura tests (test/aura.test.mjs): a flat world and builds placed with world.set.
import '../src/gameplay_blocks.js';
import '../src/recipes.js';
import '../src/flora.js';
import { BY_NAME as B } from '../src/blocks.js';
import { FLOWERS } from '../src/flora.js';
import { FakeWorld } from './fakeworld.mjs';

export const G0 = 64;   // ground height (grass at G0, dirt below)
export function flatWorld() { return new FakeWorld({ fill: (x, y) => (y < G0 - 3 ? B.stone : y < G0 ? B.dirt : y === G0 ? B.grass : 0) }); }
// a 7x7 (inside 5x5) room at (cx, cz): walls of `wall`, floor `floor`, roof, a door gap on +z; returns the inside centre
export function room(w, cx, cz, { wall = B.oak_planks, floor = B.oak_planks, roof = B.oak_planks, h = 4, door = true } = {}) {
  const y0 = G0;
  for (let x = cx - 3; x <= cx + 3; x++) for (let z = cz - 3; z <= cz + 3; z++) {
    w.set(x, y0, z, floor);
    w.set(x, y0 + h + 1, z, roof);
    const edge = Math.abs(x - cx) === 3 || Math.abs(z - cz) === 3;
    for (let y = y0 + 1; y <= y0 + h; y++) w.set(x, y, z, edge ? wall : 0);
  }
  if (door && B.oak_door_000 !== undefined) { w.set(cx, y0 + 1, cz + 3, B.oak_door_000); w.set(cx, y0 + 2, cz + 3, B.oak_door_001 ?? B.oak_door_000); }
  return [cx, y0 + 1, cz];
}
// furnish: a cozy lit library-home (bed, books, candles, wool, a campfire-like hearth light, flowers in pots)
export function cozy(w, cx, cz) {
  const y = G0 + 1;
  for (const [dx, dz] of [[-2, -2], [-1, -2], [0, -2], [1, -2], [2, -2]]) { w.set(cx + dx, y, cz + dz, B.bookshelf); w.set(cx + dx, y + 1, cz + dz, B.bookshelf); }
  w.set(cx - 2, y, cz + 1, B.bed); w.set(cx - 2, y, cz + 2, B.bed);
  w.set(cx + 2, y, cz + 2, B.candle); w.set(cx + 2, y, cz - 1, B.candle); w.set(cx - 2, y, cz - 1, B.candle);
  w.set(cx + 2, y, cz + 1, B.flower_pot); w.set(cx + 1, y, cz + 2, B.lantern ?? B.torch);
  for (const dx of [-1, 0, 1]) w.set(cx + dx, y - 1, cz, B.red_wool);
}
// a dark bone shrine: bone blocks, skulls, a monster cage, no light
export function boneShrine(w, cx, cz) {
  const y = G0 + 1;
  for (const [dx, dz] of [[-2, -2], [2, -2], [-2, 2], [2, 2], [0, -2], [-2, 0], [2, 0]]) { w.set(cx + dx, y, cz + dz, B.ancient_bone_block); w.set(cx + dx, y + 1, cz + dz, B.bone_pile); }
  w.set(cx, y, cz - 1, B.spawner_cage); w.set(cx + 1, y, cz - 2, B.ash_skull); w.set(cx - 1, y, cz - 2, B.ash_skull);
}
// an open flower garden on the grass (no walls)
export function garden(w, cx, cz, r = 3) {
  const short = FLOWERS.filter(f => !f.top && !f.magic);
  let i = 0;
  for (let dx = -r; dx <= r; dx++) for (let dz = -r; dz <= r; dz++) if ((dx + dz) % 2 === 0 && (dx || dz)) w.set(cx + dx, G0 + 1, cz + dz, short[i++ % short.length].id);
  w.set(cx, G0 + 1, cz, B.berry_bush ?? short[0].id);
}
// a hall of wealth: gold, crystal, quartz, banners, candles around (cx, cz), open air
export function wealthHall(w, cx, cz) {
  const y = G0 + 1, list = [B.gold_block, B.skycrystal_block, B.embersteel_block, B.quartz_block, B.gold_block, B.azurite_block, B.lumen_block, B.gold_block];
  list.forEach((id, i) => { const a = i / list.length * Math.PI * 2; w.set(cx + Math.round(Math.cos(a) * 3), y, cz + Math.round(Math.sin(a) * 3), id); });
  for (const [dx, dz] of [[2, 2], [-2, -2]]) w.set(cx + dx, y, cz + dz, B.candle);
}
export { B };
