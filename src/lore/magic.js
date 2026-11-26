// Emberwild lore: the magic system as the world remembers it. Ties the hidden numbers of src/magic.js
// (power, polarity, a stack's personal deviation, a place's aura), the rune glyphs the UI already uses
// (src/enchant.js GLYPH, src/effects.js glyphs, src/brewing.js glyph lines) and the crafts (enchanting,
// brewing) to the world's story. Pure data; never shown as an explanation in game.

export const PRINCIPLES = {
  light: 'Light is what is given: warmth, mending, seeing, growing. All of it is borrowed from the Dawn Heart.',
  dark: 'Dark is what is taken or withheld. It has two faces: the Ember (light that fell and became hunger: fire, ash, bone, obsidian) and the Void (light\'s absence: stillness, hiding, ending).',
  balance: 'Neither is evil. The Keepers fell by too much light drawn; the Eclipse by too much dark kept. The Round needs both: a wick is lit, and then it goes out, and then it rises.',
  souls: 'A wick is a soul\'s small flame. Experience gathered in life is wick-light; it spills from the dying and from broken ore (which holds old falling light). A crafter spends it at the arcane table to write the future into a tool.',
  silt: 'Since the Taking, sunk wicks pool as Soul Silt. Silt is the strongest dark there is that is not the Void: it is full of names, and it pulls.',
};

// src/magic.js numbers, as the world understands them
export const HIDDEN_NUMBERS = {
  power: { name: 'remembrance', meaning: 'How much of the first light a thing remembers. Sky-crystal, azurite, sunshard, gold and books remember much; dirt and plank remember little. The arcane table reads it.', range: [0, 1] },
  polarity: { name: 'lean', meaning: 'Which way a thing leans: toward light (+) or toward dark (-). Ember, bone, obsidian, void and spore lean dark; flowers, bread and seeds lean a little to the light.', range: [-1, 1] },
  deviation: { name: 'the hand-mark', meaning: 'Every made or found thing carries a small trace of the moment and hand that made it (stack.m). Two blades from one anvil are never quite the same; the old smiths said a blade knew its maker.', range: [-0.1, 0.1] },
  aura: { name: 'the hearth of a place', meaning: 'What you build around you adds up. A hall of lamps, books and crystal becomes hallowed; a pit of bone and obsidian becomes hushed. Sleeping, enchanting and brewing feel it.', range: [0, 'many'] },
};
// in-world word for an aura sample {power, polarity} (from src/magic.js auraAt)
export function auraWord(a) {
  const p = a?.power || 0, q = a?.polarity || 0;
  if (p < 0.5) return 'bare';
  if (q > 0.35) return p > 3 ? 'hallowed' : 'warm';
  if (q < -0.35) return p > 3 ? 'hollow' : 'hushed';
  return p > 3 ? 'thick' : 'plain';
}

// ---------- runes: every glyph the UI draws, with its old name and meaning ----------
// effect: the status effect (src/effects.js) that uses it. Enchant offers draw six from the first 24.
export const RUNES = {
  'ᚠ': { name: 'Fen', meaning: 'the feather; falling soft', effect: 'slow_fall' },
  'ᚢ': { name: 'Urr', meaning: 'the empty bowl; hunger', effect: 'hunger' },
  'ᚦ': { name: 'Thar', meaning: 'the hearth-guard; fire turned aside', effect: 'fire_ward' },
  'ᚨ': { name: 'Aes', meaning: 'the lifting wind; what will not let you stand', effect: 'levitation' },
  'ᚱ': { name: 'Rath', meaning: 'the road that goes well; luck', effect: 'luck' },
  'ᚲ': { name: 'Kenna', meaning: 'the torch; to know. the first rune a Keeper learned', effect: null },
  'ᚷ': { name: 'Gyve', meaning: 'the gift; golden, given freely', effect: 'absorption' },
  'ᚹ': { name: 'Wane', meaning: 'the waning; strength going out', effect: 'weakness' },
  'ᚺ': { name: 'Hael', meaning: 'the quick hand; work made light', effect: 'haste' },
  'ᚾ': { name: 'Nidd', meaning: 'need; the heavy limb. the tide\'s weight', effect: 'weary' },
  'ᛁ': { name: 'Iss', meaning: 'stillness, ice. as a stroke after another rune: once more, stronger', effect: 'slow' },
  'ᛃ': { name: 'Yarra', meaning: 'the year\'s leap; spring', effect: 'leap' },
  'ᛇ': { name: 'Evo', meaning: 'the yew-veil; unseen', effect: 'invis' },
  'ᛈ': { name: 'Perr', meaning: 'the cup that sours', effect: 'poison' },
  'ᛉ': { name: 'Ulk', meaning: 'the shield-hand; warding', effect: 'ward' },
  'ᛊ': { name: 'Sowe', meaning: 'the Heart\'s own rune; shining', effect: 'glow' },
  'ᛏ': { name: 'Tarr', meaning: 'the spear; might', effect: 'might' },
  'ᛒ': { name: 'Berra', meaning: 'the closed eye', effect: 'blindness' },
  'ᛖ': { name: 'Ehra', meaning: 'the horse; swift', effect: 'swift' },
  'ᛗ': { name: 'Manu', meaning: 'the whole body; mending', effect: 'mend' },
  'ᛚ': { name: 'Lath', meaning: 'the deep water; breath under it', effect: 'water_breath' },
  'ᛜ': { name: 'Ingo', meaning: 'the seed-lantern; seeing in the dark', effect: 'night_sight' },
  'ᛞ': { name: 'Dagh', meaning: 'the day ending; withering', effect: 'decay' },
  'ᛟ': { name: 'Othe', meaning: 'the shut house; the gloom of the deep', effect: 'gloom' },
  'ᛝ': { name: 'Nhal', meaning: 'the black bell; an omen. reavers paint it', effect: 'omen' },
  'ᛡ': { name: 'Hela', meaning: 'the closed wound', effect: 'heal' },
  'ᛣ': { name: 'Harra', meaning: 'the open wound', effect: 'harm' },
  'ᛠ': { name: 'Seya', meaning: 'the full table', effect: 'saturation' },
};
// the older marks (structures.js MARKS, fragments.js MARKS, brewing glyph lines)
export const MARKS = {
  '☼': 'the Heart',
  '◦': 'a wick; a soul; a person',
  '·': 'an ember; a spark; in a flask line, a measure of time',
  '|': 'a lamp; a Keeper; a tally',
  '—': 'the road; the horizon',
  '‖': 'a door; a gate',
  '░': 'lost (the stone has flaked)',
  '◯': 'whole again (the cure-all)',
};
// read a glyph string as its rune names (e.g. an enchant offer's six glyphs)
export function readRunes(s) { return [...(s || '')].map(g => RUNES[g]?.name || MARKS[g] || null).filter(Boolean); }

