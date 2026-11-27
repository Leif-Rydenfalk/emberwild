//! Synced from repo:aetherplant/crates/aetherplant-dsp/src/lib.rs (9bc4989); exports live in lib.rs.
//! Aetherplant Universal Procedural DSP Engine (Rust -> wasm32, zero dependencies).
//! Synthesizes ANY sound in real time:
//!  - Warm Felt Grand Piano, Symphonic Strings, Celestial Choir, Harps, Brass, Flutes, Sub/Neuro/Acid Bass
//!  - Procedural Drums & Orchestral Percussion (Kick, 808, Snare, Rim, Hi-Hat, Timpani, Anvil)
//!  - Bio-Acoustic Dual-Membrane Bird Syrinx (14+ species)
//!  - Universal Parametric Game SFX & Foley (12 physical/magic engines)
//!  - GRAND Cathedral & Endless Cosmic Space Convolution Reverb IRs (up to 12s diffused silk + shimmer)

use core::f32::consts::PI;

const TAU: f32 = 2.0 * PI;

#[derive(Clone, Copy)]
struct Rng(u32);
impl Rng {
    #[inline] fn new(seed: u32) -> Self { Self(if seed == 0 { 0x9E37_79B9 } else { seed }) }
    #[inline] fn next_u32(&mut self) -> u32 {
        let mut x = self.0;
        x ^= x << 13; x ^= x >> 17; x ^= x << 5;
        self.0 = x; x
    }
    #[inline] fn f32(&mut self) -> f32 { (self.next_u32() as f32) * (1.0 / 4294967295.0) }
    #[inline] fn signed(&mut self) -> f32 { self.f32() * 2.0 - 1.0 }
}

#[inline] fn clamp(x: f32, a: f32, b: f32) -> f32 { if x < a { a } else if x > b { b } else { x } }
#[inline] fn fast_tanh(x: f32) -> f32 {
    let x = clamp(x, -4.5, 4.5);
    let x2 = x * x;
    x * (27.0 + x2) / (27.0 + 9.0 * x2)
}
#[inline] fn wavefold(x: f32, drive: f32) -> f32 {
    let g = 1.0 + drive * 9.0;
    (x * g).sin() * 0.8 + fast_tanh(x * g * 0.5) * 0.25
}

#[derive(Clone, Copy, Default)]
struct Svf { low: f32, band: f32 }
impl Svf {
    #[inline]
    fn process(&mut self, input: f32, cutoff: f32, q: f32, sr: f32, mode: u32) -> f32 {
        let f = clamp(2.0 * (PI * clamp(cutoff, 25.0, sr * 0.42) / sr).sin(), 0.001, 0.92);
        let damp = clamp(1.0 / clamp(q, 0.4, 18.0), 0.05, 2.0);
        let high = input - self.low - damp * self.band;
        self.band = clamp(self.band + f * high, -4.0, 4.0);
        self.low = clamp(self.low + f * self.band, -4.0, 4.0);
        match mode { 1 => self.band, 2 => high, 3 => self.low + high, _ => self.low }
    }
}

/// 10 procedural wavetables (0..9)
#[inline]
fn eval_wavetable(table: u32, p: f32) -> f32 {
    let ph = p * TAU;
    match table {
        0 => ph.sin(), // Pure Sine
        1 => { // Warm Analog Saw
            let mut s = 0.0f32;
            for k in 1..=8 { let kf = k as f32; s += (ph * kf).sin() / kf; }
            s * 0.62
        }
        2 => { // Hollow Woodwind / Clarinet
            let mut s = 0.0f32;
            for k in [1.0f32, 3.0, 5.0, 7.0] { s += (ph * k).sin() / (k * k.powf(0.25)); }
            s * 0.78
        }
        3 => { // Glass Crystal
            ph.sin() * 0.58 + (ph * 2.0).sin() * 0.26 + (ph * 3.0).sin() * 0.14 + (ph * 5.0).sin() * 0.14 + (ph * 7.0).sin() * 0.06
        }
        4 => { // Warm Vocal Formant
            ph.sin() * 0.54 + (ph * 2.0).sin() * 0.38 + (ph * 3.0).sin() * 0.28 + (ph * 4.0).sin() * 0.14 + (ph * 6.0).sin() * 0.15
        }
        5 => { // Celestial Choir Halo
            ph.sin() * 0.56 + (ph * 2.0).sin() * 0.34 + (ph * 3.0).sin() * 0.20 + (ph * 4.0).sin() * 0.14 + (ph * 6.0).sin() * 0.10
        }
        6 => { // Bowed Symphonic Strings (silky orchestral warmth)
            let mut s = 0.0f32;
            for k in 1..=9 {
                let kf = k as f32;
                let w = if k % 2 == 0 { 0.72 } else { 1.0 };
                s += (ph * kf + kf * 0.31).sin() * w / kf.powf(1.05);
            }
            s * 0.56
        }
        7 => { // Ember Brass / French Horn
            ph.sin() * 0.46 + (ph * 2.0).sin() * 0.40 + (ph * 3.0).sin() * 0.32 + (ph * 4.0).sin() * 0.22 + (ph * 5.0).sin() * 0.14
        }
        8 => { // Warm Felt Piano / Rhodes Body
            ph.sin() * 0.68 + (ph * 2.0).sin() * 0.26 + (ph * 3.0).sin() * 0.11 + (ph * 4.0).sin() * 0.045
        }
        _ => { // Neuro / Acid Reese
            let mut s = 0.0f32;
            for k in 1..=10 { let kf = k as f32; s += (ph * kf).sin() / kf.powf(0.75); }
            fast_tanh(s * 0.72)
        }
    }
}

pub struct SynthEngine {
    pub params: [f32; 64],
    pub left: Vec<f32>,
    pub right: Vec<f32>,
}

impl SynthEngine {
    pub fn new() -> Self {
        let mut params = [0.0f32; 64];
        for i in 0..16 { params[32 + i] = 1.0 / ((i + 1) as f32); }
        Self { params, left: Vec::new(), right: Vec::new() }
    }
    fn ensure_len(&mut self, n: usize) {
        if self.left.len() < n { self.left.resize(n, 0.0); }
        if self.right.len() < n { self.right.resize(n, 0.0); }
        for i in 0..n { self.left[i] = 0.0; self.right[i] = 0.0; }
    }

