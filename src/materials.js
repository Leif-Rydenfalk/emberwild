// Materials: every block and item gets material TAGS (what classic recipes accept as "any planks", "any
// cobble-like", "any wool" ...) and a material PROPERTY record (hardness, density, toughness, flexibility,
// grain, warmth, conductivity, aspects, rarity). Leif: "we can only have this much block and plant variety if
// the blocks are interchangeable in the recipes and it uses the effect system and has different effects based
// on material properties, hardness, quality etc. it's possible to interchange but it's not the best."
//
// - Tags are rules over the registry by name and def flags; tag(name) is a LIVE id array (recipes keep it as a
//   key value, matching uses its Set), refreshed when the registry grows (flora, imports, mods).
// - materialOf(id) derives the record by rules: per class base, then per family (each wood family from its
//   flora DNA: heartwood, climate, bark), per stone (hardness, depth, name hints), metals and gems by table,
//   a seeded per-name wobble, aspects from src/magic/aspects.js and the hidden magic number (src/magic.js).
//   Rare and exotic materials come out a little better. Oak, cobblestone, iron, gold, skycrystal, embersteel,
//   leather and flint are the references: a tool made of its tier's reference has exactly the classic stats.
// - Crafted gear carries `stack.mat = { v, of, q, f: { dur, spd, dmg, ench, tough }, asp }` (like pot foods
//   carry stack.food): factors around the classic tier values, never outside +-10%, and a whisper of aspects.
//   statDef(stack) is the read path (mining, attack, armour, wear, enchanting, tooltip): the item def with the
//   per-stack numbers on top (classic base from src/balance.js x material factor).
// Pure module (no document, no three.js). Nothing here is ever shown before the player has tried the thing.
import { ITEMS, BY_NAME } from './blocks.js';
import { magicOf } from './magic.js';
import { seedFromString, mulberry } from './noise.js';
import { FAMILY_DEFS } from './flora/materials.js';
import { FLOWERS } from './flora/plants.js';
import { magicToAspects, roundAspects, ASPECTS } from './magic/aspects.js';

export const MAT_VERSION = 1;
export const BAND = 0.1;                 // per-stack stats stay within +-10% of the classic tier values
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const r3 = v => +v.toFixed(3);

