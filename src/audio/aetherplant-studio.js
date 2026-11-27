// Aetherplant Studio Controller — Phase Plant-style Parametric Modular Synth,
// 15 Symphonies & Piano Sequences, 14 Bio-Acoustic Bird Chirps, 24 Emberwild SFX,
// and Rust/WASM Heavenly Shimmer Reverb + 1-Click WAV Export.

import * as core from '../core/core.js';
import {
  AETHER_PRESETS, WAVETABLE_NAMES, REVERB_IR_NAMES,
  BIRD_SPECIES, BIRD_CONTOURS, SFX_PRESETS,
  initAetherWasm, packParams64, renderVoiceBuffer, renderBirdBuffer,
  renderSfxBuffer, renderReverbIRBuffer, encodeWav, clearVoiceCache,
} from './aetherplant.js';
import { AETHER_SONGS } from './aetherplant-songs.js';

const NUM_HARMONICS = 16;
const $ = (id) => document.getElementById(id);
const midiToFreq = (m) => 440 * Math.pow(2, (m - 69) / 12);

// =========================================================================
// 1. LIVE STATE
// =========================================================================
const state = {
  ...structuredClone(AETHER_PRESETS.heavenlyPiano),
  masterVol: 0.82,
  macroBright: 0.5,
  fxDistMode: 'tube', fxDistDrive: 0.18, fxDistMix: 0.15,
  chorusMix: 0.42, chorusRate: 0.55,
  delayMix: 0.28, delayFb: 0.44,
  verbIR: 0, verbShimmer: 0.68, verbDur: 3.8, verbFreeze: false, reverbMix: 0.68,
  hardBass: false,
};

const birdState = { ...BIRD_SPECIES.robin, key: 'robin' };
const sfxState = { ...SFX_PRESETS.enchantGlow, key: 'enchantGlow' };

let currentSongKey = 'heavenlySymphony';
let songData = structuredClone(AETHER_SONGS.heavenlySymphony);
let visibleBar = 0;
let autoFollowBar = true;
const trackEnabled = { lead: true, piano: true, pad: true, bass: true, drums: true, birds: true };

// =========================================================================
// 2. WEB AUDIO MASTER & SNAPIN FX RACK
// =========================================================================
let ctx = null;
let masterIn, chainIn, chainOut, compressor, masterGain, analyser;
let fxModules = {}, fxOrder = ['dist', 'chorus', 'delay', 'hybridVerb'];
let distShaper, distWet, distDry, chorusWet, chLfo, delayWet, delayL, delayR, delayFbL, delayFbR;
let convNode, verbWetGain, verbDryGain, algoFbGains = [];
let noiseBuffer = null;

function makeDistCurve(amount, mode = 'tube') {
  const n = 1024, c = new Float32Array(n), d = Math.max(0, Math.min(1, amount));
  for (let i = 0; i < n; i++) {
    const x = (i * 2) / n - 1;
    if (d < 0.01) c[i] = x;
    else if (mode === 'fold') { const g = 1 + d * 10; c[i] = Math.sin(x * g) * 0.85 + Math.tanh(x * g * 0.5) * 0.25; }
    else if (mode === 'clip') c[i] = Math.max(-0.9, Math.min(0.9, x * (1 + d * 20)));
    else if (mode === 'crush') { const st = Math.max(2, Math.round(24 * (1 - d * 0.88))); c[i] = Math.round(x * st) / st; }
    else { const g = 1 + d * 8; c[i] = Math.tanh(x * g) / Math.tanh(g); }
  }
  return c;
}

function rebuildReverbIR() {
  if (!ctx || !convNode) return;
  const ir = renderReverbIRBuffer(ctx, state.verbIR, state.verbDur, 0.65, state.verbShimmer);
  if (ir) convNode.buffer = ir;
}

function ensureAudio() {
  if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return; }
  const AC = window.AudioContext || window.webkitAudioContext;
  ctx = new AC();

  masterIn = ctx.createGain(); masterIn.gain.value = 0.88;
  chainIn = ctx.createGain(); chainOut = ctx.createGain();
  masterIn.connect(chainIn);

  // FX 1: Multi-Distortion
  {
    const inp = ctx.createGain(), out = ctx.createGain();
    distDry = ctx.createGain(); distWet = ctx.createGain();
    distShaper = ctx.createWaveShaper(); distShaper.oversample = '2x';
    inp.connect(distDry).connect(out);
    inp.connect(distShaper).connect(distWet).connect(out);
    fxModules.dist = { id: 'dist', label: 'Distortion', enabled: true, input: inp, output: out };
  }

  // FX 2: Stereo Chorus
  {
    const inp = ctx.createGain(), out = ctx.createGain();
    const dry = ctx.createGain(); dry.gain.value = 1;
    chorusWet = ctx.createGain();
    const dL = ctx.createDelay(0.1), dR = ctx.createDelay(0.1);
    dL.delayTime.value = 0.017; dR.delayTime.value = 0.023;
    chLfo = ctx.createOscillator(); chLfo.frequency.value = state.chorusRate;
    const depL = ctx.createGain(); depL.gain.value = 0.0042;
    const depR = ctx.createGain(); depR.gain.value = -0.0042;
    const pL = ctx.createStereoPanner(); pL.pan.value = -0.82;
    const pR = ctx.createStereoPanner(); pR.pan.value = 0.82;
    chLfo.connect(depL).connect(dL.delayTime);
    chLfo.connect(depR).connect(dR.delayTime);
    chLfo.start();
    inp.connect(dry).connect(out);
    inp.connect(dL).connect(pL).connect(chorusWet);
    inp.connect(dR).connect(pR).connect(chorusWet);
    chorusWet.connect(out);
    fxModules.chorus = { id: 'chorus', label: 'Chorus', enabled: true, input: inp, output: out };
  }

  // FX 3: Ping-Pong Delay
  {
    const inp = ctx.createGain(), out = ctx.createGain();
    const dry = ctx.createGain(); dry.gain.value = 1;
    delayWet = ctx.createGain();
    delayL = ctx.createDelay(2.0); delayR = ctx.createDelay(2.0);
    delayFbL = ctx.createGain(); delayFbR = ctx.createGain();
    const df = ctx.createBiquadFilter(); df.type = 'lowpass'; df.frequency.value = 3800;
    const pL = ctx.createStereoPanner(); pL.pan.value = -0.78;
    const pR = ctx.createStereoPanner(); pR.pan.value = 0.78;
    inp.connect(dry).connect(out);
    inp.connect(df).connect(delayL);
    delayL.connect(pL).connect(delayWet);
    delayL.connect(delayFbL).connect(delayR);
    delayR.connect(pR).connect(delayWet);
    delayR.connect(delayFbR).connect(delayL);
    delayWet.connect(out);
    fxModules.delay = { id: 'delay', label: 'Delay', enabled: true, input: inp, output: out };
  }

  // FX 4: Rust Heavenly Shimmer Hybrid Reverb (Convolution IR + Algorithmic Freeze Tank)
  {
    const inp = ctx.createGain(), out = ctx.createGain();
    verbDryGain = ctx.createGain(); verbDryGain.gain.value = 1.0;
    verbWetGain = ctx.createGain();
    convNode = ctx.createConvolver();
    const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 130;
    inp.connect(verbDryGain).connect(out);
    inp.connect(hp).connect(convNode).connect(verbWetGain).connect(out);

    // Freeze FDN tank
    algoFbGains = [];
    const tankClip = ctx.createWaveShaper(); tankClip.curve = makeDistCurve(0.2, 'tube');
    const algoOut = ctx.createGain(); algoOut.gain.value = 0.42;
    [0.031, 0.039, 0.047, 0.059].forEach((dt, i) => {
      const d = ctx.createDelay(0.2); d.delayTime.value = dt;
      const fb = ctx.createGain(); fb.gain.value = 0.0;
      const pan = ctx.createStereoPanner(); pan.pan.value = i % 2 === 0 ? -0.75 : 0.75;
      inp.connect(d);
      d.connect(fb).connect(tankClip).connect(d);
      d.connect(pan).connect(algoOut);
      algoFbGains.push(fb);
    });
    algoOut.connect(verbWetGain);
    fxModules.hybridVerb = { id: 'hybridVerb', label: 'Heavenly Reverb', enabled: true, input: inp, output: out };
  }

  compressor = ctx.createDynamicsCompressor();
  compressor.threshold.value = -10; compressor.ratio.value = 4; compressor.attack.value = 0.005;
  masterGain = ctx.createGain(); masterGain.gain.value = state.masterVol;
  analyser = ctx.createAnalyser(); analyser.fftSize = 1024; analyser.smoothingTimeConstant = 0.82;
  chainOut.connect(compressor).connect(masterGain).connect(analyser).connect(ctx.destination);

  noiseBuffer = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
  const nd = noiseBuffer.getChannelData(0);
  for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;

  rebuildFxChain();
  updateAllFx();
  rebuildReverbIR();
}

