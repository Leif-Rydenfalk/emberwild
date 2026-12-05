// Emberwild Real-Time Modular Synth + 5-Stage Procedural Convolution & Short Reverb Rack
// ZERO pre-recorded WAVs: every audio source AND all 5 convolution Impulse Responses (IRs)
// are generated procedurally in real time and processed via native C++ FFT ConvolverNodes!

const TAU = Math.PI * 2;
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);

function makeRng(seed) {
  let s = seed >>> 0 || 0x9e3779b9;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    s >>>= 0;
    return s / 4294967295;
  };
}

// ============================================================================
// 5 PROCEDURAL CONVOLUTION IMPULSE RESPONSE (IR) GENERATORS (Real-Time!)
// ============================================================================

/** Stage 1: Micro-Chassis / Bulkhead Box IR (25–65 ms) — gives immediate physical enclosure body. */
function buildChassisIR(ctx, { size = 1.0, steel = 0.72 } = {}) {
  const sr = ctx.sampleRate;
  const dur = clamp(0.032 + size * 0.035, 0.025, 0.09);
  const len = Math.floor(dur * sr);
  const buf = ctx.createBuffer(2, len, sr);
  const L = buf.getChannelData(0);
  const R = buf.getChannelData(1);
  const rand = makeRng(101);
  const modes = [265, 512, 890, 1480, 2380, 3820].map((f) => f / Math.sqrt(size));

  for (let i = 0; i < len; i++) {
    const t = i / sr;
    const env = Math.exp(-t * (48 / size));
    let mL = 0, mR = 0;
    for (let k = 0; k < modes.length; k++) {
      const decay = Math.exp(-t * (22 + k * 14));
      mL += Math.sin(TAU * modes[k] * t + k * 0.7) * decay / (k + 1);
      mR += Math.sin(TAU * modes[k] * 1.018 * t + k * 1.3) * decay / (k + 1);
    }
    const nL = (rand() * 2 - 1) * env;
    const nR = (rand() * 2 - 1) * env;
    L[i] = nL * (1 - steel * 0.45) + mL * steel * 0.55;
    R[i] = nR * (1 - steel * 0.45) + mR * steel * 0.55;
  }
  // Normalize RMS so wet fader behaves predictably
  normalizeIR(buf, 0.42);
  return buf;
}

/** Stage 2: 3D Image-Source Early Reflections IR (75–210 ms) — true 6-wall spaceship deck geometry + stereo ITD. */
function buildEarly3DIR(ctx, { size = 1.0, steel = 0.72, damp = 0.35 } = {}) {
  const sr = ctx.sampleRate;
  const dur = clamp(0.11 + size * 0.09, 0.08, 0.28);
  const len = Math.floor(dur * sr);
  const buf = ctx.createBuffer(2, len, sr);
  const L = buf.getChannelData(0);
  const R = buf.getChannelData(1);
  const rand = makeRng(202);

  // 3D room dimensions (meters): spaceship deck / corridor
  const W = 7.5 * size, H = 3.8 * size, D = 14.0 * size;
  const c = 343.0; // speed of sound
  // Image sources across nx, ny, nz in [-2..2]
  for (let nx = -2; nx <= 2; nx++) {
    for (let ny = -1; ny <= 2; ny++) {
      for (let nz = -2; nz <= 2; nz++) {
        const order = Math.abs(nx) + Math.abs(ny) + Math.abs(nz);
        if (order === 0 || order > 4) continue;
        const x = nx * W + (rand() - 0.5) * 0.7;
        const y = ny * H + (rand() - 0.5) * 0.4;
        const z = nz * D + (rand() - 0.5) * 0.9;
        const dist = Math.hypot(x, y, z);
        const t = dist / c;
        if (t >= dur - 0.005) continue;
        const refl = Math.pow(0.84 - damp * 0.22, order) / Math.max(1.2, dist * 0.28);
        // Binaural ITD + ILD from x/dist
        const az = clamp(x / Math.max(0.5, dist), -1, 1);
        const itd = az * 0.00045; // +/- 0.45ms head delay
        const gL = refl * (0.72 - 0.28 * az) * (rand() < 0.5 ? 1 : -1);
        const gR = refl * (0.72 + 0.28 * az) * (rand() < 0.5 ? 1 : -1);
        const idxL = Math.floor(clamp((t + itd) * sr, 1, len - 32));
        const idxR = Math.floor(clamp((t - itd) * sr, 1, len - 32));
        // Short damped reflection kernel (brighter on steel walls, softer on damped walls)
        const kLen = Math.floor((0.002 + damp * 0.005) * sr);
        for (let k = 0; k < kLen && idxL + k < len && idxR + k < len; k++) {
          const w = Math.exp(-k / Math.max(2, kLen * 0.28)) * (1 + steel * 0.4 * Math.cos(k * 0.65));
          L[idxL + k] += gL * w;
          R[idxR + k] += gR * w;
        }
      }
    }
  }
  normalizeIR(buf, 0.48);
  return buf;
}

