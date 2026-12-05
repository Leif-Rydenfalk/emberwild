//! Emberwild SoundLab: Composable Procedural Sound Design Engine (pure Rust, zero deps, wasm32 + native).
//!
//! Built directly alongside `core::synth` (Aetherplant DSP) and `core::foley` so ANY physical,
//! mechanical, environmental, sci-fi, weapon, or dark-fantasy magic sound can be designed from
//! concise declarative `Patch` layers:
//!   - `Layer::Hum`          (electrical mains/transformer/compressor/motor harmonic comb + wobble)
//!   - `Layer::NoiseBed`     (white/pink/brown/supersonic shock-crackle + LFO SVF + blade-passing AM)
//!   - `Layer::MetalScatter` (gravity-bouncing clamped-plate/bar modal rigid-body metal impacts)
//!   - `Layer::StickSlip`    (Helmholtz relaxation stick-slip friction + multi-mode body resonator)
//!   - `Layer::Impact`       (N-wave supersonic crack + exponential sub-drop + mechanical latch/bolt)
//!   - `Layer::FmPlasma`     (dual-op exponential FM + wavefolding + resonant formant sweep)
//!   - `Layer::GrainCloud`   (overlapping Hann-windowed stereo granular shimmer / sparks / steam)
//! Plus stereo acoustic space processors (`Room`, `MetalContainer` 8-line metallic FDN,
//! `IndustrialHall`, `CathedralShimmer`, `OutdoorTail`) and a brickwall soft-saturating master bus.
#![forbid(unsafe_code)]

use core::f32::consts::PI;

const TAU: f32 = 2.0 * PI;

// ============================================================================
// Core deterministic RNG & DSP primitives
// ============================================================================

#[derive(Clone, Copy)]
pub struct Rng(u32);

impl Rng {
    #[inline]
    pub fn new(seed: u32) -> Self {
        Self(if seed == 0 { 0x9E37_79B9 } else { seed })
    }
    #[inline]
    pub fn next_u32(&mut self) -> u32 {
        let mut x = self.0;
        x ^= x << 13;
        x ^= x >> 17;
        x ^= x << 5;
        self.0 = x;
        x
    }
    #[inline]
    pub fn f32(&mut self) -> f32 {
        (self.next_u32() as f32) * (1.0 / 4294967295.0)
    }
    #[inline]
    pub fn signed(&mut self) -> f32 {
        self.f32() * 2.0 - 1.0
    }
    #[inline]
    pub fn range(&mut self, lo: f32, hi: f32) -> f32 {
        lo + (hi - lo) * self.f32()
    }
}

#[inline]
fn clamp(x: f32, lo: f32, hi: f32) -> f32 {
    if x < lo { lo } else if x > hi { hi } else { x }
}

#[inline]
fn fast_tanh(x: f32) -> f32 {
    let x = clamp(x, -4.5, 4.5);
    let x2 = x * x;
    x * (27.0 + x2) / (27.0 + 9.0 * x2)
}

#[inline]
fn wavefold(x: f32, drive: f32) -> f32 {
    let g = 1.0 + drive * 8.0;
    (x * g).sin() * 0.72 + fast_tanh(x * g * 0.65) * 0.35
}

#[inline]
fn pan_gains(pan: f32) -> (f32, f32) {
    let a = (clamp(pan, -1.0, 1.0) + 1.0) * 0.25 * PI;
    (a.cos(), a.sin())
}

#[inline]
fn env_ar(t: f32, dur: f32, atk: f32, rel: f32) -> f32 {
    if t < 0.0 || t >= dur || dur <= 0.0 {
        return 0.0;
    }
    let a = if atk > 1e-5 && t < atk { t / atk } else { 1.0 };
    let rem = dur - t;
    let r = if rel > 1e-5 && rem < rel { rem / rel } else { 1.0 };
    clamp(a * r, 0.0, 1.0)
}

/// 2-pole State Variable Filter (mode: 0=LP, 1=BP, 2=HP, 3=Notch).
#[derive(Clone, Copy, Default)]
struct Svf {
    low: f32,
    band: f32,
}

impl Svf {
    #[inline]
    fn process(&mut self, input: f32, cutoff: f32, q: f32, sr: f32, mode: u8) -> f32 {
        let f = clamp(2.0 * (PI * clamp(cutoff, 18.0, sr * 0.43) / sr).sin(), 0.0008, 0.94);
        let damp = clamp(1.0 / clamp(q, 0.4, 24.0), 0.035, 2.2);
        let high = input - self.low - damp * self.band;
        self.band = clamp(self.band + f * high, -8.0, 8.0);
        self.low = clamp(self.low + f * self.band, -8.0, 8.0);
        match mode {
            1 => self.band,
            2 => high,
            3 => self.low + high,
            _ => self.low,
        }
    }
}

/// 2-pole damped modal resonator (exact physical bar/plate/wood/cavity mode).
#[derive(Clone, Copy)]
struct Modal {
    y1: f32,
    y2: f32,
    a1: f32,
    a2: f32,
    b0: f32,
}

impl Modal {
    fn new(freq: f32, decay_s: f32, sr: f32) -> Self {
        let f = clamp(freq, 20.0, sr * 0.45);
        let r = (-6.907755 / (decay_s.max(0.002) * sr)).exp(); // -60 dB in decay_s
        let w = TAU * f / sr;
        let a1 = 2.0 * r * w.cos();
        let a2 = -(r * r);
        let b0 = (1.0 - r) * w.sin().max(0.02);
        Self { y1: 0.0, y2: 0.0, a1, a2, b0 }
    }
    #[inline]
    fn tick(&mut self, x: f32) -> f32 {
        let y = self.b0 * x + self.a1 * self.y1 + self.a2 * self.y2;
        self.y2 = self.y1;
        self.y1 = y;
        y
    }
}

/// Paul Kellet accurate 3-pole pink noise filter + brown integrator.
#[derive(Clone, Copy, Default)]
struct ColoredNoise {
    b0: f32,
    b1: f32,
    b2: f32,
    b3: f32,
    b4: f32,
    b5: f32,
    b6: f32,
    brown: f32,
}

impl ColoredNoise {
    #[inline]
    fn pink(&mut self, white: f32) -> f32 {
        self.b0 = 0.99886 * self.b0 + white * 0.0555179;
        self.b1 = 0.99332 * self.b1 + white * 0.0750759;
        self.b2 = 0.96900 * self.b2 + white * 0.1538520;
        self.b3 = 0.86650 * self.b3 + white * 0.3104856;
        self.b4 = 0.55000 * self.b4 + white * 0.5329522;
        self.b5 = -0.7616 * self.b5 - white * 0.0168980;
        let out = self.b0 + self.b1 + self.b2 + self.b3 + self.b4 + self.b5 + self.b6 + white * 0.5362;
        self.b6 = white * 0.115926;
        out * 0.13
    }
    #[inline]
    fn brown(&mut self, white: f32) -> f32 {
        self.brown = clamp(self.brown * 0.992 + white * 0.065, -1.2, 1.2);
        self.brown
    }
}

/// Simple Schroeder allpass diffuser for metallic dispersion & lush chambers.
struct Allpass {
    buf: Vec<f32>,
    idx: usize,
    g: f32,
}

impl Allpass {
    fn new(len: usize, g: f32) -> Self {
        Self { buf: vec![0.0; len.max(1)], idx: 0, g: clamp(g, -0.85, 0.85) }
    }
    #[inline]
    fn tick(&mut self, x: f32) -> f32 {
        let d = self.buf[self.idx];
        let v = x + self.g * d;
        self.buf[self.idx] = v;
        self.idx += 1;
        if self.idx >= self.buf.len() {
            self.idx = 0;
        }
        d - self.g * v
    }
}

// ============================================================================
// Declarative Patch / Layer Schema
// ============================================================================

#[derive(Clone, Copy, Debug)]
pub enum NoiseKind {
    White,
    Pink,
    Brown,
    /// Asymmetric positive-skew supersonic shock-diamond crackle (rockets & plasma arcs).
    SupersonicCrackle,
}

#[derive(Clone, Debug)]
pub enum Layer {
    /// Electrical / transformer / AC compressor / turbine hum with harmonic comb & wobble.
    Hum {
        start: f32,
        dur: f32,
        freq: f32,
        harmonics: u8,
        buzz: f32,
        wobble_hz: f32,
        wobble_depth: f32,
        amp: f32,
        pan: f32,
    },
    /// Filtered noise bed with LFO sweep + optional fan-blade / turbine AM chop.
    NoiseBed {
        start: f32,
        dur: f32,
        kind: NoiseKind,
        cutoff_start: f32,
        cutoff_end: f32,
        q: f32,
        mode: u8, // 0=LP, 1=BP, 2=HP
        chop_hz: f32,
        chop_depth: f32,
        atk: f32,
        rel: f32,
        amp: f32,
        pan: f32,
    },
    /// Stochastic scattering of metallic parts / bolts / brass casings / loose housing rattles.
    MetalScatter {
        start: f32,
        dur: f32,
        count: u32,
        freq_lo: f32,
        freq_hi: f32,
        decay_s: f32,
        bounces: u8,
        bright: f32,
        amp: f32,
        spread: f32,
    },
    /// Helmholtz stick-slip friction (chair scraping floor, rusty hinge, heavy brake/gear grind).
    StickSlip {
        start: f32,
        dur: f32,
        freq_start: f32,
        freq_end: f32,
        grit: f32,
        body_hz: f32,
        amp: f32,
        pan: f32,
    },
    /// Percussive / explosive / mechanical transient (gunshot, stamping press, cannon, bolt clack).
    Impact {
        start: f32,
        dur: f32,
        sub_start: f32,
        sub_end: f32,
        crack: f32,
        metal_hz: f32,
        body_noise_hz: f32,
        drive: f32,
        amp: f32,
        pan: f32,
    },
    /// Dual-operator FM + wavefolder + resonant formant sweep (sci-fi weapons, magic chimes, gears).
    FmPlasma {
        start: f32,
        dur: f32,
        carrier_start: f32,
        carrier_end: f32,
        ratio: f32,
        index_start: f32,
        index_end: f32,
        fold: f32,
        filter_hz: f32,
        q: f32,
        atk: f32,
        rel: f32,
        amp: f32,
        pan: f32,
    },
    /// Stereo granular cloud (magic stardust shimmer, pneumatic steam exhaust, electrical arcs, creaks).
    GrainCloud {
        start: f32,
        dur: f32,
        count: u32,
        grain_ms: f32,
        freq_lo: f32,
        freq_hi: f32,
        pitched: bool,
        rise: f32, // pitch sweep multiplier over cloud duration
        amp: f32,
        spread: f32,
    },
}

