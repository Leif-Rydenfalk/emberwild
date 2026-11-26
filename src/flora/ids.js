// Flora block id allocator. Flora owns ids 400..599. Allocation is strictly sequential in
// registration order, so main thread and worker (both importing flora.js) agree on every id.
import { registerBlock, BLOCKS } from '../blocks.js';

export const FLORA_ID_MIN = 400, FLORA_ID_MAX = 599;
let next = FLORA_ID_MIN;
export const FLORA_IDS = [];   // every id flora registered, in order

export function floraBlock(name, o) {
  if (next > FLORA_ID_MAX) throw new Error('flora: out of block ids (400-599) at ' + name);
  const id = next++;
  if (BLOCKS[id] && BLOCKS[id].name !== name) throw new Error(`flora: id ${id} taken by ${BLOCKS[id].name}`);
  registerBlock(id, name, o);
  FLORA_IDS.push(id);
  return id;
}
export const floraIdsUsed = () => next - FLORA_ID_MIN;

// Compound plant cells (several plants in one voxel) live in 680..759: the offered 800-899 is taken (WP3 760-819, WP4 820-859, WP5 860-879); 680-759 is unclaimed.
export const COMPOUND_ID_MIN = 680, COMPOUND_ID_MAX = 759;
let nextC = COMPOUND_ID_MIN;
export function compoundBlock(name, o) {
  if (nextC > COMPOUND_ID_MAX) throw new Error('flora: out of compound ids (680-759) at ' + name);
  const id = nextC++;
  if (BLOCKS[id] && BLOCKS[id].name !== name) throw new Error(`flora: id ${id} taken by ${BLOCKS[id].name}`);
  registerBlock(id, name, o);
  FLORA_IDS.push(id);
  return id;
}
export const compoundIdsUsed = () => nextC - COMPOUND_ID_MIN;
