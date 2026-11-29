// The settings baseline (src/settings_baseline.js): one refresh per SETTINGS_V, the player's own choices kept.
// v8 (Leif 2026-11-29): ONE LOOK - the Performance / Classic path and the Looks switch are gone; graphics tiers scale cost only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { migrateSettings, baseline, SETTINGS_V, modeSettings, tierSettings, GRAPHICS_PRESETS, GRAPHICS_ORDER } from '../src/settings_baseline.js';

test('v8: every save lands on the one look (high tier) once; key bindings, volume, GUI scale and accessibility stay', () => {
  const old = { look: 'classic', quality: 'classic', mode: 'performance', performance: true, vibrantPath: false, rd: 16, fov: 95, music: 0.8, bloom: 0, clouds: false, cloudStyle: 'fast', vol: 0.3, gui: 3, sens: 1.4, cbAids: true, cbPalette: 'deut', wp7: { keymap: { jump: 'KeyK' }, reducedMotion: true }, lookV: 2, settingsV: 7 };
  const { settings: s, refreshed } = migrateSettings(old);
  assert.ok(refreshed); assert.equal(s.settingsV, SETTINGS_V); assert.equal(SETTINGS_V, 9);
  assert.equal(s.quality, 'high'); assert.equal(s.look, 'cinematic'); assert.equal(s.cloudStyle, 'volumetric'); assert.equal(s.vibrantPath, false); assert.equal(s.performance, undefined);
  assert.equal(s.rd, 12); assert.equal(s.farView, true); assert.equal(s.farViewRange, 'far'); assert.equal(s.cloudQ, 2); assert.equal(s.bloom, 0.35);
  assert.equal(s.shadows, 'high'); assert.equal(s.ao, 'high'); assert.equal(s.reflections, true); assert.equal(s.grass, true); assert.equal(s.particles, 'all');
  assert.equal(s.leaves, 'fancy'); assert.equal(s.vignette, true); assert.equal(s.fpsCap, 0, 'no frame cap: every vsync'); assert.equal(s.adaptive, true);
  assert.equal(s.music, 0.8, 'audio is the player\'s own'); assert.equal(s.fov, 95, 'FOV is a control, kept'); assert.equal(s.clouds, true);
  assert.equal(s.vol, 0.3); assert.equal(s.gui, 3); assert.equal(s.sens, 1.4); assert.equal(s.cbAids, true); assert.equal(s.cbPalette, 'deut');
  assert.deepEqual(s.wp7, { keymap: { jump: 'KeyK' }, reducedMotion: true }, 'key bindings and accessibility options untouched');
  // v9, no graphics settings (Leif 2026-11-29): every load puts the graphics back on the device's automatic configuration
  const again = migrateSettings({ ...s, rd: 9, bloom: 0, leafField: 'off', quality: 'low', oldFilm: 0, vol: 0.2 }); assert.equal(again.refreshed, false);
  assert.equal(again.settings.rd, 12); assert.equal(again.settings.bloom, 0.35); assert.equal(again.settings.quality, 'high');
  assert.equal(again.settings.leafField, undefined, 'unknown graphics keys fall back to the engine default'); assert.equal(again.settings.oldFilm, undefined);
  assert.equal(again.settings.vol, 0.2, 'audio stays the player\'s own');
});
test('phones and tablets: the same look on the low tier, their own render scale kept', () => {
  const { settings: s } = migrateSettings({ scale: 0.65, rd: 4 }, { mobile: true });
  assert.equal(s.quality, 'low'); assert.equal(s.scale, 0.65); assert.equal(s.rd, 7); assert.equal(s.bloom, 0); assert.equal(s.shadows, 'off'); assert.equal(s.cloudQ, 0);
  assert.equal(s.look, 'cinematic'); assert.equal(s.cloudStyle, 'volumetric', 'the same look, cheaper');
  assert.equal(baseline(false).rd, 12);
});
test('tiers only scale cost: every preset shares the look fields', () => {
  for (const q of GRAPHICS_ORDER) { const P = GRAPHICS_PRESETS[q]; assert.equal(P.look, 'cinematic'); assert.equal(P.cloudStyle, 'volumetric'); assert.equal(P.vibrantPath, false); assert.equal(P.leaves, 'fancy'); }
  assert.deepEqual(GRAPHICS_ORDER, ['low', 'medium', 'high', 'ultra']);
  const rds = GRAPHICS_ORDER.map(q => GRAPHICS_PRESETS[q].rd); assert.deepEqual(rds, [...rds].sort((a, b) => a - b));
  assert.equal(tierSettings('ultra').farViewRange, 'max'); assert.equal(tierSettings('nope').quality, 'high'); assert.equal(tierSettings('nope', true).quality, 'low');
  // the removed switch's helper still answers with the one look
  assert.equal(modeSettings('performance').quality, 'high'); assert.equal(modeSettings('looks', true).quality, 'low');
});
test('a first run (nothing saved) starts on the baseline', () => {
  const { settings: s, refreshed } = migrateSettings({}); assert.ok(refreshed); assert.equal(s.quality, 'high'); assert.equal(s.vol, 0.7);
});