    pub fn render_voice(&mut self, sr: f32, freq: f32, dur: f32, vel: f32, seed: u32) -> usize {
        let sr = clamp(sr, 4000.0, 96000.0);
        let p = self.params;
        let atk = clamp(p[20], 0.002, 4.0);
        let dec = clamp(p[21], 0.02, 7.0);
        let sus = clamp(p[22], 0.0, 1.0);
        let rel = clamp(p[23], 0.03, 8.0);
        let note_dur = clamp(dur, 0.05, 16.0);
        let total_dur = clamp(note_dur + rel, 0.08, 18.0);
        let n = (total_dur * sr) as usize;
        self.ensure_len(n);

        let harm_level = clamp(p[0], 0.0, 1.0);
        let harm_tilt = clamp(p[1], -1.0, 1.0);
        let wt_level = clamp(p[2], 0.0, 1.0);
        let wt_a = (p[3] as u32).min(9);
        let wt_b = (p[4] as u32).min(9);
        let wt_morph_base = clamp(p[5], 0.0, 1.0);
        let uni = (p[6].round() as usize).clamp(1, 5);
        let detune_cents = clamp(p[7], 0.0, 50.0);
        let fm_depth = clamp(p[8], 0.0, 2000.0);
        let fm_ratio = clamp(p[9], 0.25, 12.0);
        let fm_decay = clamp(p[10], 0.02, 4.0);
        let sub_level = clamp(p[11], 0.0, 1.0);
        let noise_level = clamp(p[12], 0.0, 0.5);
        let piano_hammer = clamp(p[13], 0.0, 1.0);
        let shimmer_amt = clamp(p[14], 0.0, 1.0);
        let drive = clamp(p[15], 0.0, 1.0);
        let filter_mode = (p[16] as u32).min(3);
        let cutoff_base = clamp(p[17], 60.0, 18000.0);
        let reso = clamp(p[18], 0.45, 14.0);
        let filter_env_amt = clamp(p[19], -6000.0, 10000.0);
        let lfo1_rate = clamp(p[24], 0.05, 16.0);
        let lfo1_cut = clamp(p[25], -1.0, 1.0);
        let lfo1_vib = clamp(p[26], 0.0, 1.0);
        let lfo2_rate = clamp(p[27], 0.05, 12.0);
        let lfo2_morph = clamp(p[28], -1.0, 1.0);
        let stereo_width = clamp(p[29], 0.0, 1.0);
        let dist_mode = p[30] as u32;
        let harm_oct = clamp(p[31], -2.0, 2.0).round();
        let oct_mult = 2.0f32.powf(harm_oct);

        let mut h_weights = [0.0f32; 16];
        let mut h_sum = 0.0f32;
        for k in 0..16 {
            let w = clamp(p[32 + k], 0.0, 1.0) * ((k + 1) as f32).powf(harm_tilt * 0.72);
            h_weights[k] = w;
            h_sum += w;
        }
        let h_norm = if h_sum > 0.001 { 1.0 / h_sum.sqrt() } else { 0.0 };

        let mut rng = Rng::new(seed);
        let mut phases = [0.0f32; 5];
        let mut detune_mults = [1.0f32; 5];
        let mut pans_l = [0.707f32; 5];
        let mut pans_r = [0.707f32; 5];
        for u in 0..uni {
            phases[u] = rng.f32() * 0.08;
            let norm = if uni == 1 { 0.0 } else { (u as f32 / (uni - 1) as f32) * 2.0 - 1.0 };
            detune_mults[u] = 2.0f32.powf((norm * detune_cents) / 1200.0);
            let pan = norm * 0.72 * stereo_width;
            let angle = (pan + 1.0) * 0.25 * PI;
            pans_l[u] = angle.cos();
            pans_r[u] = angle.sin();
        }

        let mut fm_phase = 0.0f32;
        let mut sub_phase = 0.0f32;
        let mut shim_oct = 0.0f32;
        let mut shim_5th = 0.0f32;
        let mut svf_l = Svf::default();
        let mut svf_r = Svf::default();
        let mut hammer_lp = 0.0f32;
        let inv_sr = 1.0 / sr;
        let uni_gain = 1.0 / (uni as f32).sqrt();
        let vel = clamp(vel, 0.05, 1.0);

        for i in 0..n {
            let t = i as f32 * inv_sr;

            // Smooth cosine-curved attack + exponential decay/release (zero clicks)
            let env = if t < note_dur {
                if t < atk {
                    0.5 - 0.5 * (PI * (t / atk)).cos()
                } else if t < atk + dec {
                    let u = (t - atk) / dec;
                    1.0 + (sus - 1.0) * (1.0 - (-3.2 * u).exp()) / (1.0 - (-3.2f32).exp())
                } else {
                    sus
                }
            } else {
                let tr = t - note_dur;
                let end_lvl = if note_dur < atk {
                    0.5 - 0.5 * (PI * (note_dur / atk)).cos()
                } else if note_dur < atk + dec {
                    let u = (note_dur - atk) / dec;
                    1.0 + (sus - 1.0) * (1.0 - (-3.2 * u).exp()) / (1.0 - (-3.2f32).exp())
                } else {
                    sus
                };
                end_lvl * (-4.2 * tr / rel).exp()
            };

            if env < 0.00004 && t > atk { continue; }

            let lfo1 = (TAU * lfo1_rate * t).sin();
            let lfo2 = (TAU * lfo2_rate * t).sin();
            let vib_mult = 2.0f32.powf((lfo1 * lfo1_vib * 24.0) / 1200.0);
            let f_inst = freq * oct_mult * vib_mult;

            fm_phase = (fm_phase + f_inst * fm_ratio * inv_sr) % 1.0;
            let fm_mod = (fm_phase * TAU).sin() * fm_depth * vel * (-t / fm_decay).exp();
            let morph = clamp(wt_morph_base + lfo2 * lfo2_morph * 0.45, 0.0, 1.0);

            let mut sl = 0.0f32;
            let mut sr_acc = 0.0f32;

            for u in 0..uni {
                let fu = (f_inst * detune_mults[u] + fm_mod).max(16.0);
                phases[u] = (phases[u] + fu * inv_sr).rem_euclid(1.0);
                let ph = phases[u];
                let mut sample = 0.0f32;

                if harm_level > 0.005 && h_norm > 0.0 {
                    let mut h_acc = 0.0f32;
                    let base_rad = ph * TAU;
                    let inharm = piano_hammer * 0.00024;
                    for k in 0..16 {
                        let w = h_weights[k];
                        if w > 0.002 {
                            let kf = (k + 1) as f32;
                            if fu * kf < sr * 0.45 {
                                // Natural felt-piano upper-harmonic decay (warm woody bloom!)
                                let damp = if piano_hammer > 0.05 {
                                    (-t * (0.18 + (kf - 1.0) * 0.48 * piano_hammer)).exp()
                                } else {
                                    1.0
                                };
                                let stretch = 1.0 + inharm * kf * kf;
                                h_acc += (base_rad * kf * stretch).sin() * w * damp;
                            }
                        }
                    }
                    sample += h_acc * h_norm * harm_level;
                }

                if wt_level > 0.005 {
                    let wa = eval_wavetable(wt_a, ph);
                    let wb = eval_wavetable(wt_b, ph);
                    sample += (wa * (1.0 - morph) + wb * morph) * wt_level;
                }

                sample *= uni_gain;
                sl += sample * pans_l[u];
                sr_acc += sample * pans_r[u];
            }

            // Warm Felt Piano Hammer Thump (soft low-passed felt impact, zero harsh click)
            if piano_hammer > 0.02 && t < 0.06 {
                let raw_n = rng.signed();
                hammer_lp = hammer_lp * 0.86 + raw_n * 0.14; // warm woody felt
                let felt = hammer_lp * (-t * 75.0).exp() * piano_hammer * 0.32 * vel;
                let body = (TAU * (freq * 2.0) * t).sin() * (-t * 48.0).exp() * piano_hammer * 0.10 * vel;
                sl += felt + body;
                sr_acc += felt * 0.92 + body;
            }

            if sub_level > 0.005 {
                sub_phase = (sub_phase + (freq * 0.5) * inv_sr) % 1.0;
                let sub = (sub_phase * TAU).sin() * sub_level * 0.52;
                sl += sub; sr_acc += sub;
            }

            // Heavenly Angelic Shimmer Halo (slow bloom, warm octave + twelfth)
            if shimmer_amt > 0.005 {
                let swell = (1.0 - (-t * 1.1).exp()) * shimmer_amt;
                shim_oct = (shim_oct + freq * 2.0015 * inv_sr) % 1.0;
                shim_5th = (shim_5th + freq * 2.9985 * inv_sr) % 1.0;
                let sh_l = (shim_oct * TAU).sin() * 0.16 + (shim_5th * TAU).sin() * 0.09;
                let sh_r = (shim_oct * TAU + 1.2).sin() * 0.16 + (shim_5th * TAU + 0.8).sin() * 0.09;
                sl += sh_l * swell;
                sr_acc += sh_r * swell;
            }

            if noise_level > 0.002 {
                sl += rng.signed() * noise_level * 0.18;
                sr_acc += rng.signed() * noise_level * 0.18;
            }

            // Filter
            let f_env = (-t / (dec * 0.75 + 0.06)).exp();
            let cut = clamp(cutoff_base + filter_env_amt * f_env * vel + lfo1 * lfo1_cut * 2200.0, 50.0, sr * 0.42);
            sl = svf_l.process(sl, cut, reso, sr, filter_mode);
            sr_acc = svf_r.process(sr_acc, cut, reso, sr, filter_mode);

            if drive > 0.02 {
                if dist_mode == 1 {
                    sl = sl * (1.0 - drive * 0.5) + wavefold(sl, drive) * drive * 0.65;
                    sr_acc = sr_acc * (1.0 - drive * 0.5) + wavefold(sr_acc, drive) * drive * 0.65;
                } else {
                    let g = 1.0 + drive * 3.0;
                    sl = fast_tanh(sl * g) / fast_tanh(g);
                    sr_acc = fast_tanh(sr_acc * g) / fast_tanh(g);
                }
            }

            let amp = env * vel * 0.44;
            self.left[i] = fast_tanh(sl * amp);
            self.right[i] = fast_tanh(sr_acc * amp);
        }
        n
    }

