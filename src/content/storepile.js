// Store pile blocks (rules: src/storepile.js), ids 37600-37689: five kinds, each 0..8 full, lying along x or z.
// Only the empty x block is an item; the fuller ones are what a placed pile turns into (hidden, drop the base).
import { BLOCKS, registerBlock as R, tex, BY_NAME as B } from '../blocks.js';
import { addPainter } from '../textures.js';
import { BE_TYPES, BE_TICK, HOOKS } from '../registry.js';
import { KINDS, KIND_NAMES, LEVELS, STORE_SLOTS, storeIdFor, syncStore, useStore } from '../storepile.js';

// sixteen round log ends on a 4x4 grid: every log box shows its own rings
addPainter('woodpile_end', (img, r) => {
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
    const i = (y * 16 + x) * 4, dx = (x & 3) - 1.5, dy = (y & 3) - 1.5, d = Math.abs(dx) + Math.abs(dy);
    const c = d >= 3 ? [58, 40, 24] : d >= 2 ? [104, 76, 44] : d >= 1 && (dx > 0 || dy > 0) ? [176, 136, 84] : [204, 166, 108];
    const f = 0.9 + r() * 0.18;
    img[i] = c[0] * f; img[i + 1] = c[1] * f; img[i + 2] = c[2] * f; img[i + 3] = 255;
  }
});
// sacking: coarse weave with a tied seam
addPainter('sack_cloth', (img, r) => {
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
    const i = (y * 16 + x) * 4, seam = (y & 7) === 1, f = (0.86 + r() * 0.16) * (((x ^ y) & 1) ? 1 : 0.9) * (seam ? 0.66 : 1);
    img[i] = 186 * f; img[i + 1] = 152 * f; img[i + 2] = 100 * f; img[i + 3] = 255;
  }
});

// the shape for a level, logs/stones along z (turned for x)
function logs(level) {
  if (!level) return [[1, 0, 1, 4, 2, 15], [12, 0, 1, 15, 2, 15]];   // two bare rails: a place to stack on
  const out = [];
  for (let k = 0; k < level * 2; k++) {
    const c = k % 4, r = (k / 4) | 0;
    out.push([c * 4, r * 4, (c + r) & 1, c * 4 + 4, r * 4 + 4, 16 - ((c * 3 + r) & 1)]);   // uneven ends, as stacked by hand
  }
  return out;
}
function blocksOf(level) {   // cut stone: two courses per two levels, joints staggered
  if (!level) return [[1, 0, 1, 15, 1, 15]];
  const out = [];
  for (let k = 0; k < level * 2; k++) {
    const course = (k / 4) | 0, c = k & 1, d = (k >> 1) & 1, s = course & 1;
    out.push([c * 8 + (s & d), course * 4, d * 8 + (s & c), c * 8 + 8 - (!s & d), course * 4 + 4, d * 8 + 8 - (!s & c)]);
  }
  return out;
}
function heapOf(level) {   // a heap: broad below, narrower above, as tall as it is full
  if (!level) return [[2, 0, 2, 14, 1, 14]];
  const h = level * 2, out = [[0, 0, 0, 16, Math.min(h, 6), 16]];
  if (h > 6) out.push([2, 6, 2, 14, Math.min(h, 11), 14]);
  if (h > 11) out.push([4, 11, 4, 12, h, 12]);
  return out;
}
const LOOK = {
  woodpile: { boxes: logs, side: 'oak_log', end: 'woodpile_end', sound: 'wood', tool: 'axe', icon: 'woodpile_end' },
  stone_stack: { boxes: blocksOf, side: 'cobblestone', end: 'cobblestone', sound: 'stone', icon: 'cobblestone' },
  coal_heap: { boxes: heapOf, side: 'coal_block', end: 'coal_block', sound: 'stone', icon: 'coal_block' },
  sack_stack: { boxes: blocksOf, side: 'sack_cloth', end: 'sack_cloth', sound: 'wool', icon: 'sack_cloth' },
  earth_heap: { boxes: heapOf, side: 'dirt', end: 'dirt', sound: 'gravel', icon: 'dirt' },
};
const turn = (b) => [b[2], b[1], b[0], b[5], b[4], b[3]];

for (const kind of KIND_NAMES) {
  const L = LOOK[kind], base = storeIdFor(kind, 0, 0);
  for (const axis of [0, 1]) for (let level = 0; level <= LEVELS; level++) {
    const id = storeIdFor(kind, level, axis), first = id === base;
    const boxes = axis ? L.boxes(level) : L.boxes(level).map(turn);
    const d = R(id, first ? kind : `${kind}_${axis ? 'z' : 'x'}${level}`, {
      tex: { top: L.side, side: L.side, bottom: L.side }, icon: L.icon, icon2d: true, shape: 'boxes', boxes,
      opaque: false, filter: 0, orient: false, solid: level > 0, hardness: 1, tool: L.tool, sound: L.sound,
      flammable: 0, waterlog: false, ui: kind, sneakUse: true, drop: base, display: KINDS[kind].display,
      creative: first, hidden: !first,
      onUse: useStore,
      // made or not, the entity must exist when the pile goes, so that what it shows is what falls out
      onBreak: ({ x, y, z, game }) => { game.blockEntity?.(x, y, z, kind); return true; },
      onPlace: ({ x, y, z, game }) => {
        const k = game.beKey?.(x, y, z), old = game.blockEntities?.get(k);   // left by something that took a block away
        if (old && old.type !== kind) { for (const st of old.items || old.slots || []) if (st) game.dropStack?.(st, x + 0.5, y + 1, z + 0.5); game.blockEntities.delete(k); }
        // what is placed from the hand starts empty: a full shape got as an item must never make goods
        let cur = game.world.get(x, y, z);
        const at = BLOCKS[cur]?.store;
        if (at?.level) game.world.set(x, y, z, (cur = storeIdFor(kind, 0, at.axis)), { player: true });
        const f = game.facing?.();
        if (f && !f.xMajor && cur === base) game.world.set(x, y, z, storeIdFor(kind, 0, 1), { player: true });   // logs point the way you face
      },
    });
    d.store = { kind, level, axis };
    if (!first) d.orientBase = base;
    // ends on the two faces the things point at (faces: +x, -x, +y, -y, +z, -z); the grain runs along them
    const side = d.tiles.side, end = tex(L.end);
    d.ftiles = axis ? [side, side, side, side, end, end] : [end, end, side, side, side, side];
    d.frot = axis ? 0 : 1; d.frotSide = axis ? [1, 1, 0, 0, 0, 0] : [0, 0, 0, 0, 1, 1];
  }
  BE_TYPES[kind] = () => ({ items: new Array(STORE_SLOTS).fill(null) });
  // funnels and droppers change the entity without knowing the shape
  BE_TICK[kind] = (game, be, x, y, z) => { if (game.ticks % 8 === 0) syncStore(game, be, x, y, z); };
}

HOOKS.recipes.push(({ shapeless }) => {
  const of = { woodpile: 'oak_log', stone_stack: 'cobblestone', coal_heap: 'coal', sack_stack: 'wheat', earth_heap: 'dirt' };
  const also = { woodpile: ['birch_log', 'pine_log', 'amberwood_log', 'duskwood_log', 'canopy_log', 'gloam_log', 'elder_log', 'veil_log'], coal_heap: ['charcoal'] };
  for (const kind of KIND_NAMES) for (const n of [of[kind], ...(also[kind] || [])]) if (B[n] !== undefined && B.stick !== undefined) shapeless([B.stick, B.stick, B.stick, B[n]], B[kind], 1);
});
