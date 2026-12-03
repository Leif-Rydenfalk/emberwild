// The foley sounds in the game (src/audio/foleyplay.js): wood breaking and the crossbow play the physical models.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Audio } from '../src/audio.js';
import './fakeaudio.mjs';
import { materialSound } from '../src/audio/materials.js';
import { foleyBuffer, FOLEY_SFX, FOLEY_BREAK } from '../src/audio/foleyplay.js';

test('every foley name renders a buffer; breaking wood and the crossbow take a voice', () => {
  const a = new Audio(); a.start();
  for (const m of [...Object.values(FOLEY_SFX).map((f) => f.model), 'woodBreak']) assert.ok(foleyBuffer(a.ctx, m, 5).length > a.ctx.sampleRate / 2, m);
  const played = []; const sample = a.sample.bind(a); a.sample = (v, t, buf, s) => { played.push(buf.length / buf.sampleRate); return sample(v, t, buf, s); };
  for (const fam of Object.keys(FOLEY_BREAK)) materialSound(a, fam, 'break', {});
  a.sfx('crossbow_fire', {}); a.sfx('crossbow_load', {});
  assert.equal(played.length, 5, played.join(' '));
  assert.ok(played[4] > 1.4, 'the span is the long one');
});