    /// Universal Procedural Drum & Percussion Synth
    /// kind: 0=Warm Kick/808, 1=Hard Kick, 2=Warm Snare, 3=Wood Rim, 4=Closed Hat, 5=Open Hat, 6=Timpani, 7=Anvil/Bell
    pub fn render_drum(&mut self, sr: f32, kind: u32, pitch: f32, dur: f32, punch: f32, seed: u32) -> usize {
        let sr = clamp(sr, 4000.0, 96000.0);
        let dur = clamp(dur, 0.05, 3.0);
        let n = (dur * sr) as usize;
        self.ensure_len(n);
        let mut rng = Rng::new(seed);
        let inv_sr = 1.0 / sr;
        let mut svf = Svf::default();
        let mut ph = 0.0f32;
        for i in 0..n {
            let t = i as f32 * inv_sr;
            let s = match kind {
                0 | 1 => { // Sub Kick / Hard Kick
                    let f0 = if kind == 1 { 190.0 } else { 135.0 } * pitch;
                    let f = 42.0 * pitch + (f0 - 42.0 * pitch) * (-t * (24.0 + punch * 14.0)).exp();
                    ph = (ph + f * inv_sr) % 1.0;
                    let body = (ph * TAU).sin() * (-t * (4.5 - punch * 1.5)).exp();
                    let click = rng.signed() * (-t * 140.0).exp() * 0.25 * punch;
                    let raw = (body + click) * (if kind == 1 { 2.8 } else { 1.25 });
                    fast_tanh(raw) * 0.85
                }
                2 => { // Snare
                    let f = 195.0 * pitch * (1.0 + 0.4 * (-t * 32.0).exp());
                    let body = (TAU * f * t).sin() * (-t * 16.0).exp() * 0.45;
                    let wires = svf.process(rng.signed(), 2200.0 * pitch, 1.1, sr, 1) * (-t * 11.0).exp() * 0.72;
                    fast_tanh(body + wires) * 0.8
                }
                3 => { // Rim / Woodblock
                    let f = 540.0 * pitch;
                    ((TAU * f * t).sin() * 0.6 + (TAU * f * 1.58 * t).sin() * 0.35) * (-t * 34.0).exp() * 0.75
                }
                4 | 5 => { // Closed / Open Hi-Hat
                    let dec = if kind == 5 { 4.8 } else { 26.0 };
                    svf.process(rng.signed(), 7800.0 * pitch, 1.2, sr, 2) * (-t * dec).exp() * 0.45
                }
                6 => { // Orchestral Timpani
                    let f = 78.0 * pitch * (1.0 + 0.16 * (-t * 12.0).exp());
                    ((TAU * f * t).sin() * 0.72 + (TAU * f * 1.5 * t).sin() * 0.24 + (TAU * f * 1.99 * t).sin() * 0.12)
                        * (-t * 2.2).exp() * 0.82
                }
                _ => { // Anvil / Bell
                    let f = 460.0 * pitch;
                    ((TAU * f * t).sin() * 0.45 + (TAU * f * 1.5 * t).sin() * 0.32 + (TAU * f * 2.52 * t).sin() * 0.22)
                        * (-t * 2.4).exp() * 0.75
                }
            };
            let out = fast_tanh(s);
            self.left[i] = out;
            self.right[i] = out;
        }
        n
    }