/** Stage 3: Short Diffuse Cluster / Corridor Slap Reverb IR (180–520 ms) — kills "dryness" completely! */
function buildShortClusterIR(ctx, { size = 1.0, steel = 0.72, damp = 0.35 } = {}) {
  const sr = ctx.sampleRate;
  const dur = clamp(0.22 + size * 0.24, 0.16, 0.65);
  const len = Math.floor(dur * sr);
  const buf = ctx.createBuffer(2, len, sr);
  const L = buf.getChannelData(0);
  const R = buf.getChannelData(1);
  const rand = makeRng(303);

  let lpL = 0, lpR = 0;
  const alpha = clamp(0.65 - damp * 0.48, 0.08, 0.75);
  // Corridor flutter echo period
  const flutterS = 0.024 * size;
  for (let i = 0; i < len; i++) {
    const t = i / sr;
    // Fast bloom-in (6ms) then rich dense exponential decay
    const bloom = t < 0.008 ? t / 0.008 : 1;
    const env = bloom * Math.exp((-6.9 * t) / dur);
    // Subtle metallic corridor slapback density modulation
    const flutter = 1 + steel * 0.32 * Math.cos((TAU * t) / flutterS);
    const wL = (rand() * 2 - 1) * env * flutter;
    const wR = (rand() * 2 - 1) * env * flutter;
    lpL += alpha * (wL - lpL);
    lpR += alpha * (wR - lpR);
    L[i] = lpL;
    R[i] = lpR;
  }
  normalizeIR(buf, 0.55);
  return buf;
}

/** Stage 4: Through-Hull Structural Armored Steel Plate IR (280–780 ms) — flexural wave dispersion + bulkhead resonance! */
function buildHullPlateIR(ctx, { hullThickness = 0.72, steel = 0.8 } = {}) {
  const sr = ctx.sampleRate;
  const dur = clamp(0.35 + hullThickness * 0.42, 0.25, 0.9);
  const len = Math.floor(dur * sr);
  const buf = ctx.createBuffer(2, len, sr);
  const L = buf.getChannelData(0);
  const R = buf.getChannelData(1);
  const rand = makeRng(404);

  // Structural armored hull resonant frequencies (deep submarine/spaceship bulkhead!)
  const hullModes = [46, 74, 118, 176, 268, 412, 645];
  let lpL1 = 0, lpL2 = 0, lpR1 = 0, lpR2 = 0;
  // Thicker hull = darker structural transmission cutoff
  const cutA = clamp(0.28 - hullThickness * 0.21, 0.035, 0.28);

  for (let i = 0; i < len; i++) {
    const t = i / sr;
    // Flexural dispersion chirp: high freq arrives early, sweeps down into heavy steel shudder
    const dispFreq = 58 + 1100 * Math.exp(-t * 28);
    const disp = Math.sin(TAU * dispFreq * t * 0.5) * Math.exp(-t * 14) * steel * 0.55;

    let mL = 0, mR = 0;
    for (let k = 0; k < hullModes.length; k++) {
      const f = hullModes[k] * (1.15 - hullThickness * 0.3);
      const dec = Math.exp(-t * (4.2 + k * 2.1));
      mL += Math.sin(TAU * f * t + k * 0.9) * dec / (1 + k * 0.45);
      mR += Math.sin(TAU * f * 1.013 * t + k * 1.7) * dec / (1 + k * 0.45);
    }

    const env = Math.exp((-5.8 * t) / dur);
    const nL = (rand() * 2 - 1) * env;
    const nR = (rand() * 2 - 1) * env;
    // 2-pole structural lowpass
    lpL1 += cutA * (nL - lpL1);
    lpL2 += cutA * (lpL1 - lpL2);
    lpR1 += cutA * (nR - lpR1);
    lpR2 += cutA * (lpR1 - lpR2);

    L[i] = lpL2 * 1.6 + mL * 0.35 + disp;
    R[i] = lpR2 * 1.6 + mR * 0.35 + disp * 0.92;
  }
  normalizeIR(buf, 0.52);
  return buf;
}

