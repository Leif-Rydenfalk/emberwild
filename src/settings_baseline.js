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
// NO GRAPHICS SETTINGS (Leif 2026-11-29, decisive: "I want one graphic setting and that's nothing: no graphic settings; it
// must be set automatically for me, so that you know what I'm talking about and features are general"). Options shows no
// graphics knob at all; every graphics value (GRAPHICS_KEYS) comes from the device class on EVERY load (desktop = the full
// look, phones = the same look with cheaper internals), so an old save, an old tab or a console tweak can never leave a
// machine on a different look. v9 rebuilt every save once (graphics reset; controls, audio and accessibility kept).
export const SETTINGS_V = 9;   // v9: no graphics settings (v8: one look, the Performance / Classic path gone)
const LOOK = { look: 'cinematic', cloudStyle: 'volumetric', volumetric: true, leaves: 'fancy', fog: true, vignette: true, farView: true, vibrantPath: false, mode: 'looks' };
export const GRAPHICS_PRESETS = {
  // cost knobs only: contact-shadow steps, AO strength, water reflections, grass blades, cloud quality (cloudQ 0 cheap
  // raymarch .. 2 full), glow pass, particle count, far-terrain range, render distance
  low: { ...LOOK, shadows: 'off', ao: 'low', reflections: false, grass: false, cloudQ: 0, bloom: 0, particles: 'minimal', farViewRange: 'medium', rd: 7 },
  medium: { ...LOOK, shadows: 'low', ao: 'high', reflections: true, grass: true, cloudQ: 1, bloom: 0.3, particles: 'some', farViewRange: 'far', rd: 10 },
  high: { ...LOOK, shadows: 'high', ao: 'high', reflections: true, grass: true, cloudQ: 2, bloom: 0.35, particles: 'all', farViewRange: 'far', rd: 12 },
  ultra: { ...LOOK, shadows: 'high', ao: 'high', reflections: true, grass: true, cloudQ: 2, bloom: 0.35, particles: 'all', farViewRange: 'max', rd: 14 },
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
// the player's own choices that survive a refresh (controls, audio, interface, accessibility: never graphics)
export const KEEP = ['wp7', 'vol', 'gui', 'sens', 'tsens', 'tinvert', 'taim', 'cbAids', 'cbPalette', 'iconPop', 'refill', 'sortHotbar', 'mprof',
  'fov', 'bob', 'bobAmt', 'music', 'musicOn', 'musicMode', 'tape', 'tapeAmt', 'reverb', 'ambience', 'autoBundle', 'shots'];
// graphics values: always the device's automatic configuration (applied on every load, see autoGraphics)
export const GRAPHICS_KEYS = ['look', 'cloudStyle', 'volumetric', 'leaves', 'fog', 'vignette', 'farView', 'vibrantPath', 'mode', 'shadows', 'ao', 'reflections',
  'grass', 'grassField', 'leafField', 'cloudQ', 'bloom', 'particles', 'farViewRange', 'rd', 'quality', 'fpsCap', 'fcap', 'post', 'brightness', 'clouds', 'nightDark',
  'adaptive', 'vibrance', 'contrast', 'saturation', 'oldFilm', 'scale'];
// the automatic graphics configuration of this device class over saved settings s (in place): desktop the full look,
// phones the same look cheaper; phones keep the render scale their device profile picked (mobile.js mprof)
const MOBILE_OWN = ['scale', 'rd', 'bloom', 'clouds', 'post', 'fcap'];   // phones: mobile.js applyMobileProfile sets these from the device profile on every load
export function autoGraphics(s, mobile = false) {
  const b = baseline(mobile);
  for (const k of GRAPHICS_KEYS) { if (mobile && MOBILE_OWN.includes(k)) continue; if (k in b) s[k] = b[k]; else delete s[k]; }
  return s;
}
// -> { settings, refreshed }
export function migrateSettings(saved, { mobile = false } = {}) {
  const s = saved || {};
  if ((s.settingsV | 0) >= SETTINGS_V) return { settings: autoGraphics(s, mobile), refreshed: false };
  const out = Object.assign({}, s, baseline(mobile));
  for (const k of KEEP) if (s[k] !== undefined) out[k] = s[k];
  delete out.performance;   // the old Performance flag: gone with the mode
  autoGraphics(out, mobile);
  out.settingsV = SETTINGS_V; out.lookV = Math.max(2, s.lookV | 0);
  return { settings: out, refreshed: true };
}
