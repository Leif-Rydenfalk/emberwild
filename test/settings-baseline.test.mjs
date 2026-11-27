// The settings baseline (src/settings_baseline.js): one refresh per SETTINGS_V, the player's own choices kept.
import test from 'node:test';
import assert from 'node:assert/strict';
import { migrateSettings, baseline, SETTINGS_V } from '../src/settings_baseline.js';

test('old settings are rebuilt from the baseline once; key bindings, volume, GUI scale and accessibility stay', () => {
  const old = { look: 'classic', rd: 4, fov: 95, music: 0.8, bloom: 0, clouds: false, vol: 0.3, gui: 3, sens: 1.4, cbAids: true, cbPalette: 'deut', wp7: { keymap: { jump: 'KeyK' }, reducedMotion: true }, lookV: 2 };
  const { settings: s, refreshed } = migrateSettings(old);
  assert.ok(refreshed); assert.equal(s.settingsV, SETTINGS_V);
  assert.equal(s.look, 'cinematic'); assert.equal(s.rd, 16); assert.equal(s.quality, 'vibrant'); assert.equal(s.vibrantPath, true); assert.equal(s.shadows, 'high'); assert.equal(s.cloudStyle, 'volumetric'); assert.equal(s.fov, 75); assert.equal(s.music, 0); assert.equal(s.musicOn, false); assert.equal(s.brightness, 0.3);
  assert.equal(s.clouds, true); assert.equal(s.bloom, 0.6); assert.equal(s.autoBundle, true); assert.equal(s.adaptive, true); assert.equal(s.bobAmt, 0.5);
  assert.equal(s.vol, 0.3); assert.equal(s.gui, 3); assert.equal(s.sens, 1.4); assert.equal(s.cbAids, true); assert.equal(s.cbPalette, 'deut');
  assert.deepEqual(s.wp7, { keymap: { jump: 'KeyK' }, reducedMotion: true }, 'key bindings and accessibility options untouched');
  const again = migrateSettings({ ...s, rd: 9 }); assert.equal(again.refreshed, false); assert.equal(again.settings.rd, 9, 'later changes are the player\'s own');
});
test('phones and tablets: a lighter baseline, their own render scale kept', () => {
  const { settings: s } = migrateSettings({ scale: 0.65, rd: 4 }, { mobile: true });
  assert.equal(s.rd, 8); assert.equal(s.scale, 0.65); assert.equal(s.quality, 'high'); assert.equal(s.shadows, 'high'); assert.equal(s.fpsCap, 30);
  assert.equal(baseline(false).quality, 'vibrant'); assert.equal(baseline(false).rd, 16);
});
test('a first run (nothing saved) starts on the baseline', () => {
  const { settings: s, refreshed } = migrateSettings({}); assert.ok(refreshed); assert.equal(s.look, 'cinematic'); assert.equal(s.vol, 0.7);
});
