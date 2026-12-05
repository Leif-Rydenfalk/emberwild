// Emberwild Walkable Multi-Room Spaceship AudioWorklet (48kHz, 7 Independent Physical Object Buses!)
// Each output feeds its OWN dedicated short Per-Object Internal Convolver BEFORE entering the
// multi-room bulkhead occlusion engine & 360° True-Stereo Cross-Dispersing Global Ship Space!
//   Out 0: Bridge Console UI Panels (tactile glass micro-clicks, soft telemetry chirps, radar sweeps)
//   Out 1: Multi-Zone Ventilation & Cooling Fans (smooth pink/brown duct air + dual detuned fan blades)
//   Out 2: Reactor Core & Hydraulic Coolant Pumps (deep 36Hz fusion core + 3-phase hydraulic pipe strokes)
//   Out 3: External Space Battle (huge armored-hull broadsides, torpedo shockwaves, glancing plasma hits, hull groans)
//   Out 4: Point-Defense Railguns & Naval Lasers (turret recoil bursts, dispersive chirps, capacitor charge)
//   Out 5: Shipwide PA Alert (soft, warm, strictly volume-limited distant dual-tone warning pulse — NEVER harsh!)
//   Out 6: Ship Structural Hull Bed (omnidirectional sub-bass pressurized hull resonance + thermal stress ticks)

const TAU = Math.PI * 2;
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const fastTanh = (x) => {
  const c = clamp(x, -4.5, 4.5);
  const c2 = c * c;
  return (c * (27 + c2)) / (27 + 9 * c2);
};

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

class ShipWorkletProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.sr = sampleRate;
    this.rng = new Rng(20261205);
    this.t = 0;

    this.p = {
      battleIntensity: 0.72, // 0 = peaceful cruise, 1 = full fleet battle
      uiLevel: 0.62,
      uiRate: 0.85,
      ventLevel: 0.65,
      ventFanHz: 21,
      reactorLevel: 0.78,
      pumpRate: 0.62,
      cannonLevel: 0.90,
      laserLevel: 0.72,
      alertLevel: 0.24, // deliberately gentle & restrained!
      hullBedLevel: 0.82,
    };

    // DSP states
    this.cnVent = new ColoredNoise();
    this.cnPump = new ColoredNoise();
    this.cnHullL = new ColoredNoise();
    this.cnHullR = new ColoredNoise();
    this.svfVent = new Svf();
    this.svfPump = new Svf();
    this.svfHullL = new Svf();
    this.svfHullR = new Svf();
    this.pipeModal = new Modal(118, 0.28, this.sr);
    this.valveModal = new Modal(980, 0.055, this.sr);

    this.fanPh = 0;
    this.fanPh2 = 1.2;
    this.reactorPh = 0;
    this.reactorPh2 = 0.7;
    this.pumpPh = 0;

    this.uiTimer = 0.35;
    this.cannonTimer = 1.2;
    this.laserTimer = 2.0;
    this.alertTimer = 3.2;
    this.groanTimer = 4.8;

    this.uiVoices = [];
    this.battleVoices = [];
    this.laserVoices = [];
    this.alertVoices = [];
    this.hullGroans = [];

    this.port.onmessage = (e) => {
      const m = e.data;
      if (!m) return;
      if (m.type === "set") this.p[m.key] = m.value;
      else if (m.type === "patch") Object.assign(this.p, m.params);
      else if (m.type === "trigger") this.trigger(m.what, m.vel ?? 1.0);
    };
  }

  trigger(what, vel = 1.0) {
    const sr = this.sr;
    if (what === "ui") {
      if (this.uiVoices.length > 16) this.uiVoices.shift();
      // Subtle, organic sci-fi bridge telemetry: soft piezo click + warm low-volume sine/triangle data blip
      const scale = [392.0, 440.0, 523.25, 587.33, 659.25, 783.99, 880.0];
      const f1 = scale[(this.rng.f() * scale.length) | 0];
      const f2 = scale[(this.rng.f() * scale.length) | 0];
      const isSweep = this.rng.f() < 0.22;
      this.uiVoices.push({
        age: 0, dur: isSweep ? 0.42 : 0.22, vel,
        f1, f2, isSweep, ph: 0,
        clickM: new Modal(2100 + this.rng.range(-300, 600), 0.012, sr),
      });
    } else if (what === "cannon" || what === "torpedo") {
      if (this.battleVoices.length > 14) this.battleVoices.shift();
      const heavy = what === "torpedo" || this.rng.f() < 0.45;
      this.battleVoices.push({
        age: 0, dur: heavy ? 3.4 : 2.3, vel: vel * (heavy ? 1.15 : 0.85),
        heavy,
        subPh: 0, flexPh: 0,
        subStart: heavy ? 135 : 175,
        subEnd: heavy ? 26 : 36,
        svf1: new Svf(), svf2: new Svf(),
        m1: new Modal(heavy ? 54 : 76, 0.85, sr),
        m2: new Modal(heavy ? 118 : 168, 0.52, sr),
        m3: new Modal(heavy ? 265 : 340, 0.28, sr),
      });
      // Sympathetic loose bulkhead rattle after heavy impact!
      for (let k = 0; k < (heavy ? 6 : 3); k++) {
        this.hullGroans.push({
          kind: "rattle",
          age: -this.rng.range(0.06, 0.48),
          dur: this.rng.range(0.12, 0.28),
          vel: vel * this.rng.range(0.14, 0.30),
          m1: new Modal(this.rng.range(480, 1850), 0.12, sr),
          m2: new Modal(this.rng.range(1200, 3600), 0.07, sr),
        });
      }
    } else if (what === "laser") {
      if (this.laserVoices.length > 12) this.laserVoices.shift();
      const burst = this.rng.f() < 0.55 ? 3 : 1; // point-defense 3-round burst or single heavy beam
      for (let b = 0; b < burst; b++) {
        this.laserVoices.push({
          age: -b * 0.115,
          dur: burst > 1 ? 0.52 : 1.35,
          vel: vel * (burst > 1 ? 0.72 : 1.0),
          base: (burst > 1 ? 680 : 940) * this.rng.range(0.85, 1.2),
          cPh: 0, mPh: 0, subPh: 0,
          svf: new Svf(),
        });
      }
    } else if (what === "alert") {
      if (this.alertVoices.length > 2) return; // never stack alerts!
      this.alertVoices.push({
        age: 0, dur: 1.45, vel: vel * 0.55,
        ph1: 0, ph2: 0, svf: new Svf(),
      });
    } else if (what === "groan") {
      // Deep metallic hull thermal/battle stress groan
      this.hullGroans.push({
        kind: "groan",
        age: 0, dur: this.rng.range(1.4, 2.8), vel: vel * 0.45,
        fStart: this.rng.range(72, 118), fEnd: this.rng.range(52, 92),
        ph: 0,
        m1: new Modal(95, 0.38, sr), m2: new Modal(224, 0.24, sr),
        svf: new Svf(),
      });
    } else if (what === "airlock") {
      // Pneumatic seal hiss + heavy steel lock clunk
      this.hullGroans.push({
        kind: "airlock",
        age: 0, dur: 1.5, vel,
        svf: new Svf(),
        lockM: new Modal(165, 0.25, sr),
      });
    }
  }

  process(inputs, outputs) {
    const sr = this.sr;
    const dt = 1 / sr;
    const n = outputs[0]?.[0]?.length || 128;
    const p = this.p;
    const blockDt = n * dt;

    const oUi = outputs[0]?.[0];
    const oVent = outputs[1]?.[0];
    const oReact = outputs[2]?.[0];
    const oBattle = outputs[3]?.[0];
    const oLaser = outputs[4]?.[0];
    const oAlert = outputs[5]?.[0];
    const oHullL = outputs[6]?.[0];
    const oHullR = outputs[6]?.[1] || outputs[6]?.[0];

    // Autonomous ship life & battle event schedulers
    if (p.uiLevel > 0.02 && p.uiRate > 0.02) {
      this.uiTimer -= blockDt;
      if (this.uiTimer <= 0) {
        this.trigger("ui", this.rng.range(0.5, 0.95));
        this.uiTimer = (1.35 / Math.max(0.1, p.uiRate)) * this.rng.range(0.25, 1.8);
      }
    }
    if (p.battleIntensity > 0.04) {
      this.cannonTimer -= blockDt;
      if (this.cannonTimer <= 0) {
        this.trigger(this.rng.f() < 0.3 ? "torpedo" : "cannon", this.rng.range(0.65, 1.05));
        this.cannonTimer = (4.6 / (0.25 + p.battleIntensity * 1.4)) * this.rng.range(0.45, 1.7);
      }
      this.laserTimer -= blockDt;
      if (this.laserTimer <= 0) {
        this.trigger("laser", this.rng.range(0.6, 0.95));
        this.laserTimer = (3.8 / (0.25 + p.battleIntensity * 1.5)) * this.rng.range(0.4, 1.6);
      }
      if (p.alertLevel > 0.02 && p.battleIntensity > 0.45) {
        this.alertTimer -= blockDt;
        if (this.alertTimer <= 0) {
          this.trigger("alert", 1.0);
          this.alertTimer = 4.2; // spaced out, atmospheric, never annoying!
        }
      }
    }
    this.groanTimer -= blockDt;
    if (this.groanTimer <= 0) {
      this.trigger("groan", 0.6 + p.battleIntensity * 0.4);
      this.groanTimer = this.rng.range(4.5, 9.5);
    }

    for (let i = 0; i < n; i++) {
      this.t += dt;

      // === OUT 0: BRIDGE CONSOLE UI PANELS ===
      if (oUi) {
        let s = 0;
        for (let k = this.uiVoices.length - 1; k >= 0; k--) {
          const v = this.uiVoices[k];
          v.age += dt;
          if (v.age >= v.dur) { this.uiVoices.splice(k, 1); continue; }
          const t = v.age;
          const f = v.isSweep ? v.f1 * Math.pow(v.f2 / v.f1, t / v.dur) : (t < 0.06 ? v.f1 : v.f2);
          v.ph += TAU * f * dt;
          // Soft cosine-ramped pure telemetry tone + tactile glass micro-click
          const atk = t < 0.006 ? 0.5 * (1 - Math.cos(Math.PI * t / 0.006)) : 1;
          const dec = Math.exp(-t * (v.isSweep ? 7 : 18));
          const click = v.clickM.tick(t < 0.0008 ? 1.4 : 0) * 0.45;
          s += (Math.sin(v.ph) * 0.48 + Math.sin(v.ph * 2) * 0.08) * atk * dec * v.vel + click * v.vel;
        }
        oUi[i] = fastTanh(s * 0.9) * p.uiLevel;
      }

      // === OUT 1: VENTILATION DUCTS & DUAL COOLING FANS ===
      if (oVent) {
        this.fanPh += TAU * clamp(p.ventFanHz, 5, 65) * dt;
        this.fanPh2 += TAU * (clamp(p.ventFanHz, 5, 65) * 1.017) * dt;
        if (this.fanPh > TAU * 64) this.fanPh -= TAU * 64;
        if (this.fanPh2 > TAU * 64) this.fanPh2 -= TAU * 64;
        const w = this.rng.signed();
        const pk = this.cnVent.pink(w);
        const br = this.cnVent.brownTick(w);
        const blade = 1 - 0.18 * (0.5 - 0.25 * (Math.sin(this.fanPh) + Math.sin(this.fanPh2)));
        const air = this.svfVent.tick(pk * 0.72 + br * 0.48, 720 + 180 * Math.sin(this.t * 0.23), 0.95, sr, 0) * blade;
        oVent[i] = air * p.ventLevel;
      }

      // === OUT 2: REACTOR CORE & 3-PHASE HYDRAULIC COOLANT PUMPS ===
      if (oReact) {
        const f0 = 36 * (1 + 0.008 * Math.sin(this.t * 0.29));
        this.reactorPh += TAU * f0 * dt;
        this.reactorPh2 += TAU * (f0 * 1.502) * dt;
        if (this.reactorPh > TAU * 64) this.reactorPh -= TAU * 64;
        if (this.reactorPh2 > TAU * 64) this.reactorPh2 -= TAU * 64;
        const core = Math.sin(this.reactorPh) * 0.55 + Math.sin(this.reactorPh * 2) * 0.24 + Math.sin(this.reactorPh2) * 0.18;

        const prevPh = this.pumpPh;
        this.pumpPh += clamp(p.pumpRate, 0.2, 2.4) * dt;
        if (this.pumpPh >= 1) this.pumpPh -= 1;
        const ph = this.pumpPh;
        let surge = 0, valve = 0;
        if (ph < 0.38) {
          const env = Math.sin(Math.PI * (ph / 0.38));
          surge = this.svfPump.tick(this.cnPump.brownTick(this.rng.signed()) * 1.25, 140 + 420 * env, 1.8, sr, 0) * env;
        } else if (ph > 0.48 && ph < 0.85) {
          const env = Math.sin(Math.PI * ((ph - 0.48) / 0.37));
          surge = this.svfPump.tick(this.cnPump.pink(this.rng.signed()) * 0.55, 680 + 380 * env, 1.5, sr, 1) * env * 0.38;
        }
        if (prevPh < 0.38 && ph >= 0.38) valve = 1.4;
        const pipe = this.pipeModal.tick(surge + valve * 0.35) * 1.25 + this.valveModal.tick(valve) * 0.75;
        oReact[i] = fastTanh((core * 0.65 + surge * 0.65 + pipe * 0.7) * 1.1) * p.reactorLevel;
      }

      // === OUT 3: EXTERNAL SPACE BATTLE (CANNONS / TORPEDO SHOCKWAVES THROUGH ARMORED HULL) ===
      if (oBattle) {
        let bs = 0;
        for (let k = this.battleVoices.length - 1; k >= 0; k--) {
          const v = this.battleVoices[k];
          v.age += dt;
          if (v.age >= v.dur) { this.battleVoices.splice(k, 1); continue; }
          const t = v.age;
          const fSub = v.subEnd + (v.subStart - v.subEnd) * Math.exp(-t * 11);
          v.subPh += TAU * fSub * dt;
          const sub = Math.sin(v.subPh) * Math.exp(-t * (v.heavy ? 1.5 : 2.4));

          // Flexural armor dispersion sweep (high freq precedes low freq in thick steel!)
          const fFlex = 72 + 1250 * Math.exp(-t * 36);
          v.flexPh += TAU * fFlex * dt;
          const flex = Math.sin(v.flexPh) * Math.exp(-t * 15) * 0.42;

          // Filtered armored combustion roar (2-stage lowpass)
          const raw = this.rng.signed() + (this.rng.f() < 0.018 ? this.rng.range(0.5, 1.8) : 0);
          const cut = 220 + 950 * Math.exp(-t * 3.8);
          const roar = v.svf2.tick(v.svf1.tick(raw, cut, 1.2, sr, 0), cut * 1.15, 0.9, sr, 0) * Math.exp(-t * 1.8);

          const exc = (t < 0.01 ? (1 - t / 0.01) * 2.2 : 0) + roar * 0.3;
          const hullM = (v.m1.tick(exc) * 1.45 + v.m2.tick(exc) * 1.0 + v.m3.tick(exc) * 0.55) * 1.2;
          bs += fastTanh((sub * 1.1 + flex + roar * 0.95 + hullM) * 1.35) * v.vel;
        }
        oBattle[i] = fastTanh(bs) * p.cannonLevel;
      }

      // === OUT 4: POINT-DEFENSE RAILGUNS & NAVAL LASERS ===
      if (oLaser) {
        let ls = 0;
        for (let k = this.laserVoices.length - 1; k >= 0; k--) {
          const v = this.laserVoices[k];
          v.age += dt;
          if (v.age < 0) continue;
          if (v.age >= v.dur) { this.laserVoices.splice(k, 1); continue; }
          const t = v.age;
          const env = (t < 0.008 ? t / 0.008 : 1) * Math.exp(-t * (4.2 / v.dur));
          const cf = v.base * (0.16 + 1.65 * Math.exp(-t * 12));
          v.mPh += TAU * (cf * 2.25) * dt;
          v.cPh += TAU * cf * dt;
          const fm = Math.sin(v.cPh + (5.5 * Math.exp(-t * 5) + 0.6) * Math.sin(v.mPh));
          v.subPh += TAU * (52 + 170 * Math.exp(-t * 24)) * dt;
          const kick = Math.sin(v.subPh) * Math.exp(-t * 9) * 0.65;
          const plasma = v.svf.tick(fm * 0.75 + this.rng.signed() * 0.25, 2200 * Math.exp(-t * 2.5) + 380, 1.8, sr, 0);
          ls += fastTanh((plasma * env + kick) * 1.3) * v.vel;
        }
        oLaser[i] = fastTanh(ls * 0.85) * p.laserLevel;
      }

      // === OUT 5: SHIPWIDE PA ALERT (WARM, MUFFLED, STRICTLY SOFT-LIMITED!) ===
      if (oAlert) {
        let as = 0;
        for (let k = this.alertVoices.length - 1; k >= 0; k--) {
          const v = this.alertVoices[k];
          v.age += dt;
          if (v.age >= v.dur) { this.alertVoices.splice(k, 1); continue; }
          const t = v.age, u = t / v.dur;
          // Smooth cosine fade-in/out (zero harsh attack!)
          const env = (t < 0.14 ? 0.5 * (1 - Math.cos(Math.PI * t / 0.14)) : 1) *
                      (t > v.dur - 0.4 ? Math.max(0, (v.dur - t) / 0.4) : 1);
          const f1 = 440 * (1 - 0.12 * u);
          const f2 = f1 * 1.189;
          v.ph1 += TAU * f1 * dt;
          v.ph2 += TAU * f2 * dt;
          // Warm muffled corridor PA horn (lowpass + gentle bandpass — NEVER piercing!)
          const raw = (Math.sin(v.ph1) * 0.6 + Math.sin(v.ph1 * 2) * 0.18 + Math.sin(v.ph2) * 0.35);
          as += v.svf.tick(raw, 780, 1.6, sr, 1) * env * v.vel;
        }
        // Hard soft-limit ceiling on Alert bus so it NEVER blasts!
        oAlert[i] = fastTanh(as * 0.75) * clamp(p.alertLevel, 0, 0.55) * 0.55;
      }

      // === OUT 6: OMNIDIRECTIONAL DEEP SHIP HULL AMBIENCE + STRUCTURAL GROANS & RATTLES ===
      if (oHullL) {
        const wl = this.rng.signed(), wr = this.rng.signed();
        const bL = this.cnHullL.brownTick(wl), bR = this.cnHullR.brownTick(wr);
        const pL = this.cnHullL.pink(wl), pR = this.cnHullR.pink(wr);
        const airL = this.svfHullL.tick(bL * 0.9 + pL * 0.22, 135 + 35 * Math.sin(this.t * 0.17), 1.1, sr, 0);
        const airR = this.svfHullR.tick(bR * 0.9 + pR * 0.22, 142 + 35 * Math.cos(this.t * 0.15), 1.1, sr, 0);

        let extra = 0;
        for (let k = this.hullGroans.length - 1; k >= 0; k--) {
          const g = this.hullGroans[k];
          g.age += dt;
          if (g.age < 0) continue;
          if (g.age >= g.dur) { this.hullGroans.splice(k, 1); continue; }
          const t = g.age, u = t / g.dur;
          if (g.kind === "rattle") {
            const imp = t < 0.0016 ? 1 - t / 0.0016 : 0;
            extra += (g.m1.tick(imp) + g.m2.tick(imp) * 0.5) * g.vel;
          } else if (g.kind === "groan") {
            const env = Math.sin(Math.PI * u);
            g.ph += (g.fStart + (g.fEnd - g.fStart) * u) * dt;
            if (g.ph >= 1) g.ph -= 1;
            const exc = (2 * g.ph - 1) * 0.35 + (g.ph < 0.05 ? 1.2 : 0);
            extra += g.svf.tick(g.m1.tick(exc) + g.m2.tick(exc) * 0.6, 360, 1.4, sr, 0) * env * g.vel;
          } else if (g.kind === "airlock") {
            const hiss = g.svf.tick(this.rng.signed(), 2600 * (1 - 0.6 * u), 1.6, sr, 1) * Math.sin(Math.PI * Math.min(1, u * 1.25)) * 0.55;
            const clunk = g.lockM.tick(t > 0.05 && t < 0.058 ? 2.2 : 0) * 1.4;
            extra += (hiss + clunk) * g.vel;
          }
        }
        oHullL[i] = fastTanh((airL * 0.9 + extra * 0.7) * p.hullBedLevel);
        if (oHullR && oHullR !== oHullL) oHullR[i] = fastTanh((airR * 0.9 + extra * 0.68) * p.hullBedLevel);
      }
    }
    return true;
  }
}

registerProcessor("ew-ship-multiroom", ShipWorkletProcessor);