/** Stage 5: Lush Modulated Cavernous Late Space Tail IR (1.4–9.0 s) — dual-band RT60 + velvety shimmer! */
function buildLateSpaceIR(ctx, { rt60 = 3.8, damp = 0.42, shimmer = 0.18, steel = 0.45 } = {}) {
  const sr = ctx.sampleRate;
  const dur = clamp(rt60, 0.9, 8.5);
  const len = Math.floor(dur * sr);
  const buf = ctx.createBuffer(2, len, sr);
  const L = buf.getChannelData(0);
  const R = buf.getChannelData(1);
  const rand = makeRng(505);

  // Dual-band damping: bass decays slower than treble (real cavernous acoustics!)
  const decayLo = 6.9 / dur;
  const decayHi = 6.9 / Math.max(0.45, dur * (1 - damp * 0.65));
  let lpL = 0, lpR = 0;
  let hpL = 0, hpR = 0;
  const split = 0.08; // ~600Hz split

  // Optional harmonic shimmer bed (subtle cosmic / cathedral halo)
  const shimFreqs = [293.66, 440.0, 587.33, 880.0, 1174.66];

  for (let i = 0; i < len; i++) {
    const t = i / sr;
    const bloom = t < 0.045 ? t / 0.045 : 1; // smooth late-tail swell-in after early reflections
    const wL = rand() * 2 - 1;
    const wR = rand() * 2 - 1;

    lpL += split * (wL - lpL);
    lpR += split * (wR - lpR);
    hpL = wL - lpL;
    hpR = wR - lpR;

    // Gentle chorus-like density breathing inside the tail
    const breathL = 1 + 0.14 * Math.sin(TAU * 0.31 * t) + steel * 0.08 * Math.sin(TAU * 3.7 * t);
    const breathR = 1 + 0.14 * Math.cos(TAU * 0.27 * t) + steel * 0.08 * Math.cos(TAU * 3.9 * t);

    let sL = bloom * (lpL * Math.exp(-decayLo * t) * 1.25 + hpL * Math.exp(-decayHi * t) * 0.65) * breathL;
    let sR = bloom * (lpR * Math.exp(-decayLo * t) * 1.25 + hpR * Math.exp(-decayHi * t) * 0.65) * breathR;

    if (shimmer > 0.01) {
      let shL = 0, shR = 0;
      const shEnv = bloom * Math.exp(-decayLo * 0.78 * t) * shimmer * 0.09;
      for (let k = 0; k < shimFreqs.length; k++) {
        shL += Math.sin(TAU * shimFreqs[k] * t + 0.3 * Math.sin(1.1 * t + k)) / (k + 1);
        shR += Math.sin(TAU * shimFreqs[k] * 1.004 * t + 0.3 * Math.cos(0.9 * t + k)) / (k + 1);
      }
      sL += shL * shEnv;
      sR += shR * shEnv;
    }

    L[i] = sL;
    R[i] = sR;
  }
  normalizeIR(buf, 0.58);
  return buf;
}

function normalizeIR(buf, targetRms) {
  let sum = 0;
  const len = buf.length;
  for (let ch = 0; ch < buf.numberOfChannels; ch++) {
    const d = buf.getChannelData(ch);
    for (let i = 0; i < len; i++) sum += d[i] * d[i];
  }
  const rms = Math.sqrt(sum / Math.max(1, len * buf.numberOfChannels));
  if (rms < 1e-6) return;
  const g = targetRms / rms;
  for (let ch = 0; ch < buf.numberOfChannels; ch++) {
    const d = buf.getChannelData(ch);
    for (let i = 0; i < len; i++) d[i] = clamp(d[i] * g, -1, 1);
  }
}

// ============================================================================
// REAL-TIME AUDIO ENGINE GRAPH
// ============================================================================

export class SoundLabEngine {
  constructor() {
    this.ctx = null;
    this.node = null;
    this.running = false;
    this.fx = {
      dryMix: 0.52,
      // 5-Stage Convolution & Short Reverb Rack
      chassisMix: 0.42,
      earlyMix: 0.62,
      clusterMix: 0.68,
      hullConvMix: 0.65,
      lateMix: 0.72,
      preDelayMs: 28,
      // Space Geometry / IR Parameters (regenerates live!)
      deckSize: 1.25,
      steelRing: 0.72,
      hullThickness: 0.74,
      reverbDamp: 0.40,
      rt60: 4.2,
      shimmer: 0.14,
      // Master Shaping & Modulation FX
      hullFilterHz: 6800,
      subBoostDb: 4.5,
      bodyDb: 1.0,
      airDb: 1.5,
      chorusDepth: 0.35,
      delayMix: 0.24,
      delayMs: 240,
      delayFb: 0.42,
      masterGain: 0.85,
    };
    this.irBuffers = {};
    this._rebuildTimer = null;
  }