    #[allow(clippy::too_many_arguments)]
    pub fn render_bird(
        &mut self, sr: f32, base_freq: f32, sweep_ratio: f32, contour: u32,
        trill_rate: f32, trill_depth: f32, syllables: u32, spacing: f32,
        syl_dur: f32, brightness: f32, breath: f32, seed: u32,
    ) -> usize {
        let sr = clamp(sr, 4000.0, 96000.0);
        let syls = syllables.clamp(1, 16) as usize;
        let spacing = clamp(spacing, 0.03, 0.9);
        let syl_dur = clamp(syl_dur, 0.02, 0.85);
        let total_dur = clamp((syls as f32) * spacing + syl_dur + 0.14, 0.12, 6.0);
        let n = (total_dur * sr) as usize;
        self.ensure_len(n);

        let mut rng = Rng::new(seed);
        let inv_sr = 1.0 / sr;
        let mut svf_l = Svf::default();
        let mut svf_r = Svf::default();

        for s in 0..syls {
            let t_start = s as f32 * spacing * (0.92 + rng.f32() * 0.16);
            let dur = syl_dur * (0.88 + rng.f32() * 0.24);
            let start_i = (t_start * sr) as usize;
            let len_i = (dur * sr) as usize;
            if start_i >= n { break; }
            let end_i = (start_i + len_i).min(n);

            let pitch_step = match contour {
                6 => 1.0 - (s as f32) * 0.065,
                4 => 0.92 + rng.f32() * 0.22,
                5 => if s % 2 == 0 { 1.0 } else { 1.18 },
                _ => 0.96 + rng.f32() * 0.09,
            };
            let f0 = clamp(base_freq * pitch_step, 260.0, 8200.0);
            let pan = clamp(rng.signed() * 0.35, -0.7, 0.7);
            let angle = (pan + 1.0) * 0.25 * PI;
            let (pl, pr) = (angle.cos(), angle.sin());
            let (mut ph1, mut ph2) = (0.0f32, 0.0f32);

            for i in start_i..end_i {
                let u = (i - start_i) as f32 / (len_i.max(1) as f32);
                let t_loc = (i - start_i) as f32 * inv_sr;
                let mult = match contour {
                    0 => 1.0 + (sweep_ratio - 1.0) * u.powf(0.8),
                    1 => sweep_ratio - (sweep_ratio - 1.0) * u.powf(0.75),
                    2 => 1.0 + (sweep_ratio - 1.0) * (u * PI).sin(),
                    3 => sweep_ratio - (sweep_ratio - 1.0) * (u * PI).sin(),
                    4 => 1.0 + (sweep_ratio - 1.0) * 0.5 * (1.0 + (u * TAU * 2.0).sin()),
                    5 => 1.0 + (sweep_ratio - 1.0) * (if u < 0.45 { u / 0.45 } else { 1.0 - (u - 0.45) / 0.55 }),
                    6 => sweep_ratio * (1.0 - 0.35 * u) + 0.12 * (u * PI * 3.0).sin(),
                    _ => 1.0 + (sweep_ratio - 1.0) * (0.5 - 0.5 * (u * PI).cos()),
                };
                let trill = (TAU * trill_rate * t_loc).sin() * trill_depth * 0.14;
                let f = clamp(f0 * mult * (1.0 + trill), 200.0, sr * 0.44);
                ph1 = (ph1 + f * inv_sr) % 1.0;
                ph2 = (ph2 + f * 1.004 * inv_sr) % 1.0;

                let mut sig = (ph1 * TAU).sin() * 0.72 + (ph2 * TAU).sin() * 0.28
                    + (ph1 * TAU * 2.0).sin() * brightness * 0.26
                    + (ph1 * TAU * 3.0).sin() * brightness * brightness * 0.12;
                if breath > 0.01 { sig += rng.signed() * breath * 0.18; }
                let env = (clamp(u / 0.12, 0.0, 1.0) * clamp((1.0 - u) / 0.22, 0.0, 1.0)).powf(0.85);
                let form_f = clamp(f * (1.15 + brightness * 0.6), 400.0, sr * 0.42);
                self.left[i] += svf_l.process(sig * env, form_f, 1.4 + brightness * 1.2, sr, 0) * pl * 0.55;
                self.right[i] += svf_r.process(sig * env, form_f * 1.03, 1.4 + brightness * 1.2, sr, 0) * pr * 0.55;
            }
        }
        for i in 0..n { self.left[i] = fast_tanh(self.left[i]); self.right[i] = fast_tanh(self.right[i]); }
        n
    }

