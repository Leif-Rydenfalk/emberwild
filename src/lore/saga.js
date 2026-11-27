// Lore v2: the Saga of the Rekindling. One mythic history at the scale of an age of the world, binding every
// system of the game into it. Like world.js this is the truth behind the fragments and is NEVER shown as text:
// the player meets it as places, objects, murals, a worn line on a tablet, a letter in a chest, the way a boar
// flees a teal fungus, the way a haggler's eyes follow gold. world.js / bosses.js stay the first layer (in
// use everywhere); this file deepens them, never contradicts them, and adds what v1 lacked: the two powers, the
// Gilded Deep (the fallen people of the Ember Realm), the realms as wounds, what the bosses truly are, the
// empires now, the survivors, the player's role, and how every system belongs to the story.
//
// Pure data + small deterministic helpers (no DOM). Used by src/structgen/realm_*.js and src/structures.js
// (story lines of realm structures), tested by test/saga.test.mjs.
import { rngOf, pick, wear } from './fragments.js';

// ---------------------------------------------------------------- the two powers
// Good magic and evil magic are one fire facing two ways. Everything in the aura, essence, elixir and enchanting
// systems is a measure of these two (src/magic/aspects.js light/dark polarity).
export const POWERS = {
  kindle: {
    name: 'The Kindle', also: ['the light of hearth and growth', 'the Given Flame', 'good magic'],
    truth: 'The Heart\'s light as it was meant to be: it grows wherever something is tended and given away. A lit hearth, a sown field, a mended tool, a home whose every stone was chosen with care: these gather it. It asks nothing back, and so it is slow, and it never runs out.',
    signs: ['warm light that does not flicker', 'living wood', 'bells', 'bread', 'well-laid stone', 'gold placed, not hoarded'],
    in_game: ['home aura of light (src/magic/aura.js)', 'enchanting grown from placed wealth', 'fewer monsters near a lit, well-built home', 'mending, growth, seeing'],
  },
  hunger: {
    name: 'The Hunger', also: ['the hunger of the dark', 'the Kept Flame', 'evil magic'],
    truth: 'The same light turned inward: it grows wherever something is held back from its end. A wick kept from rising, gold kept from use, a beast kept caged, a dead man kept walking. It is fast and it is strong, and every keeping must be fed.',
    signs: ['cages', 'skulls', 'soul silt', 'shuttered windows', 'cold braziers', 'gold heaped in the dark'],
    in_game: ['dark aura of cages, skulls, gloom (src/magic/emanation.js)', 'monsters that rise and serve', 'the most powerful weapons', 'the empires'],
  },
  binding: {
    name: 'The Twin Binding', also: ['the strongest works'],
    truth: 'The Keepers learned too late what the Gilded Deep always knew: a work that only gives burns out, a work that only keeps goes rotten. The greatest things ever made bound both: gold that holds light (giving held in keeping), embersteel (the Ember\'s hunger quenched in the Hush), the Athanor\'s elixirs (a place\'s excess, given back as a draught). The Triad Star is such a thing. So is a true kingdom.',
    in_game: ['embersteel (scrap from the deep, bound with gold)', 'the Athanor and its elixirs', 'gear that carries both light and dark aspects', 'the Triad Star beacon'],
  },
};