#[derive(Clone, Copy, Debug)]
pub enum ChamberKind {
    Dry,
    Room { rt60: f32, wet: f32, damp_hz: f32 },
    /// Hollow, ringy shipping container / steel silo with short prime FDN + wall modes.
    MetalContainer { wet: f32, ring: f32, size: f32 },
    /// Huge reverberant concrete + steel factory hall.
    IndustrialHall { wet: f32, rt60: f32 },
    /// Lush dark-fantasy arcane shimmer reverb (FDN + octave-up crystalline feedback).
    CathedralShimmer { wet: f32, rt60: f32, shimmer: f32 },
    /// Open-air terrain slap + atmospheric lowpass distance rolloff (guns & rockets).
    OutdoorTail { wet: f32, distance: f32 },
}

#[derive(Clone, Debug)]
pub struct Patch {
    pub name: String,
    pub description: String,
    pub duration: f32,
    pub layers: Vec<Layer>,
    pub chamber: ChamberKind,
    pub drive: f32,
    pub width: f32,
}

#[derive(Clone, Copy, Debug)]
pub struct RenderStats {
    pub frames: usize,
    pub sr: u32,
    pub peak_db: f32,
    pub rms_db: f32,
    pub crest_db: f32,
}

#[derive(Clone, Debug)]
pub struct StereoBuffer {
    pub left: Vec<f32>,
    pub right: Vec<f32>,
    pub stats: RenderStats,
}

// ============================================================================
// Layer Synthesis Engine
// ============================================================================

