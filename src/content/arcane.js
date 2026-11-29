// Magical architecture (blocks 33400-33429, orient: false; Leif 2026-11-29: "fences and walls and bridges like this; flying
// castles; magical structures", docs/art/reference/07-fences-bridges-flying.jpg). Worker-safe: no three.js, no document.
// The masonry tiles (balustrade_stone, flagstone, aether_stone, rune_stone) are rugged painters (src/rugged_set.js explicit,
// 8 variants each); the rest are drawn here. The places that use them: src/structgen/arcane.js (flying castles, rings,
// obelisks, portals, curtain walls, balustraded walks), gothic.js ramps, beauty.js bridges.
//   33400 stone_balustrade   turned balusters between a plinth and a rail; connects like a wall (src/connect.js 'balustrade'),
//                            a square capped post at ends, corners and tees
//   33401 balustrade_post    a square post with a moulded cap and a ball finial (balustrades join it)
//   33402 flagstone          worn, uneven flags of pale grey stone (paths, terraces, stairs)
//   33403 flagstone_path     a path of flags a sixteenth low, so the walk reads as laid stone
//   33404 flagstone_slab     a half block of flags
//   33405-33408 flagstone_stairs_0..3   stairs of flags (dir 0 +x high side, 1 -x, 2 +z, 3 -z)
//   33409 spiked_merlon      a gothic crenel tooth with an iron spike (the crown of a curtain wall)
//   33410 crowned_finial     a crowned stone finial: a shaft, a moulded ring and five crown points (gate peaks, posts)
//   33411 rune_stone         dark ashlar cut with glowing violet runes (light 9)
//   33412 soul_brazier       an iron brazier burning cold blue soul-light (light 15)
//   33413 hanging_roots      roots hanging from the underside of a floating island (cross, climbable)
//   33414 aether_stone       pale floating-island rock with faint violet seams (levitating slabs, island crusts)
//   33415 mist_fall          a veil of falling water, broken into spray (waterfalls off floating islands)
//   33416 gothic_tracery     pointed-arch tracery in a stone frame (gate heads, chapel windows; cutout)
import { registerBlock as R } from '../blocks.js';
import { addPainter } from '../textures.js';