// ---------------------------------------------------------------- the ages (the mythic names of world.js ERAS)
export const AGES = [
  { era: 'unlit', name: 'The Age Before Light', song: 'The Hush above, the Ember below, and between them the Deep that dreamed. The Unlit beasts were vast and blind; their bones are the oldest things in the world and lie now in the ash of the Ember Realm, where the floor broke and they fell.',
    found: ['fossils in the Ash Vale', 'bone caverns', 'primeval stone'] },
  { era: 'first_dawn', name: 'The First Dawn', song: 'The Dawn Heart woke. Its first light fell into the stone and stayed (sky-crystal). Where it was given away, green came: that was the first Kindle. Where it pooled and was kept in the dark, the stone learned hunger: that was the first shadow.',
    found: ['sky-crystal veins', 'crystal networks', 'the three magical forests'] },
  { era: 'lamp', name: 'The Lamp Age', song: 'The Keepers lit nine Lamps from the Heart. Deepest of all, nearest the sealed Ember, the Aurwrights of Orlhame learned that gold alone could hold the Heart\'s colour without hunger. They set every lens the Keepers ever cut. Their great forge-boars drove the bellows, and their song was hammer on gold.',
    found: ['lens settings of gold', 'Orlhame marks (a ring inside a sun)', 'old roads and waystones'] },
  { era: 'high_lumen', name: 'The Long Noon', song: 'Seven kingdoms under the Heart: the Bell-Thrones of the hearthfolk, the Sun-Kept of the dunes, the Tide Court under the sea, the Aerie on the sky isles, the Deep Choir in the crystal dark, the Green Choir in the canopy, and Orlhame of the Gilded Deep. Lenses drew the light down into every tower and tomb. Nobody counted what was drawn.',
    found: ['castles', 'tombs', 'the drowned citadel', 'sky ruins', 'the deep city', 'vaults of stored light'] },
  { era: 'dimming', name: 'The Reddening', song: 'The Heart grew red. The Quiet One of the Shuttered Hour said: cover it, let it rest. The Lampward said: it is only light. In this age the Hunger was first named, for some who drew the light began to keep it for themselves.',
    found: ['bells cast to carry the Heart\'s tone', 'the first cages', 'tower inscriptions of a shortening dawn'] },
  { era: 'sundering', name: 'The Sundering', song: 'The Lens War, Keeper against Keeper. Orlhame forged the war-gates of obsidian that opened roads beneath the world (the ruined gates). It ended with the Taking: the Quiet One carried the Heart up into the Hush. The floor of the world broke first beneath Orlhame, for it lay nearest the Ember, and the Gilded Deep fell with the burning embers into the dark below.',
    found: ['ruined gates', 'battlefields', 'siege camps', 'the Ember Realm itself', 'the Void Isles'] },
  { era: 'greying', name: 'The Greying', song: 'Wicks with no Heart to rise to sank and silted, and the silt drew on the living. Kingdoms fell one by one behind shut gates. The last Keeper host went down into the Ember to make a new sun, and burned. Three of them made the Silt Kindling.',
    found: ['plague pits', 'burned hamlets', 'ember fortresses', 'soul silt', 'lampwraiths', 'charred skeletons'] },
  { era: 'long_dusk', name: 'The Long Dusk', song: 'What lived through. Rare hamlets by their bells; a manned keep or two; reavers at harvest. And now four empires of the Hunger rise from the ruin, each claiming to be the world\'s new keeping.',
    found: ['living hamlets', 'empire seats', 'raids', 'war camps'] },
  { era: 'kindling', name: 'The Rekindling', song: 'You wake by the last waystone with a wick that does not sink. Whatever you tend grows. Whatever you keep grows hungry. The world will become what you build.',
    found: ['you', 'your home', 'every hamlet you wake'] },
];

// ---------------------------------------------------------------- the war, the plague, the fall of kingdoms
export const SUNDERING = {
  cause: 'The Heart was being drawn to death through the lenses. The Lampward would not stop drawing; the Eclipse would cover it by force.',
  sides: { lampward: ['the Lampward Keepers', 'the Bell-Thrones', 'the Sun-Kept', 'the Tide Court', 'Orlhame (forged their lenses and gates)'], eclipse: ['the Eclipse (the Shuttered Hour)', 'part of the Aerie'], apart: ['the Green Choir', 'the Deep Choir (sealed itself away)', 'the Bog-Wives'] },
  battles: ['the Nine Days at the gate (castle sieges)', 'the burning of the shuttered towers', 'the march of the sun-mirrors (the badlands)', 'the war under the world through Orlhame\'s gates'],
  end: 'The Taking: the Quiet One reached the Heart and carried it into the Hush. Embers tore loose and fell; the floor broke beneath Orlhame; the tide did not go out; the bog dead stood.',
};
export const GREYING = {
  what: 'With the Round broken, the dead do not rise: their wicks sink as Soul Silt, which drinks the warmth of the living. Blight, the cough, the walking dead.',
  cures_known: ['fire frees a wick upward (the hearthfolk burned their dead)', 'a bell\'s tone loosens silt', 'cold slows it', 'living wood of the first light resists it'],
  still: 'It is not over. Every soul silt patch is a place it still works. The Ash Vale of the Ember Realm is where the silt of the whole world settles.',
};
export const FALLEN_KINGDOMS = {
  bell_thrones: 'shut their gates in the Greying and died behind them; one or two keeps still light a fire each night',
  sun_kept: 'buried themselves with stolen light; their dead keep the tombs',
  tide_court: 'went under on the night the tide did not go out; three elders hold the Drowned Lamp',
  aerie: 'watched the Heart carried past them; flew after it on drift wings; a few hermits stayed',
  deep_choir: 'cut out their own speech to hide from what answered their song; only the Listener remains',
  green_choir: 'went into the green and did not come back; their forests withered least of all',
  orlhame: 'fell into the Ember with the burning embers; they are the hagglers now, and they do not remember they were kings',
};

