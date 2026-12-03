// Block emanations: what every block radiates into its surroundings, as a small aspect vector (the shared
// vocabulary of src/magic/aspects.js). Leif: "all blocks have an effects system on their surroundings, so that
// your home becomes what you build it to be." Derived by rules from the material record (src/materials.js:
// aspects, warmth, conductivity, rarity, the hidden magic polarity) plus the block's own light, with a small
// data table of special blocks that speak louder (books = lore, fire = hearth, flowers = life, bones = dark ...).
// Natural terrain (stone, dirt, sand, ores, water) is silent, so the open world is a neutral field and only what
// grows or is built shapes a place. Pure module (no document, no three.js); nothing here is ever shown.
import { ITEMS } from '../blocks.js';
import { shelfLikeId } from '../shelflook.js';
import { materialOf } from '../materials.js';
import { ASPECT_KEYS } from './aspects.js';

export const EMAN_VERSION = 2;
export const TRACE = 2e-4;                     // the faint total of a silent block's profile
export const AK = ASPECT_KEYS;                       // index order of the packed vectors
export const AI = Object.fromEntries(AK.map((k, i) => [k, i]));

// Special blocks: [test on name, aspects]. First match wins; it is added on top of the material-derived part.
// Strengths: 0.05 whisper, 0.2 clear voice, 0.5+ a block that defines a room on its own.
export const SPECIAL = [
  [/^spawner_cage$/, { dark: 1.0, decay: 0.35 }],
  [/^embersteel_block$/, { warmth: 0.3, might: 0.15, ward: 0.05 }],               // the deep forge's metal                                         // a monster cage: the strongest dark
  [/^soul_anchor_(\d)$/, { dark: 0.45, binding: 0.15 }],                           // charged anchors: see SOUL below
  [/^soul_anchor$|^soul_(lantern|torch|campfire)|hanging_soul_lantern|^soul_/, { dark: 0.35, binding: 0.12 }],
  [/^banner_sable_|^black_banner$/, { dark: 0.3, might: 0.08, binding: 0.05 }],      // the empires' black banners: seats grow dark
  [/^banner_(crimson|red)|^red_banner$/, { might: 0.12, warmth: 0.04 }], [/^banner_azure|^blue_banner$/, { ward: 0.1, sight: 0.04 }],
  [/skull/, { dark: 0.5, decay: 0.15 }],
  [/^hunger_altar$/, { dark: 0.6, might: 0.15, binding: 0.1 }],                        // the evil altar: a room of the Hunger on its own
  [/_head$/, { dark: 0.35, decay: 0.1, might: 0.05 }],                                 // a slain creature's head on the wall
  [/^bone_bricks$/, { dark: 0.12, decay: 0.05 }],
  [/^beacon$/, { light: 0.35, ward: 0.15, luck: 0.1 }],                                // a beacon: the strongest light a home can raise
  [/^conduit$/, { light: 0.15, breath: 0.2, ward: 0.05 }],
  [/^verdant_block$|^emerald_block$/, { life: 0.2, luck: 0.15 }],
  [/^glimmer_block$|^redstone_block$/, { sight: 0.1, haste: 0.08 }],
  [/^ancient_bone_block$|bone_block|^bone_pile$/, { dark: 0.3, decay: 0.12 }],
  [/^rift_frame|void_crystal|^obsidian$|gloom_?lantern/, { dark: 0.3, sight: 0.08 }],
  [/^bookshelf$|chiseled_bookshelf/, { lore: 0.35, sight: 0.04 }],
  [/^lectern$/, { lore: 0.3 }],
  [/^arcane_table$/, { lore: 0.25, light: 0.08 }],
  [/^altar_stone$/, { lore: 0.2, light: 0.1, ward: 0.05 }],
  [/^campfire$|^fire_\d|fireplace|^kiln_lit$|^blast_kiln_lit$|hearth/, { warmth: 0.4, mend: 0.04, comfort: 0.08 }],
  [/^candle/, { warmth: 0.12, light: 0.06, lore: 0.03 }],
  [/lantern|^torch$|_torch$|lamp_lit$|^glow_lamp$/, { warmth: 0.08, light: 0.08 }],
  [/^bed$|^bed_(head|foot)/, { comfort: 0.4, mend: 0.04 }],
  [/_wool$/, { comfort: 0.1, warmth: 0.05 }],
  [/_carpet$/, { comfort: 0.08, warmth: 0.03 }],
  [/^flower_pot$|_pot_/, { life: 0.1 }],
  [/^wooden_pot$|^cooking_pot$/, { nourish: 0.12, warmth: 0.05 }],
  [/^brewing_stand$|^cauldron$/, { lore: 0.06, cleanse: 0.06 }],
  [/^gold_block$|^raw_gold_block$/, { luck: 0.35, light: 0.08 }],
  [/^(skycrystal|lumen|ember_quartz|azurite|verdant|heartstone)_block$/, { light: 0.2, sight: 0.1, luck: 0.06 }],
  [/crystal_cluster|^cave_crystal$|^lumen_bricks|^lumen_pillar|lumen/, { light: 0.15, sight: 0.08 }],
  [/^iron_block$|^iron_bars$|^iron_chain$|^iron_door|^iron_trapdoor|^anvil$|_anvil$/, { ward: 0.12 }],
  [/^banner_gold/, { luck: 0.08, ward: 0.04 }],
  [/^weapon_rack$/, { might: 0.1, ward: 0.04 }],
  [/chest$/, { comfort: 0.02 }],
  [/^hearth_bell$/, { ward: 0.15, comfort: 0.05 }],
  [/^withered_|^dead_bush$|^ashen_|^ash_|blighted/, { decay: 0.08, dark: 0.04 }],
];
// Wealth: the power a block lends a place (Leif: "enchanting is something you grow over time: your collected
// wealth, in blocks"). Rules from the material (rare, crafted, precious = stronger), these overrides on top.
// The area's summed power (field.power) is what deepens enchanting beyond the bookshelves' classic reach.
export const WEALTH = [
  [/^embersteel_block$/, 1.0], [/^skycrystal_block$|^diamond_block$/, 0.9], [/^beacon$/, 0.8], [/^gold_block$/, 0.6], [/^verdant_block$|^emerald_block$/, 0.5], [/^conduit$/, 0.4], [/^hunger_altar$/, 0.35], [/^glimmer_block$/, 0.2], [/_head$/, 0.2], [/^(azurite|lumen|copper)_block$/, 0.3], [/^raw_gold_block$/, 0.3],
  [/^iron_block$/, 0.25], [/^gilded_/, 0.3], [/^quartz_block$|quartz_(pillar|bricks)/, 0.18], [/crystal_cluster|^cave_crystal$|^void_crystal$/, 0.15],
  [/skull/, 0.3], [/^soul_anchor|soul_/, 0.3], [/^ancient_bone_block$|bone_block/, 0.08], [/^bone_pile$/, 0.05], [/^banner_/, 0.1], [/_glazed_tiles$/, 0.1], [/_fired_clay$|^fired_clay$/, 0.04], [/^polished_|^chiseled_|_pillar$/, 0.05],
  [/^candle/, 0.05], [/^bookshelf$|^lectern$/, 0.08], [/^arcane_table$|^altar_stone$/, 0.15], [/^set_elixir_/, 0.12], [/^spawner_cage$/, 0.3],
];
// classes of the material record that are terrain: silent unless a special rule speaks for them
const SILENT = new Set(['stone', 'cobble', 'ore', 'sand', 'gravel', 'dirt', 'earth', 'clay', 'snow', 'ice', 'fluid', 'block']);
const LIVING = new Set(['flower', 'mushroom', 'leaves', 'sapling', 'moss', 'plant', 'crop', 'seed']);
const BUILT = new Set(['planks', 'log', 'wooden', 'wooden_slab', 'wool', 'carpet', 'cloth', 'glass', 'metal', 'ingot', 'gem', 'bone', 'hide', 'paper', 'fibre']);

