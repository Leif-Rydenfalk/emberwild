// The Aetherplant procedural sound catalogue (github.com/Leif-Rydenfalk/aetherplant, web/js/catalog100.js at
// 9bc4989, Leif's own; see CREDITS.md): 123 sounds made entirely by the Rust/WASM synth (core/src/synth.rs).
// Here each is rendered on first use into one buffer (a source and a gain: 2 nodes in the budget), three
// variants per sound, and mapped to the game's events: the bow, arrows, swings and shields, heavenly sounds
// for enchanting, beacons, shrines and the home, material sounds for the hard and bright families, weather
// beds as the procedural stand-in for the base layer while recordings load (and the hearth).
// Material, weather and drum entries need the core.js bindings (synthRenderMaterial / Weather / Drum); until
// those exist they are skipped and the recordings or the soft synthesis play instead.
import * as core from '../core/core.js';
import { asyncRenders, requestRender } from './render.js';
const PENDING = Symbol('rendering');
import { renderVoiceBuffer, renderBirdBuffer, renderSfxBuffer, AETHER_PRESETS } from './aetherplant.js';

export const MATERIAL_NAMES = ['Stone / Cobble', 'Duskstone / Slate', 'Wood / Oak Log', 'Planks / Bamboo', 'Grass / Turf', 'Dirt / Mud', 'Gravel', 'Sand', 'Snow', 'Ice', 'Glass', 'Metal / Iron', 'Crystal / Amethyst', 'Leaves / Foliage', 'Wool / Cloth', 'Slime / Water'];
export const WEATHER_NAMES = ['Mountain Wind', 'Forest Breeze & Leaves', 'Soft Rain', 'Thunderstorm & Downpour', 'Flowing River / Brook', 'Ocean Waves', 'Campfire Crackle', 'Bubbling Lava', 'Cave Drips & Air', 'Night Crickets & Meadow'];
export const DRUM_NAMES = ['Warm 808 Sub Kick', 'Hard Distorted Kick', 'Warm Acoustic Snare', 'Wood Rim / Clave', 'Closed Hi-Hat', 'Open Shimmer Hat', 'Orchestral Timpani', 'Cathedral Anvil Strike'];
const BIRDS = ['robin', 'warbler', 'thrush', 'skylark', 'nightingale', 'dove', 'owl', 'finch', 'seagull', 'crow', 'woodpecker', 'frostJay', 'glimmerbird', 'voidPhoenix'];
const S = (id, name, cat, kind, pitch, dur, resonance, grit, brightness) => ({ id, name, cat, type: 'sfx', kind, pitch, dur, resonance, grit, brightness });
const VO = (id, name, preset, midi, dur, chord) => ({ id, name, cat: 'Heavenly', type: 'voice', preset, midi, dur, chord });
export const CATALOG = [
  S('bow_draw', 'Bow Draw Creak', 'Bow & Arrow', 1, 0.65, 0.48, 0.72, 0.45, 0.38), S('bow_twang', 'Bow String Release Twang', 'Bow & Arrow', 5, 1.0, 0.42, 0.62, 0.25, 0.65),
  S('bow_heavy', 'Longbow Heavy Release', 'Bow & Arrow', 5, 0.74, 0.52, 0.78, 0.35, 0.52), S('arrow_whoosh', 'Arrow Flight Whoosh', 'Bow & Arrow', 4, 1.85, 0.24, 0.32, 0.2, 0.88),
  { id: 'arrow_wood', name: 'Arrow Thunk into Wood', cat: 'Bow & Arrow', type: 'mat', mat: 2, act: 3, intensity: 1.15, pitch: 1.25 },
  S('arrow_stone', 'Arrow Ricochet off Stone', 'Bow & Arrow', 3, 1.85, 0.38, 0.78, 0.55, 0.92), S('arrow_crit', 'Arrow Critical Hit', 'Bow & Arrow', 4, 1.45, 0.36, 0.75, 0.65, 0.94),
  S('crossbow_snap', 'Crossbow Mechanical Snap', 'Bow & Arrow', 5, 1.38, 0.26, 0.55, 0.62, 0.8),
  VO('heav_528', '528Hz Solfeggio Halo', 'celestialChoir', 72, 3.6, [60, 67, 72, 76]), VO('heav_432', '432Hz Golden Calm Chord', 'heavenlyPiano', 69, 3.8, [57, 64, 69, 73]),
  VO('heav_harp_up', 'Angelic Harp Glissando', 'heavenlyHarp', 60, 2.8, [60, 62, 64, 67, 69, 72, 76, 79]), VO('heav_cathedral', 'Cathedral Sanctum Organ', 'cathedralOrgan', 55, 4.0, [43, 50, 55, 59, 62]),
  VO('heav_starlight', 'Starlight Bell Cascade', 'heavenlyBell', 76, 3.5, [72, 76, 79, 83, 86]), VO('heav_sunbeam', 'Dawn Sunbeam Strings', 'symphonyStrings', 62, 4.2, [50, 57, 62, 66, 69]),
  VO('heav_celesta', 'Glimmerwood Fairy Chime', 'glimmerCelesta', 74, 3.0, [74, 78, 81, 85]), VO('heav_felt_c418', 'Nostalgic Felt Cadence', 'feltPiano', 62, 3.8, [50, 57, 62, 66, 74]),
  VO('heav_void_halo', 'Endless Space Void Halo', 'voidCrystal', 59, 4.4, [47, 54, 59, 66]), VO('heav_flute', 'Meadow Breath Flute Air', 'forestFlute', 74, 2.8, [69, 74, 76]),
  S('heav_bless', 'Heavenly Aura Blessing', 'Heavenly', 7, 1.0, 2.6, 0.95, 0.04, 0.9), S('heav_ascend', 'Celestial Ascension Swell', 'Heavenly', 7, 1.25, 2.4, 0.92, 0.06, 0.95),
  S('heav_chimes', 'Crystal Wind Chimes', 'Heavenly', 2, 1.42, 2.2, 0.95, 0.05, 0.88), S('heav_beacon', 'Sanctuary Beacon Bloom', 'Heavenly', 8, 1.5, 2.6, 0.92, 0.08, 0.85),
  S('sword_slash', 'Steel Sword Slash', 'Combat & Magic', 4, 1.15, 0.28, 0.45, 0.5, 0.78), S('heavy_cleave', 'Greatsword Heavy Cleave', 'Combat & Magic', 4, 0.72, 0.42, 0.68, 0.72, 0.7),
  S('shield_block', 'Iron Shield Block', 'Combat & Magic', 3, 0.82, 0.55, 0.76, 0.55, 0.72), S('parry_ring', 'Blade Parry Ring', 'Combat & Magic', 3, 1.68, 0.95, 0.94, 0.25, 0.96),
  S('anvil_forge', 'Anvil Hammer Forge', 'Combat & Magic', 3, 1.24, 1.35, 0.92, 0.4, 0.88), S('tnt_boom', 'TNT / Blast Explosion', 'Combat & Magic', 6, 0.9, 2.1, 0.7, 0.88, 0.58),
  S('thunder_crack', 'Close Lightning Crack', 'Combat & Magic', 6, 1.18, 2.4, 0.78, 0.92, 0.82), S('distant_thund', 'Distant Rolling Thunder', 'Combat & Magic', 6, 0.52, 3.4, 0.88, 0.48, 0.28),
  S('enchant_cast', 'Rune Enchantment Cast', 'Combat & Magic', 7, 1.12, 1.85, 0.86, 0.08, 0.86), S('portal_hum', 'Ember Portal Resonance', 'Combat & Magic', 8, 0.92, 2.4, 0.8, 0.22, 0.54),
  S('void_gate', 'Void Gate Open', 'Combat & Magic', 8, 0.58, 2.8, 0.9, 0.35, 0.44), S('water_splash', 'Deep Water Splash', 'Combat & Magic', 9, 0.92, 0.78, 0.52, 0.35, 0.62),
  S('potion_brew', 'Alchemy Potion Bubble', 'Combat & Magic', 9, 1.62, 0.46, 0.72, 0.14, 0.74), S('xp_orb', 'XP Orb Sparkle', 'Combat & Magic', 10, 1.92, 0.5, 0.76, 0.04, 0.86),
  S('level_up', 'Level Up Fanfare', 'Combat & Magic', 10, 1.0, 1.6, 0.9, 0.06, 0.88), S('bell_toll', 'Town Settlement Bell', 'Combat & Magic', 3, 0.52, 2.8, 0.96, 0.08, 0.62),
  S('ui_click', 'UI Stone Click', 'Combat & Magic', 11, 1.25, 0.08, 0.25, 0.35, 0.65), S('item_pop', 'Item Pickup Pop', 'Combat & Magic', 11, 0.94, 0.12, 0.48, 0.12, 0.58),
  ...MATERIAL_NAMES.map((name, i) => ({ id: `break_${i}`, name: `Break: ${name}`, cat: 'Block Breaking', type: 'mat', mat: i, act: 2, intensity: 1.05, pitch: 1 })),
  ...MATERIAL_NAMES.map((name, i) => ({ id: `step_${i}`, name: `Footstep: ${name}`, cat: 'Footsteps', type: 'mat', mat: i, act: 0, intensity: 0.95, pitch: 1 })),
  ...MATERIAL_NAMES.map((name, i) => ({ id: `place_${i}`, name: `Place: ${name}`, cat: 'Block Place', type: 'mat', mat: i, act: 3, intensity: 1, pitch: 1 })),
  ...WEATHER_NAMES.map((name, i) => ({ id: `amb_${i}`, name: `Ambience: ${name}`, cat: 'Ambience & Weather', type: 'weather', kind: i, dur: 8, intensity: 0.85, brightness: 0.55 })),
  ...BIRDS.map(k => ({ id: `bird_${k}`, name: `Bird: ${k}`, cat: 'Birds & Wildlife', type: 'bird', species: k })),
  ...DRUM_NAMES.map((name, i) => ({ id: `drum_${i}`, name: `Perc: ${name}`, cat: 'Drums & Bass', type: 'drum', kind: i })),
  { id: 'bass_sub', name: 'Bass: Deep Analog Sub', cat: 'Drums & Bass', type: 'voice', preset: 'subWarmBass', midi: 36, dur: 2.2 },
  { id: 'bass_reese', name: 'Bass: Cinematic Reese', cat: 'Drums & Bass', type: 'voice', preset: 'reeseBass', midi: 38, dur: 2.4 },
  { id: 'bass_neuro', name: 'Bass: Hard Wavefold Neuro', cat: 'Drums & Bass', type: 'voice', preset: 'aetherBass', midi: 40, dur: 1.6 },
];
// the synth's two other material actions (dig/mine and heavy land), outside the 123 but from the same kernel
export const MATERIAL_EXTRA = [1, 4].flatMap(act => MATERIAL_NAMES.map((name, i) => ({ id: `${act === 1 ? 'dig' : 'land'}_${i}`, name: `${act === 1 ? 'Dig' : 'Land'}: ${name}`, cat: 'Block Materials', type: 'mat', mat: i, act, intensity: 1, pitch: 1 })));
export const BY_ID = Object.fromEntries([...CATALOG, ...MATERIAL_EXTRA].map(e => [e.id, e]));
// presets the Emberwild copy of the synth does not carry yet: the nearest one it has
const PRESET_ALIAS = { feltPiano: 'heavenlyPiano', subWarmBass: 'aetherBass', reeseBass: 'aetherBass' };