// ---------------------------------------------------------------- the realms are wounds
export const WOUNDS = {
  ember: {
    name: 'The Ember Realm', wound: 'the place where the floor of the world broke on the night of the Taking',
    truth: 'Not hell: a forge that lost its smiths and then got them back as ghosts. The Heart\'s torn embers fell here, the sealed under-hearth woke, and Orlhame fell into it whole.',
    regions: {
      ember_wastes: 'Cinder plains between the bridges; where the embers first landed, still smoking',
      emberwood: 'Blood-red fungus forest: fallen embers that took root and grew, warm as breath. The boars graze here; ember fungus is what they love.',
      glimmerwood: 'Cold teal fungus forest under the deepest cracks, where the Hush seeps down from above. Voidlings walk it; boars will not, nor will they go near its fungus, a gate or a soul anchor: anything with the Hush in it.',
      ash_vale: 'The low grey valleys of soul silt: the sunk dead of the whole world settle here. Fossils of the Unlit lie half-buried; charred skeletons walk; the wind sounds like names.',
      soot_country: 'Blackstone heights: Orlhame\'s own deep stone, which fell with it. Bastions stand here.',
      basalt_scar: 'Basalt deltas over the lava sea: where the Ember\'s crust cracked as the Heart\'s embers struck. The scar has not closed.',
    },
  },
  void: {
    name: 'The Void Isles', wound: 'the place where the world thins into the Hush, torn wider when the Heart was carried through',
    truth: 'Nothing draws here and nothing dims: the Quiet One chose it because the Hunger cannot feed where there is nothing to keep. That is also why nothing grows but riftbloom.',
    regions: {
      warden_isle: 'The main isle: obsidian spires crowned with void crystals (the stored wicks of the Eclipse) around the hollow where the Warden keeps the Heart',
      outer_isles: 'Far isles reached only through rift gateways, the Eclipse\'s own wayposts; riftbloom forests, the Pale City and its drifting ships',
      pale_city: 'The Eclipse\'s city: towers with no lamps, kept by pale shells (sentinels who gave their wicks and kept only their shells)',
    },
  },
};

// ---------------------------------------------------------------- what the great powers truly are
export const TRUTHS = {
  hollow_warden: 'The Quiet One kept the Heart from the Hunger by going where the Hunger cannot follow, and so became the purest keeping of all: the Hunger in its most innocent form. He is not evil. He is what love becomes when it will not let go.',
  ashen_triad: 'Three Wardens of the Wick tried to make a new heart from the dead (the Silt Kindling): the Kindle forced out of the Hunger\'s matter. It caught, black-gold, and it is still burning, still failing. Their one clean spark (the Triad Star) is the proof that giving can be won back out of keeping.',
  the_question: 'Both bosses answer one question: what do you do with a light that is running out? The Warden keeps it. The Triad tries to remake it. The Rekindler grows it.',
  dawn_heart: 'Held again, the Heart does not need to be hung in the sky. It needs to be tended: one home, one hamlet, one kingdom at a time. That is the end the world never tells you.',
};

