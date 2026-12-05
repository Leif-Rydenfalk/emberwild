// Emberwild Walkable Multi-Room Spaceship + Live Jazz & Symphonic Composer Worklet (48kHz)
// 10 Dedicated Independent Physical Outputs:
//   Out 0: Bridge Tactical Consoles (glass micro-clicks & soft telemetry)
//   Out 1: HVAC Ventilation Ducts & Fans
//   Out 2: Reactor Core & 3-Phase Hydraulic Coolant Pumps
//   Out 3: External Space Battle (Armored-Hull Broadsides & Torpedo Shockwaves)
//   Out 4: Point-Defense Turrets & Naval Lasers
//   Out 5: Realistic NASA/Airbus-Style Soft Caution Chime (warm E4->C4 muted bell, ZERO harsh buzz!)
//   Out 6: Ship Structural Hull Bed (omnidirectional low pressurized air + thermal groans/rattles)
//   Out 7: Music — Warm Rhodes Felt Electric Piano + Harp Arpeggios (positioned in Crew Quarters / Bridge!)
//   Out 8: Music — Upright Acoustic Walking Bass + Cello Drone (deep warm bass — excites subtle floor resonance!)
//   Out 9: Music — Brushed Jazz Drums + Muted Velvet Horn & Bowed Strings (spatialized across rooms!)

const TAU = Math.PI * 2;
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const fastTanh = (x) => {
  const c = clamp(x, -4.5, 4.5);
  const c2 = c * c;
  return (c * (27 + c2)) / (27 + 9 * c2);
};
const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12);

class Rng {
  constructor(seed = 0x51a9c3d7) { this.s = seed >>> 0 || 1; }
  u32() {
    let x = this.s;
    x ^= x << 13; x ^= x >>> 17; x ^= x << 5;
    this.s = x >>> 0;
    return this.s;
  }
  f() { return this.u32() / 4294967295; }
  signed() { return this.f() * 2 - 1; }
  range(a, b) { return a + (b - a) * this.f(); }
}

class Svf {
  constructor() { this.low = 0; this.band = 0; }
  tick(x, cutoff, q, sr, mode = 0) {
    const f = clamp(2 * Math.sin((Math.PI * clamp(cutoff, 16, sr * 0.43)) / sr), 0.0006, 0.94);
    const damp = clamp(1 / clamp(q, 0.45, 20), 0.04, 2.2);
    const high = x - this.low - damp * this.band;
    this.band = clamp(this.band + f * high, -6, 6);
    this.low = clamp(this.low + f * this.band, -6, 6);
    if (mode === 1) return this.band;
    if (mode === 2) return high;
    return this.low;
  }
}

class ColoredNoise {
  constructor() { this.b0 = this.b1 = this.b2 = this.b3 = this.b4 = this.b5 = this.b6 = 0; this.brown = 0; }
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
    this.brown = clamp(this.brown * 0.9935 + w * 0.054, -1.1, 1.1);
    return this.brown;
  }
}

class Modal {
  constructor(freq, decayS, sr) { this.y1 = 0; this.y2 = 0; this.set(freq, decayS, sr); }
  set(freq, decayS, sr) {
    const f = clamp(freq, 22, sr * 0.44);
    const r = Math.exp(-6.907755 / (Math.max(0.002, decayS) * sr));
    const w = (TAU * f) / sr;
    this.a1 = 2 * r * Math.cos(w);
    this.a2 = -(r * r);
    this.b0 = (1 - r) * Math.max(0.02, Math.sin(w));
  }
  tick(x) {
    const y = this.b0 * x + this.a1 * this.y1 + this.a2 * this.y2;
    this.y2 = this.y1; this.y1 = y;
    return y;
  }
}