fn render_layer(layer: &Layer, out_l: &mut [f32], out_r: &mut [f32], sr: f32, rng: &mut Rng) {
    let total = out_l.len();
    match *layer {
        Layer::Hum { start, dur, freq, harmonics, buzz, wobble_hz, wobble_depth, amp, pan } => {
            let s0 = (start.max(0.0) * sr) as usize;
            let len = (dur.max(0.01) * sr) as usize;
            if s0 >= total { return; }
            let n = len.min(total - s0);
            let (pl, pr) = pan_gains(pan);
            let mut ph = rng.f32() * TAU;
            let mut wob_ph = rng.f32() * TAU;
            let atk = (dur * 0.08).min(0.18);
            let rel = (dur * 0.14).min(0.35);
            let hmax = harmonics.clamp(1, 14) as usize;
            for i in 0..n {
                let t = i as f32 / sr;
                let env = env_ar(t, dur, atk, rel);
                wob_ph += TAU * wobble_hz / sr;
                let f = freq * (1.0 + wobble_depth * wob_ph.sin());
                ph += TAU * f / sr;
                if ph > TAU * 64.0 { ph -= TAU * 64.0; }
                let mut s = 0.0f32;
                for h in 1..=hmax {
                    let hf = h as f32;
                    let w = if h % 2 == 0 { 0.85 } else { 1.0 } / hf.powf(0.85);
                    s += (ph * hf).sin() * w;
                }
                // Transformer/mains asymmetric rectification buzz
                if buzz > 0.0 {
                    let rect = (ph * 2.0).sin().abs() - 0.6366;
                    s += rect * buzz * 0.65;
                }
                let v = fast_tanh(s * (0.7 + buzz * 1.2)) * env * amp;
                out_l[s0 + i] += v * pl;
                out_r[s0 + i] += v * pr;
            }
        }

        Layer::NoiseBed { start, dur, kind, cutoff_start, cutoff_end, q, mode, chop_hz, chop_depth, atk, rel, amp, pan } => {
            let s0 = (start.max(0.0) * sr) as usize;
            let len = (dur.max(0.01) * sr) as usize;
            if s0 >= total { return; }
            let n = len.min(total - s0);
            let (pl, pr) = pan_gains(pan);
            let mut cn_l = ColoredNoise::default();
            let mut cn_r = ColoredNoise::default();
            let mut flt_l = Svf::default();
            let mut flt_r = Svf::default();
            let mut chop_ph = rng.f32() * TAU;
            let mut lfo_ph = rng.f32() * TAU;
            for i in 0..n {
                let t = i as f32 / sr;
                let u = i as f32 / n.max(1) as f32;
                let env = env_ar(t, dur, atk, rel);
                let wl = rng.signed();
                let wr = rng.signed();
                let (mut sl, mut sr_s) = match kind {
                    NoiseKind::White => (wl, wr),
                    NoiseKind::Pink => (cn_l.pink(wl), cn_r.pink(wr)),
                    NoiseKind::Brown => (cn_l.brown(wl), cn_r.brown(wr)),
                    NoiseKind::SupersonicCrackle => {
                        // True rocket shock-diamond crackle: brown roar + asymmetric sharp positive pressure spikes!
                        let bl = cn_l.brown(wl) * 0.75 + cn_l.pink(wl) * 0.35;
                        let br = cn_r.brown(wr) * 0.75 + cn_r.pink(wr) * 0.35;
                        let sp_l = if rng.f32() < 0.014 { rng.range(0.6, 2.4) } else { 0.0 };
                        let sp_r = if rng.f32() < 0.014 { rng.range(0.6, 2.4) } else { 0.0 };
                        (fast_tanh(bl + sp_l), fast_tanh(br + sp_r))
                    }
                };
                lfo_ph += TAU * 0.45 / sr;
                let cut = (cutoff_start + (cutoff_end - cutoff_start) * u) * (1.0 + 0.08 * lfo_ph.sin());
                sl = flt_l.process(sl, cut, q, sr, mode);
                sr_s = flt_r.process(sr_s, cut * 1.03, q, sr, mode);
                if chop_hz > 0.0 {
                    chop_ph += TAU * chop_hz / sr;
                    let am = 1.0 - chop_depth * 0.5 * (1.0 - chop_ph.sin());
                    sl *= am;
                    sr_s *= am;
                }
                out_l[s0 + i] += sl * env * amp * pl;
                out_r[s0 + i] += sr_s * env * amp * pr;
            }
        }

        Layer::MetalScatter { start, dur, count, freq_lo, freq_hi, decay_s, bounces, bright, amp, spread } => {
            // Clamped-bar / sheet-metal inharmonic modal ratios
            const RATIOS: [f32; 5] = [1.0, 2.756, 5.404, 8.933, 13.344];
            let b_max = bounces.clamp(1, 8) as usize;
            for _ in 0..count {
                let mut hit_t = start + rng.f32() * dur;
                let base_f = freq_lo * (freq_hi / freq_lo.max(20.0)).powf(rng.f32());
                let pan = rng.range(-spread, spread);
                let (pl, pr) = pan_gains(pan);
                let mut hit_amp = amp * rng.range(0.45, 1.15);
                let mut gap = rng.range(0.045, 0.14);
                let piece_decay = decay_s * rng.range(0.55, 1.35);

                for b in 0..b_max {
                    let s0 = (hit_t * sr) as usize;
                    if s0 >= total { break; }
                    let imp_len = ((piece_decay * 1.35).min(1.4) * sr) as usize;
                    let n = imp_len.min(total - s0);
                    let mut modes = [
                        Modal::new(base_f * RATIOS[0], piece_decay, sr),
                        Modal::new(base_f * RATIOS[1], piece_decay * 0.72, sr),
                        Modal::new(base_f * RATIOS[2], piece_decay * 0.48, sr),
                        Modal::new(base_f * RATIOS[3], piece_decay * 0.30, sr),
                        Modal::new(base_f * RATIOS[4], piece_decay * 0.18, sr),
                    ];
                    let weights = [1.0, 0.75 * bright, 0.55 * bright, 0.35 * bright, 0.22 * bright];
                    let click_n = (0.0018 * sr) as usize;
                    for i in 0..n {
                        let exc = if i < click_n {
                            (1.0 - i as f32 / click_n.max(1) as f32) * (0.65 + 0.5 * rng.signed())
                        } else {
                            0.0
                        };
                        let mut v = 0.0f32;
                        for k in 0..5 {
                            v += modes[k].tick(exc) * weights[k];
                        }
                        let v = v * hit_amp * 2.2;
                        out_l[s0 + i] += v * pl;
                        out_r[s0 + i] += v * pr;
                    }
                    // Gravity bounce physics: each bounce is shorter and quieter
                    hit_t += gap;
                    gap *= rng.range(0.56, 0.72);
                    hit_amp *= rng.range(0.50, 0.68);
                    if b + 1 >= b_max || hit_amp < 0.004 { break; }
                }
            }
        }

        Layer::StickSlip { start, dur, freq_start, freq_end, grit, body_hz, amp, pan } => {
            let s0 = (start.max(0.0) * sr) as usize;
            let len = (dur.max(0.02) * sr) as usize;
            if s0 >= total { return; }
            let n = len.min(total - s0);
            let (pl, pr) = pan_gains(pan);
            // Multi-mode wooden/metal floor + chair frame resonators
            let mut m1 = Modal::new(body_hz, 0.11, sr);
            let mut m2 = Modal::new(body_hz * 2.27, 0.07, sr);
            let mut m3 = Modal::new(body_hz * 4.13, 0.045, sr);
            let mut m4 = Modal::new(body_hz * 6.85, 0.025, sr);
            let mut flt = Svf::default();
            let mut cn = ColoredNoise::default();
            let mut slip_ph = 0.0f32;
            let mut pressure_lfo = rng.f32() * TAU;
            let mut jitter_lp = 0.0f32;
            for i in 0..n {
                let t = i as f32 / sr;
                let u = i as f32 / n.max(1) as f32;
                let env = env_ar(t, dur, 0.035, 0.09);
                // Variable hand/weight pressure causes pitch bend + intermittent sticking
                pressure_lfo += TAU * (3.2 + 2.4 * u) / sr;
                jitter_lp += 0.008 * (rng.signed() - jitter_lp);
                let pressure = clamp(0.68 + 0.35 * pressure_lfo.sin() + 0.35 * jitter_lp, 0.08, 1.3);
                let f = (freq_start + (freq_end - freq_start) * u) * (0.82 + 0.36 * pressure);
                slip_ph += f / sr;
                if slip_ph >= 1.0 { slip_ph -= 1.0; }
                // Helmholtz asymmetric stick-slip sawtooth + sharp slip-release impulse
                let saw = 2.0 * slip_ph - 1.0;
                let slip_impulse = if slip_ph < 0.045 { (1.0 - slip_ph / 0.045) * 2.2 } else { 0.0 };
                let grit_noise = cn.pink(rng.signed()) * grit * (0.5 + 0.8 * pressure);
                let exc = (saw * 0.45 + slip_impulse * 0.65 + grit_noise) * pressure;
                // Couple into chair + floorboard resonant body
                let body = m1.tick(exc) * 1.6 + m2.tick(exc) * 1.1 + m3.tick(exc) * 0.65 + m4.tick(exc) * 0.35;
                let raw_scrape = flt.process(exc, 1100.0 + 1800.0 * grit, 2.2, sr, 1) * 0.45;
                let v = fast_tanh((body + raw_scrape) * 1.35) * env * amp;
                out_l[s0 + i] += v * pl;
                out_r[s0 + i] += v * pr;
            }
        }

        Layer::Impact { start, dur, sub_start, sub_end, crack, metal_hz, body_noise_hz, drive, amp, pan } => {
            let s0 = (start.max(0.0) * sr) as usize;
            let len = (dur.max(0.02) * sr) as usize;
            if s0 >= total { return; }
            let n = len.min(total - s0);
            let (pl, pr) = pan_gains(pan);
            let mut sub_ph = 0.0f32;
            let mut flt_l = Svf::default();
            let mut flt_r = Svf::default();
            let mut cn = ColoredNoise::default();
            let mut m1 = Modal::new(metal_hz.max(40.0), (dur * 0.35).min(0.28), sr);
            let mut m2 = Modal::new(metal_hz.max(40.0) * 2.63, (dur * 0.22).min(0.18), sr);
            for i in 0..n {
                let t = i as f32 / sr;
                // 1. Supersonic N-wave shock crack (first 4 ms)
                let nwave = if crack > 0.0 && t < 0.0045 {
                    let u = t / 0.0045;
                    let shape = if u < 0.15 { u / 0.15 } else { 1.0 - 2.0 * ((u - 0.15) / 0.85) };
                    (shape * 0.9 + rng.signed() * 0.55) * crack * (-t * 240.0).exp()
                } else {
                    0.0
                };
                // 2. Exponential pitch-drop sub-punch
                let f_sub = sub_end + (sub_start - sub_end) * (-t * 28.0).exp();
                sub_ph += TAU * f_sub / sr;
                let sub = sub_ph.sin() * (-t / (dur * 0.26).max(0.025)).exp();
                // 3. Combustion / explosion / punch broadband body
                let w = rng.signed();
                let body_cut = body_noise_hz * (0.22 + 0.78 * (-t * 8.5).exp());
                let bn_l = flt_l.process(cn.pink(w) * 1.4 + w * 0.45, body_cut, 1.1, sr, 0)
                    * (-t / (dur * 0.36).max(0.03)).exp();
                let bn_r = flt_r.process(cn.pink(rng.signed()) * 1.4 + rng.signed() * 0.45, body_cut * 1.04, 1.1, sr, 0)
                    * (-t / (dur * 0.36).max(0.03)).exp();
                // 4. Mechanical metallic latch / anvil ring
                let metal = if metal_hz > 20.0 {
                    let imp = if i < 24 { 1.0 - i as f32 / 24.0 } else { 0.0 };
                    (m1.tick(imp) + m2.tick(imp) * 0.6) * 1.4
                } else {
                    0.0
                };
                let vl = fast_tanh((nwave + sub * 1.05 + bn_l * 0.85 + metal) * (1.0 + drive * 2.5)) * amp;
                let vr = fast_tanh((nwave + sub * 1.05 + bn_r * 0.85 + metal) * (1.0 + drive * 2.5)) * amp;
                out_l[s0 + i] += vl * pl;
                out_r[s0 + i] += vr * pr;
            }
        }

        Layer::FmPlasma {
            start, dur, carrier_start, carrier_end, ratio,
            index_start, index_end, fold, filter_hz, q, atk, rel, amp, pan,
        } => {
            let s0 = (start.max(0.0) * sr) as usize;
            let len = (dur.max(0.01) * sr) as usize;
            if s0 >= total { return; }
            let n = len.min(total - s0);
            let (pl, pr) = pan_gains(pan);
            let mut c_ph = 0.0f32;
            let mut m_ph = 0.0f32;
            let mut flt = Svf::default();
            for i in 0..n {
                let t = i as f32 / sr;
                let u = i as f32 / n.max(1) as f32;
                let env = env_ar(t, dur, atk, rel);
                // Exponential pitch trajectory
                let cf = carrier_start * (carrier_end / carrier_start.max(1.0)).powf(u);
                let mf = cf * ratio;
                let idx = index_start + (index_end - index_start) * u;
                m_ph += TAU * mf / sr;
                c_ph += TAU * cf / sr;
                let raw = (c_ph + idx * m_ph.sin()).sin();
                let shaped = if fold > 0.01 { wavefold(raw, fold * (1.0 - 0.35 * u)) } else { raw };
                let filtered = if filter_hz > 20.0 {
                    flt.process(shaped, filter_hz * (0.55 + 0.9 * (1.0 - u)), q, sr, 0)
                } else {
                    shaped
                };
                let v = filtered * env * amp;
                out_l[s0 + i] += v * pl;
                out_r[s0 + i] += v * pr;
            }
        }

        Layer::GrainCloud { start, dur, count, grain_ms, freq_lo, freq_hi, pitched, rise, amp, spread } => {
            let g_len = ((grain_ms.max(4.0) * 0.001) * sr) as usize;
            for g in 0..count {
                let frac = (g as f32 + rng.f32()) / count.max(1) as f32;
                let t0 = start + frac * dur;
                let s0 = (t0 * sr) as usize;
                if s0 >= total { continue; }
                let n = g_len.min(total - s0);
                let pan = rng.range(-spread, spread);
                let (pl, pr) = pan_gains(pan);
                let base_f = freq_lo * (freq_hi / freq_lo.max(20.0)).powf(rng.f32()) * rise.powf(frac);
                let g_amp = amp * rng.range(0.45, 1.15) / (count.max(1) as f32).sqrt().max(1.0) * 2.2;
                let mut ph = rng.f32() * TAU;
                let mut flt = Svf::default();
                for i in 0..n {
                    let u = i as f32 / n.max(1) as f32;
                    let win = 0.5 * (1.0 - (TAU * u).cos()); // Hann window (click-free)
                    let s = if pitched {
                        ph += TAU * base_f / sr;
                        ph.sin() * 0.72 + (ph * 2.0).sin() * 0.22 + (ph * 3.0).sin() * 0.10
                    } else {
                        flt.process(rng.signed(), base_f, 3.5, sr, 1) * 1.8
                    };
                    let v = s * win * g_amp;
                    out_l[s0 + i] += v * pl;
                    out_r[s0 + i] += v * pr;
                }
            }
        }
    }
}

// ============================================================================
// Stereo Acoustic Chambers & Spatial Reverb Processors
// ============================================================================

/// 8-line Hadamard orthogonal mixing matrix (energy-preserving FDN diffusion).
#[inline]
fn hadamard8(v: &mut [f32; 8]) {
    const INV_SQRT8: f32 = 0.353_553_38;
    for i in (0..8).step_by(2) {
        let (a, b) = (v[i], v[i + 1]);
        v[i] = a + b;
        v[i + 1] = a - b;
    }
    for i in (0..8).step_by(4) {
        for j in 0..2 {
            let (a, b) = (v[i + j], v[i + j + 2]);
            v[i + j] = a + b;
            v[i + j + 2] = a - b;
        }
    }
    for j in 0..4 {
        let (a, b) = (v[j], v[j + 4]);
        v[j] = (a + b) * INV_SQRT8;
        v[j + 4] = (a - b) * INV_SQRT8;
    }
}

