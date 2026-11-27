// Stonecutter: single-step cuts inside every stone family (blocks, bricks, polished, tiles, pillars and their
// slabs, stairs and walls). Pure (node-safe). Families are derived from the block registry by name, so the
// block families WP7 registers later are picked up without a table edit; FAMILIES only orders known members.
import { BLOCKS, BY_NAME } from './blocks.js';

// each family: members in cutting order (a member cuts into every later member, never back)
export const FAMILIES = [
  ['stone', 'smooth_stone', 'stone_bricks', 'carved_stone_bricks'],
  ['cobblestone'],
  ['mossy_cobblestone'],
  ['mossy_stone_bricks'],
  ['sandstone', 'cut_sandstone', 'carved_sandstone', 'smooth_sandstone'],
  ['red_sandstone', 'cut_red_sandstone', 'smooth_red_sandstone'],
  ['bricks'], ['mud_bricks'], ['ember_bricks'], ['ashen_bricks', 'gilded_ashen_bricks'],
  ['duskstone', 'cobbled_duskstone', 'polished_duskstone', 'duskstone_bricks', 'dusk_tiles'],
  ['palestone', 'polished_palestone', 'pale_bricks', 'pale_pillar'],
  ['lumen_bricks', 'lumen_pillar'],
  ['tidestone', 'tidestone_bricks'], ['dark_tidestone'],
  ['quartz_block', 'quartz_bricks', 'quartz_pillar', 'chiseled_quartz_block'],
  ['cinderstone', 'polished_cinderstone', 'cinderstone_bricks'],
  ['gloomrock', 'polished_gloomrock', 'gloomrock_bricks', 'cracked_gloomrock_bricks'],
  ['umbral_stone', 'polished_umbral_stone', 'umbral_bricks', 'cracked_umbral_bricks'],
  ['abyssal_basalt', 'polished_abyssal_basalt', 'abyssal_basalt_bricks'],
  ['primeval_stone', 'polished_primeval_stone', 'primeval_bricks', 'cracked_primeval_bricks'],
  ['cloudstone', 'polished_cloudstone', 'cloudstone_bricks'],
  ['obsidian'],
];
// derived full blocks a base may have (WP7 naming), in cutting order
const DERIVED = ['polished_%', 'smooth_%', 'cut_%', '%_bricks', '%_tiles', 'chiseled_%', '%_pillar'];
const stem = n => n.replace(/_bricks$/, '_brick').replace(/_tiles$/, '_tile').replace(/_block$/, '');
// shapes of one member and how many come out of one block
function shapesOf(n) {
  const out = [], s = stem(n);
  for (const base of new Set([n, s])) {
    for (const [suf, k] of [['_slab', 2], ['_stairs_0', 1], ['_stairs', 1], ['_wall', 1]]) if (BY_NAME[base + suf] !== undefined) out.push([base + suf, k]);
  }
  if (n === 'stone_bricks' && BY_NAME.stone_slab !== undefined && !out.some(o => o[0] === 'stone_slab')) out.push(['stone_slab', 2]);
  const seen = new Set();
  return out.filter(([x]) => !seen.has(x) && seen.add(x));
}
const stoneLike = d => d && d.tool === 'pick' && d.shape === 'cube' && !/ore$|_ore_|^deep_|block$|lantern|sunshard|portal|frame|cage|vault|lore|kiln|anvil/.test(d.name) || /^(quartz_block|obsidian)$/.test(d?.name);
// classic cuts the name rules cannot derive (src/classic/parity.js fills it): input id -> [{ out, n }]
export const CUT_EXTRA = {};
let cache = null, cacheN = -1;
export function buildTable() {
  const fams = FAMILIES.map(f => f.filter(n => BY_NAME[n] !== undefined)).filter(f => f.length);
  const known = new Set(fams.flat());
  // registry-derived families for every other stone-like block that has cut variants
  for (const d of BLOCKS) {
    if (!d || known.has(d.name) || !stoneLike(d)) continue;
    const mem = [d.name, ...DERIVED.map(p => p.replace('%', d.name)).filter(n => BY_NAME[n] !== undefined && !known.has(n))];
    if (mem.length > 1 || shapesOf(d.name).length) { fams.push(mem); mem.forEach(n => known.add(n)); }
  }
  const T = {};
  for (const fam of fams) for (let i = 0; i < fam.length; i++) {
    const list = [];
    for (let j = i; j < fam.length; j++) { if (j > i) list.push([fam[j], 1]); list.push(...shapesOf(fam[j])); }
    const seen = new Set(), out = list.filter(([n]) => n !== fam[i] && !seen.has(n) && seen.add(n)).map(([n, k]) => ({ out: BY_NAME[n], n: k }));
    if (out.length) T[BY_NAME[fam[i]]] = out;
  }
  for (const id in CUT_EXTRA) for (const c of CUT_EXTRA[id]) { const l = (T[id] ||= []), h = l.find(x => x.out === c.out); if (h) h.n = c.n; else l.push(c); }
  return T;
}
// input id -> [{ out, n }] (empty when the stonecutter cannot cut it)
export function cuts(id) {
  const n = BLOCKS.length;   // cuts are blocks: the block table's size is enough to notice new ones
  if (!cache || n !== cacheN) { cache = buildTable(); cacheN = n; }
  return cache[id] || [];
}
export function resetCuts() { cache = null; }