// Musical Progressions (MIDI notes: bass + rich jazz/symphonic voicings + melody scale)
const PROGRESSIONS = {
  // 0: Midnight Space Jazz (ii9 - V13 - Imaj9 - VI7alt in C)
  0: [
    { bass: [38, 45, 41, 43], chord: [53, 57, 60, 64, 67], lead: [69, 72, 74, 76, 79, 81] }, // Dm9
    { bass: [43, 47, 50, 41], chord: [53, 57, 59, 64, 69], lead: [67, 71, 74, 76, 79, 81] }, // G13
    { bass: [36, 40, 43, 47], chord: [52, 55, 59, 62, 67], lead: [64, 67, 71, 74, 76, 79] }, // Cmaj9
    { bass: [45, 43, 41, 40], chord: [55, 58, 61, 64, 69], lead: [64, 67, 69, 72, 74, 76] }, // A7b9
  ],
  // 1: Revelation Space Noir (Cm9 - Abmaj9 - Fm9 - G7b13)
  1: [
    { bass: [36, 43, 39, 41], chord: [51, 55, 58, 62, 67], lead: [67, 70, 72, 74, 75, 79] }, // Cm9
    { bass: [44, 48, 51, 43], chord: [51, 55, 56, 60, 63], lead: [67, 68, 72, 75, 79, 80] }, // Abmaj7
    { bass: [41, 44, 48, 46], chord: [51, 53, 56, 60, 67], lead: [65, 67, 68, 72, 75, 77] }, // Fm9
    { bass: [43, 47, 50, 38], chord: [53, 56, 59, 62, 67], lead: [67, 68, 71, 74, 75, 79] }, // G7b9
  ],
  // 2: Warm Symphonic Space Odyssey (Dm - Bbmaj7 - Fmaj9 - Csus2)
  2: [
    { bass: [38, 38, 45, 41], chord: [50, 57, 62, 65, 69], lead: [69, 72, 74, 76, 77, 81] },
    { bass: [34, 41, 46, 45], chord: [50, 53, 57, 62, 69], lead: [69, 70, 74, 77, 81, 82] },
    { bass: [41, 45, 48, 43], chord: [52, 57, 60, 64, 69], lead: [69, 72, 76, 77, 79, 81] },
    { bass: [36, 43, 48, 40], chord: [52, 55, 60, 62, 67], lead: [67, 72, 74, 76, 79, 81] },
  ],
};

class ShipComposerWorklet extends AudioWorkletProcessor {
  constructor() {
    super();
    this.sr = sampleRate;
    this.rng = new Rng(20261205);
    this.t = 0;

    this.p = {
      // Ship Systems
      battleIntensity: 0.35, // balanced by default so you hear the jazz + subtle distant battle!
      uiLevel: 0.52,
      uiRate: 0.72,
      ventLevel: 0.54,
      ventFanHz: 21,
      reactorLevel: 0.68,
      pumpRate: 0.58,
      cannonLevel: 0.88,
      laserLevel: 0.65,
      alertLevel: 0.0, // OFF by default — realistic warm NASA chime when enabled or triggered!
      hullBedLevel: 0.72,

      // Live Jazz & Symphonic Music Composer!
      musicOn: 1,
      musicLevel: 0.78,
      progression: 0, // 0=Midnight Jazz, 1=Revelation Noir, 2=Symphonic Odyssey
      bpm: 84,
      swing: 0.58,
      rhodesLevel: 0.82,
      bassLevel: 0.85,
      drumsLevel: 0.65,
      hornLevel: 0.62,
      stringsLevel: 0.45,
      vinylCrackle: 0.16,
    };

    // Ship DSP states
    this.cnVent = new ColoredNoise();
    this.cnPump = new ColoredNoise();
    this.cnHullL = new ColoredNoise();
    this.cnHullR = new ColoredNoise();
    this.svfVent = new Svf();
    this.svfPump = new Svf();
    this.svfHullL = new Svf();
    this.svfHullR = new Svf();
    this.pipeModal = new Modal(118, 0.26, this.sr);
    this.valveModal = new Modal(980, 0.045, this.sr);

    // Music DSP states
    this.svfRhodes = new Svf();
    this.svfBass = new Svf();
    this.svfHorn = new Svf();
    this.svfStrings = new Svf();
    this.svfBrush = new Svf();
    this.cnDrum = new ColoredNoise();

    this.fanPh = 0; this.fanPh2 = 1.2;
    this.reactorPh = 0; this.reactorPh2 = 0.7;
    this.pumpPh = 0;

    // Sequencer clocks
    this.stepAccum = 0;
    this.stepIdx = 0; // 16th-note step (0..63 = 4 bars)
    this.uiTimer = 0.4;
    this.cannonTimer = 1.8;
    this.laserTimer = 2.9;
    this.alertTimer = 5.0;
    this.groanTimer = 5.5;

    // Active Voice Pools
    this.uiVoices = [];
    this.battleVoices = [];
    this.laserVoices = [];
    this.chimeVoices = [];
    this.hullGroans = [];

    this.rhodesVoices = [];
    this.bassVoices = [];
    this.drumVoices = [];
    this.hornVoices = [];
    this.stringVoices = [];

    this.port.onmessage = (e) => {
      const m = e.data;
      if (!m) return;
      if (m.type === "set") this.p[m.key] = m.value;
      else if (m.type === "patch") Object.assign(this.p, m.params);
      else if (m.type === "trigger") this.trigger(m.what, m.vel ?? 1.0);
    };
  }