// ---------- enchanting: remembered crafts (src/enchant.js keys) ----------
export const TABLE = 'The arcane table is azurite and memory ringed by books: the more remembered words around it, the further it can see. It shows three futures for a tool; the crafter spends wick-light to choose one. The Keepers called it writing in starlight.';
export const ENCHANT_LORE = {
  swiftdig: ['hearth', 'the miners\' guild charm; Hael cut into the haft'],
  bounty: ['hush', 'the Deep Choir\'s way of asking stone to give more than it meant to'],
  endurance: ['hearth', 'the bell-casters\' tempering; a thing that endures like a bell'],
  keen: ['keeper', 'the lens-cutters\' edge'],
  flamebrand: ['cinder', 'learned from the ember-born; a blade that remembers the fall'],
  thrust: ['hearth', 'the levy-spear\'s push, from the Sundering'],
  spoils: ['reaver', 'a raider\'s charm: take more'],
  power: ['aerie', 'the high-isle bowyers: the wind remembers the string'],
  flame: ['cinder', 'fire-arrows of the Ember host'],
  warding: ['keeper', 'Ulk on the breast; the glass between us and the dark'],
  featherstep: ['aerie', 'Fen on the heel, from those who fell from the isles and lived'],
  gills: ['tide', 'the Tide Court\'s gift to its pilots'],
  gentlehand: ['root', 'the Green Choir\'s way: take a thing whole'],
  rekindle: ['keeper', 'forbidden in the Lamp Age: a tool that drinks wick-light to mend. treasure, found, never taught'],
  boundless: ['aerie', 'one arrow, given back by the wind'],
  recoil: ['hearth', 'the watch-tower archers\' push-shot'],
  gravebane: ['hearth', 'made in the Greying, against the walking dead'],
  chitinbane: ['hearth', 'miners\' answer to the silk'],
  bramblehide: ['root', 'thorns that answer'],
  tidehand: ['tide', 'the court\'s divers worked as on land'],
  tidestride: ['tide', 'walking with the current'],
  rimewalk: ['hearth', 'the northern refugees\' charm: the cold holds you up. treasure'],
  widearc: ['hearth', 'the bell-thanes\' sword-dance'],
  deepluck: ['tide', 'what the sea keeps, it sometimes gives'],
  lurecall: ['tide', 'a fisher\'s whistle'],
  homing: ['tide', 'the tide-spear comes home'],
  undertow: ['tide', 'the tide-spear pulls its bearer after it'],
  triadshot: ['reaver', 'three bolts, named in mockery of the Ashen Triad'],
  clinging: ['pale', 'curse: an Eclipse binding. what is put on is kept'],
  fading: ['pale', 'curse: an Eclipse binding. what is held is let go into the Hush at death'],
};

