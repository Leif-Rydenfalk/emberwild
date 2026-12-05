// Emberwild 3D Physical Room Ambience Worklet (48kHz, 8 Dedicated Independent Source Outputs!)
// Each output feeds its own 3D binaural spatializer (speed-of-sound delay, ITD, skull-shadow ILD,
// ISO air-absorption, and distance-coupled sends into the 5-stage physical room convolution engine):
//   Out 0: Window (rain patter, glass hits, wind pressure gusts, distant wet road/city rumble)
//   Out 1: Wall AC / HVAC Duct (quiet 50/60Hz motor, cylindrical duct comb, louver airflow, plastic micro-ticks)
//   Out 2: Desk Electronics / PC Fan (bearing airflow, gentle coil warmth, subtle disk/relay clicks)
//   Out 3: Distant Fridge / Building Compressor (through-wall 50/100Hz vibration + muffled lowpass)
//   Out 4: Mechanical Wall Clock (asymmetric escapement tick-tock anchor — lets you hear 3D room physics!)
//   Out 5: Water Drips / Pipe (true Minnaert rising-pitch air-bubble resonance!)
//   Out 6: Floor / Furniture Foley & Triggers (hand clap IR test, chair scrape, footsteps, keys drop, distant door thud, thermal creaks)
//   Out 7: Omnidirectional Diffuse Room Air & Eigenmode Pressure Floor (stereo)

const TAU = Math.PI * 2;
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const fastTanh = (x) => {
  const c = clamp(x, -4.5, 4.5);
  const c2 = c * c;
  return (c * (27 + c2)) / (27 + 9 * c2);
};

class Rng {
  constructor(seed = 0x13579bdf) { this.s = seed >>> 0 || 1; }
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
    const f = clamp(2 * Math.sin((Math.PI * clamp(cutoff, 18, sr * 0.43)) / sr), 0.0008, 0.94);
    const damp = clamp(1 / clamp(q, 0.4, 24), 0.035, 2.2);
    const high = x - this.low - damp * this.band;
    this.band = clamp(this.band + f * high, -8, 8);
    this.low = clamp(this.low + f * this.band, -8, 8);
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
    this.brown = clamp(this.brown * 0.993 + w * 0.058, -1.2, 1.2);
    return this.brown;
  }
}

