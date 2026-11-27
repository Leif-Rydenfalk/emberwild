// Emberwild lore: the world bible. This is the truth behind the fragments; none of it is ever shown as
// text in the game. The player meets it only as places, objects and rare worn words. Spine (Leif): this
// is a broken world. A great war, then a plague. Everything is withered; most is ruin; a living hamlet
// or a manned castle is a rare and precious find.

// ---------- cosmology ----------
export const COSMOLOGY = {
  hush: 'Above and around everything is the Hush, which the Keepers called the Void: not darkness but the absence of anything that could be lit. It is patient. The Void Isles are where the world thins into it.',
  ember: 'Below everything burns the Ember, the world\'s under-hearth. Before the Taking it was a sealed warmth under the oldest stone; after it, the fallen embers of the Heart kindled it into a realm of its own.',
  dawn_heart: 'Between the Hush and the Ember hung the Dawn Heart, a living seed of first light. The world set around its warmth like frost around a breath. It was never a sun in the sky as stars are: it was tended, and it answered.',
  sun_now: 'The sun that still crosses the sky is the Heart\'s memory: a light without a source, which the sky goes on remembering. It warms less every age, in spirit if not in hours.',
  wicks: 'Every living thing carries a wick, a small borrowed flame of the Heart. At death the wick rises, is rekindled in the Heart, and is given again. The Keepers called this the Round. Experience gathered in life is wick-light, which is why the dying shed it.',
  silt: 'Since the Taking the Round is broken. A wick with no Heart to rise to sinks. Sunk wicks settle as Soul Silt, grey and faintly warm, full of names. Silt draws on the living wicks near it, and so the dead pull the living down. That drawing is the Greying.',
  crystal: 'Where the first light fell in the First Dawn it struck deep stone and stayed, growing as sky-crystal. It cuts what iron cannot because it is older than iron.',
  azurite: 'Azurite is stone that drank starlight. The Keepers learned to write in it: their arcane tables are azurite and memory.',
  obsidian: 'Where the Ember\'s heat met the world\'s water the black glass formed. Riftstone is obsidian that has been shown the Void and remembers it.',
  polarity: 'All things lean toward light (given, mending, seeing) or dark (taken, still, ending). The Ember is light that fell and became hunger; the Void is light\'s absence. Both are dark, in different ways.',
};