fn process_chamber(chamber: ChamberKind, out_l: &mut [f32], out_r: &mut [f32], sr: f32) {
    let n = out_l.len();
    match chamber {
        ChamberKind::Dry => {}

        ChamberKind::Room { rt60, wet, damp_hz } => {
            let base_ms: [f32; 8] = [13.1, 17.9, 23.3, 29.7, 37.1, 43.7, 53.3, 61.9];
            run_fdn(out_l, out_r, sr, &base_ms, rt60, wet, damp_hz, 0.0, 0.0);
        }

        ChamberKind::MetalContainer { wet, ring, size } => {
            // Short prime shipping-container reflections (6..34 ms) + steel-wall modal resonators + metallic dispersion!
            let sc = clamp(size, 0.5, 2.5);
            let base_ms: [f32; 8] = [
                6.7 * sc, 9.3 * sc, 12.8 * sc, 16.4 * sc,
                21.1 * sc, 25.9 * sc, 31.3 * sc, 37.7 * sc,
            ];
            let mut ap_l1 = Allpass::new((0.0041 * sr) as usize, 0.68);
            let mut ap_l2 = Allpass::new((0.0067 * sr) as usize, 0.64);
            let mut ap_r1 = Allpass::new((0.0047 * sr) as usize, 0.68);
            let mut ap_r2 = Allpass::new((0.0073 * sr) as usize, 0.64);
            // Steel shipping container wall panel modes
            let mut wall_l = [
                Modal::new(285.0 / sc.sqrt(), 0.42 * ring + 0.12, sr),
                Modal::new(638.0 / sc.sqrt(), 0.34 * ring + 0.10, sr),
                Modal::new(1190.0 / sc.sqrt(), 0.26 * ring + 0.08, sr),
                Modal::new(2140.0 / sc.sqrt(), 0.19 * ring + 0.06, sr),
            ];
            let mut wall_r = [
                Modal::new(294.0 / sc.sqrt(), 0.42 * ring + 0.12, sr),
                Modal::new(652.0 / sc.sqrt(), 0.34 * ring + 0.10, sr),
                Modal::new(1215.0 / sc.sqrt(), 0.26 * ring + 0.08, sr),
                Modal::new(2210.0 / sc.sqrt(), 0.19 * ring + 0.06, sr),
            ];
            let dry_l = out_l.to_vec();
            let dry_r = out_r.to_vec();
            run_fdn(out_l, out_r, sr, &base_ms, 0.9 + ring * 1.1, 1.0, 6800.0, 0.0, 0.0);
            for i in 0..n {
                let wl = ap_l2.tick(ap_l1.tick(out_l[i]));
                let wr = ap_r2.tick(ap_r1.tick(out_r[i]));
                let ml = (wall_l[0].tick(wl) + wall_l[1].tick(wl) * 0.8 + wall_l[2].tick(wl) * 0.6 + wall_l[3].tick(wl) * 0.4) * 1.8;
                let mr = (wall_r[0].tick(wr) + wall_r[1].tick(wr) * 0.8 + wall_r[2].tick(wr) * 0.6 + wall_r[3].tick(wr) * 0.4) * 1.8;
                out_l[i] = dry_l[i] * (1.0 - wet * 0.35) + (wl * 0.72 + ml * ring * 0.55) * wet;
                out_r[i] = dry_r[i] * (1.0 - wet * 0.35) + (wr * 0.72 + mr * ring * 0.55) * wet;
            }
        }

        ChamberKind::IndustrialHall { wet, rt60 } => {
            let base_ms: [f32; 8] = [29.3, 37.9, 47.1, 59.3, 71.9, 83.7, 97.1, 113.3];
            run_fdn(out_l, out_r, sr, &base_ms, rt60, wet, 3400.0, 0.0, 0.0);
        }

        ChamberKind::CathedralShimmer { wet, rt60, shimmer } => {
            let base_ms: [f32; 8] = [31.7, 41.9, 53.3, 67.1, 79.7, 97.3, 113.9, 131.7];
            run_fdn(out_l, out_r, sr, &base_ms, rt60, wet, 5800.0, shimmer, 0.0);
        }

        ChamberKind::OutdoorTail { wet, distance } => {
            // Discrete terrain reflections + atmospheric air-absorption FDN tail
            let d = clamp(distance, 0.3, 2.5);
            let base_ms: [f32; 8] = [
                41.0 * d, 67.0 * d, 93.0 * d, 127.0 * d,
                163.0 * d, 211.0 * d, 263.0 * d, 317.0 * d,
            ];
            run_fdn(out_l, out_r, sr, &base_ms, 1.35 * d, wet, 1650.0 / d.sqrt(), 0.0, 0.0);
        }
    }
}

fn run_fdn(
    out_l: &mut [f32],
    out_r: &mut [f32],
    sr: f32,
    delays_ms: &[f32; 8],
    rt60: f32,
    wet: f32,
    damp_hz: f32,
    shimmer: f32,
    _mod: f32,
) {
    let n = out_l.len();
    let mut bufs: Vec<Vec<f32>> = delays_ms
        .iter()
        .map(|&ms| vec![0.0f32; ((ms * 0.001 * sr) as usize).max(16)])
        .collect();
    let mut idxs = [0usize; 8];
    let mut lp = [0.0f32; 8];
    let gains: [f32; 8] = core::array::from_fn(|k| {
        let len_s = bufs[k].len() as f32 / sr;
        (-6.907755 * len_s / rt60.max(0.08)).exp().min(0.992)
    });
    let alpha = clamp(TAU * damp_hz / (TAU * damp_hz + sr), 0.02, 0.96);

    // Optional octave-up shimmer ring buffer (2x read speed with crossfading Hann window)
    let shim_len = (0.08 * sr) as usize;
    let mut shim_buf = vec![0.0f32; shim_len.max(64)];
    let mut shim_w = 0usize;
    let mut shim_r = 0.0f32;

    for i in 0..n {
        let in_l = out_l[i];
        let in_r = out_r[i];
        let mut rd = [0.0f32; 8];
        for k in 0..8 {
            let s = bufs[k][idxs[k]];
            lp[k] += alpha * (s - lp[k]);
            rd[k] = lp[k] * gains[k];
        }
        let mut mixed = rd;
        hadamard8(&mut mixed);

        let shim_sig = if shimmer > 0.01 {
            let mono_fb = (mixed[0] + mixed[2] + mixed[4] + mixed[6]) * 0.25;
            shim_buf[shim_w] = mono_fb;
            let len_f = shim_buf.len() as f32;
            let p1 = shim_r;
            let p2 = (shim_r + len_f * 0.5) % len_f;
            let w1 = (PI * (p1 / len_f)).sin().powi(2);
            let w2 = (PI * (p2 / len_f)).sin().powi(2);
            let v = shim_buf[p1 as usize] * w1 + shim_buf[p2 as usize] * w2;
            shim_w = (shim_w + 1) % shim_buf.len();
            shim_r = (shim_r + 2.0) % len_f; // +1 octave!
            v * shimmer * 0.45
        } else {
            0.0
        };

        for k in 0..8 {
            let inj = if k % 2 == 0 { in_l } else { in_r } * 0.35 + shim_sig;
            bufs[k][idxs[k]] = clamp(mixed[k] + inj, -8.0, 8.0);
            idxs[k] += 1;
            if idxs[k] >= bufs[k].len() {
                idxs[k] = 0;
            }
        }
        let wl = (rd[0] + rd[2] + rd[4] + rd[6]) * 0.5;
        let wr = (rd[1] + rd[3] + rd[5] + rd[7]) * 0.5;
        out_l[i] = in_l * (1.0 - wet * 0.45) + wl * wet;
        out_r[i] = in_r * (1.0 - wet * 0.45) + wr * wet;
    }
}

// ============================================================================
// Master Bus & Patch Renderer
// ============================================================================

pub fn render_patch(patch: &Patch, sr: u32, seed: u32) -> StereoBuffer {
    let srf = clamp(sr as f32, 8000.0, 96000.0);
    let frames = (patch.duration.max(0.1) * srf) as usize;
    let mut left = vec![0.0f32; frames];
    let mut right = vec![0.0f32; frames];
    let mut rng = Rng::new(seed);

    for (idx, layer) in patch.layers.iter().enumerate() {
        let mut lrng = Rng::new(seed.wrapping_add((idx as u32 + 1).wrapping_mul(0x9E37_79B1)));
        render_layer(layer, &mut left, &mut right, srf, &mut lrng);
        let _ = rng.next_u32();
    }

    process_chamber(patch.chamber, &mut left, &mut right, srf);

    // Master bus: DC blocker + stereo width + analog soft saturation + peak normalize to -1.0 dBFS
    let mut dc_xl = 0.0f32;
    let mut dc_yl = 0.0f32;
    let mut dc_xr = 0.0f32;
    let mut dc_yr = 0.0f32;
    let width = clamp(patch.width, 0.0, 1.8);
    let drive = 1.0 + clamp(patch.drive, 0.0, 3.0);

    let mut peak = 1e-6f32;
    for i in 0..frames {
        let yl = left[i] - dc_xl + 0.996 * dc_yl;
        dc_xl = left[i];
        dc_yl = yl;
        let yr = right[i] - dc_xr + 0.996 * dc_yr;
        dc_xr = right[i];
        dc_yr = yr;

        let mid = 0.5 * (yl + yr);
        let side = 0.5 * (yl - yr) * width;
        let sl = fast_tanh((mid + side) * drive);
        let sr_s = fast_tanh((mid - side) * drive);
        left[i] = sl;
        right[i] = sr_s;
        peak = peak.max(sl.abs()).max(sr_s.abs());
    }

    // Smooth fade-in/out edge guard (3 ms / 25 ms) + normalize to -1.0 dBFS (0.891)
    let norm = 0.891 / peak;
    let fi = ((0.003 * srf) as usize).min(frames / 4);
    let fo = ((0.025 * srf) as usize).min(frames / 4);
    let mut sum_sq = 0.0f64;
    let mut out_peak = 1e-6f32;
    for i in 0..frames {
        let mut g = norm;
        if i < fi { g *= i as f32 / fi.max(1) as f32; }
        if i + fo >= frames { g *= (frames - 1 - i) as f32 / fo.max(1) as f32; }
        left[i] = clamp(left[i] * g, -0.99, 0.99);
        right[i] = clamp(right[i] * g, -0.99, 0.99);
        out_peak = out_peak.max(left[i].abs()).max(right[i].abs());
        sum_sq += (left[i] as f64).powi(2) + (right[i] as f64).powi(2);
    }

    let rms = (sum_sq / (2 * frames.max(1)) as f64).sqrt().max(1e-9) as f32;
    let peak_db = 20.0 * out_peak.log10();
    let rms_db = 20.0 * rms.log10();
    StereoBuffer {
        left,
        right,
        stats: RenderStats { frames, sr, peak_db, rms_db, crest_db: peak_db - rms_db },
    }
}