class Modal {
  constructor(freq, decayS, sr) { this.y1 = 0; this.y2 = 0; this.set(freq, decayS, sr); }
  set(freq, decayS, sr) {
    const f = clamp(freq, 20, sr * 0.44);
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

class CombLine {
  constructor(len = 2048) { this.buf = new Float32Array(len); this.idx = 0; this.lp = 0; }
  tick(x, dSmp, fb, damp) {
    const len = this.buf.length;
    const d = clamp(dSmp, 2, len - 2);
    let r = this.idx - d; if (r < 0) r += len;
    const i0 = r | 0, i1 = (i0 + 1) % len, frac = r - i0;
    const rd = this.buf[i0] + (this.buf[i1] - this.buf[i0]) * frac;
    this.lp += damp * (rd - this.lp);
    this.buf[this.idx] = clamp(x + this.lp * fb, -5, 5);
    this.idx = (this.idx + 1) % len;
    return rd;
  }
}

class Room3DProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.sr = sampleRate;
    this.rng = new Rng(20261205);
    this.t = 0;

    this.p = {
      // Room physical dimensions (meters) -> drives real axial eigenmodes!
      roomW: 4.8,
      roomH: 2.8,
      roomD: 6.2,
      modeResonance: 0.55,
      airPressure: 0.45,

      // Source 0: Window (rain, wind, city traffic, glass open/closed transmission)
      winLevel: 0.80,
      winOpen: 0.32, // 0=sealed double-pane glass, 1=wide open
      rainAmt: 0.72,
      windAmt: 0.45,
      cityAmt: 0.48,

      // Source 1: Wall AC / HVAC Vent
      acLevel: 0.46,
      acHz: 50,
      acFanRpm: 22,
      acDuctHz: 195,
      acDuctRes: 0.52,

      // Source 2: Desk PC / Electronics
      pcLevel: 0.28,
      pcFanHz: 36,
      pcCoil: 0.16,

      // Source 3: Distant Fridge / Building Compressor
      fridgeLevel: 0.36,
      fridgeHz: 50,
      fridgeWallMuffle: 0.78,

      // Source 4: Wall Clock
      clockLevel: 0.34,
      clockBpm: 60,

      // Source 5: Pipe / Gutter Water Drips (Minnaert bubbles)
      dripLevel: 0.25,
      dripRate: 0.55,

      // Source 6: Natural Room Creaks & Foley
      creakAmt: 0.38,
    };

    // Per-source DSP states
    this.cnWin = new ColoredNoise();
    this.cnAc = new ColoredNoise();
    this.cnPc = new ColoredNoise();
    this.cnAirL = new ColoredNoise();
    this.cnAirR = new ColoredNoise();

    this.svfWin1 = new Svf();
    this.svfWin2 = new Svf();
    this.svfWind = new Svf();
    this.svfCity = new Svf();
    this.svfAc = new Svf();
    this.svfPc = new Svf();
    this.svfFridge1 = new Svf();
    this.svfFridge2 = new Svf();
    this.svfAirL = new Svf();
    this.svfAirR = new Svf();
    this.acComb = new CombLine(2048);

    // Real room axial eigenmode resonators (f = c / 2L)
    this.modeX = new Modal(35.7, 0.42, this.sr);
    this.modeY = new Modal(61.2, 0.36, this.sr);
    this.modeZ = new Modal(27.6, 0.48, this.sr);
    this.modeX2 = new Modal(71.4, 0.30, this.sr);
    this.modeZ2 = new Modal(55.3, 0.34, this.sr);
    this._lastDimKey = "";

    this.acPh = 0;
    this.acFanPh = 0;
    this.pcPh = 0;
    this.fridgePh = 0;
    this.clockAccum = 0;
    this.clockTick = 0;
    this.dripTimer = 0.8;
    this.creakTimer = 3.2;
    this.windGust = 0.4;
    this.windTarget = 0.4;
    this.windTimer = 1.5;

    // Micro-event pools per source
    this.winDrops = []; // rain droplets hitting window glass / sill
    this.drips = [];    // Minnaert resonant water bubbles
    this.clockVoices = [];
    this.foleyVoices = [];

    this.port.onmessage = (e) => {
      const m = e.data;
      if (!m) return;
      if (m.type === "set") this.p[m.key] = m.value;
      else if (m.type === "patch") Object.assign(this.p, m.params);
      else if (m.type === "trigger") this.triggerFoley(m.what, m.vel ?? 1.0);
    };
  }

  updateRoomModes() {
    const p = this.p;
    const key = `${p.roomW.toFixed(2)}:${p.roomH.toFixed(2)}:${p.roomD.toFixed(2)}`;
    if (key === this._lastDimKey) return;
    this._lastDimKey = key;
    const c = 343.0;
    const fx = c / (2 * clamp(p.roomW, 1.5, 25));
    const fy = c / (2 * clamp(p.roomH, 1.8, 15));
    const fz = c / (2 * clamp(p.roomD, 1.5, 30));
    this.modeX.set(fx, 0.42, this.sr);
    this.modeY.set(fy, 0.35, this.sr);
    this.modeZ.set(fz, 0.48, this.sr);
    this.modeX2.set(fx * 2, 0.28, this.sr);
    this.modeZ2.set(fz * 2, 0.32, this.sr);
  }

