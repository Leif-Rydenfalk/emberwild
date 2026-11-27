// The Pile (Leif 2026-11-27): "a block which is a pile, created when the inventory is full or in an invalid state,
// which acts like a chest but without a chest, so your stuff gets put in there instead of just thrown out".
// A low heap of goods (block 'pile', src/content/pile.js) whose block entity holds any number of stacks. Every path
// that would otherwise throw items on the ground because there is no room (overflow from migrations, gifts,
// followers, broken containers, imports, death without keepInventory) calls stash(): the stacks go into a pile
// within 2 blocks, or a new pile at the nearest free spot by the feet. Piles never despawn; an emptied pile
// disappears; breaking one first empties it into the inventory and never destroys anything.
// DOM-free (worker-safe imports only); the screen is ui.js pileScreen.
import { ITEMS, BLOCKS, BY_NAME } from './blocks.js';

export const PILE_PAGE = 27;
export const pileId = () => BY_NAME.pile;
const plain = (s) => { const { id: _i, n: _n, ...x } = s; return x; };
const sameKind = (a, b) => a.id === b.id && !a.ench && !b.ench && !ITEMS[a.id]?.durability && !a.items && !b.items && JSON.stringify(plain(a)) === JSON.stringify(plain(b));

// stacks -> a pile's items (merging plain partial stacks, filling holes, growing by pages)
export function addToPile(be, stacks) {
  be.items ||= [];
  let n = 0;
  for (const s0 of stacks) {
    if (!s0 || !(s0.n > 0)) continue;
    const s = { ...s0 }, max = ITEMS[s.id]?.maxStack || 64;
    n += s.items ? s.items.reduce((a, x) => a + (x.n || 0), 0) : s.n;
    for (const t of be.items) { if (!s.n) break; if (t && t.n < max && sameKind(t, s)) { const k = Math.min(s.n, max - t.n); t.n += k; s.n -= k; } }
    while (s.n > 0) {
      let i = be.items.indexOf(null); if (i < 0) { i = be.items.length; be.items.push(...new Array(PILE_PAGE).fill(null)); }
      const k = Math.min(s.n, max); be.items[i] = { ...s, n: k }; s.n -= k;
    }
  }
  tidyPile(be);
  return n;
}
// whole pages only, never a fully empty trailing page beyond the first
export function tidyPile(be) {
  const it = be.items || (be.items = []);
  let last = -1; for (let i = 0; i < it.length; i++) if (it[i]) last = i;
  const len = Math.max(PILE_PAGE, Math.ceil((last + 1) / PILE_PAGE) * PILE_PAGE);
  while (it.length > len) it.pop();
  while (it.length < len) it.push(null);
  return be;
}
export const pileCount = (be) => (be?.items || []).reduce((a, s) => a + (!s ? 0 : s.items ? s.items.reduce((b, x) => b + (x.n || 0), 0) : s.n), 0);
export const pileEmpty = (be) => !(be?.items || []).some(Boolean);

// w: { get(x,y,z), set(x,y,z,id), peek(x,y,z) -> block entity, be(x,y,z) -> made }
// a pile within r blocks of (x, y, z), nearest first
export function pileNear(w, x, y, z, r = 2) {
  const id = pileId(); if (id === undefined) return null;
  let best = null, bd = 1e9;
  for (let dy = -r; dy <= r; dy++) for (let dz = -r; dz <= r; dz++) for (let dx = -r; dx <= r; dx++) {
    if (w.get(x + dx, y + dy, z + dz) !== id) continue;
    const d = dx * dx + dy * dy + dz * dz; if (d < bd) { bd = d; best = [x + dx, y + dy, z + dz]; }
  }
  return best;
}
// the nearest free cell with ground under it (air or a replaceable plant, not liquid), feet first
export function pileSpot(w, x, y, z, r = 3) {
  const free = (cx, cy, cz) => { const id = w.get(cx, cy, cz); if (id < 0) return false; const d = BLOCKS[id]; return id === 0 || (d?.replaceable && !d.liquid); };
  const ground = (cx, cy, cz) => { const d = BLOCKS[w.get(cx, cy - 1, cz)]; return !!d && d.solid !== false && !d.liquid && d.name !== 'air' && w.get(cx, cy - 1, cz) > 0; };
  const cells = [];
  for (let dy = -2; dy <= 2; dy++) for (let dz = -r; dz <= r; dz++) for (let dx = -r; dx <= r; dx++) cells.push([dx * dx + dz * dz + dy * dy * 1.5, x + dx, y + dy, z + dz]);
  cells.sort((a, b) => a[0] - b[0]);
  for (const [, cx, cy, cz] of cells) if (free(cx, cy, cz) && ground(cx, cy, cz)) return [cx, cy, cz];
  for (const [, cx, cy, cz] of cells) if (free(cx, cy, cz)) return [cx, cy, cz];   // no ground anywhere near (a ledge, the void): still keep the things
  return null;
}
// put stacks into a pile near (x, y, z): an existing one within 2 blocks, else a new one. Returns its position, or
// null when there is nowhere at all (the caller then drops the stacks as before).
export function stashAt(w, stacks, x, y, z) {
  const list = (stacks || []).filter(s => s && s.n > 0); if (!list.length) return null;
  const id = pileId(); if (id === undefined) return null;
  x = Math.floor(x); y = Math.floor(y); z = Math.floor(z);
  let at = pileNear(w, x, y, z, 2);
  if (!at) { at = pileSpot(w, x, y, z); if (!at) return null; w.set(at[0], at[1], at[2], id); }
  addToPile(w.be(at[0], at[1], at[2]), list);
  return at;
}