// ---------------------------------------------------------------- tags
// [tag, test(def, name)]; a def gets every tag whose test passes. Order only matters for primaryClass.
const re = (x) => (d, n) => x.test(n);
const FLOWER_RE = /_flower$|^bluebell$|^meadow_daisy$|^flower_(?!pot)|^tall_(foxspire|sun_crown|tiger_lily|hollycup|torch_lily|giant_globe|starlight_spire)$/;
const COBBLE = new Set(['cobblestone', 'mossy_cobblestone', 'cobbled_duskstone', 'soot_stone', 'gloomrock', 'umbral_stone', 'abyssal_basalt', 'primeval_stone', 'granite', 'diorite', 'andesite', 'tuff']);
const GEMS = /^(azurite|skycrystal|ember_quartz|verdant_gem|heartstone|lumen_shard|cave_crystal_shard|tide_crystals|tide_shard|hush_shard|rift_pearl|triad_star)$/;
const isWoodSound = d => d.sound === 'wood' || d.tool === 'axe';
export const TAG_RULES = [
  ['log', (d, n) => d.isBlock && isWoodSound(d) && (/(_log|_bark|_stem|_wood)$/.test(n) || n === 'cane_bundle' || n === 'hewn_cane_bundle')],
  ['planks', re(/_planks$/)],
  ['stick', (d, n) => n === 'stick'],
  ['leaves', (d, n) => d.isBlock && (!!d.leaves || /_leaves(_\d+)?$/.test(n))],
  ['sapling', re(/_sapling$|^rooted_seedling$/)],
  ['wooden_slab', (d, n) => d.isBlock && isWoodSound(d) && /_slab$/.test(n)],
  ['wooden', (d, n) => isWoodSound(d) && d.isBlock || /^wooden_|^oak_door$|_door$/.test(n) && !/iron|copper/.test(n)],
  ['cobble', (d, n) => COBBLE.has(n) || /^cobbled_/.test(n)],
  ['stone', (d, n) => d.isBlock && d.tool === 'pick' && d.sound === 'stone' && !/_ore$|^ore_|lantern|portal|frame|cage|kiln|anvil|bell|copper|iron|gold|_block$|glass/.test(n) || n === 'quartz_block'],
  ['sand', re(/^(red_)?sand$/)],
  ['gravel', re(/gravel$/)],
  ['dirt', re(/^(dirt|coarse_dirt|mud|packed_mud|rich_soil|ashsoil)$/)],
  ['clay', re(/^clay$|^clay_lump$|fired_clay$|_clay$|^brick$/)],
  ['wool', re(/_wool$/)],
  ['carpet', re(/_carpet$/)],
  ['dye', (d) => !!d.dye],
  ['flower', (d, n) => !!d.flower && d.tall !== 'top' || FLOWER_RE.test(n) && !/_top$|_in_grass/.test(n)],
  ['mushroom', (d, n) => /^(red|brown)_mushroom$|toadstool|^tan_cap$|^ink_cap$|chanterelle|glowshroom|^violet_glowcap$|^glowcap$/.test(n)],
  ['moss', re(/^moss_block$|^hanging_vines?$|^glow_moss$|^deep_moss$/)],
  ['fibre', re(/^(string|straw|rope|silk_web)$/)],
  ['string', re(/^string$/)],
  ['coal', re(/^(coal|charcoal)$/)],
  ['ingot', re(/_ingot$/)],
  ['metal', (d, n) => /_ingot$|^raw_(iron|gold|copper)$|nugget$|^(iron|gold|copper|embersteel)_block$|copper$|^iron_(bars|chain)$/.test(n)],
  ['gem', (d, n) => GEMS.test(n)],
  ['ore', re(/_ore$/)],
  ['glass', (d, n) => d.isBlock && /glass$/.test(n)],
  ['bone', re(/^bone$|^bone_meal$|bone_block$|^bone_pile$/)],
  ['hide', re(/^leather$|_hide$/)],
  ['feather', re(/^feather$/)],
  ['paper', re(/^paper$|^book$/)],
  ['ice', re(/ice$/)],
  ['snow', re(/^snow|snow_layer/)],
  ['seed', re(/_seeds$/)],
  ['crop', (d) => d.crop !== undefined],
  ['food', (d) => !!d.food],
  ['fluid', (d, n) => !!d.liquid || /^(water|lava)_(flow|fall)|^bubble_/.test(n)],
  ['plant', (d) => d.isBlock && d.shape === 'cross'],
  ['tool', (d) => !!d.tool && !d.isBlock && !d.armor],
  ['armour', (d) => !!d.armor],
  ['relic', (d) => d.id >= 1300 && d.id < 1400 && !d.isBlock],
];
// coarse class from the sound when no named rule fits (every def gets at least one tag)
const SOUND_CLASS = { wood: 'wooden', stone: 'stone', gravel: 'earth', sand: 'earth', grass: 'plant', glass: 'glass', wool: 'cloth', snow: 'snow' };

export function tagsOf(id) {
  const d = typeof id === 'object' ? id : ITEMS[id]; if (!d) return [];
  if (d._tags) return d._tags;
  const n = d.name || '', out = [];
  for (const [t, f] of TAG_RULES) if (f(d, n)) out.push(t);
  if (!out.length) out.push(d.isBlock ? (SOUND_CLASS[d.sound] || 'block') : 'item');
  return (d._tags = out);
}
export const hasTag = (id, t) => tagsOf(id).includes(t);

