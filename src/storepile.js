// Store piles (Leif 2026-12-03: "special piles or chests like bundles but placable like woodpiles capable of storing
// much wood"): a placed block that keeps one kind of bulk goods in the open, its shape showing how full it is.
//   use with a fitting thing     put the held stack on
//   sneak + use with it          put on everything of the kind you carry (bundles too)
//   use with anything else       take a stack off
//   sneak + use, empty hand      take all you have room for
//   funnels feed and empty it like a chest (only fitting things go in); breaking it drops everything.
// The blocks are src/content/storepile.js. The block entity is { items: [54 stacks] }, so every path that already
// knows containers (funnels, droppers, explosions, breaking) works. DOM-free and worker-safe.
import { ITEMS, BLOCKS, BY_NAME as B } from './blocks.js';
import { canMerge, mixInto, tailCopy } from './magic/essence.js';
import { freeContainer } from './stacking.js';

export const STORE_SLOTS = 54;
export const STORE_ID0 = 37600, STORE_STRIDE = 18;   // per kind: levels 0..8 along x, then the same along z
export const LEVELS = 8;
// things on the pile from which each level shows: small amounts already change the shape
export const LEVEL_AT = [1, 8, 16, 32, 64, 256, 1024, 2560];
export const KINDS = {
  woodpile: { display: 'Woodpile', takes: /^(stick|dead_wood)$|(_log|_planks|_wood|_hyphae|giant_fungus_stem|cap_stem)$|^stripped_/ },
  stone_stack: { display: 'Stone Stack', takes: /^(stone|cobblestone|mossy_cobblestone|cobbled_duskstone|granite|polished_granite|tuff|polished_tuff|tuff_bricks|marble|black_marble|abyssal_basalt|polished_basalt|smooth_basalt|slate_tiles|stone_bricks|mossy_stone_bricks|bricks|sandstone|red_sandstone|diorite|andesite|deepslate|cobbled_deepslate)$/ },
  coal_heap: { display: 'Coal Heap', takes: /^(coal|charcoal|coal_block)$/ },
  sack_stack: { display: 'Sack Stack', takes: /^(wheat|wheat_flour|rice|rice_panicle|barley|oats|sugar|salt|straw_bale)$|_seeds$/ },
  earth_heap: { display: 'Earth Heap', takes: /^(dirt|coarse_dirt|sand|red_sand|gravel|clay|clay_lump|loose_sand|loose_gravel)$/ },
};
export const KIND_NAMES = Object.keys(KINDS);

export const isStoreKind = (type) => Object.prototype.hasOwnProperty.call(KINDS, type);
export const storeOf = (id) => BLOCKS[id]?.store || null;   // { kind, level, axis }
export const storeIdFor = (kind, level, axis) => STORE_ID0 + KIND_NAMES.indexOf(kind) * STORE_STRIDE + (axis ? LEVELS + 1 : 0) + level;
export const takes = (kind, st) => {
  const d = st && ITEMS[st.id];
  return !!d && !d.store && !d.durability && !st.items && KINDS[kind].takes.test(d.name);
};
export const storeCount = (be) => (be?.items || []).reduce((a, s) => a + (s ? s.n : 0), 0);
export const levelOf = (n) => { let l = 0; while (l < LEVELS && n >= LEVEL_AT[l]) l++; return l; };

