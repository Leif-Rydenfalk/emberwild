// The enchanted looks of a plain shelf (content/gilded_shelves.js bookshelf_2..5 and the golden/iron-bound ones) are
// only looks: every system that knows shelves by block name must see the shelf by its base and book count, as it did
// before the looks existed. _4/_5 (full) read as the full shelf, _2/_3 (a few books) as _1. Pure.
import { BLOCKS, BY_NAME as B } from './blocks.js';
const LOOK = /^((?:golden_|iron_bound_)?bookshelf)_([2-5])$/;
export const shelfLike = (name) => { const m = LOOK.exec(name || ''); return m ? m[1] + (m[2] < '4' ? '_1' : '') : name; };
export const shelfLikeId = (id) => { const n = BLOCKS[id]?.name, like = shelfLike(n); return like === n ? id : B[like] ?? id; };
