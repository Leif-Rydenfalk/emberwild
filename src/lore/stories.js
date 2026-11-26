// Emberwild lore: a story for every structure. Each structure kind has 8-20 templates of what happened
// there: who, why it was built, what befell it, what a builder should leave behind (physicalSigns, from
// the SIGNS vocabulary), loot hints (item names) and a few very short inscriptions. Most places are
// ruined or abandoned by the Sundering (war) or the Greying (plague); living variants are rare and say
// how they lived. storyFor(kind, rng, ctx) picks and fills one deterministically.
import { rngOf, pick, nameOf, placeOf, titleOf, wear, DIRS, fragmentFor, secretFor } from './fragments.js';

// what a generator can build. Keep names stable: builders switch on them.
export const SIGNS = {
  breach: 'a hole torn through an outer wall', collapse: 'fallen roof or floor, rubble inside', burn: 'charred planks, burnt frames',
  scorch: 'blackened stone, fire marks up the walls', ash_field: 'ash/gravel ground and charred stumps around', bones: 'scattered bones',
  mass_grave: 'a long mound with many plain markers', plague_pit: 'a filled pit: bones, soul silt, stones on top', grave: 'one grave with a marker',
  grey_ring: 'a ring of gravel or ash laid at a door', nailed_door: 'a door blocked with planks from outside', barricade: 'furniture/planks piled against a door or gap',
  siege_camp: 'tent frames, dead fire, broken ram facing a wall', ladders: 'ladders against a wall', arrows: 'arrows stuck in timber and ground',
  broken_bell: 'a cracked bell on the ground', bell_live: 'a bell on its post, intact', cold_hearth: 'a hearth with ash and no fire',
  lit_hearth: 'a burning hearth or campfire', empty_bed: 'beds, made, no one', bones_in_bed: 'bones lying in a bed',
  blighted_crop: 'farmland with dead crops in rows', tended_field: 'farmland with living crops', dead_trees: 'leafless grey trunks nearby',
  overgrowth: 'vines, moss, leaves through the walls', flood: 'water standing inside', webs: 'cobwebs thick in corners',
  cage: 'a spawner cage', empty_cage: 'an iron-bar cell, door open', altar: 'a raised stone table', lens: 'glass or crystal set in a frame',
  lamp_out: 'lamp niches, lamps unlit or missing', lamp_lit: 'lamps still burning', sealed_door: 'a door bricked up', hidden_room: 'a room reached only by breaking a wall',
  trap: 'a pressure plate, tripwire or pit', banner: 'a banner hanging', torn_banner: 'a banner fallen, torn', statue: 'a figure of stone',
  throne: 'a stone or wood seat on a dais', chest_hidden: 'a chest under the floor or behind a wall', soul_silt: 'soul silt on the ground',
  skulls: 'skulls set out in a row', cart: 'a cart or mine cart, abandoned', rails: 'mine track', smoke: 'a chimney or campfire smoking',
  livestock: 'animals penned', ice: 'packed ice inside', mushrooms: 'mushrooms growing in the dark', cauldron: 'a cauldron', tablet: 'a lore tablet',
  mural: 'coloured blocks set as a picture', sherds: 'broken pots and buried sherds', wreck: 'a broken hull', prism: 'sea glass, prism lights',
  gold_pile: 'gold blocks heaped', lava: 'lava close by', bridge_broken: 'a bridge that ends in air', palestone: 'palestone walls', void_crystal: 'a void crystal on a pillar',
  feathers: 'white wool/feather offerings', stair_down: 'a stair going down into dark', well: 'a well', stocks: 'stocks or a gibbet', tents: 'hide tents',
  portraits: 'paintings turned to the wall', iron_bars: 'iron bars on windows', shells: 'stacked shells and sound frames', frame: 'an empty portal frame',
  footprints: 'a trodden path into it', offering: 'small things left on a ledge', ladder_down: 'a ladder into a shaft', tally: 'tally marks scratched into a wall',
};

// per kind: default people (name culture) and era; `alias` lists structures.js kind names that map to it
export const KINDS = {
  village: { people: 'hearth', era: 'greying', alias: ['settlement'], title: 'Scratched board' },
  lone_house: { people: 'hearth', era: 'greying', alias: ['house', 'cottage'], title: 'Scratched board' },
  manor: { people: 'hexwrights', era: 'long_dusk', title: 'Dusty page' },
  castle: { people: 'bell_thrones', era: 'sundering', alias: ['keep', 'holdfast'], title: 'Carved stone' },
  mine: { people: 'hearth', era: 'high_lumen', title: 'Pit sign' },
  dungeon: { people: 'keeper', era: 'lamp', title: 'Scratched stone' },
  ruin_hall: { people: 'keeper', era: 'high_lumen', alias: ['hall', 'ruin'], title: 'Worn tablet' },
  tower: { people: 'keeper', era: 'dimming', title: 'Worn tablet' },
  vault: { people: 'keeper', era: 'high_lumen', title: 'Seal stone' },
  sanctum: { people: 'keeper', era: 'sundering', title: 'Keeper stone' },
  deep_city: { people: 'hush', era: 'dimming', title: 'Silent stone' },
  shipwreck: { people: 'tide', era: 'sundering', title: 'Logbook page' },
  citadel: { people: 'tide', era: 'sundering', title: 'Drowned tablet' },
  raider_camp: { people: 'reavers', era: 'long_dusk', title: 'Torn order' },
  hermit_hut: { people: 'mire', era: 'greying', title: 'Damp note' },
  snow_dome: { people: 'hearth', era: 'greying', title: 'Frosted note' },
  tomb: { people: 'dune', era: 'high_lumen', title: 'Tomb stone' },
  jungle_shrine: { people: 'root', era: 'lamp', title: 'Mossy tablet' },
  trail_ruin: { people: 'hearth', era: 'lamp', title: 'Painted shard' },
  ruined_gate: { people: 'keeper', era: 'greying', title: 'Scorched stone' },
  bastion: { people: 'cinder', era: 'greying', title: 'Charred plaque' },
  ember_fortress: { people: 'keeper', era: 'greying', alias: ['ember_hall'], title: 'Charred plaque' },
  void_city: { people: 'eclipse', era: 'sundering', title: 'Pale shard' },
  floating_ship: { people: 'eclipse', era: 'sundering', alias: ['void_ship'], title: 'Pale shard' },
  sky_island_ruins: { people: 'aerie', era: 'high_lumen', alias: ['sky_ruin', 'sky_island'], title: 'Wind-worn stone' },
  desert_ruin: { people: 'dune', era: 'high_lumen', title: 'Sand-worn tablet' },
  jungle_ruin: { people: 'root', era: 'lamp', title: 'Mossy tablet' },
  sunken: { people: 'tide', era: 'sundering', title: 'Drowned tablet' },
  watchtower: { people: 'bell_thrones', era: 'sundering', title: 'Carved post' },
  waystone: { people: 'keeper', era: 'lamp', title: 'Waystone' },
};
// faction -> name culture (fragments.js CULTURES)
const CULT = { hearth: 'hearth', bell_thrones: 'hearth', keeper: 'keeper', eclipse: 'pale', reavers: 'reaver', hexwrights: 'reaver', tide: 'tide', hush: 'hush',
  dune: 'dune', root: 'root', aerie: 'aerie', mire: 'mire', cinder: 'cinder', pale: 'pale' };

export const ALIAS = {};
for (const k in KINDS) { ALIAS[k] = k; for (const a of KINDS[k].alias || []) ALIAS[a] = k; }
export const canonicalKind = k => ALIAS[k] || null;

// T(state, people|null, who, purpose, event, signs, loot, inscriptions)
// state: ruined | abandoned | living (rare) | haunted (still held by the hostile or the dead)
// signs, loot: space-separated; inscriptions: '~'-separated. {name} {name2} {title} {place} {n} {dir} are filled.
const T = (state, people, who, purpose, event, signs, loot, ins) =>
  ({ state, people, who, purpose, event, physicalSigns: signs.split(' ').filter(Boolean), lootHints: loot.split(' ').filter(Boolean), inscriptions: ins.split('~').map(s => s.trim()).filter(Boolean) });
const W = { ruined: 1, abandoned: 1, haunted: 0.8, living: 0.12 };

