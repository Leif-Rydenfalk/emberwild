// Which tiles get rugged masonry (src/rugged.js) and how. textures.js painterFor() asks ruggedFor(name, original)
// first, so these win over the older flat painters (and over content addPainter calls) without touching them.
// Hand-tuned materials below; every other *_bricks / *_tiles / cobble tile is derived automatically from its old
// painter's colours (identity kept: same hue family, darker, older, broken).
import { masonry, family, ramp, hex, MOSS, age } from './rugged.js';
import { mulberry } from './noise.js';

const R = (...h) => h.map(hex);
const B84 = { type: 'brick', bw: 8, bh: 4, jit: 1, split: 0.3, merge: 0.15 };
const B88 = { type: 'brick', bw: 8, courses: [8, 8], jit: 1, split: 0.45 };
const ASHLAR = { type: 'brick', bw: 8, courses: [5, 5, 6], jit: 2, split: 0.5, merge: 0.2, drift: true };   // castle wall: uneven courses

// stone (castle walls): cold slate blue-grey with warm and lichen-green stones among them
const STONE = ramp('#5a5c6a', 7, 0.3, 1.32), STONE_ALTS = [ramp('#5e564e', 7, 0.3, 1.3), ramp('#4f5850', 7, 0.3, 1.3), ramp('#4c5268', 7, 0.3, 1.32)];
const STONE_M = R('#09080e', '#15141c', '#25242e');
const stoneBricks = family({ key: 'stone_bricks', pal: STONE, alts: STONE_ALTS, altP: 0.35, mortar: STONE_M, layout: B88, soot: 0.8, salt: 0.2, lichen: 0.7, grime: 0.7 });
const cobble = family({ key: 'cobblestone', pal: ramp('#585a64', 7, 0.3, 1.34), alts: [ramp('#5c544a', 7, 0.3, 1.3), ramp('#4a4f5e', 7, 0.3, 1.34), ramp('#4f564c', 7, 0.3, 1.3)], altP: 0.35,
  mortar: R('#0a090c', '#181514', '#28231f'), layout: { type: 'cobble', n: [6, 9], minD: 4, gap: 0.6 }, tones: [0.4, 0.47, 0.54], rough: 0.12, rim: 0.65, soot: 0.25, lichen: 0.45, grime: 0.6, crack: 0.6, pits: 0.5 });
const clay = family({ key: 'bricks', pal: ramp('#7a3022', 7, 0.3, 1.3, 0.45, 0.25), alts: [ramp('#6a3a2a', 7, 0.3, 1.28), ramp('#8a3a26', 7, 0.3, 1.3), ramp('#4a2420', 7, 0.32, 1.3)], altP: 0.4,
  mortar: R('#120e10', '#2a2422', '#4a423c'), layout: B84, salt: 0.35, saltCol: [150, 138, 124, 255], soot: 0.9, lichen: 0.4, grime: 0.7 });
const ember = family({ key: 'ember_bricks', pal: ramp('#4a1a22', 7, 0.3, 1.35, 0.35, 0.22), alts: [ramp('#3a1420', 7, 0.3, 1.3), ramp('#58201c', 7, 0.3, 1.32)], altP: 0.35,
  mortar: R('#050203', '#0e0507', '#1c0a0c'), layout: B84, soot: 1.1, lichen: 0, salt: 0, grime: 0.8, glow: { cols: R('#a8361a', '#ff7a26', '#ffb04a'), n: 3 } });
const bloodEmber = family({ key: 'blood_ember_bricks', pal: ramp('#5a141a', 7, 0.3, 1.35, 0.3, 0.2), alts: [ramp('#46101a', 7, 0.3, 1.3)], altP: 0.3,
  mortar: R('#060203', '#120406', '#22080a'), layout: B84, soot: 1, lichen: 0, grime: 0.8, glow: { cols: R('#8a1a14', '#e0402a'), n: 2 } });

