// Strewn leaves: thin carpets of fallen leaves and petals under broadleaf crowns (the leaf litter of a
// real forest floor, as decals), needle carpets under conifers, and the shaded underside leaves of every
// crown's lowest layer. Flora's own id range 400-599 is full, so these take 30700-30799 (lead's range
// for trees, orient: false): 30700-30704 strewn leaves, 30705+ needle carpets then leaf undersides.
// Not in FLORA_IDS; drop fields are set here. Tiles: <wood>_needle_carpet, needle_carpet and
// <leaves>_under are derived by textures.js painterFor (texture artist, 2026-11-27).
import { registerBlock, BY_NAME, BLOCKS, TEX } from '../blocks.js';
import { FAMILIES } from './materials.js';
import { hash3 } from '../noise.js';
import { paint, pxc, clear, hsl } from './paint.js';

export const LITTER = {};
export const LITTER_ID_MIN = 30700, LITTER_ID_MAX = 30799;
const NEEDLE_WOODS = ['fir', 'larch', 'pine', 'juniper'];
export const UNDER = new Map();   // leaf id (incl. colour alts) -> its underside leaf id
const KINDS = [
  ['strewn_leaves_green', [[96, 0.42, 0.34], [84, 0.45, 0.4], [60, 0.4, 0.36], [30, 0.4, 0.3]]],
  ['strewn_leaves_amber', [[36, 0.72, 0.5], [26, 0.7, 0.44], [48, 0.68, 0.52], [16, 0.6, 0.38]]],
  ['strewn_leaves_russet', [[20, 0.55, 0.34], [28, 0.5, 0.3], [12, 0.5, 0.3], [40, 0.45, 0.4]]],
  ['strewn_petals_pink', [[332, 0.62, 0.8], [345, 0.55, 0.74], [320, 0.5, 0.86], [100, 0.3, 0.4]]],
  ['strewn_petals_violet', [[278, 0.5, 0.7], [268, 0.45, 0.62], [290, 0.5, 0.78], [100, 0.3, 0.4]]],
];
function strewn(pal, petals) {
  return (img, r) => {
    clear(img);
    const n = petals ? 26 : 18;
    for (let k = 0; k < n; k++) {   // small leaves: a lit pixel, a body, a darker tip; scattered, never a full mat
      const x = (r() * 16) | 0, y = (r() * 16) | 0, c = pal[(r() * (pal.length - (petals ? 1 : 0))) | 0];
      pxc(img, x, y, hsl(c[0], c[1], c[2] + 0.06));
      if (!petals || r() < 0.4) { const d = r() < 0.5 ? 1 : -1; pxc(img, x + d, y, hsl(c[0], c[1], c[2])); if (r() < 0.6) pxc(img, x + d, y + 1, hsl(c[0], c[1], c[2] - 0.08)); }
    }
    if (petals) for (let k = 0; k < 4; k++) pxc(img, (r() * 16) | 0, (r() * 16) | 0, hsl(...pal[pal.length - 1]));   // a few green leaves among the petals
    else for (let k = 0; k < 2; k++) { let x = (r() * 16) | 0, y = (r() * 16) | 0; for (let i = 0; i < 3; i++) { pxc(img, x, y, hsl(28, 0.35, 0.24)); x++; if (r() < 0.4) y++; } }   // a twig
  };
}
export function registerLitter() {
  KINDS.forEach(([name, pal], i) => {
    const id = LITTER_ID_MIN + i;
    registerBlock(id, name, { tex: paint(name, strewn(pal, /petal/.test(name))), shape: 'boxes', boxes: [[0, 0, 0, 16, 1, 16]], solid: false, hardness: 0, sound: 'grass', replaceable: true,
      orient: false, drop: 0, dropChance: 1, dropN: [1, 1], drops: [], shearDrop: id, shearDrops: [[id, 1, 1, 1]], fastTools: ['sword', 'hoe', 'shears'], litter: true });
    LITTER[name] = id;
  });
}
// needle carpets (30705-30709) and leaf undersides (30710+); call after finalizeDrops (undersides drop
// what their leaves drop: saplings, sticks; shears give the plain leaves)
export function registerTreeTiles() {
  let id = 30705;
  for (const w of [null, ...NEEDLE_WOODS]) {
    const name = w ? w + '_needle_carpet' : 'needle_carpet';
    registerBlock(id, name, { tex: name, shape: 'boxes', boxes: [[0, 0, 0, 16, 1, 16]], solid: false, hardness: 0, sound: 'grass', replaceable: true,
      orient: false, drop: 0, dropChance: 1, dropN: [1, 1], drops: [], shearDrop: id, shearDrops: [[id, 1, 1, 1]], fastTools: ['sword', 'hoe', 'shears'], litter: true, display: 'Fallen Needles' });
    LITTER[name] = id++;
  }
  id = 30710;
  const bases = [...FAMILIES.map(f => [f.leaves, f.leafAlts]), ...['oak', 'birch', 'pine'].map(w => [BY_NAME[w + '_leaves'], []])];
  for (const [lid, alts] of bases) {
    const d = BLOCKS[lid]; if (!d || id > LITTER_ID_MAX) continue;
    const tile = TEX.names[d.tiles.side], u = id++;
    const o = { tex: tile + '_under', opaque: false, cutout: true, filter: 1, hardness: d.hardness ?? 0.2, sound: 'grass', anim: 1, light: d.light || 0, family: d.family || d.name.replace(/_leaves$/, ''),
      leaves: true, orient: false, hidden: true, display: d.display, shearDrop: lid, shearDrops: [[lid, 1, 1, 1]], fastTools: ['sword', 'hoe', 'shears'], underOf: lid };
    const ud = registerBlock(u, d.name + '_under', o);
    for (const k of ['drop', 'dropChance', 'dropN', 'saplingDrop']) Object.defineProperty(ud, k, { get: () => BLOCKS[lid][k], set() {}, enumerable: true, configurable: true });
    Object.defineProperty(ud, 'drops', { get: () => { const b = BLOCKS[lid]; return b.drops ?? (b.drop ? [[b.drop, b.dropN?.[0] ?? 1, b.dropN?.[1] ?? 1, b.dropChance ?? 1]] : []); }, set() {}, enumerable: true, configurable: true });
    UNDER.set(lid, u);   // colour alts keep their own leaf underneath: the base colour's underside under a gold / blue prism crown read as a magenta rim (2026-11-29)
  }
}
export const underOf = id => UNDER.get(id) || id;
// which carpet falls under a wood family (0: none, e.g. conifers have their needle mats)
const FAM = {
  fir: 'n', larch: 'n', pine: 'n', juniper: 'n',
  cherry: 'p', moonpetal: 'p', jacaranda: 'v',
  oak: 'mix', beech: 'mix', maple: 'mix', linden: 'mix', aspen: 'a', birch: 'a', frostbirch: 'a',
  mahogany: 'g', kapok: 'g', mangrove: 'g', willow: 'g', acacia: 'r', bottlewood: 'r', glimmerwood: 0, crystalbark: 0, prism: 0, emberheart: 'r',
};
export function litterFor(fam, x, z) {
  const k = FAM[fam];
  if (!k) return 0;
  if (k === 'n') return LITTER[fam + '_needle_carpet'] || LITTER.needle_carpet || 0;
  if (k === 'p') return LITTER.strewn_petals_pink || 0;
  if (k === 'v') return LITTER.strewn_petals_violet || 0;
  if (k === 'g') return LITTER.strewn_leaves_green || 0;
  if (k === 'a') return LITTER.strewn_leaves_amber || 0;
  if (k === 'r') return LITTER.strewn_leaves_russet || 0;
  const h = hash3(x, 97, z, 5);
  return (h < 0.4 ? LITTER.strewn_leaves_russet : h < 0.75 ? LITTER.strewn_leaves_amber : LITTER.strewn_leaves_green) || 0;
}