// ---------------------------------------------------------------- the fallen people of the Ember (piglin / hoglin / bastion roles)
export const GILDED_DEEP = {
  before: 'Orlhame, the Gilded Deep: the Aurwrights, goldsmiths of the Lamp Age, who lived nearest the Ember in forge-halls warmed by the sealed under-hearth. They alone knew gold holds the Heart\'s colour without hunger, and they set every lens the Keepers cut. Their kings were the Gold-Thanes; their forge-boars drove the great bellows.',
  fall: 'When the floor broke they fell burning. Those who clutched gold lived, after a fashion: the gold held their wicks the way it once held the light. Everything else they touched burned. They forgot their names. They did not forget gold.',
  hagglers: 'The ember hagglers: they cannot keep anything that is not gold, so they give everything else away for it (the barter). Gold on your body tells them you are kin; without it you are a thief. Mine their gold or open their hoards and the memory of the fall wakes in them as rage.',
  thanes: 'The cinder thanes: the Gold-Thanes\' line, who never trade. They walled the bastions to keep the hoard, and they keep it still. Keeping is all they are.',
  boars: 'The cinder boars: the forge-boars, burned into fury. They love the warm ember fungus that grew from the fallen embers and breed on it; they flee the cold glimmer, gates and soul anchors, which smell of the Hush that took the Heart.',
  greying: 'Taken out of the Ember, under the dead sun, the gold cannot hold them: the silt reaches their wicks in moments and they grey (greyed hagglers, greyed boars). The greyed have forgotten gold too.',
  bastions: {
    housing: 'The Warrens: where the fallen bands sleep in the ruined halls of their own city. Every door has a gold mark over it.',
    stables: 'The Boar Pens: the old bellows-yards, ramps the forge-boars climbed to tread the bellows. The pens remember; the boars still come back to them.',
    treasure: 'The Hoard: the throne hall of a Gold-Thane, a heap of gold around a cold forge-heart (a magma core), kept by thanes and fed by lava. The best of Orlhame\'s craft is buried in it.',
    bridge: 'The Gilded Span: a gate-keep and its bridge, built when Orlhame still meant to climb back to the light. A lodestone lies in its chest: it points home to wherever you set it.',
  },
  why_gold: 'Gold remembers the colour of the Heart. The hagglers hoard it because it is the only warmth that does not burn them.',
};
export const DESCENT = {
  fortresses: 'The ember fortresses: the hall-and-bridge strongholds the last Keeper host built in the Ember to gather the fallen cores and make a new sun.',
  lampwraiths: 'The host\'s lamp-bearers, who carried lit Keeper lamps into the Ember; the lamps drank their bearers and kept burning. A lampwraith is a lamp still looking for its sun. The ember core it leaves is that lamp\'s heart: the core of every void eye and every brewing stand.',
  charred: 'The charred skeletons: the host itself, still holding the bridges. Their skulls are soul skulls, the only vessel the Silt Kindling will take.',
  imps: 'The cinder imps: the Wailing, wicks of Orlhame\'s children who fell without gold. They float, and weep, and spit fire at anything that has a shape. A wail tear is grief made hard; it mends.',
  wart: 'Ember wart: the Keeper host\'s gardens, grown on soul silt so the dead could feed the living. Every brew begins with it.',
};
export const PALE_CITY = {
  city: 'The Pale City: built by the Eclipse when they followed the Quiet One into the Hush. No lamps anywhere, by vow.',
  shells: 'Pale shells: Eclipse sentinels who gave the Warden their wicks and kept their shells. A shell is a room folded around nothing, the Eclipse\'s art of keeping; two husks around a chest make a travel chest that keeps whatever you put in it, anywhere.',
  levitation: 'A shell\'s bolt lifts you because it gives you, for a moment, a wick that wants to rise: what every wick wanted, after the Taking.',
  ships: 'The drift ships: Aerie pilgrims and Eclipse watchers sailed them off the edge after the Warden. Each carried one pair of drift wings for the last of them.',
  wings: 'Drift wings: the Aerie\'s wings, woven to glide the winds between the sky isles. They wear as they fly and are mended with the membrane of hushwings, for the hushwing is the Eclipse\'s night made hungry, the same night the wings were made to cross. A sky rocket\'s burst is a borrowed dawn.',
  riftbloom: 'Riftbloom: the only thing that grows in the Hush. It grows toward where the Heart was. Eat its fruit and your wick leaps, unsure where it belongs.',
  gateways: 'Rift gateways: the Eclipse\'s wayposts to the outer isles. Each time the Warden falls, the world remembers one more.',
};

