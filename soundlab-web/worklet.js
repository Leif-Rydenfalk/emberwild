// Emberwild Modular Real-Time AudioWorklet DSP Engine (48kHz Stereo, Zero WAVs)
// Runs inside the Web Audio rendering thread:
//   - Physical modal rigid-body metal scatter & bulkhead rattles (clamped-bar ratios)
//   - Helmholtz stick-slip friction (chair scrape / hull stress groan)
//   - True 3-phase hydraulic coolant pump cycle (intake vacuum -> fluid surge -> check-valve clack)
//   - Ducted ventilation + cylindrical standing-wave comb resonator + fan-blade AM + turbulence
//   - Reactor / electrical mains harmonic comb + transformer rectification buzz + slow warp drift
//   - Through-hull heavy cannon & impact generator (armored hull flexural wave + sub-drop + panel rattle)
//   - Heavy laser / plasma cannon (charge whine + dispersive chirp + wavefolded FM + ionized crackle)
//   - Bridge UI telemetry clicks, harmonic console chirps & reverberant red-alert dual-tone klaxon
//   - Arcane / cosmic granular shimmer & warm detuned harmonic choir
//   - Master real-time wavefolder/tape saturation + transient punch + stereo width

const TAU = Math.PI * 2;
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const fastTanh = (x) => {
  const c = clamp(x, -4.5, 4.5);
  const c2 = c * c;
  return (c * (27 + c2)) / (27 + 9 * c2);
};

class Rng {
  constructor(seed = 0x9e3779b9) {
    this.s = seed >>> 0 || 1;
  }
  u32() {
    let x = this.s;
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    this.s = x >>> 0;
    return this.s;
  }
  f() {
    return this.u32() / 4294967295;
  }
  signed() {
    return this.f() * 2 - 1;
  }
  range(a, b) {
    return a + (b - a) * this.f();
  }
}

class Svf {
  constructor() {
    this.low = 0;
    this.band = 0;
  }
  tick(x, cutoff, q, sr, mode = 0) {
    const f = clamp(2 * Math.sin((Math.PI * clamp(cutoff, 18, sr * 0.43)) / sr), 0.0008, 0.94);
    const damp = clamp(1 / clamp(q, 0.4, 24), 0.035, 2.2);
    const high = x - this.low - damp * this.band;
    this.band = clamp(this.band + f * high, -8, 8);
    this.low = clamp(this.low + f * this.band, -8, 8);
    if (mode === 1) return this.band;
    if (mode === 2) return high;
    if (mode === 3) return this.low + high;
    return this.low;
  }
}

class ColoredNoise {
  constructor() {
    this.b0 = this.b1 = this.b2 = this.b3 = this.b4 = this.b5 = this.b6 = 0;
    this.brown = 0;
  }
  pink(w) {
    this.b0 = 0.99886 * this.b0 + w * 0.0555179;
    this.b1 = 0.99332 * this.b1 + w * 0.0750759;
    this.b2 = 0.96900 * this.b2 + w * 0.1538520;
    this.b3 = 0.86650 * this.b3 + w * 0.3104856;
    this.b4 = 0.55000 * this.b4 + w * 0.5329522;
    this.b5 = -0.7616 * this.b5 - w * 0.0168980;
    const out = this.b0 + this.b1 + this.b2 + this.b3 + this.b4 + this.b5 + this.b6 + w * 0.5362;
    this.b6 = w * 0.115926;
    return out * 0.13;
  }
  brownTick(w) {
    this.brown = clamp(this.brown * 0.9925 + w * 0.06, -1.2, 1.2);
    return this.brown;
  }
}

class Modal {
  constructor(freq, decayS, sr) {
    this.y1 = 0;
    this.y2 = 0;
    this.set(freq, decayS, sr);
  }
  set(freq, decayS, sr) {
    const f = clamp(freq, 22, sr * 0.44);
    const r = Math.exp(-6.907755 / (Math.max(0.003, decayS) * sr));
    const w = (TAU * f) / sr;
    this.a1 = 2 * r * Math.cos(w);
    this.a2 = -(r * r);
    this.b0 = (1 - r) * Math.max(0.02, Math.sin(w));
  }
  tick(x) {
    const y = this.b0 * x + this.a1 * this.y1 + this.a2 * this.y2;
    this.y2 = this.y1;
    this.y1 = y;
    return y;
  }
}