// ---------- eras: deepest first. remains[] lists what a player can still find of each ----------
export const ERAS = [
  { id: 'unlit', name: 'The Unlit', span: 'before reckoning',
    story: 'The Hush above, the Ember below, nothing between. The oldest stone formed in the dark, and great unnamed beasts lived and died in it.',
    remains: ['primeval stone at the bottom of the deep strata', 'bone caverns of beasts no one named', 'umbral stone that drinks lamplight'] },
  { id: 'first_dawn', name: 'The First Dawn', span: 'the Age of Falling Light',
    story: 'The Heart woke between the Hush and the Ember. Its first light fell like rain into the stone and stayed as sky-crystal. Green came, then eyes.',
    remains: ['sky-crystal veins below the sixteenth stratum', 'crystal caverns', 'gloomrock shot through with old light', 'the three magical forests, where the light fell thickest'] },
  { id: 'lamp', name: 'The Lamp Age', span: 'the gathering',
    story: 'People gathered around the warmth. The first Keepers of Lumen learned to tend the Heart and to bind starlight into azurite. They founded nine Lamps (orders) and laid the old roads and waystones. Every hearth had a lamp lit from the Heart.',
    remains: ['the oldest ruin halls and towers', 'waystones on the old roads', 'keeper tokens', 'trail ruins with sun-painted sherds'] },
  { id: 'high_lumen', name: 'High Lumen', span: 'the long noon',
    story: 'The Bright Kingdoms. The Keepers cut lenses that drew light down from the Heart into towers, vaults and cities. The Sun-Kept kings of the dunes bought light by the cup; the Tide Court raised its mirror under the sea; the Aerie climbed the sky isles to live nearer; the Deep Choir followed the crystal\'s song downward. Nobody counted what was drawn.',
    remains: ['desert tombs and sun temples', 'the drowned citadel', 'sky island ruins', 'sealed vaults of stored light', 'lens shards everywhere'] },
  { id: 'dimming', name: 'The Dimming', span: 'the reddening years',
    story: 'The Heart grew red and low. A Keeper of the Shuttered Hour, remembered only as the Quiet One, said the Heart was tired and must be covered and rested. The Lampward, who held the lenses, said it was only light. Bells were cast in this age to carry the Heart\'s tone. The Deep Choir went below and sealed itself in silence.',
    remains: ['bells in old hamlets', 'the deep city', 'tower inscriptions measuring a shortening dawn', 'the first reaver marks'] },
  { id: 'sundering', name: 'The Sundering', span: 'the Lens War',
    story: 'The great war. Keeper against Keeper: the Lampward, with the Bell-Thrones of the hearthfolk, the Sun-Kept and the Tide Court, against the Eclipse (the Quiet One\'s order) and those of the Aerie who sided with them. They fought over the last of the light: whether to draw it or to rest it. Castles fell, eclipse towers burned, levies were raised from every hamlet and never paid. It ended when the Quiet One reached the Heart and carried it into the Void Isles. That night is the Taking: the embers that tore loose fell through the floor of the world and kindled the Ember Realm; the sea did not go out with the tide and the coasts drowned; the dead in the bogs stood up.',
    remains: ['ruined castles and abandoned siege lines', 'scorched ruined gates where the ember burned up through', 'sunken ruins along every coast', 'mass graves and battlefields', 'broken eclipse towers', 'reaver camps (the unpaid levies\' children)'] },
  { id: 'greying', name: 'The Greying', span: 'the grey years',
    story: 'The plague after the war. With no Heart to rise to, the wicks of the dead sank and silted, and the silt drew on the living. Crops greyed at the root, trees died standing, the old coughed and went quiet, then everyone. The dead walked out of the bogs as mirewalkers and out of houses as hollowed folk. The hearthfolk learned two things: fire frees a wick upward (so they burned their dead, their bedding, their villages) and a bell\'s tone loosens silt (so they rang). The last Keeper host went down through the gates to gather the fallen embers and make a new sun; they burned in the Ember Realm. Three of them tried the Silt Kindling and became the Ashen Triad.',
    remains: ['plague pits and grave fields', 'grey rings daubed on doors', 'burned villages and ash fields', 'blighted farms with dead crops still standing', 'dead forests of standing grey trunks', 'ember fortresses and bastions below', 'soul silt and soul skeletons in the Ember Realm'] },
  { id: 'long_dusk', name: 'The Long Dusk', span: 'the bell age',
    story: 'What lived through. The Keepers are gone. A few hearthfolk hamlets survive around their bells; one or two castles are still manned by bell-thanes who hold only the keep. Reavers raid at harvest for lamps and lumen. Hexwrights keep the dark forest manors. Wayfarers are the only news. The roads are for the brave and the lost.',
    remains: ['the rare living hamlet with a ringing bell', 'one or two manned castles', 'lone houses, most sealed and empty', 'watchtowers whose fires went out one by one', 'raider camps and manors'] },
  { id: 'kindling', name: 'The Kindling', span: 'now',
    story: 'You wake. The last waystones were left for someone who might follow. The Heart is kept by the Hollow Warden in the Void Isles. Holding it again would let the sky remember, and the Round begin to turn.',
    remains: ['you'] },
];
export const ERA_BY_ID = Object.fromEntries(ERAS.map(e => [e.id, e]));

