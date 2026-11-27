// The settings baseline (Leif 2026-11-27: "set the correct graphics settings for me when I load it; set all settings
// correctly as a good baseline with the things and graphics I've described"). Saved settings older than
// SETTINGS_V are rebuilt once from this baseline; only the player's own choices travel over: key bindings and the
// other WP7 options (settings.wp7, accessibility included), sound volume, GUI scale, mouse/touch feel and the
// colour-blind aids. Pure (no DOM): main.js calls migrateSettings right after loading, tests call it directly.
export const SETTINGS_V = 4;   // v4 (Leif 2026-11-27): "set default settings to highest quality"
// what the engine reads today is marked (*); the rest is the agreed baseline the other renderers pick up
export function baseline(mobile = false) {
  return {
    look: 'cinematic',        // * post.js grade
    brightness: 0.3,          // * world.js (Dim: just above moody)
    quality: mobile ? 'high' : 'vibrant',   // * Options 'Graphics' preset (ui.js); the adaptive governor still steps down when frames run long
    vibrantPath: true,        // * main.js vibrantOn: the voxel-shadow path
    rd: mobile ? 8 : 16,      // * chunks, at the top of the slider (mobile.js caps phones at 8)
    farView: true, farViewRange: 'max',   // LOD terrain out to its full range
    clouds: true,             // * sky.js (two layers: the fancy clouds)
    cloudStyle: 'volumetric',   // renderer: raymarched soft clouds (Vibrant); 'fancy' = blocky two layers, 'fast' = one
    fog: true, volumetric: true,
    grass: true, grassDensity: 'dense', leaves: 'fancy',
    shadows: 'high', ao: 'high',   // * the top tiers (main.js shadowTier)
    reflections: true,
    nightDark: 'pitch',       // renderer (sky.js): moonless nights near-black, torches the only real light (Leif 2026-11-27)
    bloom: mobile ? 0.5 : 0.6,  // * the Vibrant preset's glow
    vignette: true,
    fov: 75,                  // *
    bob: true, bobAmt: 0.5,   // * subtle
    music: 0,                 // * off
    musicOn: false,           // * the generative symphonies (audio.js), switched on in Options
    vol: 0.7, ambience: true, // * sound on
    particles: 'all',
    autoBundle: true,         // * pickup grouping (ui.js)
    adaptive: true,           // * perf.js: starts at its best level and steps down only when frames run long
    vibrance: 1, contrast: 1, saturation: 1, fpsCap: mobile ? 30 : 60,
    ...(mobile ? {} : { scale: 1 }),   // phones and tablets keep their profile's render scale (mobile.js)
  };
}
// the player's own choices that survive a refresh
export const KEEP = ['wp7', 'vol', 'gui', 'sens', 'tsens', 'tinvert', 'taim', 'cbAids', 'cbPalette', 'iconPop', 'refill', 'sortHotbar', 'mprof'];
// -> { settings, refreshed }
export function migrateSettings(saved, { mobile = false } = {}) {
  const s = saved || {};
  if ((s.settingsV | 0) >= SETTINGS_V) return { settings: s, refreshed: false };
  const out = Object.assign({}, s, baseline(mobile));
  for (const k of KEEP) if (s[k] !== undefined) out[k] = s[k];
  out.settingsV = SETTINGS_V; out.lookV = Math.max(2, s.lookV | 0);
  return { settings: out, refreshed: true };
}