// roofs for the gothic castles: overlapping slates with a deep overlap shadow, cracked and missing slates, moss
const slateRoof = family({ key: 'slate_tiles', pal: ramp('#434a5e', 7, 0.3, 1.34, 0.5, 0.22), alts: [ramp('#3c4054', 7, 0.3, 1.3), ramp('#4a4c5a', 7, 0.3, 1.3), ramp('#3a4652', 7, 0.3, 1.3)], altP: 0.45,
  mortar: R('#07070c', '#101018', '#1c1c26'), layout: { type: 'shingle', bw: 5, bh: 4, jit: 1, split: 0 }, tones: [0.38, 0.46, 0.54, 0.62], rough: 0.12, soot: 0.5, lichen: 0.8, salt: 0, grime: 0.6, spall: 0.4, chip: 0.5, pits: 0.4 });
const clayRoof = family({ key: 'clay_tiles', pal: ramp('#7e3220', 7, 0.3, 1.3, 0.4, 0.25), alts: [ramp('#6a2e22', 7, 0.3, 1.3), ramp('#8a4428', 7, 0.3, 1.3)], altP: 0.4,
  mortar: R('#100a0a', '#1e1414', '#2e2220'), layout: { type: 'shingle', bw: 6, bh: 4, jit: 1, split: 0 }, soot: 0.6, lichen: 0.8, salt: 0, grime: 0.6, chip: 0.45, spall: 0.35, pits: 0.4 });

// magical architecture (src/content/arcane.js): pale balustrade ashlar, worn uneven flags, floating-island rock, rune-cut stone
const BAL_STONE = masonry({ key: 'balustrade_stone', pal: ramp('#8a8a90', 7, 0.3, 1.28), alts: [ramp('#8a8276', 7, 0.3, 1.26), ramp('#7c8478', 7, 0.3, 1.26)], altP: 0.3,
  mortar: R('#1a191e', '#2c2a30', '#46444a'), layout: { type: 'brick', bw: 16, courses: [5, 6, 5], jit: 1, split: 0.25, drift: true }, tones: [0.46, 0.52, 0.58], soot: 0.5, salt: 0.3, lichen: 0.9, grime: 0.8, crack: 0.8, chip: 0.6 });
const FLAGSTONE = masonry({ key: 'flagstone', pal: ramp('#6e6c70', 7, 0.3, 1.3), alts: [ramp('#706658', 7, 0.3, 1.28), ramp('#5e6660', 7, 0.3, 1.28), ramp('#646a7a', 7, 0.3, 1.3)], altP: 0.45,
  mortar: R('#0c0b0c', '#1c1a18', '#302c28'), layout: { type: 'cobble', n: [3, 5], minD: 6, gap: 0.45 }, tones: [0.4, 0.48, 0.56, 0.62], rough: 0.08, rim: 0.5, moss: 0.35, lichen: 0.7, grime: 0.9, crack: 1.1, pits: 0.8, chip: 0.7 });
const AETHER = masonry({ key: 'aether_stone', pal: ramp('#7c7a8c', 7, 0.3, 1.32, 0.55, 0.2), alts: [ramp('#6e6a82', 7, 0.3, 1.3), ramp('#848494', 7, 0.3, 1.3)], altP: 0.4,
  mortar: R('#0e0a18', '#1c1630', '#2e2648'), layout: { type: 'cobble', n: [5, 8], minD: 4, gap: 0.5 }, tones: [0.42, 0.5, 0.58], rough: 0.14, lichen: 0.3, grime: 0.5, crack: 0.8, glow: { cols: R('#6a3ac8', '#9a6af0', '#c8a8ff'), n: 3 } });
const RUNE_GLYPHS = [[[0, 0], [0, 1], [0, 2], [0, 3], [1, 1], [2, 0]], [[0, 0], [1, 1], [2, 2], [2, 0], [0, 2]], [[1, 0], [1, 1], [1, 2], [1, 3], [0, 1], [2, 2]], [[0, 0], [1, 0], [2, 0], [1, 1], [1, 2], [0, 3], [2, 3]], [[0, 3], [0, 2], [1, 1], [2, 0], [2, 1], [2, 2]]];
const RUNE = masonry({ key: 'rune_stone', pal: ramp('#3e3c4c', 7, 0.3, 1.3), alts: [ramp('#3a3446', 7, 0.3, 1.3)], altP: 0.3, mortar: R('#06050a', '#0e0c14', '#1a1824'),
  layout: { type: 'brick', bw: 16, courses: [8, 8], jit: 0, split: 0 }, soot: 0.6, lichen: 0.2, grime: 0.6,
  after: (img, r, k, { put }) => {   // two glowing glyphs cut into the faces, a dim halo round each stroke
    const G = R('#4a1e8a', '#8a4ae8', '#d0b0ff');
    for (const [ox, oy] of [[2 + (k & 1) * 6, 2], [8 - (k & 1) * 5, 10]]) {
      const g = RUNE_GLYPHS[(k * 3 + ox) % RUNE_GLYPHS.length];
      for (const [gx, gy] of g) { put(ox + gx, oy + gy, G[r() < 0.75 ? 2 : 1]); put(ox + gx + 1, oy + gy + 1, G[0]); }
    }
  } });
