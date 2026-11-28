// The settings baseline (Leif 2026-11-27: "set the correct graphics settings for me when I load it; set all settings
// correctly as a good baseline with the things and graphics I've described"). Saved settings older than
// SETTINGS_V are rebuilt once from this baseline; only the player's own choices travel over: key bindings and the
// other WP7 options (settings.wp7, accessibility included), sound volume, GUI scale, mouse/touch feel and the
// colour-blind aids. Pure (no DOM): main.js calls migrateSettings right after loading, tests call it directly.
export const SETTINGS_V = 7;   // v5 (Leif 2026-11-27): "performance mode instead of looks mode ... classic look"; v6: Classic+ (cheap contact shadows, two cloud layers, emissive glow); v7: the Mac default (Leif 2026-11-28 "as beautiful and fast ... as possible")
// Graphics presets (Options 'Graphics', and the Performance / Looks switch at the top of Video). One click sets the
// whole renderer bundle; every option can still be changed after.
export const GRAPHICS_PRESETS = {
  // Classic+ (v6, Leif 2026-11-28 "upgrade the lighting ... fast and efficient and beautiful"): the Performance path with its
  // cheap extras on: shadows 'low' = texel-smooth sky + block light and a 4-step contact shadow (world.js cq, sky.js feed),
  // both cloud layers (fancy), a light glow on emissives (bloom 0.25: 5 quarter-res passes + the grade, MSAA kept). The
  // adaptive optimizer (perf.js PERF_LEVELS) sheds glow, then the shadow steps, then render distance.
  // v7, the Mac default (Leif 2026-11-28: "as beautiful and fast and performant as possible ... through art and composition"):
  // shadows 'high' (8-step contact shadow, ~0.5 ms), far terrain to 'far' (LOD meshes, cheap), a soft 0.12 vignette frame and
  // the tuned classic grade (post.js LOOKS.classic). Measured budget on the M1 (per-pass estimates): ~3 ms over the plain
  // classic path, inside 60 fps; phones take the cheaper variant (modeSettings).
  // grassField (foliage builder 2026-11-28): the GPU grass field on every grass top (src/grassfield.js), full / some / off; one
  // instanced draw (~34k sprites full, ~3.3k some), so it stays on in Classic; phones take 'some' (modeSettings)
  classic: { shadows: 'high', ao: 'low', reflections: false, grass: false, grassField: 'full', leaves: 'fancy', cloudStyle: 'fancy', volumetric: false, bloom: 0.25, particles: 'some', farView: true, farViewRange: 'far', fog: true, vignette: true, vibrantPath: false, look: 'classic' },
  low: { shadows: 'off', ao: 'low', reflections: false, grass: false, grassField: 'some', leaves: 'fast', cloudStyle: 'fast', volumetric: false, bloom: 0, particles: 'minimal', farViewRange: 'medium' },
  medium: { shadows: 'low', ao: 'low', reflections: true, grass: true, grassField: 'full', leaves: 'fancy', cloudStyle: 'fast', volumetric: false, bloom: 0.3, particles: 'some', farViewRange: 'far' },
  high: { shadows: 'high', ao: 'high', reflections: true, grass: true, grassField: 'full', leaves: 'fancy', cloudStyle: 'volumetric', volumetric: true, bloom: 0.5, particles: 'all', farViewRange: 'far' },
  vibrant: { shadows: 'high', ao: 'high', reflections: true, grass: true, grassField: 'full', leaves: 'fancy', cloudStyle: 'volumetric', volumetric: true, bloom: 0.6, particles: 'all', farViewRange: 'max', fog: true, vignette: true, vibrantPath: true, look: 'cinematic' },
};
export const GRAPHICS_ORDER = ['classic', 'low', 'medium', 'high', 'vibrant'];
// the two-way switch: Performance (classic look, cheap) and Looks (everything on)
export function modeSettings(mode, mobile = false) {
  if (mode === 'looks') return { ...GRAPHICS_PRESETS[mobile ? 'high' : 'vibrant'], ...(mobile ? { grassField: 'some' } : {}), quality: mobile ? 'high' : 'vibrant', vibrantPath: !mobile, look: 'cinematic', rd: mobile ? 8 : 16, fpsCap: mobile ? 30 : 60, mode: 'looks' };
  // phones: no glow pass (the frame goes straight to the canvas) and the stepped light; the two cloud layers stay
  return { ...GRAPHICS_PRESETS.classic, ...(mobile ? { bloom: 0, shadows: 'off', farViewRange: 'medium', vignette: false, grassField: 'some' } : {}), quality: 'classic', rd: mobile ? 6 : 10, fpsCap: 0, mode: 'performance' };
}
// what the engine reads today is marked (*); the rest is the agreed baseline the other renderers pick up
export function baseline(mobile = false) {
  return {
    ...modeSettings('performance', mobile),   // * v5: Performance (classic renderer path, classic look)
    brightness: 0.3,          // * world.js (Dim: just above moody)
    clouds: true,             // * sky.js (flat classic clouds: cloudStyle 'fast')
    nightDark: 'pitch',       // renderer (sky.js): moonless nights near-black, torches the only real light (Leif 2026-11-27)
    fov: 75,                  // *
    bob: true, bobAmt: 0.5,   // * subtle
    music: 0,                 // * off
    musicOn: false,           // * the generative symphonies (audio.js), switched on in Options
    vol: 0.7, ambience: true, // * sound on
    autoBundle: true,         // * pickup grouping (ui.js)
    adaptive: true,           // * perf.js: starts at its best level and steps down only when frames run long
    vibrance: 1, contrast: 1, saturation: 1,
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