function rebuildFxChain() {
  if (!ctx || !chainIn) return;
  try { chainIn.disconnect(); } catch {}
  Object.values(fxModules).forEach(m => { try { m.output.disconnect(); } catch {} });
  let prev = chainIn;
  for (const id of fxOrder) {
    const m = fxModules[id];
    if (m && m.enabled) { prev.connect(m.input); prev = m.output; }
  }
  prev.connect(chainOut);
}

function updateAllFx() {
  if (!ctx || !distShaper) return;
  const now = ctx.currentTime;
  distShaper.curve = makeDistCurve(state.fxDistDrive, state.fxDistMode);
  distWet.gain.setTargetAtTime(state.fxDistMix, now, 0.02);
  distDry.gain.setTargetAtTime(1 - state.fxDistMix * 0.6, now, 0.02);
  chorusWet.gain.setTargetAtTime(state.chorusMix * 0.55, now, 0.02);
  chLfo.frequency.setTargetAtTime(state.chorusRate, now, 0.03);
  delayWet.gain.setTargetAtTime(state.delayMix * 0.68, now, 0.02);
  const beat = 60 / (Number($('bpmInput').value) || 96);
  delayL.delayTime.setTargetAtTime(beat * 0.75, now, 0.04);
  delayR.delayTime.setTargetAtTime(beat * 0.5, now, 0.04);
  delayFbL.gain.setTargetAtTime(state.delayFb, now, 0.04);
  delayFbR.gain.setTargetAtTime(state.delayFb * 0.92, now, 0.04);
  verbWetGain.gain.setTargetAtTime(state.reverbMix * 0.9, now, 0.02);
  const fb = state.verbFreeze ? 0.985 : 0.0;
  algoFbGains.forEach(g => g.gain.setTargetAtTime(fb, now, 0.04));
  masterGain.gain.setTargetAtTime(state.masterVol, now, 0.02);
}

// =========================================================================
// 3. VOICE PLAYBACK (RUST/WASM PARAMETRIC DSP)
// =========================================================================
function effectiveVoiceParams() {
  // Apply Brightness macro on top of base cutoff & spectral tilt
  const bOff = (state.macroBright - 0.5) * 2; // -1..+1
  return {
    ...state,
    cutoff: Math.max(120, Math.min(17000, state.cutoff * Math.pow(2, bOff * 1.4))),
    harmTilt: Math.max(-1, Math.min(1, state.harmTilt + bOff * 0.35)),
  };
}

function playPresetVoice(presetOrObj, midi, vel = 0.85, dur = 1.4, when = null, gainScale = 1.0) {
  ensureAudio();
  const t0 = when !== null ? when : ctx.currentTime;
  const freq = midiToFreq(midi);
  const buf = renderVoiceBuffer(ctx, presetOrObj, freq, dur, vel, (midi * 97 + 13) | 0, typeof presetOrObj === 'string');
  if (!buf) return () => {};
  const src = ctx.createBufferSource();
  src.buffer = buf;
  const g = ctx.createGain();
  g.gain.setValueAtTime(gainScale, t0);
  src.connect(g).connect(masterIn);
  src.start(t0);
  return () => {
    const tr = ctx.currentTime;
    g.gain.cancelScheduledValues(tr);
    g.gain.setValueAtTime(Math.max(0.001, g.gain.value), tr);
    g.gain.exponentialRampToValueAtTime(0.0001, tr + Math.max(0.06, state.rel * 0.45));
    try { src.stop(tr + Math.max(0.08, state.rel * 0.5)); } catch {}
  };
}

function triggerBass(midi, dur, when, punch = 1.0) {
  if (!trackEnabled.bass || !ctx) return;
  const f = midiToFreq(midi), hard = state.hardBass;
  const sub = ctx.createOscillator(); sub.type = 'sine'; sub.frequency.setValueAtTime(f * 0.5, when);
  const sg = ctx.createGain();
  sg.gain.setValueAtTime(0.0001, when);
  sg.gain.linearRampToValueAtTime(hard ? 0.34 : 0.24, when + 0.006);
  sg.gain.exponentialRampToValueAtTime(0.0001, when + dur + 0.06);
  sub.connect(sg).connect(compressor);
  sub.start(when); sub.stop(when + dur + 0.08);
  if (hard) {
    playPresetVoice('aetherBass', midi, 0.72 * Math.min(1.2, punch), dur, when, 0.65);
  }
}

