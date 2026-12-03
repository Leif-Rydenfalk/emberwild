// Settlement and building parameters: one tuning table for every settlement class and building type, and
// the mapping functions that turn a settlement's wealth, size, age, culture and a plot's ward into a typed
// parameter set per building. Pure data + pure functions (no voxels): the 2D layout (layout2d.js) draws a
// parameter set for every plot, the 3D grammar (buildings.js) builds from it. Everything here can be swept
// automatically: setTune({...}) / CLASS / TYPES are plain objects (bench/structgen-gallery.mjs sweeps them).

// ---------- tuning knobs for the wealth -> building mapping (sweepable) ----------
export const TUNE = {
  wealthMix: 0.55,          // building wealth = settlement wealth * mix + ward wealth * (1 - mix) + jitter
  jitter: 0.14,             // per-building wealth jitter (+-)
  floorAt: [0.6, 0.86],     // wealth above which a building gets one / two more storeys (towns and cities)
  scale: [0.82, 0.4],       // footprint scale = scale[0] + scale[1] * wealth
  stoneAt: 0.66,            // wealth above which walls are stone (or stone below, timber above)
  timberAt: 0.32,           // below: plank and wattle; between: timber framing
  thatchAt: 0.3,            // roof covering by wealth: thatch < thatchAt < shingle < slateAt < slate / tile
  slateAt: 0.6,
  copperAt: 0.84,           // above (towns and cities): copper roofs, a storm rod, copper lamps
  glassAt: 0.34,            // below: open shutters; above: glazed windows
  winDense: 0.62,           // above: a window every second post
  chimney2At: 0.72,         // above: a chimney at both gable ends
  dormerAt: 0.5,            // above (and two storeys): dormers in the roof
  balconyAt: 0.3,   // architecture pass: village houses of two storeys carry balconies too (Leif 2026-12-01)
  signP: 0.75,              // tradesmen hang a sign by the door
  coreStone: 0.25,          // extra wealth for building stone in the walled core
  gardenOut: 0.85,          // chance of a kitchen garden behind an outskirts house
  wearBase: 0.15,           // wear = base + (1 - wealth) * wearPoor + (ruined ? wearRuin : 0): weeds, clutter, worn paths, missing tiles, fence gaps
  wearPoor: 0.5,
  wearRuin: 0.3,
};
export function setTune(patch) { Object.assign(TUNE, patch || {}); return TUNE; }

// ---------- settlement classes (2D layout parameters) ----------
// R: radius; pop: people; wards: Voronoi wards; entries: roads out; mainW/streetW/alleyW: lane widths;
// fork: alley branching; squares: small squares at junctions; coreWall/outerWall: chance of each wall;
// castle: chance of a castle at the heart; perHouse: people per building; buildings: [min, max]
export const CLASS = {
  hamlet: { idx: 0, R: [22, 30], pop: [20, 70], wards: [2, 3], entries: [2, 3], mainW: 3, streetW: 2, alleyW: 2, alleys: 0.2, fork: 0.06, squares: [0, 1], coreWall: 0, outerWall: 0, castle: 0, square: 4, perHouse: 6, buildings: [5, 11], wealth: [0.05, 0.35], fields: 1, setback: [2, 4], gap: [3, 6] },
  village: { idx: 1, R: [40, 50], pop: [90, 260], wards: [4, 6], entries: [2, 4], mainW: 3, streetW: 2, alleyW: 2, alleys: 0.4, fork: 0.08, squares: [1, 2], coreWall: 0, outerWall: 0, castle: 0, square: 6, perHouse: 6, buildings: [15, 32], wealth: [0.15, 0.5], fields: 0.9, setback: [1, 3], gap: [2, 5] },
  town: { idx: 2, R: [54, 66], pop: [500, 1400], wards: [8, 11], entries: [3, 5], mainW: 4, streetW: 3, alleyW: 2, alleys: 0.7, fork: 0.12, squares: [2, 4], coreWall: 0.9, outerWall: 0.35, castle: 0.55, square: 8, perHouse: 8, buildings: [45, 80], wealth: [0.3, 0.7], fields: 0.6, setback: [1, 2], gap: [1, 3] },
  city: { idx: 3, R: [80, 94], pop: [2500, 7000], wards: [14, 19], entries: [4, 6], mainW: 5, streetW: 3, alleyW: 2, alleys: 1, fork: 0.14, squares: [4, 7], coreWall: 1, outerWall: 0.75, castle: 1, square: 11, perHouse: 9, buildings: [92, 140], wealth: [0.45, 0.9], fields: 0.4, setback: [1, 2], gap: [1, 2] },
};
export const CLASSES = Object.keys(CLASS);