  async start(initialSynthParams, initialFxParams) {
    if (initialFxParams) Object.assign(this.fx, initialFxParams);
    if (!this.ctx) {
      this.ctx = new (window.AudioContext || window.webkitAudioContext)({ sampleRate: 48000 });
      await this.ctx.audioWorklet.addModule("./worklet.js?v=" + Date.now());

      this.node = new AudioWorkletNode(this.ctx, "ew-modular-synth", {
        numberOfInputs: 0,
        numberOfOutputs: 2,
        outputChannelCount: [2, 2],
      });

      // Splitters / Master Bus
      this.dryGain = this.ctx.createGain();
      this.chassisGain = this.ctx.createGain();
      this.earlyGain = this.ctx.createGain();
      this.clusterGain = this.ctx.createGain();
      this.hullConvGain = this.ctx.createGain();
      this.lateGain = this.ctx.createGain();
      this.preDelay = this.ctx.createDelay(0.5);

      // 5 Real-Time FFT Convolution Nodes!
      this.convChassis = this.ctx.createConvolver();
      this.convEarly = this.ctx.createConvolver();
      this.convCluster = this.ctx.createConvolver();
      this.convHull = this.ctx.createConvolver();
      this.convLate = this.ctx.createConvolver();

      // Stereo Chorus / Flanger Modulator (gives lush motion to turbines & space!)
      this.chorusDelayL = this.ctx.createDelay(0.05);
      this.chorusDelayR = this.ctx.createDelay(0.05);
      this.chorusDelayL.delayTime.value = 0.011;
      this.chorusDelayR.delayTime.value = 0.015;
      this.chorusLfo = this.ctx.createOscillator();
      this.chorusLfo.frequency.value = 0.42;
      this.chorusDepthL = this.ctx.createGain();
      this.chorusDepthR = this.ctx.createGain();
      this.chorusLfo.connect(this.chorusDepthL);
      this.chorusLfo.connect(this.chorusDepthR);
      this.chorusDepthL.connect(this.chorusDelayL.delayTime);
      this.chorusDepthR.connect(this.chorusDelayR.delayTime);
      this.chorusLfo.start();
      this.chorusMix = this.ctx.createGain();

      // Stereo Corridor Echo Delay (filtered feedback)
      this.echoDelay = this.ctx.createDelay(1.5);
      this.echoFb = this.ctx.createGain();
      this.echoLp = this.ctx.createBiquadFilter();
      this.echoLp.type = "lowpass";
      this.echoLp.frequency.value = 1850;
      this.echoMix = this.ctx.createGain();
      this.echoDelay.connect(this.echoLp);
      this.echoLp.connect(this.echoFb);
      this.echoFb.connect(this.echoDelay);
      this.echoLp.connect(this.echoMix);

      // Master Hull Filter + 3-Band EQ + Glue Compressor + Limiter + Analyser
      this.sumBus = this.ctx.createGain();
      this.hullMasterFilter = this.ctx.createBiquadFilter();
      this.hullMasterFilter.type = "lowpass";
      this.hullMasterFilter.Q.value = 0.95;

      this.eqSub = this.ctx.createBiquadFilter();
      this.eqSub.type = "lowshelf";
      this.eqSub.frequency.value = 62;

      this.eqBody = this.ctx.createBiquadFilter();
      this.eqBody.type = "peaking";
      this.eqBody.frequency.value = 280;
      this.eqBody.Q.value = 0.9;

      this.eqAir = this.ctx.createBiquadFilter();
      this.eqAir.type = "highshelf";
      this.eqAir.frequency.value = 5200;

      this.comp = this.ctx.createDynamicsCompressor();
      this.comp.threshold.value = -14;
      this.comp.knee.value = 14;
      this.comp.ratio.value = 3.2;
      this.comp.attack.value = 0.008;
      this.comp.release.value = 0.16;

      this.master = this.ctx.createGain();
      this.analyser = this.ctx.createAnalyser();
      this.analyser.fftSize = 2048;
      this.analyser.smoothingTimeConstant = 0.78;

      // === WIRE THE MODULAR ROUTING GRAPH ===
      // Out 0 (Main Modular Bus) -> Dry + 4 Convolvers + PreDelay->Late + Chorus + Echo
      this.node.connect(this.dryGain, 0);
      this.dryGain.connect(this.sumBus);

      this.node.connect(this.convChassis, 0);
      this.convChassis.connect(this.chassisGain);
      this.chassisGain.connect(this.sumBus);

      this.node.connect(this.convEarly, 0);
      this.convEarly.connect(this.earlyGain);
      this.earlyGain.connect(this.sumBus);

      // Feed Early Reflections ALSO into Short Cluster (cascaded acoustic realism!)
      this.node.connect(this.convCluster, 0);
      this.convEarly.connect(this.convCluster);
      this.convCluster.connect(this.clusterGain);
      this.clusterGain.connect(this.sumBus);

      // Out 1 (Dedicated 4th-order Hull Structural Bus) + Out 0 -> Hull Plate Convolver
      this.node.connect(this.convHull, 1);
      this.convHull.connect(this.hullConvGain);
      this.hullConvGain.connect(this.sumBus);

      // Late Cavernous Space Tail (fed by PreDelay from Main + Hull + Cluster!)
      this.node.connect(this.preDelay, 0);
      this.convHull.connect(this.preDelay);
      this.preDelay.connect(this.convLate);
      this.convLate.connect(this.lateGain);
      this.lateGain.connect(this.sumBus);

      // Chorus & Corridor Echo parallel sends
      const splitter = this.ctx.createChannelSplitter(2);
      const merger = this.ctx.createChannelMerger(2);
      this.node.connect(splitter, 0);
      splitter.connect(this.chorusDelayL, 0);
      splitter.connect(this.chorusDelayR, 1);
      this.chorusDelayL.connect(merger, 0, 0);
      this.chorusDelayR.connect(merger, 0, 1);
      merger.connect(this.chorusMix);
      this.chorusMix.connect(this.sumBus);

      this.node.connect(this.echoDelay, 0);
      this.echoMix.connect(this.sumBus);

      // Master Console Chain -> Speakers
      this.sumBus.connect(this.hullMasterFilter);
      this.hullMasterFilter.connect(this.eqSub);
      this.eqSub.connect(this.eqBody);
      this.eqBody.connect(this.eqAir);
      this.eqAir.connect(this.comp);
      this.comp.connect(this.master);
      this.master.connect(this.analyser);
      this.analyser.connect(this.ctx.destination);

      this.rebuildIRs();
      this.applyFx();
    }
    if (initialSynthParams) this.patchSynth(initialSynthParams);
    if (this.ctx.state === "suspended") await this.ctx.resume();
    this.running = true;
  }