const TAGS = {};          // tag -> live array (with .set and .tag)
let regN = -1;
function makeTag(t) {
  let a = TAGS[t];
  if (!a) { a = []; a.tag = t; a.set = new Set(); TAGS[t] = a; }
  return a;
}
// pre-create every known rule/sound tag so ensureTags() fills all of them in a single pass
for (const [t] of TAG_RULES) makeTag(t);
for (const k in SOUND_CLASS) makeTag(SOUND_CLASS[k]);
makeTag('block'); makeTag('item');
// recipes keep the returned array; it is refilled in place whenever the registry grows
export function tag(t) {
  if (!TAGS[t]) {
    const a = makeTag(t);
    if (!ensureTags()) {
      for (const k in ITEMS) {
        const d = ITEMS[k];
        if (d && d.name !== 'air' && tagsOf(d).includes(t)) { const id = +k; a.push(id); a.set.add(id); }
      }
    }
  } else {
    ensureTags();
  }
  return TAGS[t];
}
export function ensureTags() {
  const n = Object.keys(BY_NAME).length;
  if (n === regN) return false;
  regN = n;
  for (const t in TAGS) { TAGS[t].length = 0; TAGS[t].set.clear(); }
  // ES2015 OwnPropertyKeys visits integer keys (0..2^32-2) in ascending numeric order
  for (const k in ITEMS) {
    const id = +k;
    const d = ITEMS[k]; if (!d || d.name === 'air') continue;
    d._tags = undefined;
    const ts = tagsOf(d);
    for (let i = 0; i < ts.length; i++) { const a = TAGS[ts[i]]; if (a) { a.push(id); a.set.add(id); } }
  }
  return true;
}
export const isTagArray = v => Array.isArray(v) && !!v.tag;
export const TAG_NAMES = () => [...new Set([...TAG_RULES.map(r => r[0]), ...Object.values(SOUND_CLASS), 'block', 'item'])];

// ---------------------------------------------------------------- property records
// classes in priority order; the first tag a def has picks its base record
const CLASS_ORDER = ['planks', 'log', 'stick', 'wooden_slab', 'wooden', 'cobble', 'ingot', 'metal', 'gem', 'ore', 'stone', 'glass', 'wool', 'carpet', 'fibre', 'hide', 'bone',
  'feather', 'paper', 'clay', 'sand', 'gravel', 'dirt', 'earth', 'flower', 'mushroom', 'leaves', 'sapling', 'moss', 'plant', 'seed', 'crop', 'food', 'coal', 'dye', 'ice', 'snow', 'cloth', 'fluid',
  'tool', 'armour', 'relic', 'block', 'item'];