class CombLine {
  constructor(maxLen) {
    this.buf = new Float32Array(maxLen);
    this.idx = 0;
    this.lp = 0;
  }
  tick(x, delaySamples, fb, damp) {
    const len = this.buf.length;
    const d = clamp(delaySamples, 2, len - 2);
    let r = this.idx - d;
    if (r < 0) r += len;
    const i0 = r | 0;
    const i1 = (i0 + 1) % len;
    const frac = r - i0;
    const rd = this.buf[i0] + (this.buf[i1] - this.buf[i0]) * frac;
    this.lp += damp * (rd - this.lp);
    this.buf[this.idx] = clamp(x + this.lp * fb, -6, 6);
    this.idx = (this.idx + 1) % len;
    return rd;
  }
}

class ModularSynthProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.rng = new Rng(20261205);
    this.sr = sampleRate;
    this.t = 0;

    // Live editable modular parameters (all tweakable at 60fps from the UI!)
    this.p = {
      // Module 1: Space / Reactor / Hull Ambience
      spaceLevel: 0.72,
      spaceFreq: 42,
      spaceBuzz: 0.32,
      spaceDrift: 0.45,
      spaceSub: 0.78,

      // Module 2: Ventilation Ducts & Cooling Fans
      ventLevel: 0.56,
      ventCutoff: 760,
      ventFanHz: 24,
      ventFanDepth: 0.36,
      ventDuctRes: 0.62,
      ventDuctHz: 185,

      // Module 3: Hydraulic / Coolant Pumps
      pumpLevel: 0.50,
      pumpRate: 0.68, // Hz (strokes per sec)
      pumpPressure: 0.75,
      pumpPipeHz: 138,

      // Module 4: Through-Hull Cannons & Heavy Impacts
      cannonLevel: 0.85,
      cannonAuto: 1, // 1 = auto battle cadence, 0 = manual trigger only
      cannonRate: 0.24, // avg shots/sec
      cannonHullMuffle: 0.72, // 0=open air, 1=deep armored hull
      cannonSubHz: 36,
      cannonRattle: 0.75,

      // Module 5: Lasers & Plasma Turrets
      laserLevel: 0.70,
      laserAuto: 1,
      laserRate: 0.30,
      laserPitch: 880,
      laserFold: 0.72,

      // Module 6: Bridge UI Panels & Red-Alert Klaxons
      uiLevel: 0.44,
      uiActivity: 0.55,
      alertOn: 0.35, // 0=off, >0=volume of distant echoing klaxon
      alertPitch: 520,

      // Module 7: Physical Metal Scatter / Debris / AC Rattles
      metalLevel: 0.22,
      metalDensity: 0.40,
      metalPitch: 1650,
      metalDecay: 0.24,

      // Module 8: Stick-Slip Friction (Chair Scrape / Hull Stress Groan)
      scrapeLevel: 0.14,
      scrapeFreq: 165,
      scrapeGrit: 0.55,

      // Module 9: Arcane / Cosmic Shimmer & Formant Bloom
      magicLevel: 0.0,
      magicRoot: 146.83,
      magicShimmer: 0.75,

      // Global LFO Modulation Matrix
      lfoRate: 0.18,
      lfoToVent: 0.35,
      lfoToSpace: 0.25,

      // Master Tone / Shaping before the 5-stage Web Audio Convolver Rack
      masterDrive: 0.28,
      masterWidth: 1.25,
      hullSend: 0.65,
    };

    // DSP states
    this.cnL = new ColoredNoise();
    this.cnR = new ColoredNoise();
    this.cnSub = new ColoredNoise();
    this.svfVentL = new Svf();
    this.svfVentR = new Svf();
    this.svfSpaceL = new Svf();
    this.svfSpaceR = new Svf();
    this.svfPump = new Svf();
    this.svfHullL = new Svf();
    this.svfHullR = new Svf();
    this.svfHullL2 = new Svf();
    this.svfHullR2 = new Svf();
    this.ductCombL = new CombLine(2048);
    this.ductCombR = new CombLine(2048);
    this.pumpPipe = new Modal(138, 0.22, this.sr);
    this.pumpValve = new Modal(1120, 0.06, this.sr);

    this.spacePh = 0;
    this.spacePh2 = 0.3;
    this.fanPh = 0;
    this.pumpPh = 0;
    this.lfoPh = 0;
    this.alertTimer = 1.6;
    this.cannonTimer = 1.1;
    this.laserTimer = 2.4;
    this.uiTimer = 0.4;
    this.metalTimer = 0.9;
    this.scrapeTimer = 2.2;
    this.magicTimer = 0.3;

    // Active dynamic voice pools (real-time spawned shots, lasers, rattles, UI chirps, scrapes, chimes!)
    this.voices = [];

    this.port.onmessage = (e) => {
      const msg = e.data;
      if (!msg) return;
      if (msg.type === "set") {
        this.p[msg.key] = msg.value;
      } else if (msg.type === "patch") {
        Object.assign(this.p, msg.params);
      } else if (msg.type === "trigger") {
        this.trigger(msg.what, msg.vel ?? 1.0);
      } else if (msg.type === "panic") {
        this.voices.length = 0;
      }
    };
  }

  trigger(what, vel = 1.0) {
    if (this.voices.length > 48) this.voices.shift();
    const sr = this.sr;

    if (what === "cannon") {
      const muffle = clamp(this.p.cannonHullMuffle, 0, 1);
      const pan = this.rng.range(-0.65, 0.65);
      // 1. Massive armored-hull cannon impact + dispersive flexural wave + shock crack
      this.voices.push({
        kind: "cannon",
        age: 0,
        dur: 2.6,
        vel: vel * this.p.cannonLevel,
        muffle,
        pan,
        subStart: 155 + this.rng.range(-18, 24),
        subEnd: clamp(this.p.cannonSubHz, 20, 75),
        subPh: 0,
        flexPh: 0,
        svfL: new Svf(),
        svfR: new Svf(),
        hullM1: new Modal(68 + this.rng.range(-8, 12), 0.72, sr),
        hullM2: new Modal(142 + this.rng.range(-14, 18), 0.48, sr),
        hullM3: new Modal(315 + this.rng.range(-25, 30), 0.28, sr),
      });
      // 2. Secondary interior bulkhead & loose bolt rattles AFTER the hull hit!
      if (this.p.cannonRattle > 0.05) {
        const rattleCount = 4 + ((this.p.cannonRattle * 8) | 0);
        for (let k = 0; k < rattleCount; k++) {
          this.spawnMetalHit(
            0.05 + this.rng.range(0.02, 0.42),
            this.rng.range(680, 3400),
            this.rng.range(0.08, 0.24),
            vel * this.p.cannonLevel * this.p.cannonRattle * 0.28,
            clamp(pan + this.rng.range(-0.45, 0.45), -0.95, 0.95),
            2 + ((this.rng.f() * 3) | 0)
          );
        }
      }
    } else if (what === "laser") {
      const pan = this.rng.range(-0.78, 0.78);
      const base = clamp(this.p.laserPitch, 220, 2400) * this.rng.range(0.82, 1.22);
      this.voices.push({
        kind: "laser",
        age: 0,
        dur: 1.45,
        vel: vel * this.p.laserLevel,
        pan,
        panEnd: clamp(pan + this.rng.range(-0.55, 0.55), -0.9, 0.9),
        cPh: 0,
        mPh: 0,
        subPh: 0,
        base,
        fold: this.p.laserFold,
        svf: new Svf(),
      });
    } else if (what === "ui") {
      const pan = this.rng.range(-0.7, 0.7);
      const notes = [523.25, 659.25, 783.99, 987.77, 1174.66, 1318.51, 1567.98];
      const f1 = notes[(this.rng.f() * notes.length) | 0];
      const f2 = notes[(this.rng.f() * notes.length) | 0];
      this.voices.push({
        kind: "ui",
        age: 0,
        dur: 0.28,
        vel: vel * this.p.uiLevel,
        pan,
        f1,
        f2,
        ph: 0,
        clickModal: new Modal(2600 + this.rng.range(-400, 900), 0.018, sr),
      });
    } else if (what === "alert") {
      this.voices.push({
        kind: "alert",
        age: 0,
        dur: 1.55,
        vel: vel * Math.max(0.35, this.p.alertOn),
        pan: this.rng.range(-0.25, 0.25),
        fBase: clamp(this.p.alertPitch, 240, 1100),
        ph1: 0,
        ph2: 0,
        svf: new Svf(),
      });
    } else if (what === "metal") {
      const burst = 3 + ((this.p.metalDensity * 7) | 0);
      for (let k = 0; k < burst; k++) {
        this.spawnMetalHit(
          this.rng.range(0, 0.35),
          this.p.metalPitch * this.rng.range(0.45, 2.3),
          this.p.metalDecay * this.rng.range(0.55, 1.35),
          vel * Math.max(0.25, this.p.metalLevel),
          this.rng.range(-0.9, 0.9),
          3 + ((this.rng.f() * 4) | 0)
        );
      }
    } else if (what === "scrape") {
      this.voices.push({
        kind: "scrape",
        age: 0,
        dur: this.rng.range(0.75, 1.65),
        vel: vel * Math.max(0.35, this.p.scrapeLevel),
        pan: this.rng.range(-0.55, 0.55),
        fStart: this.p.scrapeFreq * this.rng.range(0.8, 1.25),
        fEnd: this.p.scrapeFreq * this.rng.range(0.65, 1.55),
        grit: this.p.scrapeGrit,
        ph: 0,
        lfo: this.rng.f() * TAU,
        m1: new Modal(this.p.scrapeFreq * 1.15, 0.14, sr),
        m2: new Modal(this.p.scrapeFreq * 2.48, 0.08, sr),
        m3: new Modal(this.p.scrapeFreq * 4.32, 0.045, sr),
        svf: new Svf(),
      });
    } else if (what === "magic") {
      const root = clamp(this.p.magicRoot, 70, 440);
      const ratios = [1, 1.5, 2, 2.5, 3, 4, 4.5, 6];
      const f = root * ratios[(this.rng.f() * ratios.length) | 0];
      this.voices.push({
        kind: "magic",
        age: 0,
        dur: this.rng.range(1.6, 3.4),
        vel: vel * Math.max(0.35, this.p.magicLevel),
        pan: this.rng.range(-0.9, 0.9),
        f,
        cPh: 0,
        mPh: 0,
        svf: new Svf(),
      });
    } else if (what === "gunshot") {
      this.voices.push({
        kind: "gunshot",
        age: 0,
        dur: 0.9,
        vel,
        pan: this.rng.range(-0.2, 0.2),
        subPh: 0,
        svf: new Svf(),
        bolt: new Modal(1650, 0.08, sr),
      });
      this.spawnMetalHit(0.36, 5200, 0.18, vel * 0.35, this.rng.range(0.25, 0.75), 5);
    }
  }

  spawnMetalHit(delayS, freq, decayS, vel, pan, bounces) {
    const sr = this.sr;
    const ratios = [1.0, 2.756, 5.404, 8.933];
    this.voices.push({
      kind: "metal",
      age: -delayS,
      dur: decayS * 1.45,
      vel,
      pan,
      freq,
      decayS,
      bouncesLeft: bounces,
      nextBounce: this.rng.range(0.055, 0.135),
      modes: ratios.map((r, idx) => new Modal(freq * r, decayS * Math.pow(0.68, idx), sr)),
    });
  }

  process(inputs, outputs) {
    // Output 0 = Main Bus (goes into 5-stage Web Audio Convolver + FX Rack)
    // Output 1 = Dedicated Hull/Sub Direct Send (optional parallel structural bus)
    const out0 = outputs[0];
    if (!out0 || !out0[0]) return true;
    const outL = out0[0];
    const outR = out0[1] || out0[0];
    const hullOut = outputs[1] && outputs[1][0] ? outputs[1] : null;
    const hullL = hullOut ? hullOut[0] : null;
    const hullR = hullOut ? hullOut[1] || hullOut[0] : null;

    const n = outL.length;
    const sr = this.sr;
    const dt = 1 / sr;
    const p = this.p;

    // Auto-event schedulers (living environment!)
    const blockDt = n * dt;
    if (p.cannonLevel > 0.02 && p.cannonAuto > 0.5) {
      this.cannonTimer -= blockDt;
      if (this.cannonTimer <= 0) {
        this.trigger("cannon", this.rng.range(0.75, 1.15));
        const avg = 1 / Math.max(0.05, p.cannonRate);
        this.cannonTimer = avg * this.rng.range(0.45, 1.65);
      }
    }
    if (p.laserLevel > 0.02 && p.laserAuto > 0.5) {
      this.laserTimer -= blockDt;
      if (this.laserTimer <= 0) {
        this.trigger("laser", this.rng.range(0.7, 1.1));
        const avg = 1 / Math.max(0.05, p.laserRate);
        this.laserTimer = avg * this.rng.range(0.35, 1.5);
      }
    }
    if (p.uiLevel > 0.02 && p.uiActivity > 0.02) {
      this.uiTimer -= blockDt;
      if (this.uiTimer <= 0) {
        this.trigger("ui", this.rng.range(0.55, 1.0));
        this.uiTimer = (1.6 / Math.max(0.08, p.uiActivity)) * this.rng.range(0.2, 1.8);
      }
    }
    if (p.alertOn > 0.02) {
      this.alertTimer -= blockDt;
      if (this.alertTimer <= 0) {
        this.trigger("alert", 1.0);
        this.alertTimer = 2.65;
      }
    }
    if (p.metalLevel > 0.02 && p.metalDensity > 0.02) {
      this.metalTimer -= blockDt;
      if (this.metalTimer <= 0) {
        this.trigger("metal", this.rng.range(0.6, 1.1));
        this.metalTimer = (2.4 / Math.max(0.1, p.metalDensity)) * this.rng.range(0.4, 1.6);
      }
    }
    if (p.scrapeLevel > 0.02) {
      this.scrapeTimer -= blockDt;
      if (this.scrapeTimer <= 0) {
        this.trigger("scrape", this.rng.range(0.65, 1.0));
        this.scrapeTimer = this.rng.range(2.4, 5.2);
      }
    }
    if (p.magicLevel > 0.02) {
      this.magicTimer -= blockDt;
      if (this.magicTimer <= 0) {
        this.trigger("magic", this.rng.range(0.6, 1.0));
        this.magicTimer = this.rng.range(0.28, 0.95);
      }
    }

    // Update pump pipe resonator if frequency changed noticeably
    if ((this.t * 10 | 0) !== ((this.t + blockDt) * 10 | 0)) {
      this.pumpPipe.set(clamp(p.pumpPipeHz, 45, 420), 0.24, sr);
    }

    for (let i = 0; i < n; i++) {
      this.t += dt;
      this.lfoPh += (TAU * p.lfoRate) * dt;
      if (this.lfoPh > TAU) this.lfoPh -= TAU;
      const lfo = Math.sin(this.lfoPh);

      const wl = this.rng.signed();
      const wr = this.rng.signed();
      const pinkL = this.cnL.pink(wl);
      const pinkR = this.cnR.pink(wr);
      const brownL = this.cnL.brownTick(wl);
      const brownR = this.cnR.brownTick(wr);

      let mixL = 0;
      let mixR = 0;
      let hL = 0;
      let hR = 0;

      // === MODULE 1: DEEP SPACE REACTOR & PRESSURIZED HULL AMBIENCE ===
      if (p.spaceLevel > 0.005) {
        const drift = 1 + p.spaceDrift * 0.03 * Math.sin(this.t * 0.37) + p.lfoToSpace * 0.025 * lfo;
        const f0 = clamp(p.spaceFreq, 20, 120) * drift;
        this.spacePh += (TAU * f0) * dt;
        this.spacePh2 += (TAU * (f0 * 1.503)) * dt;
        if (this.spacePh > TAU * 64) this.spacePh -= TAU * 64;
        if (this.spacePh2 > TAU * 64) this.spacePh2 -= TAU * 64;

        let hum =
          Math.sin(this.spacePh) * 0.65 +
          Math.sin(this.spacePh * 2) * 0.32 +
          Math.sin(this.spacePh * 3) * 0.16 +
          Math.sin(this.spacePh2) * 0.22;
        if (p.spaceBuzz > 0.01) {
          hum += (Math.abs(Math.sin(this.spacePh * 2)) - 0.6366) * p.spaceBuzz * 0.65;
        }
        // Deep hull air sub-pressure bed
        const subCut = 75 + p.spaceSub * 115 + 25 * lfo;
        const airL = this.svfSpaceL.tick(brownL * 1.15 + pinkL * 0.22, subCut, 1.35, sr, 0);
        const airR = this.svfSpaceR.tick(brownR * 1.15 + pinkR * 0.22, subCut * 1.04, 1.35, sr, 0);
        const sL = (hum * 0.42 + airL * (0.65 + p.spaceSub * 0.6)) * p.spaceLevel;
        const sR = (hum * 0.42 + airR * (0.65 + p.spaceSub * 0.6)) * p.spaceLevel;
        mixL += sL;
        mixR += sR;
        hL += sL * 0.45;
        hR += sR * 0.45;
      }

      // === MODULE 2: DUCTED VENTILATION & COOLING FANS ===
      if (p.ventLevel > 0.005) {
        this.fanPh += (TAU * clamp(p.ventFanHz, 2, 120)) * dt;
        if (this.fanPh > TAU * 64) this.fanPh -= TAU * 64;
        // Slightly detuned dual-fan beat + smooth blade chop
        const blade = 1 - p.ventFanDepth * 0.45 * (0.5 - 0.5 * Math.sin(this.fanPh) * (0.8 + 0.2 * Math.sin(this.fanPh * 0.31)));
        const cut = clamp(p.ventCutoff * (1 + p.lfoToVent * 0.28 * lfo), 120, 9000);
        let vL = this.svfVentL.tick(pinkL * 0.85 + wl * 0.2, cut, 1.15, sr, 0) * blade;
        let vR = this.svfVentR.tick(pinkR * 0.85 + wr * 0.2, cut * 1.04, 1.15, sr, 0) * blade;
        // Cylindrical metal duct standing-wave comb resonator!
        if (p.ventDuctRes > 0.02) {
          const dSmp = sr / clamp(p.ventDuctHz, 50, 900);
          const cL = this.ductCombL.tick(vL, dSmp, 0.35 + p.ventDuctRes * 0.48, 0.28);
          const cR = this.ductCombR.tick(vR, dSmp * 1.06, 0.35 + p.ventDuctRes * 0.48, 0.28);
          vL = vL * 0.62 + cL * p.ventDuctRes * 0.55;
          vR = vR * 0.62 + cR * p.ventDuctRes * 0.55;
        }
        mixL += vL * p.ventLevel * 0.72;
        mixR += vR * p.ventLevel * 0.72;
      }

      // === MODULE 3: 3-PHASE HYDRAULIC / COOLANT PUMPS ===
      if (p.pumpLevel > 0.005) {
        const prevPh = this.pumpPh;
        this.pumpPh += clamp(p.pumpRate, 0.15, 4.0) * dt;
        if (this.pumpPh >= 1) this.pumpPh -= 1;
        const ph = this.pumpPh;
        // Phase A (0..0.35): pressurized liquid surge; Phase B (0.35..0.42): check-valve metallic snap; Phase C (0.45..0.85): vacuum intake draw
        let surge = 0;
        let valveImp = 0;
        if (ph < 0.36) {
          const u = ph / 0.36;
          const env = Math.sin(Math.PI * u);
          surge = this.svfPump.tick(brownL * 1.3 + pinkL * 0.5, 160 + 520 * p.pumpPressure * env, 2.2, sr, 0) * env;
        } else if (ph > 0.44 && ph < 0.82) {
          const u = (ph - 0.44) / 0.38;
          const env = Math.sin(Math.PI * u);
          surge = this.svfPump.tick(pinkR * 0.65, 950 + 600 * env, 1.8, sr, 1) * env * 0.45;
        }
        if ((prevPh < 0.36 && ph >= 0.36) || (prevPh > 0.9 && ph < 0.1)) {
          valveImp = 1.6 * p.pumpPressure;
        }
        const pipeRes = this.pumpPipe.tick(surge * 0.9 + valveImp * 0.45) * 1.5;
        const valveRing = this.pumpValve.tick(valveImp) * 1.1;
        const pv = (surge * 0.7 + pipeRes + valveRing) * p.pumpLevel * 0.75;
        mixL += pv * 0.85;
        mixR += pv * 1.12;
        hL += pv * 0.5;
        hR += pv * 0.5;
      }

      // === ACTIVE MODULAR EVENT VOICES ===
      for (let vi = this.voices.length - 1; vi >= 0; vi--) {
        const v = this.voices[vi];
        v.age += dt;
        if (v.age < 0) continue;
        if (v.age >= v.dur) {
          this.voices.splice(vi, 1);
          continue;
        }
        const t = v.age;
        const u = t / v.dur;
        const aPan = (clamp(v.pan, -1, 1) + 1) * 0.25 * Math.PI;
        const pl = Math.cos(aPan);
        const pr = Math.sin(aPan);

        if (v.kind === "cannon") {
          // THROUGH-HULL CANNON: structural flexural dispersion + seismic sub-drop + armored bulkhead modes!
          const fSub = v.subEnd + (v.subStart - v.subEnd) * Math.exp(-t * 14);
          v.subPh += TAU * fSub * dt;
          const sub = Math.sin(v.subPh) * Math.exp(-t * 2.1);

          // Flexural steel plate wave: high freq arrives FIRST (0..45ms), then drops into deep metallic hull shudder
          const fFlex = 95 + 1450 * Math.exp(-t * 42);
          v.flexPh += TAU * fFlex * dt;
          const flex = Math.sin(v.flexPh) * Math.exp(-t * 18) * (0.45 + 0.55 * v.muffle);

          // Explosive plasma/shell combustion noise filtered through armored hull thickness!
          const rawN = this.rng.signed();
          const crackle = this.rng.f() < 0.025 ? this.rng.range(0.5, 2.2) : 0;
          const hullCut = 260 + (1 - v.muffle) * 3200 * Math.exp(-t * 3.5);
          const nL = v.svfL.tick(rawN + crackle, hullCut, 1.35, sr, 0) * Math.exp(-t * 2.4);
          const nR = v.svfR.tick(this.rng.signed() + crackle, hullCut * 1.05, 1.35, sr, 0) * Math.exp(-t * 2.4);

          const exc = (t < 0.008 ? (1 - t / 0.008) * 2.4 : 0) + nL * 0.35;
          const hullModes =
            (v.hullM1.tick(exc) * 1.5 + v.hullM2.tick(exc) * 1.1 + v.hullM3.tick(exc) * (0.8 - 0.4 * v.muffle)) * 1.4;

          const sL = fastTanh((sub * 1.15 + flex * 0.5 + nL * 0.9 + hullModes) * 1.6) * v.vel;
          const sR = fastTanh((sub * 1.15 + flex * 0.5 + nR * 0.9 + hullModes) * 1.6) * v.vel;
          mixL += sL * pl;
          mixR += sR * pr;
          hL += sL * pl * 1.35;
          hR += sR * pr * 1.35;
        } else if (v.kind === "laser") {
          // Dispersive plasma/laser turret: quick charge -> tearing chirped whip + FM plasma + sub kick
          const env = t < 0.01 ? t / 0.01 : Math.exp(-(t - 0.01) * 3.2);
          const cf = v.base * (0.14 + 1.85 * Math.exp(-t * 9.5));
          v.mPh += TAU * (cf * 2.31) * dt;
          v.cPh += TAU * cf * dt;
          const idx = 7.5 * Math.exp(-t * 4.5) + 0.8;
          let sig = Math.sin(v.cPh + idx * Math.sin(v.mPh));
          // Wavefold plasma grit
          const g = 1 + v.fold * 6.5;
          sig = Math.sin(sig * g) * 0.65 + fastTanh(sig * g * 0.6) * 0.45;
          // Ionized air sizzle + hull-coupled low thump
          v.subPh += TAU * (48 + 190 * Math.exp(-t * 24)) * dt;
          const sub = Math.sin(v.subPh) * Math.exp(-t * 8) * 0.7;
          const sizzle = v.svf.tick(this.rng.signed(), 2800 * Math.exp(-t * 2.2) + 450, 2.4, sr, 1) * Math.exp(-t * 3.5);
          const panNow = v.pan + (v.panEnd - v.pan) * u;
          const pa = (clamp(panNow, -1, 1) + 1) * 0.25 * Math.PI;
          const out = fastTanh((sig * env * 0.75 + sub + sizzle * 0.55) * 1.4) * v.vel;
          mixL += out * Math.cos(pa);
          mixR += out * Math.sin(pa);
          hL += sub * v.vel * 0.8;
          hR += sub * v.vel * 0.8;
        } else if (v.kind === "ui") {
          // Tactile piezo click + warm bandlimited dual-step console telemetry chirp
          const f = t < 0.075 ? v.f1 : v.f2;
          v.ph += TAU * f * dt;
          const click = v.clickModal.tick(t < 0.0012 ? 1.5 : 0);
          const toneEnv = t < 0.004 ? t / 0.004 : Math.exp(-t * 14);
          const tone = (Math.sin(v.ph) * 0.75 + Math.sin(v.ph * 2) * 0.2) * toneEnv;
          const s = (click * 0.65 + tone * 0.55) * v.vel;
          mixL += s * pl;
          mixR += s * pr;
        } else if (v.kind === "alert") {
          // Distant shipwide red-alert klaxon (sweeping dual-osc brassy hull horn heard in reverberant bridge!)
          const env = t < 0.08 ? t / 0.08 : t > v.dur - 0.35 ? (v.dur - t) / 0.35 : 1;
          const sweep = u < 0.55 ? 1 - 0.14 * (u / 0.55) : 0.86;
          const f1 = v.fBase * sweep;
          const f2 = f1 * 1.189; // eerie minor-third / tritone tension
          v.ph1 += TAU * f1 * dt;
          v.ph2 += TAU * f2 * dt;
          const raw =
            fastTanh((Math.sin(v.ph1) + 0.5 * Math.sin(v.ph1 * 2) + 0.35 * Math.sin(v.ph1 * 3)) * 1.4) * 0.6 +
            fastTanh((Math.sin(v.ph2) + 0.4 * Math.sin(v.ph2 * 2)) * 1.3) * 0.45;
          // Bandpass through bulkhead PA speaker horn!
          const horn = v.svf.tick(raw, 1150, 1.8, sr, 1) * env * v.vel * 0.65;
          mixL += horn * pl;
          mixR += horn * pr;
          hL += horn * 0.35;
          hR += horn * 0.35;
        } else if (v.kind === "metal") {
          const exc = t < 0.0018 ? (1 - t / 0.0018) * (0.7 + 0.4 * this.rng.signed()) : 0;
          let sum = 0;
          const w = [1.0, 0.72, 0.48, 0.28];
          for (let m = 0; m < 4; m++) sum += v.modes[m].tick(exc) * w[m];
          const s = sum * v.vel * 1.8;
          mixL += s * pl;
          mixR += s * pr;
          // Spawn gravity bounce!
          if (v.bouncesLeft > 1 && t >= v.nextBounce) {
            v.bouncesLeft = 0;
            this.spawnMetalHit(
              0,
              v.freq * this.rng.range(0.96, 1.05),
              v.decayS * 0.82,
              v.vel * this.rng.range(0.52, 0.68),
              clamp(v.pan + this.rng.range(-0.15, 0.15), -0.95, 0.95),
              Math.max(1, v.bouncesLeft - 1)
            );
          }
        } else if (v.kind === "scrape") {
          const env = t < 0.04 ? t / 0.04 : t > v.dur - 0.12 ? (v.dur - t) / 0.12 : 1;
          v.lfo += TAU * 3.8 * dt;
          const pres = clamp(0.65 + 0.35 * Math.sin(v.lfo) + 0.22 * this.rng.signed(), 0.1, 1.25);
          const f = (v.fStart + (v.fEnd - v.fStart) * u) * (0.85 + 0.3 * pres);
          v.ph += f * dt;
          if (v.ph >= 1) v.ph -= 1;
          const saw = 2 * v.ph - 1;
          const imp = v.ph < 0.045 ? (1 - v.ph / 0.045) * 2.1 : 0;
          const exc = (saw * 0.4 + imp * 0.65 + this.rng.signed() * v.grit * 0.35) * pres;
          const body = v.m1.tick(exc) * 1.5 + v.m2.tick(exc) * 1.0 + v.m3.tick(exc) * 0.55;
          const s = fastTanh((body + v.svf.tick(exc, 1400, 2.0, sr, 1) * 0.35) * 1.3) * env * v.vel;
          mixL += s * pl;
          mixR += s * pr;
        } else if (v.kind === "magic") {
          const env = t < 0.06 ? t / 0.06 : Math.exp(-(t - 0.06) * (2.6 / v.dur));
          v.mPh += TAU * (v.f * 2.5) * dt;
          v.cPh += TAU * v.f * dt;
          const idx = 2.6 * Math.exp(-t * 2.5) + 0.15;
          const raw = Math.sin(v.cPh + idx * Math.sin(v.mPh));
          const s = v.svf.tick(raw, 4200 * (0.4 + 0.6 * env), 1.4, sr, 0) * env * v.vel * 0.42;
          mixL += s * pl;
          mixR += s * pr;
        } else if (v.kind === "gunshot") {
          const nwave = t < 0.004 ? (1 - 2 * (t / 0.004)) * 1.8 : 0;
          v.subPh += TAU * (34 + 240 * Math.exp(-t * 32)) * dt;
          const sub = Math.sin(v.subPh) * Math.exp(-t * 9);
          const blast = v.svf.tick(this.rng.signed(), 3200 * Math.exp(-t * 6) + 320, 1.1, sr, 0) * Math.exp(-t * 7);
          const bolt = v.bolt.tick(t < 0.0015 ? 1.8 : 0);
          const s = fastTanh((nwave + sub * 1.1 + blast * 1.2 + bolt) * 1.9) * v.vel;
          mixL += s * pl;
          mixR += s * pr;
          hL += s * 0.5;
          hR += s * 0.5;
        }
      }

      // Master worklet bus shaping (analog soft saturation + stereo width)
      const drive = 1 + clamp(p.masterDrive, 0, 2.5);
      const mid = 0.5 * (mixL + mixR);
      const side = 0.5 * (mixL - mixR) * clamp(p.masterWidth, 0, 1.8);
      outL[i] = fastTanh((mid + side) * drive) * 0.72;
      outR[i] = fastTanh((mid - side) * drive) * 0.72;

      if (hullL) {
        // 4th-order armored hull structural transmission filter on parallel hull bus!
        const hc = 160 + (1 - clamp(p.cannonHullMuffle, 0, 1)) * 650;
        const fl = this.svfHullL2.tick(this.svfHullL.tick(hL, hc, 1.25, sr, 0), hc * 1.15, 0.9, sr, 0);
        const fr = this.svfHullR2.tick(this.svfHullR.tick(hR, hc * 1.03, 1.25, sr, 0), hc * 1.18, 0.9, sr, 0);
        hullL[i] = fastTanh(fl * 1.4) * p.hullSend;
        hullR[i] = fastTanh(fr * 1.4) * p.hullSend;
      }
    }
    return true;
  }
}

registerProcessor("ew-modular-synth", ModularSynthProcessor);