  async stop() {
    if (this.ctx && this.ctx.state === "running") {
      await this.ctx.suspend();
    }
    this.running = false;
  }

  setSynth(key, value) {
    if (this.node) this.node.port.postMessage({ type: "set", key, value: Number(value) });
  }

  patchSynth(params) {
    if (this.node) this.node.port.postMessage({ type: "patch", params });
  }

  trigger(what, vel = 1.0) {
    if (this.node) this.node.port.postMessage({ type: "trigger", what, vel });
  }

  setFx(key, value) {
    this.fx[key] = Number(value);
    this.applyFx();
    if (["deckSize", "steelRing", "hullThickness", "reverbDamp", "rt60", "shimmer"].includes(key)) {
      clearTimeout(this._rebuildTimer);
      this._rebuildTimer = setTimeout(() => this.rebuildIRs(), 75);
    }
  }

  patchFx(fxParams) {
    Object.assign(this.fx, fxParams);
    this.applyFx();
    this.rebuildIRs();
  }

  applyFx() {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const s = (param, v) => param.setTargetAtTime(v, now, 0.025);
    const f = this.fx;
    s(this.dryGain.gain, f.dryMix);
    s(this.chassisGain.gain, f.chassisMix);
    s(this.earlyGain.gain, f.earlyMix);
    s(this.clusterGain.gain, f.clusterMix);
    s(this.hullConvGain.gain, f.hullConvMix);
    s(this.lateGain.gain, f.lateMix);
    s(this.preDelay.delayTime, clamp(f.preDelayMs / 1000, 0.001, 0.45));
    s(this.hullMasterFilter.frequency, clamp(f.hullFilterHz, 120, 18000));
    s(this.eqSub.gain, f.subBoostDb);
    s(this.eqBody.gain, f.bodyDb);
    s(this.eqAir.gain, f.airDb);
    s(this.chorusDepthL.gain, f.chorusDepth * 0.0045);
    s(this.chorusDepthR.gain, -f.chorusDepth * 0.0045);
    s(this.chorusMix.gain, f.chorusDepth * 0.42);
    s(this.echoDelay.delayTime, clamp(f.delayMs / 1000, 0.02, 1.2));
    s(this.echoFb.gain, clamp(f.delayFb, 0, 0.82));
    s(this.echoMix.gain, f.delayMix);
    s(this.master.gain, f.masterGain);
  }

  rebuildIRs() {
    if (!this.ctx) return;
    const f = this.fx;
    this.irBuffers.chassis = buildChassisIR(this.ctx, { size: f.deckSize, steel: f.steelRing });
    this.irBuffers.early = buildEarly3DIR(this.ctx, { size: f.deckSize, steel: f.steelRing, damp: f.reverbDamp });
    this.irBuffers.cluster = buildShortClusterIR(this.ctx, { size: f.deckSize, steel: f.steelRing, damp: f.reverbDamp });
    this.irBuffers.hull = buildHullPlateIR(this.ctx, { hullThickness: f.hullThickness, steel: f.steelRing });
    this.irBuffers.late = buildLateSpaceIR(this.ctx, { rt60: f.rt60, damp: f.reverbDamp, shimmer: f.shimmer, steel: f.steelRing });

    this.convChassis.buffer = this.irBuffers.chassis;
    this.convEarly.buffer = this.irBuffers.early;
    this.convCluster.buffer = this.irBuffers.cluster;
    this.convHull.buffer = this.irBuffers.hull;
    this.convLate.buffer = this.irBuffers.late;
  }
}

// ============================================================================
// MODULAR SCENE PRESETS (Loads Live Knobs & 5-Stage Convolvers — Never Hardcoded!)
// ============================================================================