// ---------- peoples and factions ----------
// culture: the name generator in fragments.js CULTURES
export const PEOPLES = {
  keeper: { name: 'The Keepers of Lumen', culture: 'keeper', builds: ['ruin_hall', 'tower', 'vault', 'sanctum', 'waystone', 'trail_ruin', 'desert_ruin', 'jungle_ruin'],
    style: 'pale stone and stone brick, lens windows, lamp niches in nines, azurite inlay, sun-marks (☼) over doors',
    story: 'The order that tended the Dawn Heart, in nine Lamps. They taught the arcane craft, laid the roads, and in High Lumen drew the Heart down through lenses. They split in the Sundering: the Lampward (who drew) and the Eclipse (who would rest it). After the Taking their last host went down into the Ember and did not come back. None remain.',
    fate: 'gone', ranks: ['Lampwright', 'Lens-warden', 'Wick-reader', 'Star-binder', 'Waywarden', 'the Ninth Lamp (the high seat)'] },
  eclipse: { name: 'The Eclipse (the Shuttered Hour)', culture: 'pale', builds: ['void_city', 'floating_ship', 'tower'],
    style: 'palestone, shuttered windows, rooms with no lamps, a closed-eye sigil',
    story: 'The Keepers of the night hours, whose office was to cover the Heart so the world could sleep. Led by the Quiet One, who said the Heart was being drawn to death. Hated as traitors after the war. They followed him into the Void and gave him their wicks; their shells still keep his city.',
    fate: 'hollowed' },
  hearth: { name: 'The Hearthfolk', culture: 'hearth', builds: ['village', 'lone_house', 'castle', 'mine', 'watchtower', 'snow_dome', 'trail_ruin'],
    style: 'timber frame on cobble, thatch or plank roofs, a bell on a post at the hamlet\'s heart, workstations by the door',
    story: 'The common people, once the Keepers\' farmers, miners and bell-casters. They were levied by both sides of the Sundering and paid by neither. Most died in the Greying. The rest live in rare hamlets by the bell, ring at dusk, trade with wayfarers, and do not go below the stones.',
    fate: 'few survive', ranks: ['reeve', 'elder', 'bell-ringer', 'bell-thane (castle lords)'] },
  bell_thrones: { name: 'The Bell-Thrones', culture: 'hearth', builds: ['castle', 'watchtower'],
    style: 'stone keeps around a great bell; blue banners; signal-fire towers on the hills',
    story: 'The hearthfolk kingdoms that rose in High Lumen under thanes who held a bell cast from Keeper bronze. They marched for the Lampward. In the Greying they shut their gates; most castles died behind them. One or two still stand manned, holding only the keep, lighting a fire each night so the hills can see them.',
    fate: 'one or two holdfasts' },
  reavers: { name: 'The Reavers (the Unbelled)', culture: 'reaver', builds: ['raider_camp', 'manor'],
    style: 'hide tents, stolen banners, cages, lamp-racks, horn posts, bells smashed and hung upside down',
    story: 'Descended from the war\'s unpaid levies who would not go home to the bell. They believe the Hollow One took the sun and the rest is for whoever takes it: they raid for lamps and lumen, never for bread. Captains carry the omen banner. Hexwrights, their dark-learned casters, call rift wisps with void craft scraped from Eclipse ruins. They breed ironhorns in the dark forests.',
    fate: 'thriving in the dusk' },
  hexwrights: { name: 'The Hexwrights', culture: 'reaver', builds: ['manor'],
    style: 'great dark-timber manors in the duskwood, turned portraits, locked wings, rooms of iron cages',
    story: 'Reaver magicians who took the empty manors of the Bell-Thrones\' lords. They learned rift craft from shards and silt and pay their bands in lumen. They are why raids come with wisps and bad omens.',
    fate: 'masters of the manors' },
  tide: { name: 'The Tide Court', culture: 'tide', builds: ['citadel', 'shipwreck', 'sunken'],
    style: 'sea-stone and prism-glass, tiered courts, sea lamps behind green glass',
    story: 'A sea-people who held that the Heart\'s reflection in the water was its twin. They raised the citadel to keep the reflected light (the Drowned Lamp). They fought for the Lampward and traded for lenses by ship. On the night of the Taking the tide did not go out; the court went under. Three elders bound themselves to the citadel and hold it still.',
    fate: 'drowned; three elders remain' },
  hush: { name: 'The Deep Choir (the Hushed)', culture: 'hush', builds: ['deep_city', 'mine'],
    style: 'duskstone and hollow duskstone, vast quiet halls, no lamps, sound-catching shells and frames',
    story: 'Singers who followed the sky-crystal\'s song downward in High Lumen to hear the first light. In the Dimming they sealed themselves in. Something in the deep answered their song; they cut out their own speech to stay alive and put out their lamps. Their choir-master listened so hard that he became the Listener.',
    fate: 'silent; only the Listener remains' },
  dune: { name: 'The Sun-Kept', culture: 'dune', builds: ['tomb', 'desert_ruin'],
    style: 'sandstone, mirror shafts to the sky, traps on the floor, kings buried with sunshard',
    story: 'Dune kings who bought the Heart\'s light by the cup and were buried with it so that they might sail the dawn boat into the Heart. They marched for the Lampward with sun-mirrors. Their tombs still hold stolen light; their dead walk the dunes, dry and patient.',
    fate: 'tombs; dune walkers' },
  root: { name: 'The Green Choir', culture: 'root', builds: ['jungle_shrine', 'jungle_ruin'],
    style: 'mossy stone in the canopy, lever puzzles, arrow traps, rain basins',
    story: 'Rainforest people who believed the Heart lived in growing things and sang it slowly into the leaves. They did not fight in the Sundering. Their forests withered least of all, which is a riddle some fragments ask.',
    fate: 'gone into the green' },
  aerie: { name: 'The Aerie', culture: 'aerie', builds: ['sky_island_ruins', 'floating_ship'],
    style: 'white stone and feather-carving on drifting isles, rope bridges, open altars to the sky',
    story: 'Keepers and pilgrims who climbed the high isles to live nearer the Heart. They watched it carried away and could do nothing. Some followed the Eclipse on drift wings. A few hermits stayed on the isles, and do not come down.',
    fate: 'a few hermits' },
  mire: { name: 'The Bog-Wives', culture: 'mire', builds: ['hermit_hut'],
    style: 'stilt huts in the swamp, cauldrons, drying racks of caps and reeds',
    story: 'Swamp herb-wives, older than the Keepers, who first brewed with ember wart and bone. Some lived through the Greying by staying away from everyone. The bog crones are what the craft becomes when the silt gets into it.',
    fate: 'a few hermits; bog crones' },
  cinder: { name: 'The Cinder Thanes and the Hagglers', culture: 'cinder', builds: ['bastion', 'ember_fortress'],
    style: 'blackstone and gold, hoard halls, broken bridges over lava',
    story: 'Ember-born, kindled from the fallen embers after the Taking. They love gold because it holds the Heart\'s colour. The Keeper host built the ember fortresses; the thanes walled the bastions to hoard. The hagglers trade; the boars and imps guard the cores.',
    fate: 'masters of the Ember Realm',
    // lore v2 (saga.js GILDED_DEEP): who they were before the Sundering
    before: 'Orlhame, the Gilded Deep: the Aurwrights who set every Keeper lens in gold, nearest the sealed Ember. The floor broke beneath them at the Taking and they fell with the embers; gold still holds their wicks, which is why they hoard it and give all else away.' },
  drowned_dead: { name: 'The Risen Dead', culture: 'hearth', builds: [],
    story: 'Mirewalkers stood up from the bogs the night of the Taking; hollowed folk came later, out of sealed houses in the Greying; tide walkers from drowned streets; dune walkers from tombs; frost archers from the northern march; charred skeletons from the Ember host. All are bodies whose wicks could not rise.',
    fate: 'everywhere at night' },
};