// ---------- wards (Watabou-style districts: each with its own building mix, density and wealth) ----------
export const WARDS = {
  castle: { density: 0, wealth: 0.4, mix: {} },
  market: { density: 0.95, wealth: 0.25, mix: { merchant_house: 4, inn: 1.5, tavern: 1.5, bakery: 1, butcher: 0.8, jeweller: 0.6, apothecary: 0.7, townhouse: 2, guildhall: 1, town_hall: 1, market_hall: 1, bell_tower: 0.6, fountain: 0.5, warehouse: 0.6 } },
  merchant: { density: 0.9, wealth: 0.3, mix: { merchant_house: 4, townhouse: 3, jeweller: 0.8, glassblower: 0.6, warehouse: 1, inn: 0.8, bathhouse: 0.6, apothecary: 0.6, library: 0.4, guildhall: 0.5 } },
  patriciate: { density: 0.65, wealth: 0.45, mix: { villa: 2.5, manor_house: 3, townhouse: 2, merchant_house: 1, library: 0.7, garden: 1, orchard: 0.6, bathhouse: 0.4, fountain: 0.5 } },
  administration: { density: 0.7, wealth: 0.35, mix: { town_hall: 1, guildhall: 1, prison: 1, barracks: 0.6, library: 0.8, townhouse: 2, merchant_house: 1 } },
  temple: { density: 0.6, wealth: 0.2, mix: { cathedral: 2, temple: 2, chapel: 1.5, monastery: 1, almshouse: 1, library: 0.7, graveyard: 1.5, herbalist: 0.6, bell_tower: 0.6, cottage: 1, garden: 0.6 } },
  craftsmen: { density: 0.85, wealth: 0, mix: { smithy: 2, armourer: 1, fletcher: 1, tannery: 1.2, dyer: 1, weaver: 1.2, carpenter: 1.2, masons_yard: 1, cooper: 1, potter: 1, brewery: 0.8, glassblower: 0.5, paper_maker: 0.8, smokehouse: 0.6, townhouse: 2, cottage: 1.5, workshop_house: 2 } },
  residential: { density: 0.75, wealth: -0.05, mix: { villa: 0.5, apiary: 0.3, smokehouse: 0.3, cottage: 4, jettied_cottage: 2.5, townhouse: 3, longhouse: 1, bakery: 0.6, butcher: 0.4, tavern: 0.6, well: 0.4, garden: 0.6, herbalist: 0.4, workshop_house: 1, ruin: 0.4 } },
  military: { density: 0.6, wealth: 0.05, mix: { barracks: 2, watchtower: 1.5, armourer: 1.5, stable: 1.5, smithy: 1, fletcher: 1, prison: 0.6, cottage: 1 } },
  slum: { density: 0.9, wealth: -0.35, mix: { hut: 5, cottage: 2, tannery: 0.6, almshouse: 0.5, tavern: 0.4, ruin: 1 } },
  dock: { density: 0.75, wealth: -0.05, mix: { dock_shed: 3, warehouse: 2, fishmonger: 2, smokehouse: 1.5, paper_maker: 0.8, cooper: 1, tavern: 1, inn: 0.6, watermill: 1, cottage: 1.5 } },
  farm: { density: 0.35, wealth: -0.2, mix: { farmhouse: 4, barn: 3, granary: 1.5, stable: 1, windmill: 1.5, orchard: 1.2, garden: 1, apiary: 0.8, smokehouse: 0.5, hut: 1, longhouse: 1 } },
  park: { density: 0.25, wealth: 0.2, mix: { garden: 3, orchard: 2, fountain: 1, well: 1, chapel: 0.5 } },
  green: { density: 0.7, wealth: 0, mix: { windmill: 0.6, apiary: 0.4, smokehouse: 0.4, cottage: 4, longhouse: 2, smithy: 1, tavern: 1, bakery: 1, granary: 0.8, chapel: 0.8, well: 0.6, carpenter: 0.6, weaver: 0.5, herbalist: 0.4, potter: 0.4, farmhouse: 1.2, barn: 1, hut: 1.5 } },
};