export const primaryClass = id => { const t = tagsOf(id); return CLASS_ORDER.find(c => t.includes(c)) || t[0]; };
//                 density toughness flexibility grain warmth conductivity rarity
const P = (density, toughness, flexibility, grain, warmth, conductivity, rarity) => ({ density, toughness, flexibility, grain, warmth, conductivity, rarity });
const BASE = {
  wood: P(0.6, 0.55, 0.5, 0.5, 0.55, 0.1, 0.1), stone: P(0.7, 0.6, 0.05, 0.5, 0.2, 0.15, 0.1), metal: P(0.85, 0.8, 0.3, 0.5, 0.1, 0.4, 0.3),
  gem: P(0.6, 0.9, 0.05, 0.7, 0.1, 0.8, 0.8), cloth: P(0.15, 0.3, 0.9, 0.5, 0.9, 0.1, 0.1), hide: P(0.35, 0.6, 0.8, 0.5, 0.8, 0.1, 0.15),
  bone: P(0.5, 0.5, 0.2, 0.5, 0.3, 0.3, 0.15), plant: P(0.2, 0.2, 0.8, 0.5, 0.4, 0.3, 0.1), glass: P(0.6, 0.15, 0.02, 0.6, 0.2, 0.5, 0.15),
  earth: P(0.55, 0.2, 0.3, 0.3, 0.3, 0.1, 0.05), misc: P(0.4, 0.4, 0.4, 0.5, 0.4, 0.2, 0.1),
};
const CLASS_BASE = {
  planks: 'wood', log: 'wood', stick: 'wood', wooden_slab: 'wood', wooden: 'wood', sapling: 'plant', leaves: 'plant', flower: 'plant', mushroom: 'plant', moss: 'plant', plant: 'plant', seed: 'plant', crop: 'plant', food: 'plant',
  cobble: 'stone', stone: 'stone', ore: 'stone', clay: 'earth', sand: 'earth', gravel: 'earth', dirt: 'earth', earth: 'earth', snow: 'earth', ice: 'glass', glass: 'glass',
  ingot: 'metal', metal: 'metal', gem: 'gem', wool: 'cloth', carpet: 'cloth', fibre: 'cloth', cloth: 'cloth', feather: 'cloth', paper: 'cloth', hide: 'hide', bone: 'bone',
};
// wood families that are not flora DNA (blocks.js built-ins, the importer's cane, charred wood): offsets from oak
const WOOD = {
  oak: {}, birch: { density: -0.05, flexibility: 0.05, grain: 0.05 }, pine: { density: -0.08, grain: 0.1, warmth: 0.1 },
  amberwood: { density: 0.02, warmth: 0.15, rarity: 0.2, asp: { warmth: 0.02 } }, duskwood: { density: 0.12, toughness: 0.07, rarity: 0.2, asp: { dark: 0.02 } },
  canopy: { density: -0.04, flexibility: 0.12 }, gloam: { conductivity: 0.35, rarity: 0.45, asp: { light: 0.03 } },
  elder: { density: 0.1, toughness: 0.1, grain: 0.15, conductivity: 0.25, rarity: 0.4, asp: { ward: 0.02 } }, veil: { conductivity: 0.4, rarity: 0.45, asp: { levity: 0.03, dark: 0.01 } },
  cane: { density: -0.2, flexibility: 0.35, toughness: -0.1 }, charred: { density: -0.1, toughness: -0.2, warmth: 0.25 },
};
// magical flora families: their aspect (the rest of the record comes from their DNA)
const MAGIC_WOOD_ASP = { glimmerwood: { light: 0.05, sight: 0.02 }, crystalbark: { sight: 0.04, light: 0.02 }, prism: { luck: 0.05, light: 0.02 }, emberheart: { warmth: 0.06, might: 0.01 }, moonpetal: { levity: 0.04, mend: 0.02 } };
// metals, gems and other exact materials: offsets from their class base
const EXACT = {
  iron_ingot: {}, raw_iron: { toughness: -0.2 }, gold_ingot: { density: 0.1, toughness: -0.4, flexibility: 0.3, conductivity: 0.5, rarity: 0.3, asp: { luck: 0.02 } },
  copper_ingot: { toughness: -0.2, flexibility: 0.2, conductivity: 0.3, rarity: -0.05 }, embersteel_ingot: { density: 0.05, toughness: 0.15, conductivity: 0.3, warmth: 0.2, rarity: 0.6, asp: { warmth: 0.03, might: 0.02 } },
  skycrystal: {}, azurite: { toughness: -0.3, conductivity: 0.05, rarity: -0.3, asp: { breath: 0.02, luck: 0.02 } }, ember_quartz: { toughness: -0.2, warmth: 0.3, rarity: -0.2, asp: { warmth: 0.03 } },
  verdant_gem: { rarity: 0.05, asp: { luck: 0.04 } }, heartstone: { toughness: 0.05, conductivity: 0.15, rarity: 0.15, asp: { mend: 0.04 } }, lumen_shard: { toughness: -0.3, asp: { light: 0.05 } },
  flint: { density: -0.05, toughness: -0.1, grain: 0.1 }, leather: {}, rabbit_hide: { toughness: -0.2, flexibility: 0.1 }, string: {}, straw: { toughness: -0.15, warmth: -0.2 },
  rope: { toughness: 0.1, flexibility: -0.1 }, silk_web: { toughness: 0.1, flexibility: 0.05, rarity: 0.2 }, bone: {}, cobblestone: {}, oak_planks: {},
};
const STONE_HINT = [
  [/basalt/, { density: 0.12 }], [/tuff|pumice|cinder/, { density: -0.15, toughness: -0.15 }], [/granite/, { toughness: 0.08 }], [/diorite|calcite/, { grain: 0.1 }],
  [/primeval|abyssal|umbral/, { rarity: 0.3, toughness: 0.1 }], [/gloom|umbral|void|rift|obsidian/, { asp: { dark: 0.02 } }], [/pale|lumen|cloud|quartz/, { asp: { light: 0.02 }, conductivity: 0.1 }],
  [/magma|ember|cinder|soot/, { warmth: 0.25, asp: { warmth: 0.02 } }], [/tide/, { asp: { breath: 0.02 } }], [/mossy/, { asp: { mend: 0.005 } }], [/crystal|cave_crystal/, { conductivity: 0.3, asp: { sight: 0.02 } }],
];
const FLOWER_HUE = [[15, { might: 0.03 }], [45, { warmth: 0.03 }], [70, { haste: 0.03 }], [160, { mend: 0.03 }], [200, { breath: 0.03 }], [250, { sight: 0.03 }], [290, { luck: 0.03 }], [345, { levity: 0.03 }], [361, { might: 0.03 }]];
const SIDE = ['mend', 'swift', 'haste', 'sight', 'luck', 'levity', 'warmth', 'ward', 'breath', 'light', 'might', 'binding'];
const KEYS = ['density', 'toughness', 'flexibility', 'grain', 'warmth', 'conductivity', 'rarity'];