  triggerFoley(what, vel = 1.0) {
    const sr = this.sr;
    if (this.foleyVoices.length > 36) this.foleyVoices.shift();

    if (what === "clap") {
      // Realistic multi-palm acoustic hand clap (3 micro-slaps within 18ms -> ideal room IR tester!)
      for (let k = 0; k < 3; k++) {
        this.foleyVoices.push({
          kind: "clap",
          age: -k * this.rng.range(0.006, 0.011),
          dur: 0.065,
          vel: vel * (k === 2 ? 1.1 : 0.65),
          svf: new Svf(),
          bpHz: 1150 + k * 280 + this.rng.range(-120, 120),
        });
      }
    } else if (what === "chair") {
      this.foleyVoices.push({
        kind: "scrape",
        age: 0,
        dur: this.rng.range(0.85, 1.35),
        vel,
        fStart: this.rng.range(135, 195),
        fEnd: this.rng.range(160, 260),
        ph: 0,
        lfo: this.rng.f() * TAU,
        m1: new Modal(172, 0.12, sr),
        m2: new Modal(385, 0.07, sr),
        m3: new Modal(740, 0.04, sr),
        svf: new Svf(),
      });
    } else if (what === "footsteps") {
      // 4 natural heel-toe footsteps on wood/floor
      for (let s = 0; s < 4; s++) {
        const t0 = s * 0.52 + this.rng.range(-0.03, 0.03);
        this.foleyVoices.push({
          kind: "step",
          age: -t0,
          dur: 0.22,
          vel: vel * this.rng.range(0.75, 1.05),
          subPh: 0,
          f0: this.rng.range(92, 118),
          floorM: new Modal(this.rng.range(130, 175), 0.14, sr),
          svf: new Svf(),
        });
      }
    } else if (what === "keys") {
      // Bunch of metal keys dropping & bouncing on floor
      const ratios = [1.0, 2.756, 5.404, 8.933];
      for (let k = 0; k < 9; k++) {
        const f = this.rng.range(1900, 4800);
        const dec = this.rng.range(0.14, 0.28);
        this.foleyVoices.push({
          kind: "metal",
          age: -this.rng.range(0, 0.18),
          dur: dec * 1.4,
          vel: vel * this.rng.range(0.35, 0.85),
          freq: f,
          dec,
          bounces: 3,
          nextB: this.rng.range(0.05, 0.11),
          modes: ratios.map((r, idx) => new Modal(f * r, dec * Math.pow(0.68, idx), sr)),
        });
      }
    } else if (what === "door") {
      // Distant hallway door thud + latch click heard through drywall
      this.foleyVoices.push({
        kind: "door",
        age: 0,
        dur: 0.55,
        vel,
        subPh: 0,
        latch: new Modal(1420, 0.035, sr),
        body: new Modal(78, 0.28, sr),
        svf: new Svf(),
      });
    } else if (what === "creak") {
      this.foleyVoices.push({
        kind: "scrape",
        age: 0,
        dur: this.rng.range(0.18, 0.45),
        vel: vel * 0.45,
        fStart: this.rng.range(220, 340),
        fEnd: this.rng.range(140, 240),
        ph: 0,
        lfo: this.rng.f() * TAU,
        m1: new Modal(210, 0.09, sr),
        m2: new Modal(490, 0.05, sr),
        m3: new Modal(980, 0.03, sr),
        svf: new Svf(),
      });
    }
  }

