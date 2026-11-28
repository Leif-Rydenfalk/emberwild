// The settings baseline (src/settings_baseline.js): one refresh per SETTINGS_V, the player's own choices kept.
import test from 'node:test';
import assert from 'node:assert/strict';
import { migrateSettings, baseline, SETTINGS_V, modeSettings, GRAPHICS_PRESETS, GRAPHICS_ORDER } from '../src/settings_baseline.js';

test('v5: Performance (classic) for everyone once; key bindings, volume, GUI scale and accessibility stay', () => {
  const old = { look: 'cinematic', quality: 'vibrant', vibrantPath: true, rd: 16, fov: 95, music: 0.8, bloom: 0.6, clouds: false, vol: 0.3, gui: 3, sens: 1.4, cbAids: true, cbPalette: 'deut', wp7: { keymap: { jump: 'KeyK' }, reducedMotion: true }, lookV: 2, settingsV: 4 };
  const { settings: s, refreshed } = migrateSettings(old);
  assert.ok(refreshed); assert.equal(s.settingsV, SETTINGS_V); assert.equal(SETTINGS_V, 7);
  assert.equal(s.quality, 'classic'); assert.equal(s.mode, 'performance'); assert.equal(s.vibrantPath, false); assert.equal(s.look, 'classic');
  assert.equal(s.rd, 10); assert.equal(s.farView, true); assert.equal(s.farViewRange, 'far', 'v7 Mac default: far terrain to far'); assert.equal(s.vignette, true, 'v7: a soft frame'); assert.equal(s.cloudStyle, 'fancy', 'Classic+: both cloud layers'); assert.equal(s.volumetric, false);
  assert.equal(s.shadows, 'high', 'v7 Mac default: 8-step contact shadows'); assert.equal(s.bloom, 0.25, 'Classic+: a light glow on emissives'); assert.equal(s.ao, 'low'); assert.equal(s.reflections, false); assert.equal(s.grass, false); assert.equal(s.particles, 'some');
  assert.equal(s.leaves, 'fancy');   // Leif: see-through leaves in Performance too assert.equal(s.bloom, 0); assert.equal(s.vignette, false); assert.equal(s.fpsCap, 0, 'no frame cap: every vsync'); assert.equal(s.adaptive, true);
  assert.equal(s.music, 0); assert.equal(s.musicOn, false); assert.equal(s.fov, 75); assert.equal(s.clouds, true);
  assert.equal(s.vol, 0.3); assert.equal(s.gui, 3); assert.equal(s.sens, 1.4); assert.equal(s.cbAids, true); assert.equal(s.cbPalette, 'deut');
  assert.deepEqual(s.wp7, { keymap: { jump: 'KeyK' }, reducedMotion: true }, 'key bindings and accessibility options untouched');
  const again = migrateSettings({ ...s, rd: 9 }); assert.equal(again.refreshed, false); assert.equal(again.settings.rd, 9, 'later changes are the player\'s own');
});
test('phones and tablets: render distance 6, their own render scale kept', () => {
  const { settings: s } = migrateSettings({ scale: 0.65, rd: 4 }, { mobile: true });
  assert.equal(s.rd, 6); assert.equal(s.scale, 0.65); assert.equal(s.quality, 'classic'); assert.equal(s.bloom, 0, 'phones: no glow pass'); assert.equal(s.shadows, 'off'); assert.equal(s.cloudStyle, 'fancy'); assert.equal(s.farViewRange, 'medium'); assert.equal(s.vignette, false);
  assert.equal(baseline(false).rd, 10);
});
test('the Performance / Looks switch: Looks turns everything on, Performance back to classic', () => {
  const L = modeSettings('looks'); assert.equal(L.quality, 'vibrant'); assert.equal(L.vibrantPath, true); assert.equal(L.shadows, 'high'); assert.equal(L.rd, 16); assert.equal(L.mode, 'looks');
  const P = modeSettings('performance'); assert.equal(P.quality, 'classic'); assert.equal(P.vibrantPath, false); assert.equal(P.look, 'classic');
  assert.equal(GRAPHICS_ORDER[0], 'classic'); assert.ok(GRAPHICS_PRESETS.classic && GRAPHICS_PRESETS.vibrant);
});
test('a first run (nothing saved) starts on the baseline', () => {
  const { settings: s, refreshed } = migrateSettings({}); assert.ok(refreshed); assert.equal(s.quality, 'classic'); assert.equal(s.vol, 0.7);
});