function triggerDrum(type, when) {
  if (!trackEnabled.drums || !ctx || !type) return;
  if (type === 'K' || type === 'HK') {
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.frequency.setValueAtTime(type === 'HK' ? 185 : 140, when);
    o.frequency.exponentialRampToValueAtTime(42, when + 0.11);
    g.gain.setValueAtTime(type === 'HK' ? 0.52 : 0.44, when);
    g.gain.exponentialRampToValueAtTime(0.0001, when + 0.32);
    o.connect(g).connect(compressor); o.start(when); o.stop(when + 0.34);
  } else if (type === 'S') {
    const ns = ctx.createBufferSource(); ns.buffer = noiseBuffer;
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 1850;
    const g = ctx.createGain(); g.gain.setValueAtTime(0.24, when); g.gain.exponentialRampToValueAtTime(0.0001, when + 0.18);
    ns.connect(bp).connect(g).connect(masterIn); ns.start(when); ns.stop(when + 0.2);
  } else if (type === 'H' || type === 'O') {
    const ns = ctx.createBufferSource(); ns.buffer = noiseBuffer;
    const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 7200;
    const g = ctx.createGain(); const d = type === 'O' ? 0.2 : 0.05;
    g.gain.setValueAtTime(0.11, when); g.gain.exponentialRampToValueAtTime(0.0001, when + d);
    ns.connect(hp).connect(g).connect(compressor); ns.start(when); ns.stop(when + d + 0.02);
  }
}

function playBird(spec = birdState, when = null, gainVal = 0.85) {
  ensureAudio();
  const buf = renderBirdBuffer(ctx, spec, (Math.random() * 1e9) | 0);
  if (!buf) return;
  const src = ctx.createBufferSource(); src.buffer = buf;
  const g = ctx.createGain(); g.gain.value = gainVal;
  src.connect(g).connect(masterIn);
  src.start(when !== null ? when : ctx.currentTime);
}

function playSfx(spec = sfxState, when = null) {
  ensureAudio();
  const buf = renderSfxBuffer(ctx, spec, (Math.random() * 1e9) | 0);
  if (!buf) return;
  const src = ctx.createBufferSource(); src.buffer = buf;
  const g = ctx.createGain(); g.gain.value = 0.92;
  src.connect(g).connect(masterIn);
  src.start(when !== null ? when : ctx.currentTime);
}

// =========================================================================
// 4. SEQUENCER PLAYBACK (SYMPHONIES, PIANO ARPS, PADS, BIRDS, DRUMS)
// =========================================================================
let isPlaying = false, currentStep = 0, nextNoteTime = 0, schedTimer = null;

function scheduleStep(stepIndex, time) {
  const bpm = Number($('bpmInput').value) || 96;
  const stepDur = (60 / bpm) / 4;
  const bar = Math.floor(stepIndex / 16);
  const step = stepIndex % 16;

  // 1. Symphonic Strings / Celestial Choir Pad on beat 1
  if (trackEnabled.pad && step === 0 && songData.chords[bar]) {
    const padInst = songData.padPreset || 'symphonyStrings';
    const chord = songData.chords[bar];
    // Voicing: root + 5th + top color tone
    [chord[0], chord[1], chord[chord.length - 1]].forEach((m, i) => {
      playPresetVoice(padInst, m, 0.72, stepDur * 15, time + i * 0.04, 0.34);
    });
  }

  // 2. Flowing Concert Grand Piano Arpeggio Sequence
  if (trackEnabled.piano && songData.pianoArp && step % 2 === 0 && songData.chords[bar]) {
    const arpIdx = (step / 2) % songData.pianoArp.length;
    const iv = songData.pianoArp[arpIdx];
    const root = songData.chords[bar][0];
    playPresetVoice('grandPiano', root + iv, arpIdx === 0 ? 0.85 : 0.62, stepDur * 4.5, time, 0.42);
  }

  // 3. Lead Melody through LIVE Parametric Synth
  if (trackEnabled.lead) {
    const activeRows = songData.lead[bar][step];
    if (activeRows && activeRows.length) {
      const liveParams = effectiveVoiceParams();
      activeRows.forEach(r => {
        const noteObj = songData.rows[r];
        if (noteObj) {
          playPresetVoice(liveParams, noteObj.midi, step % 4 === 0 ? 0.92 : 0.75, stepDur * 2.2, time, 0.68);
        }
      });
    }
  }

  // 4. Bass
  const bp = songData.bassPattern[step];
  if (bp) {
    const root = songData.bassRoots[bar];
    triggerBass(root + (bp === 2 ? 12 : 0), stepDur * 1.4, time, bp >= 2 ? 1.3 : 1.0);
  }

  // 5. Drums
  const hits = songData.drums[step];
  if (hits) hits.forEach(h => triggerDrum(h, time));

  // 6. Live Rust Bio-Acoustic Birds in Nature/Emberwild Songs
  if (trackEnabled.birds && songData.birds?.length && step === 6 && Math.random() < 0.48) {
    const sp = songData.birds[(Math.random() * songData.birds.length) | 0];
    if (BIRD_SPECIES[sp]) playBird(BIRD_SPECIES[sp], time + 0.05, 0.48);
  }

  const delayMs = Math.max(0, (time - ctx.currentTime) * 1000);
  setTimeout(() => { if (isPlaying) highlightPlayhead(bar, step); }, delayMs);
}

function scheduler() {
  const bpm = Number($('bpmInput').value) || 96;
  const stepDur = (60 / bpm) / 4;
  while (nextNoteTime < ctx.currentTime + 0.14) {
    scheduleStep(currentStep, nextNoteTime);
    nextNoteTime += stepDur;
    currentStep = (currentStep + 1) % 64;
  }
}

function togglePlay() {
  ensureAudio();
  const btn = $('playSongBtn');
  if (isPlaying) {
    isPlaying = false; clearInterval(schedTimer);
    btn.textContent = '▶ PLAY SYMPHONY'; btn.classList.remove('active');
    clearPlayhead();
  } else {
    isPlaying = true; currentStep = 0; nextNoteTime = ctx.currentTime + 0.05;
    schedTimer = setInterval(scheduler, 25);
    btn.textContent = '■ STOP'; btn.classList.add('active');
  }
}

