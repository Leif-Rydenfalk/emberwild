// Every structure instance carries a story: who built it, what it was for, and what ended it. The story is
// drawn once per instance (seeded by its id) from src/lore (storyFor: state, people, who, purpose, event,
// physicalSigns from the SIGNS vocabulary, lootHints, worn inscriptions, secret), then mapped to builder
// flags here, so the story drives layout (which side was breached, which wing burned, whether the cells
// hold bones), decay, decoration, loot and the rare inscriptions.
//
// Kinds the lore does not know (story sites such as battlefields) use the small built-in fallback. A
// different lore source can plug in with setStoryProvider(fn(kind, rng, ctx) -> lore-shaped story | null).
import { storyFor as loreStory, canonicalKind } from '../lore/index.js';

let PROVIDER = null;
export function setStoryProvider(fn) { PROVIDER = typeof fn === 'function' ? fn : null; }

// fates and how they read physically (builders consult these flags)
export const FATES = {
  siege: { breach: true, rubble: 0.8, burn: 0.25, bones: 0.4, arrows: true },
  battle: { breach: true, rubble: 0.5, burn: 0.15, bones: 0.7 },
  fire: { burn: 1, rubble: 0.4, roofLoss: 0.8 },
  plague: { boarded: true, bones: 0.9, graves: true, rubble: 0.1 },
  withering: { overgrow: 1, rubble: 0.3, roofLoss: 0.5, dead: true },
  flood: { silt: true, flood: true, rubble: 0.3, overgrow: 0.4 },
  ritual: { altar: true, rubble: 0.3, burn: 0.2, bones: 0.5 },
  collapse: { cavein: true, rubble: 1, roofLoss: 0.6 },
  abandoned: { rubble: 0.2, overgrow: 0.6, roofLoss: 0.3, webs: true },
  haunted: { rubble: 0.3, webs: true, bones: 0.6, roofLoss: 0.35 },
  living: {},
};
// lore SIGNS -> builder flags
const SIGN_FLAGS = {
  breach: { breach: true }, collapse: { cavein: true, roofLoss: 0.6 }, burn: { burn: 1, roofLoss: 0.7 }, scorch: { burn: 0.6 }, ash_field: { burn: 1, ashField: true },
  bones: { bones: 0.8 }, bones_in_bed: { bones: 1 }, skulls: { bones: 1 }, mass_grave: { graves: true }, plague_pit: { graves: true, pit: true }, grave: { graves: true },
  grey_ring: { greyRing: true }, nailed_door: { boarded: true }, barricade: { boarded: true }, siege_camp: { siegeCamp: true }, ladders: { ladders: true }, arrows: { arrows: true },
  broken_bell: { brokenBell: true }, bell_live: { bell: true }, blighted_crop: { blight: true }, tended_field: { tended: true }, dead_trees: { dead: true },
  overgrowth: { overgrow: 1 }, flood: { flood: true }, webs: { webs: true }, sealed_door: { sealed: true }, hidden_room: { hidden: true }, trap: { trap: true },
  banner: { banners: true }, torn_banner: { tornBanners: true }, throne: { throne: true }, chest_hidden: { hidden: true }, cart: { cart: true },
  frame: { altar: true }, void_crystal: { altar: true }, cauldron: { cauldron: true }, stair_down: { stairDown: true }, ladder_down: { stairDown: true },
  lamp_lit: { lit: true }, lit_hearth: { lit: true }, smoke: { lit: true }, livestock: { livestock: true }, mushrooms: { mushrooms: true }, iron_bars: { bars: true },
  tally: { tally: true }, stocks: { stocks: true }, offering: { offering: true },
};
const FATE_FROM = [['breach', 'siege'], ['siegeCamp', 'siege'], ['burn', 'fire'], ['graves', 'plague'], ['greyRing', 'plague'], ['boarded', 'plague'], ['cavein', 'collapse'], ['flood', 'flood'], ['altar', 'ritual'], ['blight', 'withering'], ['dead', 'withering']];