    #[allow(clippy::too_many_arguments)]
    pub fn render_sfx(&mut self, sr: f32, kind: u32, pitch: f32, dur: f32, res: f32, grit: f32, bright: f32, seed: u32) -> usize {
        let sr = clamp(sr, 4000.0, 96000.0);
        let dur = clamp(dur, 0.04, 4.5);
        let n = (dur * sr) as usize;
        self.ensure_len(n);
        let mut rng = Rng::new(seed);
        let inv_sr = 1.0 / sr;
        let (pitch, res, grit, bright) = (clamp(pitch, 0.25, 4.0), clamp(res, 0.0, 1.0), clamp(grit, 0.0, 1.0), clamp(bright, 0.0, 1.0));
        let (mut svf_l, mut svf_r) = (Svf::default(), Svf::default());
        let ratios: [f32; 6] = match kind {
            0 => [1.0, 1.47, 2.09, 2.86, 3.74, 4.91],
            1 => [1.0, 1.58, 2.42, 3.12, 4.21, 5.10],
            2 => [1.0, 1.73, 2.61, 3.89, 5.42, 7.15],
            3 => [1.0, 1.19, 1.50, 2.01, 2.52, 3.01],
            7 | 10 => [1.0, 1.25, 1.5, 2.0, 2.5, 3.0],
            _ => [1.0, 1.5, 2.0, 2.76, 3.5, 4.2],
        };
        let base_f = match kind {
            0 => 145.0, 1 => 210.0, 2 => 1180.0, 3 => 520.0, 4 => 380.0, 5 => 190.0,
            6 => 62.0, 7 => 528.0, 8 => 110.0, 9 => 420.0, 10 => 523.25, _ => 640.0,
        } * pitch;

        for i in 0..n {
            let t = i as f32 * inv_sr;
            let u = t / dur;
            let (mut l, mut r) = (0.0f32, 0.0f32);
            match kind {
                0 | 1 | 2 | 3 => {
                    let db = match kind { 0 => 14.0 - res * 9.0, 1 => 16.0 - res * 10.0, 2 => 4.0 - res * 2.5, _ => 2.8 - res * 2.0 };
                    for (k, &rat) in ratios.iter().enumerate() {
                        let kf = k as f32;
                        let env = (-t * (db + kf * (2.5 - res * 1.5))).exp();
                        let amp = (0.45 / (1.0 + kf * (0.6 - bright * 0.35))) * env;
                        l += (TAU * base_f * rat * t).sin() * amp;
                        r += (TAU * base_f * rat * 1.003 * t + kf * 0.4).sin() * amp;
                    }
                    let strike = (-t * (45.0 - grit * 25.0)).exp() * (0.25 + grit * 0.55);
                    l += rng.signed() * strike; r += rng.signed() * strike;
                }
                4 => {
                    let we = (u * PI).sin().powf(0.7);
                    let cut = 400.0 + (1.0 - u) * (3400.0 + bright * 4200.0);
                    let ring = (TAU * (base_f * 3.2) * t).sin() * (-t * 10.0).exp() * (0.18 + bright * 0.25);
                    l = svf_l.process(rng.signed(), cut, 2.2 + res * 3.0, sr, 1) * we * 0.85 + ring;
                    r = svf_r.process(rng.signed(), cut * 1.06, 2.2 + res * 3.0, sr, 1) * we * 0.85 + ring * 0.9;
                }
                5 => {
                    let f = base_f * (1.0 + 0.35 * (-t * 18.0).exp());
                    let tw = ((TAU * f * t).sin() + (TAU * f * 2.0 * t).sin() * 0.4) * (-t * (7.0 - res * 3.5)).exp();
                    let air = svf_l.process(rng.signed(), 2200.0 + bright * 3000.0, 1.5, sr, 1) * (-t * 14.0).exp() * 0.45;
                    l = tw * 0.65 + air; r = tw * 0.62 + air * 0.95;
                }
                6 => {
                    let sf = base_f * (1.0 + 1.8 * (-t * 9.0).exp());
                    let sub = (TAU * sf * t).sin() * (-t * (2.6 - res * 1.4)).exp() * 0.75;
                    let c = 180.0 + (1.0 - u) * (1400.0 + bright * 2500.0);
                    let cr = rng.signed() * (-t * 32.0).exp() * (0.35 + grit * 0.5);
                    l = fast_tanh((sub + svf_l.process(rng.signed(), c, 0.9, sr, 0) * (-t * (1.6 - res * 0.7)).exp() * 0.85 + cr) * (1.2 + grit * 1.8));
                    r = fast_tanh((sub + svf_r.process(rng.signed(), c * 1.05, 0.9, sr, 0) * (-t * (1.6 - res * 0.7)).exp() * 0.85 + cr) * (1.2 + grit * 1.8));
                }
                7 => {
                    for (k, &rat) in ratios.iter().enumerate() {
                        let kf = k as f32;
                        let st = (t - kf * 0.055).max(0.0);
                        let se = if t >= kf * 0.055 { (1.0 - (-st * 22.0).exp()) * (-st * (1.6 - res * 0.8)).exp() } else { 0.0 };
                        let f = base_f * rat * (1.0 + 0.008 * (TAU * (4.5 + kf * 0.7) * t).sin());
                        l += (TAU * f * t).sin() * se * 0.22;
                        r += (TAU * f * 1.005 * t + kf).sin() * se * 0.22;
                    }
                }
                8 => {
                    let env = (u * PI).sin().powf(0.45);
                    let c1 = (TAU * base_f * (1.0 + 0.04 * (TAU * 2.5 * t).sin()) * t).sin() * 0.45;
                    let c2 = (TAU * base_f * 1.5 * t + (TAU * 3.0 * t).sin() * 1.5).sin() * 0.35;
                    let c3 = (TAU * base_f * 2.005 * t).sin() * (0.2 + bright * 0.25);
                    l = (c1 + c2 + c3) * env; r = (c1 - c2 * 0.8 + c3 * 1.1) * env;
                }
                9 => {
                    let cut = 2800.0 * (-t * 3.5).exp() + 350.0;
                    let bub = (TAU * base_f * (0.8 + 1.4 * ((t * 14.0) % 1.0)) * t).sin() * (-t * 5.0).exp() * 0.28;
                    l = svf_l.process(rng.signed(), cut, 1.2 + res * 2.0, sr, 0) * (-t * 3.2).exp() * 0.7 + bub;
                    r = svf_r.process(rng.signed(), cut * 1.08, 1.2, sr, 0) * (-t * 3.2).exp() * 0.7 + bub * 0.9;
                }
                10 => {
                    for (k, &rat) in [1.0f32, 1.25, 1.5, 2.0].iter().enumerate() {
                        let t0 = k as f32 * (dur * 0.14);
                        if t >= t0 {
                            let tl = t - t0;
                            let e = (1.0 - (-tl * 80.0).exp()) * (-tl * (3.5 - res * 2.0)).exp();
                            let f = base_f * rat;
                            l += ((TAU * f * tl).sin() * 0.5 + (TAU * f * 2.0 * tl).sin() * 0.18 * bright) * e * 0.45;
                            r += ((TAU * f * 1.003 * tl).sin() * 0.5 + (TAU * f * 2.0 * tl).sin() * 0.18 * bright) * e * 0.45;
                        }
                    }
                }
                _ => {
                    let pop = (TAU * base_f * (1.0 + 0.55 * u) * t).sin() * (-t * 38.0).exp() * 0.55;
                    let clk = svf_l.process(rng.signed(), 2200.0 + bright * 3000.0, 2.0, sr, 1) * (-t * 95.0).exp() * 0.45;
                    l = pop + clk; r = pop + clk;
                }
            }
            self.left[i] = fast_tanh(l * 0.88);
            self.right[i] = fast_tanh(r * 0.88);
        }
        n
    }