/// Encode stereo float buffer to standard 16-bit PCM WAV bytes (zero external deps!).
pub fn encode_wav_16bit(buf: &StereoBuffer) -> Vec<u8> {
    let frames = buf.left.len();
    let data_bytes = (frames * 4) as u32;
    let sr = buf.stats.sr;
    let byte_rate = sr * 4;
    let mut w = Vec::with_capacity(44 + data_bytes as usize);
    w.extend_from_slice(b"RIFF");
    w.extend_from_slice(&(36 + data_bytes).to_le_bytes());
    w.extend_from_slice(b"WAVE");
    w.extend_from_slice(b"fmt ");
    w.extend_from_slice(&16u32.to_le_bytes());
    w.extend_from_slice(&1u16.to_le_bytes()); // PCM
    w.extend_from_slice(&2u16.to_le_bytes()); // Stereo
    w.extend_from_slice(&sr.to_le_bytes());
    w.extend_from_slice(&byte_rate.to_le_bytes());
    w.extend_from_slice(&4u16.to_le_bytes()); // Block align
    w.extend_from_slice(&16u16.to_le_bytes()); // Bits/sample
    w.extend_from_slice(b"data");
    w.extend_from_slice(&data_bytes.to_le_bytes());
    for i in 0..frames {
        let l = (clamp(buf.left[i], -1.0, 1.0) * 32767.0) as i16;
        let r = (clamp(buf.right[i], -1.0, 1.0) * 32767.0) as i16;
        w.extend_from_slice(&l.to_le_bytes());
        w.extend_from_slice(&r.to_le_bytes());
    }
    w
}

// ============================================================================
// Ultra-Easy Declarative `.patch` Text Parser (design any new sound in ~10 lines!)
// ============================================================================

fn kv<'a>(parts: &'a [&'a str], key: &str, default: f32) -> f32 {
    for p in parts {
        if let Some((k, v)) = p.split_once('=') {
            if k == key {
                if let Ok(n) = v.parse::<f32>() {
                    return n;
                }
            }
        }
    }
    default
}

fn kv_str<'a>(parts: &'a [&'a str], key: &str, default: &'a str) -> &'a str {
    for p in parts {
        if let Some((k, v)) = p.split_once('=') {
            if k == key {
                return v;
            }
        }
    }
    default
}

/// Parse a simple line-oriented `.patch` recipe into a `Patch`.
/// Example:
/// ```text
/// name ac-custom
/// duration 4.5
/// drive 0.35 width 1.15
/// chamber metal wet=0.45 ring=0.6 size=1.0
/// hum start=0 dur=4.5 freq=60 harmonics=8 buzz=0.6 wobble_hz=0.3 wobble_depth=0.005 amp=0.45
/// noise start=0 dur=4.5 kind=pink cutoff_start=900 cutoff_end=1100 q=1.2 chop_hz=28 chop_depth=0.35 amp=0.4
/// metal start=0.8 dur=2.5 count=18 freq_lo=900 freq_hi=4200 decay=0.22 bounces=4 bright=0.9 amp=0.35
/// ```
pub fn parse_patch(text: &str) -> Result<Patch, String> {
    let mut p = Patch {
        name: "custom".into(),
        description: "Custom procedural patch".into(),
        duration: 4.0,
        layers: Vec::new(),
        chamber: ChamberKind::Dry,
        drive: 0.2,
        width: 1.1,
    };
    for (lineno, raw) in text.lines().enumerate() {
        let line = raw.split('#').next().unwrap_or("").trim();
        if line.is_empty() { continue; }
        let parts: Vec<&str> = line.split_whitespace().collect();
        match parts[0] {
            "name" if parts.len() >= 2 => p.name = parts[1..].join(" "),
            "desc" | "description" if parts.len() >= 2 => p.description = parts[1..].join(" "),
            "duration" | "dur" if parts.len() >= 2 => {
                p.duration = parts[1].parse::<f32>().map_err(|_| format!("line {}: bad duration", lineno + 1))?;
            }
            "master" => {
                p.drive = kv(&parts[1..], "drive", p.drive);
                p.width = kv(&parts[1..], "width", p.width);
            }
            "chamber" if parts.len() >= 2 => {
                let a = &parts[2..];
                p.chamber = match parts[1] {
                    "dry" => ChamberKind::Dry,
                    "room" => ChamberKind::Room { rt60: kv(a, "rt60", 0.65), wet: kv(a, "wet", 0.3), damp_hz: kv(a, "damp", 3200.0) },
                    "metal" | "container" => ChamberKind::MetalContainer { wet: kv(a, "wet", 0.62), ring: kv(a, "ring", 0.8), size: kv(a, "size", 1.0) },
                    "hall" | "factory" => ChamberKind::IndustrialHall { wet: kv(a, "wet", 0.45), rt60: kv(a, "rt60", 2.1) },
                    "shimmer" | "cathedral" => ChamberKind::CathedralShimmer { wet: kv(a, "wet", 0.55), rt60: kv(a, "rt60", 3.2), shimmer: kv(a, "shimmer", 0.7) },
                    "outdoor" => ChamberKind::OutdoorTail { wet: kv(a, "wet", 0.4), distance: kv(a, "distance", 1.0) },
                    other => return Err(format!("line {}: unknown chamber {other:?}", lineno + 1)),
                };
            }
            "hum" => {
                let a = &parts[1..];
                p.layers.push(Layer::Hum {
                    start: kv(a, "start", 0.0), dur: kv(a, "dur", p.duration),
                    freq: kv(a, "freq", 60.0), harmonics: kv(a, "harmonics", 6.0) as u8,
                    buzz: kv(a, "buzz", 0.4), wobble_hz: kv(a, "wobble_hz", 0.25),
                    wobble_depth: kv(a, "wobble_depth", 0.004), amp: kv(a, "amp", 0.4), pan: kv(a, "pan", 0.0),
                });
            }
            "noise" => {
                let a = &parts[1..];
                let kind = match kv_str(a, "kind", "pink") {
                    "white" => NoiseKind::White,
                    "brown" => NoiseKind::Brown,
                    "crackle" | "rocket" => NoiseKind::SupersonicCrackle,
                    _ => NoiseKind::Pink,
                };
                let mode = match kv_str(a, "mode", "lp") { "bp" => 1, "hp" => 2, _ => 0 };
                p.layers.push(Layer::NoiseBed {
                    start: kv(a, "start", 0.0), dur: kv(a, "dur", p.duration), kind,
                    cutoff_start: kv(a, "cutoff_start", kv(a, "cutoff", 1000.0)),
                    cutoff_end: kv(a, "cutoff_end", kv(a, "cutoff", 1000.0)),
                    q: kv(a, "q", 1.0), mode, chop_hz: kv(a, "chop_hz", 0.0), chop_depth: kv(a, "chop_depth", 0.0),
                    atk: kv(a, "atk", 0.05), rel: kv(a, "rel", 0.15), amp: kv(a, "amp", 0.35), pan: kv(a, "pan", 0.0),
                });
            }
            "metal" => {
                let a = &parts[1..];
                p.layers.push(Layer::MetalScatter {
                    start: kv(a, "start", 0.0), dur: kv(a, "dur", p.duration),
                    count: kv(a, "count", 14.0) as u32, freq_lo: kv(a, "freq_lo", 700.0), freq_hi: kv(a, "freq_hi", 3800.0),
                    decay_s: kv(a, "decay", 0.24), bounces: kv(a, "bounces", 4.0) as u8,
                    bright: kv(a, "bright", 0.85), amp: kv(a, "amp", 0.35), spread: kv(a, "spread", 0.85),
                });
            }
            "scrape" | "stickslip" => {
                let a = &parts[1..];
                p.layers.push(Layer::StickSlip {
                    start: kv(a, "start", 0.0), dur: kv(a, "dur", 1.2),
                    freq_start: kv(a, "freq_start", 160.0), freq_end: kv(a, "freq_end", 240.0),
                    grit: kv(a, "grit", 0.45), body_hz: kv(a, "body_hz", 190.0),
                    amp: kv(a, "amp", 0.6), pan: kv(a, "pan", 0.0),
                });
            }
            "impact" => {
                let a = &parts[1..];
                p.layers.push(Layer::Impact {
                    start: kv(a, "start", 0.0), dur: kv(a, "dur", 0.8),
                    sub_start: kv(a, "sub_start", 180.0), sub_end: kv(a, "sub_end", 35.0),
                    crack: kv(a, "crack", 0.8), metal_hz: kv(a, "metal_hz", 0.0),
                    body_noise_hz: kv(a, "body_noise_hz", 1400.0), drive: kv(a, "drive", 0.6),
                    amp: kv(a, "amp", 0.8), pan: kv(a, "pan", 0.0),
                });
            }
            "fm" | "plasma" => {
                let a = &parts[1..];
                p.layers.push(Layer::FmPlasma {
                    start: kv(a, "start", 0.0), dur: kv(a, "dur", 1.0),
                    carrier_start: kv(a, "c_start", 220.0), carrier_end: kv(a, "c_end", 110.0),
                    ratio: kv(a, "ratio", 2.0), index_start: kv(a, "i_start", 2.0), index_end: kv(a, "i_end", 0.5),
                    fold: kv(a, "fold", 0.3), filter_hz: kv(a, "filter_hz", 3200.0), q: kv(a, "q", 1.8),
                    atk: kv(a, "atk", 0.02), rel: kv(a, "rel", 0.25), amp: kv(a, "amp", 0.5), pan: kv(a, "pan", 0.0),
                });
            }
            "grains" => {
                let a = &parts[1..];
                p.layers.push(Layer::GrainCloud {
                    start: kv(a, "start", 0.0), dur: kv(a, "dur", 2.0),
                    count: kv(a, "count", 40.0) as u32, grain_ms: kv(a, "grain_ms", 85.0),
                    freq_lo: kv(a, "freq_lo", 440.0), freq_hi: kv(a, "freq_hi", 2600.0),
                    pitched: kv_str(a, "pitched", "true") != "false", rise: kv(a, "rise", 1.0),
                    amp: kv(a, "amp", 0.4), spread: kv(a, "spread", 0.9),
                });
            }
            other => return Err(format!("line {}: unknown directive {other:?}", lineno + 1)),
        }
    }
    Ok(p)
}

