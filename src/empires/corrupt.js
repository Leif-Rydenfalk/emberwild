// Corruption and cleansing: how the dark magic of the empires marks the land. A dark mage's withering field, a
// spoiled hamlet and the creeping shadow of a seat turn living ground into dark-aspect blocks (withered grass,
// blighted soil, withered shrubs, bone piles), which src/magic/emanation.js reads as decay and dark, so the
// place field darkens where the shadow passes. The player cleanses it with bone meal (a little) or an Elixir
// of Dawn or Life (more): the blocks turn back to living ground. Pure: functions over get(x,y,z).
// Stateless by design: what is corrupted is known from the block itself, so nothing needs to be remembered.
import { BY_NAME as B, BLOCKS } from '../blocks.js';

const id = n => B[n];
let C = null;
function tables() {
  if (C) return C;
  const corrupt = new Map(), cleanse = new Map();
  const put = (from, to) => { if (id(from) !== undefined && (to === 0 || id(to) !== undefined)) corrupt.set(id(from), to === 0 ? 0 : id(to)); };
  put('grass', 'withered_grass'); put('dirt', 'blighted_soil'); put('farmland', 'blighted_soil'); put('moss_block', 'withered_grass'); put('leaf_litter', 'withered_grass');
  for (const f of ['red_flower', 'yellow_flower', 'bluebell', 'meadow_daisy', 'tall_grass', 'wood_fern', 'fern']) put(f, 'withered_shrub');
  const back = (from, to) => { if (id(from) !== undefined) cleanse.set(id(from), to === 0 ? 0 : (id(to) ?? 0)); };
  back('withered_grass', 'grass'); back('blighted_soil', 'grass'); back('withered_shrub', 0); back('bone_pile', 0);
  C = { corrupt, cleanse };
  return C;
}
export const corruptOf = b => tables().corrupt.get(b);
export const isCorrupt = b => tables().cleanse.has(b);
// the block a cleansed voxel becomes (blighted soil under something solid becomes dirt, not grass)
export function cleansedOf(b, above = 0) { const t = tables().cleanse.get(b); if (t === undefined) return undefined; return t === B.grass && above > 0 && BLOCKS[above]?.solid ? B.dirt : t; }

// corrupt the top of one column (and the plant on it): returns [[x, y, z, b]] changes. top(x, z) -> y of the top
// solid block or -Infinity; editable(x, y, z) -> false for voxels the players built (never touched)
export function corruptColumn(get, top, x, z, editable = () => true, bones = 0) {
  let y = top(x, z); if (!(y > 0)) return [];
  { const t = get(x, y, z); if (t > 0 && !BLOCKS[t]?.solid && get(x, y - 1, z) > 0) y--; }   // top() may stop on a plant
  const out = [];
  const g = get(x, y, z), up = get(x, y + 1, z);
  const tg = corruptOf(g); if (tg !== undefined && editable(x, y, z)) out.push([x, y, z, tg]);
  const tu = up > 0 ? corruptOf(up) : undefined;
  if (tu !== undefined && editable(x, y + 1, z)) out.push([x, y + 1, z, tu]);
  else if (up === 0 && bones && B.bone_pile !== undefined && out.length) out.push([x, y + 1, z, B.bone_pile]);
  return out;
}
// a patch: n columns within r of (cx, cz), deterministic by rand
export function corruptPatch(get, top, cx, cz, r, n, rand, editable, boneChance = 0.08) {
  const out = [];
  for (let k = 0; k < n; k++) {
    const a = rand() * 6.2832, d = Math.sqrt(rand()) * r, x = Math.round(cx + Math.cos(a) * d), z = Math.round(cz + Math.sin(a) * d);
    for (const c of corruptColumn(get, top, x, z, editable, rand() < boneChance)) out.push(c);
  }
  return out;
}
// cleanse a box of radius r around (x, y, z): every corrupted block within it turns back
export function cleanseAround(get, x, y, z, r) {
  const out = [];
  for (let dy = -2; dy <= 2; dy++) for (let dz = -r; dz <= r; dz++) for (let dx = -r; dx <= r; dx++) {
    if (dx * dx + dz * dz > r * r + 1) continue;
    const b = get(x + dx, y + dy, z + dz); if (b <= 0) continue;
    const t = cleansedOf(b, get(x + dx, y + dy + 1, z + dz));
    if (t !== undefined) out.push([x + dx, y + dy, z + dz, t]);
  }
  return out;
}
// what cleanses, and how far (held item name -> radius)
export const CLEANSERS = { bone_meal: 1, elixir_life: 3, elixir_dawn: 4 };