// ---------------------------------------------------------------- the empires now, the survivors, you
export const NOW = {
  empires: 'Four empires of the Hunger rise out of the ruin (src/empires/lore.js FACTIONS): the Hexwright Conclave (rift craft bought with lamps), the Silt Throne (lords who hold the dead from rising, a false Round), the Unbelled Host (the unpaid levies\' war), the Shuttered Court (Eclipse remnants who would put out the last lamps). Each is a keeping that must be fed; each grows as the world stirs; each spreads shadow from its seat.',
  survivors: 'The hearthfolk by their bells; a bell-thane in a manned keep; wayfarers; bog-wives; an Aerie hermit. They are waiting without knowing it.',
  rekindler: 'You. The last waystone-keeper lit your wick from the last lamp and laid you down to wake. You are the only wick in the world that neither sinks nor keeps: whatever you tend grows (light), whatever you hoard grows hungry (shadow). The hearthfolk feel it and come; the empires feel it and rise.',
  arc: ['wake: still and dead everywhere', 'a home: your hearth begins to kindle (aura)', 'survivors come to the light (villagers, revival)', 'trade wakes the hamlets', 'the stir wakes the empires: raids, fronts of shadow', 'down through a gate into the wound (the Ember)', 'gold, cores, the Triad\'s three names', 'eyes that see the Hush; the sanctum', 'the Warden; the Heart held', 'a kingdom tended: the Round turns again, one home at a time'],
};

// ---------------------------------------------------------------- every system, tied into the story
export const SYSTEMS = {
  aura: { files: 'src/magic/aura.js, field.js, emanation.js', lore: 'Every block remembers what it was given or what it keeps; together they make a place Kindle or Hunger. A home becomes what you build it to be.' },
  essence: { files: 'src/magic/essence.js', lore: 'Essence is wick-light pooled in a place: the Kindle\'s or the Hunger\'s surplus.' },
  elixirs: { files: 'src/magic/elixirs.js, content/athanor.js', lore: 'The Athanor is an Aurwright furnace design: it draws a place\'s excess power into glass, the Twin Binding in a flask. A skull-room yields a draught of death; a garden, one of growth.' },
  enchanting: { files: 'src/enchant.js', lore: 'Enchanting is grown wealth: the arcane table reads the remembered words (books) and the given wealth (gold, gems, rare stone) laid around it, and binds a future into a tool. Orlhame\'s gold set the first Keeper lenses; it still sharpens what the table sees.' },
  brewing: { files: 'src/brewing.js', lore: 'Ember wart from the host\'s silt gardens, ember dust from a lampwraith\'s core: every brew is the dead feeding the living.' },
  villagers: { files: 'src/villagers/*, src/mobs/folk.js', lore: 'Survivors come to a lit hearth because a Kindle-warm place keeps the silt off. Revival (bell and golden apple) is a wick lifted back out of the silt.' },
  trade: { files: 'src/trades.js, villagers/trade.js', lore: 'Trade is giving that comes back: the Kindle between people. A thriving hamlet glows a little.' },
  barter: { files: 'src/mobs/realm.js, realm_folk.js', lore: 'The hagglers\' barter is Orlhame\'s last craft: they give away what burns their hands for the gold that holds them.' },
  empires_raids: { files: 'src/empires/*, src/raids.js', lore: 'Raids are the Hunger reaching for lamps and lumen; a front of shadow is an empire\'s keeping spreading over the land.' },
  world_arc: { files: 'src/world/arc.js', lore: 'Stir, light and shadow are the world waking to your wick: the more you do, the more both powers rise.' },
  pets: { files: 'src/animals.js', lore: 'A tamed beast shares your hearth\'s warmth; the Round still turns for creatures that are loved (they are the first thing the Heart gave).' },
  materials: { files: 'src/materials.js, matstats.js', lore: 'Every material carries an aspect from the age it was made in: sky-crystal the First Dawn, azurite starlight, gold the Heart\'s colour, embersteel the binding of Ember and Hush.' },
  caves: { files: 'src/terrain/caves.js, crystal.js', lore: 'Colossal caverns are the old rooms of the world before light; crystal networks are where the First Dawn fell like rain; the deep city is the Choir\'s silence; fossils and bone caverns are the Unlit.' },
  progression: { files: 'src/structures.js, src/structgen/*', lore: 'The classic road is the saga in order: hamlets and ruins (the Dusk), castles and battlefields (the Sundering), mines and the deep (the Choir), ruined gates (Orlhame\'s war-gates), fortresses and bastions (the Descent and the Fall), the sanctum (the Keepers\' last door), the Pale City (the Eclipse), the Warden (the Taking).' },
};