// =========================================================================
// 5. WAV EXPORT HELPERS (1-CLICK DOWNLOAD)
// =========================================================================
function downloadWav(stereo, sr, filename) {
  if (!stereo) return;
  const blob = encodeWav(stereo.left, stereo.right, sr);
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

$('exportNoteWavBtn').addEventListener('click', () => {
  if (!core.hasSynth()) return;
  const sr = 44100;
  const p64 = packParams64(effectiveVoiceParams());
  // Render a lush heavenly CMaj9 chord arpeggio mixed into stereo WAV
  const notes = [60, 64, 67, 71, 74];
  const dur = 3.2;
  const outL = new Float32Array(Math.floor(sr * (dur + state.rel + 0.4)));
  const outR = new Float32Array(outL.length);
  notes.forEach((m, idx) => {
    const off = Math.floor(idx * 0.06 * sr);
    const st = core.synthRenderVoice(p64, sr, midiToFreq(m), dur, 0.72, idx + 1);
    if (!st) return;
    for (let i = 0; i < st.left.length && i + off < outL.length; i++) {
      outL[i + off] += st.left[i] * 0.42;
      outR[i + off] += st.right[i] * 0.42;
    }
  });
  downloadWav({ left: outL, right: outR }, sr, `aetherplant-chord.wav`);
});

$('exportBirdWavBtn').addEventListener('click', () => {
  if (!core.hasSynth()) return;
  const st = core.synthRenderBird(
    44100, birdState.baseFreq, birdState.sweep, birdState.contour,
    birdState.trillRate, birdState.trillDepth, birdState.syllables,
    birdState.spacing, birdState.sylDur, birdState.brightness, birdState.breath,
    (Math.random() * 1e9) | 0,
  );
  downloadWav(st, 44100, `emberwild-bird-${birdState.key}.wav`);
});

$('exportSfxWavBtn').addEventListener('click', () => {
  if (!core.hasSynth()) return;
  const st = core.synthRenderSfx(
    44100, sfxState.kind, sfxState.pitch, sfxState.dur,
    sfxState.resonance, sfxState.grit, sfxState.brightness, (Math.random() * 1e9) | 0,
  );
  downloadWav(st, 44100, `emberwild-sfx-${sfxState.key}.wav`);
});

// =========================================================================
// 6. UI POPULATORS & BINDINGS
// =========================================================================
// Tabs
document.querySelectorAll('.tab-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    const tab = btn.dataset.tab;
    document.querySelectorAll('.tab-btn').forEach(b => b.classList.toggle('active', b === btn));
    document.querySelectorAll('.tab-panel').forEach(p => p.classList.toggle('active', p.dataset.panel === tab));
  });
});

// Populate dropdowns
Object.entries(AETHER_SONGS).forEach(([k, s]) => {
  const opt = document.createElement('option'); opt.value = k; opt.textContent = `[${s.category}] ${s.name}`;
  $('songSelect').appendChild(opt);
});
Object.entries(AETHER_PRESETS).forEach(([k, p]) => {
  const opt = document.createElement('option'); opt.value = k; opt.textContent = `[${p.cat}] ${p.name}`;
  $('presetSelect').appendChild(opt);
});
WAVETABLE_NAMES.forEach((n, i) => {
  const o1 = document.createElement('option'); o1.value = i; o1.textContent = `A: ${n}`; $('wtA').appendChild(o1);
  const o2 = document.createElement('option'); o2.value = i; o2.textContent = `B: ${n}`; $('wtB').appendChild(o2);
});
REVERB_IR_NAMES.forEach((n, i) => {
  const o = document.createElement('option'); o.value = i; o.textContent = `IR: ${n}`; $('verbIR').appendChild(o);
});
BIRD_CONTOURS.forEach((n, i) => {
  const o = document.createElement('option'); o.value = i; o.textContent = n; $('b_contour').appendChild(o);
});

const FORMATTERS = {
  masterVol: v => `${Math.round(v * 100)}%`, drive: v => `${Math.round(v * 100)}%`,
  unison: v => `${v}`, detune: v => `${v} ct`, shimmer: v => `${Math.round(v * 100)}%`,
  pianoHammer: v => `${Math.round(v * 100)}%`, macroBright: v => `${Math.round(v * 100)}%`,
  reverbMix: v => `${Math.round(v * 100)}%`, wtMorph: v => `${Math.round(v * 100)}%`,
  width: v => `${Math.round(v * 100)}%`, harmLevel: v => `${Math.round(v * 100)}%`,
  harmTilt: v => v.toFixed(2), harmOct: v => v > 0 ? `+${v}` : `${v}`,
  wtLevel: v => `${Math.round(v * 100)}%`, lfo2Morph: v => `${Math.round(v * 100)}%`,
  fmDepth: v => `${Math.round(v)} Hz`, fmRatio: v => `${v.toFixed(1)}x`, fmDecay: v => `${v.toFixed(2)}s`,
  subLevel: v => `${Math.round(v * 100)}%`, noiseLevel: v => `${Math.round(v * 100)}%`,
  cutoff: v => `${Math.round(v)} Hz`, reso: v => v.toFixed(1), filterEnv: v => `${Math.round(v)} Hz`,
  atk: v => `${v.toFixed(2)}s`, dec: v => `${v.toFixed(2)}s`, sus: v => `${Math.round(v * 100)}%`, rel: v => `${v.toFixed(2)}s`,
  lfo1Rate: v => `${v.toFixed(2)} Hz`, lfo1Cut: v => `${Math.round(v * 100)}%`, lfo1Vib: v => `${Math.round(v * 100)}%`,
  lfo2Rate: v => `${v.toFixed(2)} Hz`,
  fxDistDrive: v => `${Math.round(v * 100)}%`, fxDistMix: v => `${Math.round(v * 100)}%`,
  chorusMix: v => `${Math.round(v * 100)}%`, chorusRate: v => `${v.toFixed(2)} Hz`,
  delayMix: v => `${Math.round(v * 100)}%`, delayFb: v => `${Math.round(v * 100)}%`,
  verbShimmer: v => `${Math.round(v * 100)}%`, verbDur: v => `${v.toFixed(1)}s`,
};

for (const [k, fmt] of Object.entries(FORMATTERS)) {
  const el = $(k); if (!el) continue;
  el.addEventListener('input', () => {
    state[k] = parseFloat(el.value);
    const valEl = $('val_' + k); if (valEl) valEl.textContent = fmt(state[k]);
    if (k === 'harmTilt') drawHarmonicBars();
    if (k === 'wtMorph') drawWtPreview();
    if (k === 'verbShimmer' || k === 'verbDur') rebuildReverbIR();
    updateAllFx();
  });
}

function syncSynthUI() {
  for (const [k, fmt] of Object.entries(FORMATTERS)) {
    const el = $(k); if (el && state[k] !== undefined) { el.value = state[k]; const v = $('val_' + k); if (v) v.textContent = fmt(state[k]); }
  }
  $('wtA').value = state.wtA; $('wtB').value = state.wtB;
  $('filterMode').value = state.filterMode; $('distMode').value = state.distMode;
  $('verbIR').value = state.verbIR; $('fxDistMode').value = state.fxDistMode;
  $('hardBassBtn').classList.toggle('hard-on', state.hardBass);
  $('hardBassBtn').textContent = state.hardBass ? '🔥 Hard Bass: ON' : 'Hard Bass: Clean';
  drawHarmonicBars(); drawWtPreview(); updateAllFx();
}

function applyPreset(key) {
  const p = AETHER_PRESETS[key]; if (!p) return;
  Object.assign(state, structuredClone(p));
  $('presetSelect').value = key;
  syncSynthUI();
}