const MUD_M = R('#140e0a', '#261c16', '#3c2e24');
const explicit = {
  cobblestone: cobble.plain, mossy_cobblestone: cobble.mossy,
  stone_bricks: stoneBricks.plain, mossy_stone_bricks: stoneBricks.mossy, cracked_stone_bricks: stoneBricks.cracked,
  bricks: clay.plain,
  ember_bricks: ember.plain, cracked_ember_bricks: ember.cracked,
  blood_ember_bricks: bloodEmber.plain,
  slate_tiles: slateRoof.plain, clay_tiles: clayRoof.plain,
  balustrade_stone: BAL_STONE, flagstone: FLAGSTONE, aether_stone: AETHER, rune_stone: RUNE,
  mud_bricks: masonry({ key: 'mud_bricks', pal: ramp('#6e4a32', 7, 0.32, 1.3), alts: [ramp('#5e4230', 7, 0.32, 1.3), ramp('#7a5236', 7, 0.32, 1.28)], altP: 0.4, mortar: MUD_M, layout: B84, salt: 0.3, lichen: 0.5, crack: 1.3 }),
};

// ---- automatic: derive a spec from the old painter's colours ----
const AUTO = /(^|_)(bricks|cobblestone|tiles)$/;
const SKIP = /glazed|painted|chiseled|gilded|carved|white_|_wool/;
const BIG = /^(cracked_|mossy_)?(tidestone|duskstone|quartz|gloomrock|umbral|abyssal_basalt|primeval|cloudstone|calcite|cinderstone|hush|hold|bone|resin|tuff|lumen|pale)_bricks$/;
const cache = new Map();
function sample(orig) {
  const img = new Uint8ClampedArray(1024).fill(255); orig(img, mulberry(12345), 0);
  const px = []; for (let i = 0; i < 256; i++) if (img[i * 4 + 3] > 8) px.push([img[i * 4], img[i * 4 + 1], img[i * 4 + 2]]);
  const L = c => c[0] * 0.3 + c[1] * 0.59 + c[2] * 0.11; px.sort((a, b) => L(a) - L(b));
  const avg = a => [0, 1, 2].map(c => a.reduce((s, p) => s + p[c], 0) / Math.max(1, a.length));
  const n = px.length, dark = avg(px.slice(0, Math.max(1, (n * 0.12) | 0))), body = avg(px.slice((n * 0.3) | 0, (n * 0.9) | 0));
  return { dark, body, L: L(body) / 255 };
}
const toHex = c => '#' + c.map(v => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');
function auto(name, orig) {
  const fam = name.replace(/^(cracked|mossy)_/, ''), kind = name.startsWith('cracked_') ? 'cracked' : name.startsWith('mossy_') ? 'mossy' : 'plain';
  const s = sample(orig);
  // darker and older: pull very light materials down more (pale / quartz / calcite stay readable as pale stone)
  const dk = s.L > 0.7 ? 0.7 : s.L > 0.45 ? 0.8 : 0.9;
  const body = s.body.map(v => v * dk), hueW = [body[0] * 1.06, body[1] * 0.98, body[2] * 0.9], hueC = [body[0] * 0.92, body[1] * 0.96, body[2] * 1.08];
  const tilesL = /_tiles$/.test(fam);
  const spec = {
    key: fam, pal: ramp(toHex(body), 7, 0.32, 1.3), alts: [ramp(toHex(hueW), 7, 0.32, 1.28), ramp(toHex(hueC), 7, 0.32, 1.3)], altP: 0.35,
    mortar: [s.dark.map(v => v * 0.45), s.dark.map(v => v * 0.7), s.dark.map(v => v * 1.0)].map(c => [...c.map(Math.round), 255]),
    layout: tilesL ? { type: 'brick', bw: 8, courses: [8, 8], jit: 0, split: 0 } : BIG.test(name) ? B88 : B84,
    salt: s.L > 0.35 ? 0.25 : 0, lichen: 0.6, soot: 0.8, grime: 0.7,
  };
  return family(spec)[kind];
}
// natural / metal tiles: the original painter (the art director's stone, the dirt, sand ...) aged: darker with a
// gentle S, cooler shadows, grime zones, a few cracks and pits; same identity, older world
const AGED = {
  stone: { dark: 0.78, crack: 0.5, cool: 0.45 }, cobbled_duskstone: { dark: 0.85 },
  granite: { dark: 0.84 }, diorite: { dark: 0.8 }, andesite: { dark: 0.84 }, tuff: { dark: 0.85 }, calcite: { dark: 0.8, crack: 0.3 },
  gloomrock: { dark: 0.86 }, duskstone: { dark: 0.86 }, umbral_stone: { dark: 0.88 }, soot_stone: { dark: 0.9 }, abyssal_basalt: { dark: 0.86 }, abyssal_basalt_top: { dark: 0.86 },
  primeval_stone: { dark: 0.86 }, cinderstone: { dark: 0.86 }, palestone: { dark: 0.8 }, bedrock: { dark: 0.9 },
  dirt: { dark: 0.86, crack: 0, pits: 0.3, grime: 0.4, cool: 0.2 }, mud: { dark: 0.86, crack: 0, pits: 0.2 }, ashsoil: { dark: 0.88, crack: 0 },
  gravel: { dark: 0.82, crack: 0, pits: 0.2, grime: 0.5 }, sand: { dark: 0.8, crack: 0, pits: 0, grime: 0.35, cool: 0.15, sat: 0.9 }, red_sand: { dark: 0.88, crack: 0, pits: 0, grime: 0.35 },
  clay: { dark: 0.86, crack: 0.2 }, smooth_stone: { dark: 0.8, crack: 0.4 },
  // wooden furniture: frames and books sink into the dark-wood palette (no variants: one look per block type)
  bookshelf: { dark: 0.76, sat: 0.78, crack: 0, pits: 0.2, nv: 1 }, bookshelf_few: { dark: 0.76, sat: 0.78, crack: 0, nv: 1 }, bookshelf_bare: { dark: 0.8, crack: 0, nv: 1 },
  crafting_top: { dark: 0.86, crack: 0, pits: 0.3, nv: 1 }, crafting_side: { dark: 0.86, crack: 0, pits: 0.3, nv: 1 }, crafting_front: { dark: 0.86, crack: 0, pits: 0.3, nv: 1 },
  birch_log: { dark: 0.8, crack: 0, pits: 0.3, grime: 0.6, cool: 0.25, nv: 1 },   // pale bark, aged (its 8 variants come from the log rule)
  glass: { dark: 0.7, crack: 0, pits: 0, grime: 0.5, cool: 0.2, nv: 1 },   // an old, darkened frame; the pane stays clear
  chest_top: { dark: 0.84, crack: 0, nv: 1 }, chest_side: { dark: 0.84, crack: 0, nv: 1 }, chest_front: { dark: 0.84, crack: 0, nv: 1 },
};
const agedCache = new Map();
export function ruggedFor(name, orig) {
  if (explicit[name]) return explicit[name];
  if (AGED[name] && orig) { let p = agedCache.get(name); if (!p) { p = age(orig, AGED[name]); agedCache.set(name, p); } return p; }
  if (!AUTO.test(name) || SKIP.test(name) || !orig) return null;
  let p = cache.get(name); if (p === undefined) { try { p = auto(name, orig); } catch (e) { p = null; } cache.set(name, p); }
  return p;
}
// names that get 8 variants (rugged masonry): the shader picks one per block position, so walls never repeat
export const RUGGED_VARIANT = n => !!explicit[n] || (!!AGED[n] && !AGED[n].nv) || (AUTO.test(n) && !SKIP.test(n));
export { MOSS };
