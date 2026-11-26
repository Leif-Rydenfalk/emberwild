// Genre-style drops for every flora block. Each def gets drop / dropChance / dropN (the single roll
// main.js already understands) and `drops`: the full list [[id, min, max, chance], ...] to roll
// independently (leaves: sapling + sticks + apple; compounds: every part's drops).
// Sapling items are registered by content/farming.js after flora loads, so leaf drops resolve the
// sapling id lazily through BY_NAME at break time.
import { BLOCKS, BY_NAME } from '../blocks.js';
import { FLORA_IDS } from './ids.js';

export const APPLE_FAMILIES = new Set(['cherry', 'beech']);   // fruit-bearing broadleaves
export const GIANT_FAMILIES = new Set(['kapok']);             // grows mostly as giants: rarer saplings
const sapling = fam => BY_NAME[fam + '_sapling'] ?? BY_NAME.oak_sapling ?? 59;

export function dropsOf(d) {
  if (!d) return [];
  if (d.drops) return d.drops;
  return d.drop ? [[d.drop, d.dropN ? d.dropN[0] : 1, d.dropN ? d.dropN[1] : 1, d.dropChance ?? 1]] : [];
}

function leafDrops(d) {
  const fam = d.family, ch = GIANT_FAMILIES.has(fam) ? 0.025 : 0.05;
  let override;
  const def = (k, get, set) => Object.defineProperty(d, k, { get, set: set || (() => {}), enumerable: true, configurable: true });
  def('saplingDrop', () => override ?? sapling(fam), v => { override = v; });
  def('drop', () => d.saplingDrop);
  d.dropChance = ch; d.dropN = [1, 1];
  def('drops', () => {
    const l = [[d.saplingDrop, 1, 1, ch], [BY_NAME.stick ?? 1000, 1, 2, 0.02]];
    if (APPLE_FAMILIES.has(fam)) l.push([BY_NAME.apple ?? 1020, 1, 1, 0.005]);
    return l;
  });
}

// Tool-aware drops, classic style. `drops` = by hand (or any non-shears tool); `shearDrop` /
// `shearDrops` = with shears (the plant itself). `fastTools` = tools that break it quickly (speed only).
const SHRUBS = new Set(['berry_bush', 'blossom_shrub', 'dry_shrub', 'dead_bush', 'desert_sage']);
const SEEDY = new Set(['fern', 'bracken']);   // ferns behave like grass by hand
export function finalizeDrops() {
  const stick = BY_NAME.stick ?? 1000, seeds = BY_NAME.wheat_seeds ?? 1017;
  for (const id of FLORA_IDS) {
    const d = BLOCKS[id];
    if (d.leaves) { leafDrops(d); d.shearDrop = id; d.shearDrops = [[id, 1, 1, 1]]; d.fastTools = ['sword', 'hoe', 'shears']; continue; }
    if (d.parts) continue;   // compounds set their own lists
    const n = d.name, isTuft = /^tuft_|^tallgrass_/.test(n);
    if (SHRUBS.has(n)) {
      d.drop = stick; d.dropN = [0, 2]; d.dropChance = 1;
      d.drops = [[stick, 0, 2, 1]];
      if (n === 'berry_bush') d.drops.push([BY_NAME.bramble_berries ?? 1511, 1, 2, 1]);
      d.shearDrop = id;
    } else if (isTuft || SEEDY.has(n)) {
      d.drop = seeds; d.dropChance = 0.125; d.dropN = [1, 1];
      d.shearDrop = d.tall === 'top' ? (BLOCKS[id - 1]?.tall === 'bottom' ? id - 1 : id) : id;
    } else if (d.shears) d.shearDrop = d.tall === 'top' ? id - 1 : id;   // vines, lichen: nothing by hand
    if (d.dropChance === undefined) d.dropChance = 1;
    if (!d.dropN) d.dropN = [1, 1];
    if (!d.drops) d.drops = d.drop ? [[d.drop, d.dropN[0], d.dropN[1], d.dropChance]] : [];
    if (d.shape === 'cross' || d.shape === 'boxes' && d.boxes?.[0]?.[4] <= 1) d.fastTools = ['sword', 'hoe', 'shears'];
    if (d.shearDrop === undefined) d.shearDrop = 0;           // 0 = shears give the normal hand drops
    d.shearDrops = d.shearDrop ? [[d.shearDrop, 1, 1, 1]] : d.drops;
  }
}
