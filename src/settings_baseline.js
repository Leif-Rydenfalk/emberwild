// The settings baseline (Leif 2026-11-27: "set the correct graphics settings for me when I load it; set all settings
// correctly as a good baseline with the things and graphics I've described"). Saved settings older than
// SETTINGS_V are rebuilt once from this baseline; only the player's own choices travel over: key bindings and the
// other WP7 options (settings.wp7, accessibility included), sound volume, GUI scale, mouse/touch feel and the
// colour-blind aids. Pure (no DOM): main.js calls migrateSettings right after loading, tests call it directly.
export const SETTINGS_V = 3;
// what the engine reads today is marked (*); the rest is the agreed baseline the other renderers pick up
export function baseline(mobile = false) {
  return {
    look: 'cinematic',        // * post.js grade
    brightness: 0.3,          // * world.js (Dim: just above moody)
    rd: mobile ? 6 : 12,      // * chunks (the adaptive governor may lower the cost, never this choice)
    farView: true, farViewRange: 'max',   // LOD terrain out to its full range
    clouds: true,             // * sky.js (two layers: the fancy clouds)
    cloudStyle: mobile ? 'fast' : 'volumetric',   // renderer: raymarched soft clouds (Vibrant); 'fancy' = blocky two layers, 'fast' = one
    fog: true, volumetric: true,
    grass: true, leaves: 'fancy',
    shadows: mobile ? 'low' : 'high', ao: mobile ? 'low' : 'high',
    reflections: true,
    nightDark: 'pitch',       // renderer (sky.js): moonless nights near-black, torches the only real light (Leif 2026-11-27)
    bloom: 0.5,               // * moderate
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