export const STORIES = {
  village: [
    T('abandoned', null, 'the hamlet of {place}, under reeve {name}', 'farming the old Keeper fields by the bell', 'the Grey came at harvest. They burned the sick houses and rang until the bell cracked, then left in the night', 'broken_bell burn grey_ring blighted_crop plague_pit cold_hearth', 'bread wheat_seeds faded_letter old_coin', 'ring at dusk~{name}. {name2}. the small ones~we burned the barley'),
    T('ruined', null, 'the folk of {place}', 'a market hamlet on the old road', 'raided in the Long Dusk: reavers took the lamps and the bell and fired the roofs', 'burn breach arrows broken_bell bones torn_banner', 'old_coin iron_ingot torch string', 'take the lamps~no strangers after the lamp is lit~░░ ░░ ░░'),
    T('abandoned', null, '{place}, a hamlet of nine houses', 'the miners\' village above a seam', 'sealed house by house as the Grey went through; the last family nailed their own door', 'nailed_door grey_ring empty_bed bones_in_bed dead_trees', 'coal torch faded_letter bread', 'seven left. then five.~{name} kept the fire. now I keep it~do not go below the stones'),
    T('ruined', null, 'the levy-hamlet of {place}', 'a hamlet that sent its men to the Sundering', 'its men went to the war and did not come back; the women and old men held two winters, then the grey took the rest', 'mass_grave cold_hearth blighted_crop empty_bed torn_banner', 'old_coin bread faded_letter keeper_token', 'for {name}, who walked east~the ninth winter~they were never paid'),
    T('abandoned', null, '{name}\'s folk at {place}', 'a hamlet by a ford', 'the river silted grey and the fish died; they followed the wayfarer south', 'cold_hearth well blighted_crop empty_bed footprints', 'wheat_seeds apple string', 'the well is grey. dig another~gone south with the wayfarer'),
    T('ruined', null, 'the bell-hamlet of {place}', 'the last stop before the high road', 'the dead came up from the bog the night of the Taking and the bell was not rung in time', 'breach bones broken_bell barricade burn', 'iron_ingot torch bread', 'if the bell stops, go to the hill~one more for the bell'),
    T('abandoned', null, 'the shepherds of {place}', 'wool and bells for the thanes', 'the flocks greyed and fell; the shepherds burned the pens and walked north into the cold', 'ash_field cold_hearth empty_cage dead_trees', 'string coal bread', 'the grey does not like the cold~gone north'),
    T('ruined', null, 'the plague hamlet of {place}', 'a village that took in the sick from the road', 'it took in the sick. there is a pit behind the chapel that holds the village and its guests', 'plague_pit grey_ring nailed_door bones_in_bed blighted_crop', 'bone faded_letter old_coin', 'we let them in~the pit is full. dig another~░░ ░░ forgive'),
    T('ruined', null, '{place}, a hamlet the war walked through', 'a farm village between two castles', 'both armies foraged it in the Sundering. what they left, the Grey took', 'siege_camp burn blighted_crop arrows mass_grave', 'arrow old_coin bread', 'no one asked us which side~the barley went to both'),
    T('living', null, 'the hamlet of {place}, under elder {name}', 'the bell-folk who lived', 'they rang at every dusk without fail and burned whatever the sick touched the same night. a bellward keeps the bell', 'bell_live lit_hearth tended_field livestock smoke', 'bread apple wheat_seeds', 'ring at dusk~we are still here~the rye came up green. green!'),
    T('living', null, 'the snow-edge hamlet of {place}', 'refugees who stayed where the cold begins', 'the Grey settles slowly in frozen ground; they live thinly and trade with the wayfarer', 'bell_live lit_hearth smoke tended_field', 'bread coal leather', 'the cold keeps us~one more winter'),
    T('abandoned', null, 'the bell-casters of {place}', 'they cast the hamlet bells from Keeper bronze', 'they cast bells until there was no one left to ring them', 'cold_hearth broken_bell grave tally', 'iron_ingot gold_ingot old_coin', 'a bell for every hearth~ring them anyway'),
  ],
  lone_house: [
    T('abandoned', null, '{name}, a woodcutter', 'a house at the edge of the wood', 'the trees died standing around it; the woodcutter went for help and the door was nailed behind him', 'nailed_door dead_trees cold_hearth empty_bed', 'coal torch apple', 'the trees stopped whispering in autumn~gone for help'),
    T('ruined', null, 'a family of three', 'a farm a day from any bell', 'the Grey came to the house; one of them nailed the door shut from outside, and walked away', 'nailed_door grey_ring bones_in_bed blighted_crop', 'faded_letter bread', 'I nailed it shut from outside. forgive me'),
    T('abandoned', null, '{name} the hedge-priest', 'a hermitage on the old road', 'he tended the dying who came up the road until the road stopped bringing them', 'grave grave cold_hearth tally altar', 'book faded_letter bone', 'three on the beam. one for each winter~rest, traveller'),
    T('ruined', null, 'a deserter of the Sundering', 'he hid here from the levy', 'reavers found him; or his own side did', 'breach arrows burn bones', 'iron_sword old_coin bread', 'I would not go~they came anyway'),
    T('abandoned', null, 'an old widow, {name}', 'a cottage with an apple tree', 'she outlived everyone she knew. there is one bowl, one cup, one bed', 'empty_bed cold_hearth grave', 'apple faded_letter old_coin', 'one bowl. one cup. one bed. enough~she sleeps under the apple'),
    T('ruined', null, 'a miller and his son', 'a mill on a dead stream', 'the stream silted grey; the son went for water and did not come back', 'cold_hearth well blighted_crop collapse', 'wheat_seeds bread', 'he went for water and the water kept him'),
    T('abandoned', null, 'a lamp-keeper\'s daughter', 'the house of the Keepers\' lamp-man for the hamlet below', 'when the Keepers stopped coming she kept the lamp lit alone, years, and then oil ran out', 'lamp_out cold_hearth tally empty_bed', 'torch lens_shard keeper_token', 'keep the lamps lit~no one came~the key is under the sill'),
    T('haunted', null, 'what was {name}', 'a herder\'s house', 'he took the Grey and did not die of it. he is still inside, in the dark', 'nailed_door grey_ring barricade bones', 'bone string', 'do not open~the dog knew first'),
    T('living', null, '{name}, alone', 'a woodcutter who never went to the village', 'no one came in, not even kin. so nothing came in', 'lit_hearth smoke tended_field livestock', 'bread apple coal', 'go away~I heard the bell from here, once'),
  ],
  manor: [
    T('haunted', 'hexwrights', 'the hexwright {name} {title}', 'a bell-thane\'s hunting manor in the duskwood, taken by reavers', 'the thane\'s line died of the Grey; the hexwrights moved in and made the cellars into cage-rooms', 'portraits cage iron_bars banner hidden_room', 'book tarnished_key gold_ingot trim_dusk', 'the house remembers its guests~the cellar is not a cellar'),
    T('abandoned', 'bell_thrones', 'the house of Thane {name}', 'a summer house of the Bell-Thrones', 'the thane shut the gates when the Grey came and held a feast every night; no one left the hall again', 'bones throne cold_hearth portraits sealed_door', 'gold_ingot old_coin golden_apple book', 'dine at the ninth bell. do not be late~the lord is not to be woken'),
    T('haunted', 'hexwrights', 'the hexwright circle of {place}', 'a manor turned into a school of rift craft', 'they scraped void shards from Eclipse towers and learned to call wisps. a rite in the east wing went wrong', 'scorch cage portraits altar hidden_room', 'book tarnished_key skycrystal', 'His Grace has taken the east wing for the rite~no lamps in the long gallery'),
    T('ruined', 'bell_thrones', 'Lady {name} of {place}', 'the manor of a widow of the Sundering', 'she waited for her lord to come back from the war. the servants left. she did not', 'empty_bed portraits overgrowth cold_hearth', 'book faded_letter gold_ingot', 'my lady laughs in the empty rooms~I stayed'),
    T('haunted', 'reavers', 'Captain {name} {title}', 'a reaver captain\'s winter seat', 'they keep ironhorns in the stables and stolen lamps in the cellar; the lamps are never lit', 'banner cage lamp_out iron_bars arrows', 'iron_sword bow old_coin trim_dusk', 'the ironhorns are not to be fed by hand~take the lamps'),
    T('abandoned', 'bell_thrones', 'the steward {name}', 'the manor of a castle\'s steward', 'he sold the castle\'s grain to the reavers for lumen and was hanged at his own door', 'stocks portraits barricade cold_hearth', 'old_coin gold_ingot tarnished_key', 'count the doors. there is one more~the hexwright pays in lumen'),
    T('haunted', 'hexwrights', 'the hollowed household', 'a manor where the hexwrights tried to cure the Grey with rift craft', 'the cure kept them walking', 'cage grey_ring bones_in_bed portraits hidden_room', 'book bone golden_apple', '░░ servants left in the night~the cure works. they walk'),
    T('ruined', 'bell_thrones', 'the house of {name}', 'a manor that kept the last library of the Bell-Thrones', 'reavers burned the library for warmth in a hard winter', 'burn collapse portraits', 'book faded_letter', 'the books are warm one night~I wept'),
  ],
  castle: [
    T('ruined', null, 'Thane {name} of {place}', 'a bell-throne castle on the marches', 'besieged by the Eclipse host in the Sundering; the gate held nine days. on the tenth the walls were breached and the bell taken', 'breach siege_camp ladders arrows mass_grave torn_banner broken_bell', 'iron_sword bow arrow old_coin gold_ingot', 'the gate held nine days~hold, said the thane. we held'),
    T('abandoned', null, 'the garrison of {place}', 'a castle that shut its gates in the Greying', 'they held out the Grey with walls and fire, but it was inside with them. the siege lines outside were their own dead', 'grey_ring plague_pit barricade empty_bed torn_banner', 'bread iron_ingot faded_letter', 'no quarter to the grey~the keep is ours. only the keep'),
    T('ruined', null, 'Thane {name} {title}', 'a castle that marched for the Lampward', 'it sent every man to the war. the reavers walked in through an open gate a year later', 'breach burn torn_banner bones cold_hearth', 'old_coin iron_ingot gold_ingot', 'the banners were blue once~seven towers. six. five.'),
    T('ruined', null, 'the siege of {place}', 'a castle besieged by its own levy', 'the unpaid levies came home and laid siege to their thane. both sides died of the Grey in the second winter. the siege camp is still there', 'siege_camp ladders mass_grave breach arrows tents', 'arrow bow old_coin iron_sword', 'pay the archers in bread. there is no coin~the siege lines are still out there. nobody in them'),
    T('ruined', null, 'the bell-throne of {place}', 'the seat of a high thane, where the great bell hung', 'the Eclipse cracked the great bell with rift craft in the Sundering; the Grey came in through the crack, they said', 'broken_bell breach throne scorch torn_banner', 'gold_ingot skycrystal old_coin', 'the bell-throne is empty. ring for it anyway'),
    T('abandoned', null, 'the last thane of {place}, {name}', 'a castle held by a boy-thane', 'he was nine when the Grey took his father; he held the keep alone with an old sergeant until they too went quiet', 'empty_bed throne cold_hearth tally', 'iron_sword bread faded_letter', 'I am thane now~the sergeant says hold'),
    T('ruined', null, 'the garrison of {place}', 'a castle above a dead town', 'they came up the well. the defenders burned the stair and the keep with it', 'burn collapse well bones', 'iron_ingot arrow', 'they came up the well~oil on the stair. then fire'),
    T('ruined', null, 'Thane {name}', 'a castle of the eastern Bell-Throne', 'its thane opened the gate to the Eclipse to save his people; his own allies hanged him and burned the town', 'burn stocks breach torn_banner', 'old_coin gold_ingot', 'he opened the gate~traitor. or kind'),
    T('haunted', 'reavers', 'Captain {name} {title}', 'a castle the reavers took and keep', 'the reavers hold the walls and the bell hangs upside down in the hall', 'banner broken_bell cage arrows lamp_out', 'iron_sword bow arrow gold_ingot', 'no bells~a lamp for every head'),
    T('living', null, 'Thane {name} {title}, holding {place}', 'one of the last manned castles', 'they hold only the keep and light a fire on the tower every night so the hills can see someone lives', 'lit_hearth bell_live banner tended_field livestock smoke', 'bread iron_ingot arrow', 'we are the last lit wall. let them see us~to the last wall'),
    T('living', null, 'the bell-sisters of {place}', 'a castle held by those who ring', 'nine women ring the great bell in shifts day and night; nothing grey has passed the gate in a generation', 'bell_live lit_hearth tended_field banner', 'bread golden_apple book', 'ring. always ring~the bell remembers our names'),
  ],
  mine: [
    T('abandoned', null, 'the delving guild of {place}', 'iron and coal for the Bell-Thrones\' war', 'the war ended and so did the pay; the last shift walked out and left the carts', 'rails cart cold_hearth tally ladder_down', 'coal iron_ingot torch mine_track', 'shift 9. the seam ran deeper~cart 4 stuck. walked out'),
    T('ruined', null, 'foreman {name}', 'a deep azurite working for the Keepers', 'the miners struck something in the deep that was not stone. the lower galleries are sealed with rubble from the inside', 'collapse sealed_door rails webs bones', 'azurite iron_pickaxe torch', 'we struck something that was not stone~do not wake the silk'),
    T('haunted', null, 'the silk-mine of {place}', 'a gold mine', 'crawlers nested in the old shafts; the cage in the lower gallery still breeds them', 'webs cage rails bones cart', 'gold_ingot string torch', 'do not wake the silk~Tam went down alone'),
    T('abandoned', null, 'the miners of {place}', 'a mine that kept working through the Grey', 'down here the Grey was slow, so they lived below; one by one they stopped coming up, and then stopped', 'tally empty_bed cold_hearth rails mushrooms', 'bread coal torch', 'the deep pays, the deep takes~lamp oil for two days. so, two days'),
    T('ruined', null, '{name} and the blasting crew', 'a powder-keg working for a castle\'s war', 'a keg went off in the main gallery; the rest of the crew dug for nine days', 'collapse bones rails tally', 'blastkeg coal iron_ingot', 'the props are rotten. so is the foreman~dig'),
    T('abandoned', 'hush', 'the Deep Choir\'s outer diggers', 'a shaft cut toward the crystal\'s song', 'they went down, sealed the way behind them, and the miners above heard singing for a year', 'stair_down sealed_door rails shells', 'azurite skycrystal torch', 'the stone hums here~below the cages, the singing'),
    T('abandoned', null, 'a levy of miners', 'tunnelling under a besieged castle\'s wall', 'the castle fell before the tunnel reached it; they left their tools and went to see', 'rails cart ladder_down tally', 'iron_pickaxe torch coal', 'three more spans and we are under the wall'),
    T('ruined', null, 'the blue-seam crew', 'azurite for the arcane tables', 'they kept the best blue for the Keepers who never came back for it', 'rails chest_hidden cold_hearth', 'azurite torch bread', 'blue in the wall. leave it for the Keepers'),
  ],
  dungeon: [
    T('haunted', 'keeper', 'a Wick-reader named {name}', 'a cell where the Keepers caged a shadow to study the dark', 'the warden died; the cage did not. it still breeds what was bound', 'cage bones webs tally', 'bone string book', 'it is still in there~do not feed the cage'),
    T('haunted', 'keeper', 'the third warden', 'a Keeper prison under a ruin', 'three wardens kept it in turn. there was no fourth', 'cage empty_cage bones tally', 'bone iron_ingot golden_apple', 'I am the third warden. there was no fourth'),
    T('haunted', 'hexwrights', 'a hexwright', 'a reaver caster\'s breeding pit', 'the hexwright tried to tame what the cage bred and was not tame enough', 'cage bones scorch', 'book bone arrow', 'count them as they come'),
    T('haunted', 'keeper', 'unknown', 'an older cell the Keepers found and kept', 'the ward is breaking', 'cage webs bones', 'bone string gold_ingot', 'the ward is breaking~let it out, it said'),
    T('ruined', 'bell_thrones', 'a castle\'s gaoler', 'an oubliette under a fallen keep', 'the castle fell; the prisoners were forgotten; the cage below them was not', 'iron_bars bones cage tally', 'bone bread iron_ingot', '· · ·~I counted the days by the drip'),
    T('haunted', 'keeper', '{name} {title}', 'a cage for a mirewalker the Keepers caught the first night', 'they meant to learn how the dead stood up. they learned', 'cage bones lamp_out', 'bone book', 'caught at dusk. bound at dawn~the keepers kept this. why'),
    T('haunted', 'keeper', 'the warden {name}', 'a cell beneath a waystone', 'nobody knows why the Keepers hid a cage under a road', 'cage bones webs', 'bone bow arrow', 'below the cages, the singing'),
    T('haunted', 'reavers', 'a band of reavers', 'a hiding place for loot', 'they found a cage in the dark and thought it was treasure', 'cage bones arrows', 'gold_ingot old_coin arrow', 'it was not gold'),
  ],
  ruin_hall: [
    T('ruined', null, 'the {n} Lamp of the Keepers', 'a hall of the morning choir, where lamps were lit from the Heart each dawn', 'stripped in the Sundering by the Lampward for its lenses; burned by the bell-thanes for harbouring the Eclipse', 'collapse lamp_out burn tablet overgrowth', 'keeper_token lens_shard book', 'KEEP░░S OF L░░EN~by the ninth lamp'),
    T('ruined', null, '{name}, {title}', 'a hall where the Keepers drew the Heart down through lenses', 'the lenses drank and drank; when the Heart reddened, the hall cracked from the heat of what it stored', 'scorch lens collapse lamp_out', 'lens_shard azurite keeper_token', 'the lenses drank and drank~we opened'),
    T('ruined', 'eclipse', 'a Keeper of the Shuttered Hour', 'a hall of the night offices', 'the quiet one taught here. after the Taking his own order\'s hall was pulled down by the Lampward', 'breach collapse sealed_door palestone', 'book keeper_token', 'the quiet one wore the sigil~he said it was tired'),
    T('ruined', null, 'the Keepers\' council', 'a judgement hall', 'they argued here whether to draw the last light. the vote is still scratched on the wall: nine against one', 'tally throne collapse lamp_out', 'book keeper_token old_coin', '| | | | | | | | |  ◦~who spoke against the drawing? name them'),
    T('abandoned', null, 'novices of the Lamp', 'a school where children learned to read the wick', 'the novices were sent home when the war began. their names are cut by the door', 'tablet empty_bed overgrowth lamp_out', 'book keeper_token torch', 'sit, and the light will find you~{name}. {name2}. little lamps'),
    T('ruined', null, 'a Keeper hospital', 'a hall where Keepers cared for the sick of the Greying', 'they took in the grey-sick until they themselves coughed. there is a pit beneath the cloister', 'plague_pit grey_ring bones_in_bed lamp_out', 'bone book golden_apple', 'it took the old first. then everyone~burn me, so I go up'),
    T('ruined', null, '{name} {title}', 'a hall of star-binding, where starlight was written into azurite', 'abandoned when the stars too seemed to dim. the arcane floor is still inlaid', 'altar lamp_out mural overgrowth', 'azurite book lens_shard', 'we bound the stars into the blue stone~in light we keep'),
    T('ruined', null, 'a host of the Lampward', 'a hall turned into a war-camp in the Sundering', 'the Eclipse fell on it at night; the sleepers died in their beds', 'breach arrows bones_in_bed torn_banner mass_grave', 'iron_sword arrow keeper_token', 'keeper against keeper~the ninth lamp is out'),
    T('ruined', null, 'pilgrims of the Round', 'a hall where the dying were brought so their wicks would rise straight to the Heart', 'after the Taking the wicks did not rise. the floor is soul silt', 'soul_silt bones altar lamp_out', 'bone keeper_token', 'the wick rises~where do they go now'),
    T('ruined', null, 'the Waywardens', 'a road-hall of the Keepers', 'its lamps guided travellers for a thousand years and then went out one at a time', 'lamp_out collapse overgrowth tablet', 'torch keeper_token old_coin', 'the road remembers the Keepers~below, {dir}'),
  ],
  tower: [
    T('ruined', null, '{name}, a dawn-measurer', 'a tower for measuring the Heart\'s rise each day', 'the measures got shorter. the last ones are scratched hard into the stone', 'tally lens collapse', 'lens_shard book keeper_token', 'measure the dawn. write it down~shorter. again shorter'),
    T('ruined', 'eclipse', 'an Eclipse watcher', 'a tower of the Shuttered Hour', 'burned by the bell-thanes in the Sundering with the watcher inside', 'burn scorch collapse palestone', 'book keeper_token', 'I will not light it. let them take me'),
    T('ruined', null, '{name} {title}', 'a lens tower that drew the Heart\'s light down to a hamlet below', 'the lens was moved in the war to point at an enemy, and burned a valley', 'lens scorch ash_field collapse', 'lens_shard azurite', 'the lens points {dir}. it was moved'),
    T('abandoned', null, 'a star-binder', 'a tower to read the stars into azurite', 'she saw the Hollow walk the sky with the Heart and wrote it down, and then she left', 'tablet lens empty_bed', 'azurite book lens_shard', 'I have seen the hollow walk the sky~keep the glass clean'),
    T('ruined', null, 'the signal-keepers', 'a lamp tower in a chain along the coast', 'the night of the Drowning the next tower did not answer', 'lamp_out flood collapse', 'torch lens_shard', 'from here you could see it rise~ninety-nine stairs. I counted'),
    T('ruined', null, 'a Keeper recluse', 'a tower kept by one Keeper through the war', 'the Lampward and the Eclipse both came to ask him to choose. both burned the door', 'scorch breach tablet', 'book keeper_token old_coin', 'not ours to ░░░~I chose the stair'),
    T('abandoned', null, 'apprentices of {name}', 'a glass-cutting tower', 'they cut the last great lens here; it was carried away to a vault and the tower closed', 'lens tablet cold_hearth', 'lens_shard azurite iron_ingot', 'the second lamp is the lens~it was carried {dir}'),
    T('ruined', null, '{name}', 'a tower that held a lamp lit straight from the Heart', 'when the Heart was taken the lamp went out in the same breath', 'lamp_out collapse overgrowth', 'keeper_token torch', 'the heart was low today, low and red~out'),
  ],
  vault: [
    T('haunted', null, 'the {n} Lamp', 'a vault of stored light, sealed to be opened after a disaster', 'sealed before the Sundering; the bound winds still guard it from everyone, because there are no Keepers left', 'sealed_door trap lens lamp_lit chest_hidden', 'skycrystal lens_shard golden_apple trim_vault', 'SEALED~not before dawn~for after'),
    T('haunted', null, '{name} {title}', 'a vault for the last great lens', 'carried here in the war to keep it from the Eclipse; the key-holder died on the road', 'sealed_door lens trap', 'lens_shard tarnished_key skycrystal', 'who holds the key~three keys. two lost. one is enough'),
    T('haunted', null, 'the Lampward treasury', 'gold and light hoarded to pay the war', 'the war ended before it was spent. the levies were never paid. the gold is still here', 'gold_pile sealed_door trap', 'gold_ingot old_coin trim_vault', 'by order of the ninth lamp~the light we did not spend'),
    T('haunted', null, 'Keepers of the Wick', 'a vault of names: every Keeper\'s wick recorded on glass', 'kept so they could be rekindled in the right order. it cannot be read now', 'lens altar sealed_door lamp_out', 'book lens_shard keeper_token', 'what we kept here, we~░░░ ░░░ ░░░'),
    T('haunted', null, 'the wind-binders', 'a test-vault for the bound winds', 'the winds were bound too well', 'trap sealed_door breach', 'skycrystal golden_apple disc_ember', 'the wind is bound here. speak softly to it'),
    T('haunted', null, '{name}', 'a seed vault, made in the Dimming in case the green failed', 'the green failed. the seeds are still here', 'sealed_door chest_hidden lamp_lit', 'wheat_seeds golden_apple book', 'open only when the bell rings in the sky~for after'),
    T('ruined', 'reavers', 'reavers', 'a Keeper vault they broke into', 'they got through one door; the second door and the winds killed them', 'breach bones sealed_door trap', 'gold_ingot arrow tarnished_key', 'we opened~SEALED'),
    T('haunted', null, 'the music-keepers', 'a vault of songs pressed into discs for after', 'so that whoever came after would know how it sounded', 'sealed_door lamp_lit chest_hidden', 'disc_tide disc_ember book', 'listen~this is how it was'),
  ],
  sanctum: [
    T('haunted', null, 'the last council of the Keepers', 'the sealed door to the Void, made to follow the Quiet One', 'they built the door and sealed it from this side; they could not agree to go through', 'frame sealed_door lamp_out tablet altar', 'void_eye book keeper_token', 'the door that waits~twelve eyes, and it opens~we sealed it from this side'),
    T('haunted', null, '{name}, the {n} Lamp', 'a deep library of the Keepers', 'the librarians walled themselves in with the books when the Grey came; the books outlived them', 'hidden_room bones lamp_out sealed_door', 'book lens_shard golden_apple', 'here we chose~a door is a promise'),
    T('haunted', null, 'the Waywardens\' end', 'the place every old road points to', 'the last Waywarden laid the last stone of the road here and lay down', 'stair_down grave frame tablet', 'keeper_token void_eye', 'we built the door. we did not build the road~the ninth lamp is you. go down'),
    T('haunted', null, 'the Lampward high seat', 'where the Ninth Lamp sat in the war', 'the high lampwright gave the order to draw the last light here. the throne is cracked from the heat', 'throne scorch lens lamp_out', 'lens_shard skycrystal book', 'he will feel you coming~the lenses drank'),
    T('haunted', null, '{name} {title}', 'a cell-house of riftstone-makers', 'they showed obsidian the Void until it remembered. some of them remembered too', 'altar frame cage', 'void_eye obsidian book', 'the eyes look outward~it looks back'),
    T('haunted', null, 'the reconciled', 'where a Lampward and an Eclipse Keeper met after the Taking', 'they agreed too late. their two seats face each other', 'throne throne tablet lamp_out', 'book keeper_token', 'he was right~we were right too'),
    T('haunted', null, 'the twelve', 'a guard of twelve Keepers set to keep the door', 'each set their void eye in the frame and died at the post', 'frame bones bones tablet', 'void_eye iron_ingot', 'twelve eyes~one for each of us'),
    T('haunted', null, 'the {n} Lamp', 'a deep sanctum of the light', 'sealed when the Grey reached the stair', 'sealed_door grey_ring lamp_out', 'golden_apple book trim_dusk', 'deeper~the last council sat here'),
  ],
  deep_city: [
    T('haunted', 'hush', 'the Deep Choir', 'a city built to hear the first light sing in the crystal', 'the deep answered their song. they cut out their speech and put out their lamps; their master became the Listener', 'shells lamp_out frame statue', 'hush_echo skycrystal disc_hush', 'quiet.~one word and it came'),
    T('haunted', 'hush', '{name} {title}', 'the choir hall, where a thousand sang to the stone', 'the seats face a wall that is not a wall', 'shells frame throne statue', 'hush_echo book trim_hush', 'the song is under the song~shh'),
    T('haunted', 'hush', 'the tongueless', 'the city\'s market', 'they traded by hand-signs after the Hushing; marks are cut by every stall', 'tally shells lamp_out', 'hush_echo disc_coin old_coin', 'hand to lip, hand to heart~walk soft'),
    T('haunted', 'hush', 'the echo-catchers', 'a hall where sounds were caught in shells to keep', 'they kept the last songs. some are still caught', 'shells altar offering', 'hush_echo disc_hush', 'the first light sings below us. we only wanted to hear it'),
    T('haunted', 'hush', 'a family of the Choir', 'a house in the deep', 'they put out the lamp and sat very still for a long time', 'lamp_out bones empty_bed', 'hush_echo golden_apple', 'they put out the lamps. the dark was safer'),
    T('haunted', 'hush', 'the king of the Choir', 'a palace with no doors that close', 'the king listens still', 'throne statue shells frame', 'skycrystal_pickaxe tarnished_key hush_echo', 'the king listens still~it hears'),
    T('haunted', 'hush', '{name} the stone-ear', 'a watch-post over the city', 'set to listen for the deep. heard', 'shells bones lamp_out', 'hush_echo bow', 'I can hear it thinking'),
    T('haunted', 'hush', 'Keeper envoys', 'an embassy of the Keepers in the deep', 'they spoke aloud. once', 'bones lamp_out tablet', 'keeper_token book lens_shard', 'we spoke~░░'),
  ],
  shipwreck: [
    T('ruined', 'tide', 'the lamp-ship {place}', 'carrying lenses from the Keepers to the Tide Court', 'the night of the Drowning the sea rose under her and set her down where the coast had been', 'wreck flood bones', 'lens_shard old_coin tide_scale', 'bound for ░░ with lamps~cargo: lenses, nine crates. do not drop'),
    T('ruined', 'tide', 'captain {name}', 'a war-galley of the Tide Court in the Sundering', 'sunk by Eclipse fire off the Aerie coast', 'wreck scorch arrows bones', 'iron_ingot gold_ingot trim_tide', 'the captain prayed to the tide court~the light went down with her'),
    T('ruined', 'hearth', 'refugees of {place}', 'fleeing the Grey by sea', 'there was nowhere the Grey had not been. they ran aground looking', 'wreck bones grey_ring', 'bread faded_letter old_coin', 'land. no. grey. not land~fresh water gone'),
    T('ruined', 'tide', 'the salt-trader {name}', 'salt and fish for the bell-hamlets', 'three days without the sun after the Taking; the compass spun; the reef was new', 'wreck flood', 'old_coin azurite bread', 'three days without the sun. the compass spins~the reef was not on the chart'),
    T('ruined', 'reavers', 'sea-reavers', 'a raider ship', 'overloaded with stolen bells; she went down by the bow', 'wreck broken_bell bones', 'iron_ingot gold_ingot old_coin', 'no bells~too heavy'),
    T('ruined', 'tide', 'the pilot {name}', 'a courier with sealed orders for the elders', 'the orders are still sealed', 'wreck chest_hidden', 'faded_letter tide_scale old_coin', 'she is called the ░░ and she is~for the elders only'),
    T('ruined', 'keeper', 'Keeper envoys', 'a Lampward ship to bargain with the Tide Court', 'the court gave them a lamp from the mirror; they did not get it home', 'wreck lens lamp_out', 'lens_shard keeper_token', 'the sea rose. we did not'),
    T('ruined', 'tide', 'fishers of {place}', 'a fishing boat', 'the fish greyed in the nets. they sailed far out to find clean water', 'wreck bones', 'old_coin bread', 'salt in everything~clean water {dir}'),
  ],
  citadel: [
    T('haunted', 'tide', 'the Tide Court', 'the court of the sea, built to keep the Heart\'s reflection', 'on the night of the Taking the tide did not go out; three elders bound themselves to the citadel to keep the Drowned Lamp', 'prism flood throne lamp_lit', 'tide_scale gold_ingot trim_tide', 'the tide keeps it~three elders, three tides'),
    T('haunted', 'tide', '{name}, {title}', 'the hall of the mirror', 'the mirror still holds a little of the Heart\'s light; the sentinels keep it', 'prism lamp_lit statue', 'tide_scale skycrystal lens_shard', 'the sea is a mirror. the mirror keeps the light'),
    T('haunted', 'tide', 'the Elder of the Last Tide', 'the treasure wing', 'she bound her wick to the gold so it would never be paid out', 'gold_pile prism throne', 'gold_ingot golden_apple', 'pay the tide. then pass'),
    T('haunted', 'tide', 'tide-singers', 'a choir hall drowned in its own song', 'they sang the tide out each night; on the night of the Taking it did not hear', 'flood statue prism', 'tide_scale lens_shard', 'our court is under the water now~the elders do not sleep'),
    T('haunted', 'tide', 'harbourwarden {name}', 'the sea-gate of the citadel', 'held against the Eclipse fleet in the Sundering; then held against the sea', 'breach flood bones prism', 'iron_ingot tide_scale', 'the weight is ours to bear'),
    T('haunted', 'tide', 'the court\'s children', 'a dry room in the heart of the sea', 'sealed in air by the elders. it is still dry', 'sealed_door empty_bed prism', 'golden_apple book', 'stay in the dry room~we came back for you'),
    T('haunted', 'tide', 'Keeper envoys to the court', 'an embassy chamber', 'they asked for the mirror\'s light to fight with; the elders refused', 'throne tablet prism', 'lens_shard keeper_token', 'not for war~the mirror keeps it'),
    T('haunted', 'tide', 'salt-priests', 'a shrine of the tide', 'the offerings are still on the ledge under the sea', 'offering altar prism', 'tide_scale old_coin', 'what the sea takes it remembers'),
  ],
  raider_camp: [
    T('haunted', 'reavers', 'Captain {name} {title}', 'a war camp on the old road', 'they wait for harvest. the captain wants the hamlet by the ford', 'tents banner lamp_out cage lit_hearth', 'arrow bow iron_ingot raw_meat', 'take the lamps. leave the rest~the captain wants the hamlet by the ford'),
    T('haunted', 'reavers', 'the {place} band', 'a camp built around a stolen bell, hung upside down', 'they performed the Unbelling on three hamlets this year', 'broken_bell banner tents cage', 'old_coin iron_sword bread', 'three bells stolen. ring none~no bells'),
    T('ruined', 'reavers', 'a broken band', 'a camp the Grey found', 'reavers die of the Grey too', 'plague_pit tents grey_ring bones', 'arrow bread', 'it does not care whose side~burn the fields. they burn anyway'),
    T('haunted', 'hexwrights', 'the hexwright {name}', 'a camp around a caster\'s tent', 'they guard a hexwright who calls the wisps', 'tents cage scorch banner', 'book arrow old_coin', 'the hexwright eats alone~the hollow took the sun. we take what is left'),
    T('haunted', 'reavers', 'the ironhorn-riders', 'a breeding pen for siege beasts', 'they plan a castle', 'tents livestock iron_bars banner', 'raw_meat iron_ingot arrow', 'the horn goes first'),
    T('haunted', 'reavers', 'old levies', 'a camp of the unpaid, older than the others', 'the old ones still drill like soldiers, for no one', 'tents torn_banner arrows lit_hearth', 'iron_sword bow arrow', 'we were soldiers. once. ask no one for whom'),
    T('haunted', 'reavers', 'lamp-takers', 'a camp with racks of stolen lamps, never lit', 'they believe a lit lamp calls the Hollow', 'tents lamp_out cage banner', 'torch old_coin arrow', 'a lamp for every head~never light them'),
    T('ruined', 'reavers', 'a band the hamlet beat', 'a camp left in a hurry', 'the bellward came out of the hamlet. they ran', 'tents cold_hearth arrows', 'arrow bread iron_ingot', 'the iron one~run'),
  ],
  hermit_hut: [
    T('abandoned', 'mire', '{title} {name}', 'a bog-wife\'s hut', 'she left the village before the Grey, so she lived. she went out to gather caps one day', 'cauldron cold_hearth mushrooms', 'red_mushroom brown_mushroom book', 'I left the village before the grey. so I lived~ask the water'),
    T('haunted', 'mire', 'a bog crone', 'a hut where silt was brewed', 'she tried to brew the Grey out of herself with silt. now she brews nothing else', 'cauldron soul_silt bones', 'spore_sac glowcap faded_letter', 'do not drink the green one~boil it twice'),
    T('abandoned', 'mire', '{name}, a healer', 'a remedy hut', 'the villages sent their sick to her. she could not cure the Grey, but she found the cure-all for everything else', 'cauldron grave grave tally', 'bone book glowcap', 'wart for waking. bone for mending. cap for souring'),
    T('living', 'mire', '{title} {name}', 'a hermit who never went among people', 'nothing came in because no one came in', 'cauldron lit_hearth smoke mushrooms', 'red_mushroom spore_sac book', 'the frogs know~go away, gently'),
    T('abandoned', 'mire', 'a bog-wife who kept the old craft', 'teaching the Keepers to brew, long ago', 'a Keeper\'s glass flask is still on the shelf', 'cauldron tablet', 'glowcap book faded_letter', 'mushrooms do not need the sun. learn from them'),
    T('abandoned', 'hearth', 'a deserter of the Ember host', 'hiding from the Descent', 'he would not go down. he wrote the three names on the wall', 'tally cold_hearth', 'faded_letter book', 'the three still burn. they do not know they failed'),
    T('abandoned', 'mire', 'twin sisters', 'two huts on stilts', 'one went to the Greying villages to help. the other waited', 'cold_hearth empty_bed cauldron', 'spore_sac red_mushroom', 'I talk to the reeds. they talk back, a little'),
    T('ruined', 'mire', '{name}', 'a hut by the bog where the dead first stood', 'she saw them stand up the night of the Taking', 'bones flood collapse', 'bone glowcap', 'the dead walked up out of the bog'),
  ],
  snow_dome: [
    T('abandoned', 'hearth', 'refugees from {place}', 'a shelter in the cold, where the Grey settles slowly', 'they lived. they lived a long time. there is food under the floor still', 'ice chest_hidden cold_hearth empty_bed', 'bread coal leather golden_apple', 'under the floor~we came north to outlive it'),
    T('abandoned', 'hearth', 'a frost-march scout', 'a waypost on the northern march', 'the watch froze at their post; their archers still patrol', 'ice cold_hearth arrows', 'leather coal book', 'the stars are sharper here~light the stove. do not sleep yet'),
    T('abandoned', 'hearth', 'the family of {name}', 'an ice-house for the dead, kept until the ground thawed', 'it never thawed', 'ice bones grave', 'bread faded_letter', 'ice for the dead. they keep'),
    T('living', 'hearth', '{name} and kin', 'a dome under the snow', 'the cold kept them. they trade furs with the wayfarer when he comes', 'ice lit_hearth smoke', 'bread leather coal', 'one more winter. one more~the grey does not like the cold'),
    T('abandoned', 'aerie', 'a hermit come down from the isles', 'a cold cell to be near the sky', 'he watched the stars every night for a sign of the Heart', 'ice tally lens', 'book lens_shard', 'the stars are sharper here~nearer'),
    T('abandoned', 'hearth', 'trappers of {place}', 'a winter lodge', 'the trappers walked out into a long night and did not walk back', 'ice cold_hearth footprints', 'leather bread', 'the cold keeps things~gone to the line'),
    T('abandoned', 'hearth', 'a lamp-keeper fleeing south', 'a shelter on the road north', 'she carried a lamp lit from the last Keeper flame; it is here, cold', 'ice lamp_out', 'torch keeper_token', 'keep the lamps lit~it went out in the night'),
    T('abandoned', 'hearth', '{name} the elder', 'a council-dome for the northern refugees', 'they decided here to stay north. they stayed', 'ice throne cold_hearth', 'book bread golden_apple', 'we stay~here we parted'),
  ],
  tomb: [
    T('haunted', 'dune', '{name} {title}', 'a king\'s tomb, buried with stored light to sail the dawn boat', 'the light is still down there. so is he', 'trap sealed_door gold_pile statue', 'gold_ingot skycrystal sunshard_dust', 'here sleeps the sun-kept king~step lightly'),
    T('haunted', 'dune', 'Queen {name}', 'a queen\'s tomb, built against her wishes', 'she wanted to be burned so her wick would rise; they kept her instead', 'trap statue altar', 'gold_ingot golden_apple potsherd', 'the queen did not want this~turn back'),
    T('haunted', 'dune', 'the tomb-wrights of {place}', 'a tomb sealed with its builders inside', 'so the traps would never be told', 'trap bones sealed_door', 'blastkeg gold_ingot old_coin', 'the floor remembers feet~eat nothing you find here'),
    T('haunted', 'dune', 'mirror-priests', 'a sun-shaft tomb that caught the dawn and sent it down to the king', 'the dawn no longer reaches the bottom of the shaft', 'lens trap statue', 'sunshard_dust lens_shard gold_ingot', 'the mirror faced the heart~gold for the boat to the dawn'),
    T('haunted', 'dune', 'a general of the Sun-Kept', 'buried with his mirror-army after the Sundering', 'the mirrors burned an army in the red land. he was buried facing it', 'statue skulls trap', 'gold_ingot iron_sword', 'the king faces {dir}~the dune remembers'),
    T('ruined', 'reavers', 'tomb-robbers', 'a tomb half-opened', 'the robbers found the first trap and the second. not the third', 'breach bones trap', 'gold_ingot old_coin blastkeg', 'turn back. turn back'),
    T('haunted', 'dune', 'the water-warden {name}', 'a tomb under a dry well', 'he kept the city\'s water. the city died of thirst after the Taking', 'well trap bones', 'gold_ingot azurite', 'water for the lamps, gold for the dead'),
    T('haunted', 'dune', 'the last Sun-Kept', 'a small tomb, made in haste', 'there was no one left to build a large one', 'grave altar', 'gold_ingot potsherd', 'the sun-kept do not die. they wait'),
  ],
  jungle_shrine: [
    T('haunted', 'root', 'the Green Choir', 'a shrine where the Heart was sung into the leaves', 'the singers went into the green and did not come out. the levers still keep the door', 'overgrowth trap altar', 'gold_ingot skycrystal arrow', 'three, then the fourth~the roots remember'),
    T('haunted', 'root', '{name}, {title}', 'a rain basin shrine', 'they fed the shrine rain and it gave them green; the jungle did not wither', 'overgrowth well altar', 'gold_ingot lens_shard', 'we fed it rain~the green does not wither here. why'),
    T('haunted', 'root', 'vine-keepers', 'a seed shrine', 'the vines grew over the door and they let them', 'overgrowth sealed_door trap', 'apple gold_ingot old_coin', 'grown over. let it.~pull the vine that does not grow'),
    T('haunted', 'root', 'the old leaf {name}', 'a shrine of the arrow-guard', 'guarded against the Keepers who came for its light in High Lumen', 'trap arrows bones', 'arrow gold_ingot', 'left, left, the stone with the eye~the arrows are old. they still fly'),
    T('ruined', 'keeper', 'a Keeper lens-hunter', 'a shrine the Keepers tried to strip', 'they found the shrine had no lens; the light was in the leaves', 'breach overgrowth bones', 'lens_shard keeper_token', 'the leaves drank the light~not ours'),
    T('haunted', 'root', 'the rain-caller', 'a shrine of the slow song', 'still singing, very slowly, in the wood', 'overgrowth altar offering', 'gold_ingot skycrystal', 'rain, root, leaf, light~a vine for every year'),
    T('haunted', 'root', 'root-mothers', 'a shrine under the great tree', 'the tree is the shrine now', 'overgrowth statue trap', 'gold_ingot apple', 'the roots remember'),
    T('haunted', 'root', 'the Choir\'s children', 'a shrine school', 'they were taught to sing slow. the trap song is a lesson', 'trap overgrowth tablet', 'arrow old_coin', 'three, then the fourth~the fourth is the quiet one'),
  ],
  trail_ruin: [
    T('ruined', 'hearth', 'potters of {place}', 'a road-house on the old Keeper road', 'buried by the sand of a dead field in the Greying; they meant to come back', 'sherds collapse overgrowth', 'potsherd old_coin faded_letter', 'we buried the good bowls. we meant to come back~a cup for the traveller'),
    T('ruined', 'keeper', 'Waywardens', 'a lamp station on the road', 'the lamps went out one by one, the length of the road', 'lamp_out sherds collapse', 'keeper_token lens_shard potsherd', 'the road went on~the lamps went {dir}'),
    T('ruined', 'hearth', 'the harvest-folk', 'a harvest shrine painted with suns', 'the last harvest was grey', 'sherds blighted_crop mural', 'potsherd wheat_seeds', 'painted for the harvest~☼ ◦ ☼'),
    T('ruined', 'hearth', 'carters', 'a cart-stop', 'here the carts stopped. the war took the horses', 'cart sherds cold_hearth', 'potsherd old_coin', 'here the carts stopped~north road. south road. no road'),
    T('ruined', 'keeper', 'a novice\'s family', 'a kiln where sun-cups were fired for Keeper feasts', 'no more feasts', 'sherds cold_hearth', 'potsherd keeper_token', 'the potter\'s mark: an eye~a sherd with a sun on it'),
    T('ruined', 'hearth', 'pilgrims to the Round', 'a rest-house for the dying on their way to a Keeper hall', 'they stopped here, after the Taking, with nowhere to go on to', 'grave grave sherds', 'potsherd faded_letter bone', 'rest. then on~the bell road goes toward the cold'),
    T('ruined', 'bell_thrones', 'a levy muster', 'a mustering ground by the road', 'the levy gathered here for the Sundering. some names are scratched in the sherds', 'sherds arrows tally', 'potsherd old_coin arrow', 'we go east tomorrow~for {name}'),
    T('ruined', 'hearth', 'a traveller named {name}', 'a little shrine with a cup for passers', 'someone has drunk from the cup recently', 'sherds offering', 'potsherd old_coin', 'a cup for the traveller~you are not the first'),
  ],
  ruined_gate: [
    T('ruined', 'keeper', 'the Ember host', 'a gate framed for the Descent', 'the host went through singing; the ember came up the other way and burned the field', 'frame scorch ash_field', 'obsidian flint_striker gold_ingot', 'it burned through~nine went through. none came back'),
    T('ruined', 'keeper', '{name} {title}', 'a gate made to bring back an ember', 'the gate was lit; something came up that was not an ember', 'frame scorch bones', 'obsidian ember_quartz', 'do not light it again'),
    T('ruined', 'hearth', 'the folk of {place}', 'a hamlet that stood where the ember broke through on the night of the Taking', 'it was burned from below', 'scorch ash_field burn frame', 'obsidian gold_ingot', 'the ember came up the other way~the stone is still warm'),
    T('ruined', 'keeper', 'the last host', 'a mustering gate', 'the host framed it for leaving, and left', 'frame tablet scorch', 'flint_striker golden_apple', 'we framed it for leaving~they meant to come up with a sun'),
    T('ruined', 'reavers', 'reavers', 'a gate the reavers tried to use to raid the Ember', 'they came back with gold, once', 'frame bones scorch', 'gold_ingot ember_quartz', 'from below, the singing~gold'),
    T('ruined', 'keeper', 'a Keeper who stayed', 'the watch on the gate', 'she watched for the host to come back', 'frame tally grave', 'obsidian keeper_token', 'I will wait~nine hundred went down'),
    T('ruined', 'keeper', 'the gate-wrights', 'a gate cracked in the making', 'water met fire wrong', 'frame collapse lava', 'obsidian flint_striker', 'where water met fire, the black glass'),
    T('ruined', 'hearth', 'grey-sick folk', 'a gate the dying went through to burn', 'they believed the Ember would free their wicks', 'frame ash_field bones', 'bone gold_ingot', 'burn me, so I go up'),
  ],
  bastion: [
    T('haunted', 'cinder', 'the cinder thane {name}', 'a gold-hoard of the ember-born', 'the thanes walled their gold against the Keeper host; boars and hagglers still keep it', 'gold_pile bridge_broken lava', 'gold_ingot gold_block ember_core', 'the gold stayed. we did not~gold is warm'),
    T('haunted', 'cinder', 'the brothers of {place}', 'a bastion of two thanes', 'they quarrelled over the hoard; the bridge fell with both brothers on it', 'bridge_broken gold_pile bones', 'gold_ingot upgrade_template', 'the bridge fell with the brothers on it'),
    T('haunted', 'keeper', 'the Keeper host', 'a bastion the host stormed for cores', 'they took the outer wall; the thanes held the hoard', 'breach bones gold_pile scorch', 'ember_core ember_sigil trim_ember', 'the thanes would not share~count the cores'),
    T('haunted', 'cinder', 'haggler-chief {name}', 'a trading bastion', 'they still trade, and they still cheat', 'gold_pile lava', 'gold_ingot ember_quartz ember_wart', 'pay the haggler. never pay the boar'),
    T('haunted', 'cinder', 'the gold-wardens', 'a vault of the ember-born', 'they think gold is the Heart\'s colour, so they keep it from the dark', 'gold_pile sealed_door lava', 'gold_block golden_apple', 'gold remembers the colour of the heart'),
    T('haunted', 'keeper', 'Ithrel the Bright', 'a bastion where the Kindling Three asked for skulls', 'the thanes refused; the three took them from their own dead', 'skulls soul_silt bones', 'ember_core ember_sigil', 'they asked the thanes for skulls. the thanes said no'),
    T('haunted', 'cinder', 'the burnt one', 'a bastion over a soul-silt field', 'the thane sleeps on silt to stay warm', 'soul_silt gold_pile throne', 'gold_ingot ember_wart', 'the silt is warm. do not lie down'),
    T('haunted', 'cinder', 'bridge-captains', 'a toll bastion on the lava', 'they took a toll of gold from the Keeper host, then of blood', 'bridge_broken gold_pile arrows', 'gold_ingot ember_quartz', 'sealed by the cinder thanes~the treasure was the light, not the gold'),
  ],
  ember_fortress: [
    T('haunted', 'keeper', 'the Ember host of the {n} Lamp', 'a fortress raised to gather the fallen embers and make a new sun', 'they came down singing; the imps fought for every core; they burned. their skeletons still hold the bridges', 'bridge_broken bones scorch soul_silt banner', 'ember_sigil ember_quartz ember_core', 'they fell burning~we came for the embers. the embers came for us'),
    T('haunted', 'keeper', '{name} {title}', 'a fortress of the Descent', 'the bridge was built for leaving. nobody left', 'bridge_broken torn_banner bones', 'ember_sigil gold_ingot', 'the bridge was for leaving~hold the bridge'),
    T('haunted', 'keeper', 'Ithrel, Caewen and Orsa', 'the fortress where the Kindling Three made the rite', 'they laid the silt and the skulls and burned themselves into the Ashen Triad', 'soul_silt skulls scorch altar', 'ember_core obsidian', 'Ithrel. Caewen. Orsa. three lamps went down~skull to silt, silt to skull, three on the bar'),
    T('haunted', 'keeper', 'the core-counters', 'a store-hall for gathered cores', 'they counted to four; four cores to make eyes that see the Void. they had meant to count to a sun', 'tally chest_hidden lava', 'ember_core azurite', 'count the cores~four cores to see the void'),
    T('haunted', 'keeper', 'the rearguard', 'the fortress\'s gate toward the way home', 'they held the gate so the rest could go back up. no one went', 'barricade bones arrows', 'iron_ingot ember_quartz', 'the gate behind us is the only way'),
    T('haunted', 'hearth', 'hearthfolk levies of the host', 'a barracks', 'the levies sang hamlet songs here the night before', 'empty_bed bones cold_hearth', 'bread ember_quartz old_coin', 'ring at dusk~there is no dusk here'),
    T('haunted', 'keeper', 'the host\'s healers', 'a hospital in the Ember', 'the wounded lay down on the silt to keep warm and did not get up', 'soul_silt bones_in_bed altar', 'golden_apple bone', 'the silt is warm. do not lie down~she is in the silt. I hear her'),
    T('haunted', 'keeper', 'a cantor of the host', 'a chapel of the Descent', 'they sang here every night until there were not enough voices', 'altar bones lamp_out', 'ember_sigil book', 'the host came down singing~nine hundred went down'),
    T('haunted', 'keeper', 'wardens of the eyes', 'a forge where void eyes were made from cores and azurite', 'the eyes looked back', 'altar scorch chest_hidden', 'ember_core azurite void_eye', 'it looks back~the eye sees far. the far sees the eye'),
  ],
  void_city: [
    T('haunted', 'eclipse', 'the Eclipse', 'the pale city where the Quiet One\'s order followed him', 'they gave him their wicks so he could go on keeping. their shells keep the city', 'palestone lamp_out shells void_crystal', 'void_eye skycrystal golden_apple', 'hollow~our wicks for his'),
    T('haunted', 'eclipse', '{name} {title}', 'a hall of the Shuttered Hour in exile', 'they held the night offices for a Heart that no longer set', 'palestone altar lamp_out', 'book keeper_token', 'it came home here~quiet. quiet.'),
    T('haunted', 'eclipse', 'the ones who followed', 'a house with shuttered windows', 'they shut the windows, though there was nothing outside', 'palestone empty_bed sealed_door', 'lens_shard skycrystal', 'we followed him into the pale~he only meant to keep it'),
    T('haunted', 'eclipse', 'the Quiet One\'s scribes', 'the record hall of the Eclipse', 'they wrote down why. no one in the world above ever read it', 'palestone tablet lamp_out', 'book void_eye', 'here nothing draws, and nothing dims~he was right'),
    T('haunted', 'eclipse', 'shell-wardens', 'a gatehouse of the city', 'the sentinels became their shells', 'palestone shells statue', 'skycrystal void_eye', 'the shells were our sentinels'),
    T('haunted', 'eclipse', 'Aerie pilgrims', 'a quay for drift-wing fliers', 'they came on wings and did not leave', 'palestone feathers', 'drift_wings golden_apple', 'the light was carried this way'),
    T('haunted', 'eclipse', 'the Eclipse council', 'the high tower', 'they decided to give themselves. all of them', 'palestone throne void_crystal', 'void_eye skycrystal', 'our wicks for his~it was so tired'),
    T('haunted', 'eclipse', 'a doubter', 'a cell at the city\'s edge', 'one did not give his wick. he watched the others go', 'palestone tally empty_bed', 'faded_letter void_eye', 'I kept mine~forgive me'),
  ],
  floating_ship: [
    T('haunted', 'eclipse', 'the last of the Eclipse', 'a ship built to sail into the Hush after the Warden', 'it sailed off the edge; the wings were for the last of them', 'wreck palestone feathers', 'drift_wings skycrystal', 'it sailed off the edge~the wings were for the last of us'),
    T('haunted', 'aerie', 'Aerie sky-pilots', 'a sky-ship from the isles', 'they followed the light up and up; there was no shore', 'wreck feathers', 'drift_wings golden_apple', 'we followed the light up~no shore. no shore'),
    T('haunted', 'eclipse', 'pilot {name}', 'a courier of the Eclipse', 'carrying a message to the world below that never went', 'wreck tablet palestone', 'faded_letter void_eye', 'we followed him because he was right~tell them'),
    T('haunted', 'eclipse', 'refugees of the Sundering', 'a ship of those who fled the Lampward\'s burnings', 'they drifted; they let her', 'wreck empty_bed palestone', 'skycrystal golden_apple', 'she drifts. we let her'),
    T('haunted', 'eclipse', 'the watch of the edge', 'a picket ship at the Void\'s rim', 'it watched for the Lampward to follow. no one came', 'wreck shells', 'void_eye drift_wings', 'the void is not empty. it is waiting'),
    T('haunted', 'aerie', 'a hermit of the high isle', 'an isle-ship cut loose', 'the island moved; he stayed with it, and it went too far', 'wreck feathers grave', 'drift_wings book', 'the island moved. we stayed'),
    T('haunted', 'eclipse', 'the shuttered crew', 'a ship with no lamps', 'they sailed blind so as not to be followed by light', 'wreck lamp_out palestone', 'skycrystal void_eye', 'no lamps~quiet'),
    T('haunted', 'eclipse', '{name}', 'a ship carrying the Eclipse\'s dead', 'they did not burn their dead; there was nowhere for the wicks to go anyway', 'wreck bones palestone', 'drift_wings golden_apple', 'hollow~where do they go now'),
  ],
  sky_island_ruins: [
    T('ruined', 'aerie', 'the Aerie of {place}', 'a sky hall built to live nearer the Heart', 'they watched it carried away across the sky and could do nothing; the bridges fell', 'collapse bridge_broken feathers altar', 'skycrystal lens_shard golden_apple', 'nearer~we watched it carried away and could do nothing'),
    T('abandoned', 'aerie', '{name}, {title}', 'a wind-reader\'s house', 'the wind took the bridge; she stayed', 'bridge_broken empty_bed feathers', 'book drift_wings', 'the wind took the bridge~the aerie does not come down'),
    T('ruined', 'aerie', 'pilgrims of the isles', 'an open altar to the sky', 'a feather for each of them on the altar', 'altar feathers grave', 'skycrystal old_coin', 'feathers on the altar. one for each of us~from here it was warm even at night'),
    T('ruined', 'eclipse', 'Aerie who sided with the Eclipse', 'a hall of the isles in the Sundering', 'the Lampward\'s lens-towers burned it from below', 'scorch collapse feathers', 'lens_shard drift_wings', 'we followed him because he was right'),
    T('abandoned', 'aerie', 'sky-gardeners', 'a meadow-garden on a floating isle', 'the meadow still grows because it remembers', 'tended_field overgrowth feathers', 'wheat_seeds apple golden_apple', 'the meadow grows because it remembers'),
    T('living', 'aerie', 'a hermit of the high isle, {name}', 'one who stayed', 'too high for the silt; too few to notice', 'lit_hearth tended_field feathers', 'bread apple book', 'we do not come down~nearer'),
    T('ruined', 'aerie', 'bridge-wardens', 'the bridge-tower between isles', 'the island moved; the bridge did not', 'bridge_broken collapse', 'iron_ingot old_coin', 'the island moved. we stayed'),
    T('ruined', 'aerie', 'the lens-cutters of the sky', 'a high glass-works for the Keepers\' lenses', 'the best lenses were cut here, nearest the light', 'lens collapse feathers', 'lens_shard skycrystal', 'keep the glass clean~the sky is a road'),
  ],
  desert_ruin: [
    T('ruined', 'dune', 'mirror-priests of the Sun-Kept', 'a sun temple that kept the Heart\'s light in mirrors', 'the mirrors were turned to war in the Sundering, and burned', 'lens scorch collapse', 'gold_ingot sunshard_dust trim_keeper', 'the sun was kept here~the mirror faced the heart'),
    T('ruined', 'dune', 'water-wardens', 'a cistern temple', 'the water dried after the Taking; the lamps it fed went out', 'well lamp_out collapse', 'old_coin azurite', 'water for the lamps~south, then down'),
    T('ruined', 'keeper', 'a Keeper light-seller', 'a counting-house where light was sold by the cup', 'the cups are still stacked', 'sherds collapse lamp_out', 'old_coin gold_ingot keeper_token', 'the dune kings bought light by the cup'),
    T('ruined', 'dune', '{name} {title}', 'a dawn-boat dock in the sand', 'built for the dead to sail into the Heart. the boat never sailed after', 'statue altar collapse', 'gold_ingot bone', 'gold for the boat to the dawn'),
    T('ruined', 'dune', 'the Sun-Kept army', 'a war temple', 'they marched from here with the mirrors', 'torn_banner collapse statue', 'gold_ingot iron_sword', 'sand in the lens. sand in everything'),
    T('ruined', 'dune', 'the plague dead of {place}', 'a temple used as a burning ground', 'they burned their grey dead on the sun-altar so the wicks would rise', 'ash_field altar bones', 'bone sunshard_dust', 'burn them, so they can go up'),
    T('ruined', 'dune', 'a temple of the sixth lamp', 'a shrine over a buried room', 'the room is still under the sand', 'stair_down chest_hidden collapse', 'gold_ingot keeper_token trim_keeper', 'the sixth lamp is under the sand'),
    T('ruined', 'dune', 'the last mirror-priest', 'a sun temple held to the end', 'she turned the mirror toward the empty sky every day', 'lens altar grave', 'sunshard_dust lens_shard', 'the sun-kept do not die. they wait'),
  ],
  jungle_ruin: [
    T('ruined', 'root', 'the Green Choir', 'a garden-temple', 'grown over; the Choir let it', 'overgrowth collapse altar', 'apple gold_ingot keeper_token', 'grown over. let it.'),
    T('ruined', 'keeper', 'Keeper gardeners', 'a Keeper hothouse for lamp-oil plants', 'they left before the Grey; the plants did not', 'overgrowth lamp_out collapse', 'lens_shard apple', 'we left before ░░'),
    T('ruined', 'root', '{name}, {title}', 'a rain-calling platform', 'the rain still comes', 'overgrowth altar offering', 'gold_ingot old_coin', 'the roots remember'),
    T('ruined', 'root', 'the slow singers', 'a hall of the long song', 'the song takes a year to sing once', 'overgrowth statue', 'gold_ingot lens_shard', 'the green choir sings slow'),
    T('ruined', 'keeper', 'lens-hunters', 'a Keeper camp in the jungle', 'they came for light and found leaves', 'overgrowth bones tents', 'lens_shard keeper_token', 'the leaves drank the light'),
    T('ruined', 'root', 'vine-keepers', 'a seed hall', 'it is mostly vine now', 'overgrowth chest_hidden', 'apple wheat_seeds', 'a vine for every year'),
    T('ruined', 'root', 'refugees from the plains', 'a hamlet in the green', 'they came because the green did not wither. some stayed', 'overgrowth cold_hearth grave', 'bread old_coin', 'the green does not wither here. why'),
    T('ruined', 'root', 'the old leaf', 'a shrine of the first green', 'older than the Keepers', 'overgrowth altar mural', 'gold_ingot keeper_token', 'first warmth. first green. first eyes'),
  ],
  sunken: [
    T('ruined', 'tide', 'the coast town of {place}', 'a harbour of the Tide Court', 'the night of the Taking the tide did not go out', 'flood collapse broken_bell', 'old_coin lens_shard keeper_token', 'the water rose. we~the night of the taking, the tide did not go out'),
    T('ruined', 'hearth', 'a bell-hamlet by the sea', 'fishing and bells', 'the bell is under the water. it still rings', 'flood bell_live collapse', 'old_coin iron_ingot', 'the bell is under the water. it still rings'),
    T('ruined', 'keeper', 'a Keeper sea-lamp', 'a light for ships', 'drowned with its keeper', 'flood lamp_out', 'lens_shard keeper_token', 'below the tide line~the seventh lamp is under the sea'),
    T('ruined', 'tide', 'harbourwarden {name}', 'a sea-wall', 'it held the sea out for a thousand years and in for one night', 'flood breach', 'iron_ingot gold_ingot', 'the sea came up the street'),
    T('ruined', 'tide', 'the salt-priests', 'a tide shrine on the shore', 'it was on the shore', 'flood altar offering', 'old_coin tide_scale', 'what the sea takes it remembers'),
    T('ruined', 'hearth', 'refugees on the strand', 'a camp of the grey-sick by the sea', 'they came to wash the Grey off in salt. the sea rose', 'flood bones grey_ring', 'bread faded_letter', 'salt in everything~░░ ░░░ ░'),
    T('ruined', 'tide', 'the lamp-dock of {place}', 'where lamp-ships unloaded lenses', 'the crates are still stacked under the water', 'flood chest_hidden lens', 'lens_shard old_coin gold_ingot', 'cargo: lenses~do not drop'),
    T('ruined', 'tide', 'a court house', 'a judge\'s house of the tide', 'the judgements are still pinned to the wall', 'flood tablet collapse', 'old_coin book', 'pay the water'),
  ],
  watchtower: [
    T('ruined', null, 'the fire-watch of {place}', 'a signal tower in a chain over the march', 'the last signal was not answered', 'cold_hearth collapse arrows', 'arrow torch bow', 'the last signal was not answered~I count fires every night. fewer'),
    T('ruined', null, 'sergeant {name}', 'a tower that watched for the Eclipse host', 'it saw them coming and lit its fire; it was the first thing they burned', 'burn scorch arrows bones', 'arrow iron_ingot bow', 'no fires east tonight~watch the gate'),
    T('abandoned', null, 'a watchman alone', 'a tower whose relief never came', 'he kept the watch until the oil ran out', 'cold_hearth tally empty_bed', 'torch bread flint', 'the relief did not come~I can see the smoke from ░░░'),
    T('living', null, 'the hill-fire of {place}', 'a tower that still lights its fire for the castle', 'the castle answers every night; so they live', 'lit_hearth smoke banner', 'arrow bread torch', 'the hill fire is lit. so they live'),
    T('ruined', 'reavers', 'reavers', 'a tower they took to watch the road', 'they watch for wayfarers', 'banner arrows cage', 'arrow iron_sword', 'two fires: raiders. three: the grey'),
    T('ruined', null, 'the grey watch', 'a plague post on the road', 'they turned back the sick, then the sick were them', 'grey_ring barricade plague_pit', 'bone arrow bread', 'turn back~no one past the post'),
    T('ruined', null, 'the coast watch', 'a tower over the sea', 'it watched the sea come in', 'flood collapse', 'arrow torch', 'the water rose~watch the gate'),
    T('ruined', null, '{name}', 'a tower between two bell-thrones', 'both claimed it. both burned it', 'burn torn_banner arrows', 'arrow bow iron_ingot', 'whose tower~no one\'s'),
  ],
  waystone: [
    T('abandoned', 'keeper', 'the Waywardens', 'a stone on the old road, left for those who might follow', 'the last Keepers left it before they went down', 'tablet lit_hearth', 'bread apple torch', 'you are not the first~follow the old road'),
    T('abandoned', 'keeper', '{name} {title}', 'a parting place', 'here the host divided: some down, some on', 'tablet grave', 'torch wheat_seeds', 'here we parted~those who walk, walk on'),
    T('abandoned', 'keeper', 'pilgrims', 'a resting stone', 'someone left bread', 'tablet offering', 'bread apple', 'rest. then on~a day to the bell'),
    T('abandoned', 'keeper', 'the Waywardens', 'a direction stone', 'it points, worn', 'tablet', 'torch apple', 'water to the west~three days {dir}'),
    T('abandoned', 'hearth', 'wayfarers', 'a stone where wayfarers mark the news', 'the marks are tallies of hamlets still living', 'tablet tally', 'bread torch', 'the third lamp walks the road~◦ ◦ ·'),
    T('abandoned', 'keeper', 'the last Keeper', 'the first waystone', 'you woke near it', 'tablet lit_hearth', 'bread torch wheat_seeds', 'the road remembers the Keepers~go further than we could'),
    T('abandoned', 'keeper', 'a Waywarden named {name}', 'a waystone over a grave', 'she laid her stone and lay down', 'tablet grave', 'apple torch', 'here we parted~rest'),
    T('abandoned', 'keeper', 'the host', 'a stone before the gate road', 'the way down', 'tablet scorch', 'torch bread', 'follow the old road~below, {dir}'),
  ],
};