    /// GRAND Cathedral & Endless Cosmic Space Convolution Reverb IR Generator (up to 12 seconds!).
    /// Features dense multi-stage diffusion, golden-ratio early reflections, lush stereo width,
    /// air absorption damping, and angelic shimmer halo.
    /// preset:
    ///   0 = Endless Cosmic Space (10s silk + shimmer)
    ///   1 = Grand Cathedral (7.5s vast stone + choir halo)
    ///   2 = Symphony Concert Hall (4.8s warm orchestral wood)
    ///   3 = Minecraft Felt Room (3.6s intimate nostalgic warmth)
    ///   4 = Deep Stone Cavern (6.2s dark vast underground)
    ///   5 = Deep Forest Canopy (2.8s airy diffused)
    ///   6 = Ember Realm Vault (4.2s warm vast)
    ///   7 = Void Spire (8.5s ethereal floating)
    ///   8 = Vintage Studio Plate (3.2s silky smooth)
    pub fn render_reverb_ir(&mut self, sr: f32, preset: u32, dur: f32, damp: f32, shimmer: f32) -> usize {
        let sr = clamp(sr, 4000.0, 96000.0);
        let dur = clamp(dur, 0.5, 12.0);
        let n = (dur * sr) as usize;
        self.ensure_len(n);

        let (decay_pow, base_damp, base_shim, swell_ms) = match preset {
            0 => (1.55f32, 0.72f32, 0.022f32, 65.0f32), // Endless Cosmic Space
            1 => (1.85, 0.76, 0.016, 42.0),             // Grand Cathedral
            2 => (2.25, 0.78, 0.006, 26.0),             // Symphony Concert Hall
            3 => (2.40, 0.82, 0.004, 18.0),             // Minecraft Felt Room
            4 => (1.75, 0.86, 0.0,   35.0),             // Deep Stone Cavern
            5 => (2.90, 0.68, 0.003, 14.0),             // Deep Forest
            6 => (2.35, 0.80, 0.0,   24.0),             // Ember Vault
            7 => (1.65, 0.70, 0.020, 55.0),             // Void Spire
            _ => (2.55, 0.56, 0.006, 12.0),             // Vintage Plate
        };

        let damp_eff = clamp(base_damp * 0.55 + damp * 0.45, 0.20, 0.95);
        let shim_eff = clamp(base_shim + shimmer * 0.024, 0.0, 0.055);
        let inv_sr = 1.0 / sr;

        let mut rng_l = Rng::new(0x1A3C_7F11 ^ preset.wrapping_mul(7919));
        let mut rng_r = Rng::new(0x2F6B_9D43 ^ preset.wrapping_mul(104729));
        // 2-pole cascaded warm lowpass per channel for silky, grain-free reverb tail
        let (mut lp1_l, mut lp2_l, mut lp1_r, mut lp2_r) = (0.0f32, 0.0f32, 0.0f32, 0.0f32);

        let (f_l1, f_l2, f_r1, f_r2) = if preset == 7 {
            (587.33f32, 830.61f32, 783.99f32, 1174.66f32)
        } else {
            (523.25f32, 783.99f32, 659.25f32, 1046.50f32) // Pure C5/E5/G5/C6 heavenly triad halo
        };

        let swell_n = (sr * (swell_ms / 1000.0)).max(1.0);

        for i in 0..n {
            let t = i as f32 / (n as f32);
            let sec = i as f32 * inv_sr;
            // Smooth exponential + power hybrid envelope for grand, lingering decay
            let env = (1.0 - t).powf(decay_pow) * (-2.6 * t).exp();
            let swell = clamp(i as f32 / swell_n, 0.0, 1.0);
            let swell_smooth = swell * swell * (3.0 - 2.0 * swell);

            // Progressive air absorption (tail gets warmer and silkier over time)
            let d_t = clamp(damp_eff + t * 0.18, 0.2, 0.975);
            let a = 1.0 - d_t;
            lp1_l += a * (rng_l.signed() - lp1_l);
            lp2_l += a * (lp1_l - lp2_l);
            lp1_r += a * (rng_r.signed() - lp1_r);
            lp2_r += a * (lp1_r - lp2_r);

            // Gentle stereo cross-bleed for huge spaciousness
            let tail_l = (lp2_l * 0.85 + lp2_r * 0.15) * env * 1.45;
            let tail_r = (lp2_r * 0.85 + lp2_l * 0.15) * env * 1.45;

            let (sh_l, sh_r) = if shim_eff > 0.0005 {
                let se = (1.0 - t).powf(2.2) * shim_eff * (1.0 - (-sec * 1.8).exp());
                (
                    ((TAU * f_l1 * sec).sin() * 0.62 + (TAU * f_l2 * sec).sin() * 0.38) * se,
                    ((TAU * f_r1 * sec).sin() * 0.62 + (TAU * f_r2 * sec).sin() * 0.38) * se,
                )
            } else { (0.0, 0.0) };

            self.left[i] = (tail_l + sh_l) * swell_smooth * 0.92;
            self.right[i] = (tail_r + sh_r) * swell_smooth * 0.92;
        }

        // 24 Golden-Ratio Early Reflections per channel (grand hall spatial depth!)
        for k in 0..24usize {
            let ms_l = 11.0 + (k as f32).powf(1.32) * 3.8;
            let ms_r = 13.5 + (k as f32).powf(1.32) * 3.95;
            let il = (sr * ms_l / 1000.0) as usize;
            let ir = (sr * ms_r / 1000.0) as usize;
            let amp = 0.24 * (1.0 - (k as f32 / 26.0)) * if k % 2 == 0 { 1.0 } else { -1.0 };
            if il < n { self.left[il] += amp; }
            if ir < n { self.right[ir] += amp * 0.95; }
        }
        n
    }