// family of a wood thing by name (oak_stairs_0, hewn_fir_log, cherry_door, cane_bundle ...); null when none
let famNames = null, famSet = null, famHasUnderscore = null;
function initWoodFams() {
  famNames = [...FAMILY_DEFS.map(f => f.name), ...Object.keys(WOOD)].sort((a, b) => b.length - a.length);
  famSet = new Set(famNames);
  famHasUnderscore = famNames.filter(f => f.includes('_'));
}
export function woodFamily(id) {
  const d = typeof id === 'object' ? id : ITEMS[id]; if (!d) return null;
  if (d.family) return d.family;
  if (d._wf !== undefined) return d._wf;
  const raw = d.name;
  if (raw.startsWith('cane_') || raw.startsWith('hewn_cane')) return (d._wf = 'cane');
  const n = raw.startsWith('hewn_') ? raw.slice(5) : raw;
  if (!famNames) initWoodFams();
  if (famSet.has(n)) return (d._wf = n);
  for (let i = 0; i < famHasUnderscore.length; i++) {
    const f = famHasUnderscore[i];
    if (n.startsWith(f + '_')) return (d._wf = f);
  }
  const u = n.indexOf('_');
  if (u > 0) {
    const head = n.slice(0, u);
    if (famSet.has(head)) return (d._wf = head);
  }
  return (d._wf = null);
}
const WOOD_FAMILY_NAMES = () => (famNames || (initWoodFams(), famNames));
const FAMILY_DEF = Object.fromEntries(FAMILY_DEFS.map(f => [f.name, f]));

function woodOffsets(fam) {
  if (WOOD[fam]) return WOOD[fam];
  const f = FAMILY_DEF[fam]; if (!f) return {};
  const o = {}, L = f.heart[2], t = f.temp || [0, 0], h = f.humid || [0, 0], p = f.bark.pattern;
  o.density = (0.6 - L) * 0.5;                                      // dark heartwood is dense (mahogany), pale is light (kapok)
  if (t[1] <= 0) { o.grain = 0.12; o.toughness = 0.05; }            // slow cold growth: tight grain
  if (t[0] >= 0.3) { o.flexibility = 0.1; o.warmth = 0.05; }
  if (h[0] >= 0.3) o.flexibility = (o.flexibility || 0) + 0.05;
  if (p === 'plates') o.toughness = (o.toughness || 0) + 0.05;
  if (p === 'papery') { o.toughness = (o.toughness || 0) - 0.05; o.flexibility = (o.flexibility || 0) + 0.05; }
  if (p === 'twist') { o.toughness = (o.toughness || 0) + 0.08; o.grain = (o.grain || 0) - 0.05; }
  if (f.magic) { o.conductivity = 0.5 + (f.light || 0) * 0.04; o.rarity = 0.7; o.grain = (o.grain || 0) + 0.1; o.toughness = (o.toughness || 0) + 0.05; o.asp = MAGIC_WOOD_ASP[fam] || {}; }
  return o;
}
function apply(rec, off, w = 1) { for (const k of KEYS) if (off[k]) rec[k] += off[k] * w; if (off.asp) for (const k in off.asp) rec.aspects[k] = (rec.aspects[k] || 0) + off.asp[k] * w; }

let flowersById = null, flowersN = -1;
function petalOf(d) {
  if (FLOWERS.length !== flowersN) { flowersN = FLOWERS.length; flowersById = new Map(); for (const f of FLOWERS) { flowersById.set(f.id, f); if (f.top) flowersById.set(f.top, f); } }
  const f = flowersById.get(d.id); return f?.dna?.petal || null;
}

