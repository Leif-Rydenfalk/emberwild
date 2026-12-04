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
const SHAPE_SUFS = [['_slab', 2], ['_stairs_0', 1], ['_stairs', 1], ['_wall', 1]];
// shapes of one member and how many come out of one block
function shapesOf(n) {
  const out = [], s = stem(n);
  let seen = null;
  const add = (nm, k) => {
    if (BY_NAME[nm] === undefined) return;
    if (seen) { if (seen.has(nm)) return; seen.add(nm); }
    else if (out.length) { for (let i = 0; i < out.length; i++) if (out[i][0] === nm) return; }
    out.push([nm, k]);
  };
  for (let i = 0; i < 4; i++) add(n + SHAPE_SUFS[i][0], SHAPE_SUFS[i][1]);
  if (s !== n) for (let i = 0; i < 4; i++) add(s + SHAPE_SUFS[i][0], SHAPE_SUFS[i][1]);
  if (n === 'stone_bricks') add('stone_slab', 2);
  return out;
}
const stoneLike = d => d && d.tool === 'pick' && d.shape === 'cube' && !/ore$|_ore_|^deep_|block$|lantern|sunshard|portal|frame|cage|vault|lore|kiln|anvil/.test(d.name) || /^(quartz_block|obsidian)$/.test(d?.name);
// classic cuts the name rules cannot derive (src/classic/parity.js fills it): input id -> [{ out, n }]
export const CUT_EXTRA = {};
let cache = null, cacheN = -1;
export function buildTable() {
  const fams = FAMILIES.map(f => f.filter(n => BY_NAME[n] !== undefined)).filter(f => f.length);
  const known = new Set(fams.flat());
  // registry-derived families for every other stone-like block that has cut variants
  for (let idx = 0; idx < BLOCKS.length; idx++) {
    const d = BLOCKS[idx];
    if (!d) continue;
    const nm = d.name;
    if (known.has(nm) || !stoneLike(d)) continue;
    const mem = [nm];
    const c0 = 'polished_' + nm; if (BY_NAME[c0] !== undefined && !known.has(c0)) mem.push(c0);
    const c1 = 'smooth_' + nm; if (BY_NAME[c1] !== undefined && !known.has(c1)) mem.push(c1);
    const c2 = 'cut_' + nm; if (BY_NAME[c2] !== undefined && !known.has(c2)) mem.push(c2);
    const c3 = nm + '_bricks'; if (BY_NAME[c3] !== undefined && !known.has(c3)) mem.push(c3);
    const c4 = nm + '_tiles'; if (BY_NAME[c4] !== undefined && !known.has(c4)) mem.push(c4);
    const c5 = 'chiseled_' + nm; if (BY_NAME[c5] !== undefined && !known.has(c5)) mem.push(c5);
    const c6 = nm + '_pillar'; if (BY_NAME[c6] !== undefined && !known.has(c6)) mem.push(c6);
    if (mem.length > 1 || shapesOf(nm).length) {
      fams.push(mem);
      for (let k = 0; k < mem.length; k++) known.add(mem[k]);
    }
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
