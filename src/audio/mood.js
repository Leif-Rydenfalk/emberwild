// Cave mood: Emberwild's own uneasy sounds of the dark (all original, rendered by the Aetherplant synth,
// core/src/synth.rs, through its sfx / voice / material / weather renderers; no recordings, nothing copied).
// A mood meter rises while the cells around you are dark and enclosed (block and sky light low), falls in light
// and drains fast in a lit home; when it fills, one sound plays at a dark air cell nearby, through the room's
// own reverb (the acoustics probe picks Deep Stone Cavern / Grand Cathedral), and the meter resets.
// The set leans by depth (deeper is stranger), by realm (the Ember Realm hotter, the Void airy) and by the
// underworld site you are in. Pure parts (moodStep, moodPick, renderMood) are tested.
import * as core from '../core/core.js';
import { asyncRenders, requestRender } from './render.js';
const PENDING = Symbol('rendering');
import { renderSfxBuffer, renderVoiceBuffer, renderBirdBuffer } from './aetherplant.js';
import { BY_ID, catalogBuffer } from './catalog.js';
import { arcanaBuffer, arcanaGate } from './arcana.js';

// recipe parts: { r: renderer, ...params, rate, at, g } mixed into one buffer
const sfx = (kind, pitch, dur, res, grit, bright, o = {}) => ({ r: 'sfx', kind, pitch, dur, res, grit, bright, ...o });
const voice = (preset, midi, dur, o = {}) => ({ r: 'voice', preset, midi, dur, ...o });
const mat = (m, act, o = {}) => ({ r: 'mat', m, act, ...o });
const wx = (kind, dur, intensity, bright, o = {}) => ({ r: 'weather', kind, dur, intensity, bright, ...o });
const bird = (species, o = {}) => ({ r: 'bird', species, ...o });
const drum = (kind, o = {}) => ({ r: 'drum', kind, ...o });
const smp = (name, o = {}) => ({ r: 'sample', name, ...o });
const arc = (name, o = {}) => ({ r: 'arcana', name, g: 0.1, ...o });   // peak-1 buffers: brought down to the mood family's level         // a magic-place sound (audio/arcana.js: reverb and tape baked in)            // a recorded CC0 sample from the bank
const many = (p, n, gap) => Array.from({ length: n }, (_, k) => ({ ...p, at: (p.at || 0) + k * gap * (0.85 + ((k * 7) % 5) * 0.07), g: (p.g ?? 1) * (1 - k * 0.06) }));
export const MOOD_SOUNDS = {
  stone_groan:   { name: 'Distant groaning stone', parts: [mat(1, 2, { rate: 0.32 }), sfx(0, 0.35, 2.4, 0.6, 0.7, 0.18, { at: 0.2, g: 0.6 })], lp: 700 },
  stone_settle:  { name: 'Stone settling far off', parts: [sfx(0, 0.42, 1.8, 0.55, 0.8, 0.22)], lp: 900 },
  breath:        { name: 'A breath in the dark', parts: [wx(0, 2.6, 0.35, 0.22, { rate: 0.7 })], lp: 1100, env: 'breath' },
  breath_deep:   { name: 'A slow deep breath', parts: [wx(0, 3.4, 0.4, 0.15, { rate: 0.55 })], lp: 800, env: 'breath' },
  drone_swell:   { name: 'Low detuned drone swell', parts: [voice('cathedralOrgan', 38, 5.5), voice('cathedralOrgan', 38.35, 5.5, { g: 0.8 })], lp: 1400, env: 'swell' },
  drone_under:   { name: 'A drone from beneath', parts: [voice('voidCrystal', 33, 6, { rate: 0.9 })], lp: 900, env: 'swell' },
  scrape:        { name: 'A far metallic scrape', parts: [sfx(3, 0.35, 1.8, 0.9, 0.8, 0.55, { rate: 0.6 })], lp: 2600 },
  scrape_drag:   { name: 'Something dragged on iron', parts: [mat(11, 1, { rate: 0.4 }), mat(11, 1, { rate: 0.36, at: 0.5, g: 0.7 })], lp: 2200 },
  drip_hall:     { name: 'A drip in a vast hall', parts: [sfx(9, 1.9, 0.4, 0.9, 0.05, 0.7)], lp: 6000 },
  drip_pair:     { name: 'Two drips, far apart', parts: [sfx(9, 1.6, 0.4, 0.9, 0.05, 0.65), sfx(9, 1.75, 0.4, 0.9, 0.05, 0.6, { at: 1.3, g: 0.7 })], lp: 6000 },
  whisper:       { name: 'A whisper-like breath of voices', parts: [voice('celestialChoir', 64, 2.6, { rate: 0.5 })], lp: 1800, env: 'breath' },
  whisper_close: { name: 'A whisper nearer than it should be', parts: [voice('celestialChoir', 69, 1.8, { rate: 0.45 }), wx(1, 1.8, 0.3, 0.8, { g: 0.4 })], lp: 2200, env: 'breath' },
  rumble:        { name: 'A distant rumble', parts: [sfx(6, 0.35, 3.5, 0.8, 0.5, 0.15)], lp: 400 },
  rumble_deep:   { name: 'The deep shifting', parts: [wx(3, 4, 0.5, 0.1, { rate: 0.6 })], lp: 300 },
  timber_creak:  { name: 'A creak of old timber', parts: [sfx(1, 0.4, 1.4, 0.8, 0.6, 0.3)], lp: 1800 },
  timber_strain: { name: 'Beams straining', parts: [mat(2, 3, { rate: 0.3 }), sfx(1, 0.33, 1.6, 0.85, 0.55, 0.25, { at: 0.4, g: 0.7 })], lp: 1500 },
  tunnel_wind:   { name: 'A hollow wind tone through a tunnel', parts: [wx(0, 4, 0.6, 0.4, { rate: 0.6 }), voice('forestFlute', 45, 4, { rate: 0.8, g: 0.35 })], lp: 900, env: 'swell' },
  choir_moan:    { name: 'A low choir-like moan', parts: [voice('celestialChoir', 48, 5, { rate: 0.85 })], lp: 1200, env: 'swell' },
  choir_deep:    { name: 'Voices under the stone', parts: [voice('celestialChoir', 41, 5.5, { rate: 0.94 }), voice('celestialChoir', 48.2, 5.5, { rate: 0.94, g: 0.7 })], lp: 900, env: 'swell' },
  knock:         { name: 'A sudden faint knock', parts: [mat(2, 0, { rate: 0.55 })], lp: 2400 },
  knock_stone:   { name: 'Stone knocked on stone', parts: [mat(0, 1, { rate: 0.5 }), mat(0, 1, { rate: 0.52, at: 0.35, g: 0.8 })], lp: 2000 },
  bell_far:      { name: 'A bell too deep to be a bell', parts: [sfx(3, 0.3, 3, 0.97, 0.05, 0.3)], lp: 1500 },
  strange_glow:  { name: 'A whisper with no source', parts: [arc('glow')] },   // arcana.js (was a bright enchant shimmer)
  ember_breath:  { name: 'The hot breath of the Ember Realm', parts: [wx(7, 3, 0.6, 0.3, { rate: 0.7 }), sfx(6, 0.4, 3, 0.7, 0.6, 0.2, { g: 0.5 })], lp: 1200 },
  void_air:      { name: 'Thin air of the Void', parts: [wx(0, 4, 0.3, 0.9, { rate: 1.4 }), voice('voidCrystal', 71, 4, { g: 0.4 })], lp: 5000, env: 'swell', fx: 'smear' },
  void_smear:    { name: 'Light stretched thin', parts: [voice('voidCrystal', 64, 4, { rate: 0.8 })], lp: 4000, env: 'swell', fx: 'smear' },
  // forests: damp, close
  trunk_creak:   { name: 'A trunk creaking in the wind', parts: [sfx(1, 0.45, 1.6, 0.85, 0.5, 0.35)], lp: 2400, fx: 'damp' },
  woodpecker:    { name: 'A woodpecker far off', parts: many(mat(2, 0, { rate: 1.5 }), 9, 0.07), lp: 3500, fx: 'damp' },
  branch_fall:   { name: 'A branch falling', parts: [mat(2, 2, { rate: 0.7 }), mat(13, 2, { at: 0.08, g: 0.7 }), mat(13, 0, { at: 0.5, g: 0.5 })], lp: 3000, fx: 'damp' },
  needle_wind:   { name: 'Wind through the needles', parts: [wx(1, 4, 0.5, 0.65, { rate: 0.9 })], lp: 5000, env: 'swell', fx: 'damp' },
  undergrowth:   { name: 'Something moving in the undergrowth', parts: many(mat(13, 0, { rate: 0.8 }), 4, 0.35), lp: 3000, fx: 'damp' },
  forest_bird:   { name: 'A bird deep in the wood', parts: [bird('thrush')], lp: 6000, fx: 'damp' },
  // plains and meadows: open
  grass_wave:    { name: 'Wind running over the grass', parts: [wx(1, 5, 0.45, 0.5, { rate: 0.8 })], lp: 5000, env: 'swell' },
  bell_distant:  { name: 'A bell, very far', parts: [sfx(3, 0.7, 3, 0.95, 0.05, 0.4)], lp: 1800, fx: 'echo' },
  lark:          { name: 'A lark high up', parts: [bird('skylark')], lp: 8000 },
  gust:          { name: 'A gust', parts: [wx(0, 3, 0.6, 0.45)], lp: 4000, env: 'swell' },
  // peaks: long echoes off rock
  rock_howl:     { name: 'Wind howling through rock', parts: [wx(0, 5, 0.8, 0.5, { rate: 0.7 })], lp: 3000, env: 'swell', fx: 'longecho' },
  rockfall:      { name: 'Rocks falling, echoing', parts: many(mat(0, 2, { rate: 0.8 }), 5, 0.22), lp: 3000, fx: 'longecho' },
  eagle:         { name: 'A great bird crying', parts: [bird('seagull', { rate: 0.7 })], lp: 5000, fx: 'longecho' },
  // desert
  sand_hiss:     { name: 'Sand hissing over sand', parts: [wx(1, 4, 0.4, 0.9, { rate: 1.3 })], lp: 6000, env: 'swell' },
  heat_drone:    { name: 'The drone of the heat', parts: [voice('voidCrystal', 45, 5, { rate: 1 })], lp: 1500, env: 'swell' },
  dune_boom:     { name: 'A dune booming', parts: [sfx(6, 0.3, 4, 0.8, 0.3, 0.1)], lp: 400, env: 'swell' },
  // shore
  gull:          { name: 'A gull', parts: [bird('seagull')], lp: 7000, fx: 'slap' },
  buoy_bell:     { name: 'A bell rocking on the water', parts: [sfx(3, 0.9, 3, 0.95, 0.05, 0.5), sfx(3, 0.9, 3, 0.95, 0.05, 0.5, { at: 1.6, g: 0.6 })], lp: 3000 },
  deep_moan:     { name: 'Something vast moaning far out', parts: [voice('celestialChoir', 36, 5, { rate: 0.5 })], lp: 700, env: 'swell' },
  cliff_wave:    { name: 'A wave breaking against cliffs', parts: [smp('water_surf', { rate: 0.95 })], lp: 5000, fx: 'slap', env: 'swell' },
  // swamp
  bog_bubble:    { name: 'Bubbles rising from the mud', parts: many(sfx(9, 0.6, 0.4, 0.8, 0.1, 0.4), 4, 0.25), lp: 2000 },
  croak:         { name: 'A deep croak', parts: many(mat(15, 0, { rate: 0.5 }), 3, 0.2), lp: 1800 },
  heavy_splash:  { name: 'Something heavy into the water', parts: [smp('water_splash', { rate: 0.7 })], lp: 3000 },
  swamp_insects: { name: 'Insects over still water', parts: [wx(9, 4, 0.5, 0.6)], lp: 7000, env: 'swell' },
  // snow
  ice_creak:     { name: 'Ice creaking', parts: [mat(9, 3, { rate: 0.4 }), mat(9, 1, { rate: 0.35, at: 0.6, g: 0.7 })], lp: 4000, fx: 'echo' },
  crystal_wind:  { name: 'A crystalline wind', parts: [wx(0, 4, 0.4, 0.6, { rate: 1.0 }), sfx(2, 1.1, 2, 0.95, 0.05, 0.6, { g: 0.25 })], lp: 4500, env: 'swell' },
  wolf_far:      { name: 'A wolf, far, echoing', parts: [smp('wolf')], lp: 2500, fx: 'longecho' },
  // jungle
  canopy_call:   { name: 'A call from the canopy', parts: [arc('sprite')] },   // arcana.js: a far hollow call (was the 3.4 kHz Glimmerwood Sprite)
  canopy_drip:   { name: 'Rain dripping through layers of leaves', parts: many(sfx(9, 1.8, 0.4, 0.8, 0.05, 0.7), 7, 0.18), lp: 6000, fx: 'damp' },
  // rivers
  current:       { name: 'The current turning', parts: [smp('water_river', { rate: 0.9 })], lp: 3000, env: 'swell' },
  stones_knock:  { name: 'Stones knocking under water', parts: many(mat(0, 0, { rate: 0.7 }), 3, 0.3), lp: 900 },
  // towns
  dog_far:       { name: 'A dog far off', parts: [smp('town_dog')], lp: 2500, fx: 'echo' },
  door_close:    { name: 'A door closing somewhere', parts: [smp('door_close')], lp: 2500 },
  cart_far:      { name: 'A cart passing far away', parts: [smp('town_trot')], lp: 2000 },
  // castles and halls
  steps_far:     { name: 'Footsteps far away in a hall', parts: many(smp('step_stone'), 5, 0.55), lp: 2500, fx: 'slap' },
  banner:        { name: 'A banner flapping', parts: [wx(1, 2, 0.5, 0.35, { rate: 1.6 })], lp: 4000 },
  voice_far:     { name: 'A voice echoing far away', parts: [voice('celestialChoir', 52, 2, { rate: 0.7 })], lp: 1600, fx: 'longecho', env: 'breath' },
  // ruins
  broken_wind:   { name: 'Wind through broken walls', parts: [wx(0, 4, 0.5, 0.5, { rate: 0.8 })], lp: 2500, env: 'swell' },
  // evil lands
  rev_choir:     { name: 'A choir sung backwards', parts: [voice('celestialChoir', 47, 4, { rate: 0.8, rev: true })], lp: 1800, env: 'swell' },
  war_drums:     { name: 'Drums, far off', parts: many(drum(6), 6, 0.45), lp: 600, fx: 'echo' },
  // magic places: shimmer
  glass_harmonics: { name: 'Glass harmonics', parts: [arc('glass')] },   // arcana.js: bowed glass in the dark, low
  shimmer_swell: { name: 'A swell that will not resolve', parts: [arc('swell')] },   // arcana.js (was a C4 celesta)
  // cave life (big caves)
  bat_colony:    { name: 'Bats chittering, wings rushing', parts: [...many(sfx(11, 2.2, 0.08, 0.3, 0.4, 0.9), 8, 0.09), wx(0, 1.4, 0.4, 0.6, { rate: 1.8, at: 0.4, g: 0.6 })], lp: 7000 },
  crawler_click: { name: 'Clicking in the dark', parts: many(mat(0, 0, { rate: 2.2 }), 6, 0.07), lp: 5000 },
  pool_plop:     { name: 'A plop in a pool', parts: [smp('water_step', { rate: 0.8 })], lp: 3000 },
  big_shift:     { name: 'Something large shifting far off', parts: [sfx(0, 0.25, 3, 0.7, 0.6, 0.12)], lp: 500, env: 'swell' },
  leaf_creak:    { name: 'A great leaf creaking', parts: [sfx(1, 0.8, 1.2, 0.8, 0.4, 0.4)], lp: 3500 },
  moss_drip:     { name: 'Moss dripping', parts: many(sfx(9, 1.5, 0.35, 0.85, 0.05, 0.6), 3, 0.6), lp: 5000 },
  spore_puff:    { name: 'A spore puff', parts: [wx(1, 0.8, 0.3, 0.4, { rate: 1.4 })], lp: 3000, env: 'breath' },
  roots_groan:   { name: 'Roots groaning', parts: [mat(2, 3, { rate: 0.35 }), sfx(1, 0.3, 2, 0.8, 0.6, 0.2, { at: 0.3, g: 0.6 })], lp: 1200 },
  // the evil within
  dead_choir:    { name: 'A distant choir of the dead', parts: [voice('celestialChoir', 41, 6, { rate: 0.7 }), voice('celestialChoir', 46, 6, { rate: 0.7, g: 0.6 })], lp: 700, env: 'swell' },
  not_your_breath: { name: 'Breathing that is not yours', parts: [wx(0, 3, 0.45, 0.2, { rate: 0.6 })], lp: 900, env: 'breath' },
  bones:         { name: 'Bones rattling', parts: many(mat(0, 0, { rate: 1.8 }), 7, 0.05), lp: 3000 },
  chains:        { name: 'Chains', parts: [smp('town_well', { rate: 0.8 })], lp: 2500 },
  long_moan:     { name: 'A long low moan from below', parts: [voice('cathedralOrgan', 31, 7, { rate: 0.9 })], lp: 500, env: 'swell' },
  death_knell:   { name: 'A death-knell muffled through rock', parts: [sfx(3, 0.35, 3.5, 0.97, 0.05, 0.25), sfx(3, 0.35, 3.5, 0.97, 0.05, 0.25, { at: 2.6, g: 0.8 })], lp: 400 },
  other_heart:   { name: 'A heartbeat that is not yours', parts: [...many(drum(0, { rate: 0.6 }), 4, 0.9)], lp: 300 },
};
export const MOOD_IDS = Object.keys(MOOD_SOUNDS);
export const CAVE_IDS = ['stone_groan', 'stone_settle', 'breath', 'breath_deep', 'drone_swell', 'drone_under', 'scrape', 'scrape_drag', 'drip_hall', 'drip_pair', 'whisper', 'whisper_close', 'rumble', 'rumble_deep', 'timber_creak', 'timber_strain', 'tunnel_wind', 'choir_moan', 'choir_deep', 'knock', 'knock_stone', 'bell_far', 'strange_glow', 'ember_breath', 'void_air'];
// sets by place: the ordinary dark, deeper layers, realms and underworld sites
const BASE = ['stone_groan', 'stone_settle', 'breath', 'drip_hall', 'drip_pair', 'rumble', 'timber_creak', 'tunnel_wind', 'knock', 'knock_stone', 'scrape', 'whisper'];
const DEEP = ['breath_deep', 'drone_swell', 'drone_under', 'choir_moan', 'choir_deep', 'bell_far', 'strange_glow', 'whisper_close', 'rumble_deep', 'scrape_drag', 'stone_groan'];
export const MOOD_SETS = {
  surface: BASE, deep: [...BASE.slice(0, 6), ...DEEP], abyss: DEEP,
  ember: ['ember_breath', 'stone_groan', 'rumble', 'rumble_deep', 'scrape', 'knock_stone', 'drone_under'],
  void: ['void_air', 'tunnel_wind', 'choir_moan', 'drone_under', 'strange_glow', 'whisper'],
  hall: ['drip_hall', 'drip_pair', 'choir_moan', 'choir_deep', 'bell_far', 'whisper'], echo: ['drip_hall', 'knock_stone', 'choir_moan', 'bell_far'],
  chant: ['choir_moan', 'choir_deep', 'whisper', 'whisper_close'], tomb: ['timber_creak', 'timber_strain', 'breath', 'breath_deep', 'whisper_close'],
  skitter: ['knock', 'knock_stone', 'scrape_drag', 'timber_creak'], silence: ['breath_deep', 'drone_under', 'whisper_close', 'strange_glow'],
  forge: ['scrape', 'scrape_drag', 'knock_stone', 'rumble'], water: ['drip_hall', 'drip_pair', 'tunnel_wind'], drip: ['drip_hall', 'drip_pair', 'stone_settle'],
  village: ['timber_creak', 'knock', 'drip_hall'], wind: ['tunnel_wind', 'breath', 'void_air'],
};
// the open world: one set per place (each sound has seeded takes, so a set of 4-7 recipes gives 16-24 variants)
export const PLACE_SETS = {
  forest: ['trunk_creak', 'woodpecker', 'branch_fall', 'needle_wind', 'undergrowth', 'forest_bird'],
  plains: ['grass_wave', 'bell_distant', 'lark', 'gust'], peaks: ['rock_howl', 'rockfall', 'eagle', 'gust'],
  desert: ['sand_hiss', 'heat_drone', 'dune_boom', 'gust'], shore: ['gull', 'buoy_bell', 'deep_moan', 'cliff_wave'],
  swamp: ['bog_bubble', 'croak', 'heavy_splash', 'swamp_insects'], snow: ['ice_creak', 'crystal_wind', 'wolf_far', 'gust'],
  jungle: ['canopy_call', 'canopy_drip', 'forest_bird', 'undergrowth'], river: ['current', 'stones_knock', 'forest_bird'],
  town: ['dog_far', 'door_close', 'cart_far', 'bell_distant'], castle: ['steps_far', 'banner', 'voice_far', 'door_close'],
  ruins: ['broken_wind', 'stone_settle', 'timber_creak', 'whisper'], evil: ['whisper', 'rev_choir', 'war_drums', 'breath_deep', 'stone_groan'],
  magic: ['shimmer_swell', 'choir_moan', 'strange_glow', 'whisper', 'glass_harmonics'],   // the arcana family (audio/arcana.js): low, unresolved; glass is low now
  temple: ['voice_far', 'choir_moan', 'bell_distant', 'steps_far', 'shimmer_swell'],
  ember: ['ember_breath', 'rumble', 'scrape', 'knock_stone', 'drone_under'], void: ['void_air', 'void_smear', 'choir_moan', 'strange_glow'],
  // the Ember Realm's own biomes (ambience env.embBiome): the ash vale breathes and tolls, the glimmerwood whispers and
  // creaks, the cinder wastes drum and roar, the bastions ring with far anvils
  ember_ash: ['ember_breath', 'other_heart', 'death_knell', 'long_moan', 'drone_under'], ember_glimmer: ['whisper', 'leaf_creak', 'strange_glow', 'spore_puff', 'roots_groan'],
  ember_cinder: ['war_drums', 'rumble_deep', 'ember_breath', 'heat_drone', 'dune_boom'], ember_bastion: ['scrape', 'chains', 'knock_stone', 'war_drums', 'bell_far'],
  // caves by depth (placeOf: cave_shallow near the surface, cave_deep, abyss at the bottom): wider, stranger, then near silence
  cave_shallow: ['drip_hall', 'bat_colony', 'moss_drip', 'stone_settle', 'knock_stone'], cave_deep: ['drip_pair', 'big_shift', 'crawler_click', 'rumble', 'tunnel_wind', 'choir_moan'],
  abyss: ['drone_under', 'breath_deep', 'other_heart', 'whisper_close', 'dead_choir'],
  holy: ['shimmer_swell', 'choir_deep', 'bell_distant', 'glass_harmonics', 'voice_far'],
  // an evil castle's rooms (Leif 2026-11-30, 143705: dread, evil, death and darkness): chains, a knell, breath that
  // is not yours, a dead choir, stone groaning; sparse (the place meter) with the room one-shots (MoodScape.rooms)
  evil_castle: ['chains', 'death_knell', 'not_your_breath', 'dead_choir', 'stone_groan', 'long_moan', 'whisper_close'],
};
// each place's evolving synth bed (Aetherplant weather kinds: 0 wind, 1 forest breeze, 4 river, 5 waves, 7 lava, 8 cave air, 9 crickets)
export const PLACE_BED = {
  forest: { kind: 1, i: 0.5, b: 0.4, level: 0.016, f: 5000 }, plains: { kind: 1, i: 0.4, b: 0.55, level: 0.013, f: 5000 }, peaks: { kind: 0, i: 0.8, b: 0.5, level: 0.02, f: 4500 },
  desert: { kind: 0, i: 0.5, b: 0.6, level: 0.014, f: 5000 }, shore: { kind: 5, i: 0.5, b: 0.4, level: 0.012, f: 4000 }, swamp: { kind: 9, i: 0.5, b: 0.5, level: 0.012, f: 5000 },
  snow: { kind: 0, i: 0.45, b: 0.6, level: 0.014, f: 5000 }, jungle: { kind: 9, i: 0.7, b: 0.7, level: 0.014, f: 5000 }, river: { kind: 4, i: 0.4, b: 0.4, level: 0.01, f: 3500 },
  town: { kind: 1, i: 0.3, b: 0.4, level: 0.008, f: 4000 }, castle: { kind: 0, i: 0.5, b: 0.3, level: 0.014, f: 2500 }, ruins: { kind: 0, i: 0.5, b: 0.45, level: 0.016, f: 3000 },
  evil: { kind: 8, i: 0.6, b: 0.25, level: 0.018, f: 1500 }, evil_castle: { kind: 8, i: 0.55, b: 0.15, level: 0.016, f: 1000 }, magic: { kind: 1, i: 0.3, b: 0.6, level: 0.01, f: 5000 }, temple: { kind: 8, i: 0.35, b: 0.5, level: 0.012, f: 3000 },
  ember: { kind: 7, i: 0.6, b: 0.3, level: 0.016, f: 2500 }, void: { kind: 0, i: 0.35, b: 0.6, level: 0.016, f: 5000 },
  ember_ash: { kind: 7, i: 0.4, b: 0.2, level: 0.014, f: 1500 }, ember_glimmer: { kind: 1, i: 0.4, b: 0.5, level: 0.012, f: 4000 }, ember_cinder: { kind: 7, i: 0.8, b: 0.4, level: 0.02, f: 2500 }, ember_bastion: { kind: 8, i: 0.5, b: 0.3, level: 0.014, f: 2000 },
  cave_shallow: { kind: 8, i: 0.4, b: 0.6, level: 0.012, f: 4000 }, cave_deep: { kind: 8, i: 0.6, b: 0.35, level: 0.014, f: 2500 }, abyss: { kind: 8, i: 0.5, b: 0.15, level: 0.012, f: 900 }, holy: { kind: 5, i: 0.2, b: 0.7, level: 0.01, f: 6000 },
};
export const LIFE_SET = ['bat_colony', 'crawler_click', 'pool_plop', 'big_shift', 'leaf_creak', 'moss_drip', 'spore_puff', 'roots_groan'];
export const DREAD_SET = ['dead_choir', 'not_your_breath', 'bones', 'chains', 'long_moan', 'death_knell', 'other_heart', 'choir_deep'];
// the open-world place from the ambience's view of where you are
// a surface structure's kind (gen.st sites) -> its place
export function structurePlace(kind = '') {
  if (/^(castle|citadel|tower|manor|estate|siege_camp|empire_outpost|lighthouse)$/.test(kind)) return 'castle';
  if (/^(black_spire|thorn_crown|hollow_god_shrine|god_bones)$/.test(kind)) return 'evil';   // relic places of the Hunger (structgen/relics.js)
  if (/ruin|ruined_gate|burned_farmstead|battlefield|plague_pit|shipwreck|colossus|chasm|crag/.test(kind)) return 'ruins';
  if (/belfry|ossuary|pilgrim/.test(kind)) return 'temple';
  if (/shrine|sanctum|temple|waystone/.test(kind)) return 'temple';
  if (/^(settlement|town|city|homestead|fishing_hut|waystation|hermit_hut)$/.test(kind)) return 'town';
  return null;
}
export function placeOf(env = {}, fx = {}, town = 0, site = null, surface = null) {
  if (env.dim === 1) { const eb = env.embBiome || ''; return /ash/.test(eb) ? 'ember_ash' : /glimmer|emberwood/.test(eb) ? 'ember_glimmer' : /cinder/.test(eb) ? 'ember_cinder' : /bastion|fort/.test(eb) ? 'ember_bastion' : 'ember'; }
  if (env.dim === 2) return 'void';
  if (surface && (surface.dark || /^(dark_castle|black_castle|evil_castle)$/.test(surface.kind || surface.type || ''))) return 'evil_castle';   // structgen dark: true; before the caves (its stone rooms read as a cave)
  // caves by depth, when not in a planned site (those have their own sets by tag) and not on the surface
  if (!site && (env.cave || 0) > 0.3) { const depth = (env.h ?? 64) - (env.y ?? 64); return (env.deep || 0) > 0.15 || depth > 70 ? 'abyss' : depth > 30 ? 'cave_deep' : 'cave_shallow'; }
  if ((fx.holy || 0) > 0.35) return 'holy';
  const sp = surface && structurePlace(surface.kind || surface.type); if (sp && sp !== 'town') return sp;
  if (sp === 'town') town = Math.max(town, 0.5);
  if ((fx.evil || 0) > 0.35) return 'evil'; if ((fx.magic || 0) > 0.35) return 'magic';
  if (site?.kind && /castle|keep|hall|fort/.test(site.kind)) return 'castle'; if (site?.kind && /ruin/.test(site.kind)) return 'ruins';
  if (town > 0.2) return 'town';
  const b = env.biome || '';
  if (/peak|mountain|alp|stony/.test(b) || (env.y ?? 64) > 190) return 'peaks';
  if (env.coast > 0.4 || /beach|ocean|shore/.test(b)) return 'shore';
  if (/swamp|marsh|bog|mangrove/.test(b)) return 'swamp'; if (/desert|badlands|dune|mesa/.test(b)) return 'desert';
  if (/snow|tundra|frozen|ice|taiga/.test(b)) return 'snow'; if (/jungle|rainforest/.test(b)) return 'jungle';
  if (env.river > 0.3 || /river/.test(b)) return 'river';
  if (/forest|wood|grove|elder|gloam|veil|canopy/.test(b)) return 'forest';
  return 'plains';
}
// which set: realm, site, depth (y below the surface)
export function moodSet({ dim = 0, site = null, depth = 0 } = {}) {
  if (dim === 1) return 'ember';
  if (dim === 2) return 'void';
  if (site?.tag && MOOD_SETS[site.tag]) return site.tag;
  return depth > 70 ? 'abyss' : depth > 30 ? 'deep' : 'surface';
}
export function moodPick(setName, rnd = Math.random) { const l = MOOD_SETS[setName] || BASE; return l[Math.floor(rnd() * l.length) % l.length]; }

