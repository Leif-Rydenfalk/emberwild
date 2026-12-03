// The music player: plays the Aetherplant catalogue songs (aetherplant-songs.js, Leif's Mac sessions) inside the
// game. Every note, chord, bass hit and drum is a buffer rendered by the Rust synth in the worker (render.js:
// never on the main thread; in node the renders are synchronous) and plays through one AudioBufferSourceNode
// (2 nodes) on the music bus, so a whole song costs ~8 voices and stays under the music cap. A track has its
// own gain (crossfades: two tracks overlap for a few seconds), an intensity (0..1: pads and lead only, then
// bass, then drums) that the director (director.js) moves with the situation, and a length in loops.
// Modes: dynamic (the director chooses), shuffle (any song, short gaps), off.
import { SONGS } from './aetherplant-songs.js';
import { AETHER_PRESETS, renderVoiceBuffer, hasWasmSynth } from './aetherplant.js';
import { asyncRenders, requestRender } from './render.js';
import * as core from '../core/core.js';
import { RECORDED, urlOf } from './recorded.js';
const canStream = () => typeof Audio !== 'undefined';

const R = Math.random, range = (a, b) => a + R() * (b - a);
export const midiHz = (m) => 440 * Math.pow(2, (m - 69) / 12);
const PENDING = Symbol('pending');
// drum letters in the songs' grids -> the Rust drum kinds (DRUM_NAMES order)
export const DRUMS = { K: 0, HK: 1, S: 2, R: 3, H: 4, O: 5, T: 6, A: 7 };
const DRUM_PITCH = { K: 1, HK: 1.15, S: 1, R: 1, H: 1, O: 1, T: 0.8, A: 1 };
const q = (x, s) => Math.round(x / s) * s;

// ---------------------------------------------------------------- renders (also used by the worker)
function stereoBuf(ctx, st, sr) {
  if (!st?.left?.length) return null;
  const b = ctx.createBuffer(2, st.left.length, sr); b.getChannelData(0).set(st.left); b.getChannelData(1).set(st.right || st.left); return b;
}
// a chord as one buffer: the notes summed, a little spread, normalised by their count
export function renderChordBuffer(ctx, preset, freqs, dur, vel = 0.7, seed = 1) {
  if (!ctx || !core.hasSynth() || !AETHER_PRESETS[preset] || !freqs?.length) return null;
  const sr = ctx.sampleRate || 44100; let out = null, n = 0;
  for (let i = 0; i < freqs.length; i++) {
    const b = renderVoiceBuffer(ctx, preset, freqs[i], dur, vel * (i === 0 ? 1 : 0.8), seed + i * 31, false); if (!b) continue;
    if (!out) out = ctx.createBuffer(2, b.length + sr * 0.2, sr);
    const off = Math.floor(i * 0.035 * sr);
    for (let ch = 0; ch < 2; ch++) { const d = out.getChannelData(ch), s = b.getChannelData(Math.min(ch, b.numberOfChannels - 1)); const m = Math.min(s.length, d.length - off); for (let k = 0; k < m; k++) d[k + off] += s[k]; }
    n++;
  }
  if (!out) return null;
  const g = 1 / Math.sqrt(n);
  for (let ch = 0; ch < 2; ch++) { const d = out.getChannelData(ch); for (let k = 0; k < d.length; k++) d[k] *= g; }
  return out;
}
export function renderDrumBuffer(ctx, drum, pitch = 1, dur = 0.5, punch = 0.6, seed = 1) {
  if (!ctx || !core.hasSynth()) return null;
  const kind = DRUMS[drum] ?? 0, sr = ctx.sampleRate || 44100;
  return stereoBuf(ctx, core.synthRenderDrum?.(sr, kind, pitch * (DRUM_PITCH[drum] || 1), dur, punch, seed), sr);
}
// a stretch of the Rust Dread Symphony / DnB Dread mixer (aetherplant 86debce), at 22050 Hz: seconds to render,
// so only ever in the worker; looped as the dark bed under evil places and the Ember Realm
export function renderDreadBuffer(ctx, job) {
  if (!ctx || !core.hasDread?.()) return null;
  const sr = 22050, f = job.dnb ? core.synthRenderDnbDread : core.synthRenderDreadTrack;
  return stereoBuf(ctx, f?.(sr, job.seed ?? 42, Math.min(90, job.dur || 45), job.darkness ?? 0.82, job.danger ?? 0.7), sr);
}