// who fought whom, and how they stand now (-2 war .. +2 kin)
export const RELATIONS = [
  ['keeper', 'eclipse', -2, 'the Sundering: Lampward against Eclipse'],
  ['bell_thrones', 'eclipse', -2, 'burned the eclipse towers'],
  ['bell_thrones', 'keeper', 1, 'marched for the Lampward; were never thanked'],
  ['hearth', 'keeper', 1, 'served them; still keep their lamps lit out of habit'],
  ['hearth', 'reavers', -2, 'raided every harvest'],
  ['reavers', 'bell_thrones', -2, 'the unpaid levies\' grudge'],
  ['hexwrights', 'eclipse', 0, 'scavenge its rift craft'],
  ['tide', 'keeper', 1, 'traded for lenses by ship'],
  ['dune', 'keeper', 1, 'bought light by the cup'],
  ['hush', 'keeper', 0, 'withdrew; sealed the deep'],
  ['root', 'keeper', 0, 'took no side'],
  ['aerie', 'eclipse', 1, 'some followed on drift wings'],
  ['cinder', 'keeper', -1, 'the host came down for their embers'],
  ['mire', 'hearth', 0, 'traded remedies; kept apart'],
];

// ---------- catastrophes ----------
export const CATASTROPHES = {
  sundering: { name: 'The Sundering (the Lens War)', what: 'Keeper against Keeper over the dimming Heart: draw it or rest it.',
    shows: ['ruined castles', 'abandoned siege camps and ladders', 'battlefield graves', 'burned eclipse towers', 'arrows in old timber', 'broken banners'] },
  taking: { name: 'The Taking', what: 'The Quiet One carried the Heart into the Void Isles. Embers fell below, the sea rose, the bog dead stood.',
    shows: ['ruined gates scorched from below', 'sunken streets', 'void city', 'mirewalkers'] },
  greying: { name: 'The Greying (the Grey)', what: 'Souls with nowhere to rise silt into the ground and draw on the living: blight, sickness, the walking dead.',
    shows: ['plague pits and mass graves', 'grey rings on doors', 'blighted farms', 'dead forests', 'ash fields where villages were burned', 'nailed doors', 'bones in beds'] },
  drowning: { name: 'The Drowning', what: 'On the night of the Taking the tide did not go out.', shows: ['sunken ruins', 'shipwrecks on inland reefs', 'the drowned citadel'] },
  descent: { name: 'The Descent', what: 'The last Keeper host went down to gather embers and make a new sun; it burned.', shows: ['ember fortresses', 'charred skeletons', 'soul silt', 'the Ashen Triad'] },
};