const cache = new Map();   // id -> { v: Float32Array, nz: [[index, value] ...], light, mag } or null
export function clearEmanationCache() { cache.clear(); }

// the emanation of a block id: packed vector + its nonzero entries (null for silent blocks and air)
export function emanationOf(id) {
  if (cache.has(id)) return cache.get(id);
  const like = shelfLikeId(id), out = like !== id ? emanationOf(like) : compute(id);
  cache.set(id, out);
  return out;
}
function compute(id) {
  const d = ITEMS[id];
  if (!d || !d.isBlock || id <= 0 || d.name === 'air') return null;
  const v = new Float32Array(AK.length), add = (k, x) => { if (AI[k] !== undefined) v[AI[k]] += x; };
  const n = d.name, m = materialOf(id), leaves = !!d.leaves || /_leaves(_\d+)?$/.test(n);
  // living = what grows (flowers, shrubs, crops, saplings, leaves); solid ground blocks (grass, moss) are terrain
  const cls0 = m?.cls, living = LIVING.has(cls0) && (!d.solid || leaves) || (d.shape === 'cross' && !d.solid && cls0 !== 'fluid');
  const cls = living ? 'plant' : LIVING.has(cls0) ? 'earth' : cls0;
  const silent = SILENT.has(cls) && !(d.light > 0);
  if (m && !silent) {
    // the material's own aspects speak in proportion to how rare / crafted the thing is
    const loud = living ? (leaves ? 0.3 : 2) : BUILT.has(cls) ? 1.2 + 4 * Math.max(0, (m.rarity || 0) - 0.15) : 0.6 + 3 * Math.max(0, (m.rarity || 0) - 0.2);
    for (const k in m.aspects) add(k, m.aspects[k] * loud);
    // properties: warm materials (wood, cloth, hide) warm a room; conductive rare ones carry sight
    if (BUILT.has(cls)) add('warmth', Math.max(0, (m.warmth || 0) - 0.35) * 0.05);
    if (BUILT.has(cls) && (m.conductivity || 0) > 0.45) add('sight', ((m.conductivity || 0) - 0.45) * 0.06);
    if (cls === 'wool' || cls === 'carpet' || cls === 'cloth' || cls === 'hide') add('comfort', 0.04);
    if (living) add('life', leaves ? 0.003 : cls0 === 'crop' || cls0 === 'seed' ? 0.04 : 0.1);
    // the hidden polarity: rare things lean light or dark a little
    const pw = Math.max(0, (m.power || 0) - 0.3) * 0.15;
    if (pw > 0 && m.polarity > 0.2) add('light', pw * m.polarity); else if (pw > 0 && m.polarity < -0.2) add('dark', -pw * m.polarity);
  }
  // own light: every light source brightens a place (its warmth comes from the special table)
  if (d.light > 0 && !/^spawner_cage$/.test(n)) add('light', (d.light / 15) * 0.1);
  for (const [re, asp] of SPECIAL) if (re.test(n)) { for (const k in asp) add(k, asp[k]); break; }
  if (d.emits) for (const k in d.emits) add(k, d.emits[k]);
  const sa = /^soul_anchor_(\d)$/.exec(n); if (sa) { add('dark', 0.12 * +sa[1]); add('binding', 0.04 * +sa[1]); }   // each charge deepens it   // data on the def (elixir flasks, mods)
  // wealth: precious and rare built materials lend power; terrain lends none
  let pow = 0;
  const wr = WEALTH.find(([re]) => re.test(n));
  if (wr) pow = wr[1];
  else if (m && !silent && (BUILT.has(cls) || cls === 'gem' || cls === 'metal')) pow = Math.max(0, (m.rarity || 0) - 0.25) * 0.4;
  if (d.power !== undefined) pow = d.power;
  const nz = []; let mag = 0;
  for (let i = 0; i < v.length; i++) if (v[i] > 1e-4) { v[i] = +v[i].toFixed(4); nz.push([i, v[i]]); mag += v[i]; }
  if (nz.length || pow > 0) return { v, nz, light: d.light || 0, mag: +mag.toFixed(4), pow: +pow.toFixed(4) };
  // every block does something (Leif): the silent ones (terrain, plain stone, dirt) keep a faint TRACE of their
  // material's aspects. Too small to move a field in the open world (the field skips traces for speed) or a
  // base (base.js weighs them at a tenth), but it is theirs: essence, elixirs and future rules can read it.
  const tv = new Float32Array(AK.length), src = m && Object.keys(m.aspects || {}).length ? m.aspects : { binding: 1 };
  let s = 0; for (const k in src) if (AI[k] !== undefined) s += Math.abs(src[k]);
  const tnz = []; let tm = 0;
  for (const k in src) if (AI[k] !== undefined && s > 0) { const x = +(TRACE * Math.abs(src[k]) / s).toFixed(6); if (x > 0) { tv[AI[k]] = x; tnz.push([AI[k], x]); tm += x; } }
  return { v: tv, nz: tnz, light: d.light || 0, mag: +tm.toFixed(6), pow: 0, trace: true };
}
// readable form for tests and the README table
export const powerOf = id => emanationOf(id)?.pow || 0;
// one number for "how much a block does": its aspect voice plus twice its wealth (the sorted coverage table)
export const strengthOf = id => { const e = emanationOf(id); return e ? +(e.mag + 2 * (e.pow || 0)).toFixed(6) : 0; };
export function emanationAspects(id) {
  const e = emanationOf(id); if (!e) return {};
  const o = {}; for (const [i, x] of e.nz) o[AK[i]] = x; return o;
}