// ---------------------------------------------------------------- the song's parts, per bar
// what a song plays in one bar at a given intensity: [{ at (steps), kind, preset, midi | midis, dur (s), vel, g }]
export function barEvents(song, bar, stepDur, intensity = 0.5) {
  const ev = [], chords = song.chords || [], chord = chords[bar % Math.max(1, chords.length)], nb = song.lead?.length || 1;
  const leadBar = song.lead?.[bar % nb] || [];
  if (chord) {   // the pad: root, fifth and the top colour tone, as one voice
    ev.push({ at: 0, kind: 'chord', preset: song.padPreset || 'symphonyStrings', midis: [chord[0], chord[1], chord[chord.length - 1]], dur: q(stepDur * 15, 0.25), vel: 0.72, g: 0.34 });
    if (song.pianoArp && intensity > 0.25) for (let s = 0; s < 16; s += 2) {
      const ai = (s / 2) % song.pianoArp.length;
      ev.push({ at: s, kind: 'note', preset: 'grandPiano', midi: chord[0] + song.pianoArp[ai], dur: q(stepDur * 4.5, 0.25), vel: ai === 0 ? 0.85 : 0.62, g: 0.42 * (0.6 + intensity * 0.4) });
    }
  }
  for (let s = 0; s < 16; s++) {
    for (const r of leadBar[s] || []) { const row = song.rows?.[r]; if (row) ev.push({ at: s, kind: 'note', preset: song.preset || 'feltPiano', midi: row.midi, dur: q(stepDur * 2.2, 0.25), vel: s % 4 === 0 ? 0.92 : 0.75, g: 0.68 }); }
    const bp = song.bassPattern?.[s];
    if (bp && intensity > 0.4 && song.bassRoots?.length) ev.push({ at: s, kind: 'bass', preset: song.bassPreset || (song.hardBass ? 'aetherBass' : 'subWarmBass'), midi: song.bassRoots[bar % song.bassRoots.length] + (bp === 2 ? 12 : 0), dur: q(stepDur * 1.4, 0.25), vel: bp >= 2 ? 0.9 : 0.75, g: song.hardBass ? 0.55 : 0.45 });
    const hits = song.drums?.[s];
    if (hits?.length && intensity > 0.62) for (const h of hits) { if (intensity < 0.85 && (h === 'H' || h === 'O')) continue; ev.push({ at: s, kind: 'drum', drum: h, dur: h === 'O' ? 0.3 : 0.5, g: /K/.test(h) ? 0.5 : h === 'S' ? 0.3 : 0.14 }); }
  }
  return ev;
}
// the render job (and cache key) for an event
export function jobOf(ev, sr) {
  if (ev.kind === 'chord') return { kind: 'chord', preset: ev.preset, freqs: ev.midis.map(midiHz), dur: ev.dur, vel: ev.vel, key: `chord:${ev.preset}:${ev.midis.join('.')}:${ev.dur}:${sr | 0}` };
  if (ev.kind === 'drum') return { kind: 'drum', drum: ev.drum, dur: ev.dur, key: `drum:${ev.drum}:${sr | 0}` };
  return { kind: 'voice', preset: ev.preset, freq: midiHz(ev.midi), dur: ev.dur, vel: ev.vel, key: `voice:${ev.preset}:${ev.midi}:${ev.dur}:${sr | 0}` };
}