// the meter: one sampled cell a tick. dark + enclosed fills it (about a minute and a half of real darkness),
// light lowers it, a lit home drains it; returns { mood, fire }
export const MOOD = { RISE: 0.0007, FALL: 0.003, HOME: 0.02, DARK: 3 };
export function moodStep(mood, s) {
  if (s.home) return { mood: Math.max(0, mood - MOOD.HOME), fire: false };
  if (!s.air) return { mood, fire: false };
  if (s.light <= MOOD.DARK) mood += MOOD.RISE * (0.4 + 0.6 * (s.enclosure ?? 1)) * (1 + (s.depthK || 0) * 0.5);
  else mood = Math.max(0, mood - MOOD.FALL * Math.min(3, (s.light - MOOD.DARK) / 4));
  if (mood >= 1) return { mood: 0, fire: true };
  return { mood, fire: false };
}

// ---------------------------------------------------------------- rendering (deterministic by seed)
const cache = new Map();
let BANK = null;                       // the sample bank, for recipes that use recordings
export function setMoodBank(b) { BANK = b; }
const midiHz = m => 440 * Math.pow(2, (m - 69) / 12);
function part(ctx, p, seed) {
  const sr = ctx.sampleRate || 44100;
  if (p.r === 'sfx') return renderSfxBuffer(ctx, { kind: p.kind, pitch: p.pitch, dur: p.dur, resonance: p.res, grit: p.grit, brightness: p.bright }, seed);
  if (p.r === 'voice') { const b = renderVoiceBuffer(ctx, p.preset, midiHz(p.midi), p.dur, 0.6, seed, false); if (b && p.rev) for (let ch = 0; ch < b.numberOfChannels; ch++) b.getChannelData(ch).reverse(); return b; }
  if (p.r === 'bird') return renderBirdBuffer(ctx, p.species, seed);
  if (p.r === 'arcana') return arcanaBuffer(ctx, p.name, seed % 4);
  if (p.r === 'sample') { const l = BANK?.buf?.[p.name]; return l?.length ? l[seed % l.length] : null; }
  if (p.r === 'drum') { const st = core.synthRenderDrum?.(sr, p.kind, 1, 0.6, 0.6, seed); if (!st?.left?.length) return null; const b = ctx.createBuffer(2, st.left.length, sr); b.getChannelData(0).set(st.left); b.getChannelData(1).set(st.right); return b; }
  const st = p.r === 'mat' ? core.synthRenderMaterial?.(sr, p.m, p.act, 1, 1, seed) : core.synthRenderWeather?.(sr, p.kind, p.dur, p.intensity, p.bright, seed);
  if (!st?.left?.length) return null;
  const b = ctx.createBuffer(2, st.left.length, sr); b.getChannelData(0).set(st.left); b.getChannelData(1).set(st.right); return b;
}
// one mood sound as a single buffer: its parts resampled (rate), offset, mixed, enveloped
export function renderMood(ctx, id, seed = 1) {
  const m = MOOD_SOUNDS[id]; if (!m || !ctx) return null;
  const key = id + ':' + (seed >>> 0) + ':' + (ctx.sampleRate | 0);
  if (cache.has(key)) { const c = cache.get(key); return c === PENDING ? null : c; }
  if (asyncRenders()) {               // the synth worker renders it (seconds for a choir); null until it is back
    cache.set(key, PENDING);
    requestRender(ctx, { kind: 'mood', mid: id, seed }, (b) => { if (b) { cache.set(key, b); if (cache.size > 48) cache.delete(cache.keys().next().value); } else cache.delete(key); });
    return null;
  }
  let ready = false; try { ready = core.hasSynth(); } catch {}
  if (!ready) return null;
  const sr = ctx.sampleRate || 44100, bufs = [];
  m.parts.forEach((p, i) => { let b = null; try { b = part(ctx, p, (seed * 31 + i * 7919) >>> 0); } catch {} if (b) bufs.push([b, p]); });
  if (!bufs.length) return null;
  let len = 0;
  const rr = (b, p) => (p.rate || 1) * ((b.sampleRate || sr) / sr);          // resample recordings to the context rate
  for (const [b, p] of bufs) len = Math.max(len, Math.floor((p.at || 0) * sr) + Math.ceil(b.length / rr(b, p)));
  const fxTail = m.fx === 'longecho' ? 1.6 : m.fx === 'echo' ? 0.9 : m.fx === 'slap' ? 0.4 : m.fx === 'smear' ? 0.5 : 0; len += Math.floor(fxTail * sr);
  const out = ctx.createBuffer(2, len, sr);
  for (const [b, p] of bufs) {
    const r = rr(b, p), off = Math.floor((p.at || 0) * sr), g = p.g ?? 1;
    for (let ch = 0; ch < 2; ch++) {
      const s = b.getChannelData(Math.min(ch, (b.numberOfChannels ?? 2) - 1)), d = out.getChannelData(ch), n = Math.floor(s.length / r);
      for (let i = 0; i < n && i + off < len; i++) { const x = i * r, k = x | 0, f = x - k; d[i + off] += g * (s[k] + ((s[k + 1] ?? s[k]) - s[k]) * f); }
    }
  }
  // effects per place: echoes (peaks long, cliffs a slap), damp (forest), smear (the Void), shimmer (magic places)
  const taps = m.fx === 'longecho' ? [[0.6, 0.45], [1.2, 0.25]] : m.fx === 'echo' ? [[0.35, 0.35], [0.75, 0.15]] : m.fx === 'slap' ? [[0.22, 0.4]] : m.fx === 'smear' ? [[0.05, 0.6], [0.11, 0.45], [0.19, 0.35], [0.3, 0.25]] : [];
  if (taps.length) for (let ch = 0; ch < 2; ch++) { const d = out.getChannelData(ch), src = d.slice(); for (const [dt, g] of taps) { const o = Math.floor(dt * sr) + ch * 37; for (let i = 0; i + o < len; i++) d[i + o] += src[i] * g; } }
  if (m.fx === 'shimmer') for (let ch = 0; ch < 2; ch++) { const d = out.getChannelData(ch), src = d.slice(), o = Math.floor(0.023 * sr) + ch * 11; for (let i = 0; i + o < len; i++) d[i + o] += src[i] * 0.35; }   // a soft chorus (no octave-up: it was a high whistle)
  // a dark low-pass (one-pole, twice), then the envelope: breaths swell in and out, swells rise slowly
  const a = 1 - Math.exp(-2 * Math.PI * ((m.lp || 4000) * (m.fx === 'damp' ? 0.7 : 1)) / sr);
  let peak = 0;
  for (let ch = 0; ch < 2; ch++) {
    const d = out.getChannelData(ch); let y1 = 0, y2 = 0;
    for (let i = 0; i < len; i++) {
      y1 += a * (d[i] - y1); y2 += a * (y1 - y2);
      const t = i / len, e = m.env === 'breath' ? Math.sin(Math.PI * t) ** 1.5 : m.env === 'swell' ? Math.min(1, t * 2.5) * Math.min(1, (1 - t) * 3) : Math.min(1, (1 - t) * 8);
      d[i] = y2 * e; if (Math.abs(d[i]) > peak) peak = Math.abs(d[i]);
    }
  }
  if (peak > 0) for (let ch = 0; ch < 2; ch++) { const d = out.getChannelData(ch); for (let i = 0; i < len; i++) d[i] *= 0.9 / peak; }
  if (cache.size > 64) cache.delete(cache.keys().next().value);
  cache.set(key, out);
  return out;
}