const recCache = new Map();
export function clearMaterialCache() { recCache.clear(); }
// the material record of a block or item (no stack deviation); cached per id
export function materialOf(id) {
  if (recCache.has(id)) return recCache.get(id);
  const d = ITEMS[id];
  if (!d) return null;
  const n = d.name, tags = tagsOf(d), cls = primaryClass(d), baseKey = CLASS_BASE[cls] || 'misc';
  const rec = { id: d.id, name: n, tags, cls, family: null, hardness: d.isBlock ? Math.max(0, d.hardness) : 0, ...BASE[baseKey], aspects: {} };
  if (baseKey === 'wood' || (tags.includes('sapling') || tags.includes('leaves'))) {
    const fam = woodFamily(d); rec.family = fam;
    if (fam) apply(rec, woodOffsets(fam), baseKey === 'wood' ? 1 : 0.5);
    if (cls === 'stick') { rec.density -= 0.05; }
  }
  if (baseKey === 'stone') {
    const h = d.isBlock && d.hardness > 0 ? d.hardness : 2;
    rec.toughness += clamp((h - 2) * 0.04, -0.15, 0.15); rec.density += clamp((h - 2) * 0.03, -0.12, 0.12);
    if (n !== 'cobblestone') for (const [rx, off] of STONE_HINT) if (rx.test(n)) apply(rec, off);
    rec.family = n.replace(/^(polished|smooth|cut|chiseled|carved|cracked|mossy|cobbled)_/, '').replace(/_(bricks?|tiles?|pillar|slab|wall|stairs.*)$/, '');
  }
  if (EXACT[n]) apply(rec, EXACT[n]);
  if (cls === 'flower' || cls === 'mushroom') {
    const pet = petalOf(d) || (n === 'red_flower' ? [355, 0.8, 0.5] : n === 'yellow_flower' ? [52, 0.9, 0.55] : n === 'bluebell' ? [225, 0.6, 0.6] : n === 'meadow_daisy' ? [50, 0.15, 0.92] : null);
    if (pet) apply(rec, { asp: pet[1] < 0.25 && pet[2] > 0.8 ? { cleanse: 0.03 } : FLOWER_HUE.find(([hh]) => pet[0] < hh)[1] });
    if (/lumen|starlit|moonlit|fae|wisp|aurora|ember|verdant|glow/.test(n) || d.light) { rec.rarity += 0.5; rec.conductivity += 0.3; rec.aspects.light = (rec.aspects.light || 0) + 0.02; }
  }
  // a seeded wobble per name (every species, stone and colour differs a little), never on the references
  const ref = REF_NAMES.has(n);
  const r = mulberry(seedFromString('mat:' + n));
  for (const k of KEYS) { const j = (r() - 0.5) * 0.06; if (!ref) rec[k] += j; }
  if (!ref) { const own = SIDE[(r() * SIDE.length) | 0]; rec.aspects[own] = (rec.aspects[own] || 0) + 0.003 + r() * 0.007; }
  // hidden magic number as aspects (a whisper)
  const m = magicOf(d.id); rec.power = m.power; rec.polarity = m.polarity;
  if (!ref) { const ma = magicToAspects(m.power * 0.03, m.polarity); for (const k in ma) rec.aspects[k] = (rec.aspects[k] || 0) + ma[k]; }
  rec.rarity += Math.max(0, m.power - 0.3) * 0.2;
  for (const k of KEYS) rec[k] = r3(clamp(rec[k], 0, 1));
  rec.aspects = roundAspects(rec.aspects, 4);
  recCache.set(id, rec);
  return rec;
}

// ---------------------------------------------------------------- gear: reference materials per tier
// The reference of a tier gives exactly the classic numbers; other members of the same tag differ a little.
export const TIER_REF = { wooden: 'oak_planks', stone: 'cobblestone', iron: 'iron_ingot', golden: 'gold_ingot', gold: 'gold_ingot', skycrystal: 'skycrystal',
  embersteel: 'embersteel_ingot', leather: 'leather', chain: 'iron_ingot', flint: 'flint' };