  process(inputs, outputs) {
    const sr = this.sr;
    const dt = 1 / sr;
    const n = outputs[0]?.[0]?.length || 128;
    const p = this.p;
    this.updateRoomModes();

    const oWin = outputs[0]?.[0];
    const oAc = outputs[1]?.[0];
    const oPc = outputs[2]?.[0];
    const oFridge = outputs[3]?.[0];
    const oClock = outputs[4]?.[0];
    const oDrip = outputs[5]?.[0];
    const oFoley = outputs[6]?.[0];
    const oAirL = outputs[7]?.[0];
    const oAirR = outputs[7]?.[1] || outputs[7]?.[0];

    const blockDt = n * dt;

    // Wind gust random walk
    this.windTimer -= blockDt;
    if (this.windTimer <= 0) {
      this.windTarget = this.rng.range(0.18, 1.0);
      this.windTimer = this.rng.range(1.4, 4.5);
    }

    // Spawn window raindrops
    if (p.winLevel > 0.02 && p.rainAmt > 0.02 && this.winDrops.length < 28) {
      const rate = 2.5 + p.rainAmt * 28;
      if (this.rng.f() < rate * blockDt) {
        const f = this.rng.range(750, 3400);
        this.winDrops.push({
          age: 0,
          dur: 0.045,
          amp: this.rng.range(0.18, 0.85) * p.rainAmt,
          m: new Modal(f, this.rng.range(0.008, 0.024), sr),
        });
      }
    }

    // Spawn Minnaert pipe water drips (exact rising bubble physics!)
    if (p.dripLevel > 0.02 && p.dripRate > 0.02) {
      this.dripTimer -= blockDt;
      if (this.dripTimer <= 0 && this.drips.length < 10) {
        const f0 = this.rng.range(520, 1450);
        this.drips.push({ age: 0, dur: 0.065, f0, f1: f0 * this.rng.range(1.55, 2.2), ph: 0, amp: this.rng.range(0.65, 1.1) });
        this.dripTimer = (1.3 / Math.max(0.05, p.dripRate)) * this.rng.range(0.35, 1.9);
      }
    }

    // Natural wooden floor / thermal furniture creaks
    if (p.creakAmt > 0.02) {
      this.creakTimer -= blockDt;
      if (this.creakTimer <= 0) {
        this.triggerFoley("creak", p.creakAmt * this.rng.range(0.4, 0.9));
        this.creakTimer = (7.5 / Math.max(0.1, p.creakAmt)) * this.rng.range(0.45, 1.8);
      }
    }

    // Mechanical wall clock escapement ticks
    if (p.clockLevel > 0.01) {
      const period = 60 / clamp(p.clockBpm, 30, 140);
      this.clockAccum += blockDt;
      if (this.clockAccum >= period) {
        this.clockAccum -= period;
        const isTick = (this.clockTick++ & 1) === 0;
        // Double micro-impulse escapement (pallet fork lock + drop)
        this.clockVoices.push({
          age: 0, dur: 0.032, isTick,
          m1: new Modal(isTick ? 2850 : 2420, 0.011, sr),
          m2: new Modal(isTick ? 5120 : 4480, 0.007, sr),
          caseM: new Modal(420, 0.028, sr),
        });
      }
    }

    for (let i = 0; i < n; i++) {
      this.t += dt;
      this.windGust += (this.windTarget - this.windGust) * 0.00025;

      // === OUT 0: WINDOW (Rain + Wind + Distant City + Double-Pane Glass Transmission!) ===
      if (oWin) {
        if (p.winLevel > 0.005) {
          const w = this.rng.signed();
          const pk = this.cnWin.pink(w);
          const br = this.cnWin.brownTick(w);
          // Continuous rain sheet hiss
          const rainSheet = pk * p.rainAmt * 0.55;
          // Droplets hitting glass/sill
          let drops = 0;
          for (let d = this.winDrops.length - 1; d >= 0; d--) {
            const dr = this.winDrops[d];
            dr.age += dt;
            if (dr.age >= dr.dur) { this.winDrops.splice(d, 1); continue; }
            const imp = dr.age < 0.0012 ? 1 - dr.age / 0.0012 : 0;
            drops += dr.m.tick(imp) * dr.amp * 1.4;
          }
          // Wind howling softly past window frame
          const windCut = 220 + this.windGust * 520 + p.winOpen * 420;
          const wind = this.svfWind.tick(pk * 1.1, windCut, 2.6 + (1 - p.winOpen) * 1.6, sr, 1) * p.windAmt * (0.35 + 0.85 * this.windGust);
          // Distant city / wet highway rumble
          const city = this.svfCity.tick(br * 1.15 + pk * 0.25, 130 + p.winOpen * 320, 0.85, sr, 0) * p.cityAmt * 0.72;

          let ext = rainSheet + drops + wind + city;
          // Double-pane window glass acoustic transmission: closed = steep 2-pole lowpass around 340Hz; open = 11kHz!
          const glassCut = 260 * Math.pow(42, clamp(p.winOpen, 0, 1));
          ext = this.svfWin2.tick(this.svfWin1.tick(ext, glassCut, 0.75, sr, 0), glassCut * 1.25, 0.7, sr, 0);
          oWin[i] = fastTanh(ext * 1.3) * p.winLevel;
        } else {
          oWin[i] = 0;
        }
      }

      // === OUT 1: WALL AC / HVAC VENT ===
      if (oAc) {
        if (p.acLevel > 0.005) {
          this.acPh += TAU * clamp(p.acHz, 35, 90) * dt;
          this.acFanPh += TAU * clamp(p.acFanRpm, 5, 70) * dt;
          if (this.acPh > TAU * 64) this.acPh -= TAU * 64;
          if (this.acFanPh > TAU * 64) this.acFanPh -= TAU * 64;
          const motor = Math.sin(this.acPh) * 0.36 + Math.sin(this.acPh * 2) * 0.2 + Math.sin(this.acPh * 3) * 0.08;
          const blade = 1 - 0.18 * (0.5 - 0.5 * Math.sin(this.acFanPh));
          const pk = this.cnAc.pink(this.rng.signed());
          let air = this.svfAc.tick(pk * 1.1, 880 + 120 * Math.sin(this.t * 0.3), 0.9, sr, 0) * blade;
          if (p.acDuctRes > 0.02) {
            const dSmp = sr / clamp(p.acDuctHz, 65, 500);
            const c = this.acComb.tick(air, dSmp, 0.25 + p.acDuctRes * 0.45, 0.35);
            air = air * 0.68 + c * p.acDuctRes * 0.45;
          }
          oAc[i] = fastTanh((motor * 0.42 + air * 0.85) * 1.1) * p.acLevel;
        } else {
          oAc[i] = 0;
        }
      }

      // === OUT 2: DESK PC / ELECTRONICS ===
      if (oPc) {
        if (p.pcLevel > 0.005) {
          this.pcPh += TAU * clamp(p.pcFanHz, 12, 95) * dt;
          if (this.pcPh > TAU * 64) this.pcPh -= TAU * 64;
          const fan = this.svfPc.tick(this.cnPc.pink(this.rng.signed()), 1400, 1.0, sr, 0) * (0.9 + 0.1 * Math.sin(this.pcPh));
          const coil = (Math.sin(this.pcPh * 3.0) * 0.35 + Math.sin(this.t * TAU * 3850) * 0.04) * p.pcCoil;
          oPc[i] = (fan * 0.65 + coil) * p.pcLevel;
        } else {
          oPc[i] = 0;
        }
      }

      // === OUT 3: DISTANT FRIDGE / BUILDING COMPRESSOR (Through Interior Wall) ===
      if (oFridge) {
        if (p.fridgeLevel > 0.005) {
          const f = clamp(p.fridgeHz, 35, 80) * (1 + 0.003 * Math.sin(this.t * 0.55));
          this.fridgePh += TAU * f * dt;
          if (this.fridgePh > TAU * 64) this.fridgePh -= TAU * 64;
          const raw =
            Math.sin(this.fridgePh) * 0.6 +
            Math.sin(this.fridgePh * 2) * 0.42 +
            Math.sin(this.fridgePh * 3) * 0.18 +
            (Math.abs(Math.sin(this.fridgePh * 2)) - 0.6366) * 0.38;
          const wallCut = 110 + (1 - clamp(p.fridgeWallMuffle, 0, 1)) * 1200;
          const filt = this.svfFridge2.tick(this.svfFridge1.tick(raw, wallCut, 1.1, sr, 0), wallCut * 1.15, 0.85, sr, 0);
          oFridge[i] = fastTanh(filt * 1.2) * p.fridgeLevel;
        } else {
          oFridge[i] = 0;
        }
      }

      // === OUT 4: MECHANICAL WALL CLOCK ===
      if (oClock) {
        let cs = 0;
        for (let c = this.clockVoices.length - 1; c >= 0; c--) {
          const cv = this.clockVoices[c];
          cv.age += dt;
          if (cv.age >= cv.dur) { this.clockVoices.splice(c, 1); continue; }
          // Two impulses 3.2ms apart (escapement impulse + drop)
          const imp1 = cv.age < 0.0005 ? 1.8 : 0;
          const imp2 = cv.age >= 0.0032 && cv.age < 0.0037 ? 1.1 : 0;
          const e = imp1 + imp2;
          cs += (cv.m1.tick(e) * 0.9 + cv.m2.tick(e) * 0.55 + cv.caseM.tick(e) * 0.7) * (cv.isTick ? 1.0 : 0.86);
        }
        oClock[i] = cs * p.clockLevel;
      }

      // === OUT 5: MINNAERT WATER DRIPS ===
      if (oDrip) {
        let ds = 0;
        for (let d = this.drips.length - 1; d >= 0; d--) {
          const dr = this.drips[d];
          dr.age += dt;
          if (dr.age >= dr.dur) { this.drips.splice(d, 1); continue; }
          const u = dr.age / dr.dur;
          // True Minnaert bubble physics: rapid upward pitch chirp as bubble detaches!
          const f = dr.f0 * Math.pow(dr.f1 / dr.f0, Math.pow(u, 0.55));
          dr.ph += TAU * f * dt;
          const env = (dr.age < 0.002 ? dr.age / 0.002 : 1) * Math.exp(-dr.age * 65);
          ds += Math.sin(dr.ph) * env * dr.amp;
        }
        oDrip[i] = ds * p.dripLevel;
      }

      // === OUT 6: ROOM FOLEY & ACOUSTIC TEST TRIGGERS ===
      if (oFoley) {
        let fs = 0;
        for (let fi = this.foleyVoices.length - 1; fi >= 0; fi--) {
          const v = this.foleyVoices[fi];
          v.age += dt;
          if (v.age < 0) continue;
          if (v.age >= v.dur) { this.foleyVoices.splice(fi, 1); continue; }
          const t = v.age;
          if (v.kind === "clap") {
            const env = Math.exp(-t * 95);
            fs += v.svf.tick(this.rng.signed() * env * 2.4, v.bpHz, 1.5, sr, 1) * v.vel;
          } else if (v.kind === "scrape") {
            const u = t / v.dur;
            const env = t < 0.03 ? t / 0.03 : t > v.dur - 0.08 ? (v.dur - t) / 0.08 : 1;
            v.lfo += TAU * 3.6 * dt;
            const pres = clamp(0.65 + 0.35 * Math.sin(v.lfo) + 0.2 * this.rng.signed(), 0.1, 1.25);
            const f = (v.fStart + (v.fEnd - v.fStart) * u) * (0.85 + 0.3 * pres);
            v.ph += f * dt; if (v.ph >= 1) v.ph -= 1;
            const exc = ((2 * v.ph - 1) * 0.4 + (v.ph < 0.045 ? (1 - v.ph / 0.045) * 2.0 : 0) + this.rng.signed() * 0.2) * pres;
            fs += fastTanh((v.m1.tick(exc) * 1.4 + v.m2.tick(exc) * 0.9 + v.m3.tick(exc) * 0.45) * 1.2) * env * v.vel;
          } else if (v.kind === "step") {
            v.subPh += TAU * (v.f0 * Math.exp(-t * 14) + 38) * dt;
            const heel = Math.sin(v.subPh) * Math.exp(-t * 28);
            const imp = t < 0.004 ? 1 - t / 0.004 : 0;
            const grit = v.svf.tick(this.rng.signed(), 900, 1.2, sr, 0) * Math.exp(-t * 45) * 0.4;
            fs += (heel * 0.8 + v.floorM.tick(imp * 1.5) * 1.2 + grit) * v.vel;
          } else if (v.kind === "metal") {
            const imp = t < 0.0014 ? 1 - t / 0.0014 : 0;
            const w = [1.0, 0.72, 0.48, 0.25];
            let ms = 0;
            for (let m = 0; m < 4; m++) ms += v.modes[m].tick(imp) * w[m];
            fs += ms * v.vel * 1.35;
            if (v.bounces > 1 && t >= v.nextB) {
              v.bounces = 0;
              const ratios = [1.0, 2.756, 5.404, 8.933];
              this.foleyVoices.push({
                kind: "metal", age: 0, dur: v.dec * 1.1, vel: v.vel * 0.58, freq: v.freq * 1.02, dec: v.dec * 0.82,
                bounces: 1, nextB: 1,
                modes: ratios.map((r, idx) => new Modal(v.freq * 1.02 * r, v.dec * 0.82 * Math.pow(0.68, idx), sr)),
              });
            }
          } else if (v.kind === "door") {
            v.subPh += TAU * (36 + 95 * Math.exp(-t * 18)) * dt;
            const imp = t < 0.005 ? 1 - t / 0.005 : 0;
            const thud = Math.sin(v.subPh) * Math.exp(-t * 10) + v.body.tick(imp * 2.0) * 1.4;
            const click = v.latch.tick(t > 0.025 && t < 0.0265 ? 1.4 : 0) * 0.4;
            fs += v.svf.tick(thud + click, 420, 0.9, sr, 0) * v.vel * 1.3;
          }
        }
        oFoley[i] = fastTanh(fs);
      }

      // === OUT 7: OMNIDIRECTIONAL DIFFUSE ROOM AIR & AXIAL EIGENMODE PRESSURE FLOOR ===
      if (oAirL) {
        const wl = this.rng.signed(), wr = this.rng.signed();
        const bL = this.cnAirL.brownTick(wl), bR = this.cnAirR.brownTick(wr);
        const pL = this.cnAirL.pink(wl), pR = this.cnAirR.pink(wr);
        // Excite actual room axial standing-wave eigenmodes!
        const ex = (bL + bR) * 0.5;
        const modes =
          (this.modeX.tick(ex) + this.modeY.tick(ex) * 0.7 + this.modeZ.tick(ex) * 1.1 +
           this.modeX2.tick(ex) * 0.45 + this.modeZ2.tick(ex) * 0.55) * p.modeResonance * 1.4;
        const airL = this.svfAirL.tick(bL * 0.72 + pL * 0.28, 340, 0.7, sr, 0) + modes;
        const airR = this.svfAirR.tick(bR * 0.72 + pR * 0.28, 360, 0.7, sr, 0) + modes * 0.95;
        oAirL[i] = airL * p.airPressure * 0.52;
        if (oAirR && oAirR !== oAirL) oAirR[i] = airR * p.airPressure * 0.52;
      }
    }
    return true;
  }
}

registerProcessor("ew-room-3d", Room3DProcessor);
