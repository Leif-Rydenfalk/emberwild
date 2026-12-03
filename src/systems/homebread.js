// Bread with a history (Leif's approved idea 8): food remembers the field, the farmer and the kitchen, and a feast
// from your own farms gives your army a bonus.
//   field    a crop you sowed and brought in yourself comes up Home-grown, with the name of the ground it grew on
//   kitchen  food crafted from home-grown crops stays Home-grown and remembers the hearth it was made at
//   army     use Home-grown food on one of your sworn: fed for a day (hits harder, holds its nerve); sneaking, every
//            sworn within reach eats one each. Nothing is eaten unless you offer it.
// No per-frame work: two hooks and the follower's own once-a-second step. Pure (node tests drive it).
import { HOOKS, system } from '../registry.js';
import { ITEMS, BLOCKS, BY_NAME as B } from '../blocks.js';
import { hash3 } from '../noise.js';
import { topProps } from '../itemprops.js';
import { unitsOf } from '../magic/essence.js';

export const HOME = { max: 4096, crops: ['wheat', 'carrot', 'potato', 'beetroot'] };
export const sown = new Set();
let G = null;
const posKey = (g, x, y, z) => `${g?.world?.dim | 0},${x},${y},${z}`;
const ADJ = ['Crow', 'Long', 'Ash', 'Widow', 'Lantern', 'Hollow', 'Raven', 'Bitter', 'Old Bell', 'Thorn', 'Pale', 'Ember'];
const FIELD = ['Field', 'Acre', 'Furrows', 'Ground', 'Rows', 'Strip'];
const HEARTH = ['Hearth', 'Oven', 'Kitchen', 'Table'];
// a name for a stretch of ground (48 blocks a side), the same every time
function placeName(g, x, z, nouns, salt) {
  const h = (k) => hash3(Math.floor(x / 48), Math.floor(z / 48), salt + k, (g?.gen?.seed ?? g?.seed ?? 0) | 0);
  return `the ${ADJ[(h(1) * ADJ.length) | 0]} ${nouns[(h(2) * nouns.length) | 0]}`;
}
export const fieldName = (g, x, z) => placeName(g, x, z, FIELD, 41);
export const hearthName = (g, x, z) => placeName(g, x, z, HEARTH, 83);

function remember(g, x, y, z) {
  sown.add(posKey(g, x, y, z));
  while (sown.size > HOME.max) sown.delete(sown.values().next().value);
}
// carrots, potatoes and beet seeds are planted by farming.js; wheat seeds are placed like a block, and main.js
// refuses them after this hook, so the same conditions are asked here first
HOOKS.sow.push(remember);
HOOKS.cropLost.push((g, x, y, z) => { sown.delete(posKey(g, x, y, z)); });
HOOKS.place.push((g, o) => {
  if (BLOCKS[o?.place]?.crop !== 0) return;
  const w = g.world;
  if (w.get && (!BLOCKS[Math.max(0, w.get(o.x, o.y, o.z))]?.replaceable || w.get(o.x, o.y, o.z) < 0 || w.get(o.x, o.y - 1, o.z) !== B.farmland)) return;
  remember(g, o.x, o.y, o.z);
});
// breaking a crop you sowed: ripe, it comes up Home-grown; either way the furrow is forgotten
HOOKS.blockDrop.unshift((g, x, y, z, id) => {
  if (BLOCKS[id]?.crop === undefined) sown.delete(posKey(g, x, y + 1, z));   // the soil goes: the crop on it is lost
  if (BLOCKS[id]?.crop === undefined) return undefined;
  const k = posKey(g, x, y, z);
  if (!sown.delete(k) || BLOCKS[id].crop < 3) return undefined;
  return { pr: { homegrown: 1, field: fieldName(g, x, z) } };
});
const isCrop = (u) => HOME.crops.includes(ITEMS[u.id]?.name);
HOOKS.craft.push((st, inputs) => {
  if (!st || !ITEMS[st.id]?.food || (ITEMS[st.id].maxStack || 64) <= 1) return;
  const crops = (inputs || []).filter(u => u && isCrop(u));
  if (!crops.length) return;
  const pr = crops.map(u => { const r = unitsOf(u); return r[r.length - 1]?.pr || u.pr || null; });
  if (!pr.every(p => p?.homegrown)) return;
  const at = G?.player?.pos;
  st.pr = { ...(st.pr || {}), homegrown: 1, field: pr[0].field, ...(at ? { kitchen: hearthName(G, at.x, at.z) } : {}) };
});
export const isHomeFood = (st) => !!(st && st.n > 0 && ITEMS[st.id]?.food && topProps(st)?.homegrown);

export const homebread = system({
  name: 'homebread',
  tick(g) { G = g; },
  save: () => ({ sown: [...sown] }),
  load(o) { sown.clear(); for (const k of o?.sown || []) sown.add(k); },
});
