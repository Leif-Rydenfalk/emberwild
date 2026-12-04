// Sound coverage: every item, UI screen, game event and package system mapped to a sound (recorded CC0
// samples first, synthesis as the fallback), plus the wiring for the ones the engine did not already handle:
// item pickups tinted by what they are, tool swings, screens opening and closing, the folk and empire events,
// pets, fishing, circuits, piles and bundles, minecarts on rails. The coverage test walks the registries
// against these tables (test/audio.test.mjs) and prints the table.
import { ITEMS, BLOCKS } from '../blocks.js';
import { UI_SCREENS } from '../registry.js';
import { familyOf } from './materials.js';
import { CATALOG_FOR_FLAG } from './catalog.js';
import { voiceOf, speak } from './voices.js';

// ---------------------------------------------------------------- items
// class -> { pickup: [sample, rate, gain] layered under the pop, use: play name when used/swung }
export const ITEM_CLASSES = {
  place: { pickup: null, use: 'place' }, eat: { pickup: ['ui_drop', 0.9, 0.6], use: 'eat' }, drink: { pickup: ['ui_glass', 1.1, 0.5], use: 'gulp' },
  equip: { pickup: ['cloth', 1, 0.6], use: 'equip' }, swing: { pickup: ['dig_metal', 1.4, 0.25], use: 'whoosh' }, bow: { pickup: ['creak', 1.3, 0.3], use: 'bow' },
  arrow: { pickup: ['chop', 1.4, 0.3], use: 'arrowhit' }, splash: { pickup: ['splash_small', 1.2, 0.4], use: 'splash' }, page: { pickup: ['book', 1.1, 0.5], use: 'page' },
  clink: { pickup: ['coins', 1.2, 0.4], use: 'coins' }, glass: { pickup: ['ui_glass', 1.2, 0.5], use: 'gulp' }, throw: { pickup: ['cloth', 1.2, 0.4], use: 'bow' },
  plant: { pickup: ['step_leaves', 1.3, 0.4], use: 'place' }, disc: { pickup: ['ui_tick', 0.8, 0.5], use: 'click' }, cloth: { pickup: ['cloth', 1.1, 0.5], use: 'equip' },
  bone: { pickup: ['dig_wood', 1.5, 0.35], use: 'click' }, dust: { pickup: ['step_sand', 1.4, 0.35], use: 'brush' }, pop: { pickup: null, use: 'click' },
};
const IC = [
  [/potion|flask|bottle|elixir|vial|tonic/, 'glass'], [/bucket/, 'splash'], [/crossbow|\bbow$|_bow$/, 'bow'], [/arrow|bolt/, 'arrow'],
  [/book|map|scroll|letter|paper|page|tome|journal|chart|tablet|note/, 'page'], [/disc/, 'disc'],
  [/coin|gem|ingot|nugget|shard|crystal|quartz|azurite|emerald|diamond|key|token|sigil|star|core|heart|eye|orb|scrap|plate|chain/, 'clink'],
  [/snowball|egg|pearl|bomb|throw|rocket|firework/, 'throw'], [/seed|sapling|bulb|spore|wart|cocoa|bean|pip|cutting/, 'plant'],
  [/string|leather|hide|wool|cloth|feather|silk|banner|bed|saddle|lead|name_tag|pennant|membrane|wing|cape|rag/, 'cloth'],
  [/bone|skull|horn|shell|scale|tooth|fang|claw|husk|bead/, 'bone'], [/dye|dust|powder|sugar|salt|flour|meal|ash|spice/, 'dust'],
  [/sword|axe|pickaxe|shovel|hoe|mace|spear|trident|dagger|hammer|scythe|fork|shears|brush|striker|rod|stick|staff|wand|tool|knife/, 'swing'],
];
export function itemClass(d) {
  if (!d) return 'pop';
  if (d.isBlock) return 'place';
  if (d.armor) return 'equip';
  const n = d.name || '';
  if (d.food) return /potion|milk|honey_bottle|bottle|stew|soup|juice|tea|broth|cider|ale|mead|wine/.test(n) ? 'drink' : 'eat';
  if (d.tool) return 'swing';
  for (const [re, c] of IC) if (re.test(n)) return c;
  return 'pop';
}
export const itemSound = (d) => ITEM_CLASSES[itemClass(d)];