function loadSong(key) {
  currentSongKey = key;
  songData = structuredClone(AETHER_SONGS[key]);
  $('songSelect').value = key;
  $('bpmInput').value = songData.bpm;
  applyPreset(songData.preset);
  state.hardBass = !!songData.hardBass;
  if (songData.reverbIR !== undefined) { state.verbIR = songData.reverbIR; rebuildReverbIR(); }
  if (songData.reverbMix !== undefined) state.reverbMix = songData.reverbMix;
  visibleBar = 0;
  syncSynthUI(); updateBarTabs(); renderSeqGrid();
}

$('wtA').addEventListener('change', e => { state.wtA = Number(e.target.value); drawWtPreview(); });
$('wtB').addEventListener('change', e => { state.wtB = Number(e.target.value); drawWtPreview(); });
$('filterMode').addEventListener('change', e => { state.filterMode = Number(e.target.value); });
$('distMode').addEventListener('change', e => { state.distMode = Number(e.target.value); $('val_distMode').textContent = state.distMode ? 'Wavefold' : 'Tube'; });
$('fxDistMode').addEventListener('change', e => { state.fxDistMode = e.target.value; updateAllFx(); });
$('verbIR').addEventListener('change', e => { state.verbIR = Number(e.target.value); rebuildReverbIR(); });
$('verbFreezeBtn').addEventListener('click', () => {
  ensureAudio(); state.verbFreeze = !state.verbFreeze;
  $('verbFreezeBtn').classList.toggle('freeze-on', state.verbFreeze);
  $('verbFreezeBtn').textContent = state.verbFreeze ? '∞ FROZEN' : '∞ Freeze';
  updateAllFx();
});
$('hardBassBtn').addEventListener('click', () => { state.hardBass = !state.hardBass; syncSynthUI(); });
$('playSongBtn').addEventListener('click', togglePlay);
$('songSelect').addEventListener('change', e => loadSong(e.target.value));
$('presetSelect').addEventListener('change', e => applyPreset(e.target.value));
$('bpmInput').addEventListener('change', updateAllFx);
$('resetMacrosBtn').addEventListener('click', () => {
  Object.assign(state, { shimmer: 0.4, pianoHammer: 0.5, macroBright: 0.5, reverbMix: 0.58, wtMorph: 0.35, width: 0.85 });
  syncSynthUI();
});

$('chordPreviewBtn').addEventListener('click', () => {
  ensureAudio();
  const liveParams = effectiveVoiceParams();
  [60, 64, 67, 71, 74, 79].forEach((m, i) => playPresetVoice(liveParams, m, 0.8, 2.2, ctx.currentTime + i * 0.06, 0.52));
});

// FX Chain Presets & Reorder
function renderFxChainBar() {
  const bar = $('fxChainFlow'); bar.innerHTML = '<span style="color:var(--emerald);font-weight:800;">RUST SYNTH</span><span class="fx-arrow">→</span>';
  const labels = { dist: 'Distortion', chorus: 'Chorus', delay: 'Delay', hybridVerb: 'Heavenly Reverb' };
  fxOrder.forEach((id, idx) => {
    const en = fxModules[id] ? fxModules[id].enabled : true;
    const chip = document.createElement('div'); chip.className = 'fx-chip' + (en ? '' : ' off');
    chip.innerHTML = `<button data-act="toggle" data-id="${id}">${en ? 'ON' : 'OFF'}</button><span>${labels[id]}</span>`
      + (idx > 0 ? `<button data-act="left" data-i="${idx}">◀</button>` : '')
      + (idx < fxOrder.length - 1 ? `<button data-act="right" data-i="${idx}">▶</button>` : '');
    bar.appendChild(chip);
    if (idx < fxOrder.length - 1) bar.insertAdjacentHTML('beforeend', '<span class="fx-arrow">→</span>');
    document.querySelector(`[data-fxcard="${id}"]`)?.classList.toggle('disabled', !en);
  });
  bar.querySelectorAll('button').forEach(b => b.addEventListener('click', () => {
    ensureAudio();
    const act = b.dataset.act;
    if (act === 'toggle') fxModules[b.dataset.id].enabled = !fxModules[b.dataset.id].enabled;
    else if (act === 'left') { const i = Number(b.dataset.i); [fxOrder[i - 1], fxOrder[i]] = [fxOrder[i], fxOrder[i - 1]]; }
    else if (act === 'right') { const i = Number(b.dataset.i); [fxOrder[i + 1], fxOrder[i]] = [fxOrder[i], fxOrder[i + 1]]; }
    rebuildFxChain(); renderFxChainBar();
  }));
}

$('fxPresetHeaven').addEventListener('click', () => {
  ensureAudio(); fxOrder = ['dist', 'chorus', 'delay', 'hybridVerb'];
  Object.assign(state, { fxDistMode: 'tube', fxDistDrive: 0.14, fxDistMix: 0.12, chorusMix: 0.52, delayMix: 0.34, verbIR: 0, verbShimmer: 0.82, verbDur: 4.4, reverbMix: 0.74 });
  syncSynthUI(); rebuildFxChain(); rebuildReverbIR(); renderFxChainBar();
});
$('fxPresetClean').addEventListener('click', () => {
  ensureAudio(); fxOrder = ['chorus', 'delay', 'hybridVerb', 'dist'];
  Object.assign(state, { fxDistDrive: 0.08, fxDistMix: 0.06, chorusMix: 0.32, delayMix: 0.22, verbIR: 1, verbShimmer: 0.28, verbDur: 3.0, reverbMix: 0.56 });
  syncSynthUI(); rebuildFxChain(); rebuildReverbIR(); renderFxChainBar();
});
$('fxPresetDestroy').addEventListener('click', () => {
  ensureAudio(); fxOrder = ['chorus', 'hybridVerb', 'dist', 'delay'];
  Object.assign(state, { fxDistMode: 'fold', fxDistDrive: 0.78, fxDistMix: 0.65, verbIR: 7, verbShimmer: 0.1, verbDur: 2.2, reverbMix: 0.48 });
  syncSynthUI(); rebuildFxChain(); rebuildReverbIR(); renderFxChainBar();
});