// ---------- filling and picking ----------
const ORD = ['first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth'];
function fill(s, v) { return s.replace(/\{(\w+)\}/g, (m, k) => (v[k] !== undefined ? v[k] : m)); }

// ctx: { dir?: bearing text, living?: bool (force a living variant if one exists), ruined?: bool, wear?: 0..1, secret?: chance }
export function storyFor(kind, rng, ctx = {}) {
  const k = canonicalKind(kind);
  if (!k) return null;
  const r = rngOf(rng), K = KINDS[k], pool = STORIES[k];
  let cands = pool;
  if (ctx.living) { const l = pool.filter(t => t.state === 'living'); if (l.length) cands = l; }
  else if (ctx.ruined) cands = pool.filter(t => t.state !== 'living');
  let sum = 0; for (const t of cands) sum += W[t.state] ?? 1;
  let x = r() * sum, tpl = cands[cands.length - 1];
  for (const t of cands) { x -= W[t.state] ?? 1; if (x <= 0) { tpl = t; break; } }
  const people = tpl.people || K.people, cult = CULT[people] || 'hearth';
  const v = { name: nameOf(cult, r), name2: nameOf(cult, r), title: titleOf(cult, r), place: placeOf(cult, r), n: pick(r, ORD),
    dir: ctx.dir || pick(r, DIRS) };
  const ins = tpl.inscriptions.map(s => fill(s, v));
  const wearP = ctx.wear ?? 0.08;
  const shown = ins.map(s => (wearP > 0 && r() < 0.5 ? wear(s, r, wearP) : s));
  const extra = fragmentFor(k, r, { people: cult === 'reaver' ? 'reaver' : cult, era: K.era, wear: wearP });
  const sec = secretFor(k, r, ctx.secret ?? 0.12);
  return {
    kind: k, state: tpl.state, people, era: K.era, title: K.title,
    who: fill(tpl.who, v), purpose: fill(tpl.purpose, v), event: fill(tpl.event, v),
    physicalSigns: tpl.physicalSigns.slice(), lootHints: tpl.lootHints.slice(),
    inscriptions: shown, clean: ins, extra, secret: sec ? { id: sec.id, step: sec.step, text: fill(sec.text, v) } : null,
    names: v, template: pool.indexOf(tpl),
  };
}

// counts for reports and tests
export function templateCount() { let n = 0; for (const k in STORIES) n += STORIES[k].length; return n; }