    /// Universal Procedural Block Material & Footstep Physics Engine.
    /// material (0..15):
    ///   0=Stone, 1=Duskstone, 2=Wood, 3=Planks, 4=Grass, 5=Dirt/Mud, 6=Gravel, 7=Sand,
    ///   8=Snow, 9=Ice, 10=Glass, 11=Metal, 12=Crystal, 13=Leaves, 14=Wool, 15=Slime/Water
    /// action (0..4): 0=Footstep, 1=Dig/Hit, 2=Break/Shatter, 3=Place, 4=Heavy Land
    pub fn render_material(&mut self, sr: f32, material: u32, action: u32, intensity: f32, pitch: f32, seed: u32) -> usize {
        let sr = clamp(sr, 4000.0, 96000.0);
        let intensity = clamp(intensity, 0.2, 1.5);
        let pitch = clamp(pitch, 0.4, 2.5);
        let base_dur = match action {
            0 => 0.22f32, // footstep
            1 => 0.26,    // dig hit
            2 => if material == 10 || material == 12 || material == 9 { 0.82 } else { 0.52 }, // break / shatter
            3 => 0.24,    // place
            _ => 0.42,    // heavy land
        };
        let n = (base_dur * sr) as usize;
        self.ensure_len(n);

        let mut rng = Rng::new(seed);
        let inv_sr = 1.0 / sr;
        let (mut svf_l, mut svf_r) = (Svf::default(), Svf::default());

        // Material physical properties: (base_freq, modal_decay, noise_cut, noise_q, grains, woody/glassy/granular mode)
        let (f0, m_dec, n_cut, n_q, grains) = match material {
            0  => (165.0f32, 18.0f32, 1850.0f32, 1.4f32, 3usize), // Stone
            1  => (115.0,    14.0,    1250.0,    1.6,    3),      // Duskstone
            2  => (220.0,    16.0,    1400.0,    2.2,    2),      // Wood
            3  => (290.0,    20.0,    1900.0,    2.0,    2),      // Planks
            4  => (125.0,    26.0,    2600.0,    0.9,    4),      // Grass
            5  => (105.0,    22.0,    950.0,     1.1,    5),      // Dirt/Mud
            6  => (190.0,    28.0,    2400.0,    1.5,    9),      // Gravel
            7  => (320.0,    34.0,    4200.0,    0.8,    12),     // Sand
            8  => (420.0,    24.0,    3400.0,    1.8,    8),      // Snow
            9  => (920.0,    8.5,     4800.0,    2.4,    6),      // Ice
            10 => (1580.0,   6.0,     6400.0,    2.6,    10),     // Glass
            11 => (480.0,    5.5,     3200.0,    2.0,    2),      // Metal
            12 => (1240.0,   3.2,     5200.0,    1.8,    4),      // Crystal
            13 => (360.0,    30.0,    3800.0,    0.9,    10),     // Leaves
            14 => (88.0,     26.0,    580.0,     0.7,    2),      // Wool
            _  => (210.0,    12.0,    1100.0,    2.8,    4),      // Slime / Water
        };

        let grain_count = match action {
            2 => (grains * 2).min(18),
            4 => (grains + 3).min(14),
            _ => grains,
        };
        let mut grain_times = [0.0f32; 18];
        let mut grain_pitches = [1.0f32; 18];
        let mut grain_pans = [0.0f32; 18];
        for g in 0..grain_count {
            grain_times[g] = if g == 0 { 0.0 } else { (g as f32 / grain_count as f32) * base_dur * 0.52 + rng.f32() * 0.025 };
            grain_pitches[g] = pitch * (0.78 + rng.f32() * 0.52);
            grain_pans[g] = rng.signed() * 0.65;
        }

        let ratios: [f32; 5] = match material {
            10 | 9 => [1.0, 1.73, 2.61, 3.89, 5.42],   // brittle glass / ice
            12     => [1.0, 1.5,  2.0,  2.5,  3.0],    // harmonic crystal
            11     => [1.0, 1.19, 1.50, 2.01, 2.76],   // metallic clang
            2 | 3  => [1.0, 1.58, 2.42, 3.12, 4.10],   // woody knock
            _      => [1.0, 1.47, 2.09, 2.86, 3.74],   // earthy / stone
        };

        let body_scale = match action { 0 => 0.42, 1 => 0.68, 2 => 0.95, 3 => 0.78, _ => 1.0 } * intensity;
        let act_pitch = match action { 0 => 0.92, 1 => 1.08, 2 => 0.95, 3 => 0.85, _ => 0.74 } * pitch;

        for i in 0..n {
            let t = i as f32 * inv_sr;
            let mut l = 0.0f32;
            let mut r = 0.0f32;

            // 1. Primary physical body / thud (low-frequency impact)
            if action == 0 || action == 3 || action == 4 || material <= 5 || material == 14 {
                let thud_f = f0 * 0.65 * act_pitch * (1.0 + 0.6 * (-t * 28.0).exp());
                let thud_env = (-t * (if action == 4 { 11.0 } else { 22.0 })).exp();
                let thud = (TAU * thud_f * t).sin() * thud_env * 0.42 * body_scale;
                l += thud; r += thud;
            }

            // 2. Modal resonance / shards (stone, wood, ice, glass, metal, crystal, slime)
            if material == 0 || material == 1 || material == 2 || material == 3 || material == 9 || material == 10 || material == 11 || material == 12 || material == 15 {
                let mut m_l = 0.0f32;
                let mut m_r = 0.0f32;
                for (k, &rat) in ratios.iter().enumerate() {
                    let kf = k as f32;
                    let f = if material == 15 {
                        // Slime / water pitch-bending squelch
                        f0 * act_pitch * rat * (0.7 + 0.8 * (1.0 - (-t * 18.0).exp()))
                    } else {
                        f0 * act_pitch * rat
                    };
                    let env = (-t * (m_dec + kf * (if material == 12 || material == 11 { 1.4 } else { 4.2 }))).exp();
                    let amp = (0.34 / (1.0 + kf * 0.55)) * env;
                    m_l += (TAU * f * t).sin() * amp;
                    m_r += (TAU * f * 1.004 * t + kf * 0.5).sin() * amp;
                }
                let m_gain = if material >= 9 && material <= 12 { 0.85 } else { 0.45 } * body_scale;
                l += m_l * m_gain;
                r += m_r * m_gain;
            }

            // 3. Multi-grain debris / crunch / footsteps / shatter bursts
            let mut grain_env_l = 0.0f32;
            let mut grain_env_r = 0.0f32;
            for g in 0..grain_count {
                let dt = t - grain_times[g];
                if dt >= 0.0 && dt < 0.14 {
                    let ge = (1.0 - (-dt * 180.0).exp()) * (-dt * (if material == 10 { 26.0 } else { 42.0 })).exp();
                    let pl = 0.5 * (1.0 - grain_pans[g]);
                    let pr = 0.5 * (1.0 + grain_pans[g]);
                    grain_env_l += ge * pl;
                    grain_env_r += ge * pr;
                    // Extra glass/ice/crystal shard tinkles on break
                    if action == 2 && (material == 10 || material == 9 || material == 12) && g > 0 {
                        let sf = f0 * grain_pitches[g] * (1.4 + (g as f32) * 0.22);
                        let shard = (TAU * sf * dt).sin() * (-dt * (if material == 12 { 6.0 } else { 14.0 })).exp() * 0.14;
                        l += shard * pl;
                        r += shard * pr;
                    }
                }
            }
            let cut = clamp(n_cut * act_pitch * (0.75 + 0.45 * (-t * 14.0).exp()), 220.0, sr * 0.42);
            let mode = if material == 14 || material == 5 { 0 } else if material == 7 || material == 13 || material == 8 { 2 } else { 1 };
            let nl = svf_l.process(rng.signed(), cut, n_q, sr, mode) * grain_env_l * 0.85 * body_scale;
            let nr = svf_r.process(rng.signed(), cut * 1.05, n_q, sr, mode) * grain_env_r * 0.85 * body_scale;

            // Smooth fade-out at end
            let fade = clamp((base_dur - t) / 0.03, 0.0, 1.0);
            self.left[i] = fast_tanh((l + nl) * fade);
            self.right[i] = fast_tanh((r + nr) * fade);
        }
        n
    }