export const SCENES = [
  {
    id: "spaceship-battle-deck",
    name: "Spaceship Command Deck (Under Fire)",
    tag: "SPACESHIP · FULL ENV",
    desc: "Deep reactor & hull sub-ambience, multi-zone ventilation ducts & fans, hydraulic coolant pumps, bridge UI panels, distant echoing red-alert klaxon, AND huge external cannons & laser batteries booming THROUGH 40cm armored titanium hull.",
    synth: {
      spaceLevel: 0.74, spaceFreq: 40, spaceBuzz: 0.30, spaceDrift: 0.48, spaceSub: 0.85,
      ventLevel: 0.56, ventCutoff: 740, ventFanHz: 24, ventFanDepth: 0.34, ventDuctRes: 0.64, ventDuctHz: 182,
      pumpLevel: 0.48, pumpRate: 0.65, pumpPressure: 0.78, pumpPipeHz: 132,
      cannonLevel: 0.92, cannonAuto: 1, cannonRate: 0.28, cannonHullMuffle: 0.76, cannonSubHz: 34, cannonRattle: 0.82,
      laserLevel: 0.68, laserAuto: 1, laserRate: 0.34, laserPitch: 860, laserFold: 0.72,
      uiLevel: 0.46, uiActivity: 0.62, alertOn: 0.42, alertPitch: 510,
      metalLevel: 0.16, metalDensity: 0.30, metalPitch: 1550, metalDecay: 0.22,
      scrapeLevel: 0.12, scrapeFreq: 130, scrapeGrit: 0.45,
      magicLevel: 0.0, lfoRate: 0.16, lfoToVent: 0.35, lfoToSpace: 0.28,
      masterDrive: 0.30, masterWidth: 1.32, hullSend: 0.82,
    },
    fx: {
      dryMix: 0.44, chassisMix: 0.46, earlyMix: 0.68, clusterMix: 0.74, hullConvMix: 0.82, lateMix: 0.78,
      preDelayMs: 32, deckSize: 1.35, steelRing: 0.76, hullThickness: 0.78, reverbDamp: 0.42, rt60: 4.6, shimmer: 0.10,
      hullFilterHz: 6200, subBoostDb: 5.5, bodyDb: 1.5, airDb: 1.0, chorusDepth: 0.38, delayMix: 0.26, delayMs: 245, delayFb: 0.44, masterGain: 0.86,
    },
  },
  {
    id: "deep-space-ambience",
    name: "Deep Space Hull & Warp Core Ambience",
    tag: "AMBIENCE · 8s REVERB",
    desc: "Ultra-lush pressurized hull silence: deep 34Hz reactor warmth, slow-breathing ventilation ducts, cavernous 7.5-second modulated space tail, subtle hull thermal groans, and quiet bridge telemetry.",
    synth: {
      spaceLevel: 0.90, spaceFreq: 34, spaceBuzz: 0.22, spaceDrift: 0.62, spaceSub: 0.95,
      ventLevel: 0.42, ventCutoff: 520, ventFanHz: 16, ventFanDepth: 0.22, ventDuctRes: 0.55, ventDuctHz: 148,
      pumpLevel: 0.22, pumpRate: 0.42, pumpPressure: 0.55, pumpPipeHz: 110,
      cannonLevel: 0.0, cannonAuto: 0, laserLevel: 0.0, laserAuto: 0,
      uiLevel: 0.28, uiActivity: 0.32, alertOn: 0.0,
      metalLevel: 0.0, scrapeLevel: 0.16, scrapeFreq: 95, scrapeGrit: 0.35,
      magicLevel: 0.14, magicRoot: 110, magicShimmer: 0.85,
      lfoRate: 0.11, lfoToVent: 0.45, lfoToSpace: 0.42,
      masterDrive: 0.18, masterWidth: 1.48, hullSend: 0.75,
    },
    fx: {
      dryMix: 0.34, chassisMix: 0.38, earlyMix: 0.62, clusterMix: 0.72, hullConvMix: 0.75, lateMix: 0.95,
      preDelayMs: 48, deckSize: 1.85, steelRing: 0.52, hullThickness: 0.82, reverbDamp: 0.50, rt60: 7.4, shimmer: 0.34,
      hullFilterHz: 3800, subBoostDb: 6.0, bodyDb: 2.0, airDb: 0.5, chorusDepth: 0.55, delayMix: 0.32, delayMs: 360, delayFb: 0.52, masterGain: 0.86,
    },
  },
  {
    id: "through-hull-cannons",
    name: "Huge Cannons Heard Through Armored Hull",
    tag: "WEAPONS · THROUGH-HULL",
    desc: "Colossal orbital deck cannons & incoming flak shells transmitted through 40cm armored bulkhead: seismic sub-35Hz chest concussion, dispersive steel-plate wave, loose bulkhead rattles, and cavernous steel bay tail.",
    synth: {
      spaceLevel: 0.48, spaceFreq: 38, spaceBuzz: 0.20, spaceDrift: 0.30, spaceSub: 0.75,
      ventLevel: 0.26, ventCutoff: 480, ventFanHz: 20, ventFanDepth: 0.20, ventDuctRes: 0.48, ventDuctHz: 165,
      pumpLevel: 0.0, cannonLevel: 1.0, cannonAuto: 1, cannonRate: 0.42, cannonHullMuffle: 0.86, cannonSubHz: 30, cannonRattle: 0.92,
      laserLevel: 0.0, laserAuto: 0, uiLevel: 0.15, uiActivity: 0.25, alertOn: 0.0,
      metalLevel: 0.10, metalDensity: 0.25, metalPitch: 1350, metalDecay: 0.26,
      scrapeLevel: 0.0, magicLevel: 0.0,
      masterDrive: 0.45, masterWidth: 1.25, hullSend: 1.0,
    },
    fx: {
      dryMix: 0.32, chassisMix: 0.52, earlyMix: 0.74, clusterMix: 0.82, hullConvMix: 0.98, lateMix: 0.84,
      preDelayMs: 26, deckSize: 1.55, steelRing: 0.86, hullThickness: 0.92, reverbDamp: 0.52, rt60: 5.2, shimmer: 0.0,
      hullFilterHz: 2800, subBoostDb: 7.5, bodyDb: 2.5, airDb: -1.5, chorusDepth: 0.20, delayMix: 0.24, delayMs: 195, delayFb: 0.38, masterGain: 0.88,
    },
  },
  {
    id: "naval-lasers-plasma",
    name: "Heavy Naval Lasers & Plasma Turrets",
    tag: "SCI-FI · PLASMA",
    desc: "Rapid-fire turret discharges: dispersive FM plasma whip, wavefolded ionizing crackle, sub-hull capacitor kick, stereo Doppler sweep, and wet steel corridor reverb.",
    synth: {
      spaceLevel: 0.40, spaceFreq: 52, spaceBuzz: 0.42, spaceDrift: 0.35, spaceSub: 0.55,
      ventLevel: 0.25, ventCutoff: 900, ventFanHz: 32, ventFanDepth: 0.25, ventDuctRes: 0.45, ventDuctHz: 220,
      pumpLevel: 0.0, cannonLevel: 0.35, cannonAuto: 0,
      laserLevel: 0.95, laserAuto: 1, laserRate: 0.65, laserPitch: 1050, laserFold: 0.88,
      uiLevel: 0.32, uiActivity: 0.45, alertOn: 0.0,
      metalLevel: 0.0, scrapeLevel: 0.0, magicLevel: 0.0,
      masterDrive: 0.42, masterWidth: 1.42, hullSend: 0.65,
    },
    fx: {
      dryMix: 0.48, chassisMix: 0.42, earlyMix: 0.65, clusterMix: 0.78, hullConvMix: 0.68, lateMix: 0.72,
      preDelayMs: 22, deckSize: 1.40, steelRing: 0.82, hullThickness: 0.62, reverbDamp: 0.28, rt60: 3.8, shimmer: 0.16,
      hullFilterHz: 9500, subBoostDb: 4.5, bodyDb: 1.0, airDb: 2.5, chorusDepth: 0.45, delayMix: 0.36, delayMs: 210, delayFb: 0.48, masterGain: 0.84,
    },
  },
  {
    id: "ac-vent-metal-scatter",
    name: "AC Unit, Ventilation Fans & Scattering Metal Parts",
    tag: "MECHANICAL · FOLEY",
    desc: "60/120Hz compressor & transformer hum, cylindrical metal duct resonance, blade-chopped airflow, and physical gravity-bouncing screws & metal shards inside a resonant room.",
    synth: {
      spaceLevel: 0.58, spaceFreq: 60, spaceBuzz: 0.78, spaceDrift: 0.15, spaceSub: 0.45,
      ventLevel: 0.82, ventCutoff: 1280, ventFanHz: 29, ventFanDepth: 0.44, ventDuctRes: 0.80, ventDuctHz: 215,
      pumpLevel: 0.25, pumpRate: 1.1, pumpPressure: 0.5, pumpPipeHz: 180,
      cannonLevel: 0.0, cannonAuto: 0, laserLevel: 0.0, laserAuto: 0,
      uiLevel: 0.0, alertOn: 0.0,
      metalLevel: 0.78, metalDensity: 0.82, metalPitch: 1850, metalDecay: 0.26,
      scrapeLevel: 0.0, magicLevel: 0.0,
      masterDrive: 0.26, masterWidth: 1.22, hullSend: 0.35,
    },
    fx: {
      dryMix: 0.50, chassisMix: 0.68, earlyMix: 0.75, clusterMix: 0.72, hullConvMix: 0.42, lateMix: 0.48,
      preDelayMs: 14, deckSize: 0.95, steelRing: 0.85, hullThickness: 0.45, reverbDamp: 0.32, rt60: 1.9, shimmer: 0.0,
      hullFilterHz: 11000, subBoostDb: 2.5, bodyDb: 1.5, airDb: 2.0, chorusDepth: 0.22, delayMix: 0.14, delayMs: 95, delayFb: 0.25, masterGain: 0.86,
    },
  },
  {
    id: "engineering-pumps-factory",
    name: "Hydraulic Coolant Pumps & Heavy Factory Bay",
    tag: "INDUSTRIAL · PUMPS",
    desc: "Heavy 3-phase hydraulic coolant pumps (vacuum intake, pressurized liquid surge, metallic check-valve clack), pipe resonance, industrial stamping impacts, and huge reverberant steel hall.",
    synth: {
      spaceLevel: 0.54, spaceFreq: 50, spaceBuzz: 0.62, spaceDrift: 0.22, spaceSub: 0.68,
      ventLevel: 0.48, ventCutoff: 680, ventFanHz: 19, ventFanDepth: 0.30, ventDuctRes: 0.58, ventDuctHz: 145,
      pumpLevel: 0.95, pumpRate: 0.82, pumpPressure: 0.92, pumpPipeHz: 126,
      cannonLevel: 0.62, cannonAuto: 1, cannonRate: 0.38, cannonHullMuffle: 0.55, cannonSubHz: 38, cannonRattle: 0.65,
      laserLevel: 0.0, laserAuto: 0, uiLevel: 0.12, uiActivity: 0.20, alertOn: 0.0,
      metalLevel: 0.38, metalDensity: 0.50, metalPitch: 1150, metalDecay: 0.24,
      scrapeLevel: 0.28, scrapeFreq: 135, scrapeGrit: 0.65, magicLevel: 0.0,
      masterDrive: 0.40, masterWidth: 1.25, hullSend: 0.72,
    },
    fx: {
      dryMix: 0.45, chassisMix: 0.50, earlyMix: 0.72, clusterMix: 0.80, hullConvMix: 0.70, lateMix: 0.76,
      preDelayMs: 30, deckSize: 1.65, steelRing: 0.78, hullThickness: 0.68, reverbDamp: 0.40, rt60: 4.0, shimmer: 0.0,
      hullFilterHz: 6800, subBoostDb: 5.0, bodyDb: 2.0, airDb: 0.5, chorusDepth: 0.25, delayMix: 0.22, delayMs: 265, delayFb: 0.40, masterGain: 0.86,
    },
  },
  {
    id: "metal-container-chair",
    name: "Metal Shipping Container + Chair Scrape & Room",
    tag: "CHAMBER · PHYSICAL",
    desc: "Helmholtz stick-slip floor scrapes and steel debris ringing inside a hyper-reflective corrugated metal shipping container (high Chassis + Early 3D + Short Cluster steel convolution!).",
    synth: {
      spaceLevel: 0.22, spaceFreq: 48, spaceBuzz: 0.12, spaceDrift: 0.20, spaceSub: 0.40,
      ventLevel: 0.18, ventCutoff: 420, ventFanHz: 12, ventFanDepth: 0.10, ventDuctRes: 0.35, ventDuctHz: 240,
      pumpLevel: 0.0, cannonLevel: 0.45, cannonAuto: 0, laserLevel: 0.0, laserAuto: 0,
      uiLevel: 0.0, alertOn: 0.0,
      metalLevel: 0.62, metalDensity: 0.55, metalPitch: 1320, metalDecay: 0.34,
      scrapeLevel: 0.85, scrapeFreq: 175, scrapeGrit: 0.62, magicLevel: 0.0,
      masterDrive: 0.22, masterWidth: 1.28, hullSend: 0.55,
    },
    fx: {
      dryMix: 0.34, chassisMix: 0.85, earlyMix: 0.92, clusterMix: 0.90, hullConvMix: 0.72, lateMix: 0.62,
      preDelayMs: 8, deckSize: 0.85, steelRing: 0.98, hullThickness: 0.55, reverbDamp: 0.18, rt60: 2.4, shimmer: 0.0,
      hullFilterHz: 12500, subBoostDb: 2.0, bodyDb: 2.5, airDb: 2.0, chorusDepth: 0.15, delayMix: 0.18, delayMs: 68, delayFb: 0.35, masterGain: 0.86,
    },
  },
  {
    id: "dark-fantasy-magic",
    name: "Dark-Fantasy Arcane Cathedral & Shimmer",
    tag: "EMBERWILD · MAGIC",
    desc: "Lush 8-second cathedral shimmer convolution with octave-up harmonic bloom, whispering air currents, crystalline FM bells, and deep arcane sub-resonance.",
    synth: {
      spaceLevel: 0.52, spaceFreq: 36.7, spaceBuzz: 0.08, spaceDrift: 0.55, spaceSub: 0.72,
      ventLevel: 0.30, ventCutoff: 1450, ventFanHz: 4, ventFanDepth: 0.18, ventDuctRes: 0.35, ventDuctHz: 293.66,
      pumpLevel: 0.0, cannonLevel: 0.0, cannonAuto: 0, laserLevel: 0.0, laserAuto: 0,
      uiLevel: 0.0, alertOn: 0.0, metalLevel: 0.0, scrapeLevel: 0.0,
      magicLevel: 0.92, magicRoot: 146.83, magicShimmer: 0.92,
      lfoRate: 0.14, lfoToVent: 0.55, lfoToSpace: 0.35,
      masterDrive: 0.14, masterWidth: 1.55, hullSend: 0.25,
    },
    fx: {
      dryMix: 0.32, chassisMix: 0.22, earlyMix: 0.58, clusterMix: 0.74, hullConvMix: 0.28, lateMix: 0.98,
      preDelayMs: 52, deckSize: 2.10, steelRing: 0.28, hullThickness: 0.35, reverbDamp: 0.30, rt60: 8.2, shimmer: 0.88,
      hullFilterHz: 14000, subBoostDb: 4.0, bodyDb: 1.0, airDb: 3.0, chorusDepth: 0.62, delayMix: 0.42, delayMs: 380, delayFb: 0.56, masterGain: 0.86,
    },
  },
];
