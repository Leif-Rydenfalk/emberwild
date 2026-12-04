// The synth render worker (src/audio/render.js): catalogue sounds, mood sounds, reverb impulses, the music
// player's notes, chords and drums (player.js) and whole Dread tracks, rendered with its own wasm core and
// posted back as channel data (transferred, not copied). Nothing here ever runs on the main thread.
import * as core from './core/core.js';
import { catalogBuffer, BY_ID } from './audio/catalog.js';
import { renderMood } from './audio/mood.js';
import { renderReverbIRBuffer, renderBirdBuffer, renderSfxBuffer, renderVoiceBuffer } from './audio/aetherplant.js';
import { renderChordBuffer, renderDrumBuffer, renderDreadBuffer } from './audio/player.js';
import { chordSpec, renderChoir } from './audio/choir.js';
import { momentBuffer } from './audio/moments.js';
import { arcanaBuffer } from './audio/arcana.js';
import { ghostBuffer } from './audio/ghost.js';   // ghost voices (README "Horror monsters")
import { foleyBuffer } from './audio/foleyplay.js';   // wood break, crossbow (src/foley, 10-45 ms)
import { loopJob } from './audio/loopsynth.js';   // the ambience's procedural loops (audio/loopjobs.js)
const ctxOf = (sr) => ({ sampleRate: sr, createBuffer(n, len, r = sr) { const d = Array.from({ length: n }, () => new Float32Array(len)); return { numberOfChannels: n, length: len, sampleRate: r, duration: len / r, getChannelData: (c) => d[c] }; } });
let ready = null;
const ensureReady = (mod = null) => (ready ||= core.ready(mod).catch(() => false));
self.onmessage = async (e) => {
  if (e.data?.t === 'wasm') { ensureReady(e.data.wasmModule || null); return; }
  const { id, sr, job } = e.data; await ensureReady();
  let b = null;
  try {
    const ctx = ctxOf(sr);
    if (job.kind === 'cat') { if (job.entry && !BY_ID[job.entry.id]) BY_ID[job.entry.id] = job.entry; b = catalogBuffer(ctx, job.entry?.id || job.cid, job.pick); }
    else if (job.kind === 'mood') b = renderMood(ctx, job.mid, job.seed);
    else if (job.kind === 'ir') b = renderReverbIRBuffer(ctx, ...job.args);
    else if (job.kind === 'bird') b = renderBirdBuffer(ctx, job.key, job.seed);
    else if (job.kind === 'sfx') b = renderSfxBuffer(ctx, job.key, job.seed);
    else if (job.kind === 'voice') b = renderVoiceBuffer(ctx, job.preset, job.freq, job.dur, job.vel ?? 0.82, job.seed ?? 1, false);
    else if (job.kind === 'chord') b = renderChordBuffer(ctx, job.preset, job.freqs, job.dur, job.vel ?? 0.7, job.seed ?? 1);
    else if (job.kind === 'drum') b = renderDrumBuffer(ctx, job.drum, job.pitch ?? 1, job.dur ?? 0.5, job.punch ?? 0.6, job.seed ?? 1);
    else if (job.kind === 'dread') b = renderDreadBuffer(ctx, job);
    else if (job.kind === 'foley') b = foleyBuffer(ctx, job.key, job.seed ?? 101);
    else if (job.kind === 'choir') b = renderChoir(ctx, chordSpec(job.seed, job.family));   // a caller's chord loop (audio/callers.js, ~300 ms)
    else if (job.kind === 'loop') b = loopJob(ctx, job);   // wind, rain patter, far water, the drone, the pressure hum (audio/loopjobs.js, 10-90 ms)
    else if (job.kind === 'moment') b = momentBuffer(ctx, job);
    else if (job.kind === 'ghost') b = ghostBuffer(ctx, job.key, Math.max(0, Math.round(((job.seed ?? 101) - 101) / 7919)));
    else if (job.kind === 'arcana') b = arcanaBuffer(ctx, job.key, Math.max(0, Math.round(((job.seed ?? 101) - 101) / 7919)));   // the magic places' sounds (audio/arcana.js, 20-60 ms)   // the UI and moment sounds (audio/moments.js, 5-300 ms)
  } catch { b = null; }
  const ch = b ? Array.from({ length: b.numberOfChannels }, (_, i) => b.getChannelData(i)) : null;
  self.postMessage({ id, sr: b?.sampleRate || sr, ch }, ch ? ch.map(d => d.buffer) : []);
};