// move up to k things of stack `src` onto the pile (src.n goes down by what went; each thing keeps its data)
export function putOn(be, src, k = src.n) {
  let left = Math.min(k, src.n);
  const asked = left, max = ITEMS[src.id]?.maxStack || 64;
  for (const s of be.items) {
    if (!left) break;
    if (!s || s.id !== src.id || s.n >= max || !canMerge(s, src)) continue;
    const m = Math.min(left, max - s.n); mixInto(s, src, m); s.n += m; src.n -= m; left -= m;
  }
  for (let i = 0; i < be.items.length && left; i++) {
    if (be.items[i]) continue;
    const m = Math.min(left, max); be.items[i] = tailCopy(src, m); src.n -= m; left -= m;
  }
  return asked - left;
}
// everything of the kind in a list of slots (and inside carried containers) onto the pile; returns how many went
export function putAll(be, kind, slots) {
  let moved = 0;
  for (let i = 0; i < slots.length; i++) {
    const s = slots[i]; if (!s) continue;
    if (Array.isArray(s.items)) {
      moved += putAll(be, kind, s.items);
      for (let j = s.items.length - 1; j >= 0; j--) if (!s.items[j] || !(s.items[j].n > 0)) s.items.splice(j, 1);
      if (!s.items.length && freeContainer(s)) slots[i] = null;
    } else if (takes(kind, s)) { moved += putOn(be, s); if (!(s.n > 0)) slots[i] = null; }
  }
  return moved;
}
// the last stack on the pile into the player's inventory; returns how many left the pile (0: empty, or no room)
export function takeStack(be, player) {
  for (let i = be.items.length - 1; i >= 0; i--) {
    const s = be.items[i]; if (!s) continue;
    if (!(s.n > 0)) { be.items[i] = null; continue; }
    const { id, n, ...extra } = s;
    const left = player.give(id, n, Object.keys(extra).length ? extra : null);
    if (left > 0) s.n = left; else be.items[i] = null;
    return n - left;
  }
  return 0;
}

// the block shows what the entity holds
export function syncStore(game, be, x, y, z, opts) {
  const id = game.world.get(x, y, z), at = id > 0 && storeOf(id);
  if (!at || at.kind !== be.type) return;
  const want = storeIdFor(at.kind, levelOf(storeCount(be)), at.axis);
  if (want !== id) game.world.set(x, y, z, want, opts);
}
// a pile the world made (a village woodpile) has no entity yet: what it shows is what is in it
export function seedStore(be, id) {
  const at = storeOf(id); if (!at || !at.level) return;
  const first = { woodpile: 'oak_log', stone_stack: 'cobblestone', coal_heap: 'charcoal', sack_stack: 'wheat', earth_heap: 'dirt' }[at.kind];
  if (B[first] !== undefined) putOn(be, { id: B[first], n: LEVEL_AT[at.level - 1] });
}

const nameOf = (st) => ITEMS[st.id]?.display || ITEMS[st.id]?.name || '';
export function describeStore(be) {
  const n = storeCount(be), by = new Map();
  for (const s of be.items) if (s) by.set(nameOf(s), (by.get(nameOf(s)) || 0) + s.n);
  const top = [...by].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([k, v]) => `${v} ${k}`).join(', ');
  return `${KINDS[be.type].display}: ${n ? top : 'empty'}${by.size > 3 ? ', ...' : ''} (${n}/${STORE_SLOTS * 64})`;
}

// the use button on a placed pile. false: not ours (so a block can still be placed against it while sneaking)
export function useStore({ x, y, z, game, stack, click }) {
  const at = storeOf(game.world.get(x, y, z)); if (!at) return false;
  const p = game.player, held = stack || null;
  const fits = held && takes(at.kind, held);
  const carries = held && Array.isArray(held.items) && held.items.some((s) => takes(at.kind, s));
  if (p.sneak && held && !fits && !carries) return false;
  if (click === false) return true;   // a held button does one thing, never in-and-out by turns
  const be = game.blockEntity(x, y, z, at.kind);
  be.mine = true;
  let moved = 0, put = false;
  if (fits || carries) {
    put = true;
    if (p.sneak) moved = putAll(be, at.kind, p.inv);
    else if (fits) { moved = putOn(be, held); if (!(held.n > 0)) p.inv[p.sel] = null; }
    else moved = putAll(be, at.kind, [held]);
    if (carries && Array.isArray(held.items) && !held.items.length && freeContainer(held)) p.inv[p.sel] = null;
  } else if (p.sneak) {
    for (let k; (k = takeStack(be, p));) moved += k;
  } else moved = takeStack(be, p);
  if (moved) { game.audio?.place?.('wood'); syncStore(game, be, x, y, z, { player: true }); game.ui?.refresh?.(); }
  const full = put && !moved ? ' - full' : !put && !moved && storeCount(be) ? ' - no room in your pack' : '';
  game.ui?.toast?.(describeStore(be) + full);
  return true;
}