const REF_NAMES = new Set(Object.values(TIER_REF).concat(['stick', 'string', 'oak_log']));
const GEAR_RE = /^(wooden|stone|iron|golden|gold|skycrystal|embersteel|leather|chain|flint)_(pickaxe|axe|shovel|sword|hoe|knife|helmet|chestplate|leggings|boots)$/;
// { tier, ref } for gear that takes its stats from a material, else null
export function gearOf(id) {
  const d = typeof id === 'object' ? id : ITEMS[id]; if (!d || d.isBlock) return null;
  if (d._gear !== undefined) return d._gear;
  const m = GEAR_RE.exec(d.name);
  return (d._gear = m && (d.durability || d.armor) ? { tier: m[1], kind: m[2], ref: TIER_REF[m[1]] } : null);
}

// material factors of a record against a reference record (+ quality q in -1..1), clamped to the band
export function gearFactors(rec, ref, q = 0) {
  const d = {}; for (const k of KEYS) d[k] = (rec[k] || 0) - (ref[k] || 0);
  const a = k => (rec.aspects[k] || 0) - (ref.aspects[k] || 0);
  const B = v => r3(clamp(v, 1 - BAND, 1 + BAND));
  return {
    dur: B(1 + 0.6 * d.toughness + 0.3 * d.density + 0.2 * d.grain + 0.1 * d.flexibility + 0.3 * a('binding') + 0.02 * q),
    spd: B(1 + 0.5 * d.grain - 0.3 * d.density + 0.2 * d.toughness + 0.5 * a('haste') + 0.02 * q),
    dmg: B(1 + 0.5 * d.density + 0.3 * d.toughness + 0.5 * a('might') + 0.02 * q),
    ench: B(1 + 0.8 * d.conductivity + 0.2 * d.rarity + 0.5 * a('luck') + 0.02 * q),
    tough: r3(clamp(1.5 * d.toughness + 2 * a('ward'), 0, 0.5)),
  };
}

// stack.mat for a crafted output, from the stacks that went in; null when the output takes nothing from them
export function craftedMaterial(outId, stacks) {
  const g = gearOf(outId); if (!g) return null;
  const ref = materialOf(BY_NAME[g.ref]); if (!ref) return null;
  const all = (stacks || []).filter(s => s && ITEMS[s.id]);
  let main = all.filter(s => !hasTag(s.id, 'stick') && !hasTag(s.id, 'fibre'));
  if (!main.length) main = all;
  if (!main.length) return refMaterial(g);
  const rec = { aspects: {} }; for (const k of KEYS) rec[k] = 0;
  const count = new Map(); let qs = 0;
  for (const s of main) {
    const m = materialOf(s.id); count.set(s.id, (count.get(s.id) || 0) + 1);
    for (const k of KEYS) rec[k] += m[k] / main.length;
    for (const k in m.aspects) rec.aspects[k] = (rec.aspects[k] || 0) + m.aspects[k] / main.length;
    qs += clamp((s.m || 0) / 0.1, -1, 1);
  }
  const q = r3(qs / main.length);
  const of = ITEMS[[...count.entries()].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0][0]].name;
  const asp = {};   // a whisper: a quarter of what the material carries beyond the reference, the strong ones only
  for (const k in rec.aspects) { const v = (rec.aspects[k] - (ref.aspects[k] || 0)) * 0.25; if (v >= 0.001 && ASPECTS[k]) asp[k] = +v.toFixed(4); }
  return { v: MAT_VERSION, of, q, f: gearFactors(rec, ref, q), asp };
}
const refMaterial = g => ({ v: MAT_VERSION, of: g.ref, q: 0, f: { dur: 1, spd: 1, dmg: 1, ench: 1, tough: 0 }, asp: {} });

// old stacks (saved before materials): gear gets its tier's reference material, so every number stays classic
export function migrateMaterial(st) {
  if (!st || typeof st !== 'object') return st;
  const g = gearOf(st.id);
  if (!g) { if (st.mat && !ITEMS[st.id]?.durability) delete st.mat; return st; }
  if (!st.mat || typeof st.mat !== 'object' || !st.mat.f) st.mat = refMaterial(g);
  else if ((st.mat.v || 0) < MAT_VERSION) { const m = materialOf(BY_NAME[st.mat.of]), ref = materialOf(BY_NAME[g.ref]); if (m && ref) st.mat.f = gearFactors(m, ref, st.mat.q || 0); st.mat.v = MAT_VERSION; }
  return st;
}