// ---------------------------------------------------------------- in the game
export class CaveMood {
  constructor(A) { this.A = A; this.mood = 0; this.last = null; this.n = 0; }
  // per tick: sample a random cell within 8 blocks; when the meter fills, play at that cell
  tick(game) {
    const A = this.A, p = game.player, w = game.world; if (!p?.pos || !w?.get || !A.ctx) return;
    const e = A.ambience?.env || {};
    const x = Math.floor(p.pos.x + (Math.random() * 2 - 1) * 8), y = Math.floor(p.pos.y + 1 + (Math.random() * 2 - 1) * 6), z = Math.floor(p.pos.z + (Math.random() * 2 - 1) * 8);
    const air = w.get(x, y, z) === 0;
    let light = 15;
    try { if (w.blockLightAt) light = Math.max(w.blockLightAt(x, y, z), Math.round(w.skyLightAt(x, y, z) * (game.daylight ?? 1))); } catch {}
    if (light < 0) light = 15;
    const depth = Math.max(0, (e.h ?? 64) - p.pos.y);
    const r = moodStep(this.mood, { air, light, enclosure: A.acoustic?.enclosure ?? (e.cave || 0), home: !!e.home, depthK: Math.min(1, depth / 60) });
    this.mood = r.mood;
    const set = moodSet({ dim: w.dim | 0, site: game.underAmbience, depth });
    // render the next one ahead, while idle, once the dark has nearly filled the meter (no hitch when it fires)
    if (this.mood > 0.8 && !this.next && !this.rendering) {
      this.rendering = true;
      let id = moodPick(set); if (id === this.last) id = moodPick(set);
      const seed = (Math.random() * 1e9) >>> 0;
      (globalThis.requestIdleCallback ? (f) => requestIdleCallback(f, { timeout: 500 }) : setTimeout)(() => { this.next = { id, set, seed, buf: renderMood(A.ctx, id, seed) }; this.rendering = false; }, 0);
    }
    if (!r.fire) return;
    let id, buf;
    if (this.next && this.next.set === set && (this.next.buf || (this.next.buf = renderMood(A.ctx, this.next.id, this.next.seed)))) ({ id, buf } = this.next);
    else { id = moodPick(set); if (id === this.last) id = moodPick(set); buf = renderMood(A.ctx, id, (Math.random() * 1e9) >>> 0); }
    this.next = null; this.last = id; this.n++;
    if (!buf) return;
    const v = A.voice(1, { x: x + 0.5, y: y + 0.5, z: z + 0.5 }, 40, 0.22, 'sfx'); if (!v) return;   // a world sound: the room's reverb
    A.sample(v, v.t, buf, { g: 1 }); A.done(v);
  }
}