// ---------------------------------------------------------------- UI screens
// screen key (block def.ui, UI_SCREENS) -> [open layers, close layers]
const CREAK = [['creak', 1.15, 1], ['latch', 1, 0.7, 0.05]], SHUT = [['door_close', 1.4, 1]];
export const SCREEN_SOUNDS = {
  chest: [CREAK, SHUT], rift_chest: [[['creak', 0.8, 1], ['ui_glass', 0.7, 0.3]], SHUT], pile: [[['cloth', 1, 1]], [['cloth', 0.85, 0.8]]],
  craft: [[['dig_wood', 1.2, 0.6], ['book', 1, 0.4]], [['dig_wood', 1, 0.5]]], crafter: [[['dig_wood', 1.2, 0.6]], [['dig_wood', 1, 0.5]]],
  kiln: [[['latch', 0.9, 1]], [['latch', 0.8, 0.8]]], blast_kiln: [[['latch', 0.8, 1], ['metal_gear', 0.8, 0.4]], [['latch', 0.7, 0.8]]], smoke_oven: [[['latch', 0.9, 1]], [['latch', 0.8, 0.8]]],
  brewing: [[['ui_glass', 1, 0.8], ['crystal', 1.3, 0.3]], [['ui_glass', 0.9, 0.6]]], smithing: [[['anvil', 1.2, 0.4]], [['metal_gear', 0.9, 0.5]]],
  anvil: [[['anvil', 1.1, 0.35]], [['metal_gear', 0.9, 0.5]]], grindstone: [[['step_gravel', 0.6, 0.8]], [['step_gravel', 0.55, 0.6]]], stonecutter: [[['step_gravel', 0.7, 0.8]], [['step_gravel', 0.6, 0.6]]],
  loom: [[['cloth', 1, 1]], [['cloth', 0.9, 0.8]]], cartography: [[['paper', 1, 1]], [['paper', 0.9, 0.8]]], composter: [[['step_leaves', 1, 1]], [['step_leaves', 0.9, 0.8]]],
  beacon: [[['ui_glass', 0.8, 1]], [['ui_glass', 0.7, 0.6]]], enchant: [[['book', 1, 1], ['ui_glass', 1.3, 0.2]], [['book', 0.9, 0.8]]], bell: [[], []],
  kitchen_pot: [[['metal_gear', 1, 0.8]], [['metal_gear', 0.9, 0.6]]], kitchen_stove: [[['latch', 0.9, 1], ['metal_gear', 1.1, 0.4]], [['latch', 0.8, 0.8]]],
  kitchen_plate: [[['cloth', 1, 0.8]], [['cloth', 0.9, 0.6]]], kitchen_board: [[['chop', 1, 1]], [['chop', 0.9, 0.7]]], kitchen_feast: [[['ui_confirm', 0.9, 0.8], ['metal_gear', 1.3, 0.3]], [['cloth', 0.9, 0.6]]],
  inventory: [[['cloth', 1.1, 0.6]], [['cloth', 0.95, 0.5]]],
};
// kitchen events (game.events.emit('kitchen', kind, [x,y,z])) -> game.audio.sfx names
export const KITCHEN_SOUNDS = { chop: 'chop', sizzle: 'fuse', stir: 'swim', simmer: 'bubble', pour: 'splash', serve: 'pop', plate: 'place', done: 'pop', burnt: 'fizz', crunch: 'eat', feast: 'ui_confirm', plant: 'place', compost: 'step_leaves' };
export const DEFAULT_SCREEN = [[['ui_tick', 1, 1]], [['ui_tick', 0.85, 0.8]]];
// water builder (ambientfx.js dive / surface): the sfx names it plays, mapped onto what exists today. Music/ambience
// builder: point these at real sounds when they land - dive = a heavy plunge (deep splash + a low thump, bubbles
// trailing off), surface = a breaking-surface gasp with dripping, bubble = one small bubble popping near the ear
// the water builder's three (src/ambientfx.js): a heavy plunge sized by the fall, the gasp breaking the surface with drips, one small pop by the ear (sfx.js)
export const WATER_SOUNDS = { dive: 'dive', surface: 'surface', bubble: 'bubble' };