// how the Greying shows in the land: a generator vocabulary (names match stories.js SIGNS where shared)
export const GREYING_SIGNS = {
  dead_trees: 'standing grey trunks with no leaves, often in a ring around a grave field',
  ash_field: 'grey-black ground, charred stumps, a burned foundation in the middle',
  blighted_crop: 'farmland with dead (grey/brown) crops still standing in rows',
  plague_pit: 'a filled pit with bones and soul silt, a few stones on top, sometimes a post',
  mass_grave: 'a long mound with many simple markers, battle or plague',
  grey_ring: 'a ring of grey (gravel/ash) painted or laid at a door: the house had the Grey',
  nailed_door: 'a door blocked by planks from outside',
  burned_village: 'charred frames, collapsed roofs, one chimney standing',
  siege_camp: 'tent frames, a dead fire, ladders, arrows, a broken ram, facing a wall',
  soul_silt: 'patches of soul silt in the overworld mark where many died',
};

// ---------- places by biome / realm ----------
export const PLACES = {
  plains: 'The old heartlands of the Bell-Thrones. Grave fields, burned hamlets, siege lines, trail ruins on the old roads; rarely, a living hamlet with its bell.',
  meadow: 'Where the Lampward camped before the march. Flowers grow thick over the battlefields.',
  forest: 'Woodcutters\' lone houses, most sealed. Some stands are dead and grey to the heart.',
  birch_forest: 'Pale woods the Keepers planted for lens-frames. Trail ruins and waystones.',
  dark_forest: 'Duskwood: the Bell-Thrones\' lords hunted here; now the hexwrights keep their manors and breed ironhorns.',
  pine_taiga: 'The northern march. Watchtowers in a line, fires long out; reaver camps in clearings.',
  snowy_tundra: 'Where hearthfolk fled north because the Grey does not like the cold. Snow domes with food under the floor.',
  snowy_peaks: 'The Aerie climbed from here. Frost archers patrol the old passes.',
  stony_peaks: 'Watchtower ruins and the last signal fires.',
  desert: 'The kingdom of the Sun-Kept. Tombs and sun temples; the dune walkers keep them.',
  badlands: 'Red ground where the sun-mirrors burned an army. Old mine-heads.',
  savanna: 'Amberwood country, raided often. Trail ruins and reaver camps.',
  swamp: 'Bog-wives\' huts and bog crones. The mirewalkers first stood up here.',
  rainforest: 'The Green Choir\'s shrines, overgrown and unwithered.',
  mushroom_isles: 'Islands that never needed the sun. Something about them is older than the Heart.',
  beach: 'Shipwrecks from the night of the Drowning.',
  ocean: 'Sunken streets and bells under the water.',
  deep_ocean: 'The Tide Court\'s citadel, where the Drowned Lamp still burns.',
  river: 'Mills and fords, mostly empty.',
  gloamwood: 'Blue-lit wood where the first light fell thickest. Motes rise like wicks and nothing withers. The Keepers buried lenses here.',
  elderwood: 'Golden ancient wood, the Lamp Age forest. Its trees are older than the war and remember it.',
  veilwood: 'Violet wood where the Void thins near the ground. Sleep here and you hear the Hush.',
  sky_meadow: 'Sky archipelagos far above: the Aerie\'s isles, drifting, still green because they remember the light.',
  ember: 'The Ember Realm: kindled by the Heart\'s fallen embers. Soul silt plains (the sunk dead), ember fortresses of the Keeper host, bastions of the cinder thanes, rivers of fire.',
  void: 'The Void Isles: where the world thins into the Hush. Obsidian spires with void crystals around the Warden\'s isle, the pale city of the Eclipse, ships that sailed off the edge.',
};