// Harmonic Editor
const harmCanvas = $('harmonicCanvas'), hctx = harmCanvas.getContext('2d');
let drawingHarm = false;
function drawHarmonicBars() {
  const w = harmCanvas.width, h = harmCanvas.height, bw = w / NUM_HARMONICS;
  hctx.clearRect(0, 0, w, h);
  for (let i = 0; i < NUM_HARMONICS; i++) {
    const val = state.harmonics[i] || 0;
    const bh = Math.min(1, val * Math.pow(i + 1, state.harmTilt * 0.4)) * (h - 20);
    const x = i * bw + 3, y = h - 14 - bh;
    const g = hctx.createLinearGradient(0, y, 0, h - 14);
    g.addColorStop(0, '#22d3ee'); g.addColorStop(1, '#6366f1');
    hctx.fillStyle = g; hctx.fillRect(x, y, bw - 6, bh);
    hctx.fillStyle = '#fff'; hctx.fillRect(x, y - 2, bw - 6, 2);
    hctx.fillStyle = '#7c8bb5'; hctx.font = '10px Inter, sans-serif'; hctx.textAlign = 'center';
    hctx.fillText(`${i + 1}x`, i * bw + bw / 2, h - 3);
  }
}
function editHarm(e) {
  const r = harmCanvas.getBoundingClientRect();
  const idx = Math.max(0, Math.min(NUM_HARMONICS - 1, Math.floor(((e.clientX - r.left) / r.width) * NUM_HARMONICS)));
  state.harmonics[idx] = Math.max(0, Math.min(1, 1 - (e.clientY - r.top) / (r.height - 12)));
  drawHarmonicBars();
}
harmCanvas.addEventListener('pointerdown', e => { drawingHarm = true; harmCanvas.setPointerCapture(e.pointerId); editHarm(e); });
harmCanvas.addEventListener('pointermove', e => { if (drawingHarm) editHarm(e); });
harmCanvas.addEventListener('pointerup', () => { drawingHarm = false; });

document.querySelectorAll('[data-hshape]').forEach(btn => btn.addEventListener('click', () => {
  const s = btn.dataset.hshape;
  if (s === 'saw') state.harmonics = Array.from({ length: 16 }, (_, i) => +(1 / (i + 1)).toFixed(3));
  else if (s === 'piano') state.harmonics = [1, 0.56, 0.34, 0.22, 0.15, 0.10, 0.07, 0.05, 0.035, 0.025, 0.018, 0.014, 0.01, 0.008, 0.006, 0.004];
  else if (s === 'bell') state.harmonics = [1, 0.1, 0.74, 0.06, 0.14, 0.52, 0.05, 0.1, 0.34, 0.04, 0.06, 0.22, 0.02, 0.03, 0.14, 0.02];
  else if (s === 'organ') state.harmonics = [1, 0.85, 0.7, 0.82, 0.12, 0.48, 0.06, 0.56, 0.05, 0.04, 0.03, 0.22, 0.02, 0.02, 0.03, 0.16];
  else state.harmonics = Array.from({ length: 16 }, (_, i) => i === 0 ? 1 : +(Math.random() / (0.7 + i * 0.35)).toFixed(3));
  drawHarmonicBars();
}));

// Wavetable preview canvas
const wtCanvas = $('wtCanvas'), wctx = wtCanvas.getContext('2d');
function drawWtPreview() {
  const w = wtCanvas.width, h = wtCanvas.height;
  wctx.clearRect(0, 0, w, h);
  wctx.strokeStyle = 'rgba(132,146,184,0.16)'; wctx.beginPath(); wctx.moveTo(0, h / 2); wctx.lineTo(w, h / 2); wctx.stroke();
  const m = state.wtMorph;
  const g = wctx.createLinearGradient(0, 0, w, 0); g.addColorStop(0, '#22d3ee'); g.addColorStop(1, '#a855f7');
  wctx.strokeStyle = g; wctx.lineWidth = 2; wctx.beginPath();
  for (let x = 0; x < w; x++) {
    const ph = (x / w) * Math.PI * 4;
    const yA = Math.sin(ph) * 0.65 + Math.sin(ph * (state.wtA + 2)) * 0.28;
    const yB = Math.sin(ph) * 0.55 + Math.sin(ph * (state.wtB + 2)) * 0.35;
    const y = h / 2 - (yA * (1 - m) + yB * m) * (h * 0.42);
    if (x === 0) wctx.moveTo(x, y); else wctx.lineTo(x, y);
  }
  wctx.stroke();
}

// =========================================================================
// 7. BIRD CHIRP LAB & EMBERWILD SFX FORGE UI
// =========================================================================
function buildBirdLab() {
  const grid = $('birdPadGrid'); grid.innerHTML = '';
  Object.entries(BIRD_SPECIES).forEach(([k, b]) => {
    const btn = document.createElement('button');
    btn.className = 'pad-btn' + (birdState.key === k ? ' selected' : '');
    btn.innerHTML = `<span class="pad-name">🐦 ${b.name}</span><span class="pad-meta">${b.baseFreq} Hz • ${BIRD_CONTOURS[b.contour]} • ${b.biome}</span>`;
    btn.addEventListener('click', () => {
      Object.assign(birdState, b, { key: k });
      syncBirdUI();
      playBird(birdState);
      grid.querySelectorAll('.pad-btn').forEach(el => el.classList.remove('selected'));
      btn.classList.add('selected');
    });
    grid.appendChild(btn);
  });
}

const BIRD_FMTS = {
  baseFreq: v => `${Math.round(v)} Hz`, sweep: v => `${v.toFixed(2)}x`, trillRate: v => `${Math.round(v)} Hz`,
  trillDepth: v => `${Math.round(v * 100)}%`, syllables: v => `${v}`, spacing: v => `${v.toFixed(2)}s`,
  sylDur: v => `${v.toFixed(2)}s`, brightness: v => `${Math.round(v * 100)}%`, breath: v => `${Math.round(v * 100)}%`,
};
for (const [k, fmt] of Object.entries(BIRD_FMTS)) {
  const el = $('b_' + k); if (!el) continue;
  el.addEventListener('input', () => { birdState[k] = parseFloat(el.value); $('val_b_' + k).textContent = fmt(birdState[k]); });
}
$('b_contour').addEventListener('change', e => { birdState.contour = Number(e.target.value); });
function syncBirdUI() {
  for (const [k, fmt] of Object.entries(BIRD_FMTS)) {
    const el = $('b_' + k); if (el) { el.value = birdState[k]; $('val_b_' + k).textContent = fmt(birdState[k]); }
  }
  $('b_contour').value = birdState.contour;
}
$('triggerBirdBtn').addEventListener('click', () => playBird(birdState));

let flockTimer = null;
$('flockToggleBtn').addEventListener('click', () => {
  ensureAudio();
  const btn = $('flockToggleBtn');
  if (flockTimer) {
    clearInterval(flockTimer); flockTimer = null;
    btn.textContent = '🌲 Live Dawn Chorus Flock: OFF'; btn.classList.remove('active-toggle');
  } else {
    const keys = Object.keys(BIRD_SPECIES);
    const chirp = () => {
      const sp = BIRD_SPECIES[keys[(Math.random() * keys.length) | 0]];
      playBird({ ...sp, baseFreq: sp.baseFreq * (0.9 + Math.random() * 0.2) }, null, 0.55 + Math.random() * 0.35);
    };
    chirp();
    flockTimer = setInterval(chirp, 1450);
    btn.textContent = '🌲 Live Dawn Chorus Flock: ON'; btn.classList.add('active-toggle');
  }
});