// built-in fallback (kinds the lore does not cover)
const PEOPLES = ['the Hearthfolk of the low fields', 'the Bell Thrones', 'the river lords', 'the Keepers', 'the hill clans', 'the order of the Ninth Lamp'];
const LINES = {
  siege: ['they came through the east wall', 'hold until the bell', 'no relief came'], battle: ['so many', 'we buried them in rows', 'the banners were burned'],
  fire: ['the roof went first', 'nothing saved'], plague: ['do not open', 'the grey came in autumn', 'seal it'], withering: ['the fields went grey', 'nothing grows back'],
  flood: ['the water stayed'], ritual: ['the eye looked back', 'not ours to open'], collapse: ['the seam gave', 'listen for tapping'], abandoned: ['we will come back', 'left at harvest'],
  haunted: ['do not stay the night'], living: ['ring at dusk', 'keep the lamps lit'],
};
const FATE_ODDS = {
  battlefield: { battle: 1 }, siege_camp: { siege: 1 }, plague_pit: { plague: 1 }, burned_farmstead: { fire: 1 },
  default: { abandoned: 2, withering: 1, siege: 1, plague: 1 },
};
const LORE_KIND = { village_ruin: 'village', settlement: 'village', homestead: 'lone_house', ruin: 'ruin_hall', battlefield: null, siege_camp: null, plague_pit: null, burned_farmstead: 'lone_house' };

// story for one instance. rng: a Rand. ctx: { biome, x, z, living (force living), ruined (force not living), fate }
export function storyFor(kind, rng, ctx = {}) {
  const lk = kind in LORE_KIND ? LORE_KIND[kind] : canonicalKind(kind) ? kind : null;
  let L = null;
  try { L = PROVIDER ? PROVIDER(kind, rng, ctx) : lk ? loreStory(lk, rng.r, { living: ctx.living, ruined: ctx.ruined || ctx.living === false, wear: 0.12, secret: 0.1 }) : null; } catch (e) { L = null; }
  const st = { kind, lore: L };
  const flags = {};
  if (L) {
    st.state = L.state; st.people = L.people; st.era = L.era; st.who = L.who; st.purpose = L.purpose; st.event = L.event;
    st.signs = new Set(L.physicalSigns || []); st.lootHints = L.lootHints || []; st.title = L.title; st.secret = L.secret; st.names = L.names;
    st.lines = (L.inscriptions || []).concat(L.extra ? [L.extra] : []).filter(Boolean);
    for (const s of st.signs) Object.assign(flags, SIGN_FLAGS[s] || {});
    st.fate = L.state === 'living' ? 'living' : (FATE_FROM.find(([f]) => flags[f]) || [, L.state === 'haunted' ? 'haunted' : 'abandoned'])[1];
  } else {
    st.fate = ctx.fate || rng.wpick(FATE_ODDS[kind] || FATE_ODDS.default);
    if (ctx.living) st.fate = 'living';
    st.state = st.fate === 'living' ? 'living' : 'ruined';
    st.people = rng.pick(PEOPLES); st.signs = new Set(); st.lootHints = []; st.lines = (LINES[st.fate] || LINES.abandoned).slice();
  }
  if (ctx.fate && !L) st.fate = ctx.fate;
  st.living = st.fate === 'living';
  st.flags = Object.assign({}, FATES[st.fate] || {}, flags);
  st.side ??= rng.int(0, 3);                 // the side the end came from (breach, burned wing, flood edge)
  st.severity = st.living ? 0 : rng.range(0.35, 1) * (st.state === 'abandoned' ? 0.75 : 1);
  st.age = st.living ? 'pristine' : st.severity > 0.72 ? 'ruined' : 'weathered';
  st.heraldry = rng.int(0, 3);              // banner field: crimson, azure, gold, sable
  if (!st.lines.length) st.lines = ['· | ·'];
  return st;
}

// one short, worn inscription for a tablet at a position hash h in [0,1)
export function inscription(story, h) {
  const L = story && story.lines && story.lines.length ? story.lines : ['· | ·'];
  return L[Math.floor(h * L.length) % L.length];
}