// ---------- the deep strata as layers of history (worldgen.js STRATA, CAVE_BIOMES) ----------
export const STRATA = [
  { stone: 'duskstone', era: 'lamp', story: 'Laid down while the Lamps were lit. The Deep Choir built in it; hollow duskstone is where they cut their listening rooms.' },
  { stone: 'gloomrock', era: 'first_dawn', story: 'Stone that took the first rain of light. Sky-crystal runs richest at its top.' },
  { stone: 'umbral_stone', era: 'unlit', story: 'Stone from before the light, that drinks a lamp\'s glow. The Choir would not dig into it.' },
  { stone: 'abyssal_basalt', era: 'unlit', story: 'The Ember\'s first crust, cooled before anything lived.' },
  { stone: 'primeval_stone', era: 'unlit', story: 'The bones of the world. Nothing is written in it.' },
];
export const CAVE_STORIES = {
  plain: 'Plain caves: water\'s slow work.',
  crystal: 'Crystal caverns: where the First Dawn fell like rain.',
  magma: 'Magma seas: the Ember reaching up, hungrier since the Taking.',
  fungal: 'Fungal depths: the Deep Choir\'s gardens, gone wild.',
  flooded: 'Flooded abyss: the Drowning\'s water, still sinking.',
  bones: 'Bone caverns: beasts of the Unlit, and lower, things that were not beasts.',
};

// ---------- what survived, and how (living variants are rare; this is why each lived) ----------
export const SURVIVAL = {
  bell: 'The bell was rung at every dusk, without fail. Its tone loosens the silt before it settles in the fields.',
  cold: 'They went north. The Grey settles slowly in frozen ground.',
  fire: 'They burned everything the sick touched, the same night.',
  isolation: 'They let no one in, not even kin.',
  height: 'They lived high, above the silt-line, on rock.',
  green: 'They lived near living wood (gloamwood, elderwood) where the first light still rises from the ground.',
  bellward: 'An iron bellward kept the dead off the bell.',
};

// one-paragraph arc for summaries (never shown in game)
export const ARC = [
  'Between the Hush above and the Ember below hung the Dawn Heart, the living seed of first light; the world set around it.',
  'Every living thing carries a wick of that light, which rises at death and is given again: the Round.',
  'The Keepers of Lumen tended the Heart, bound starlight into azurite and laid the roads; the peoples prospered around them.',
  'In High Lumen they drew the Heart down through lenses into every tower, tomb and court, and did not count.',
  'The Heart reddened. The Quiet One, a Keeper of the night hours, said it must be covered and rested; the Lampward said it was only light.',
  'The Sundering followed: Keeper against Keeper, the Bell-Thrones, Sun-Kept and Tide Court marching for the lenses.',
  'It ended with the Taking: the Quiet One carried the Heart into the Void Isles to save it, and was hollowed by keeping it.',
  'Embers that tore loose fell through the world\'s floor and kindled the Ember Realm; the tide did not go out; the bog dead stood.',
  'Then the Greying: wicks with no Heart sank as Soul Silt and drew on the living. Blight, sickness, the walking dead.',
  'Hearthfolk burned their dead and rang their bells. The last Keeper host went below to make a new sun and burned.',
  'Three of them bound their own souls in silt to burn as a heart: the Ashen Triad, still burning, still failing.',
  'The Deep Choir silenced itself; its master became the Listener. The Tide Court drowned; three elders hold its lamp.',
  'Now is the Long Dusk: ruins everywhere, a few hamlets by their bells, one or two manned castles, reavers at harvest.',
  'You wake, the last of those who follow. The Heart is kept by the Hollow Warden in the Void.',
  'Hold it and the sky remembers; the Round may turn again. Whether that is mercy or another drawing, the world does not say.',
];