function buildSfxLab() {
  const grid = $('sfxPadGrid'); grid.innerHTML = '';
  Object.entries(SFX_PRESETS).forEach(([k, s]) => {
    const btn = document.createElement('button');
    btn.className = 'pad-btn' + (sfxState.key === k ? ' selected' : '');
    btn.innerHTML = `<span class="pad-name">⚡ ${s.name}</span><span class="pad-meta">${s.cat} • ${s.dur.toFixed(2)}s</span>`;
    btn.addEventListener('click', () => {
      Object.assign(sfxState, s, { key: k });
      syncSfxUI();
      playSfx(sfxState);
      grid.querySelectorAll('.pad-btn').forEach(el => el.classList.remove('selected'));
      btn.classList.add('selected');
    });
    grid.appendChild(btn);
  });
}
const SFX_FMTS = {
  pitch: v => `${v.toFixed(2)}x`, dur: v => `${v.toFixed(2)}s`,
  resonance: v => `${Math.round(v * 100)}%`, grit: v => `${Math.round(v * 100)}%`, brightness: v => `${Math.round(v * 100)}%`,
};
for (const [k, fmt] of Object.entries(SFX_FMTS)) {
  const el = $('s_' + k); if (!el) continue;
  el.addEventListener('input', () => { sfxState[k] = parseFloat(el.value); $('val_s_' + k).textContent = fmt(sfxState[k]); });
}
function syncSfxUI() {
  for (const [k, fmt] of Object.entries(SFX_FMTS)) {
    const el = $('s_' + k); if (el) { el.value = sfxState[k]; $('val_s_' + k).textContent = fmt(sfxState[k]); }
  }
}
$('triggerSfxBtn').addEventListener('click', () => playSfx(sfxState));
$('randomSfxBtn').addEventListener('click', () => {
  sfxState.pitch = +(0.65 + Math.random() * 0.8).toFixed(2);
  syncSfxUI(); playSfx(sfxState);
});

// =========================================================================
// 8. SEQUENCER GRID & KEYBOARD & PATCH JSON & VISUALIZER
// =========================================================================
function updateBarTabs() {
  document.querySelectorAll('.bar-tab').forEach(t => t.classList.toggle('active', Number(t.dataset.bar) === visibleBar));
}
function renderSeqGrid() {
  const grid = $('seqGrid'); grid.innerHTML = '';
  const corner = document.createElement('div'); corner.className = 'seq-step-hdr'; corner.textContent = `BAR ${visibleBar + 1}`; grid.appendChild(corner);
  for (let s = 0; s < 16; s++) {
    const h = document.createElement('div'); h.className = 'seq-step-hdr'; h.dataset.stepHdr = s;
    h.textContent = s % 4 === 0 ? `${Math.floor(s / 4) + 1}` : '·'; grid.appendChild(h);
  }
  songData.rows.forEach((rowObj, rIdx) => {
    const lbl = document.createElement('div'); lbl.className = 'seq-note-lbl'; lbl.textContent = rowObj.name; grid.appendChild(lbl);
    for (let s = 0; s < 16; s++) {
      const cell = document.createElement('div'); cell.className = 'seq-cell' + (s % 4 === 0 ? ' beat' : '');
      cell.dataset.r = rIdx; cell.dataset.s = s;
      if (songData.lead[visibleBar][s].includes(rIdx)) cell.classList.add('active');
      cell.addEventListener('click', () => {
        ensureAudio();
        const arr = songData.lead[visibleBar][s], pos = arr.indexOf(rIdx);
        if (pos >= 0) { arr.splice(pos, 1); cell.classList.remove('active'); }
        else { arr.push(rIdx); cell.classList.add('active'); playPresetVoice(effectiveVoiceParams(), rowObj.midi, 0.85, 0.7); }
      });
      grid.appendChild(cell);
    }
  });
}
function clearPlayhead() {
  document.querySelectorAll('.playhead').forEach(el => el.classList.remove('playhead'));
  document.querySelectorAll('.bar-tab.playing').forEach(el => el.classList.remove('playing'));
}
function highlightPlayhead(bar, step) {
  document.querySelectorAll('.bar-tab').forEach(t => t.classList.toggle('playing', Number(t.dataset.bar) === bar));
  if (autoFollowBar && visibleBar !== bar) { visibleBar = bar; updateBarTabs(); renderSeqGrid(); }
  clearPlayhead();
  if (visibleBar === bar) document.querySelectorAll(`[data-s="${step}"], [data-step-hdr="${step}"]`).forEach(el => el.classList.add('playhead'));
}
document.querySelectorAll('.bar-tab').forEach(b => b.addEventListener('click', () => { visibleBar = Number(b.dataset.bar); updateBarTabs(); renderSeqGrid(); }));
$('followBarBtn').addEventListener('click', e => { autoFollowBar = !autoFollowBar; e.target.classList.toggle('active-toggle', autoFollowBar); });
document.querySelectorAll('.track-pill').forEach(p => p.addEventListener('click', () => {
  const tr = p.dataset.track; trackEnabled[tr] = !trackEnabled[tr]; p.classList.toggle('on', trackEnabled[tr]);
}));
$('clearBarBtn').addEventListener('click', () => { songData.lead[visibleBar] = Array.from({ length: 16 }, () => []); renderSeqGrid(); });
$('mutateBarBtn').addEventListener('click', () => {
  let cur = Math.floor(songData.rows.length * 0.5);
  songData.lead[visibleBar] = Array.from({ length: 16 }, (_, s) => {
    if (s % 2 === 0 || Math.random() < 0.25) {
      cur = Math.max(0, Math.min(songData.rows.length - 1, cur + [-2, -1, 0, 1, 2][(Math.random() * 5) | 0]));
      return [cur];
    }
    return [];
  });
  renderSeqGrid();
});

// Keyboard + QWERTY + Web MIDI
let baseOctave = 4;
const activeVoices = new Map();
const WHITE_OFFSETS = [0, 2, 4, 5, 7, 9, 11, 12, 14, 16, 17, 19, 21, 23, 24];
const BLACK_MAP = [
  { off: 1, pos: 0.72, k: 'W' }, { off: 3, pos: 1.72, k: 'E' }, { off: 6, pos: 3.72, k: 'T' },
  { off: 8, pos: 4.72, k: 'Y' }, { off: 10, pos: 5.72, k: 'U' }, { off: 13, pos: 7.72, k: 'O' },
  { off: 15, pos: 8.72, k: 'P' }, { off: 18, pos: 10.72, k: '' }, { off: 20, pos: 11.72, k: '' }, { off: 22, pos: 12.72, k: '' },
];
const WHITE_LABELS = ['A', 'S', 'D', 'F', 'G', 'H', 'J', 'K', 'L', ';', '', '', '', '', ''];
const KEY_MAP = { a: 0, w: 1, s: 2, e: 3, d: 4, f: 5, t: 6, g: 7, y: 8, h: 9, u: 10, j: 11, k: 12, o: 13, l: 14, p: 15 };