// ---------------------------------------------------------------- what plays where
// game play names (audio.play / sfx) -> catalogue ids (one picked per play); these win over recordings
export const CATALOG_FOR_PLAY = {
  bowdraw: ['bow_draw'], bow: ['bow_twang', 'bow_heavy'], arrowhit: ['arrow_wood'], shield: ['shield_block'], crit: ['arrow_crit'],
  enchant: ['enchant_cast'], portal: ['portal_hum'], beacon_on: ['heav_beacon'], gate: ['heav_bless', 'void_gate'], travel: ['heav_ascend'],
  lore: ['heav_starlight'], chapter: ['heav_celesta'], victory: ['heav_sunbeam'], boss_down: ['heav_cathedral'],
};
// flags and events with a heavenly answer: enchanting, a home claimed, a house made, a cure
export const CATALOG_FOR_FLAG = { enchanted: ['heav_528'], cured: ['heav_bless'], home: ['heav_felt_c418'], house: ['heav_432'], crystals: ['heav_chimes'], brewed: ['potion_brew'] };
// material families whose procedural sound beats the recordings we have (bright, hard, ringing ones)
export const CATALOG_MATERIAL_PREFER = { crystal: 12, ice: 9, glass: 10, metal: 11 };   // water: real recordings now
// every family's nearest catalogue material (the procedural fallback while recordings load)
export const CATALOG_MATERIAL = { stone: 0, duskstone: 1, cinder: 6, brick: 0, wood: 2, planks: 3, bamboo: 3, leaves: 13, grass: 4, plant: 13, dirt: 5, gravel: 6, sand: 7, snow: 8,
  ice: 9, glass: 10, wool: 14, metal: 11, crystal: 12, bone: 3, mud: 5, moss: 14, fungal: 15, soulsilt: 7, cloudstone: 14, water: 15, lava: 15, fire: 13 };