// ---------------------------------------------------------------- what each place says (tablets, letters, murals) and where it points
// lines: worn tablet inscriptions (short, never explaining). letters: a faded letter's few words. murals: what
// the block pattern on a wall depicts (builders pick one). points: the places this one hints toward (CONNECTIONS).
export const PLACE_LORE = {
  bastion_housing: { lines: ['gold over every door', 'we sleep by the hoard. we do not dream', 'warm hands. warm hands only', 'the hall was bigger. we were more', 'ring in a sun. we made that'],
    letters: ['to whoever wears gold: you are kin', 'they took my ring. I forget my name'], murals: ['ring_sun', 'falling_city'], points: ['ruined_gate', 'bastion_treasure'] },
  bastion_stables: { lines: ['the boars trod the bellows', 'feed them the warm cap', 'never the cold cap', 'they still come back to the pens', 'the bellows are cold. they wait'],
    letters: ['the old boar would not leave the yard'], murals: ['boar_bellows'], points: ['emberwood', 'bastion_housing'] },
  bastion_treasure: { lines: ['the gold stayed. we did not', 'the thane keeps. keeping is all he is', 'gold remembers the colour of the heart', 'we set every lens they cut', 'it is warm. it does not burn'],
    letters: ['the lenses were ours. the war was theirs', 'Orlhame. say it once for me'], murals: ['ring_sun', 'lens_setting', 'falling_city'], points: ['tower', 'castle', 'void_city'] },
  bastion_bridge: { lines: ['the bridge was for going home', 'up. we meant to go up', 'the stone points home', 'set the needle where you sleep'],
    letters: ['we will climb back to the light. bring the gold'], murals: ['gate_up'], points: ['ruined_gate', 'village'] },
  ember_fortress: { lines: ['nine hundred went down', 'count the cores', 'the lamps went on without us', 'Ithrel. Caewen. Orsa.', 'the thanes would not give skulls', 'hold the bridge'],
    letters: ['the lamps are drinking us. keep walking', 'Caewen says the silt can burn'], murals: ['three_lamps', 'host_descending'], points: ['bastion_treasure', 'sanctum', 'ruined_gate'] },
  ember_fossil: { lines: ['before the light', 'it fell with us'], letters: [], murals: [], points: ['deep_city'] },
  ruined_gate: { lines: ['forged in Orlhame', 'the war went under the world', 'it burned through'], letters: ['the smiths below sent the gates up. then the floor broke'], murals: ['gate_up'], points: ['bastion_bridge', 'ember_fortress'] },
  void_city: { lines: ['no lamps, by vow', 'we gave him our wicks', 'nothing draws here', 'quiet. quiet.'], letters: ['he was right. that is the worst of it'], murals: ['closed_eye'], points: ['floating_ship', 'sanctum'] },
  floating_ship: { lines: ['one pair for the last of us', 'it sailed off the edge', 'mend them with night'], letters: ['wings for whoever comes after. the night mends them'], murals: ['wings'], points: ['void_city', 'sky_island_ruins'] },
  sanctum: { lines: ['the door that waits', 'twelve eyes', 'the cores were the host\'s lamps'], letters: [], murals: ['nine_lamps'], points: ['ember_fortress', 'void_city'] },
  castle: { lines: ['the gold went down to Orlhame for setting', 'the lenses came back gilded'], letters: ['send the gold below. the smiths are waiting'], murals: ['nine_lamps'], points: ['ruined_gate', 'bastion_treasure'] },
  tower: { lines: ['gold holds it. nothing else does', 'the deep smiths set this lens'], letters: [], murals: ['lens_setting'], points: ['bastion_treasure'] },
  village: { lines: ['ring at dusk', 'they said the deep smiths fell with the embers'], letters: ['grandmother said there were kings under the stone, all in gold'], murals: ['bell'], points: ['ruined_gate'] },
};
// what each mural depicts (a builder lays it as gilded / plain block pixels on a wall, 5 x 5)
export const MURALS = {
  ring_sun: ['.GGG.', 'G.G.G', 'GG.GG', 'G.G.G', '.GGG.'],
  falling_city: ['G.G.G', 'GGGGG', '..G..', '.G.G.', 'G...G'],
  lens_setting: ['.GGG.', 'G...G', 'G.L.G', 'G...G', '.GGG.'],
  boar_bellows: ['GG...', 'GGGG.', '.GGGG', '.G..G', '.....'],
  gate_up: ['.GGG.', '.G.G.', '.G.G.', '.GGG.', '..G..'],
  three_lamps: ['.....', 'L.L.L', 'G.G.G', 'G.G.G', 'GGGGG'],
  host_descending: ['G....', '.G...', '..G..', '...G.', '....L'],
  closed_eye: ['.....', '.GGG.', 'G...G', '.GGG.', '.....'],
  wings: ['G...G', 'GG.GG', 'GGGGG', '.G.G.', '.....'],
  nine_lamps: ['L.L.L', '.....', 'L.L.L', '.....', 'L.L.L'],
  bell: ['..G..', '.GGG.', '.GGG.', 'GGGGG', '..L..'],
};
// the web between places: [from, to, the clue that links them]
export const CONNECTIONS = [
  ['castle', 'bastion_treasure', 'the gold of the Bell-Thrones went down to Orlhame to be set'],
  ['tower', 'bastion_treasure', 'Keeper lenses sit in Orlhame gold'],
  ['ruined_gate', 'bastion_bridge', 'Orlhame forged the war-gates; the bridge was to climb back up through them'],
  ['ruined_gate', 'ember_fortress', 'the Keeper host went down through the gates'],
  ['ember_fortress', 'bastion_treasure', 'the host asked the thanes for skulls; the thanes refused'],
  ['ember_fortress', 'sanctum', 'the host\'s lamp-cores open the eyes that open the sanctum'],
  ['bastion_stables', 'emberwood', 'the boars go where the warm fungus grows'],
  ['sanctum', 'void_city', 'the last door; beyond it the Eclipse'],
  ['void_city', 'floating_ship', 'the ships sailed from the city after the Warden'],
  ['floating_ship', 'sky_island_ruins', 'the wings were the Aerie\'s'],
  ['village', 'ruined_gate', 'grandmothers\' tales of kings in gold under the stone'],
  ['ember_fossil', 'deep_city', 'the Unlit lay under everything, even the Choir'],
];
export const pointsFrom = kind => CONNECTIONS.filter(c => c[0] === kind).map(c => ({ to: c[1], clue: c[2] }));