// ---------------------------------------------------------------- read path (src/matstats.js: dependency-free, so enchant.js and
// workers can import it)
export { statDef, stackAspects, MATERIAL_FLAGS, setMaterialVariance } from './matstats.js';

// ---------------------------------------------------------------- recipe outputs that keep family identity
// "any planks" recipes that name an oak/wooden shape give the family's own shape when that block exists
// (cherry planks -> cherry slab); mixed families give the generic one.
export function familyOutput(outId, ids) {
  const d = ITEMS[outId]; if (!d) return outId;
  let fam = null;
  for (const id of ids) {
    if (!id || !(hasTag(id, 'planks') || hasTag(id, 'log'))) continue;
    const f = woodFamily(id); if (!f) return outId;
    if (fam && fam !== f) return outId;
    fam = f;
  }
  if (!fam || fam === 'oak') return outId;
  const n = d.name, rest = n.startsWith('oak_') ? n.slice(4) : n.startsWith('wooden_') ? n.slice(7) : null;
  if (!rest) return outId;
  const cand = BY_NAME[`${fam}_${rest}`];
  return cand !== undefined && ITEMS[cand] && !(ITEMS[cand].isBlock && ITEMS[cand].hidden) ? cand : outId;
}
// planks of a log / bark / hewn log / cane bundle
export function planksOf(logId) {
  const d = ITEMS[logId]; if (!d) return undefined;
  if (/cane_bundle$/.test(d.name)) return BY_NAME.cane_planks;
  const f = woodFamily(d);
  return f ? BY_NAME[f + '_planks'] : BY_NAME[d.name.replace(/^hewn_/, '').replace(/_(log|bark|stem|wood)$/, '_planks')];
}

// dye colour nearest to a flower's petal (any flower makes a dye)
const DYE_RGB = { white: [238, 240, 240], light_gray: [157, 157, 151], gray: [76, 84, 88], black: [31, 31, 37], brown: [131, 84, 50], red: [176, 46, 38], orange: [240, 128, 32], yellow: [248, 208, 61],
  lime: [128, 199, 31], green: [94, 124, 22], cyan: [22, 156, 156], light_blue: [58, 179, 218], blue: [60, 68, 170], purple: [137, 50, 184], magenta: [199, 78, 189], pink: [243, 139, 170] };
function hslRgb(h, s, l) { h = ((h % 360) + 360) % 360 / 360; const f = n => { const k = (n + h * 12) % 12, a = s * Math.min(l, 1 - l); return 255 * (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1))); }; return [f(0), f(8), f(4)]; }
export function flowerDye(id) {
  const d = ITEMS[id]; if (!d) return undefined;
  const p = petalOf(d) || (/crimson|scarlet|red|rose|wine/.test(d.name) ? [355, 0.8, 0.45] : /golden|butter|amber|sun/.test(d.name) ? [48, 0.9, 0.55] : /azure|indigo|blue/.test(d.name) ? [225, 0.6, 0.5] : /violet|plum|lilac|orchid/.test(d.name) ? [285, 0.5, 0.55] : /snow|ivory/.test(d.name) ? [50, 0.1, 0.95] : null);
  if (!p) return undefined;
  const c = hslRgb(p[0], p[1], p[2]);
  let best = null, bd = Infinity;
  for (const [k, v] of Object.entries(DYE_RGB)) { const dd = (v[0] - c[0]) ** 2 * 0.3 + (v[1] - c[1]) ** 2 * 0.59 + (v[2] - c[2]) ** 2 * 0.11; if (dd < bd && BY_NAME[k + '_dye'] !== undefined) { bd = dd; best = k; } }
  return best ? BY_NAME[best + '_dye'] : undefined;
}

// fuel by material: wood burns 0.9-1.1x the classic time by density and resin (oak exactly classic)
export function fuelFactor(id) {
  const m = materialOf(id); if (!m || !m.family) return 1;
  const oak = materialOf(BY_NAME.oak_planks);
  return r3(clamp(1 + 0.6 * (m.density - oak.density) + 0.3 * (m.warmth - oak.warmth), 0.9, 1.1));
}