function noteOn(midi, vel = 0.88) {
  if (activeVoices.has(midi)) return;
  const stopFn = playPresetVoice(effectiveVoiceParams(), midi, vel, 3.2, null, 0.72);
  activeVoices.set(midi, stopFn);
  document.querySelector(`[data-midi="${midi}"]`)?.classList.add('active');
}
function noteOff(midi) {
  const fn = activeVoices.get(midi); if (fn) { fn(); activeVoices.delete(midi); }
  document.querySelector(`[data-midi="${midi}"]`)?.classList.remove('active');
}
function buildKeyboard() {
  const wrap = $('keyboard'); wrap.innerHTML = '';
  const baseMidi = (baseOctave + 1) * 12;
  WHITE_OFFSETS.forEach((off, i) => {
    const m = baseMidi + off, el = document.createElement('div');
    el.className = 'key-white'; el.dataset.midi = m; el.textContent = WHITE_LABELS[i] || '';
    el.addEventListener('pointerdown', () => noteOn(m));
    el.addEventListener('pointerup', () => noteOff(m));
    el.addEventListener('pointerleave', () => noteOff(m));
    wrap.appendChild(el);
  });
  BLACK_MAP.forEach(b => {
    const m = baseMidi + b.off, el = document.createElement('div');
    el.className = 'key-black'; el.dataset.midi = m; el.textContent = b.k;
    el.style.left = `calc(${(b.pos / WHITE_OFFSETS.length) * 100}% - 10px)`;
    el.addEventListener('pointerdown', e => { e.stopPropagation(); noteOn(m); });
    el.addEventListener('pointerup', e => { e.stopPropagation(); noteOff(m); });
    el.addEventListener('pointerleave', () => noteOff(m));
    wrap.appendChild(el);
  });
  $('octDisplay').textContent = `Octave ${baseOctave}`;
}
$('octDown').addEventListener('click', () => { baseOctave = Math.max(2, baseOctave - 1); buildKeyboard(); });
$('octUp').addEventListener('click', () => { baseOctave = Math.min(6, baseOctave + 1); buildKeyboard(); });
window.addEventListener('keydown', e => {
  if (e.repeat || e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT') return;
  if (e.code === 'Space') { e.preventDefault(); togglePlay(); return; }
  const off = KEY_MAP[e.key.toLowerCase()]; if (off !== undefined) noteOn((baseOctave + 1) * 12 + off);
});
window.addEventListener('keyup', e => {
  const off = KEY_MAP[e.key.toLowerCase()]; if (off !== undefined) noteOff((baseOctave + 1) * 12 + off);
});

// Web MIDI support
if (navigator.requestMIDIAccess) {
  navigator.requestMIDIAccess().then(midi => {
    for (const inp of midi.inputs.values()) {
      inp.onmidimessage = (msg) => {
        const [st, note, vel] = msg.data;
        if ((st & 0xf0) === 0x90 && vel > 0) noteOn(note, vel / 127);
        else if ((st & 0xf0) === 0x80 || ((st & 0xf0) === 0x90 && vel === 0)) noteOff(note);
      };
    }
  }).catch(() => {});
}

// Patch JSON Save / Load
$('savePatchBtn').addEventListener('click', () => {
  const blob = new Blob([JSON.stringify({ state, birdState, sfxState }, null, 2)], { type: 'application/json' });
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'aetherplant-patch.json'; a.click();
});
$('loadPatchInput').addEventListener('change', async (e) => {
  const f = e.target.files[0]; if (!f) return;
  try {
    const j = JSON.parse(await f.text());
    if (j.state) Object.assign(state, j.state);
    if (j.birdState) Object.assign(birdState, j.birdState);
    if (j.sfxState) Object.assign(sfxState, j.sfxState);
    clearVoiceCache(); syncSynthUI(); syncBirdUI(); syncSfxUI(); rebuildReverbIR();
  } catch {}
});

// Visualizer
const scopeCanvas = $('scopeCanvas'), vctx = scopeCanvas.getContext('2d');
function renderVisualizer() {
  requestAnimationFrame(renderVisualizer);
  const w = scopeCanvas.width, h = scopeCanvas.height;
  vctx.fillStyle = 'rgba(6, 9, 17, 0.34)'; vctx.fillRect(0, 0, w, h);
  if (!analyser) {
    const t = performance.now() * 0.002;
    vctx.strokeStyle = 'rgba(34, 211, 238, 0.4)'; vctx.lineWidth = 2; vctx.beginPath();
    for (let x = 0; x < w; x++) {
      const y = h / 2 + Math.sin(x * 0.025 + t) * 11 * Math.sin(x * 0.006 - t * 0.6);
      if (x === 0) vctx.moveTo(x, y); else vctx.lineTo(x, y);
    }
    vctx.stroke(); return;
  }
  const freq = new Uint8Array(analyser.frequencyBinCount), time = new Uint8Array(analyser.fftSize);
  analyser.getByteFrequencyData(freq); analyser.getByteTimeDomainData(time);
  const bars = 64, bw = w / bars;
  for (let i = 0; i < bars; i++) {
    const bh = (freq[i * 3] / 255) * (h * 0.86);
    const g = vctx.createLinearGradient(0, h - bh, 0, h);
    g.addColorStop(0, 'rgba(168, 85, 247, 0.7)'); g.addColorStop(1, 'rgba(34, 211, 238, 0.14)');
    vctx.fillStyle = g; vctx.fillRect(i * bw + 1, h - bh, bw - 2, bh);
  }
  vctx.lineWidth = 2.2;
  const lg = vctx.createLinearGradient(0, 0, w, 0);
  lg.addColorStop(0, '#22d3ee'); lg.addColorStop(0.5, '#fbbf24'); lg.addColorStop(1, '#a855f7');
  vctx.strokeStyle = lg; vctx.beginPath();
  const sl = w / time.length;
  for (let i = 0; i < time.length; i++) {
    const y = h / 2 + ((time[i] - 128) / 128) * (h * 0.44);
    if (i === 0) vctx.moveTo(0, y); else vctx.lineTo(i * sl, y);
  }
  vctx.stroke();
}

// =========================================================================
// 9. BOOTSTRAP
// =========================================================================
buildKeyboard();
buildBirdLab();
buildSfxLab();
syncBirdUI();
syncSfxUI();
loadSong('heavenlySymphony');
renderFxChainBar();
renderVisualizer();

initAetherWasm().then(ok => {
  const b = $('wasmBadge');
  if (ok && core.hasSynth()) {
    b.textContent = '🦀 Rust/WASM DSP Active';
    b.classList.remove('warn');
  } else {
    b.textContent = 'WASM Unavailable';
  }
});