export const MAT_ACT = { step: 'step', dig: 'dig', break: 'break', place: 'place', land: 'land' };
// base and weather beds: the procedural loop that stands in while the recording loads
export const CATALOG_FOR_BED = { water_river: 'amb_4', water_brook: 'amb_4', water_falls: 'amb_4', water_lake: 'amb_4', water_shore: 'amb_5', water_surf: 'amb_5', loop_wind: 'amb_0', bed_highwind: 'amb_0', bed_forest: 'amb_1', bed_rain_leaves: 'amb_2', loop_rain: 'amb_2', bed_rain_roof: 'amb_2',
  bed_lava: 'amb_7', bed_cave: 'amb_8', loop_drips: 'amb_8', loop_crickets: 'amb_9' };
export const HEARTH = 'amb_6';

// ---------------------------------------------------------------- rendering
const cache = new Map();
export const catalogReady = () => { try { return core.hasSynth(); } catch { return false; } };
export function canRender(e) {
  if (!e || !catalogReady()) return false;
  if (e.type === 'mat') return typeof core.synthRenderMaterial === 'function';
  if (e.type === 'weather') return typeof core.synthRenderWeather === 'function';
  if (e.type === 'drum') return typeof core.synthRenderDrum === 'function';
  if (e.type === 'voice') return !!AETHER_PRESETS[PRESET_ALIAS[e.preset] || e.preset] || !!AETHER_PRESETS[e.preset];
  return true;
}
const midiHz = m => 440 * Math.pow(2, (m - 69) / 12);
function toBuffer(ctx, st, sr) { if (!st?.left?.length) return null; const b = ctx.createBuffer(2, st.left.length, sr); b.getChannelData(0).set(st.left); b.getChannelData(1).set(st.right); return b; }
function render(ctx, e, seed) {
  const sr = ctx.sampleRate || 44100;
  switch (e.type) {
    case 'sfx': return renderSfxBuffer(ctx, e, seed);
    case 'bird': return renderBirdBuffer(ctx, e.species, seed);
    case 'mat': return toBuffer(ctx, core.synthRenderMaterial(sr, e.mat, e.act, e.intensity ?? 1, e.pitch ?? 1, seed), sr);
    case 'weather': {      // rendered a second longer, the tail crossfaded into the head: a seamless loop
      const d = e.dur ?? 8, st = core.synthRenderWeather(sr, e.kind, d + 1, e.intensity ?? 0.85, e.brightness ?? 0.55, seed); if (!st?.left?.length) return null;
      const F = Math.floor(sr * 1), L = Math.min(st.left.length - F, Math.floor(sr * d)); if (L <= F) return toBuffer(ctx, st, sr);
      const b = ctx.createBuffer(2, L, sr);
      for (const [ch, src] of [[0, st.left], [1, st.right]]) { const o = b.getChannelData(ch); for (let i = 0; i < L; i++) o[i] = src[i]; for (let i = 0; i < F; i++) { const w = i / F; o[i] = src[i] * Math.sqrt(w) + src[L + i] * Math.sqrt(1 - w); } }
      return b;
    }
    case 'drum': return toBuffer(ctx, core.synthRenderDrum(sr, e.kind, 1, 0.6, 0.6, seed), sr);
    case 'voice': {
      const preset = AETHER_PRESETS[e.preset] ? e.preset : PRESET_ALIAS[e.preset];
      const notes = e.chord || [e.midi]; let mix = null;
      notes.forEach((m, k) => {          // a chord rolled softly into one buffer
        const b = renderVoiceBuffer(ctx, preset, midiHz(m), e.dur, 0.6, seed + k, true); if (!b) return;
        const off = Math.floor(k * 0.06 * sr);
        if (!mix) mix = ctx.createBuffer(2, b.length + off + Math.floor(notes.length * 0.06 * sr), sr);
        for (let ch = 0; ch < 2; ch++) { const d = mix.getChannelData(ch), s = b.getChannelData(Math.min(ch, (b.numberOfChannels ?? 2) - 1)); for (let i = 0; i < s.length && i + off < d.length; i++) d[i + off] += s[i] / Math.sqrt(notes.length); }
      });
      return mix;
    }
  }
  return null;
}
// a buffer for a catalogue entry (one of three cached variants); null when it cannot be made here
export function catalogBuffer(ctx, idOrEntry, pick = Math.random()) {
  const e = typeof idOrEntry === 'string' ? BY_ID[idOrEntry] : idOrEntry; if (!canRender(e)) return null;
  const k = Math.floor(pick * 3) % 3, key = e.id + ':' + k + ':' + (ctx.sampleRate | 0);
  if (cache.has(key)) { const c = cache.get(key); return c === PENDING ? null : c; }
  // in the browser the render runs in the synth worker (a render can take seconds); null until it is back
  if (asyncRenders()) {
    cache.set(key, PENDING);
    requestRender(ctx, { kind: 'cat', entry: { ...e }, pick: k / 3 + 0.01 }, (b) => { if (b) cache.set(key, b); else cache.delete(key); });
    return null;
  }
  let b = null; try { b = render(ctx, e, 1009 + k * 7919); } catch { b = null; }
  if (cache.size > 160) cache.delete(cache.keys().next().value);
  cache.set(key, b);
  return b;
}