  // ============================================================================
  // LIVE PROCEDURAL JAZZ & SYMPHONIC SEQUENCER STEP (16th-note clock with swing!)
  // ============================================================================
  onMusicStep(step) {
    const p = this.p;
    if (p.musicOn < 0.5 || p.musicLevel < 0.01) return;
    const prog = PROGRESSIONS[Math.round(p.progression) % 3] || PROGRESSIONS[0];
    const bar = (step >> 4) % 4;
    const sub = step & 15; // 0..15 within bar
    const cur = prog[bar];
    const beatS = 60 / clamp(p.bpm, 45, 160);

    // 1. Warm Rhodes Felt Piano (lush staggered chord comping + gentle passing notes)
    if (p.rhodesLevel > 0.02 && (sub === 0 || sub === 6 || (sub === 11 && this.rng.f() < 0.55))) {
      const isMain = sub === 0;
      const dur = isMain ? beatS * 3.4 : beatS * 1.4;
      for (let idx = 0; idx < cur.chord.length; idx++) {
        if (!isMain && idx > 3) continue;
        if (this.rhodesVoices.length > 24) this.rhodesVoices.shift();
        this.rhodesVoices.push({
          age: -idx * 0.014, // natural pianist hand roll!
          dur,
          freq: mtof(cur.chord[idx]),
          vel: (isMain ? 0.34 : 0.20) * this.rng.range(0.82, 1.05),
          ph: 0, mPh: 0,
        });
      }
    }

    // 2. Upright Acoustic Walking Bass (every quarter note: sub 0, 4, 8, 12)
    if (p.bassLevel > 0.02 && (sub % 4 === 0)) {
      const q = sub >> 2;
      const note = cur.bass[q % cur.bass.length];
      if (this.bassVoices.length > 6) this.bassVoices.shift();
      this.bassVoices.push({
        age: 0,
        dur: beatS * 1.15,
        freq: mtof(note),
        vel: (q === 0 ? 0.95 : 0.72) * this.rng.range(0.88, 1.04),
        ph: 0,
      });
    }

    // 3. Brushed Jazz Drums (ride cymbal spang-a-lang, soft wire brush snare on 2 & 4, feather kick on 1)
    if (p.drumsLevel > 0.02) {
      // Ride ping (jazz pattern: 0, 4, 7, 8, 12, 15)
      if (sub === 0 || sub === 4 || sub === 7 || sub === 8 || sub === 12 || sub === 15) {
        if (this.drumVoices.length > 14) this.drumVoices.shift();
        this.drumVoices.push({
          kind: "ride", age: 0, dur: 0.34,
          vel: (sub % 4 === 0 ? 0.38 : 0.24) * this.rng.range(0.85, 1.08),
          m1: new Modal(3420, 0.24, this.sr),
          m2: new Modal(5890, 0.16, this.sr),
          m3: new Modal(8640, 0.10, this.sr),
        });
      }
      // Wire brush snare swish on beats 2 & 4 (sub 4 & 12)
      if (sub === 4 || sub === 12) {
        this.drumVoices.push({ kind: "brush", age: 0, dur: 0.24, vel: 0.42 * this.rng.range(0.85, 1.05) });
      }
      // Feather-soft jazz kick on beat 1 (sub 0) & occasional syncopation (sub 10)
      if (sub === 0 || (sub === 10 && this.rng.f() < 0.45)) {
        this.drumVoices.push({ kind: "kick", age: 0, dur: 0.28, vel: sub === 0 ? 0.72 : 0.42, ph: 0 });
      }
    }

    // 4. Muted Velvet Space-Jazz Horn / Melody (lyrical sparse phrasing!)
    if (p.hornLevel > 0.02 && (sub === 2 || sub === 8 || sub === 14) && this.rng.f() < 0.52) {
      if (this.hornVoices.length > 4) this.hornVoices.shift();
      const note = cur.lead[(this.rng.f() * cur.lead.length) | 0];
      this.hornVoices.push({
        age: 0,
        dur: beatS * this.rng.range(1.6, 3.2),
        freq: mtof(note),
        vel: this.rng.range(0.42, 0.64),
        ph: 0, vibPh: 0,
      });
    }

    // 5. Lush Symphonic Bowed Strings (sustained warm pad chords on bar starts!)
    if (p.stringsLevel > 0.02 && sub === 0) {
      for (const midi of [cur.chord[0], cur.chord[2], cur.chord[4] || cur.chord[3] + 12]) {
        if (this.stringVoices.length > 10) this.stringVoices.shift();
        this.stringVoices.push({
          age: 0,
          dur: beatS * 4.6,
          freq: mtof(midi),
          vel: 0.28,
          ph1: this.rng.f() * TAU,
          ph2: this.rng.f() * TAU,
        });
      }
    }
  }

