// Layered ambience: from the world around the listener (biome, time of day, weather, depth, realm, water,
// coast, height, flight) choose a few looping beds and the wildlife one-shots. Pure (tested); the ambience
// system crossfades the chosen beds and plays the one-shots positionally. All recorded CC0 samples
// (assets/sfx/amb and assets/sfx/biome, see LICENSES.md).
//
// env (ambience.js sense()): { dim, biome, temp, day 0..1, time (ticks), y, h (ground), exposed, open, cave,
//   deep, coast, river, rain, thunder, snow, dry, under, speed, flow (flowing water nearby 0..1),
//   leaves (leaves nearby 0..1), plants, flying, wind {str, gust} }
// returns { beds: [{ key, sample, level, f (lowpass), rate }], shots: [{ key, sample, rate (per s), vol, ... }] }
const clamp = (x, a = 0, b = 1) => x < a ? a : x > b ? b : x;
export const FORESTS = /forest|birch|wood|taiga|grove|elder|gloam|veil|canopy/;
export const BEDS_MAX = 4;
export function phaseOf(time) {
  const t = ((time % 24000) + 24000) % 24000;
  return t > 22600 || t < 1400 ? 'dawn' : t < 11800 ? 'day' : t < 13400 ? 'dusk' : 'night';
}
export function ambientLayers(env) {
  const beds = [], shots = [], ph = phaseOf(env.time ?? 6000), b = env.biome || 'plains';
  const nightish = ph === 'night' || ph === 'dusk';
  const above = Math.max(0, (env.y ?? 64) - (env.h ?? 64));
  const thin = 1 - clamp((above - 18) / 60);          // high above the ground the land goes quiet
  const surface = env.dim === 0 && env.cave < 0.3 && !env.under;
  const deep = env.deep > 0.15, calm = (env.rain || 0) < 0.3;
  const bed = (key, sample, level, f = 9000, rate = 1) => { if (level > 0.002) beds.push({ key, sample, level, f, rate }); };
  const shot = (key, sample, rate, vol, o = {}) => shots.push({ key, sample, rate, vol, ...o });
  // flight: the rush of air grows with speed (louder, brighter, higher); whooshes are added by the engine near terrain
  const sp = env.speed || 0;
  if (sp > 0.35) bed('rush', 'loop_wind', clamp((sp - 0.35) * 0.22, 0, 0.16), 500 + clamp(sp, 0, 2.5) * 3500, 0.85 + clamp(sp, 0, 2.5) * 0.25);
  if (env.dim === 1) {                                   // the Ember Realm: lava breathing, a far roar
    bed('lava', 'bed_lava', 0.05, 2500);
    shot('roar', 'explosion_far', 0.02, 0.18, { rateMul: 0.55, lp: 600, far: true });
    shot('quake', 'rumble', 0.015, 0.2, { lp: 400, far: true });
    if (env.embBiome === 'ash_vale') shot('heartbeat', 'hit_heavy', 0.16, 0.09, { rateMul: 0.4, lp: 170, burst: 2, gap: 0.5, dist: [0.5, 2], up: [-1, 0] });   // a low breathing heartbeat in the ash vale
    if (env.embBiome === 'ash_vale') shot('breath', 'bed_highwind', 0.05, 0.03, { rateMul: 0.5, lp: 500, dist: [3, 9], up: [0, 2] });
    if (/cinder_wastes|emberwood|glimmerwood|ash_vale/.test(env.embBiome || '')) shot('bell', 'bell', 0.012, 0.1, { rateMul: 0.5, lp: 1400, far: true, dist: [60, 110], up: [6, 25] });   // a distant toll over the bastions
    return { beds, shots };
  }
  if (env.dim === 2) { bed('void', 'bed_void', 0.045, 5000); bed('voidwind', 'bed_highwind', 0.02, 2500, 0.8); return { beds, shots }; }
  if (env.under) return { beds, shots };                // under water: only the muffled world
  // an underground site (the underworld planner's g.underAmbience: kind, tag, size, depth, lit) sounds as what it is
  if (env.site && env.cave > 0.2) return siteLayers(env.site, env, bed, shot, beds, shots);
  // underground: cave tone and drips grow with depth; rumbles deep down; the deep dark is near silence and pulses
  if (env.cave > 0.3) {
    if (deep) {
      bed('deep', 'bed_cave', 0.012, 900, 0.8);
      shot('pulse', 'hit_heavy', 0.12, 0.1, { lp: 260, rateMul: 0.55, burst: 2, gap: 0.32 });
      return { beds, shots };
    }
    const depth = clamp(((env.h ?? 64) - (env.y ?? 64)) / 60);
    bed('cave', 'bed_cave', 0.03 * env.cave * (0.6 + depth * 0.6), 6000);
    shot('rumble', 'rumble', 0.004 + depth * 0.012, 0.16 * (0.5 + depth), { lp: 500, far: true });
    return { beds, shots };
  }
  // weather: rain on leaves, on open ground, or on the roof above you; snow is a hush
  if (env.rain > 0.05) {
    if (env.snow) bed('snow', 'bed_snow', 0.025 * env.rain, 3000);
    else if (!env.exposed) bed('roofrain', 'bed_rain_roof', 0.06 * env.rain, 5000);
    else if ((env.leaves || 0) > 0.1 || FORESTS.test(b) || /jungle|rainforest/.test(b)) bed('leafrain', 'bed_rain_leaves', 0.07 * env.rain, 9000);
  }
  if (!surface) return { beds, shots };
  const quiet = (env.rain > 0.5 ? 0.5 : 1) * thin;
  // falls and fast water close by
  // the biome's own life by the time of day
  if (/rainforest|jungle/.test(b)) { bed('jungle', 'bed_jungle', (nightish ? 0.035 : 0.055) * quiet, 9000); if (!nightish) bed('cicadas', 'bed_cicadas', 0.012 * quiet, 9000); }
  else if (/swamp|marsh|bog|mangrove/.test(b)) { bed('frogs', 'bed_frogs', (nightish ? 0.06 : 0.02) * quiet, 8000); bed('bubbles', 'bed_bubbles', 0.02 * quiet, 4000); }
  else if (/desert|badlands|dune|mesa/.test(b)) { bed('desert', 'bed_desert', 0.045 * thin, 6000); if (!nightish && env.temp > 0.6) bed('cicadas', 'bed_cicadas', 0.008 * quiet, 9000); }
  else if (/taiga|snowy|tundra|frozen|ice/.test(b)) { if ((env.wind ?? 1) > 0.7 || env.rain > 0.3) bed('cold', 'bed_highwind', 0.02 * thin * clamp((env.wind ?? 1) - 0.3), 2500, 0.85); }   // the cold wind only when the weather blows
  else if (FORESTS.test(b)) {
    if (ph === 'dawn') bed('dawn', 'bed_dawn', 0.06 * quiet, 9000);
    else if (ph === 'day') bed('forest', 'bed_forest', 0.045 * quiet, 9000);
  } else if (/savanna/.test(b)) { if (!nightish) bed('cicadas', 'bed_cicadas', 0.018 * quiet, 9000); }
  if (ph === 'dawn' && !FORESTS.test(b) && /plains|meadow|river|savanna/.test(b)) bed('dawn', 'bed_dawn', 0.03 * quiet, 9000);
  // mountains and heights: a high wind
  if ((/peak|mountain|stony|alp/.test(b) || above > 30 || (env.y ?? 64) > 200) && env.exposed !== false) bed('high', 'bed_highwind', clamp(0.015 + above * 0.0006 + ((env.y ?? 64) - 160) * 0.0003, 0, 0.06) * clamp(0.3 + (env.wind ?? 1) * 0.7), 4000);   // the howl on high exposed ground, with the wind's strength
  // the night is darker and stranger (rare and far, never a jump-scare): a moaning wind, far howls, groans and
  // screams at the edge of hearing, a twig snapping behind you in the woods; when something hunts close in
  // the dark a slow pulse; inside a lit home only the muffled crickets and the hearth
  if (nightish && !env.home) {
    if (env.rain > 0.5 || (env.thunder || 0) > 0.2 || /peak|mountain/.test(b)) bed('moan', 'bed_highwind', 0.012 * thin, 900, 0.7);   // the moaning wind: storms and heights only (Leif 2026-11-29: the howl must come in the right moments)
    shot('farhowl', 'wolf', 0.004, 0.07, { dist: [70, 120], up: [0, 10], far: true, lp: 1800 });
    shot('fargroan', null, 0.003, 0.08, { voice: 'groan', kind: 'idle', dist: [55, 90], far: true });
    shot('farscream', null, 0.0012, 0.06, { voice: 'warp', kind: 'hurt', dist: [70, 110], far: true });
    if (FORESTS.test(b) || (env.leaves || 0) > 0.15) shot('behind', 'dig_wood', 0.0035, 0.09, { behind: true, rateMul: 1.7, then: ['step_leaves', 2 + Math.floor(Math.random() * 2), 0.55] });
  }
  if (env.dark && env.danger && env.nearest < 10) shot('pulse', 'hit_heavy', 0.5 + (10 - env.nearest) * 0.06, 0.08, { lp: 220, rateMul: 0.55, burst: 2, gap: 0.3, dist: [0.5, 1] });
  if (env.home && nightish) { for (const x of beds) if (x.key !== 'rush') x.level *= 0.4; shot('hearth', null, 0.6, 0.12, { hearth: true }); }
  // something close: the insects and frogs fall silent
  if (env.danger) for (const x of beds) if (/frogs|jungle|cicadas|forest|dawn|bubbles/.test(x.key)) x.level = 0;
  // alone in the wild (env.wild: no town near, nobody about; Leif 2026-11-30 "when alone and not in a town they
  // should make more sound"): sparse, irregular, quiet life at the edge of hearing, by biome and hour, so the wild is
  // never dead silent; together about one every 20-40 s, each its own timer (ambience.js oneShots), all far or muffled
  if (env.wild && calm && !env.home && !env.danger) {
    const woods = FORESTS.test(b) || /taiga|jungle|rainforest|swamp/.test(b) || (env.leaves || 0) > 0.15, cold = /taiga|snowy|tundra|frozen/.test(b), dry = /desert|badlands|dune|mesa/.test(b);
    if (woods) {
      shot('treecreak', 'creak', 0.012 * thin, 0.045, { rateMul: 0.55, lp: 1300, dist: [10, 26], up: [3, 9] });          // an old trunk moving
      shot('twig', 'dig_wood', 0.007, 0.04, { rateMul: 1.8, lp: 2600, dist: [12, 28], up: [0, 1] });                       // something stepping off the path
      shot('scurry', 'step_leaves', 0.009, 0.035, { rateMul: 1.5, burst: 3, gap: 0.11, lp: 3800, dist: [6, 16], up: [0, 1] });   // a small creature in the litter
    }
    if (!nightish) {
      if (!dry) shot('crow', 'town_crow', 0.006 * thin, 0.05, { dist: [35, 70], up: [8, 20], far: true, lp: 3000 });
      if (!dry && !cold) shot('foxbark', 'mob_fox', 0.0035, 0.04, { dist: [40, 80], up: [0, 6], far: true, lp: 2200 });
      if (/plains|meadow|savanna|hill|mountain|peak|taiga/.test(b)) shot('deer', 'mob_goat', 0.003, 0.035, { rateMul: 1.2, dist: [45, 90], up: [0, 8], far: true, lp: 1800 });
    } else {
      shot('nightbreath', 'mob_ghost', 0.0025, 0.025, { rateMul: 0.6, dist: [45, 90], up: [2, 14], far: true, lp: 900 });   // a long breath far off: the old world
      if (!cold && !dry) shot('foxscream', 'mob_fox', 0.003, 0.035, { rateMul: 0.82, dist: [50, 100], up: [0, 6], far: true, lp: 1600 });
      if (woods) shot('critter', 'mob_squeak', 0.004, 0.025, { rateMul: 0.75, dist: [8, 18], up: [0, 2], lp: 2400 });
    }
    if (dry) shot('sandhiss', 'mob_hiss', 0.004, 0.03, { rateMul: 0.7, dist: [8, 20], up: [0, 1], lp: 2500 });
    if (dry) shot('sandslip', 'step_sand', 0.01, 0.035, { rateMul: 0.7, burst: 3, gap: 0.14, lp: 2200, dist: [8, 20], up: [0, 2] });   // sand slipping off a dune
    if (dry && !nightish) shot('carrion', 'mob_screech', 0.005, 0.03, { rateMul: 0.65, dist: [60, 110], up: [20, 40], far: true, lp: 2200 });   // a carrion bird circling high
  }
  // night calls: owls in the woods, wolves in the cold woods and hills
  if (nightish && calm && !env.home) {
    if (FORESTS.test(b) || /taiga/.test(b)) shot('owl', 'owl', 0.025, 0.14, { dist: [18, 40], up: [4, 12] });
    if (/taiga|snowy|tundra|forest|hill|mountain|peak/.test(b)) shot('wolf', 'wolf', 0.008, 0.12, { dist: [40, 90], up: [0, 6], far: true });
  }
  return { beds, shots };
}
// underground sites by their emitter tag; the reverb comes from the real room (acoustics.js probe)
export const SITE_TAGS = ['village', 'hall', 'forge', 'water', 'drip', 'echo', 'lava', 'wind', 'chant', 'chains', 'drums', 'tomb', 'silence', 'skitter', 'still'];
export function siteLayers(site, env, bed, shot, beds, shots) {
  const big = clamp((site.size || 16) / 48), deepBand = clamp((site.depth || 0) / 4);
  const tone = (lv) => bed('cave', 'bed_cave', lv * (0.6 + big * 0.6), 5000);
  switch (site.tag) {
    case 'village': bed('hold', 'town_crowd', 0.035 * (site.lit ? 1 : 0.4), 1600, 0.94); bed('holdmarket', 'town_market', 0.015 * (site.lit ? 1 : 0), 1800, 0.95);
      shot('forge', 'town_smithy', 0.06, 0.12, { dist: [10, 28], up: [-2, 2] }); shot('dog', 'town_dog', 0.01, 0.08, { dist: [12, 30] }); break;   // a hold-town's murmur under stone
    case 'forge': shot('forge', 'town_smithy', 0.3, 0.18, { dist: [4, 14], up: [-1, 2], burst: 3, gap: 0.55 }); bed('fire', 'bed_lava', 0.02, 1800); tone(0.012); break;
    case 'hall': case 'echo': tone(0.02 + big * 0.015); shot('drop', 'step_gravel', 0.03, 0.06, { dist: [10, 30], up: [-4, 8], rateMul: 0.8 }); break;
    case 'water': bed('water', 'water_river', 0.045, 5000); tone(0.01); break;
    case 'drip': bed('drips', 'loop_drips', 0.06, 6000); tone(0.012); break;     // dripping catacombs
    case 'lava': bed('lava', 'bed_lava', 0.06, 2500); shot('quake', 'rumble', 0.01, 0.15, { lp: 500, far: true }); break;
    case 'wind': bed('shaft', 'bed_highwind', 0.018, 1200, 0.75); break;   // a windy shaft: a draught, not a howl
    case 'chant': bed('chant', 'town_crowd', 0.02, 600, 0.62); tone(0.012); shot('organ', null, 0.02, 0.07, { cat: 'heav_cathedral', dist: [16, 30], lp: 2500 }); break;   // a shrine: a murmur too low to be words, an organ far off
    case 'chains': shot('chains', 'town_well', 0.06, 0.1, { dist: [6, 18], up: [0, 4] }); tone(0.015); break;
    case 'drums': shot('drums', 'hit_heavy', 0.2, 0.12, { dist: [14, 30], lp: 400, rateMul: 0.6, burst: 4, gap: 0.42, far: true }); tone(0.012); break;
    case 'tomb': shot('creak', 'creak', 0.015, 0.08, { dist: [6, 16] }); bed('deep', 'bed_cave', 0.008, 900, 0.8); break;
    case 'silence': bed('deep', 'bed_cave', 0.006, 700, 0.75); shot('pulse', 'hit_heavy', 0.12, 0.1, { lp: 260, rateMul: 0.55, burst: 2, gap: 0.32 }); break;   // the Hush
    case 'skitter': shot('skitter', 'step_gravel', 0.25, 0.06, { dist: [5, 16], up: [-1, 3], rateMul: 2.2, burst: 5, gap: 0.07 }); tone(0.015); break;   // a nest
    default: tone(0.02 + deepBand * 0.01);
  }
  shot('rumble', 'rumble', 0.004 + deepBand * 0.01, 0.14, { lp: 500, far: true });
  return { beds, shots };
}
// the base layer: something is always there, in every place (Leif: "always there, changing"). Outdoors the
// wind (by exposure, height and weather), indoors the room tone (by room size from the acoustics probe), cave
// air underground, the water's hum under water, each realm's own air. `synth` is the noise colour the
// engine falls back to when the recording has not loaded yet, so this layer never goes missing.
export const BASE_MIN = 0.006;
export function baseBed(env, room = {}) {
  const alt = clamp(((env.y ?? 64) - 130) / 120), w = env.wind ?? 1;
  if (env.under) return { key: 'base', sample: 'water_under', level: 0.04, f: 1500, rate: 1, synth: 'brown' };
  if (env.dim === 1) return { key: 'base', sample: 'bed_cave', level: 0.016, f: 900, rate: 0.8, synth: 'brown' };
  if (env.dim === 2) return { key: 'base', sample: 'bed_void', level: 0.02, f: 3000, rate: 0.9, synth: 'brown' };
  if (env.cave > 0.3 || env.site) return { key: 'base', sample: 'bed_cave', level: env.deep > 0.15 ? BASE_MIN : 0.01 + env.cave * 0.01, f: 1600, rate: 1, synth: 'brown' };
  if (!env.exposed) {                       // a room: its size sets the tone (bigger rooms lower and fuller)
    const size = clamp((room.free ?? 4) / 16), rc = clamp(env.reach ?? 0);
    // a sealed room has no wind at all: only a faint room tone; the wind comes in by the traced openings (reach)
    if (rc < 0.04) return { key: 'base', sample: null, level: 0.006 + size * 0.003, f: 260 + size * 400, rate: 0.75, synth: 'brown' };
    return { key: 'base', sample: 'loop_wind', level: 0.004 + size * 0.003 + rc * 0.04 * (env.wind ?? 1) * (1 - (env.shelter || 0) * 0.6), f: 260 + size * 300 + rc * 2400, rate: 0.75 + rc * 0.2, synth: 'brown' };
  }
  const lv = (0.01 + alt * 0.05 + (/peak|mountain/.test(env.biome || '') ? 0.02 : 0) + (env.rain || 0) * 0.012 + (env.thunder || 0) * 0.02) * (0.4 + (env.open ?? 1) * 0.6) * w * (1 - (env.shelter || 0) * 0.65);
  const cat = null;      // the recorded wind first (the synth's winds stay the fallback while it loads: catalog.js CATALOG_FOR_BED)
  // calm days: the recorded wind sits low and dark under the gusty air (weather.js); storms and heights open it up
  const stormy = (env.rain || 0) > 0.5 || (env.thunder || 0) > 0.2 || /peak|mountain/.test(env.biome || '');
  return { key: 'base', cat, sample: 'loop_wind', level: Math.max(BASE_MIN, lv * (stormy ? 1 : 0.6)), f: (stormy ? 1400 : 700) + alt * 3000, rate: 1, synth: 'pink' };
}
// the strongest few beds, always keeping flight's rush (it is the listener's own)
export function pickBeds(list, max = BEDS_MAX) {
  const keep = list.filter(b => b.key === 'rush' || b.key === 'base'), rest = list.filter(b => b.key !== 'rush' && b.key !== 'base').sort((a, c) => c.level - a.level);
  return keep.concat(rest).slice(0, Math.max(max, keep.length));
}
// the grass shader's gust (src/grass.js): the same rolling wave so the wind is heard when the grass bends
export function gustAt(x, z, time, dir = [0.8, 0.6]) {
  const ts = Math.floor(time * 8) / 8, l = Math.hypot(dir[0], dir[1]) || 1, dx = dir[0] / l, dz = dir[1] / l;
  return 0.5 + 0.5 * Math.sin((x * dx + z * dz) * 0.045 - ts * 1.25 + Math.sin(x * 0.023 + z * 0.037 + ts * 0.35) * 1.8);
}