    /// Seamless Loopable Procedural Weather, Nature & World Ambience Engine.
    /// kind (0..9):
    ///   0=Mountain Wind, 1=Forest Breeze & Leaves, 2=Soft Rain, 3=Heavy Storm & Thunder,
    ///   4=Flowing River/Brook, 5=Ocean Waves, 6=Campfire Crackle, 7=Bubbling Lava,
    ///   8=Cave Drips & Air, 9=Night Crickets & Cicadas
    pub fn render_weather(&mut self, sr: f32, kind: u32, dur: f32, intensity: f32, brightness: f32, seed: u32) -> usize {
        let sr = clamp(sr, 4000.0, 48000.0);
        let dur = clamp(dur, 1.5, 10.0);
        let n = (dur * sr) as usize;
        self.ensure_len(n);

        let intensity = clamp(intensity, 0.1, 1.5);
        let bright = clamp(brightness, 0.0, 1.0);
        let mut rng_l = Rng::new(seed ^ 0x51A3_1121);
        let mut rng_r = Rng::new(seed ^ 0x9C2B_7743);
        let (mut svf_l, mut svf_r) = (Svf::default(), Svf::default());
        let (mut svf2_l, mut svf2_r) = (Svf::default(), Svf::default());
        let inv_sr = 1.0 / sr;

        // Pre-generate sparse random event timestamps (raindrops, fire crackles, lava pops, cave drips)
        let mut ev_t = [0.0f32; 48];
        let mut ev_f = [1000.0f32; 48];
        let mut ev_p = [0.0f32; 48];
        let ev_n = match kind { 2 | 3 => 48, 6 => 36, 4 | 7 => 22, 8 => 8, _ => 0 };
        for k in 0..ev_n {
            ev_t[k] = rng_l.f32() * (dur - 0.18);
            ev_f[k] = match kind {
                2 | 3 => 1400.0 + rng_l.f32() * 3800.0,
                4     => 600.0 + rng_l.f32() * 1400.0,
                6     => 2200.0 + rng_l.f32() * 3600.0,
                7     => 95.0 + rng_l.f32() * 110.0,
                _     => 1300.0 + rng_l.f32() * 1600.0, // cave drip
            };
            ev_p[k] = rng_r.signed() * 0.75;
        }

        let (mut b0_l, mut b1_l, mut b0_r, mut b1_r) = (0.0f32, 0.0f32, 0.0f32, 0.0f32);

        for i in 0..n {
            let t = i as f32 * inv_sr;
            let u = t / dur;
            // Periodic phase so gusts/waves loop cleanly!
            let cyc = u * TAU;
            let wl = rng_l.signed();
            let wr = rng_r.signed();
            // Pink/brown filtered noise helpers
            b0_l = b0_l * 0.96 + wl * 0.04;
            b1_l = b1_l * 0.992 + wl * 0.008;
            b0_r = b0_r * 0.96 + wr * 0.04;
            b1_r = b1_r * 0.992 + wr * 0.008;

            let (mut l, mut r) = (0.0f32, 0.0f32);

            match kind {
                // 0: Mountain Wind (howling gusts + stereo sweep)
                0 => {
                    let gust = 0.55 + 0.45 * (cyc).sin() * (0.7 + 0.3 * (cyc * 2.0 + 0.8).cos());
                    let cut = 260.0 + gust * (620.0 + bright * 900.0);
                    l = svf_l.process(wl, cut, 2.4 + bright * 2.0, sr, 1) * gust * 0.72 + b1_l * 2.2 * gust;
                    r = svf_r.process(wr, cut * 1.12, 2.4 + bright * 2.0, sr, 1) * gust * 0.72 + b1_r * 2.2 * gust;
                }
                // 1: Forest Breeze & Rustling Leaves
                1 => {
                    let sway = 0.55 + 0.45 * (cyc + 0.4).sin();
                    let l_hi = svf_l.process(wl, 2200.0 + bright * 2400.0, 0.9, sr, 2) * sway * 0.24;
                    let r_hi = svf_r.process(wr, 2400.0 + bright * 2400.0, 0.9, sr, 2) * (1.0 - sway * 0.35) * 0.24;
                    l = l_hi + b0_l * 0.75 * sway;
                    r = r_hi + b0_r * 0.75 * sway;
                }
                // 2: Soft Rain
                2 => {
                    let rain_l = svf_l.process(wl, 1800.0 + bright * 3400.0, 0.65, sr, 0) * 0.42;
                    let rain_r = svf_r.process(wr, 1900.0 + bright * 3400.0, 0.65, sr, 0) * 0.42;
                    l = rain_l + b0_l * 0.6;
                    r = rain_r + b0_r * 0.6;
                }
                // 3: Heavy Thunderstorm Rain + Distant Rolling Thunder
                3 => {
                    let rain_l = svf_l.process(wl, 2600.0 + bright * 4200.0, 0.6, sr, 0) * 0.58;
                    let rain_r = svf_r.process(wr, 2800.0 + bright * 4200.0, 0.6, sr, 0) * 0.58;
                    let thunder_env = (0.5 - 0.5 * (cyc).cos()).powf(3.0);
                    let th_l = svf2_l.process(wl, 110.0 + thunder_env * 140.0, 0.8, sr, 0) * thunder_env * 1.45;
                    let th_r = svf2_r.process(wr, 118.0 + thunder_env * 140.0, 0.8, sr, 0) * thunder_env * 1.45;
                    l = rain_l + th_l;
                    r = rain_r + th_r;
                }
                // 4: Flowing River / Brook
                4 => {
                    let mod1 = 0.5 + 0.5 * (cyc * 3.0).sin();
                    let mod2 = 0.5 + 0.5 * (cyc * 5.0 + 1.1).cos();
                    l = svf_l.process(wl, 750.0 + mod1 * 900.0, 1.3, sr, 1) * 0.48 + b0_l * 0.9;
                    r = svf_r.process(wr, 820.0 + mod2 * 900.0, 1.3, sr, 1) * 0.48 + b0_r * 0.9;
                }
                // 5: Ocean Waves (slow rhythmic surf)
                5 => {
                    let surf = (0.5 - 0.5 * (cyc).cos()).powf(1.6);
                    let cut = 220.0 + surf * (1800.0 + bright * 2200.0);
                    l = svf_l.process(wl, cut, 0.7, sr, 0) * (0.25 + surf * 0.75) * 0.75;
                    r = svf_r.process(wr, cut * 1.06, 0.7, sr, 0) * (0.25 + surf * 0.75) * 0.75;
                }
                // 6: Crackling Campfire / Hearth
                6 => {
                    let flame = 0.7 + 0.3 * (cyc * 4.0).sin();
                    l = b1_l * 3.4 * flame + svf_l.process(wl, 280.0, 0.9, sr, 0) * 0.25;
                    r = b1_r * 3.4 * flame + svf_r.process(wr, 300.0, 0.9, sr, 0) * 0.25;
                }
                // 7: Bubbling Lava / Ember Realm
                7 => {
                    l = b1_l * 4.2 + svf_l.process(wl, 140.0 + 40.0 * (cyc * 2.0).sin(), 1.1, sr, 0) * 0.42;
                    r = b1_r * 4.2 + svf_r.process(wr, 150.0 + 40.0 * (cyc * 2.0 + 0.7).cos(), 1.1, sr, 0) * 0.42;
                }
                // 8: Cave Drips & Dark Underground Air
                8 => {
                    l = b1_l * 2.2 + svf_l.process(wl, 180.0, 1.2, sr, 0) * 0.16;
                    r = b1_r * 2.2 + svf_r.process(wr, 195.0, 1.2, sr, 0) * 0.16;
                }
                // 9: Night Crickets & Meadow Cicadas
                _ => {
                    let pulse_l = ((t * 3.2) % 1.0 < 0.22) as u32 as f32 * (0.5 + 0.5 * (TAU * 38.0 * t).sin());
                    let pulse_r = (((t + 0.16) * 2.9) % 1.0 < 0.22) as u32 as f32 * (0.5 + 0.5 * (TAU * 41.0 * t).sin());
                    l = (TAU * 4350.0 * t).sin() * pulse_l * 0.16 + b0_l * 0.35;
                    r = (TAU * 4620.0 * t).sin() * pulse_r * 0.16 + b0_r * 0.35;
                }
            }

            // Add discrete procedural micro-events (raindrops, fire crackles, lava pops, cave drips)
            for k in 0..ev_n {
                let dt = t - ev_t[k];
                if dt >= 0.0 && dt < 0.12 {
                    let pl = 0.5 * (1.0 - ev_p[k]);
                    let pr = 0.5 * (1.0 + ev_p[k]);
                    let ev_s = match kind {
                        6 => rng_l.signed() * (-dt * 120.0).exp() * 0.65, // sharp fire crackle
                        7 => (TAU * ev_f[k] * (0.8 + 1.2 * (1.0 - (-dt * 24.0).exp())) * dt).sin() * (-dt * 18.0).exp() * 0.45, // lava bloop
                        8 => (TAU * ev_f[k] * (1.0 - 0.35 * (dt / 0.12)) * dt).sin() * (-dt * 24.0).exp() * 0.48, // cave drip
                        _ => (TAU * ev_f[k] * (1.0 + 0.4 * (dt / 0.06)) * dt).sin() * (-dt * 65.0).exp() * 0.22, // raindrop / brook bubble
                    };
                    l += ev_s * pl;
                    r += ev_s * pr;
                }
            }

            // Smooth crossfade-friendly loop edges (35ms)
            let edge = clamp(t / 0.035, 0.0, 1.0) * clamp((dur - t) / 0.035, 0.0, 1.0);
            self.left[i] = fast_tanh(l * intensity * edge);
            self.right[i] = fast_tanh(r * intensity * edge);
        }
        n
    }
}