// ---------------------------------------------------------------- events
// every game event and what it sounds like ('-' with a reason when it is the result of a sound already made)
export const EVENT_SOUNDS = {
  funeral_bell: '- the bell rings itself on touch (content/relics.js: low bell, heard far)',
  offering_bowl: '- the offering ritual plays its own chime or ghost whisper (systems/offerings.js)',
  offering: '- quiet: systems/offerings.js already chimes on an accepted offering and whispers on desecration',
  omen: '- systems/darkomens.js plays the dusk bell or witching hush directly',
  ward: '- quiet: visual wick-glint on skull candles and soul lanterns when minor undead hesitate (systems/wards.js)',
  riftTrap: '- the evil castle\'s rift trap plays its own dread ghost call where you land (src/systems/dreadtrap.js playGhost); the castle rooms\' dread is audio/mood.js evil_castle',
  pickup: 'pop + a layer by item class', craft: 'craft (book)', smelt: 'smelt clink (screen open)', mine: '- the break sound (brk)', kill: '- the death voice',
  eat: '- eat/burp at the source', chest: 'chest creak + latch', lore: 'lore bell', flag: 'by flag (FLAG_SOUNDS)', neighbor: 'place / door / beacon on and off',
  trade: 'villager yes + coins', anvil: 'anvil clang', xp: 'orb chime by size', hurt: 'hurt + combat duck', dealt: 'combat duck', death: 'death thud',
  fear: 'horror.js tells the game its moments (silence, scream, breath, steps, bones): the visual fear effects follow; the sound is the event itself', dread: 'horror.js fear level for the visual dread effects (the audio side is the hush, drone and heartbeat)',
  sleep: 'dawn birds', lightning: 'thunder by distance', explode: 'explosion near/far with reverb', bell: 'bell toll', grind: 'grindstone', note: 'note-block instrument',
  footfall: 'one footstep per leg', raid: 'raid horn / victory bells / defeat', folk: 'by folk event (FOLK_SOUNDS)', empire: 'by empire event', followers: 'oath: armour clink',
  kitchen: 'chop, sizzle, stir, simmer, pour, serve, burnt, crunch, feast by kind (KITCHEN_SOUNDS)', funnel: 'a hopper passes an item: a soft clunk (rate-limited per hopper)', pet: 'a pet passes: a low bell', fish: 'catch: splash + drop', vibration: 'a faint hush tick', homeClaimed: 'confirmation', pile: 'cloth thump',
  relic_claimed: 'the claim moment: the ritual already sounds (bell or whisper from claims.js, the place choir opens), the XP comes as orbs (orb chime by size)',
  mill: '- quiet: the millstone (src/works/index.js) grinds on its screen; the event carries no place, so no sound of its own',
  feast: '- quiet: the table already sounds (eat at feastUse, kitchen/install.js); the shared good shows as sparks on those who eat (kitchen/powers.js)',
  standing: 'pledge / unpledge / kingdom moments (audio/moments.js); the rest is heard in how people answer (folk voices, glyph motes; src/realm/standing.js)',
  realm: 'the living world near you (src/realm/signs.js plays its own: war drums and horns of a marching host, bells of a besieged town, hooves and cart wheels of caravans, a far choir for a lit beacon)',
  vanish: 'a long falling ghost sigh where it was (src/audio/ghost.js sigh, played by src/mobs/horror.js shunTick): a voidling with no dark to go to, a Nightfiend burning off at dawn, a ghost in the sun',
  creepy: 'hand: earth crack, stone grind, a low groan; ghost: a breathy whisper and moan; figure: breathing that stops when you look at it (ambientfx.js)',
};
export const FLAG_SOUNDS = {
  boss: 'boss_down', brewed: 'bubble', brushed: 'brush', crystals: 'crystal', cured: 'enchant', disc: 'click', enchanted: 'enchant', home: 'level', house: 'level',
  raidWon: 'victory', beacon: 'level', read: 'page', book_written: 'page', smithed: 'anvil', undying: 'level', visited: 'chapter', voidGate: 'gate', emberGate: 'gate',
  works_: '- a station reaching a new name (works_<kind>, src/works/index.js announce) already plays the tier moment (audio/moments.js)',
};
export const FOLK_SOUNDS = {
  settled: ['villager', 'yes'], founded: 'bell', built: 'hammer', revived: 'bell', stage: 'level', mill: 'mill', festival: 'cheer', haggle: 'coins',
  caravan: 'rail', caravanRoad: '-', caravanIn: 'rail', daughter: 'bell', left: 'door', job: ['villager', 'idle'], greet: ['villager', 'idle'], whisper: 'murmur, hushed (audio/folk.js whisper)',
};
export const EMPIRE_SOUNDS = { freed: 'victory', fallen: 'boss_down', corrupted: 'rumble' };
// every registered system and where its sounds come from
export const SYSTEM_SOUNDS = {
  sitewarm: '- silent: warms the structure-site cache round the player from the sites worker (src/sitescan.js)',
  memwatch: '- silent: samples the heap for reports (src/memwatch.js)',
  world_sim: 'the world simulation (src/realm): its signs play war drums, horns, bells, hooves (src/realm/signs.js); beacon sites call through audio/callers.js',
  claims: 'relic claims (src/systems/parity/claims.js): a bell when the ritual starts (a low bell when already claimed), a whisper at evil sites; the XP orbs and the claim moment use the existing orb and moments sounds',
  relics: 'bells for the mourning bell (low toll + bell_toll), a whisper for the eclipse lens and at relic places, a bright bell for pilgrim\'s ash',
  dark_omens: 'dusk bells for living hamlets, belfries and ruined settlements, witching-hush whispers and distant tolls (src/systems/darkomens.js)',
  offerings: 'warm bell chimes on accepted grave offerings and cold ghost whispers on desecration (src/systems/offerings.js)',
  wards: '- quiet: visual wick-glint on skull candles and soul lanterns when minor undead hesitate (src/systems/wards.js)',
  audio: 'this engine', provenance: '- it records where things came from; no sound of its own (the crafts and pickups it watches already sound)', dread: 'whisper behind you (ambience.whisper, creepy events -> horror.js), heartbeat and breath through audio.fear(kind, k) (horror.js), its p.dread and evilAt feed the fear meter; the evil mood beds come from mood.js', home_energy: '- state only (the home mood beds come from mood.js)', parity_haunt: 'whisper (a soul collected), shimmer_swell mood (haunted crafting), creepy event sounds and cave moods for the haunting', parity_souls: 'whisper (a soft ghost breath)', parity_remains: '- remains use block break/place and pickup', parity_quality: '- settings only', gleaner_music: 'its own tune (music package)', parity_ai_more: 'door_bang, mob voices', parity_combat: 'shield, hit, crit',
  inhabited: '- the inhabitants bring their own voices (villagers, towns: town.js) and the place beds (mood.js)', danger_scaling: '- it scales the mobs; their voices follow (voices.js), horror.js adds the sub growl and breath when fear is up', attraction: '- a lure is unheard until something comes (mob voices, footfalls)',
  parity_gamepad: '- input only', raider_doors: 'break, door_bang', spawns: '- mobs bring their voices',
  weather: 'rain/snow beds, thunder', fluids: 'splash, fizz, stream/falls beds', fire: 'ignite, fuse', villagers: 'town soundscape + folk events', raids: 'raid horn, panic, alarm',
  kitchen: 'screens (pot, stove, board, feast), eat/gulp', alchemy: 'brewing screen, bubble, glass', athanor: 'aura tones, bubble', aura: 'aura tones (magic/aura.js)',
  pets: 'pet voices (mob archetypes), pet event', vehicles: 'rail clacks and rolling, equip_leather/iron (saddles, armour)', glimmer: 'piston_in/out, note, vibration, click, hoppers (funnel)',
  ui: 'audio/moments.js: ui_click (buttons, tabs, sliders, title), ui_hover, ui_toggle (on/off), slot_pick / slot_place (by family), ui_open / ui_close, page, book_open, letter, toast, the title ambience', enchanting: 'enchant, book', books: 'page', bundles: 'bundle_in/out, sort', piles: 'pile', importer: '- offline', editor: 'click', empires: 'empire events, raids',
  'wp7.decor': 'doors, trapdoors, gates, jukebox, loom, banners', 'wp7.xporbs': 'xp orb chime', 'wp7.stats': '- statistics only', 'wp7.rules': 'subtitles for sounds',
  'flora.actions': 'plant place/break (plant, leaves families), shears', 'wp3.farming': 'till (dirt), plant, composter, bone meal pop', 'wp3.animals': 'animal voices (recorded where fitting), shear pop, milk splash',
  'wp3.fishing': 'cast (bow), bite and catch (splash)', mobworld: 'explosions (explode event)', wp5_hostile: 'hostile voices and steps', folk: 'villager hums, trades, bell',
  wp5_raiders: 'raider voices, raid horn', wp5_realm: 'realm mobs, Ember/Void ambience', underworld: 'underground sites: halls, forges, markets, catacombs, the Hush (g.underAmbience)',
  deep: '- the Deep (src/deep/living.js): its residents, hall folk and caravans bring their own voices and steps; g.deepAmbience is kept for the place beds',
  populate: '- spawning only', markers: '- map markers only', followers: 'oath clink, follower voices', individuals: 'voices pitched and steps weighted by size (e.ind)',
  thrown: 'bow and throw, arrow hits', blocks: 'anvil_break, block sounds', realm: 'realm ambience beds', navigate: 'page (maps, compasses)', fauna: 'animal voices and footfalls per leg',
  support: '- falling blocks use the place sound', build: 'place sounds', place: 'place sounds', wonders: 'shriek, unlock, fizz', brains: 'door_bang, mob voices', bestiary: 'page',
};
export const SOUNDS_FOR_PLAY = (name) => name;