// a few worn lines for a place kind (deterministic in r), optionally worn down
export function sagaLines(kind, r, n = 3, wearP = 0.1) {
  r = rngOf(r);
  const L = PLACE_LORE[kind]; if (!L) return [];
  const pool = L.lines.slice(), out = [];
  while (out.length < n && pool.length) { const i = Math.floor(r() * pool.length) % pool.length; out.push(pool.splice(i, 1)[0]); }
  return out.map(s => (wearP > 0 && r() < 0.4 ? wear(s, r, wearP) : s));
}
export function sagaLetter(kind, r) { const L = PLACE_LORE[kind]; return L && L.letters.length ? pick(rngOf(r), L.letters) : null; }
export function sagaMural(kind, r) { const L = PLACE_LORE[kind]; return L && L.murals.length ? pick(rngOf(r), L.murals) : null; }

// the secret chain of the Gilded Deep (merged into fragments.js SECRETS by index.js at import)
export const GILDED_SECRET = {
  gilded_deep: { name: 'The Gilded Deep', leads: 'bastion', answer: 'the hagglers are the Aurwrights of Orlhame, who set the Keepers\' lenses in gold and fell with the embers; gold still holds their wicks',
    steps: [
      { kind: 'village', text: 'there were kings under the stone, all in gold' },
      { kind: 'castle', text: 'send the gold below. the smiths are waiting' },
      { kind: 'tower', text: 'the deep smiths set this lens' },
      { kind: 'ruined_gate', text: 'forged in Orlhame' },
      { kind: 'bastion', text: 'ring in a sun. we made that' },
      { kind: 'bastion', text: 'Orlhame. say it once for me' },
    ] },
};