// ---------- building types: every one a grammar over these ranges (buildings.js builds it) ----------
// role: the economy role (src/villagers/economy.js matches it); mass: block | L | court | hall | nave |
// tower | windmill | open; w (frontage), d (depth), fl (storeys), fh (storey height); yd: yard depth behind;
// roof: shape weights; style: wall weights (null: by wealth); rooms: per storey (interior.js room types);
// items: workshop furniture; work: stations; yard: yard features; tower: chance of a corner tower;
// det: detail chances; unique: max per settlement; min: smallest class index that has it
const T = (o) => Object.assign({ fl: [1, 1], fh: [4, 4], yd: [0, 2], roof: { gable: 3, hip: 1, steep: 1 }, style: null, rooms: [['cottage']], items: [], work: [], yard: [], tower: 0, det: {}, unique: 0, min: 0, mass: 'block', cellar: 0.25 }, o);
export const TYPES = {
  hut: T({ role: 'hut', w: [5, 7], d: [5, 6], fh: [3, 4], roof: { gable: 2, steep: 2 }, style: { plank: 2, mud: 1, timber: 1 }, cellar: 0.1, det: { porch: 0.3 }, poor: 1 }),
  cottage: T({ role: 'cottage', w: [6, 9], d: [5, 7], det: { porch: 0.5, chimney: 0.6 }, yd: [1, 4] }),
  jettied_cottage: T({ role: 'cottage', w: [6, 8], d: [6, 7], fl: [2, 2], style: { timber: 3, mixed: 2 }, det: { jetty: 1, chimney: 0.6, porch: 0.3 }, rooms: [['cottage', 'kitchen'], ['bedroom']] }),
  longhouse: T({ role: 'longhouse', w: [11, 15], d: [6, 8], roof: { steep: 2, gable: 2, hip: 1 }, rooms: [['cottage', 'store']], det: { chimney: 0.8 } }),
  townhouse: T({ role: 'townhouse', w: [5, 7], d: [8, 10], fl: [2, 3], fh: [4, 5], gableFront: 0.7, rooms: [['kitchen'], ['bedroom'], ['bedroom']], det: { jetty: 0.6, dormer: 0.5, balcony: 0.2, chimney: 0.8 } }),
  merchant_house: T({ role: 'shop', w: [7, 10], d: [8, 10], fl: [2, 3], fh: [4, 5], gableFront: 0.5, rooms: [['shop'], ['bedroom', 'kitchen'], ['store']], det: { awning: 0.9, sign: 1, jetty: 0.4, dormer: 0.5, balcony: 0.4, chimney: 0.9 }, cellar: 0.6, rich: 0.15 }),
  manor_house: T({ role: 'manor', w: [11, 15], d: [9, 12], fl: [2, 3], fh: [5, 5], mass: 'L', roof: { hip: 3, gable: 2 }, rooms: [['hall', 'kitchen'], ['bedroom', 'library']], yard: ['garden', 'fountain'], yd: [4, 7], det: { chimney: 1, dormer: 0.7, balcony: 0.6 }, cellar: 0.8, rich: 0.3, min: 2 }),
  workshop_house: T({ role: 'workshop', w: [7, 9], d: [7, 9], fl: [1, 2], rooms: [['workshop'], ['bedroom']], items: ['crafting_table', 'barrel', 'grindstone'], work: ['grindstone', 'crafting_table'], det: { sign: 0.7, chimney: 0.5 }, yard: ['stack_log'] }),
  inn: T({ role: 'inn', w: [12, 15], d: [9, 11], fl: [2, 3], mass: 'L', rooms: [['hall', 'kitchen'], ['bedroom', 'bedroom'], ['bedroom', 'bedroom']], work: ['barrel', 'smoke_oven'], det: { sign: 1, chimney: 1, balcony: 0.4, dormer: 0.5, jetty: 0.4 }, yard: ['stable_yard'], yd: [4, 6], cellar: 0.8 }),
  tavern: T({ role: 'tavern', w: [9, 12], d: [8, 10], fl: [1, 2], rooms: [['hall', 'kitchen'], ['bedroom']], work: ['barrel', 'smoke_oven'], det: { sign: 1, chimney: 1, porch: 0.6 }, yard: ['stack_barrel'], cellar: 0.8 }),
  bakery: T({ role: 'bakery', w: [7, 9], d: [6, 8], fl: [1, 2], rooms: [['workshop'], ['bedroom']], items: ['smoke_oven', 'smoke_oven', 'barrel', 'straw_bale'], work: ['smoke_oven'], det: { sign: 1, chimney: 1, awning: 0.5 }, yard: ['stack_log'] }),
  butcher: T({ role: 'butchery', w: [6, 8], d: [6, 8], rooms: [['workshop']], items: ['smoke_oven', 'barrel', 'crafting_table'], work: ['smoke_oven'], det: { sign: 1, awning: 0.6 }, yard: ['pen'], yd: [3, 5] }),
  smithy: T({ role: 'smithy', w: [7, 10], d: [6, 8], style: { stone: 3, mixed: 2 }, rooms: [['smithy']], work: ['blast_kiln', 'anvil'], det: { chimney: 1, sign: 0.8 }, yard: ['forge', 'stack_ore'], yd: [3, 5] }),
  armourer: T({ role: 'armoury smithy', w: [7, 9], d: [7, 9], fl: [1, 2], style: { stone: 3, mixed: 1 }, rooms: [['armoury'], ['bedroom']], work: ['smithing_table', 'grindstone'], det: { chimney: 1, sign: 1 }, yard: ['forge'], yd: [2, 4], min: 1 }),
  fletcher: T({ role: 'fletcher workshop', w: [6, 8], d: [6, 8], rooms: [['workshop']], items: ['fletching_table', 'barrel', 'straw_bale'], work: ['fletching_table'], det: { sign: 1 }, yard: ['target', 'stack_log'], yd: [4, 6] }),
  tannery: T({ role: 'tannery', w: [8, 11], d: [6, 8], style: { plank: 2, timber: 1 }, rooms: [['workshop']], items: ['cauldron', 'cauldron', 'barrel'], work: ['cauldron'], det: { sign: 0.6 }, yard: ['vats', 'racks'], yd: [4, 6] }),
  dyer: T({ role: 'dyer cloth', w: [7, 9], d: [6, 8], rooms: [['workshop']], items: ['cauldron', 'loom', 'barrel'], work: ['cauldron'], det: { sign: 0.8 }, yard: ['dyepools', 'racks'], yd: [5, 7], min: 1 }),
  weaver: T({ role: 'weaver', w: [7, 10], d: [6, 8], fl: [1, 2], rooms: [['workshop'], ['bedroom']], items: ['loom', 'loom', 'white_wool', 'barrel'], work: ['loom'], det: { sign: 0.8, chimney: 0.4 }, yard: ['racks'] }),
  carpenter: T({ role: 'carpenter workshop', w: [8, 11], d: [7, 9], style: { plank: 3, timber: 1 }, rooms: [['workshop']], items: ['crafting_table', 'stonecutter', 'barrel'], work: ['crafting_table'], det: { sign: 0.8 }, yard: ['stack_log', 'stack_plank'], yd: [4, 6] }),
  masons_yard: T({ role: 'mason quarry', w: [6, 8], d: [5, 7], style: { stone: 3 }, rooms: [['workshop']], items: ['stonecutter', 'barrel'], work: ['stonecutter'], det: { sign: 0.6 }, yard: ['stack_stone', 'stack_stone'], yd: [5, 8], min: 1 }),
  cooper: T({ role: 'cooper workshop', w: [7, 9], d: [6, 8], rooms: [['workshop']], items: ['barrel', 'barrel', 'crafting_table'], work: ['barrel'], det: { sign: 0.8 }, yard: ['stack_barrel'], yd: [3, 5], min: 1 }),
  potter: T({ role: 'potter workshop', w: [6, 8], d: [6, 8], style: { mud: 1, stone: 1, timber: 1 }, rooms: [['workshop']], items: ['kiln', 'flower_pot', 'barrel'], work: ['kiln'], det: { sign: 0.8, chimney: 1 }, yard: ['kiln', 'stack_pot'], yd: [3, 5] }),
  brewery: T({ role: 'brewery bake', w: [10, 13], d: [8, 10], fl: [1, 2], fh: [5, 6], rooms: [['store'], ['store']], items: ['barrel', 'barrel', 'brewing_stand', 'cauldron'], work: ['barrel', 'brewing_stand'], det: { sign: 1, chimney: 1 }, yard: ['stack_barrel'], cellar: 0.9, min: 1 }),
  glassblower: T({ role: 'glass workshop', w: [7, 9], d: [6, 8], style: { stone: 2, mixed: 1 }, rooms: [['workshop']], items: ['blast_kiln', 'glass', 'glass_pane'], work: ['blast_kiln'], det: { sign: 1, chimney: 1, awning: 0.4 }, yard: ['kiln'], min: 2 }),
  jeweller: T({ role: 'shop jeweller', w: [5, 7], d: [7, 9], fl: [2, 3], style: { stone: 3, mixed: 1 }, gableFront: 0.8, rooms: [['shop'], ['treasury']], det: { sign: 1, awning: 0.7, balcony: 0.3 }, rich: 0.3, min: 2 }),
  apothecary: T({ role: 'shop apothecary', w: [6, 8], d: [6, 8], fl: [1, 2], rooms: [['shop'], ['library']], items: ['brewing_stand', 'flower_pot', 'cauldron'], work: ['brewing_stand'], det: { sign: 1, awning: 0.5 }, yard: ['garden'], min: 1 }),
  alchemist: T({ role: 'alchemist workshop', w: [6, 8], d: [6, 8], fl: [2, 3], style: { stone: 2, mixed: 1 }, rooms: [['workshop'], ['library']], items: ['brewing_stand', 'brewing_stand', 'cauldron', 'bookshelf'], work: ['brewing_stand'], tower: 0.5, det: { chimney: 1, sign: 0.6 }, min: 2, unique: 2 }),
  herbalist: T({ role: 'herbalist garden', w: [6, 8], d: [5, 7], rooms: [['workshop']], items: ['composter', 'flower_pot', 'brewing_stand'], work: ['composter'], det: { porch: 0.8 }, yard: ['garden', 'garden'], yd: [5, 8] }),
  bathhouse: T({ role: 'bathhouse', w: [11, 14], d: [9, 11], fh: [5, 6], style: { stone: 3 }, roof: { hip: 2, gable: 1 }, rooms: [['bath']], det: { chimney: 1 }, min: 2, unique: 1 }),
  market_hall: T({ role: 'market hall', w: [13, 17], d: [8, 10], fl: [2, 2], fh: [4, 5], mass: 'hall', roof: { hip: 2, gable: 2 }, rooms: [['shop'], ['store']], det: { chimney: 0 }, min: 2, unique: 1 }),
  guildhall: T({ role: 'guild hall exchange', w: [11, 14], d: [9, 12], fl: [2, 3], fh: [5, 5], style: { stone: 2, mixed: 2 }, rooms: [['hall'], ['library', 'treasury']], tower: 0.6, det: { chimney: 1, dormer: 0.6, balcony: 0.5, sign: 1 }, cellar: 0.7, rich: 0.3, min: 2, unique: 2 }),
  town_hall: T({ role: 'town hall keep', w: [13, 16], d: [10, 12], fl: [2, 3], fh: [5, 6], style: { stone: 3, mixed: 1 }, roof: { hip: 2, gable: 1 }, rooms: [['hall'], ['library', 'treasury']], tower: 0.9, det: { chimney: 1, balcony: 0.8 }, cellar: 0.8, rich: 0.4, min: 2, unique: 1 }),
  chapel: T({ role: 'chapel', w: [11, 15], d: [7, 9], mass: 'nave', fh: [6, 7], style: { stone: 1 }, rooms: [['chapel']], tower: 0.6, yard: ['graves'], yd: [0, 4], unique: 2 }),
  temple: T({ role: 'temple', w: [15, 19], d: [9, 11], mass: 'nave', fh: [7, 9], style: { stone: 1 }, rooms: [['chapel']], tower: 0.9, yard: ['graves'], yd: [2, 5], min: 1, unique: 1 }),
  cathedral: T({ role: 'temple church', w: [23, 29], d: [11, 13], mass: 'nave', fh: [10, 12], style: { stone: 1 }, rooms: [['chapel']], tower: 1, transept: 1, min: 3, unique: 1 }),
  monastery: T({ role: 'chapel monastery scriptor', w: [17, 21], d: [17, 21], mass: 'court', fh: [4, 5], style: { stone: 3, mixed: 1 }, rooms: [['chapel'], ['library'], ['bedroom'], ['kitchen']], yard: ['garden', 'well'], tower: 0.7, min: 2, unique: 1 }),
  almshouse: T({ role: 'almshouse dwelling', w: [11, 15], d: [6, 7], fl: [1, 2], rooms: [['bedroom', 'bedroom'], ['bedroom', 'bedroom']], det: { chimney: 1, porch: 1 }, min: 2, unique: 2 }),
  library: T({ role: 'library scriptorium', w: [9, 12], d: [8, 10], fl: [2, 3], fh: [5, 5], style: { stone: 3, mixed: 1 }, rooms: [['library'], ['library']], work: ['lectern'], tower: 0.3, det: { dormer: 0.5 }, min: 2, unique: 1 }),
  watchtower: T({ role: 'watch tower', w: [5, 7], d: [5, 7], mass: 'tower', fh: [12, 18], style: { stone: 1 }, min: 1 }),
  bell_tower: T({ role: 'bell tower', w: [5, 7], d: [5, 7], mass: 'tower', fh: [14, 20], style: { stone: 1 }, bell: 1, min: 2, unique: 1 }),
  barracks: T({ role: 'barracks', w: [14, 18], d: [8, 10], fl: [1, 2], style: { stone: 3, mixed: 1 }, roof: { gable: 2, hip: 1 }, rooms: [['barracks', 'armoury'], ['barracks']], yard: ['target', 'stack_barrel'], yd: [4, 6], det: { chimney: 1 }, min: 2, unique: 2 }),
  prison: T({ role: 'prison keep', w: [9, 12], d: [8, 10], fl: [1, 2], style: { stone: 1 }, roof: { flat: 1, hip: 1 }, rooms: [['cell', 'cell'], ['barracks']], barred: 1, min: 2, unique: 1 }),
  stable: T({ role: 'stable', w: [10, 14], d: [6, 8], fh: [4, 5], style: { plank: 3, timber: 1 }, rooms: [['stable']], yard: ['pen'], yd: [4, 7] }),
  barn: T({ role: 'barn', w: [10, 14], d: [8, 10], fh: [6, 6], style: { plank: 3 }, roof: { steep: 3, gable: 1 }, rooms: [['stable', 'store']], yard: ['pen'], yd: [3, 6], cellar: 0 }),
  granary: T({ role: 'granary', w: [6, 8], d: [6, 8], fh: [5, 6], style: { stone: 1, plank: 1 }, rooms: [['store']], stilts: 0.4, cellar: 0.4 }),
  // a villa (Leif 2026-12-01: "there should be more villas and fetures"): two or three storeys, a roofed porch with the balcony
  // over it, tall paired windows, chimneys at both ends, a hall and kitchen below, bedrooms and a library over, a walled garden
  villa: T({ role: 'villa dwelling', w: [11, 14], d: [9, 11], fl: [2, 3], fh: [5, 5], style: { stone: 2, mixed: 2, timber: 1 }, roof: { hip: 3, gable: 1 }, rooms: [['hall', 'kitchen'], ['bedroom', 'library'], ['bedroom', 'bedroom']], yard: ['garden'], yd: [4, 6], det: { chimney: 1, porch: 1, balcony: 0.9, dormer: 0.4 }, cellar: 0.7 }),
  farmhouse: T({ role: 'farmhouse', w: [9, 12], d: [7, 9], fl: [1, 2], rooms: [['kitchen', 'cottage'], ['bedroom', 'store']], work: ['composter'], det: { chimney: 0.8, porch: 0.6 }, yard: ['garden'], yd: [3, 6], cellar: 0.5 }),
  watermill: T({ role: 'mill', w: [8, 10], d: [7, 9], fl: [2, 2], style: { stone: 2, timber: 1 }, rooms: [['store'], ['store']], items: ['grindstone', 'barrel'], work: ['grindstone'], yard: ['wheel'], yd: [0, 1], min: 1 }),
  windmill: T({ role: 'mill', w: [7, 9], d: [7, 9], mass: 'windmill', fh: [10, 14], style: { plank: 1, stone: 1 }, items: ['grindstone', 'barrel'], min: 1 }),
  warehouse: T({ role: 'store warehouse', w: [11, 15], d: [8, 10], fl: [2, 2], fh: [5, 5], style: { plank: 2, stone: 1 }, rooms: [['store'], ['store']], yard: ['stack_barrel'], det: { hoist: 1 }, min: 2 }),
  dock_shed: T({ role: 'dock', w: [8, 11], d: [6, 8], style: { plank: 3 }, rooms: [['store']], items: ['barrel'], yard: ['pier', 'racks'], yd: [2, 4] }),
  fishmonger: T({ role: 'fish shop', w: [6, 8], d: [6, 7], rooms: [['shop']], items: ['barrel', 'smoke_oven'], work: ['smoke_oven'], det: { awning: 1, sign: 1 }, yard: ['racks'] }),
  cartographer: T({ role: 'shop cartographer', w: [6, 8], d: [7, 9], fl: [2, 2], rooms: [['shop'], ['library']], work: ['cartography_table'], det: { sign: 1, dormer: 0.5 }, min: 2, unique: 1 }),
  paper_maker: T({ role: 'paper workshop', w: [7, 9], d: [6, 8], rooms: [['workshop']], items: ['cauldron', 'barrel', 'crafting_table', 'white_carpet'], work: ['cauldron'], det: { sign: 1 }, yard: ['vats', 'racks'], yd: [4, 6], min: 1 }),
  smokehouse: T({ role: 'smokehouse bake', w: [5, 7], d: [5, 6], style: { stone: 1, timber: 1 }, rooms: [['workshop']], items: ['smoke_oven', 'smoke_oven', 'barrel'], work: ['smoke_oven'], det: { chimney: 1 }, yard: ['racks'] }),
  apiary: T({ role: 'apiary farm', w: [6, 9], d: [6, 9], mass: 'open', open: 'apiary' }),
  weigh_house: T({ role: 'market weigh house exchange', w: [8, 10], d: [7, 9], fl: [2, 2], style: { stone: 2, mixed: 1 }, mass: 'hall', rooms: [['shop'], ['store']], det: { sign: 1, chimney: 0 }, min: 2, unique: 1 }),
  well: T({ role: 'well', w: [3, 5], d: [3, 5], mass: 'open', open: 'well' }),
  fountain: T({ role: 'fountain', w: [5, 9], d: [5, 9], mass: 'open', open: 'fountain', min: 1 }),
  graveyard: T({ role: 'graveyard', w: [9, 14], d: [8, 12], mass: 'open', open: 'graveyard', unique: 2 }),
  garden: T({ role: 'garden croft', w: [6, 10], d: [6, 10], mass: 'open', open: 'garden' }),
  orchard: T({ role: 'orchard', w: [9, 14], d: [9, 14], mass: 'open', open: 'orchard' }),
  ruin: T({ role: 'ruin', w: [6, 10], d: [6, 9], fl: [1, 2], rooms: [['store']], ruin: 1, cellar: 0.5 }),
};
export const TYPE_NAMES = Object.keys(TYPES);
// one civic building of each kind a settlement class wants (placed first, in its ward)
export const CIVIC = {
  hamlet: ['well'],
  village: ['windmill', 'bakery', 'granary', 'chapel', 'smithy', 'tavern', 'well', 'smokehouse'],
  town: ['windmill', 'bakery', 'granary', 'weigh_house', 'paper_maker', 'library', 'temple', 'town_hall', 'market_hall', 'guildhall', 'smithy', 'inn', 'tavern', 'bakery', 'fountain', 'watchtower', 'barracks', 'graveyard', 'windmill', 'library', 'almshouse', 'bell_tower'],
  city: ['windmill', 'bakery', 'granary', 'weigh_house', 'paper_maker', 'smokehouse', 'cathedral', 'town_hall', 'market_hall', 'guildhall', 'monastery', 'library', 'bathhouse', 'prison', 'barracks', 'bell_tower', 'temple', 'almshouse', 'inn', 'fountain', 'graveyard', 'alchemist', 'cartographer', 'windmill', 'watermill', 'glassblower', 'jeweller', 'brewery', 'masons_yard', 'dyer', 'tannery', 'apothecary', 'armourer', 'cooper', 'potter', 'weaver', 'carpenter', 'fletcher', 'butcher', 'bakery', 'herbalist', 'warehouse', 'stable', 'watchtower', 'chapel', 'smithy', 'tavern', 'fishmonger', 'manor_house', 'orchard', 'garden', 'well', 'ruin', 'workshop_house', 'merchant_house', 'jettied_cottage', 'townhouse', 'hut', 'longhouse', 'granary'],
};
// where a civic building wants to stand (ward preference, best first)
export const CIVIC_WARD = {
  cathedral: ['temple', 'market'], temple: ['temple', 'residential'], chapel: ['temple', 'residential', 'green'], monastery: ['temple', 'park', 'farm'], graveyard: ['temple', 'residential', 'green'],
  town_hall: ['market', 'administration'], market_hall: ['market'], guildhall: ['market', 'merchant', 'administration'], bell_tower: ['market', 'temple'], fountain: ['market', 'patriciate', 'park'],
  library: ['administration', 'temple', 'patriciate'], bathhouse: ['merchant', 'patriciate', 'dock'], prison: ['administration', 'military'], barracks: ['military', 'administration'],
  watchtower: ['military', 'slum', 'farm'], windmill: ['farm', 'green', 'slum', 'residential', 'park'], weigh_house: ['market'], paper_maker: ['craftsmen', 'dock'], granary: ['farm', 'green', 'residential', 'craftsmen'], bakery: ['market', 'residential', 'green', 'craftsmen'], watermill: ['dock', 'farm'], manor_house: ['patriciate'], villa: ['patriciate', 'residential', 'green'], almshouse: ['temple', 'slum'],
};