  trigger(what, vel = 1.0) {
    const sr = this.sr;
    if (what === "ui") {
      if (this.uiVoices.length > 14) this.uiVoices.shift();
      const scale = [392.0, 440.0, 523.25, 587.33, 659.25, 783.99];
      const f1 = scale[(this.rng.f() * scale.length) | 0];
      const f2 = scale[(this.rng.f() * scale.length) | 0];
      this.uiVoices.push({
        age: 0, dur: 0.19, vel, f1, f2, ph: 0,
        clickM: new Modal(2200 + this.rng.range(-250, 500), 0.011, sr),
      });
    } else if (what === "cannon" || what === "torpedo") {
      if (this.battleVoices.length > 12) this.battleVoices.shift();
      const heavy = what === "torpedo" || this.rng.f() < 0.45;
      this.battleVoices.push({
        age: 0, dur: heavy ? 3.2 : 2.1, vel: vel * (heavy ? 1.15 : 0.85),
        heavy, subPh: 0, flexPh: 0,
        subStart: heavy ? 132 : 172, subEnd: heavy ? 26 : 36,
        svf1: new Svf(), svf2: new Svf(),
        m1: new Modal(heavy ? 52 : 74, 0.78, sr),
        m2: new Modal(heavy ? 114 : 162, 0.46, sr),
        m3: new Modal(heavy ? 248 : 320, 0.24, sr),
      });
      for (let k = 0; k < (heavy ? 6 : 3); k++) {
        this.hullGroans.push({
          kind: "rattle", age: -this.rng.range(0.05, 0.42), dur: this.rng.range(0.11, 0.24),
          vel: vel * this.rng.range(0.14, 0.28),
          m1: new Modal(this.rng.range(520, 1800), 0.11, sr),
          m2: new Modal(this.rng.range(1250, 3400), 0.06, sr),
        });
      }
    } else if (what === "laser") {
      if (this.laserVoices.length > 10) this.laserVoices.shift();
      const burst = this.rng.f() < 0.55 ? 3 : 1;
      for (let b = 0; b < burst; b++) {
        this.laserVoices.push({
          age: -b * 0.11, dur: burst > 1 ? 0.48 : 1.15, vel: vel * (burst > 1 ? 0.7 : 0.95),
          base: (burst > 1 ? 660 : 880) * this.rng.range(0.85, 1.18),
          cPh: 0, mPh: 0, subPh: 0, svf: new Svf(),
        });
      }
    } else if (what === "alert") {
      // REALISTIC NASA / AIRBUS / CREW DRAGON CAUTION CHIME:
      // Two warm, gentle, muted electric-bell notes (E4 329.6Hz -> C4 261.6Hz), silky cosine envelope — ZERO harsh buzz!
      if (this.chimeVoices.length > 3) return;
      this.chimeVoices.push({ age: 0, dur: 0.72, freq: 329.63, vel: vel * 0.52, ph: 0 });
      this.chimeVoices.push({ age: -0.26, dur: 0.92, freq: 261.63, vel: vel * 0.46, ph: 0 });
    } else if (what === "groan") {
      this.hullGroans.push({
        kind: "groan", age: 0, dur: this.rng.range(1.3, 2.4), vel: vel * 0.42,
        fStart: this.rng.range(72, 114), fEnd: this.rng.range(52, 88), ph: 0,
        m1: new Modal(92, 0.34, sr), m2: new Modal(218, 0.22, sr), svf: new Svf(),
      });
    } else if (what === "airlock") {
      this.hullGroans.push({ kind: "airlock", age: 0, dur: 1.35, vel, svf: new Svf(), lockM: new Modal(162, 0.22, sr) });
    }
  }