const hex = h => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16), 255];
const sh = (c, f) => [Math.max(0, Math.min(255, c[0] * f)), Math.max(0, Math.min(255, c[1] * f)), Math.max(0, Math.min(255, c[2] * f)), c[3] ?? 255];
function paint(fn) {
  return (img, r) => {
    for (let i = 0; i < img.length; i++) img[i] = 0;
    const px = (x, y, c) => { if (x < 0 || y < 0 || x > 15 || y > 15) return; const i = (y * 16 + x) * 4; img[i] = c[0]; img[i + 1] = c[1]; img[i + 2] = c[2]; img[i + 3] = c[3] ?? 255; };
    fn(px, r);
  };
}
const IRON = [hex('#16151a'), hex('#26252c'), hex('#3c3a44'), hex('#5a5862')];
const SOUL = [hex('#1a3a6a'), hex('#2e6ac0'), hex('#5aa8f0'), hex('#a8e0ff'), hex('#e8f8ff')];
// the soul brazier: a dark iron bowl on three legs, cold blue fire leaping out of it (side tile; the top is the fire seen from above)
addPainter('soul_brazier', paint((px, r) => {
  for (let y = 0; y < 8; y++) for (let x = 3; x < 13; x++) {   // flames: tongues rising from the bowl, brightest at the root
    const tongue = Math.sin(x * 1.9 + r() * 0.6) * 2 + 4, h = 8 - y;
    if (h < tongue + (x === 7 || x === 8 ? 2 : 0)) px(x, y, SOUL[Math.min(4, Math.max(0, Math.round(1 + h / 2.2 + r() * 0.8)))]);
  }
  for (let x = 2; x < 14; x++) for (let y = 8; y < 11; y++) px(x, y, IRON[y === 8 ? 3 : y === 9 ? 2 : 1]);   // the bowl, a lit rim
  for (let x = 3; x < 13; x++) px(x, 11, IRON[0]);
  for (const x of [3, 7, 12]) for (let y = 12; y < 16; y++) px(x, y, IRON[y === 15 ? 0 : 1]);   // legs
  for (const x of [5, 9]) px(x, 9, sh(IRON[3], 1.2));   // rivets
}));
addPainter('soul_brazier_top', paint((px, r) => {
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
    const d = Math.hypot(x - 7.5, y - 7.5);
    if (d > 6.2) continue;
    px(x, y, d > 5.2 ? IRON[2] : SOUL[Math.min(4, Math.max(1, Math.round(4.4 - d * 0.6 + (r() - 0.5))))]);
  }
}));
// hanging roots: pale, knotted strands of different lengths, a few with a bead of earth
addPainter('hanging_roots', paint((px, r) => {
  const C = [hex('#3a2a1c'), hex('#5a4430'), hex('#7a6248'), hex('#9a8264')];
  for (let s = 0; s < 6; s++) {
    let x = 1 + s * 2.6 + r() * 1.4, L = 7 + Math.floor(r() * 9);
    for (let y = 0; y < L; y++) { px(Math.round(x), y, C[y === L - 1 ? 0 : 1 + ((y + s) % 3 === 0 ? 1 : 0) + (y < 3 ? 1 : 0) - (y > L - 3 ? 1 : 0)]); if (r() < 0.3) x += r() < 0.5 ? -0.7 : 0.7; }
    if (r() < 0.4) px(Math.round(x), L, hex('#2a1e14'));
  }
}));
// the falling veil: streaks of pale water with gaps (cutout), brighter where they catch the light
addPainter('mist_fall', paint((px, r) => {
  const W = [hex('#5a7a9a'), hex('#7a9ab8'), hex('#a0bcd4'), hex('#d4e4f0')];
  for (let x = 0; x < 16; x++) {
    const ph = r() * 16, gap = 3 + Math.floor(r() * 5);
    for (let y = 0; y < 16; y++) { const t = (y + ph) % 16; if (t < gap && r() < 0.8) continue; px(x, y, sh(W[(x * 7 + y * 3) % 5 === 0 ? 3 : 1 + ((x + (y >> 2)) & 1)], 0.9 + r() * 0.2)); }
  }
}));
// pointed-arch tracery: a stone frame, two lancets under a pointed head, dark glass between
addPainter('gothic_tracery', paint((px, r) => {
  const S = [hex('#3a3c46'), hex('#565864'), hex('#767884'), hex('#9a9ca8')];
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
    const frame = x < 1 || x > 14 || y > 14, mull = x === 7 || x === 8;
    const head = (cx) => { const dx = Math.abs(x - cx); return y < 7 && y > 1 + dx * 1.7; };   // pointed lancet heads
    const inL = (x >= 2 && x <= 5 && (y >= 7 || head(3.5))) || (x >= 10 && x <= 13 && (y >= 7 || head(11.5)));
    if (frame || mull || y === 15) px(x, y, sh(S[1 + ((x + y) % 3 === 0 ? 1 : 0)], 0.9 + r() * 0.15));
    else if (!inL) px(x, y, sh(S[(x + y) & 1 ? 2 : 1], 0.92 + r() * 0.14));
    // inside a lancet: open (cutout) so the sky shows through the tracery
  }
}));

