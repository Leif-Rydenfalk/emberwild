// Verification tests for Aetherplant Rust/WASM parametric synth, 14 bio-acoustic bird species,
// 24 Emberwild parametric SFX, 8 Heavenly Shimmer Reverb IRs, WAV export, and 15 built-in symphonies/songs.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as core from '../src/core/core.js';
import {
  AETHER_PRESETS, BIRD_SPECIES, SFX_PRESETS, REVERB_IR_NAMES,
  packParams64, encodeWav,
} from '../src/audio/aetherplant.js';
import { AETHER_SONGS } from '../src/audio/aetherplant-songs.js';

const ok = await core.ready();

function assertValidStereo(stereo, label) {
  assert.ok(stereo && stereo.left && stereo.right, `${label}: stereo output`);
  assert.ok(stereo.left.length > 100, `${label}: non-trivial length (${stereo.left.length})`);
  assert.equal(stereo.left.length, stereo.right.length, `${label}: L/R length match`);
  let peak = 0;
  for (let i = 0; i < stereo.left.length; i++) {
    const l = stereo.left[i], r = stereo.right[i];
    assert.ok(Number.isFinite(l) && Number.isFinite(r), `${label}: finite samples`);
    peak = Math.max(peak, Math.abs(l), Math.abs(r));
  }
  assert.ok(peak > 0.005 && peak <= 1.05, `${label}: audible bounded peak (${peak.toFixed(4)})`);
}

test('Rust WASM synth exports are loaded', () => {
  assert.ok(ok, 'core_bg.wasm loaded');
  assert.ok(core.hasSynth(), 'synth_render_voice exported');
});

test('all 15 parametric synth presets render finite, audible stereo audio in Rust/WASM', () => {
  for (const [key, preset] of Object.entries(AETHER_PRESETS)) {
    const p64 = packParams64(preset);
    const st = core.synthRenderVoice(p64, 22050, 261.63, 0.45, 0.85, 42);
    assertValidStereo(st, `preset:${key}`);
  }
});

test('all 14 bio-acoustic bird species render finite, audible stereo chirps in Rust/WASM', () => {
  for (const [key, b] of Object.entries(BIRD_SPECIES)) {
    const st = core.synthRenderBird(
      22050, b.baseFreq, b.sweep, b.contour,
      b.trillRate, b.trillDepth, b.syllables, b.spacing,
      b.sylDur, b.brightness, b.breath, 1337,
    );
    assertValidStereo(st, `bird:${key}`);
  }
});

test('all 24 Emberwild parametric SFX render finite, audible stereo audio in Rust/WASM', () => {
  for (const [key, s] of Object.entries(SFX_PRESETS)) {
    const st = core.synthRenderSfx(
      22050, s.kind, s.pitch, Math.min(s.dur, 0.8),
      s.resonance, s.grit, s.brightness, 777,
    );
    assertValidStereo(st, `sfx:${key}`);
  }
});

test('all 8 Heavenly Shimmer & Acoustic Reverb IRs render cleanly in Rust/WASM', () => {
  for (let i = 0; i < REVERB_IR_NAMES.length; i++) {
    const st = core.synthRenderReverbIR(22050, i, 1.2, 0.65, 0.65);
    assertValidStereo(st, `reverbIR:${i}`);
  }
});

test('16-bit PCM WAV encoder produces valid RIFF/WAVE header', async () => {
  const st = core.synthRenderBird(22050, 2750, 1.38, 2, 22, 0.35, 3, 0.14, 0.1, 0.3, 0.05, 99);
  const blob = encodeWav(st.left, st.right, 22050);
  const ab = await blob.arrayBuffer();
  const header = new TextDecoder().decode(new Uint8Array(ab, 0, 4));
  const wave = new TextDecoder().decode(new Uint8Array(ab, 8, 4));
  assert.equal(header, 'RIFF');
  assert.equal(wave, 'WAVE');
  assert.equal(ab.byteLength, 44 + st.left.length * 4);
});

test('all 15 symphonies and songs reference valid presets and 4x16 grids', () => {
  const keys = Object.keys(AETHER_SONGS);
  assert.ok(keys.length >= 15, `expected >=15 songs, got ${keys.length}`);
  for (const [k, s] of Object.entries(AETHER_SONGS)) {
    assert.ok(AETHER_PRESETS[s.preset], `${k}: valid preset ${s.preset}`);
    if (s.padPreset) assert.ok(AETHER_PRESETS[s.padPreset], `${k}: valid padPreset ${s.padPreset}`);
    assert.equal(s.lead.length, 4, `${k}: 4 bars`);
    assert.equal(s.chords.length, 4, `${k}: 4 chords`);
    assert.equal(s.bassRoots.length, 4, `${k}: 4 bass roots`);
    for (let b = 0; b < 4; b++) assert.equal(s.lead[b].length, 16, `${k}: bar ${b} has 16 steps`);
  }
});

// ---------------------------------------------------------------- aetherplant 86debce (2026-11-28 merge)
test('the merged Alpha Dark presets, the five dark songs, the physical foley and the Dread mixers are in the core', () => {
  for (const k of ['alphaPluck', 'moogBass', 'darkTapePad']) assert.ok(AETHER_PRESETS[k], 'preset ' + k);
  for (const k of ['elegyOfDeath', 'mollAbyss', 'moogCityAlpha', 'oxygeneCave', 'subwooferDark']) { const s = AETHER_SONGS[k]; assert.ok(s, 'song ' + k); assert.ok(AETHER_PRESETS[s.preset] && AETHER_PRESETS[s.padPreset] && (!s.bassPreset || AETHER_PRESETS[s.bassPreset]), k + ' presets'); }
  assert.equal(REVERB_IR_NAMES[0], 'Long Concert Hall'); assert.equal(REVERB_IR_NAMES[2], 'Grand Stone Cathedral');
  if (!ok) return;
  assertValidStereo(core.synthRenderMaterial(44100, 2, 2, 1, 1, 7), 'foley: breaking wood');
  assertValidStereo(core.synthRenderMaterial(44100, 10, 2, 1, 1, 7), 'foley: shattering glass');
  assert.ok(core.hasDread(), 'dread mixers exported');
  const t0 = Date.now(), d = core.synthRenderDreadTrack(22050, 3, 4, 0.9, 0.7); assertValidStereo(d, 'dread track 4 s');
  console.log(`  dread 4 s at 22050 Hz rendered in ${Date.now() - t0} ms (worker only)`);
  const hall = core.synthLongHall(d.left.subarray(0, 22050), d.right.subarray(0, 22050), 22050, 6, 0.8); assertValidStereo(hall, 'long hall in place');
});