// ---------------------------------------------------------------- the open world, cave life, the evil within
// three more meters beside the cave's darkness: the place (open world: about two minutes of calm, quicker at night),
// life (big caves: bats, crawlers, pools, plants) and dread (deep, dark and evil places: slow to build). Each
// plays one sound when it fills, placed where it would be: around you in the open (farther on peaks), at far
// air the cave flood reached underground, so you hear it from where it is.
export const METERS = { PLACE: 0.0004, LIFE: 0.0006, DREAD: 0.00025 };
export function lifeDue(air) { return !!air && (air.open || air.volume > 1500) && air.far > 200; }
export function dreadRate({ depth = 0, dark = false, site = null, evil = 0, home = false } = {}) {
  if (home) return 0;
  const deep = Math.max(0, Math.min(1, (depth - 30) / 60)), siteK = site?.tag && /tomb|silence|skitter|chant|hall/.test(site.tag) ? 1 : 0;
  return METERS.DREAD * (deep + siteK + evil) * (dark ? 1 : 0.25);
}
export const ROOM_SHOTS = [
  { key: 'chain', sample: 'metal_gear', vol: 0.09, rateMul: 0.45, lp: 1400, burst: 2, gap: 0.5, dist: [3, 9], up: [-1, 3] },
  { key: 'door', sample: 'creak', vol: 0.09, rateMul: 0.5, lp: 1600, dist: [3, 10], up: [0, 2] },
  { key: 'settle', sample: 'dig_stone', vol: 0.08, rateMul: 0.45, lp: 900, burst: 3, gap: 0.35, dist: [3, 8], up: [2, 6] },
  { key: 'breath', sample: 'mob_ghost', vol: 0.05, rateMul: 0.45, lp: 900, dist: [2, 5], up: [0, 2] },
  { key: 'steps', sample: 'dig_wood', vol: 0.07, rateMul: 1.5, behind: true, then: ['step_stone', 3, 0.6] },
  { key: 'knock', sample: 'hit_heavy', vol: 0.08, rateMul: 0.4, lp: 300, burst: 3, gap: 0.9, dist: [4, 10], up: [-3, 1] },
];
export class MoodScape {
  constructor(A) { this.A = A; this.m = { place: 0, life: 0, dread: 0 }; this.next = {}; this.n = { place: 0, life: 0, dread: 0 }; this.last = {}; this.place = null; }
  tick(game) {
    const A = this.A, e = A.ambience?.env, p = game.player; if (!e || !p?.pos || !A.ctx) return;
    const fx = game.ambientFx?.env || {}, air = A.caves?.air, depth = Math.max(0, (e.h ?? 64) - p.pos.y), under = e.cave > 0.3 || (!e.exposed && depth > 8);
    // the surface structure you stand in (castle, ruin, temple, town), looked up every 2 s
    if (!this.stAt || A.probeT - this.stAt > 40) { this.stAt = A.probeT; try { const st = game.gen?.st, s = (st?.findSoft || st?.find)?.call(st, game.world?.dim | 0, Math.floor(p.pos.x), Math.floor(p.pos.z)); if (s !== undefined) this.surface = s && Math.abs((s.y ?? p.pos.y) - p.pos.y) < 30 && !under ? s : null; } catch { this.surface = null; } }
    const place = placeOf(e, fx, A.town?.beds?.size ? 1 : 0, game.underAmbience, this.surface); this.place = place;
    this.bedStep(place, under);
    const calm = !e.danger && !(A.duckUntil > A.now()), night = e.day < 0.35;
    const cavePlace = /^(cave_|abyss)/.test(place);   // caves by depth have their own place set (half rate: the life meter runs there too)
    if ((!under || cavePlace) && !e.home) this.bump('place', METERS.PLACE * (night ? 1.4 : 1) * (calm ? 1 : 0.2) * (cavePlace ? 0.5 : 1), PLACE_SETS[place] || PLACE_SETS.plains, game);
    if (under && lifeDue(air) && !e.home) this.bump('life', METERS.LIFE, LIFE_SET, game);
    const ec = place === 'evil_castle', dr = dreadRate({ depth, dark: e.dark || e.cave > 0.5 || (ec && !e.exposed), site: game.underAmbience, evil: Math.max(fx.evil || 0, ec ? 1 : 0), home: e.home && !ec });
    if (dr > 0) this.bump('dread', dr, DREAD_SET, game);
    if (ec && !e.exposed) this.rooms(e);
  }
  // inside an evil castle: the rooms themselves, one small unsettling sound every 15-45 s, from somewhere in the
  // walls or the next room (a chain shifting, a door easing open, stone settling, a breath, steps that stop behind
  // you); quiet, dark, never at once (Leif 2026-11-30, 143705)
  rooms(e) {
    const A = this.A, t = A.now(); if (t < (this.roomAt ??= t + 6 + Math.random() * 10)) return;
    this.roomAt = t + 15 + Math.random() * 30;
    const R = Math.random, pick = ROOM_SHOTS[(R() * ROOM_SHOTS.length) | 0]; this.roomN = (this.roomN || 0) + 1; this.roomLast = pick.key;
    A.ambience?.layerShot?.({ ...pick });
  }
  bump(k, rate, set, game) {
    const A = this.A;
    this.m[k] += rate;
    if (this.m[k] > 0.8 && !this.next[k] && !this.rendering) {      // render ahead in idle time
      this.rendering = true; let id = set[(Math.random() * set.length) | 0]; if (id === this.last[k]) id = set[(Math.random() * set.length) | 0];
      const seed = (Math.random() * 1e9) >>> 0, go = () => { this.next[k] = { id, seed, buf: renderMood(A.ctx, id, seed) }; this.rendering = false; };
      globalThis.requestIdleCallback ? globalThis.requestIdleCallback(go, { timeout: 800 }) : setTimeout(go, 0);
    }
    if (this.m[k] < 1) return;
    this.m[k] = 0;
    const nx = this.next[k]; this.next[k] = null;
    const id = nx?.id || set[(Math.random() * set.length) | 0], buf = nx?.buf || (nx ? renderMood(A.ctx, nx.id, nx.seed) : renderMood(A.ctx, id, (Math.random() * 1e9) >>> 0));
    this.last[k] = id; this.n[k]++;
    if (!buf) return;
    if (MOOD_SOUNDS[id]?.parts?.some(p => p.r === 'arcana') && !arcanaGate(A, buf.duration || 6)) return;   // one magic-place sound at a time (arcana.js)
    const pos = this.where(k, game);
    const v = A.voice(1, pos, k === 'place' && this.place === 'peaks' ? 120 : 70, k === 'dread' ? 0.2 : 0.22, 'amb', { air: true }); if (!v) return;
    A.sample(v, v.t, buf, { g: 1 }); A.done(v);
  }
  // the place's own evolving bed: the synth's weather loop for it, re-rendered every 90 s with drifting
  // brightness and intensity, crossfaded between two slots (ambience.js picks it up as 'placebedA' / 'placebedB')
  bedStep(place, under) {
    const A = this.A, sp = PLACE_BED[place];
    if (!sp || under) { this.placeBed = null; return; }
    const t = A.now(), step = Math.floor(t / 90);
    if (this.placeBed && this.placeBed.place === place && this.placeBed.step === step) return;
    const slot = this.placeBed?.slot === 'A' ? 'B' : 'A', r = (k) => Math.sin(step * 1.7 + k) * 0.5 + 0.5;
    const id = `pbed_${place}_${step}`;
    if (this.bedPending === id) return;
    if (!BY_ID[id]) BY_ID[id] = { id, name: 'Place bed ' + place, cat: 'Place', type: 'weather', kind: sp.kind, dur: 14, intensity: sp.i * (0.8 + r(1) * 0.4), brightness: Math.min(0.7, sp.b * (0.75 + r(2) * 0.5)) };
    // rendered in idle time first (14 s of synth), then the new take crossfades in
    this.bedPending = id;
    const go = () => { let b = null; try { b = catalogBuffer(A.ctx, id, 0); } catch {} if (this.bedPending !== id) return; if (!b && (this.bedTries = (this.bedTries || 0) + 1) < 40) { setTimeout(go, 500); return; } this.bedTries = 0; this.placeBed = { place, step, slot, cat: id, level: sp.level, f: sp.f }; this.bedPending = null; };
    globalThis.requestIdleCallback ? globalThis.requestIdleCallback(go, { timeout: 2000 }) : setTimeout(go, 0);
  }
  where(k, game) {
    const A = this.A, e = A.ambience.env, air = A.caves?.air;
    if ((k === 'life' || k === 'dread') && air?.farPts?.length) { const c = air.farPts[(Math.random() * air.farPts.length) | 0]; return { x: c[0], y: c[1], z: c[2] }; }
    const far = this.place === 'peaks' ? [30, 70] : this.place === 'town' || this.place === 'castle' ? [12, 30] : [14, 40];
    return A.ambience.around(far[0], far[1], 1, this.place === 'peaks' ? 20 : 8);
  }
}