const STONE = { hardness: 2, tool: 'pick', sound: 'stone', orient: false };
const thin = { shape: 'boxes', opaque: false, cutout: false, filter: 0 };
const BAL = 'balustrade_stone', FLAG = 'flagstone';
R(33400, 'stone_balustrade', { ...STONE, ...thin, tex: BAL, boxes: [[3, 0, 3, 13, 13, 13], [2, 13, 2, 14, 16, 14]], display: 'Stone Balustrade' });
R(33401, 'balustrade_post', { ...STONE, ...thin, tex: BAL, balPost: true, boxes: [[2, 0, 2, 14, 2, 14], [3, 2, 3, 13, 11, 13], [2, 11, 2, 14, 13, 14], [5, 13, 5, 11, 14, 11], [6, 14, 6, 10, 16, 10]], collide: [[2, 0, 2, 14, 24, 14]], display: 'Balustrade Post' });
R(33402, 'flagstone', { ...STONE, tex: FLAG, display: 'Flagstone' });
R(33403, 'flagstone_path', { ...STONE, ...thin, tex: FLAG, boxes: [[0, 0, 0, 16, 15, 16]], filter: 15, display: 'Flagstone Path' });
R(33404, 'flagstone_slab', { ...STONE, ...thin, tex: FLAG, boxes: [[0, 0, 0, 16, 8, 16]], display: 'Flagstone Slab' });
const stairBoxes = d => [[0, 0, 0, 16, 8, 16], [[8, 8, 0, 16, 16, 16], [0, 8, 0, 8, 16, 16], [0, 8, 8, 16, 16, 16], [0, 8, 0, 16, 16, 8]][d]];
for (let d = 0; d < 4; d++) R(33405 + d, `flagstone_stairs_${d}`, { ...STONE, ...thin, tex: FLAG, boxes: stairBoxes(d), drop: 33405, display: 'Flagstone Stairs', hidden: d > 0 });
R(33409, 'spiked_merlon', { ...STONE, ...thin, tex: BAL, boxes: [[1, 0, 1, 15, 9, 15], [3, 9, 3, 13, 11, 13], [6, 11, 6, 10, 14, 10], [7, 14, 7, 9, 16, 9]], display: 'Spiked Merlon' });
R(33410, 'crowned_finial', { ...STONE, ...thin, tex: BAL, boxes: [[4, 0, 4, 12, 3, 12], [5, 3, 5, 11, 9, 11], [3, 9, 3, 13, 11, 13], [3, 11, 3, 5, 15, 5], [11, 11, 3, 13, 15, 5], [3, 11, 11, 5, 15, 13], [11, 11, 11, 13, 15, 13], [7, 11, 7, 9, 16, 9]], display: 'Crowned Finial' });
R(33411, 'rune_stone', { ...STONE, hardness: 4, light: 9, display: 'Rune Stone' });
R(33412, 'soul_brazier', { ...thin, orient: false, tex: { top: 'soul_brazier_top', side: 'soul_brazier', bottom: 'soul_brazier' }, cutout: true, boxes: [[2, 0, 2, 14, 11, 14]], light: 15, hardness: 2, tool: 'pick', sound: 'stone', icon2d: true, display: 'Soul Brazier' });
R(33413, 'hanging_roots', { orient: false, shape: 'cross', solid: false, climb: true, hardness: 0.2, sound: 'grass', icon2d: true, replaceable: true, display: 'Hanging Roots' });
R(33414, 'aether_stone', { ...STONE, hardness: 3, display: 'Aether Stone' });
R(33415, 'mist_fall', { orient: false, opaque: false, cutout: true, solid: false, filter: 1, hardness: 0.2, sound: 'glass', drop: 0, replaceable: true, display: 'Falling Mist' });
R(33416, 'gothic_tracery', { ...STONE, opaque: false, cutout: true, filter: 1, display: 'Gothic Tracery' });

export const ARCANE_BLOCKS = ['stone_balustrade', 'balustrade_post', 'flagstone', 'flagstone_path', 'flagstone_slab', 'flagstone_stairs_0', 'spiked_merlon', 'crowned_finial', 'rune_stone', 'soul_brazier', 'hanging_roots', 'aether_stone', 'mist_fall', 'gothic_tracery'];