export class SongPlayer {
  constructor(A) {
    this.A = A; this.track = null; this.old = null; this.cache = new Map(); this.max = 96; this.gen = 0;
    this.intensity = 0.5; this.onChange = null; this.history = []; this.dread = null; this.played = 0;
  }
  get playing() { return !!this.track; }
  get title() { return this.track ? SONGS[this.track.key]?.name || RECORDED[this.track.key]?.name || this.track.key : this.dread ? 'Dread Symphony (Rust mixer)' : ''; }
  get keys() { return canStream() ? [...Object.keys(SONGS), ...Object.keys(RECORDED)] : Object.keys(SONGS); }
  // ---------- buffers: cached per render job; asked from the worker (browser) or rendered now (node)
  buf(job) {
    const c = this.cache.get(job.key);
    if (c && c !== PENDING) { this.cache.delete(job.key); this.cache.set(job.key, c); return c; }
    if (c === PENDING) return null;
    const ctx = this.A.ctx; if (!ctx) return null;
    if (asyncRenders()) {
      this.cache.set(job.key, PENDING);
      const ok = requestRender(ctx, job, (b) => { if (this.cache.get(job.key) === PENDING) { if (b) this.cache.set(job.key, b); else this.cache.delete(job.key); } });
      if (!ok) this.cache.delete(job.key);
      return null;
    }
    let b = null;
    try {
      if (job.kind === 'chord') b = renderChordBuffer(ctx, job.preset, job.freqs, job.dur, job.vel);
      else if (job.kind === 'drum') b = renderDrumBuffer(ctx, job.drum, 1, job.dur);
      else b = renderVoiceBuffer(ctx, job.preset, job.freq, job.dur, job.vel, 1, false);
    } catch { b = null; }
    if (b) { this.cache.set(job.key, b); if (this.cache.size > this.max) { const k = this.cache.keys().next().value; if (this.cache.get(k) !== PENDING) this.cache.delete(k); } }
    return b;
  }
  // ask for every buffer of a song ahead of time; returns the share that is ready (1 = all)
  warm(key, intensity = 1) {
    if (RECORDED[key]) return this.preload(key);
    const song = SONGS[key]; if (!song || !this.A.ctx) return 0;
    const sr = this.A.ctx.sampleRate, stepDur = 60 / (song.bpm || 90) / 4, seen = new Set(); let n = 0, ready = 0;
    for (let bar = 0; bar < (song.lead?.length || 1); bar++) for (const ev of barEvents(song, bar, stepDur, intensity)) {
      const job = jobOf(ev, sr); if (seen.has(job.key)) continue; seen.add(job.key); n++;
      if (this.buf(job)) ready++;
    }
    return n ? ready / n : 1;
  }
  // ---------- tracks
  // start a song: it fades in over `fade` s while the one playing fades out (a crossfade), loops times through
  play(key, { fade = 2.5, loops = 0, intensity } = {}) {
    if (RECORDED[key]) return this.playRecorded(key, fade);
    const A = this.A, song = SONGS[key]; if (!song || !A.ctx) return false;
    if (intensity !== undefined) this.intensity = intensity;
    this.stopDread(fade);
    if (this.track) this.fadeOut(this.track, fade);
    if (!A.bedAlloc(1)) return false;
    const gain = A.mk('gain'); gain.gain.value = 0.0001; gain.connect(A.musicBus);
    const now = A.now(), stepDur = 60 / (song.bpm || 90) / 4;
    const t = { key, song, gain, gen: ++this.gen, bar: 0, next: now + 0.3, stepDur, loops: loops || (2 + ((R() * 3) | 0)), nbars: song.lead?.length || 1, started: now, done: false };
    gain.gain.setTargetAtTime(1, now, Math.max(0.05, fade / 3));
    this.track = t; this.played++;
    this.history.push(key); if (this.history.length > 8) this.history.shift();
    this.onChange?.(this);
    return true;
  }
  fadeOut(t, fade = 2.5) {
    const A = this.A, now = A.now();
    t.done = true; t.gen = -1; A.cancel('song:' + t.key);
    t.gain.gain.cancelScheduledValues(now); t.gain.gain.setTargetAtTime(0.0001, now, Math.max(0.05, fade / 3));
    const old = this.old; if (old) this.free(old);
    this.old = t; this.oldAt = now + fade + 0.5;
  }
  free(t) { if (t.rec) { try { t.el.pause(); t.el.removeAttribute('src'); t.el.load(); } catch {} try { t.src.disconnect(); } catch {} } try { t.gain.disconnect(); } catch {} this.A.bedFree(1); if (this.old === t) this.old = null; }
  stop(fade = 2.5) { if (this.track) { this.fadeOut(this.track, fade); this.track = null; this.onChange?.(this); } this.stopDread(fade); }
  // ---------- recorded tracks (recorded.js): streamed Opus files, one media source + one gain (2 nodes)
  preload(key) {
    if (!canStream()) return 1;                                   // node / no media: nothing to wait for (play() refuses)
    if (this.pre?.key !== key) { const el = new Audio(); el.preload = 'auto'; el.crossOrigin = 'anonymous'; el.src = urlOf(key); this.pre = { key, el }; }
    const el = this.pre.el; return el.error ? 1 : el.readyState >= 3 ? 1 : 0.3;   // an error: play() skips it at once
  }
  playRecorded(key, fade = 2.5) {
    const A = this.A; if (!canStream() || !A.ctx?.createMediaElementSource) return false;
    let el = this.pre?.key === key ? this.pre.el : null; this.pre = null;
    if (!el) { el = new Audio(); el.preload = 'auto'; el.crossOrigin = 'anonymous'; el.src = urlOf(key); }
    if (el.error) return false;
    this.stopDread(fade);
    if (this.track) this.fadeOut(this.track, fade);
    if (!A.bedAlloc(1)) return false;
    let src; try { src = A.ctx.createMediaElementSource(el); } catch { A.bedFree(1); return false; }
    const gain = A.mk('gain'); gain.gain.value = 0.0001; src.connect(gain); gain.connect(A.musicBus);
    const now = A.now(), t = { key, rec: true, el, src, gain, gen: ++this.gen, started: now, done: false };
    gain.gain.setTargetAtTime(1, now, Math.max(0.05, fade / 3));
    const end = (skipped) => { if (this.track !== t) return; this.fadeOut(t, skipped ? 0.3 : 3); this.track = null; this.onChange?.(this); this.ended?.(key, skipped); };
    el.onended = () => end(false); el.onerror = () => end(true);
    el.play()?.catch?.(() => end(true));
    this.track = t; this.played++;
    this.history.push(key); if (this.history.length > 8) this.history.shift();
    this.onChange?.(this);
    return true;
  }
  // a bar of events into the scheduler, a bar ahead
  scheduleBar(t) {
    const A = this.A, song = t.song, tb = t.next, gen = t.gen, ev = barEvents(song, t.bar, t.stepDur, this.intensity);
    for (const e of ev) {
      const at = tb + e.at * t.stepDur + (e.kind === 'note' ? range(-0.01, 0.015) : 0);
      A.later(at, (tt) => { if (t.gen === gen && !t.done) this.hit(t, e, Math.max(tt, at)); }, 'song:' + t.key);
    }
    t.next = tb + 16 * t.stepDur; t.bar++;
    if (t.bar >= t.nbars * t.loops) { t.ending = t.next; }
  }
  hit(t, e, at) {
    const A = this.A, job = jobOf(e, A.ctx.sampleRate), b = this.buf(job);
    const important = e.kind === 'chord' || e.kind === 'bass' || (e.kind === 'note' && e.preset === t.song.preset);
    if (!important && A.musicN > 16) return;                 // the music cap is near: ornaments go first
    const v = A.voice(1, null, 0, e.g * (e.kind === 'drum' ? 1 : 0.55 + this.intensity * 0.45), 'music', { at }); if (!v) return;
    v.dest = t.gain;
    if (b) A.sample(v, v.t, b, { g: 1 });
    else if (e.kind === 'note' || e.kind === 'bass') {    // nothing rendered yet: a plain tone keeps the melody going
      const f = midiHz(e.midi); A.osc(v, v.t, { f, dur: Math.min(e.dur, 1.2), w: e.kind === 'bass' ? 'sine' : 'triangle', g: e.kind === 'bass' ? 0.5 : 0.3, att: 0.006, env: 'perc' });
    } else if (e.kind === 'chord') { for (const m of e.midis) A.osc(v, v.t, { f: midiHz(m), dur: e.dur, w: 'sine', g: 0.14, att: e.dur * 0.3, env: 'hold' }); }
    A.done(v);
  }
  tick() {
    const A = this.A; if (!A.ctx) return;
    const now = A.now(), t = this.track;
    if (this.old && now > this.oldAt) this.free(this.old);
    if (t && !t.rec) {
      while (!t.ending && t.next - now < 16 * t.stepDur + 0.5) this.scheduleBar(t);     // a bar ahead
      if (t.ending && now > t.ending + 1) { this.fadeOut(t, 4); this.track = null; this.onChange?.(this); this.ended?.(t.key); }
    }
    if (this.dread) this.tickDread(now);
  }
  // skip: the current song fades fast; whoever drives the player picks the next
  skip() { if (this.track) { const k = this.track.key; this.fadeOut(this.track, 1.2); this.track = null; this.onChange?.(this); this.ended?.(k, true); } else if (this.dread) { this.stopDread(1.2); this.ended?.('dread', true); } }
  setIntensity(x) { this.intensity = Math.max(0, Math.min(1, x)); }
  // ---------- the Dread mixer: a long Rust-rendered stretch looped as a bed (evil places, the Ember Realm's dark set)
  playDread({ dnb = false, darkness = 0.85, danger = 0.6, seed = (R() * 1e6) | 0, level = 0.5 } = {}) {
    const A = this.A; if (!A.ctx || this.dread) return false;
    if (asyncRenders() && !core.hasDread?.() && !hasWasmSynth()) return false;
    const key = `dread:${dnb ? 1 : 0}:${Math.round(darkness * 10)}:${Math.round(danger * 10)}:${seed % 4}`;
    this.dread = { key, buf: null, src: null, gain: null, level, dnb, started: A.now(), until: A.now() + 240, pend: true };
    const start = (b) => { if (!this.dread || this.dread.key !== key) return; this.dread.pend = false; if (!b) { this.dread = null; return; } this.dread.buf = b; this.startDread(); };
    const c = this.cache.get(key);
    if (c && c !== PENDING) start(c);
    else if (asyncRenders()) { if (c !== PENDING) { this.cache.set(key, PENDING); if (!requestRender(A.ctx, { kind: 'dread', dnb, darkness, danger, seed: seed % 4 + 11, dur: 40 }, (b) => { if (b) this.cache.set(key, b); else this.cache.delete(key); start(b); })) start(null); } }
    else { let b = null; try { b = renderDreadBuffer(A.ctx, { dnb, darkness, danger, seed: seed % 4 + 11, dur: 4 }); } catch {} if (b) this.cache.set(key, b); start(b); }   // node (tests, the reel): a short stretch, rendered now
    return true;
  }
  startDread() {
    const A = this.A, d = this.dread; if (!d?.buf || d.src) return;
    if (!A.bedAlloc(3)) { this.dread = null; return; }
    const src = A.mk('src'), g = A.mk('gain'), lp = A.mk('filter'); src.buffer = d.buf; src.loop = true; src.loopStart = 0.5; src.loopEnd = Math.max(1, d.buf.duration - 0.5);
    lp.type = 'lowpass'; lp.frequency.value = 6000; g.gain.value = 0.0001; src.connect(lp); lp.connect(g); g.connect(A.musicBus);
    const now = A.now(); src.start(now, 0.5); g.gain.setTargetAtTime(d.level, now, 2.5);
    d.src = src; d.gain = g; this.onChange?.(this);
  }
  tickDread(now) { const d = this.dread; if (d && !d.pend && d.src && now > d.until) { this.stopDread(6); this.ended?.('dread'); } }
  stopDread(fade = 3) {
    const d = this.dread; if (!d) return; this.dread = null;
    if (d.src) { const A = this.A, now = A.now(); d.gain.gain.setTargetAtTime(0.0001, now, fade / 3); try { d.src.stop(now + fade + 0.3); } catch {} const h = setTimeout?.(() => { try { d.gain.disconnect(); } catch {} A.bedFree(3); }, (fade + 0.5) * 1000); h?.unref?.(); }
    this.onChange?.(this);
  }
}