  process(inputs, outputs) {
    const sr = this.sr, dt = 1 / sr;
    const n = outputs[0]?.[0]?.length || 128;
    const p = this.p;
    const blockDt = n * dt;

    const oUi = outputs[0]?.[0];
    const oVent = outputs[1]?.[0];
    const oReact = outputs[2]?.[0];
    const oBattle = outputs[3]?.[0];
    const oLaser = outputs[4]?.[0];
    const oAlert = outputs[5]?.[0];
    const oHullL = outputs[6]?.[0], oHullR = outputs[6]?.[1] || outputs[6]?.[0];
    const oRhodes = outputs[7]?.[0];
    const oBass = outputs[8]?.[0];
    const oEnsemble = outputs[9]?.[0];

    // Step music sequencer with natural jazz swing!
    if (p.musicOn >= 0.5 && p.musicLevel > 0.01) {
      const sixteenthS = (60 / clamp(p.bpm, 45, 160)) * 0.25;
      const isOdd = (this.stepIdx & 1) === 1;
      const swingFactor = isOdd ? (2 - clamp(p.swing, 0.5, 0.72) * 2) : (clamp(p.swing, 0.5, 0.72) * 2);
      const stepDur = sixteenthS * swingFactor;
      this.stepAccum += blockDt;
      if (this.stepAccum >= stepDur) {
        this.stepAccum -= stepDur;
        this.onMusicStep(this.stepIdx);
        this.stepIdx = (this.stepIdx + 1) & 63;
      }
    }

    // Autonomous ship schedulers
    if (p.uiLevel > 0.02 && p.uiRate > 0.02) {
      this.uiTimer -= blockDt;
      if (this.uiTimer <= 0) {
        this.trigger("ui", this.rng.range(0.45, 0.9));
        this.uiTimer = (1.5 / Math.max(0.1, p.uiRate)) * this.rng.range(0.3, 1.8);
      }
    }
    if (p.battleIntensity > 0.04) {
      this.cannonTimer -= blockDt;
      if (this.cannonTimer <= 0) {
        this.trigger(this.rng.f() < 0.3 ? "torpedo" : "cannon", this.rng.range(0.65, 1.05));
        this.cannonTimer = (5.0 / (0.25 + p.battleIntensity * 1.4)) * this.rng.range(0.45, 1.7);
      }
      this.laserTimer -= blockDt;
      if (this.laserTimer <= 0) {
        this.trigger("laser", this.rng.range(0.55, 0.9));
        this.laserTimer = (4.2 / (0.25 + p.battleIntensity * 1.4)) * this.rng.range(0.4, 1.6);
      }
      if (p.alertLevel > 0.02) {
        this.alertTimer -= blockDt;
        if (this.alertTimer <= 0) {
          this.trigger("alert", 1.0);
          this.alertTimer = 5.5;
        }
      }
    }
    this.groanTimer -= blockDt;
    if (this.groanTimer <= 0) {
      this.trigger("groan", 0.55 + p.battleIntensity * 0.4);
      this.groanTimer = this.rng.range(5.0, 10.5);
    }

    for (let i = 0; i < n; i++) {
      this.t += dt;

      // OUT 0: Bridge UI Consoles
      if (oUi) {
        let s = 0;
        for (let k = this.uiVoices.length - 1; k >= 0; k--) {
          const v = this.uiVoices[k]; v.age += dt;
          if (v.age >= v.dur) { this.uiVoices.splice(k, 1); continue; }
          const t = v.age;
          v.ph += TAU * (t < 0.055 ? v.f1 : v.f2) * dt;
          const atk = t < 0.005 ? 0.5 * (1 - Math.cos(Math.PI * t / 0.005)) : 1;
          const click = v.clickM.tick(t < 0.0008 ? 1.3 : 0) * 0.42;
          s += (Math.sin(v.ph) * 0.42 * atk * Math.exp(-t * 19) + click) * v.vel;
        }
        oUi[i] = fastTanh(s * 0.85) * p.uiLevel;
      }

      // OUT 1: HVAC Ventilation & Fans
      if (oVent) {
        this.fanPh += TAU * clamp(p.ventFanHz, 5, 65) * dt;
        this.fanPh2 += TAU * (clamp(p.ventFanHz, 5, 65) * 1.017) * dt;
        if (this.fanPh > TAU * 64) this.fanPh -= TAU * 64;
        if (this.fanPh2 > TAU * 64) this.fanPh2 -= TAU * 64;
        const w = this.rng.signed();
        const blade = 1 - 0.16 * (0.5 - 0.25 * (Math.sin(this.fanPh) + Math.sin(this.fanPh2)));
        oVent[i] = this.svfVent.tick(this.cnVent.pink(w) * 0.72 + this.cnVent.brownTick(w) * 0.48, 700 + 160 * Math.sin(this.t * 0.23), 0.9, sr, 0) * blade * p.ventLevel;
      }

      // OUT 2: Reactor & 3-Phase Hydraulic Pumps
      if (oReact) {
        const f0 = 36 * (1 + 0.007 * Math.sin(this.t * 0.29));
        this.reactorPh += TAU * f0 * dt; this.reactorPh2 += TAU * (f0 * 1.502) * dt;
        if (this.reactorPh > TAU * 64) this.reactorPh -= TAU * 64;
        if (this.reactorPh2 > TAU * 64) this.reactorPh2 -= TAU * 64;
        const core = Math.sin(this.reactorPh) * 0.55 + Math.sin(this.reactorPh * 2) * 0.22 + Math.sin(this.reactorPh2) * 0.16;
        const prevPh = this.pumpPh;
        this.pumpPh += clamp(p.pumpRate, 0.2, 2.4) * dt;
        if (this.pumpPh >= 1) this.pumpPh -= 1;
        const ph = this.pumpPh;
        let surge = 0, valve = 0;
        if (ph < 0.38) {
          const env = Math.sin(Math.PI * (ph / 0.38));
          surge = this.svfPump.tick(this.cnPump.brownTick(this.rng.signed()) * 1.2, 135 + 390 * env, 1.7, sr, 0) * env;
        } else if (ph > 0.48 && ph < 0.85) {
          const env = Math.sin(Math.PI * ((ph - 0.48) / 0.37));
          surge = this.svfPump.tick(this.cnPump.pink(this.rng.signed()) * 0.5, 640 + 340 * env, 1.4, sr, 1) * env * 0.35;
        }
        if (prevPh < 0.38 && ph >= 0.38) valve = 1.3;
        const pipe = this.pipeModal.tick(surge + valve * 0.3) * 1.15 + this.valveModal.tick(valve) * 0.65;
        oReact[i] = fastTanh((core * 0.62 + surge * 0.62 + pipe * 0.65) * 1.05) * p.reactorLevel;
      }

      // OUT 3: External Space Battle (Heavy Broadsides & Torpedo Impacts -> drives Metal Hull Resonance!)
      if (oBattle) {
        let bs = 0;
        for (let k = this.battleVoices.length - 1; k >= 0; k--) {
          const v = this.battleVoices[k]; v.age += dt;
          if (v.age >= v.dur) { this.battleVoices.splice(k, 1); continue; }
          const t = v.age;
          v.subPh += TAU * (v.subEnd + (v.subStart - v.subEnd) * Math.exp(-t * 11)) * dt;
          const sub = Math.sin(v.subPh) * Math.exp(-t * (v.heavy ? 1.4 : 2.3));
          v.flexPh += TAU * (68 + 1150 * Math.exp(-t * 36)) * dt;
          const flex = Math.sin(v.flexPh) * Math.exp(-t * 15) * 0.38;
          const raw = this.rng.signed() + (this.rng.f() < 0.016 ? this.rng.range(0.5, 1.7) : 0);
          const cut = 210 + 900 * Math.exp(-t * 3.8);
          const roar = v.svf2.tick(v.svf1.tick(raw, cut, 1.15, sr, 0), cut * 1.15, 0.85, sr, 0) * Math.exp(-t * 1.8);
          const exc = (t < 0.01 ? (1 - t / 0.01) * 2.2 : 0) + roar * 0.28;
          const hullM = (v.m1.tick(exc) * 1.45 + v.m2.tick(exc) * 0.95 + v.m3.tick(exc) * 0.5) * 1.2;
          bs += fastTanh((sub * 1.15 + flex + roar * 0.9 + hullM) * 1.35) * v.vel;
        }
        oBattle[i] = fastTanh(bs) * p.cannonLevel;
      }

      // OUT 4: Point-Defense Lasers
      if (oLaser) {
        let ls = 0;
        for (let k = this.laserVoices.length - 1; k >= 0; k--) {
          const v = this.laserVoices[k]; v.age += dt;
          if (v.age < 0) continue;
          if (v.age >= v.dur) { this.laserVoices.splice(k, 1); continue; }
          const t = v.age;
          const env = (t < 0.008 ? t / 0.008 : 1) * Math.exp(-t * (4.4 / v.dur));
          const cf = v.base * (0.16 + 1.55 * Math.exp(-t * 12));
          v.mPh += TAU * (cf * 2.25) * dt; v.cPh += TAU * cf * dt;
          const fm = Math.sin(v.cPh + (4.8 * Math.exp(-t * 5) + 0.5) * Math.sin(v.mPh));
          v.subPh += TAU * (52 + 165 * Math.exp(-t * 24)) * dt;
          const kick = Math.sin(v.subPh) * Math.exp(-t * 9) * 0.62;
          const plasma = v.svf.tick(fm * 0.72 + this.rng.signed() * 0.22, 2000 * Math.exp(-t * 2.5) + 340, 1.6, sr, 0);
          ls += fastTanh((plasma * env + kick) * 1.25) * v.vel;
        }
        oLaser[i] = fastTanh(ls * 0.8) * p.laserLevel;
      }

      // OUT 5: Realistic NASA/Airbus Soft Caution Chime (warm muted bell — ZERO harsh alarm!)
      if (oAlert) {
        let cs = 0;
        for (let k = this.chimeVoices.length - 1; k >= 0; k--) {
          const v = this.chimeVoices[k]; v.age += dt;
          if (v.age < 0) continue;
          if (v.age >= v.dur) { this.chimeVoices.splice(k, 1); continue; }
          const t = v.age;
          v.ph += TAU * v.freq * dt;
          const atk = t < 0.012 ? 0.5 * (1 - Math.cos(Math.PI * t / 0.012)) : 1;
          const env = atk * Math.exp(-t * 4.5);
          // Warm fundamental + gentle soft 2nd & 3rd bell partials (silky & realistic!)
          const bell = Math.sin(v.ph) * 0.76 + Math.sin(v.ph * 2.0) * 0.18 * Math.exp(-t * 8) + Math.sin(v.ph * 3.0) * 0.06 * Math.exp(-t * 14);
          cs += bell * env * v.vel;
        }
        oAlert[i] = fastTanh(cs) * clamp(p.alertLevel, 0, 0.7);
      }

      // OUT 6: Omnidirectional Deep Ship Hull Air + Structural Groans & Rattles
      if (oHullL) {
        const wl = this.rng.signed(), wr = this.rng.signed();
        const airL = this.svfHullL.tick(this.cnHullL.brownTick(wl) * 0.9 + this.cnHullL.pink(wl) * 0.2, 130 + 30 * Math.sin(this.t * 0.17), 1.05, sr, 0);
        const airR = this.svfHullR.tick(this.cnHullR.brownTick(wr) * 0.9 + this.cnHullR.pink(wr) * 0.2, 136 + 30 * Math.cos(this.t * 0.15), 1.05, sr, 0);
        let extra = 0;
        for (let k = this.hullGroans.length - 1; k >= 0; k--) {
          const g = this.hullGroans[k]; g.age += dt;
          if (g.age < 0) continue;
          if (g.age >= g.dur) { this.hullGroans.splice(k, 1); continue; }
          const t = g.age, u = t / g.dur;
          if (g.kind === "rattle") {
            const imp = t < 0.0016 ? 1 - t / 0.0016 : 0;
            extra += (g.m1.tick(imp) + g.m2.tick(imp) * 0.5) * g.vel;
          } else if (g.kind === "groan") {
            const env = Math.sin(Math.PI * u);
            g.ph += (g.fStart + (g.fEnd - g.fStart) * u) * dt; if (g.ph >= 1) g.ph -= 1;
            const exc = (2 * g.ph - 1) * 0.35 + (g.ph < 0.05 ? 1.15 : 0);
            extra += g.svf.tick(g.m1.tick(exc) + g.m2.tick(exc) * 0.55, 340, 1.3, sr, 0) * env * g.vel;
          } else if (g.kind === "airlock") {
            const hiss = g.svf.tick(this.rng.signed(), 2400 * (1 - 0.6 * u), 1.5, sr, 1) * Math.sin(Math.PI * Math.min(1, u * 1.25)) * 0.5;
            const clunk = g.lockM.tick(t > 0.05 && t < 0.058 ? 2.0 : 0) * 1.3;
            extra += (hiss + clunk) * g.vel;
          }
        }
        oHullL[i] = fastTanh((airL * 0.88 + extra * 0.68) * p.hullBedLevel);
        if (oHullR && oHullR !== oHullL) oHullR[i] = fastTanh((airR * 0.88 + extra * 0.65) * p.hullBedLevel);
      }

      // === OUT 7: MUSIC — WARM RHODES FELT ELECTRIC PIANO + VINYL CRACKLE ===
      if (oRhodes) {
        let rs = 0;
        const trem = 0.88 + 0.12 * Math.sin(TAU * 3.6 * this.t);
        for (let k = this.rhodesVoices.length - 1; k >= 0; k--) {
          const v = this.rhodesVoices[k]; v.age += dt;
          if (v.age < 0) continue;
          if (v.age >= v.dur) { this.rhodesVoices.splice(k, 1); continue; }
          const t = v.age;
          v.ph += TAU * v.freq * dt;
          v.mPh += TAU * (v.freq * 7.0) * dt; // Rhodes tine bell overtone!
          const atk = t < 0.008 ? t / 0.008 : 1;
          const env = atk * Math.exp(-t * 1.15);
          const tine = Math.sin(v.mPh) * 0.14 * Math.exp(-t * 16);
          const body = Math.sin(v.ph) * 0.78 + Math.sin(v.ph * 2) * 0.18 * Math.exp(-t * 3.5) + Math.sin(v.ph * 3) * 0.06 * Math.exp(-t * 6);
          rs += (body + tine) * env * v.vel;
        }
        // Subtle warm vintage record player crackle!
        const crackle = (p.musicOn >= 0.5 && p.vinylCrackle > 0.01 && this.rng.f() < 0.0018 * p.vinylCrackle)
          ? this.rng.range(-0.18, 0.18) * p.vinylCrackle : 0;
        const warm = this.svfRhodes.tick(rs * trem, 2600, 0.7, sr, 0) + crackle;
        oRhodes[i] = fastTanh(warm * 1.1) * p.rhodesLevel * p.musicLevel;
      }

      // === OUT 8: MUSIC — UPRIGHT ACOUSTIC WALKING BASS (Warm wood pluck -> feeds floor & metal bass resonance!) ===
      if (oBass) {
        let bs = 0;
        for (let k = this.bassVoices.length - 1; k >= 0; k--) {
          const v = this.bassVoices[k]; v.age += dt;
          if (v.age >= v.dur) { this.bassVoices.splice(k, 1); continue; }
          const t = v.age;
          v.ph += TAU * v.freq * dt;
          const atk = t < 0.010 ? t / 0.010 : 1;
          const env = atk * Math.exp(-t * 2.6);
          const pluck = Math.sin(v.ph) * 0.72 + Math.sin(v.ph * 2) * 0.34 * Math.exp(-t * 5.5) + Math.sin(v.ph * 3) * 0.14 * Math.exp(-t * 11);
          bs += pluck * env * v.vel;
        }
        oBass[i] = fastTanh(this.svfBass.tick(bs, 620, 0.85, sr, 0) * 1.25) * p.bassLevel * p.musicLevel;
      }

      // === OUT 9: MUSIC — BRUSHED JAZZ DRUMS + MUTED VELVET HORN + SYMPHONIC BOWED STRINGS ===
      if (oEnsemble) {
        let ds = 0;
        for (let k = this.drumVoices.length - 1; k >= 0; k--) {
          const v = this.drumVoices[k]; v.age += dt;
          if (v.age >= v.dur) { this.drumVoices.splice(k, 1); continue; }
          const t = v.age;
          if (v.kind === "ride") {
            const imp = t < 0.0012 ? 1 - t / 0.0012 : 0;
            ds += (v.m1.tick(imp) * 0.6 + v.m2.tick(imp) * 0.5 + v.m3.tick(imp) * 0.35) * v.vel;
          } else if (v.kind === "brush") {
            const env = (t < 0.025 ? t / 0.025 : 1) * Math.exp(-t * 11);
            ds += this.svfBrush.tick(this.cnDrum.pink(this.rng.signed()) * 1.6, 3800, 1.1, sr, 1) * env * v.vel;
          } else if (v.kind === "kick") {
            v.ph += TAU * (44 + 88 * Math.exp(-t * 26)) * dt;
            ds += Math.sin(v.ph) * Math.exp(-t * 12) * v.vel * 0.75;
          }
        }

        let hs = 0;
        for (let k = this.hornVoices.length - 1; k >= 0; k--) {
          const v = this.hornVoices[k]; v.age += dt;
          if (v.age >= v.dur) { this.hornVoices.splice(k, 1); continue; }
          const t = v.age, u = t / v.dur;
          const env = (t < 0.12 ? t / 0.12 : 1) * (u > 0.65 ? Math.max(0, (1 - u) / 0.35) : 1);
          v.vibPh += TAU * 4.8 * dt;
          const f = v.freq * (1 + 0.008 * Math.min(1, t * 2) * Math.sin(v.vibPh));
          v.ph += TAU * f * dt;
          // Muted jazz flugelhorn / Miles trumpet warmth (odd + soft even harmonics through velvet bandpass)
          const raw = Math.sin(v.ph) * 0.6 + Math.sin(v.ph * 2) * 0.32 + Math.sin(v.ph * 3) * 0.22 + Math.sin(v.ph * 4) * 0.1;
          hs += this.svfHorn.tick(raw, 1350 + 550 * env, 1.35, sr, 0) * env * v.vel;
        }

        let ss = 0;
        for (let k = this.stringVoices.length - 1; k >= 0; k--) {
          const v = this.stringVoices[k]; v.age += dt;
          if (v.age >= v.dur) { this.stringVoices.splice(k, 1); continue; }
          const t = v.age, u = t / v.dur;
          const env = Math.sin(Math.PI * u);
          v.ph1 += TAU * v.freq * dt;
          v.ph2 += TAU * (v.freq * 1.0045) * dt;
          const saw1 = ((v.ph1 / TAU) % 1) * 2 - 1;
          const saw2 = ((v.ph2 / TAU) % 1) * 2 - 1;
          ss += (saw1 + saw2) * 0.22 * env * v.vel;
        }
        const strFilt = this.svfStrings.tick(ss, 1650, 0.75, sr, 0);
        oEnsemble[i] = fastTanh((ds * p.drumsLevel + hs * p.hornLevel + strFilt * p.stringsLevel) * 0.95) * p.musicLevel;
      }
    }
    return true;
  }
}

registerProcessor("ew-ship-multiroom", ShipComposerWorklet);