// ============================================================================
// 9 Studio-Grade Built-in Procedural Sound Presets
// ============================================================================

pub const PRESET_NAMES: &[&str] = &[
    "ac-unit",
    "chair-scrape",
    "room-tone",
    "metal-chamber",
    "rocket-engine",
    "heavy-factory",
    "gunshots",
    "scifi-weapon",
    "magic",
];

pub fn preset(name: &str) -> Option<Patch> {
    match name {
        // 1. AC Unit: 60/120 Hz compressor & transformer hum + fan blade turbulence + loose rattling & scattering metal parts
        "ac-unit" => Some(Patch {
            name: "ac-unit".into(),
            description: "Electronic compressor hum (60/120Hz) + fan airflow noise + scattering loose metal parts/screws".into(),
            duration: 5.5,
            layers: vec![
                // Mains 60 Hz compressor + transformer buzz
                Layer::Hum { start: 0.0, dur: 5.5, freq: 60.0, harmonics: 9, buzz: 0.72, wobble_hz: 0.35, wobble_depth: 0.004, amp: 0.42, pan: -0.15 },
                // Secondary 120 Hz housing resonance + slight beat detune
                Layer::Hum { start: 0.0, dur: 5.5, freq: 120.7, harmonics: 5, buzz: 0.45, wobble_hz: 1.9, wobble_depth: 0.008, amp: 0.22, pan: 0.2 },
                // Fan-blade chopped turbulent airflow
                Layer::NoiseBed { start: 0.0, dur: 5.5, kind: NoiseKind::Pink, cutoff_start: 1150.0, cutoff_end: 1350.0, q: 1.3, mode: 0, chop_hz: 29.0, chop_depth: 0.32, atk: 0.25, rel: 0.45, amp: 0.48, pan: 0.0 },
                // High-frequency grill air hiss
                Layer::NoiseBed { start: 0.0, dur: 5.5, kind: NoiseKind::White, cutoff_start: 3800.0, cutoff_end: 4400.0, q: 1.8, mode: 1, chop_hz: 58.0, chop_depth: 0.18, atk: 0.3, rel: 0.4, amp: 0.14, pan: 0.1 },
                // Vibrating loose sheet-metal shroud rattle
                Layer::MetalScatter { start: 0.4, dur: 4.5, count: 22, freq_lo: 520.0, freq_hi: 1650.0, decay_s: 0.08, bounces: 2, bright: 0.75, amp: 0.18, spread: 0.45 },
                // Burst of scattering metal screws/washers/bolts clinking onto casing & floor!
                Layer::MetalScatter { start: 1.35, dur: 2.4, count: 24, freq_lo: 1400.0, freq_hi: 5400.0, decay_s: 0.28, bounces: 6, bright: 1.0, amp: 0.52, spread: 0.92 },
            ],
            chamber: ChamberKind::Room { rt60: 0.55, wet: 0.26, damp_hz: 3600.0 },
            drive: 0.22,
            width: 1.15,
        }),

        // 2. Chair Scraping Against Floor: stick-slip drags + shifting wooden floorboard resonance
        "chair-scrape" => Some(Patch {
            name: "chair-scrape".into(),
            description: "Wooden/metal chair legs scraping across floor via Helmholtz stick-slip + floorboard resonance".into(),
            duration: 4.2,
            layers: vec![
                // Subtle quiet room air beneath the scrape
                Layer::NoiseBed { start: 0.0, dur: 4.2, kind: NoiseKind::Brown, cutoff_start: 280.0, cutoff_end: 260.0, q: 0.8, mode: 0, chop_hz: 0.0, chop_depth: 0.0, atk: 0.1, rel: 0.2, amp: 0.07, pan: 0.0 },
                // First push-back drag (low groan rising in pitch)
                Layer::StickSlip { start: 0.25, dur: 1.05, freq_start: 145.0, freq_end: 235.0, grit: 0.52, body_hz: 185.0, amp: 0.72, pan: -0.22 },
                // Slight second leg catching at higher pitch
                Layer::StickSlip { start: 0.48, dur: 0.65, freq_start: 295.0, freq_end: 360.0, grit: 0.35, body_hz: 260.0, amp: 0.32, pan: 0.15 },
                // Brief wood leg settle thud
                Layer::Impact { start: 1.38, dur: 0.22, sub_start: 140.0, sub_end: 58.0, crack: 0.12, metal_hz: 0.0, body_noise_hz: 520.0, drive: 0.1, amp: 0.35, pan: -0.1 },
                // Second heavier pull-out chair scrape (lower, rougher wood stutter)
                Layer::StickSlip { start: 1.85, dur: 1.45, freq_start: 195.0, freq_end: 122.0, grit: 0.68, body_hz: 162.0, amp: 0.78, pan: 0.18 },
                Layer::StickSlip { start: 2.15, dur: 0.85, freq_start: 340.0, freq_end: 270.0, grit: 0.42, body_hz: 290.0, amp: 0.26, pan: -0.12 },
                // Final leg tap settle
                Layer::Impact { start: 3.38, dur: 0.25, sub_start: 125.0, sub_end: 52.0, crack: 0.15, metal_hz: 0.0, body_noise_hz: 480.0, drive: 0.1, amp: 0.42, pan: 0.08 },
            ],
            chamber: ChamberKind::Room { rt60: 0.62, wet: 0.32, damp_hz: 2800.0 },
            drive: 0.15,
            width: 1.1,
        }),

        // 3. Room Tone / Noise in a Room: realistic indoor air floor, building sub-pressure, subtle electrical presence & tiny room micro-creaks
        "room-tone" => Some(Patch {
            name: "room-tone".into(),
            description: "Natural indoor room tone: low building air pressure, warm pink air floor, faint mains & subtle wood creaks".into(),
            duration: 5.0,
            layers: vec![
                // Deep building / window pressure rumble (35-140 Hz)
                Layer::NoiseBed { start: 0.0, dur: 5.0, kind: NoiseKind::Brown, cutoff_start: 155.0, cutoff_end: 135.0, q: 0.9, mode: 0, chop_hz: 0.0, chop_depth: 0.0, atk: 0.4, rel: 0.5, amp: 0.62, pan: 0.0 },
                // Gentle room air diffuse floor (pink)
                Layer::NoiseBed { start: 0.0, dur: 5.0, kind: NoiseKind::Pink, cutoff_start: 920.0, cutoff_end: 820.0, q: 0.7, mode: 0, chop_hz: 0.0, chop_depth: 0.0, atk: 0.4, rel: 0.5, amp: 0.34, pan: 0.0 },
                // Very faint distant electrical/fluorescent 50/60 Hz hum
                Layer::Hum { start: 0.0, dur: 5.0, freq: 50.0, harmonics: 4, buzz: 0.12, wobble_hz: 0.12, wobble_depth: 0.002, amp: 0.09, pan: -0.3 },
                // Airy stereo room presence band
                Layer::NoiseBed { start: 0.0, dur: 5.0, kind: NoiseKind::Pink, cutoff_start: 2600.0, cutoff_end: 2300.0, q: 1.1, mode: 1, chop_hz: 0.0, chop_depth: 0.0, atk: 0.5, rel: 0.5, amp: 0.09, pan: 0.25 },
                // Subtle distant floorboard / thermal furniture micro-creak
                Layer::StickSlip { start: 2.35, dur: 0.22, freq_start: 280.0, freq_end: 210.0, grit: 0.2, body_hz: 240.0, amp: 0.11, pan: 0.45 },
                // Soft distant muffled thump (neighbor / corridor)
                Layer::Impact { start: 3.7, dur: 0.35, sub_start: 95.0, sub_end: 42.0, crack: 0.0, metal_hz: 0.0, body_noise_hz: 220.0, drive: 0.05, amp: 0.16, pan: -0.5 },
            ],
            chamber: ChamberKind::Room { rt60: 0.85, wet: 0.42, damp_hz: 2200.0 },
            drive: 0.05,
            width: 1.35,
        }),

        // 4. Echo Through a Metal Chamber / Shipping Container: metallic knocks, clangs & chain drops ringing inside steel walls!
        "metal-chamber" => Some(Patch {
            name: "metal-chamber".into(),
            description: "Steel knocks, heavy latch clang & metal debris echoing inside a resonant metal shipping container".into(),
            duration: 5.8,
            layers: vec![
                // Eerie hollow metal chamber air pressure
                Layer::NoiseBed { start: 0.0, dur: 5.8, kind: NoiseKind::Brown, cutoff_start: 240.0, cutoff_end: 210.0, q: 1.6, mode: 0, chop_hz: 0.0, chop_depth: 0.0, atk: 0.2, rel: 0.5, amp: 0.09, pan: 0.0 },
                // 1st sharp steel-wall knock (left)
                Layer::Impact { start: 0.25, dur: 0.55, sub_start: 240.0, sub_end: 78.0, crack: 0.55, metal_hz: 315.0, body_noise_hz: 1600.0, drive: 0.35, amp: 0.72, pan: -0.35 },
                // 2nd heavy steel door / pipe slam (center-right)
                Layer::Impact { start: 1.75, dur: 0.75, sub_start: 190.0, sub_end: 58.0, crack: 0.75, metal_hz: 242.0, body_noise_hz: 1850.0, drive: 0.55, amp: 0.92, pan: 0.2 },
                // Dropped wrench / bolts rattling across corrugated steel floor
                Layer::MetalScatter { start: 3.15, dur: 1.1, count: 14, freq_lo: 820.0, freq_hi: 3400.0, decay_s: 0.32, bounces: 5, bright: 0.95, amp: 0.55, spread: 0.8 },
            ],
            chamber: ChamberKind::MetalContainer { wet: 0.76, ring: 0.92, size: 1.15 },
            drive: 0.25,
            width: 1.25,
        }),

        // 5. Rocket Engine: ignition boom -> roaring supersonic sub-bass + unmistakable shock-diamond crackle!
        "rocket-engine" => Some(Patch {
            name: "rocket-engine".into(),
            description: "Orbital rocket engine ignition & full-thrust burn: seismic sub-bass + supersonic shock-diamond crackle".into(),
            duration: 6.2,
            layers: vec![
                // Igniter spark & turbopump spool-up whine
                Layer::FmPlasma { start: 0.0, dur: 0.75, carrier_start: 160.0, carrier_end: 980.0, ratio: 1.5, index_start: 0.8, index_end: 2.2, fold: 0.25, filter_hz: 2200.0, q: 2.4, atk: 0.08, rel: 0.15, amp: 0.26, pan: 0.0 },
                // Main chamber ignition overpressure boom!
                Layer::Impact { start: 0.55, dur: 1.1, sub_start: 165.0, sub_end: 28.0, crack: 0.95, metal_hz: 0.0, body_noise_hz: 1100.0, drive: 1.1, amp: 0.95, pan: 0.0 },
                // Massive seismic sub-bass jet core (25-110 Hz)
                Layer::NoiseBed { start: 0.52, dur: 5.5, kind: NoiseKind::Brown, cutoff_start: 145.0, cutoff_end: 195.0, q: 1.25, mode: 0, chop_hz: 14.0, chop_depth: 0.18, atk: 0.25, rel: 1.1, amp: 1.15, pan: 0.0 },
                // Signature supersonic shock-diamond CRACKLE & roaring plume!
                Layer::NoiseBed { start: 0.56, dur: 5.4, kind: NoiseKind::SupersonicCrackle, cutoff_start: 2800.0, cutoff_end: 4200.0, q: 0.95, mode: 0, chop_hz: 0.0, chop_depth: 0.0, atk: 0.2, rel: 1.2, amp: 0.88, pan: 0.0 },
                // High-velocity shear layer tear (wide stereo)
                Layer::NoiseBed { start: 0.65, dur: 5.2, kind: NoiseKind::Pink, cutoff_start: 1600.0, cutoff_end: 3100.0, q: 0.8, mode: 1, chop_hz: 0.0, chop_depth: 0.0, atk: 0.35, rel: 1.1, amp: 0.55, pan: 0.0 },
                // Combustion acoustic sub-harmonic rumble (34 Hz)
                Layer::Hum { start: 0.55, dur: 5.3, freq: 34.0, harmonics: 4, buzz: 0.65, wobble_hz: 2.3, wobble_depth: 0.04, amp: 0.45, pan: 0.0 },
            ],
            chamber: ChamberKind::OutdoorTail { wet: 0.44, distance: 1.35 },
            drive: 0.65,
            width: 1.3,
        }),

        // 6. Heavy Machinery & Factory Floor: stamping presses, pneumatic exhaust hiss, grinding gears & metal clanks!
        "heavy-factory" => Some(Patch {
            name: "heavy-factory".into(),
            description: "Heavy industrial factory floor: hydraulic stamping presses, grinding gears, pneumatic hisses & steel hall".into(),
            duration: 6.0,
            layers: vec![
                // Deep 50 Hz heavy plant electrical & motor floor
                Layer::Hum { start: 0.0, dur: 6.0, freq: 50.0, harmonics: 8, buzz: 0.65, wobble_hz: 0.7, wobble_depth: 0.012, amp: 0.34, pan: -0.2 },
                // Continuous conveyor & furnace roar
                Layer::NoiseBed { start: 0.0, dur: 6.0, kind: NoiseKind::Brown, cutoff_start: 420.0, cutoff_end: 480.0, q: 1.1, mode: 0, chop_hz: 7.5, chop_depth: 0.22, atk: 0.2, rel: 0.4, amp: 0.42, pan: 0.15 },
                // Grinding heavy gear-tooth FM bed (rhythmic churn)
                Layer::FmPlasma { start: 0.0, dur: 6.0, carrier_start: 92.0, carrier_end: 96.0, ratio: 3.14, index_start: 2.8, index_end: 3.6, fold: 0.55, filter_hz: 950.0, q: 2.6, atk: 0.2, rel: 0.35, amp: 0.24, pan: 0.35 },
                // Hydraulic stamping press SLAM #1 + pneumatic air release hiss
                Layer::Impact { start: 0.35, dur: 0.85, sub_start: 155.0, sub_end: 32.0, crack: 0.65, metal_hz: 195.0, body_noise_hz: 1100.0, drive: 0.85, amp: 0.95, pan: -0.25 },
                Layer::NoiseBed { start: 0.95, dur: 0.55, kind: NoiseKind::White, cutoff_start: 4200.0, cutoff_end: 1800.0, q: 1.8, mode: 1, chop_hz: 0.0, chop_depth: 0.0, atk: 0.015, rel: 0.38, amp: 0.36, pan: -0.2 },
                // Hydraulic stamping press SLAM #2 + pneumatic hiss
                Layer::Impact { start: 2.15, dur: 0.85, sub_start: 152.0, sub_end: 30.0, crack: 0.7, metal_hz: 198.0, body_noise_hz: 1150.0, drive: 0.9, amp: 0.98, pan: -0.25 },
                Layer::NoiseBed { start: 2.75, dur: 0.55, kind: NoiseKind::White, cutoff_start: 4400.0, cutoff_end: 1900.0, q: 1.8, mode: 1, chop_hz: 0.0, chop_depth: 0.0, atk: 0.015, rel: 0.38, amp: 0.38, pan: -0.2 },
                // Hydraulic stamping press SLAM #3 + pneumatic hiss
                Layer::Impact { start: 3.95, dur: 0.85, sub_start: 158.0, sub_end: 31.0, crack: 0.72, metal_hz: 192.0, body_noise_hz: 1120.0, drive: 0.9, amp: 0.98, pan: -0.25 },
                Layer::NoiseBed { start: 4.55, dur: 0.55, kind: NoiseKind::White, cutoff_start: 4100.0, cutoff_end: 1700.0, q: 1.8, mode: 1, chop_hz: 0.0, chop_depth: 0.0, atk: 0.015, rel: 0.38, amp: 0.36, pan: -0.2 },
                // Overhead crane / metal parts clattering on assembly chute
                Layer::MetalScatter { start: 1.35, dur: 3.4, count: 16, freq_lo: 680.0, freq_hi: 2900.0, decay_s: 0.22, bounces: 3, bright: 0.88, amp: 0.38, spread: 0.85 },
                // Metal winch groan
                Layer::StickSlip { start: 3.05, dur: 0.75, freq_start: 130.0, freq_end: 175.0, grit: 0.6, body_hz: 210.0, amp: 0.34, pan: 0.45 },
            ],
            chamber: ChamberKind::IndustrialHall { wet: 0.52, rt60: 2.2 },
            drive: 0.45,
            width: 1.25,
        }),

        // 7. Guns: 3-shot heavy rifle cadence (supersonic crack + chest-punch thump + bolt clack + bouncing brass shells + rolling outdoor tail)
        "gunshots" => Some(Patch {
            name: "gunshots".into(),
            description: "Heavy rifle 3-shot burst: supersonic N-wave crack, punchy sub-thump, bolt clack, spinning brass shells & outdoor tail".into(),
            duration: 5.0,
            layers: vec![
                // Shot 1 (t=0.20s)
                Layer::Impact { start: 0.20, dur: 0.55, sub_start: 260.0, sub_end: 38.0, crack: 1.45, metal_hz: 1450.0, body_noise_hz: 3600.0, drive: 1.35, amp: 1.15, pan: -0.05 },
                Layer::MetalScatter { start: 0.62, dur: 0.12, count: 2, freq_lo: 4800.0, freq_hi: 7200.0, decay_s: 0.16, bounces: 5, bright: 1.0, amp: 0.36, spread: 0.55 },
                // Shot 2 (t=0.58s — rapid double-tap!)
                Layer::Impact { start: 0.58, dur: 0.55, sub_start: 255.0, sub_end: 36.0, crack: 1.5, metal_hz: 1520.0, body_noise_hz: 3800.0, drive: 1.4, amp: 1.18, pan: 0.04 },
                Layer::MetalScatter { start: 1.02, dur: 0.14, count: 2, freq_lo: 5000.0, freq_hi: 7500.0, decay_s: 0.16, bounces: 5, bright: 1.0, amp: 0.36, spread: 0.6 },
                // Mechanical bolt-cycle rack clack (t=1.65s)
                Layer::Impact { start: 1.65, dur: 0.09, sub_start: 420.0, sub_end: 180.0, crack: 0.3, metal_hz: 1850.0, body_noise_hz: 2400.0, drive: 0.35, amp: 0.38, pan: 0.1 },
                Layer::Impact { start: 1.77, dur: 0.10, sub_start: 480.0, sub_end: 210.0, crack: 0.35, metal_hz: 2150.0, body_noise_hz: 2600.0, drive: 0.4, amp: 0.42, pan: 0.1 },
                // Shot 3: Heavy caliber / anti-materiel boom! (t=2.25s)
                Layer::Impact { start: 2.25, dur: 0.95, sub_start: 220.0, sub_end: 27.0, crack: 1.65, metal_hz: 1120.0, body_noise_hz: 3200.0, drive: 1.6, amp: 1.35, pan: 0.0 },
                Layer::NoiseBed { start: 2.26, dur: 0.9, kind: NoiseKind::SupersonicCrackle, cutoff_start: 4200.0, cutoff_end: 620.0, q: 0.9, mode: 0, chop_hz: 0.0, chop_depth: 0.0, atk: 0.002, rel: 0.75, amp: 0.65, pan: 0.0 },
                Layer::MetalScatter { start: 2.82, dur: 0.2, count: 2, freq_lo: 3600.0, freq_hi: 5800.0, decay_s: 0.22, bounces: 6, bright: 1.0, amp: 0.44, spread: 0.65 },
            ],
            chamber: ChamberKind::OutdoorTail { wet: 0.56, distance: 1.25 },
            drive: 0.55,
            width: 1.2,
        }),

        // 8. Heavy Sci-Fi Weapon (Railgun / Plasma Cannon): capacitor charge whine -> silence gap -> seismic sub-drop + tearing FM plasma blast + ionizing arcs + steam vent!
        "scifi-weapon" => Some(Patch {
            name: "scifi-weapon".into(),
            description: "Heavy sci-fi railgun/plasma cannon: capacitor charge whine, micro-silence, seismic sub-drop, FM plasma blast & cooling vent".into(),
            duration: 5.5,
            layers: vec![
                // Phase 1 (0.0..1.35s): High-voltage magnetic capacitor spool-up whine
                Layer::FmPlasma { start: 0.0, dur: 1.35, carrier_start: 140.0, carrier_end: 2150.0, ratio: 1.5, index_start: 0.6, index_end: 4.5, fold: 0.35, filter_hz: 4500.0, q: 3.5, atk: 0.15, rel: 0.03, amp: 0.55, pan: 0.0 },
                // Low magnetic core hum building
                Layer::Hum { start: 0.0, dur: 1.35, freq: 65.0, harmonics: 6, buzz: 0.8, wobble_hz: 6.0, wobble_depth: 0.03, amp: 0.32, pan: 0.0 },
                // Rising electrical arc crackles during charge
                Layer::GrainCloud { start: 0.45, dur: 0.9, count: 38, grain_ms: 22.0, freq_lo: 1800.0, freq_hi: 6400.0, pitched: false, rise: 1.8, amp: 0.36, spread: 0.85 },
                // 70ms dramatic silence gap (1.35..1.42s) for maximum cinema impact!
                // Phase 2 (1.42s): SEISMIC SUB-DROP + RAILGUN MAGNETIC SNAP!
                Layer::Impact { start: 1.42, dur: 1.6, sub_start: 340.0, sub_end: 24.0, crack: 1.5, metal_hz: 620.0, body_noise_hz: 2600.0, drive: 1.4, amp: 1.25, pan: 0.0 },
                // Tearing wavefolded FM plasma beam discharge (falling downward pitch)
                Layer::FmPlasma { start: 1.42, dur: 1.55, carrier_start: 920.0, carrier_end: 46.0, ratio: 2.718, index_start: 9.0, index_end: 1.2, fold: 0.95, filter_hz: 5200.0, q: 2.8, atk: 0.004, rel: 0.65, amp: 0.88, pan: 0.0 },
                // Superheated plasma shock crackle
                Layer::NoiseBed { start: 1.43, dur: 1.7, kind: NoiseKind::SupersonicCrackle, cutoff_start: 6200.0, cutoff_end: 900.0, q: 1.4, mode: 0, chop_hz: 38.0, chop_depth: 0.25, atk: 0.005, rel: 1.1, amp: 0.72, pan: 0.0 },
                // Phase 3 (2.45..4.6s): Pressurized coolant steam vent + cooling metal tick-tick-tick!
                Layer::NoiseBed { start: 2.55, dur: 1.7, kind: NoiseKind::White, cutoff_start: 5600.0, cutoff_end: 2200.0, q: 2.2, mode: 1, chop_hz: 0.0, chop_depth: 0.0, atk: 0.04, rel: 1.1, amp: 0.34, pan: 0.22 },
                Layer::MetalScatter { start: 2.8, dur: 1.6, count: 10, freq_lo: 2200.0, freq_hi: 5600.0, decay_s: 0.14, bounces: 2, bright: 1.0, amp: 0.24, spread: 0.75 },
            ],
            chamber: ChamberKind::IndustrialHall { wet: 0.42, rt60: 1.9 },
            drive: 0.55,
            width: 1.35,
        }),

        // 9. Magic (Dark-Fantasy Arcane Cast): ethereal breath swell -> crystalline FM chimes -> warm fifth harmonic bloom & cathedral shimmer!
        "magic" => Some(Patch {
            name: "magic".into(),
            description: "Dark-fantasy arcane spell cast: ethereal wind swell, crystalline FM chime cascade, warm fifth bloom & cathedral shimmer".into(),
            duration: 6.0,
            layers: vec![
                // Gathering arcane wind swell (rising resonant bandpass)
                Layer::NoiseBed { start: 0.0, dur: 1.55, kind: NoiseKind::Pink, cutoff_start: 280.0, cutoff_end: 3400.0, q: 3.4, mode: 1, chop_hz: 0.0, chop_depth: 0.0, atk: 1.15, rel: 0.35, amp: 0.52, pan: 0.0 },
                // Rising granular stardust shimmer before cast peak
                Layer::GrainCloud { start: 0.25, dur: 1.65, count: 65, grain_ms: 95.0, freq_lo: 523.25, freq_hi: 2093.0, pitched: true, rise: 1.65, amp: 0.46, spread: 0.95 },
                // Cast release pulse (soft warm low-end arcane bloom at t=1.45s)
                Layer::Impact { start: 1.45, dur: 0.95, sub_start: 165.0, sub_end: 55.0, crack: 0.18, metal_hz: 0.0, body_noise_hz: 1200.0, drive: 0.25, amp: 0.62, pan: 0.0 },
                // Dark-fantasy resonant D-minor / ninth harmonic bloom (D2 + A2 + F4 + E5 crystalline FM bells)
                Layer::FmPlasma { start: 1.42, dur: 3.8, carrier_start: 146.83, carrier_end: 146.83, ratio: 2.0, index_start: 2.2, index_end: 0.3, fold: 0.08, filter_hz: 2400.0, q: 1.4, atk: 0.04, rel: 2.4, amp: 0.48, pan: -0.25 },
                Layer::FmPlasma { start: 1.46, dur: 3.6, carrier_start: 220.0, carrier_end: 220.0, ratio: 3.0, index_start: 1.8, index_end: 0.25, fold: 0.05, filter_hz: 3200.0, q: 1.4, atk: 0.06, rel: 2.3, amp: 0.40, pan: 0.25 },
                Layer::FmPlasma { start: 1.52, dur: 3.0, carrier_start: 587.33, carrier_end: 587.33, ratio: 3.5, index_start: 3.2, index_end: 0.2, fold: 0.0, filter_hz: 5800.0, q: 1.2, atk: 0.015, rel: 2.1, amp: 0.34, pan: -0.45 },
                Layer::FmPlasma { start: 1.68, dur: 2.8, carrier_start: 659.25, carrier_end: 659.25, ratio: 2.5, index_start: 2.6, index_end: 0.15, fold: 0.0, filter_hz: 6200.0, q: 1.2, atk: 0.015, rel: 2.0, amp: 0.30, pan: 0.48 },
                Layer::FmPlasma { start: 1.86, dur: 2.6, carrier_start: 880.0, carrier_end: 880.0, ratio: 2.0, index_start: 2.0, index_end: 0.1, fold: 0.0, filter_hz: 6800.0, q: 1.2, atk: 0.015, rel: 1.9, amp: 0.26, pan: -0.15 },
                // Floating crystal stardust tail
                Layer::GrainCloud { start: 1.55, dur: 3.2, count: 95, grain_ms: 135.0, freq_lo: 880.0, freq_hi: 3520.0, pitched: true, rise: 1.15, amp: 0.42, spread: 1.0 },
            ],
            chamber: ChamberKind::CathedralShimmer { wet: 0.62, rt60: 3.4, shimmer: 0.78 },
            drive: 0.12,
            width: 1.45,
        }),

        _ => None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn all_nine_presets_render_clean_non_silent_finite_stereo() {
        for &name in PRESET_NAMES {
            let p = preset(name).expect("preset exists");
            let buf = render_patch(&p, 24000, 1337);
            assert_eq!(buf.left.len(), buf.right.len());
            assert!(buf.left.len() >= 24000, "{name} too short");
            assert!(buf.left.iter().all(|x| x.is_finite() && x.abs() <= 1.0), "{name} left non-finite/clipped");
            assert!(buf.right.iter().all(|x| x.is_finite() && x.abs() <= 1.0), "{name} right non-finite/clipped");
            assert!(buf.stats.peak_db > -6.0 && buf.stats.peak_db <= 0.0, "{name} bad peak {:?}", buf.stats);
            assert!(buf.stats.rms_db > -40.0, "{name} too quiet {:?}", buf.stats);
            let wav = encode_wav_16bit(&buf);
            assert_eq!(&wav[0..4], b"RIFF");
            assert_eq!(&wav[8..12], b"WAVE");
        }
    }

    #[test]
    fn custom_patch_dsl_parses_and_renders() {
        let dsl = r#"
            # Custom test patch: industrial fan + metal sparks
            name custom-test
            duration 1.2
            master drive=0.3 width=1.2
            chamber metal wet=0.5 ring=0.7 size=1.0
            hum start=0 dur=1.2 freq=60 harmonics=6 buzz=0.5 amp=0.4
            noise start=0 dur=1.2 kind=pink cutoff=900 chop_hz=24 chop_depth=0.3 amp=0.35
            metal start=0.2 dur=0.7 count=8 freq_lo=1000 freq_hi=4000 decay=0.18 bounces=3 amp=0.4
        "#;
        let p = parse_patch(dsl).expect("parse ok");
        let buf = render_patch(&p, 24000, 42);
        assert!(buf.stats.rms_db > -30.0 && buf.stats.peak_db <= 0.0);
    }
}