// ---------- mapping functions: settlement + ward + plot -> one building's parameters ----------
const clamp = (v, a = 0, b = 1) => v < a ? a : v > b ? b : v;
const pickW = (rng, w) => rng.wpick(Object.entries(w).filter(([, v]) => v > 0));
// biome group -> what materials there are (palette.js keys)
const ROOF_MATS = { temperate: ['thatch', 'shingle', 'clay', 'slate'], birch: ['thatch', 'shingle', 'clay', 'slate'], north: ['shingle', 'shingle', 'slate', 'slate'], dark: ['shingle', 'shingle', 'slate', 'slate'],
  desert: ['flat', 'flat', 'clay', 'clay'], savanna: ['thatch', 'thatch', 'clay', 'clay'], jungle: ['thatch', 'thatch', 'shingle', 'clay'], wet: ['thatch', 'thatch', 'shingle', 'slate'] };
// ctx: { cls, wealth (settlement 0-1), ward (WARDS key), wardWealth, core (inside the old wall), group (biome group), age, edge (0 centre .. 1 rim) }
export function derive(type, ctx, rng) {
  const t = TYPES[type], C = CLASS[ctx.cls] || CLASS.village, tu = TUNE;
  // all draws first, in a fixed order (the same plan whatever the settlement's fate)
  const j = rng.range(-tu.jitter, tu.jitter), rw = rng.f(), rd = rng.f(), rf = rng.f(), rh = rng.f(), rs = rng.f(), rr = rng.f(), rx = Array.from({ length: 12 }, () => rng.f());
  let W = clamp((ctx.wealth ?? 0.4) * tu.wealthMix + (0.5 + (ctx.wardWealth ?? 0)) * (1 - tu.wealthMix) + j + (t.rich || 0) - (t.poor ? 0.25 : 0) + (ctx.core ? tu.coreStone * 0.4 : 0) - (ctx.edge || 0) * 0.15);
  const tier = W < 0.3 ? 0 : W < 0.55 ? 1 : W < 0.8 ? 2 : 3;
  const sc = tu.scale[0] + tu.scale[1] * W;
  const lerp = (r, u) => Math.round(r[0] + (r[1] - r[0]) * u);
  let w = Math.max(3, Math.round(lerp(t.w, rw) * (t.mass === 'block' || t.mass === 'L' ? sc : 1)));
  let d = Math.max(3, Math.round(lerp(t.d, rd) * (t.mass === 'block' || t.mass === 'L' ? Math.sqrt(sc) : 1)));
  if (t.mass === 'tower' || t.mass === 'windmill') { w |= 1; d = w; }
  let floors = lerp(t.fl, rf);
  if (t.mass === 'block' || t.mass === 'L' || t.mass === 'hall') {
    if (C.idx >= 2 && W > tu.floorAt[0] && t.fl[1] > 1) floors++;
    if (C.idx >= 3 && W > tu.floorAt[1] && t.fl[1] > 1) floors++;
    if (C.idx <= 1) floors = Math.min(floors, 2);
    floors = Math.min(floors, (t.fl[1] || 1) + 1);
  }
  const fh = lerp(t.fh, rh);
  // walls by wealth (the type's own preference first)
  let style;
  if (t.style) style = pickW(rng, t.style);
  else style = W + (ctx.core ? tu.coreStone : 0) > tu.stoneAt ? (rs < 0.6 ? 'stone' : 'mixed') : W > tu.timberAt ? (rs < 0.7 ? 'timber' : 'mixed') : (rs < 0.55 ? 'plank' : 'timber');
  if ((ctx.group === 'desert' || ctx.group === 'savanna') && style !== 'stone') style = rs < 0.5 ? 'mud' : 'stone';
  // roof: shape by type, covering by wealth and biome
  let roof = pickW(rng, t.roof);
  const mats = ROOF_MATS[ctx.group] || ROOF_MATS.temperate;
  let roofMat = mats[W < tu.thatchAt ? 0 : W < tu.slateAt ? 1 : rr < 0.5 ? 2 : 3];
  if (C.idx >= 2 && W > tu.copperAt && rr < 0.45 && roofMat !== 'flat') roofMat = 'copper';
  if (roofMat === 'flat') roof = 'flat';
  if (style === 'stone' && roofMat === 'thatch') roofMat = mats[1];
  const det = t.det || {}, has = (k, p) => rx[k] < p;
  const p = {
    type, role: t.role, mass: t.mass, w, d, floors, fh, style, roof, roofMat, wealth: W, tier,
    gableFront: has(0, t.gableFront || 0),
    over: W > 0.5 ? 1 : rx[1] < 0.5 ? 1 : 0,
    jetty: floors > 1 && (style === 'timber' || style === 'mixed') && has(2, det.jetty ?? 0.25),
    chimneys: has(3, det.chimney ?? 0.5) ? (W > tu.chimney2At && w >= 8 ? 2 : 1) : 0,
    winEvery: W > tu.winDense ? 2 : rx[4] < 0.5 ? 3 : 4,
    glass: !!(W > tu.glassAt || t.barred),
    barred: !!t.barred,
    door: W > 0.75 ? 'canopy' : rx[5] < 0.3 ? 'lantern' : 'plain',
    porch: has(6, det.porch ?? 0.2) ? 1 + (rx[6] < 0.1 ? 1 : 0) : 0,
    balcony: floors > 1 && W > tu.balconyAt && has(7, det.balcony ?? 0.15),
    dormers: floors > 1 && roof !== 'flat' && W > tu.dormerAt && has(8, det.dormer ?? 0.3) ? 1 + (w > 9 ? 1 : 0) : 0,
    sign: has(9, (det.sign ?? 0) * tu.signP / 0.75),
    awning: has(10, det.awning ?? 0),
    hoist: !!det.hoist,
    tower: rx[11] < (t.tower || 0),
    transept: !!t.transept, bell: !!t.bell,
    rooms: t.rooms, items: t.items, work: t.work, yard: t.yard.slice(), yd: lerp(t.yd, rx[2]),
    garden: !t.yard.length && t.mass === 'block' && (ctx.edge || 0) > 0.4 && rx[3] < tu.gardenOut,   // a kitchen garden behind most houses beyond the core
    cellar: rx[0] < (t.cellar ?? 0.25) * (0.6 + W * 0.8),
    rich: W, decay: 0, ruin: !!t.ruin, stilts: rx[7] < (t.stilts || 0),
    colour: ['red', 'blue', 'yellow', 'green', 'white', 'orange', 'purple', 'cyan', 'brown'][Math.floor(rx[9] * 9)],
    open: t.open || null,
  };
  if (p.garden) { p.yard.push('garden'); p.yd = Math.max(p.yd, 5); }
  if (p.ruin) { p.decay = 1; p.roofMat = mats[0]; }
  return p;
}
// the plot a parameter set needs (building + yard behind), along the street (front) and away from it (deep)
export function plotSize(p, cls) {
  const C = CLASS[cls] || CLASS.village;
  const front = p.gableFront ? p.d : p.w, deep = (p.gableFront ? p.w : p.d) + (p.yd || 0) + (p.jetty ? 1 : 0);
  return { front: front + (p.jetty ? 2 : 0), deep, gap: C.gap };
}
// pick a type for a plot in a ward: the ward's mix, civic quotas, variety boost for types not yet built
export function pickType(rng, ward, cls, counts, o = {}) {
  const C = CLASS[cls] || CLASS.village, mix = (WARDS[ward] || WARDS.residential).mix, e = [];
  for (const [k, v] of Object.entries(mix)) {
    const t = TYPES[k]; if (!t || C.idx < (t.min || 0)) continue;
    const n = counts[k] || 0;
    if (t.unique && n >= t.unique) continue;
    if (o.noOpen && t.mass === 'open') continue;
    e.push([k, v * (n ? 1 / (1 + n * 0.35) : (o.variety ?? 2.2))]);
  }
  return e.length ? rng.wpick(e) : 'cottage';
}