// ---------------------------------------------------------------- wiring
export function attachCoverage(A, game) {
  const ev = game.events; if (!ev?.on) return;
  const sfx = (n, o = {}) => A.sfx(n, o);
  const at = (p) => Array.isArray(p) ? { x: p[0] + 0.5, y: p[1] + 1, z: p[2] + 0.5 } : p?.pos ? { x: p.pos.x, y: p.pos.y + 1, z: p.pos.z } : null;
  const setPos = (sid) => { const s = A.townSettlements?.()[sid]; return s?.bell ? at(s.bell) : null; };
  ev.on('pickup', (id) => { const c = ITEM_CLASSES[itemClass(ITEMS[id])]; if (c?.pickup && A.bank?.has(c.pickup[0])) { const v = A.voice(2, null, 0, 0.08, 'ui'); if (v) { A.bank.layers(v, [[c.pickup[0], c.pickup[1], c.pickup[2], 0.03]]); A.done(v); } } });
  ev.on('flag', (name) => { if (CATALOG_FOR_FLAG[name] && A.playCatalog?.(CATALOG_FOR_FLAG[name], { vol: 0.26 })) return; const n = FLAG_SOUNDS[name]; if (n && n[0] !== '-' && !/^(gate|boss_down)$/.test(n)) sfx(n === 'crystal' ? 'chapter' : n === 'bubble' ? 'swim' : n, {}); });
  ev.on('folk', (kind, a, b, c) => {
    const n = FOLK_SOUNDS[kind]; if (!n || n === '-') return;
    if (kind === 'whisper') { A.folk?.whisper?.(b); return; }   // b: the villager (a: its record)
    const pos = kind === 'haggle' ? at(b) : kind === 'mill' ? at(b) : kind === 'settled' || kind === 'job' ? at(a) : setPos(a);
    if (Array.isArray(n)) { const e = a?.e || a; if (e?.pos) A.mob(e.type || 'villager', n[1], A.dist(e.pos)); return; }
    if (kind === 'mill' && !b) return;
    if (pos && A.dist(pos) > 96) return;
    sfx(n, { pos });
  });
  ev.on('empire', (kind) => { const n = EMPIRE_SOUNDS[kind]; if (n === 'rumble') A.ambience?.layerShot?.({ sample: 'rumble', vol: 0.18, far: true, lp: 500 }); else if (n) sfx(n, {}); });
  ev.on('kitchen', (kind, p) => { const n = KITCHEN_SOUNDS[kind]; if (n) sfx(n === 'bubble' ? 'swim' : n, { pos: at(p) || undefined }); });
  ev.on('raid', (kind) => { if (kind === 'lost') sfx('death', {}); });
  ev.on('followers', () => sfx('equip_iron', {}));
  ev.on('pet', (kind) => { if (kind === 'passed') sfx('bell', { pitch: 0.6 }); });
  ev.on('fish', () => sfx('catch', {}));
  ev.on('vibration', (sx, sy, sz) => { if (Number.isFinite(sx)) sfx('hush', { pos: { x: sx + 0.5, y: sy + 0.5, z: sz + 0.5 } }); });
  ev.on('homeClaimed', () => { if (!A.playCatalog?.('heav_432', { vol: 0.26 })) sfx('level', {}); });
  const funnelAt = new Map();
  ev.on('funnel', (x, y, z) => {
    if (!Number.isFinite(x)) return;
    const k = x + ',' + y + ',' + z, t = A.now(); if (t - (funnelAt.get(k) || -9) < 0.35) return; funnelAt.set(k, t); if (funnelAt.size > 64) funnelAt.clear();
    const pos = { x: x + 0.5, y: y + 0.5, z: z + 0.5 }; if (A.dist(pos) > 16) return;
    A.sfx('funnel', { pos });
  });
  // the uncanny (ambientfx.js): rare, at night or in evil places
  ev.on('creepy', (o) => {
    if (!o || !Number.isFinite(o.x) || !A.ctx) return;
    const pos = { x: o.x, y: o.y + 0.5, z: o.z };
    if (o.kind === 'hand' && (o.soul || o.biome === 'ash_vale')) {       // the soul sand valley: wet grasping sand, a cry from the wail archetype
      A.ambience?.layerShot?.({ sample: 'step_gravel', vol: 0.1, rateMul: 0.4, burst: 5, gap: 0.2, dist: [0, 0.1], at: pos, lp: 900 });
      A.later(A.now() + 0.9, () => speak(A, voiceOf('cinder_imp', {}), 'idle', { pos, vol: 0.12, pitch: 0.6 }));
    } else if (o.kind === 'hand') {
      if (!A.playCatalog?.(['break_5', 'break_0'], { pos, vol: 0.22, prio: 1, maxD: 32, rate: 0.8 })) A.sfx('break', { pos });
      A.ambience?.layerShot?.({ sample: 'step_gravel', vol: 0.12, rateMul: 0.5, burst: 4, gap: 0.22, dist: [0, 0.1], at: pos });
      A.later(A.now() + 1.2, () => A.mob('mirewalker', 'idle', A.dist(pos)));          // the low groan as it reaches
      A.later(A.now() + 4.4, () => A.ambience?.layerShot?.({ sample: 'step_gravel', vol: 0.09, rateMul: 0.55, burst: 3, gap: 0.3, at: pos }));
    } else if (o.kind === 'ghost') ghostPass(A, o); else if (o.kind === 'figure') A.figureBreath?.(pos);
  });
  ev.on('pile', (r) => sfx('pile', { pos: r && Number.isFinite(r.x) ? { x: r.x + 0.5, y: r.y + 0.5, z: r.z + 0.5 } : null }));
  // screens: the packages' screens play on open; the classic ones (crafting, kiln, beacon, anvil, grindstone,
  // chests) are found from the block in front of you when a screen opens
  for (const k of Object.keys(UI_SCREENS)) {
    const f = UI_SCREENS[k]; if (!f || f.audioOpen || k === 'bell') continue;
    const w = function (...a) { A.screen = k; screenSound(A, k, 0); return f.apply(this, a); };
    w.audioOpen = true; w.audioWrapped = f.audioWrapped; UI_SCREENS[k] = w;
  }
}
// a ghost passes (Leif 2026-11-30, 144432: ghosts need creepier sounds; it was a whisper and the void mob's bright
// 'warp' call at 1.3x: goofy). Now: a cold breath drawn in close by your ear, then ONE long hollow exhale (the ghost
// recording slowed to a moan, always the same take: one ghost) that glides across in front of you along the wisp's
// path (ambientfx.js Wisp: from your right, through, to your left), a sourceless whisper at its middle, a sub swell
// you feel more than hear, and the arcana 'glow' whisper when its gate is open; all dark, slow, in the room
export function ghostPass(A, o) {
  if (!A?.ctx) return 0;
  const P = A.game?.player?.pos || { x: o.x, y: o.y, z: o.z }, yaw = A.game?.player?.yaw || 0, fx = -Math.sin(yaw), fz = -Math.cos(yaw);
  const y = (P.y ?? o.y) + 1.6, at = (u, fwd) => ({ x: P.x + fz * (10 - u) + fx * fwd, y, z: P.z - fx * (10 - u) + fz * fwd });   // u 0..20 along the path, fwd blocks ahead
  const t0 = A.now(); let n = 0;
  // the cold intake, close at the ear on the side it comes from
  const v0 = A.voice(0, at(6, 0.6), 16, 0.07, 'amb', { wet: 0.3 });
  if (v0) { A.noise(v0, v0.t, { type: 'bandpass', f: 420, to: 1500, q: 2.2, dur: 1.3, att: 1.0, buf: 'pink', g: 0.7, hold: true }); A.done(v0); n++; }
  // the exhale gliding across: three stations of the same take, overlapping
  [[0.7, 7, 0.05], [2.0, 10, 0.065], [3.3, 13, 0.045]].forEach(([dt, u, vol], k) => A.later(t0 + dt, () => {
    const v = A.voice(0, at(u, 4), 40, vol, 'amb', { wet: 0.35, air: true }); if (!v) return;
    if (!A.bank?.layers(v, [['mob_ghost', 0.5 - k * 0.03, 1]], { take: 1, lp: 1100 })) A.noise(v, v.t, { type: 'bandpass', f: 600, to: 380, q: 4, dur: 2.2, att: 0.5, buf: 'pink', am: [5, 0.5], g: 0.6, hold: true });
    A.done(v);
  }));
  A.later(t0 + 1.7, () => A.ambience?.whisper?.([at(10, 3).x - 0.5, y - 1, at(10, 3).z - 0.5]));
  const vs = A.voice(0, null, 0, 0.05, 'amb');
  if (vs) { A.osc(vs, vs.t + 0.4, { f: 46, to: 39, dur: 4.2, w: 'sine', att: 1.6, g: 0.5, env: 'hold' }); A.done(vs); n++; }
  A.later(t0 + 2.6, () => A.arcanaScape?.call?.('glow', 0.6));
  return n + 3;
}
export function screenSound(A, key, close) {
  const s = (SCREEN_SOUNDS[key] || DEFAULT_SCREEN)[close ? 1 : 0];
  if (!s?.length || !s.every(([n]) => A.bank?.has(n))) return;
  const v = A.voice(2, null, 0, 0.16, 'ui'); if (!v) return;
  A.bank.layers(v, s); A.done(v);
}
// per tick: screens closing (and classic screens opening), tool swings, minecarts on rails
export function watchCoverage(A, game) {
  const open = !!game.ui?.open;
  if (open && !A.uiWas && !A.screen) {
    let key = 'inventory';
    try { const t = game.target?.(); const d = t?.hit && BLOCKS[game.world.get(t.hit.x, t.hit.y, t.hit.z)]; if (d?.ui) key = d.ui; } catch {}
    if (key !== 'chest' && key !== 'bell') screenSound(A, key, 0);     // chests have their own creak (audio.js)
    A.screen = key;
  }
  if (!open && A.uiWas) { if (A.screen && A.screen !== 'chest' && A.screen !== 'bell') screenSound(A, A.screen, 1); A.screen = null; }
  A.uiWas = open;
  // a swing with a tool or weapon cuts the air
  const sw = game.swing || 0;
  if (sw > (A.swingWas || 0) && sw >= 5) { const h = game.player?.held?.(); if (h && itemClass(ITEMS[h.id]) === 'swing' && A.bank?.has('whoosh')) { const v = A.voice(1, null, 0, 0.05); if (v) { A.bank.layers(v, [['whoosh', 1.3 + Math.random() * 0.2, 1]], { lp: 5000 }); A.done(v); } } }
  A.swingWas = sw;
  // evil lands (ambientfx.js env.evil): demon embers crackle close, a chant far off
  const evil = game.ambientFx?.env?.evil || 0;
  if (evil > 0.35 && A.ambience) {
    const dt = 0.05;
    if (Math.random() < dt * 0.5 * evil) { const e = A.ambience.env, q = [Math.floor(e.x + (Math.random() - 0.5) * 10), Math.floor(e.y), Math.floor(e.z + (Math.random() - 0.5) * 10)]; A.ambience.crackle(q, 0.5); }
    if (Math.random() < dt * 0.012 * evil) A.ambience.layerShot({ sample: 'town_crowd', vol: 0.07, rateMul: 0.55, lp: 500, far: true, dist: [40, 70] });
  }
  // carts on rails: clacks over the joints, faster with speed; the rolling now and then
  const VEH = A.VEH; if (!VEH) return;
  for (const v of VEH) {
    if (v.kind !== 'cart' || !v.pos || (v.dim | 0) !== (game.world?.dim | 0)) continue;
    const sp = Math.abs(v.speed ?? Math.hypot(v.vel?.x || 0, v.vel?.z || 0)); if (sp < 0.03) continue;
    const pos = { x: v.pos.x, y: v.pos.y + 0.4, z: v.pos.z }; if (A.dist(pos) > 28) continue;
    v._clack = (v._clack || 0) + sp;
    if (v._clack > 1.6) { v._clack = 0; if (A.bank?.has('dig_metal')) { const vo = A.voice(0, pos, 28, 0.08 + Math.min(0.1, sp * 0.15)); if (vo) { A.bank.layers(vo, [['dig_metal', 0.7 + Math.min(0.5, sp), 0.8], ['dig_metal', 0.75 + Math.min(0.5, sp), 0.6, 0.07]], { lp: 3500 }); A.done(vo); } } }
    if (!v._roll || A.now() > v._roll) { v._roll = A.now() + 3.6; A.sfx('rail', { pos }); }
  }
}
// every block family has a sound (re-exported for the coverage table)
export const blockFamily = (d) => familyOf(d);
