// The settings baseline (Leif 2026-11-27: "set the correct graphics settings for me when I load it"). Saved settings
// older than SETTINGS_V are rebuilt once from this baseline; only the player's own choices travel over: key bindings
// and the other WP7 options (settings.wp7, accessibility included), sound volume, GUI scale, mouse/touch feel and the
// colour-blind aids. Pure (no DOM): main.js calls migrateSettings right after loading, tests call it directly.
//
// ONE LOOK (Leif 2026-11-29, decisive): "Looks mode looks much better and is faster than Performance mode. Remove the
// current Performance mode and just switch to Looks ... have one looks mode that is used in screenshots and on Mac and
// default, so what you see is the same as what I see". There is one renderer look: the HDR path with the AgX film
// grade (post.js), the baked sky and the volumetric clouds (sky.js). Graphics tiers only scale COST (steps, ranges,
// counts, glow on/off); they never change the style. Phones get the same look cheaper (low).
export const SETTINGS_V = 8;   // v8: one look (the Performance / Classic path and the Looks switch are gone)
const LOOK = { look: 'cinematic', cloudStyle: 'volumetric', volumetric: true, leaves: 'fancy', fog: true, vignette: true, farView: true, vibrantPath: false, mode: 'looks' };
export const GRAPHICS_PRESETS = {
  // cost knobs only: contact-shadow steps, AO strength, water reflections, grass blades, cloud quality (cloudQ 0 cheap
  // raymarch .. 2 full), glow pass, particle count, far-terrain range, render distance
  low: { ...LOOK, shadows: 'off', ao: 'low', reflections: false, grass: false, cloudQ: 0, bloom: 0, particles: 'minimal', farViewRange: 'medium', rd: 7 },
  medium: { ...LOOK, shadows: 'low', ao: 'high', reflections: true, grass: true, cloudQ: 1, bloom: 0.4, particles: 'some', farViewRange: 'far', rd: 10 },
  high: { ...LOOK, shadows: 'high', ao: 'high', reflections: true, grass: true, cloudQ: 2, bloom: 0.5, particles: 'all', farViewRange: 'far', rd: 12 },
  ultra: { ...LOOK, shadows: 'high', ao: 'high', reflections: true, grass: true, cloudQ: 2, bloom: 0.5, particles: 'all', farViewRange: 'max', rd: 14 },
};
export const GRAPHICS_ORDER = ['low', 'medium', 'high', 'ultra'];
// the tier a machine starts on: high on desktops (the Mac), low on phones and tablets
export function tierSettings(tier = 'high', mobile = false) {
  const q = GRAPHICS_PRESETS[tier] ? tier : mobile ? 'low' : 'high';
  return { ...GRAPHICS_PRESETS[q], quality: q, fpsCap: 0 };
}
// older callers (the removed Looks / Performance switch): every mode is the one look now
export function modeSettings(mode, mobile = false) { return tierSettings(mobile ? 'low' : 'high', mobile); }
export function baseline(mobile = false) {
  return {
    ...tierSettings(mobile ? 'low' : 'high', mobile),
    brightness: 0.3,          // world.js (Dim: just above moody)
    clouds: true,             // sky.js (volumetric clouds)
    nightDark: 'pitch',       // sky.js: moonless nights near-black, torches the only real light (Leif 2026-11-27)
    fov: 75,
    bob: true, bobAmt: 0.5,   // subtle
    music: 0,                 // off
    musicOn: false,           // the generative symphonies (audio.js), switched on in Options
    vol: 0.7, ambience: true, // sound on
    autoBundle: true,         // pickup grouping (ui.js)
    adaptive: true,           // perf.js: effects step down under load (never the resolution, never the render distance)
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
  delete out.performance;   // the old Performance flag: gone with the mode
  out.settingsV = SETTINGS_V; out.lookV = Math.max(2, s.lookV | 0);
  return { settings: out, refreshed: true };
}