// ---------- brewing: the bog-wives' craft (src/brewing.js ING) ----------
export const BREWING = {
  origin: 'Brewing is older than the Keepers: the bog-wives first woke water with ember wart. The Tide Court learned breath, the Sun-Kept learned heat, the Greying taught everyone the cure-all.',
  bases: { awkward: 'woken water (ember wart): ready to take a virtue', mundane: 'dull water: woken wrong', thick: 'heavy water (sunshard dust): remembrance with nothing to remember' },
  ingredients: {
    ember_wart: 'grows on silt in the Ember; it wakes water because it fed on wicks',
    sunshard_dust: 'dust of fallen light; strengthens',
    bone: 'bone remembers being whole: the cure-all',
    soured_cap: 'a cap that has turned; it turns a virtue to its opposite',
    spore_sac: 'makes a flask burst; the bog-wives threw them at the dead',
    rift_breath: 'Void breath caught in a flask; makes a burst linger',
    ember_dust: 'fuel; and might',
    glimmer_dust: 'makes a virtue last', azurite: 'makes a virtue last (the Keepers\' way)',
    reed_stalk: 'swift', gilded_slice: 'mending of wounds', red_mushroom: 'poison', hush_echo: 'mending (a caught silence from the deep city; the body forgets its hurt)',
    ember_quartz: 'fire turned aside', glowcap: 'seeing in the dark', tide_scale: 'breath under water',
    cloudstone: 'leaping', feather: 'falling soft', heartstone: 'a bulwark', lumen_shard: 'luck (a crumb of lens)',
  },
  glyphLine: 'A flask is labelled in runes only: its virtue\'s rune, a stroke (ᛁ) for each step stronger, a dot (·) for each measure of time; ◯ for the cure-all.',
};

// ---------- forbidden rites ----------
export const FORBIDDEN = [
  { id: 'drawing', name: 'The Drawing', by: 'keeper', what: 'Pulling the Heart\'s light down through lenses to store and spend. Not forbidden until it was too late.', mark: 'lenses in towers and vaults; the Heart\'s reddening' },
  { id: 'eclipse', name: 'The Eclipse', by: 'eclipse', what: 'Covering the Heart. Its last form was carrying it away.', mark: 'the Void city; the Hollow Warden' },
  { id: 'silt_kindling', name: 'The Silt Kindling', by: 'keeper', what: 'Burning gathered soul silt and the skulls of the dead with one\'s own wick to make a new heart. Done once, by three.', mark: 'the T of silt crowned with three soul skulls; the Ashen Triad' },
  { id: 'caging', name: 'The Caging', by: 'keeper', what: 'Binding a shadow of the dark in an iron cage to study it. The cages still breed what was bound.', mark: 'spawner cages in dungeons and mines' },
  { id: 'riftmaking', name: 'Showing the Void', by: 'eclipse', what: 'Holding obsidian before a void eye until it remembers the Void: riftstone.', mark: 'riftstone gates' },
  { id: 'hushing', name: 'The Hushing', by: 'hush', what: 'Giving up the voice so the deep will not hear you.', mark: 'the deep city\'s silence' },
  { id: 'wick_binding', name: 'Wick-binding', by: 'tide', what: 'Binding one\'s wick to a place so it can never rise. The three elders did it to hold the citadel.', mark: 'elder sentinels' },
  { id: 'unbelling', name: 'The Unbelling', by: 'reaver', what: 'Stealing or breaking a hamlet\'s bell so the Grey settles on it. A reaver rite of passage.', mark: 'bells hung upside down in raider camps' },
  { id: 'mire_waking', name: 'Mire-waking', by: 'mire', what: 'Brewing with silt. It makes a crone of the brewer.', mark: 'bog crones' },
];

// ---------- how magic changes places ----------
export const PLACE_MAGIC = [
  ['gloamwood', 'the first light fell thickest here; motes rise like freed wicks and the Grey cannot settle'],
  ['elderwood', 'Lamp Age trees that drank lamplight for a thousand years; they remember'],
  ['veilwood', 'the Void thins near the ground; things are not always where they were'],
  ['mushroom_isles', 'dark-fed land that never needed the sun; the Greying passed it by'],
  ['soul_silt', 'where many died at once the silt comes up even in the overworld; nothing grows; it is warm'],
  ['deep_city', 'silence so long kept it has weight; sound carries to the Listener'],
  ['sanctum', 'twelve eyes in a ring of riftstone frame: a promise to open onto the Void'],
  ['ember', 'the fallen embers: light that became hunger. water boils away; gold is sacred'],
  ['void', 'the Hush itself: no weather, no day. void crystals hold the Eclipse\'s given wicks'],
  ['sky', 'isles that remember light so well they float toward where the Heart was'],
  ['bell', 'a bell\'s tone loosens silt: hamlets that ring at dusk wither slowest'],
  ['beacon', 'a Triad Star set in glass on gold is a small honest sun: what the Kindling Three wanted'],
];
