// The synth render worker (src/audio/render.js): catalogue sounds, mood sounds and reverb impulses rendered
// with its own wasm core, posted back as channel data (transferred, not copied).
import * as core from './core/core.js';
import { catalogBuffer, BY_ID } from './audio/catalog.js';
import { renderMood } from './audio/mood.js';
import { renderReverbIRBuffer, renderBirdBuffer, renderSfxBuffer } from './audio/aetherplant.js';
const ctxOf = (sr) => ({ sampleRate: sr, createBuffer(n, len, r = sr) { const d = Array.from({ length: n }, () => new Float32Array(len)); return { numberOfChannels: n, length: len, sampleRate: r, duration: len / r, getChannelData: (c) => d[c] }; } });
const ready = core.ready().catch(() => false);
self.onmessage = async (e) => {
  const { id, sr, job } = e.data; await ready;
  let b = null;
  try {
    const ctx = ctxOf(sr);
    if (job.kind === 'cat') { if (job.entry && !BY_ID[job.entry.id]) BY_ID[job.entry.id] = job.entry; b = catalogBuffer(ctx, job.entry?.id || job.cid, job.pick); }
    else if (job.kind === 'mood') b = renderMood(ctx, job.mid, job.seed);
    else if (job.kind === 'ir') b = renderReverbIRBuffer(ctx, ...job.args);
    else if (job.kind === 'bird') b = renderBirdBuffer(ctx, job.key, job.seed);
    else if (job.kind === 'sfx') b = renderSfxBuffer(ctx, job.key, job.seed);
  } catch { b = null; }
  const ch = b ? Array.from({ length: b.numberOfChannels }, (_, i) => b.getChannelData(i)) : null;
  self.postMessage({ id, sr: b?.sampleRate || sr, ch }, ch ? ch.map(d => d.buffer) : []);
};
