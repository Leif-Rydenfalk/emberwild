//! Synced from repo:aetherplant/crates/aetherplant-dsp/src/lib.rs (86debce, 2026-11-28: Long Hall FDN reverb, Physical Foley (foley.rs), Dread Symphony + DnB Dread track mixers); exports live in lib.rs.
//! Aetherplant Universal Procedural DSP Engine (Rust -> wasm32, zero dependencies).
//! Synthesizes ANY sound in real time:
//!  - Warm Felt Grand Piano, Symphonic Strings, Celestial Choir, Harps, Brass, Flutes, Sub/Neuro/Acid Bass
//!  - Procedural Drums & Orchestral Percussion (Kick, 808, Snare, Rim, Hi-Hat, Timpani, Anvil)
//!  - Bio-Acoustic Dual-Membrane Bird Syrinx (14+ species)
//!  - Universal Parametric Game SFX & Foley (12 physical/magic engines)
//!  - GRAND Cathedral & Endless Cosmic Space Convolution Reverb IRs (up to 12s diffused silk + shimmer)

use core::f32::consts::PI;

#[path = "foley.rs"] mod foley;   // core/src/foley.rs (flat layout, synced beside this file)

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
    pub fn ensure_len(&mut self, n: usize) {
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
                // 12: Physical Crossbow Mechanics (Trigger Sear + Steel Prod Whip + String Snap + Bolt Whoosh + Distortion)
                12 => {
                    // 1. Trigger sear & rolling nut steel click (t = 0..16ms)
                    let sear_env = (-t * 210.0).exp();
                    let sear = ((TAU * (2850.0 * pitch) * t).sin() * 0.45 + rng.signed() * 0.65) * sear_env;
                    // 2. Heavy oak stock impact & steel prod recoil (t >= 6ms)
                    let t_rel = (t - 0.006).max(0.0);
                    let gate = if t >= 0.006 { 1.0 } else { 0.0 };
                    let str_f = (210.0 * pitch) * (0.34 + 0.66 * (-t_rel * 19.0).exp());
                    let str_env = (-t_rel * (9.5 - res * 3.5)).exp() * gate;
                    let string_snap = ((TAU * str_f * t_rel).sin()
                        + 0.48 * (TAU * str_f * 2.04 * t_rel).sin()
                        + 0.24 * (TAU * str_f * 3.11 * t_rel).sin()) * str_env * 0.72;
                    // Steel prod inharmonic metallic twang
                    let prod_env = (-t_rel * (14.0 - res * 5.0)).exp() * gate;
                    let prod = ((TAU * (340.0 * pitch) * t_rel).sin() * 0.40
                        + (TAU * (810.0 * pitch) * t_rel).sin() * 0.26
                        + (TAU * (1420.0 * pitch) * t_rel).sin() * 0.16) * prod_env;
                    // Oak stock low-end punch
                    let stock = (TAU * (108.0 * pitch) * (1.0 + 0.45 * (-t_rel * 38.0).exp()) * t_rel).sin()
                        * (-t_rel * 24.0).exp() * gate * 0.58;
                    // 3. Bolt rail friction & supersonic feather whoosh
                    let t_air = (t - 0.014).max(0.0);
                    let air_env = (1.0 - (-t_air * 90.0).exp()) * (-t_air * 11.5).exp() * (if t >= 0.014 { 1.0 } else { 0.0 });
                    let air_cut = clamp((900.0 + bright * 3400.0) * (1.0 - 0.55 * u), 300.0, sr * 0.44);
                    let air_l = svf_l.process(rng.signed(), air_cut, 1.8, sr, 1) * air_env * 0.65;
                    let air_r = svf_r.process(rng.signed(), air_cut * 1.12, 1.8, sr, 1) * air_env * 0.65;
                    // 4. Visceral mechanical distortion (asymmetric overdrive controlled by grit)
                    let drv = 1.0 + grit * 5.8;
                    let raw_l = sear * 0.65 + string_snap + prod * 0.78 + stock + air_l;
                    let raw_r = sear * 0.65 + string_snap * 0.96 + prod * 0.84 + stock + air_r;
                    l = fast_tanh((raw_l + 0.12 * grit * raw_l * raw_l) * drv) * 0.95;
                    r = fast_tanh((raw_r + 0.12 * grit * raw_r * raw_r) * drv) * 0.95;
                }
                // 13: Crossbow Ratchet Windlass Crank & Steel Lock
                13 => {
                    let teeth = 6usize;
                    let mut acc_l = 0.0f32;
                    let mut acc_r = 0.0f32;
                    for k in 0..teeth {
                        let tk = (k as f32 / teeth as f32) * dur * 0.82;
                        let dt = t - tk;
                        if dt >= 0.0 && dt < 0.075 {
                            let is_lock = k == teeth - 1;
                            let f_click = (if is_lock { 620.0 } else { 1150.0 + k as f32 * 95.0 }) * pitch;
                            let ce = (-dt * (if is_lock { 42.0 } else { 110.0 })).exp();
                            let metal = ((TAU * f_click * dt).sin() * 0.55
                                + (TAU * f_click * 2.41 * dt).sin() * 0.30
                                + rng.signed() * 0.35) * ce * (if is_lock { 1.15 } else { 0.72 });
                            acc_l += metal;
                            acc_r += metal * (if k % 2 == 0 { 0.88 } else { 1.08 });
                        }
                    }
                    // Rising tension wood/cable creak under the ratchet
                    let creak_f = (140.0 + 180.0 * u) * pitch;
                    let creak = svf_l.process((TAU * creak_f * t).sin() + rng.signed() * 0.35, 650.0 + bright * 900.0, 2.6, sr, 1) * (0.18 + 0.25 * u);
                    let drv = 1.0 + grit * 2.8;
                    l = fast_tanh((acc_l + creak) * drv);
                    r = fast_tanh((acc_r + creak * 0.92) * drv);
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
        // Hybrid Crossbow Wood-Stock & Steel-Prod Convolution Body Profile (for kinds 12 & 13)
        if kind == 12 || kind == 13 {
            let taps_ms: [(f32, f32, f32); 6] = [
                (1.2, 0.42, 0.36), (2.7, -0.34, 0.38), (4.9, 0.28, -0.30),
                (8.3, -0.22, 0.24), (13.7, 0.16, -0.18), (21.4, -0.12, 0.14),
            ];
            let src_l = self.left[..n].to_vec();
            let src_r = self.right[..n].to_vec();
            let mut pk = 0.0f32;
            for i in 0..n {
                let mut cl = src_l[i];
                let mut cr = src_r[i];
                for &(ms, gl, gr) in &taps_ms {
                    let d = ((ms * sr) / 1000.0) as usize;
                    if i >= d {
                        cl += src_l[i - d] * gl * (0.45 + res * 0.45);
                        cr += src_r[i - d] * gr * (0.45 + res * 0.45);
                    }
                }
                self.left[i] = cl;
                self.right[i] = cr;
                pk = pk.max(cl.abs()).max(cr.abs());
            }
            if pk > 0.92 {
                let sc = 0.92 / pk;
                for i in 0..n { self.left[i] *= sc; self.right[i] *= sc; }
            }
        }
        n
    }

    /// STUDIO-GRADE VALHALLA / LEXICON-STYLE LONG HALL & ENDLESS SPACE CONVOLUTION IR (up to 14s!).
    /// Uses 4-stage cascaded Schroeder Allpass Diffusion (mutually prime stereo delays),
    /// Dual-Band RT60 decay (warm lows bloom longer than silk-damped highs),
    /// lush golden-ratio early reflections, and subtle angelic shimmer halo.
    pub fn render_reverb_ir(&mut self, sr: f32, preset: u32, dur: f32, damp: f32, shimmer: f32) -> usize {
        let sr = clamp(sr, 4000.0, 96000.0);
        let dur = clamp(dur, 0.6, 14.0);
        let n = (dur * sr) as usize;
        self.ensure_len(n);

        // (low_rt60_scale, high_rt60_scale, base_damp, base_shim, swell_ms)
        let (low_dec, hi_dec, base_damp, base_shim, swell_ms) = match preset {
            0 => (1.55f32, 3.10f32, 0.72f32, 0.018f32, 55.0f32), // Long Concert Hall (11s Liquid Velvet)
            1 => (1.35,    2.70,    0.70,    0.024,    68.0),    // Endless Cosmic Space (13s Silk + Shimmer)
            2 => (1.65,    3.30,    0.76,    0.014,    46.0),    // Grand Stone Cathedral (9.5s Lush)
            3 => (2.15,    4.20,    0.80,    0.005,    24.0),    // Minecraft Warm Felt Hall (5.5s)
            4 => (1.80,    4.60,    0.86,    0.0,      38.0),    // Deep Stone Cavern (7.5s Dark Vast)
            5 => (2.60,    5.80,    0.84,    0.0,      26.0),    // Deep Northern Forest (48-trunk scatter)
            6 => (2.10,    4.20,    0.78,    0.0,      28.0),    // Ember Realm Vault
            7 => (1.45,    2.80,    0.68,    0.022,    58.0),    // Void Spire
            _ => (2.00,    3.40,    0.58,    0.008,    14.0),    // Vintage Studio Plate
        };

        let damp_eff = clamp(base_damp * 0.55 + damp * 0.45, 0.20, 0.95);
        let shim_eff = clamp(base_shim + shimmer * 0.020, 0.0, 0.048);
        let inv_sr = 1.0 / sr;

        let mut rng_l = Rng::new(0x1A3C_7F11 ^ preset.wrapping_mul(7919));
        let mut rng_r = Rng::new(0x2F6B_9D43 ^ preset.wrapping_mul(104729));

        // Dual-band split filters (warm low-body + airy high-silk)
        let (mut lo_l, mut lo_r) = (0.0f32, 0.0f32);
        let (mut hi_l, mut hi_r) = (0.0f32, 0.0f32);

        // 4-stage Schroeder Allpass Diffusers per channel (turns noise into liquid velvet!)
        let scale_sr = sr / 44100.0;
        let ap_lens_l = [
            ((113.0 * scale_sr) as usize).max(8),
            ((211.0 * scale_sr) as usize).max(12),
            ((337.0 * scale_sr) as usize).max(16),
            ((499.0 * scale_sr) as usize).max(20),
        ];
        let ap_lens_r = [
            ((127.0 * scale_sr) as usize).max(8),
            ((229.0 * scale_sr) as usize).max(12),
            ((359.0 * scale_sr) as usize).max(16),
            ((521.0 * scale_sr) as usize).max(20),
        ];
        let mut ap_buf_l = [vec![0.0f32; ap_lens_l[0]], vec![0.0f32; ap_lens_l[1]], vec![0.0f32; ap_lens_l[2]], vec![0.0f32; ap_lens_l[3]]];
        let mut ap_buf_r = [vec![0.0f32; ap_lens_r[0]], vec![0.0f32; ap_lens_r[1]], vec![0.0f32; ap_lens_r[2]], vec![0.0f32; ap_lens_r[3]]];
        let mut ap_idx_l = [0usize; 4];
        let mut ap_idx_r = [0usize; 4];
        let ap_g = 0.66f32;

        let (f_l1, f_l2, f_r1, f_r2) = if preset == 7 {
            (587.33f32, 830.61f32, 783.99f32, 1174.66f32)
        } else {
            (523.25f32, 783.99f32, 659.25f32, 1046.50f32)
        };
        let swell_n = (sr * (swell_ms / 1000.0)).max(1.0);

        for i in 0..n {
            let t = i as f32 / (n as f32);
            let sec = i as f32 * inv_sr;
            let swell = clamp(i as f32 / swell_n, 0.0, 1.0);
            let swell_s = swell * swell * (3.0 - 2.0 * swell);

            // Dual-band decay envelopes: warm low-mids linger richly, highs melt into velvet
            let env_lo = (-low_dec * 2.3 * t).exp() * (1.0 - t).powf(0.85);
            let env_hi = (-hi_dec * 2.6 * t).exp() * (1.0 - t).powf(1.25);

            // Soft velvet excitation
            let nl = rng_l.signed();
            let nr = rng_r.signed();
            // Low-warmth band (~900 Hz LP)
            lo_l += 0.14 * (nl - lo_l);
            lo_r += 0.14 * (nr - lo_r);
            // High-air band (damped progressively over time)
            let a_hi = 1.0 - clamp(damp_eff + t * 0.15, 0.25, 0.96);
            hi_l += a_hi * ((nl - lo_l) - hi_l);
            hi_r += a_hi * ((nr - lo_r) - hi_r);

            let mut xl = lo_l * env_lo * 1.65 + hi_l * env_hi * 1.15;
            let mut xr = lo_r * env_lo * 1.65 + hi_r * env_hi * 1.15;

            // Pass through 4-stage Schroeder Allpass Diffusers
            for s in 0..4 {
                let dl = ap_buf_l[s][ap_idx_l[s]];
                let vl = xl - ap_g * dl;
                ap_buf_l[s][ap_idx_l[s]] = vl;
                xl = dl + ap_g * vl;
                ap_idx_l[s] = (ap_idx_l[s] + 1) % ap_lens_l[s];

                let dr = ap_buf_r[s][ap_idx_r[s]];
                let vr = xr - ap_g * dr;
                ap_buf_r[s][ap_idx_r[s]] = vr;
                xr = dr + ap_g * vr;
                ap_idx_r[s] = (ap_idx_r[s] + 1) % ap_lens_r[s];
            }

            // Gentle stereo width bloom + subtle choir shimmer halo
            let (sh_l, sh_r) = if shim_eff > 0.0005 {
                let se = (1.0 - t).powf(2.0) * shim_eff * (1.0 - (-sec * 1.6).exp());
                (
                    ((TAU * f_l1 * sec).sin() * 0.62 + (TAU * f_l2 * sec).sin() * 0.38) * se,
                    ((TAU * f_r1 * sec).sin() * 0.62 + (TAU * f_r2 * sec).sin() * 0.38) * se,
                )
            } else { (0.0, 0.0) };

            self.left[i] = ((xl * 0.84 + xr * 0.16) + sh_l) * swell_s * 0.96;
            self.right[i] = ((xr * 0.84 + xl * 0.16) + sh_r) * swell_s * 0.96;
        }

        // Early reflections: 48 diffuse tree-trunk scatter taps for Deep Forest (preset 5),
        // or 32 lush golden-ratio concert hall early reflections for halls/cathedrals.
        if preset == 5 {
            let mut trng = Rng::new(0xF02E_5711);
            for k in 0..48usize {
                let ms_l = 12.0 + (k as f32) * 3.1 + trng.f32() * 4.5;
                let ms_r = 13.0 + (k as f32) * 3.15 + trng.f32() * 4.5;
                let il = (sr * ms_l / 1000.0) as usize;
                let ir = (sr * ms_r / 1000.0) as usize;
                let amp = 0.14 * (1.0 - (k as f32 / 54.0)).powf(1.4) * if k % 2 == 0 { 1.0 } else { -1.0 };
                for d in 0..3usize {
                    let w = if d == 1 { 0.5 } else { 0.25 };
                    if il + d < n { self.left[il + d] += amp * w; }
                    if ir + d < n { self.right[ir + d] += amp * w * 0.96; }
                }
            }
        } else {
            for k in 0..32usize {
                let ms_l = 14.0 + (k as f32).powf(1.28) * 3.4;
                let ms_r = 16.8 + (k as f32).powf(1.28) * 3.55;
                let il = (sr * ms_l / 1000.0) as usize;
                let ir = (sr * ms_r / 1000.0) as usize;
                let amp = 0.18 * (1.0 - (k as f32 / 36.0)).powf(1.2) * if k % 2 == 0 { 1.0 } else { -1.0 };
                for d in 0..3usize {
                    let w = if d == 1 { 0.5 } else { 0.25 };
                    if il + d < n { self.left[il + d] += amp * w; }
                    if ir + d < n { self.right[ir + d] += amp * w * 0.96; }
                }
            }
        }
        // Normalize IR cleanly to 0.88 peak so all 9 halls/forests are lush and never clip
        let mut pk = 0.0f32;
        for i in 0..n { pk = pk.max(self.left[i].abs()).max(self.right[i].abs()); }
        if pk > 0.88 {
            let s = 0.88 / pk;
            for i in 0..n { self.left[i] *= s; self.right[i] *= s; }
        }
        n
    }

    /// MASSIVE STACKED MULTI-FX LONG HALL ENGINE in Rust:
    /// Stereo Tape Ping-Pong Delay -> 2-Stage Input Allpass -> 8-Line Orthogonal Hadamard FDN Long Hall
    /// with deep chorus modulation + lush wet dominance!
    pub fn process_long_hall_inplace(&mut self, n: usize, sr: f32, rt60: f32, wet: f32, damp_hz: f32, mod_depth: f32) {
        let n = n.min(self.left.len()).min(self.right.len());
        if n == 0 { return; }
        let sr = clamp(sr, 4000.0, 96000.0);
        let rt60 = clamp(rt60, 0.8, 18.0);
        let wet = clamp(wet, 0.0, 1.0);
        // True drenched wet/dry balance: at wet=0.90, dry drops to 0.22 while hall swells huge!
        let dry = (1.0 - wet * 0.82).max(0.14);

        // Stage 1: Stereo Tape Ping-Pong Delay feeding into the Long Hall!
        let d_len_l = ((0.39 * sr) as usize).max(64);
        let d_len_r = ((0.58 * sr) as usize).max(64);
        let mut del_l = vec![0.0f32; d_len_l];
        let mut del_r = vec![0.0f32; d_len_r];
        let (mut di_l, mut di_r) = (0usize, 0usize);
        let (mut dlp_l, mut dlp_r) = (0.0f32, 0.0f32);

        // Stage 2: 8 mutually prime Long Hall FDN delay times (37ms..119ms — vast hall!)
        let base_ms: [f32; 8] = [37.3, 46.1, 55.7, 67.3, 79.7, 91.9, 105.1, 119.3];
        let mut bufs: Vec<Vec<f32>> = base_ms.iter().map(|&ms| vec![0.0f32; ((ms * sr / 1000.0) as usize).max(32) + 48]).collect();
        let mut wr_idx = [0usize; 8];
        let mut lp_st = [0.0f32; 8];
        let mut gains = [0.0f32; 8];
        for k in 0..8 {
            let dt = base_ms[k] / 1000.0;
            gains[k] = 10.0f32.powf(-3.0 * dt / rt60).min(0.995);
        }
        let damp_a = clamp(1.0 - (-TAU * clamp(damp_hz, 600.0, 14000.0) / sr).exp(), 0.02, 0.98);
        let inv_sr = 1.0 / sr;

        // 3-stage input allpass diffuser for ultra-silky cloud smear
        let ap_len = [
            ((7.3 * sr / 1000.0) as usize).max(16),
            ((12.7 * sr / 1000.0) as usize).max(24),
            ((19.1 * sr / 1000.0) as usize).max(32),
        ];
        let mut ap_l = [vec![0.0f32; ap_len[0]], vec![0.0f32; ap_len[1]], vec![0.0f32; ap_len[2]]];
        let mut ap_r = [vec![0.0f32; ap_len[0]], vec![0.0f32; ap_len[1]], vec![0.0f32; ap_len[2]]];
        let mut ap_i = [0usize; 3];

        for i in 0..n {
            let in_l = self.left[i];
            let in_r = self.right[i];
            let t = i as f32 * inv_sr;

            // 1. Ping-pong tape delay tap (clean headroom, zero harsh clipping)
            let tap_l = del_l[di_l];
            let tap_r = del_r[di_r];
            dlp_l += 0.24 * (tap_l - dlp_l);
            dlp_r += 0.24 * (tap_r - dlp_r);
            del_l[di_l] = clamp(in_l * 0.55 + dlp_r * 0.52, -2.0, 2.0);
            del_r[di_r] = clamp(in_r * 0.55 + dlp_l * 0.52, -2.0, 2.0);
            di_l = (di_l + 1) % d_len_l;
            di_r = (di_r + 1) % d_len_r;

            // Feed both direct + stereo delay taps into the diffuser + Long Hall!
            let (mut dl, mut dr) = (in_l * 0.55 + dlp_l * 0.48, in_r * 0.55 + dlp_r * 0.48);
            for s in 0..3 {
                let bl = ap_l[s][ap_i[s]]; let vl = dl - 0.65 * bl; ap_l[s][ap_i[s]] = vl; dl = bl + 0.65 * vl;
                let br = ap_r[s][ap_i[s]]; let vr = dr - 0.65 * br; ap_r[s][ap_i[s]] = vr; dr = br + 0.65 * vr;
                ap_i[s] = (ap_i[s] + 1) % ap_len[s];
            }

            // 2. Read 8 deeply modulated delay lines (lush chorused cathedral cloud)
            let mut x = [0.0f32; 8];
            for k in 0..8 {
                let len = bufs[k].len();
                let lfo = (TAU * (0.20 + k as f32 * 0.075) * t + k as f32 * 1.1).sin() * mod_depth * 9.0;
                let d_samp = (base_ms[k] * sr / 1000.0) + lfo;
                let r_pos = (wr_idx[k] as f32 - d_samp).rem_euclid(len as f32);
                let i0 = r_pos as usize % len;
                let i1 = (i0 + 1) % len;
                let frac = r_pos - (r_pos as usize as f32);
                let raw = bufs[k][i0] * (1.0 - frac) + bufs[k][i1] * frac;
                lp_st[k] += damp_a * (raw - lp_st[k]);
                x[k] = lp_st[k] * gains[k];
            }

            // 3. Orthogonal 8×8 Fast Walsh-Hadamard mixing matrix (100% linear — zero internal distortion!)
            let a0 = x[0] + x[1]; let a1 = x[0] - x[1]; let a2 = x[2] + x[3]; let a3 = x[2] - x[3];
            let a4 = x[4] + x[5]; let a5 = x[4] - x[5]; let a6 = x[6] + x[7]; let a7 = x[6] - x[7];
            let b0 = a0 + a2; let b1 = a1 + a3; let b2 = a0 - a2; let b3 = a1 - a3;
            let b4 = a4 + a6; let b5 = a5 + a7; let b6 = a4 - a6; let b7 = a5 - a7;
            let m = [
                (b0 + b4) * 0.353553, (b1 + b5) * 0.353553, (b2 + b6) * 0.353553, (b3 + b7) * 0.353553,
                (b0 - b4) * 0.353553, (b1 - b5) * 0.353553, (b2 - b6) * 0.353553, (b3 - b7) * 0.353553,
            ];

            for k in 0..8 {
                let inj = if k % 2 == 0 { dl } else { dr } * 0.28;
                bufs[k][wr_idx[k]] = clamp(m[k] + inj, -3.0, 3.0);
                wr_idx[k] = (wr_idx[k] + 1) % bufs[k].len();
            }

            let hall_l = (x[0] + x[2] - x[4] + x[6]) * 0.55;
            let hall_r = (x[1] - x[3] + x[5] + x[7]) * 0.55;
            let fx_l = hall_l * 1.15 + dlp_l * 0.24;
            let fx_r = hall_r * 1.15 + dlp_r * 0.24;
            self.left[i] = in_l * dry + fx_l * wet * 1.15;
            self.right[i] = in_r * dry + fx_r * wet * 1.15;
        }
        // Clean peak normalization (zero distortion, maximum crystal-clear dynamic range!)
        let mut pk = 0.0f32;
        for i in 0..n { pk = pk.max(self.left[i].abs()).max(self.right[i].abs()); }
        if pk > 0.90 {
            let s = 0.90 / pk;
            for i in 0..n { self.left[i] *= s; self.right[i] *= s; }
        }
    }

    /// 100% RUST/WASM PROCEDURAL DARK-DREAD TRACK COMPOSER + MULTI-CHANNEL MIXER + LONG HALL REVERB!
    /// Generates hundreds/millions of unique, never-repeating dark, dangerous, deadly, mysterious tracks
    /// from any `seed`. All voice synthesis, stereo mixing, escalation across Acts I..VI, and
    /// crystal-clean 18-second Hadamard Long Hall Reverb + dying reverb swell run natively in Rust!
    pub fn render_dread_track(&mut self, sr: f32, seed: u32, dur_sec: f32, darkness: f32, danger: f32) -> usize {
        let sr = clamp(sr, 11025.0, 48000.0);
        let dur_sec = clamp(dur_sec, 12.0, 120.0);
        let darkness = clamp(darkness, 0.0, 1.0);
        let danger = clamp(danger, 0.0, 1.0);
        let total = (dur_sec * sr) as usize;
        let mut mix_l = vec![0.0f32; total];
        let mut mix_r = vec![0.0f32; total];

        let mut rng = Rng::new(seed.wrapping_mul(0x9E37_79B9) ^ 0xDEAD_BEEF);
        let midi_f = |m: f32| -> f32 { 440.0 * 2.0f32.powf((m - 69.0) / 12.0) };

        // 1. Pick unique subterranean dark root (C2..G#2), PURE DEATH/MYSTERY scales (zero happy intervals!),
        //    deadly progressions, slow tempo (38..48 BPM), and a Wet<->Dry transition archetype (0..3).
        let root_midi = 36.0 + ((rng.next_u32() % 9) as f32); // C2..G#2 — tomb-deep!
        let scale_id = rng.next_u32() % 4;
        let scale: [i32; 8] = match scale_id {
            0 => [0, 1, 3, 4, 6, 8, 10, 11],  // Locrian Death (minor 2nd + tritone + dim 4th)
            1 => [0, 1, 3, 6, 7, 8, 11, 12],  // Phrygian Abyssal Tritone
            2 => [0, 1, 3, 5, 6, 8, 9, 11],   // Double-Flat Funeral Moll
            _ => [0, 2, 3, 5, 6, 8, 9, 11],   // Diminished Crypt Mystery
        };
        let prog_id = rng.next_u32() % 4;
        let prog_roots: [i32; 4] = match prog_id {
            0 => [0, 1, 6, -1],    // i -> bII -> tritone -> vii° (pure dread)
            1 => [0, 6, 1, 8],     // i -> tritone -> bII -> bVI (deadly)
            2 => [0, 3, 6, 1],     // i -> bIII -> tritone -> bII (mysterious tomb)
            _ => [0, -1, 1, 6],    // i -> vii° -> bII -> tritone (descending death)
        };
        let trans_mode = rng.next_u32() % 4; // 0=Wet->Dry->Explosion, 1=Dry->Wet->Vacuum->Climax, 2=Wet<->Dry Pendulum, 3=Tomb->DryAmbush->Collapse
        let bpm = 38.0 + rng.f32() * 10.0;
        let beat = 60.0 / bpm;
        let bar_dur = beat * 4.0;
        // Reserve final 28% of track for the HUGE 100% wet dying reverb swell!
        let active_dur = dur_sec * 0.72;
        let num_bars = ((active_dur / bar_dur) as usize).max(4);

        // Generate a haunting, sparse 5-note death-pluck motif unique to this seed
        let mut motif = [0usize; 5];
        for k in 0..5 { motif[k] = (rng.next_u32() as usize) % scale.len(); }

        // Helper: mix whatever is currently in self.left/self.right into mix_l/mix_r at time t0
        let add_to_mix = |mix_l: &mut [f32], mix_r: &mut [f32], src_l: &[f32], src_r: &[f32], len: usize, t0: f32, g: f32| {
            let off = (t0 * sr) as usize;
            let lim = len.min(total.saturating_sub(off));
            for i in 0..lim {
                mix_l[off + i] += src_l[i] * g;
                mix_r[off + i] += src_r[i] * g;
            }
        };

        // Helper: configure self.params for 6 ULTRA-DARK tomb/abyss instruments (all light tones heavily darkened!)
        let set_inst = |p: &mut [f32; 64], inst: u32, dark: f32| {
            for x in p.iter_mut() { *x = 0.0; }
            for k in 0..4 { p[32 + k] = 1.0 / ((k + 1) as f32).powf(1.35); }
            let d_cut = 1.0 - dark * 0.58;
            match inst {
                // 0: Subterranean Tomb Moog Bass (deep, menacing, dark)
                0 => {
                    p[0]=0.88; p[1]=-0.84; p[2]=0.94; p[3]=1.0; p[4]=9.0; p[5]=0.22;
                    p[6]=1.0; p[7]=6.0; p[8]=14.0; p[9]=1.0; p[10]=0.20; p[11]=1.0;
                    p[15]=0.42; p[17]=145.0 * d_cut + 55.0; p[18]=3.4; p[19]=220.0;
                    p[20]=0.03; p[21]=0.7; p[22]=0.82; p[23]=0.60; p[24]=0.30; p[25]=0.14; p[29]=0.30; p[31]=-1.0;
                }
                // 1: Shadowed Death Pluck (dark, muffled, eerie — zero bright chimes)
                1 => {
                    p[0]=0.76; p[1]=-0.72; p[2]=0.55; p[3]=2.0; p[4]=8.0; p[5]=0.34;
                    p[6]=1.0; p[7]=6.0; p[8]=42.0; p[9]=2.0; p[10]=0.12; p[11]=0.32; p[13]=0.35; p[14]=0.04;
                    p[15]=0.22; p[17]=420.0 * d_cut + 110.0; p[18]=2.8; p[19]=520.0;
                    p[20]=0.008; p[21]=0.85; p[22]=0.04; p[23]=0.75; p[24]=0.36; p[25]=0.10; p[26]=0.06; p[29]=0.85;
                }
                // 2: Graveyard Tape Fog Pad (hollow, dark, ghostly)
                2 => {
                    p[0]=0.50; p[1]=-0.70; p[2]=0.92; p[3]=6.0; p[4]=2.0; p[5]=0.38;
                    p[6]=1.0; p[7]=10.0; p[8]=12.0; p[9]=1.5; p[10]=1.4; p[11]=0.45; p[12]=0.05; p[14]=0.06;
                    p[15]=0.18; p[17]=620.0 * d_cut + 130.0; p[18]=1.9; p[19]=320.0;
                    p[20]=0.90; p[21]=1.2; p[22]=0.84; p[23]=1.0; p[24]=0.28; p[25]=0.18; p[26]=0.12; p[29]=0.96;
                }
                // 3: Crypt Pipe Organ of Death (darkened low reeds)
                3 => {
                    p[0]=0.90; p[1]=-0.45; p[2]=0.45; p[3]=5.0; p[4]=2.0; p[5]=0.32;
                    p[6]=1.0; p[7]=6.0; p[11]=0.72; p[14]=0.08; p[15]=0.22;
                    p[17]=880.0 * d_cut + 180.0; p[18]=1.3; p[19]=260.0;
                    p[20]=0.14; p[21]=0.4; p[22]=0.90; p[23]=0.85; p[29]=0.88;
                }
                // 4: Abyssal Ghost Choir (hollow dark vowels, zero bright shimmer)
                4 => {
                    p[0]=0.42; p[1]=-0.55; p[2]=0.96; p[3]=4.0; p[4]=5.0; p[5]=0.48;
                    p[6]=1.0; p[7]=10.0; p[11]=0.30; p[12]=0.05; p[14]=0.18;
                    p[17]=780.0 * d_cut + 160.0; p[18]=1.6; p[19]=380.0;
                    p[20]=0.88; p[21]=1.1; p[22]=0.88; p[23]=1.1; p[24]=4.2; p[26]=0.14; p[29]=1.0;
                }
                // 5: Deadly War Horn / Dread Brass (low, ominous, guttural)
                _ => {
                    p[0]=0.70; p[1]=-0.35; p[2]=0.92; p[3]=7.0; p[4]=1.0; p[5]=0.28;
                    p[6]=1.0; p[7]=8.0; p[8]=70.0; p[9]=1.0; p[10]=0.45; p[11]=0.68;
                    p[15]=0.38; p[17]=540.0 * d_cut + 140.0; p[18]=2.4; p[19]=980.0;
                    p[20]=0.24; p[21]=0.7; p[22]=0.76; p[23]=0.75; p[24]=3.4; p[26]=0.12; p[29]=0.82; p[31]=-1.0;
                }
            }
        };

        // 2. Render & Mix Bar-by-Bar with Evolving Death Escalation + Iron Shield Block Cathedral Impacts!
        for bar in 0..num_bars {
            let t_bar = 0.2 + (bar as f32) * bar_dur;
            let frac = (bar as f32) / (num_bars.max(1) as f32);
            let lvl = clamp(0.18 + frac * 0.85 * (0.7 + danger * 0.45), 0.15, 1.0);
            let pr = prog_roots[bar % 4] as f32;
            let chord_root = root_midi + pr;

            // Sudden vacuum drop right before the final death climax (bar == num_bars - 2)!
            let is_vacuum = num_bars >= 6 && bar == num_bars - 2;

            // Subterranean Dark Moog Bass (drops octave deeper as dread builds!)
            if !is_vacuum {
                let bass_m = chord_root - if lvl > 0.50 { 12.0 } else { 0.0 };
                set_inst(&mut self.params, 0, darkness);
                let n = self.render_voice(sr, midi_f(bass_m), bar_dur * 0.92, 0.88, seed.wrapping_add(bar as u32));
                add_to_mix(&mut mix_l, &mut mix_r, &self.left, &self.right, n, t_bar, 0.28 + lvl * 0.14);
            }

            // Shadowed Death Plucks (darker octave, sparse & haunting — stays exposed during vacuum!)
            set_inst(&mut self.params, 1, darkness);
            let pluck_steps = if is_vacuum { 2 } else if lvl > 0.7 { 4 } else { 3 };
            for k in 0..pluck_steps {
                let deg = (motif[(k + bar) % 5] + if bar % 2 == 1 && k == 2 { 1 } else { 0 }) % scale.len();
                let pm = chord_root + 12.0 + (scale[deg] as f32);
                let tp = t_bar + (k as f32) * beat * (if pluck_steps == 4 { 0.95 } else { 1.35 });
                let n = self.render_voice(sr, midi_f(pm), 1.8, if k == 0 { 0.82 } else { 0.58 }, seed.wrapping_add((bar * 17 + k) as u32));
                add_to_mix(&mut mix_l, &mut mix_r, &self.left, &self.right, n, tp, 0.24 + lvl * 0.07);
            }

            // Act II+ (lvl > 0.30): Graveyard Tape Fog with TRITONE & MINOR-2ND death tension (zero happy chords!)
            if !is_vacuum && lvl > 0.30 {
                set_inst(&mut self.params, 2, darkness);
                let chord_ivs: [f32; 3] = if bar % 2 == 0 { [0.0, 3.0, 6.0] } else { [0.0, 1.0, 6.0] };
                for (ci, &iv) in chord_ivs.iter().enumerate() {
                    let n = self.render_voice(sr, midi_f(chord_root + 12.0 + iv), bar_dur * 1.02, 0.62, seed.wrapping_add((bar * 31 + ci) as u32));
                    add_to_mix(&mut mix_l, &mut mix_r, &self.left, &self.right, n, t_bar + ci as f32 * 0.16, 0.11 + lvl * 0.06);
                }
            }

            // Act III+ (lvl > 0.48): Timpani Heartbeat + Signature IRON SHIELD BLOCK Cathedral Slam + Funeral Bell!
            if !is_vacuum && lvl > 0.48 {
                let n = self.render_drum(sr, 6, 0.72, 2.2, 0.85, seed.wrapping_add(bar as u32 + 500));
                add_to_mix(&mut mix_l, &mut mix_r, &self.left, &self.right, n, t_bar, 0.26 + danger * 0.16);
                // Iron Shield Block heavy metallic cathedral slam on transition / dread accents!
                if bar % 2 == 1 || bar == num_bars - 1 {
                    let n_sh = self.render_sfx(sr, 3, 0.78 + rng.f32() * 0.06, 0.58, 0.80, 0.56, 0.66, seed.wrapping_add(bar as u32 + 650));
                    add_to_mix(&mut mix_l, &mut mix_r, &self.left, &self.right, n_sh, t_bar + beat * 2.0, 0.20 + danger * 0.10);
                }
                if bar % 2 == 0 {
                    let n = self.render_sfx(sr, 3, 0.31 + (rng.f32() * 0.04), 3.4, 0.96, 0.04, 0.24, seed.wrapping_add(bar as u32 + 700));
                    add_to_mix(&mut mix_l, &mut mix_r, &self.left, &self.right, n, t_bar + 0.06, 0.15 + lvl * 0.07);
                }
            }

            // Act IV+ (lvl > 0.66): Crypt Pipe Organ + Abyssal Ghost Choir (tritone harmony!)
            if !is_vacuum && lvl > 0.66 {
                set_inst(&mut self.params, 3, darkness);
                let n = self.render_voice(sr, midi_f(chord_root), bar_dur * 1.05, 0.76, seed.wrapping_add(bar as u32 + 900));
                add_to_mix(&mut mix_l, &mut mix_r, &self.left, &self.right, n, t_bar + 0.05, 0.18 + danger * 0.08);

                set_inst(&mut self.params, 4, darkness);
                let n = self.render_voice(sr, midi_f(chord_root + 6.0), bar_dur * 1.10, 0.70, seed.wrapping_add(bar as u32 + 1100));
                add_to_mix(&mut mix_l, &mut mix_r, &self.left, &self.right, n, t_bar + 0.22, 0.15 + lvl * 0.08);
            }

            // Act V Apex (lvl > 0.82): Deadly War Horn Brass!
            if !is_vacuum && lvl > 0.82 && (bar % 2 == 0 || bar == num_bars - 1) {
                set_inst(&mut self.params, 5, darkness);
                let n = self.render_voice(sr, midi_f(chord_root + 12.0), bar_dur * 0.92, 0.84, seed.wrapping_add(bar as u32 + 1300));
                add_to_mix(&mut mix_l, &mut mix_r, &self.left, &self.right, n, t_bar + 0.10, 0.22 + danger * 0.10);
            }
        }

        // Final lone Iron Shield Block + dying dark pluck right before the 100% wet dying reverb swell!
        let n_sh_fin = self.render_sfx(sr, 3, 0.79, 0.62, 0.82, 0.56, 0.64, seed.wrapping_add(8888));
        add_to_mix(&mut mix_l, &mut mix_r, &self.left, &self.right, n_sh_fin, active_dur - 0.15, 0.24);
        set_inst(&mut self.params, 1, darkness);
        let n_fin = self.render_voice(sr, midi_f(root_midi + 12.0), 2.2, 0.70, seed.wrapping_add(9999));
        add_to_mix(&mut mix_l, &mut mix_r, &self.left, &self.right, n_fin, active_dur, 0.24);

        // 3. Preserve DRY master, then compute DOUBLE-STACKED 18s LONG HALL WET master,
        //    and crossfade dynamically between DRY <-> WET using the seed's cinematic transition curve!
        let dry_l = mix_l.clone();
        let dry_r = mix_r.clone();
        self.ensure_len(total);
        self.left[..total].copy_from_slice(&mix_l);
        self.right[..total].copy_from_slice(&mix_r);
        let damp_hz = 2100.0 - darkness * 950.0;
        self.process_long_hall_inplace(total, sr, 15.0, 0.96, damp_hz, 0.86);
        self.process_long_hall_inplace(total, sr, 18.0, 0.94, damp_hz * 0.78, 0.70);

        // Dynamic Wet <-> Dry transition envelope + smooth 2.5s fade-out at end
        let active_n = (active_dur * sr) as usize;
        let fade_n = ((2.5 * sr) as usize).min(total);
        let mut pk = 0.0f32;
        for i in 0..total {
            let p = (i as f32) / (active_n.max(1) as f32); // 0..1 during active music, >1 during dying swell
            let wet_mix = if p >= 1.0 {
                1.0 // Final dying reverb swell is 100% pure wet abyss!
            } else {
                match trans_mode {
                    // 0: Starts 95% Wet Ghostly Void -> sucks Dry (26%) close-up -> explodes 96% Wet!
                    0 => if p < 0.28 { 0.95 - (p / 0.28) * 0.69 } else if p < 0.52 { 0.26 + ((p - 0.28) / 0.24) * 0.70 } else if p > 0.76 && p < 0.86 { 0.22 } else { 0.94 },
                    // 1: Starts Bone-Dry (22%) Stalker -> melts into 95% Wet Hall -> sudden Dry vacuum -> 98% Wet Climax!
                    1 => if p < 0.35 { 0.22 + (p / 0.35) * 0.73 } else if p > 0.74 && p < 0.85 { 0.18 } else { 0.95 },
                    // 2: Hypnotic Wet <-> Dry Breathing Pendulum (25% <-> 96%!)
                    2 => 0.60 + 0.36 * (TAU * p * 3.0).cos(),
                    // 3: Submerged Wet Tomb -> Dry Iron Shield Ambush (mid) -> Colossal Wet Collapse
                    _ => if p < 0.42 { 0.92 } else if p < 0.62 { 0.20 } else { 0.96 },
                }
            };
            let dry_mix = (1.0 - wet_mix) * 0.88;
            let mut l = dry_l[i] * dry_mix + self.left[i] * wet_mix;
            let mut r = dry_r[i] * dry_mix + self.right[i] * wet_mix;
            if i >= total - fade_n {
                let f = 1.0 - ((i - (total - fade_n)) as f32 / fade_n as f32);
                l *= f * f;
                r *= f * f;
            }
            self.left[i] = l;
            self.right[i] = r;
            pk = pk.max(l.abs()).max(r.abs());
        }
        if pk > 0.90 {
            let s = 0.90 / pk;
            for i in 0..total { self.left[i] *= s; self.right[i] *= s; }
        }
        total
    }

    /// EXPERIMENTAL DARK DRUM & BASS EVOLVING DREAD ENGINE (100% Rust/WASM):
    /// - Huge evolving Subterranean Moog Bass that gets LOUDER, MORE DISTORTED, and FILTER-SWEPT over time!
    /// - Dark Drum & Bass breakbeat (punchy sub-kick, crisp snare, ghost hats, Iron Shield Cathedral accents).
    /// - Real Sidechain Pumping Compressor driven by the Kick & Snare envelope so the mix hits HARD and LOUD!
    /// - Ends in a massive 100% wet dying cathedral reverb swell.
    pub fn render_dnb_dread(&mut self, sr: f32, seed: u32, dur_sec: f32, darkness: f32, danger: f32) -> usize {
        let sr = clamp(sr, 11025.0, 48000.0);
        let dur_sec = clamp(dur_sec, 12.0, 120.0);
        let darkness = clamp(darkness, 0.0, 1.0);
        let danger = clamp(danger, 0.0, 1.0);
        let total = (dur_sec * sr) as usize;

        // Separate stems so we can distort/filter the bass, reverb the dread atmosphere, and SIDECHAIN-PUMP them against the drums!
        let mut bass_l = vec![0.0f32; total];
        let mut bass_r = vec![0.0f32; total];
        let mut atmo_l = vec![0.0f32; total];
        let mut atmo_r = vec![0.0f32; total];
        let mut drum_l = vec![0.0f32; total];
        let mut drum_r = vec![0.0f32; total];
        let mut sc_trig = vec![0.0f32; total]; // Sidechain trigger impulse bus (kick + snare!)

        let mut rng = Rng::new(seed.wrapping_mul(0x85EB_CA6B) ^ 0xCAFE_BABE);
        let midi_f = |m: f32| -> f32 { 440.0 * 2.0f32.powf((m - 69.0) / 12.0) };

        let root_midi = 36.0 + ((rng.next_u32() % 7) as f32); // C2..F#2
        let scale: [i32; 8] = match rng.next_u32() % 3 {
            0 => [0, 1, 3, 4, 6, 8, 10, 11],
            1 => [0, 1, 3, 6, 7, 8, 11, 12],
            _ => [0, 1, 3, 5, 6, 8, 9, 11],
        };
        let prog_roots: [i32; 4] = [0, 1, 6, -1];
        let bpm = 162.0 + rng.f32() * 10.0; // Dark Neuro/Ambient DnB tempo (162..172 BPM)!
        let beat = 60.0 / bpm;
        let bar_dur = beat * 4.0;
        let active_dur = dur_sec * 0.76;
        let num_bars = ((active_dur / bar_dur) as usize).max(8);

        let add_bus = |bl: &mut [f32], br: &mut [f32], sl: &[f32], sr_b: &[f32], len: usize, t0: f32, g: f32| {
            let off = (t0 * sr) as usize;
            let lim = len.min(total.saturating_sub(off));
            for i in 0..lim {
                bl[off + i] += sl[i] * g;
                br[off + i] += sr_b[i] * g;
            }
        };

        // Render exact Act I Dread atmosphere (spacious Moog + haunting dark plucks + fog) + rolling DnB drums!
        for bar in 0..num_bars {
            let t_bar = 0.1 + bar as f32 * bar_dur;
            let frac = bar as f32 / num_bars.max(1) as f32;
            let lvl = clamp(0.28 + frac * 0.72 * (0.75 + danger * 0.30), 0.25, 1.0);
            let chord_root = root_midi + prog_roots[(bar / 4) % 4] as f32;

            // 1. EXACT ACT I SUBTERRANEAN MOOG BASS (long 4-bar hypnotic sustain, grows louder & richer over time!)
            if bar % 4 == 0 {
                for x in self.params.iter_mut() { *x = 0.0; }
                for k in 0..4 { self.params[32 + k] = 1.0 / ((k + 1) as f32).powf(1.25); }
                self.params[0]=0.88; self.params[1]=-0.78; self.params[2]=0.94; self.params[3]=1.0; self.params[4]=9.0; self.params[5]=0.26;
                self.params[6]=1.0; self.params[7]=8.0; self.params[8]=18.0; self.params[9]=1.0; self.params[10]=0.22; self.params[11]=1.0;
                self.params[15]=0.44; self.params[17]=130.0 + lvl * 240.0; self.params[18]=3.2; self.params[19]=260.0 * lvl;
                self.params[20]=0.04; self.params[21]=0.9; self.params[22]=0.86; self.params[23]=0.85; self.params[29]=0.35; self.params[31]=-1.0;
                let n = self.render_voice(sr, midi_f(chord_root), bar_dur * 3.92, 0.92, seed.wrapping_add(bar as u32));
                add_bus(&mut bass_l, &mut bass_r, &self.left, &self.right, n, t_bar, 0.56 + lvl * 0.42);
            }

            // 2. EXACT ACT I SPARSE MYSTERIOUS DARK PLUCKS + GHOSTLY TAPE FOG (every 2 bars, drenched in 16s hall!)
            if bar % 2 == 0 {
                for x in self.params.iter_mut() { *x = 0.0; }
                for k in 0..4 { self.params[32 + k] = 1.0 / ((k + 1) as f32).powf(1.35); }
                self.params[0]=0.74; self.params[1]=-0.72; self.params[2]=0.55; self.params[3]=2.0; self.params[4]=8.0; self.params[5]=0.34;
                self.params[6]=1.0; self.params[11]=0.30; self.params[13]=0.35;
                self.params[17]=390.0 * (1.0 - darkness * 0.45) + 120.0; self.params[18]=2.7; self.params[19]=480.0;
                self.params[20]=0.008; self.params[21]=0.90; self.params[22]=0.04; self.params[23]=0.85; self.params[29]=0.88;
                // Sparse haunting 3-note Act I pluck phrase
                for k in 0..3 {
                    let deg = (bar / 2 + k * 2) % scale.len();
                    let n = self.render_voice(sr, midi_f(chord_root + 12.0 + scale[deg] as f32), 1.9, if k == 0 { 0.84 } else { 0.60 }, seed.wrapping_add((bar * 19 + k) as u32));
                    add_bus(&mut atmo_l, &mut atmo_r, &self.left, &self.right, n, t_bar + k as f32 * beat * 2.5, 0.28 + lvl * 0.08);
                }
            }
            // Subtle dark tape fog pad bed every 4 bars
            if bar % 4 == 0 {
                for x in self.params.iter_mut() { *x = 0.0; }
                for k in 0..4 { self.params[32 + k] = 1.0 / ((k + 1) as f32).powf(1.4); }
                self.params[0]=0.48; self.params[1]=-0.72; self.params[2]=0.92; self.params[3]=6.0; self.params[4]=2.0; self.params[5]=0.36;
                self.params[6]=1.0; self.params[11]=0.45; self.params[17]=540.0 * (1.0 - darkness * 0.45) + 120.0; self.params[18]=1.8;
                self.params[20]=0.95; self.params[21]=1.4; self.params[22]=0.82; self.params[23]=1.2; self.params[29]=0.96;
                for &iv in &[0.0f32, 3.0, 6.0] {
                    let n = self.render_voice(sr, midi_f(chord_root + 12.0 + iv), bar_dur * 3.8, 0.56, seed.wrapping_add((bar * 7 + iv as usize) as u32));
                    add_bus(&mut atmo_l, &mut atmo_r, &self.left, &self.right, n, t_bar + 0.15, 0.11 + lvl * 0.05);
                }
            }
            // Distant Iron Shield Cathedral accent every 8 bars!
            if bar % 8 == 0 && bar > 0 {
                let n_sh = self.render_sfx(sr, 3, 0.80, 0.60, 0.82, 0.56, 0.64, seed.wrapping_add(bar as u32 + 900));
                add_bus(&mut atmo_l, &mut atmo_r, &self.left, &self.right, n_sh, t_bar, 0.28);
            }

            // 3. ATMOSPHERIC DARK DRUM & BASS BREAKBEAT (clean 2-bar Act I intro, then rolling DnB pocket!)
            if bar >= 2 {
                // Classic liquid/dark DnB two-step kick (beat 0 & syncopated beat 2.5)
                for &kb in &[0.0f32, 2.5] {
                    let tk = t_bar + kb * beat;
                    let n = self.render_drum(sr, 1, 0.88, 0.34, 0.92, seed.wrapping_add(bar as u32 + 10));
                    add_bus(&mut drum_l, &mut drum_r, &self.left, &self.right, n, tk, 0.82);
                    let idx = (tk * sr) as usize;
                    if idx < total { sc_trig[idx] = 1.0; }
                }
                // Tight crisp DnB snare on beats 1 and 3 (+ ghost snare on 3.75 every 2nd bar!)
                for &sb in &[1.0f32, 3.0] {
                    let ts = t_bar + sb * beat;
                    let n = self.render_drum(sr, 2, 1.12, 0.24, 0.88, seed.wrapping_add(bar as u32 + 20));
                    add_bus(&mut drum_l, &mut drum_r, &self.left, &self.right, n, ts, 0.72);
                    let idx = (ts * sr) as usize;
                    if idx < total { sc_trig[idx] = sc_trig[idx].max(0.72); }
                }
                if bar % 2 == 1 {
                    let tg = t_bar + 3.75 * beat;
                    let n = self.render_drum(sr, 2, 1.25, 0.14, 0.65, seed.wrapping_add(bar as u32 + 30));
                    add_bus(&mut drum_l, &mut drum_r, &self.left, &self.right, n, tg, 0.34);
                }
                // Soft rolling 8th-note shuffle hats
                for h in 0..8 {
                    let th = t_bar + h as f32 * beat * 0.5;
                    let n = self.render_drum(sr, 4, 1.18, 0.08, 0.60, seed.wrapping_add((bar * 13 + h) as u32));
                    add_bus(&mut drum_l, &mut drum_r, &self.left, &self.right, n, th, if h % 2 == 0 { 0.22 } else { 0.13 });
                }
            }
        }

        // 4. Drench atmosphere bus in HUGE 16s Cathedral Long Hall Reverb
        self.ensure_len(total);
        self.left[..total].copy_from_slice(&atmo_l);
        self.right[..total].copy_from_slice(&atmo_r);
        self.process_long_hall_inplace(total, sr, 16.0, 0.94, 2200.0 - darkness * 800.0, 0.84);
        atmo_l.copy_from_slice(&self.left[..total]);
        atmo_r.copy_from_slice(&self.right[..total]);

        // 5. EVOLVING DISTORTION + DYNAMIC FILTER SWEEP ON BASS + REAL SIDECHAIN PUMPING + LOUD MASTER!
        let (mut svf_bl, mut svf_br) = (Svf::default(), Svf::default());
        let mut sc_env = 0.0f32;
        let sc_rel = (-1.0 / (0.145 * sr)).exp(); // snappy 145ms DnB sidechain release
        let active_n = (active_dur * sr) as usize;
        let fade_n = ((2.5 * sr) as usize).min(total);
        let inv_sr = 1.0 / sr;

        for i in 0..total {
            let p = clamp(i as f32 / active_n.max(1) as f32, 0.0, 1.0);
            let t = i as f32 * inv_sr;
            // Sidechain envelope follower (instant attack on kick/snare, smooth 145ms pump release)
            if sc_trig[i] > sc_env { sc_env = sc_trig[i]; } else { sc_env *= sc_rel; }
            let duck_bass = 1.0 - sc_env * 0.72; // strong pumping duck on bass!
            let duck_atmo = 1.0 - sc_env * 0.65; // hall reverb breathes with the kick & snare!

            // Bass distortion & resonant filter swell over time (pulsing louder in climax moments!)
            let swell = 0.5 + 0.5 * (TAU * t * 0.22).sin(); // slow dramatic filter openings!
            let bass_drv = 1.6 + p * 5.2 + swell * 2.2 * p; // gets MUCH more distorted over time!
            let bass_cut = clamp(160.0 + p * 820.0 + swell * 950.0 * (0.35 + p * 0.65), 110.0, sr * 0.35);
            let bl_d = fast_tanh((bass_l[i] + 0.18 * p * bass_l[i] * bass_l[i]) * bass_drv);
            let br_d = fast_tanh((bass_r[i] + 0.18 * p * bass_r[i] * bass_r[i]) * bass_drv);
            let bl_f = svf_bl.process(bl_d, bass_cut, 1.8 + swell * 1.4, sr, 0) * (0.95 + p * 0.55 + swell * 0.35) * duck_bass;
            let br_f = svf_br.process(br_d, bass_cut * 1.03, 1.8 + swell * 1.4, sr, 0) * (0.95 + p * 0.55 + swell * 0.35) * duck_bass;

            // Combine sidechained Bass + sidechained Huge Hall Atmosphere + Punchy Drums -> LOUD Master Limiter!
            let mut l = (bl_f * 0.85 + atmo_l[i] * 0.72 * duck_atmo + drum_l[i] * 0.92) * 1.45;
            let mut r = (br_f * 0.85 + atmo_r[i] * 0.72 * duck_atmo + drum_r[i] * 0.92) * 1.45;
            // Clean punchy mastering soft-limiter (LOUD, zero harsh digital clipping!)
            l = fast_tanh(l) * 0.94;
            r = fast_tanh(r) * 0.94;
            if i >= total - fade_n {
                let f = 1.0 - ((i - (total - fade_n)) as f32 / fade_n as f32);
                l *= f * f;
                r *= f * f;
            }
            self.left[i] = l;
            self.right[i] = r;
        }
        total
    }

    /// Universal Procedural Block Material & Footstep Physics Engine.
    /// material (0..15):
    ///   0=Stone, 1=Duskstone, 2=Wood, 3=Planks, 4=Grass, 5=Dirt/Mud, 6=Gravel, 7=Sand,
    ///   8=Snow, 9=Ice, 10=Glass, 11=Metal, 12=Crystal, 13=Leaves, 14=Wool, 15=Slime/Water
    /// action (0..4): 0=Footstep, 1=Dig/Hit, 2=Break/Shatter, 3=Place, 4=Heavy Land
    pub fn render_material(&mut self, sr: f32, material: u32, action: u32, intensity: f32, pitch: f32, seed: u32) -> usize {
        let max_n = ((0.85 * clamp(sr, 4000.0, 96000.0)) as usize).max(1024);
        self.ensure_len(max_n);
        return foley::render_physical_material(&mut self.left[..max_n], &mut self.right[..max_n], sr, material, action, intensity, pitch, seed);
    }

    #[allow(dead_code)]
    fn _legacy_render_material(&mut self, sr: f32, material: u32, action: u32, intensity: f32, pitch: f32, seed: u32) -> usize {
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

        // 4-STAGE CHAINED SELF-CONVOLUTION + NONLINEAR DISTORTION BREAKUP
        // Turns synthetic impacts into realistic cascading fractures, tumbling rubble & scattering shards!
        if action == 2 || action == 4 || action == 1 {
            let stages: usize = if action == 2 { 3 } else { 2 };
            let mut cur_l = self.left[..n].to_vec();
            let mut cur_r = self.right[..n].to_vec();
            let mut nxt_l = vec![0.0f32; n];
            let mut nxt_r = vec![0.0f32; n];

            // Material-dependent scatter span (ms) and nonlinear fracture grit
            let (span_ms, base_drv, is_brittle) = match material {
                9 | 10 | 12 => (68.0f32, 2.4f32, true),  // Glass, Ice, Crystal: bright cascading shards
                0 | 1 | 6   => (52.0,    3.1,    false), // Stone, Duskstone, Gravel: heavy crumbling rubble
                2 | 3       => (44.0,    2.8,    false), // Wood, Planks: snapping splinters
                11          => (58.0,    2.6,    true),  // Metal: clangorous fractured echoes
                _           => (38.0,    2.2,    false), // Earth, Sand, Snow, Leaves, Wool, Slime
            };

            for stg in 0..stages {
                let taps = if action == 2 { 10usize } else { 6usize };
                let mut tap_d = [0usize; 10];
                let mut tap_gl = [0.0f32; 10];
                let mut tap_gr = [0.0f32; 10];
                let stg_span = span_ms * (0.45 + stg as f32 * 0.65);
                for k in 0..taps {
                    let frac = (k as f32 + 0.35 + rng.f32() * 0.55) / (taps as f32);
                    let ms = (0.7 + frac * frac * stg_span).max(0.5);
                    tap_d[k] = ((ms * sr) / 1000.0) as usize;
                    let dec = (-frac * (if is_brittle { 1.35 } else { 1.85 })).exp();
                    let sign = if k % 2 == 0 { 1.0 } else { -1.0 };
                    let pan = rng.signed() * 0.72;
                    let g = (0.36 / (1.0 + stg as f32 * 0.35)) * dec;
                    tap_gl[k] = g * sign * (0.65 - pan * 0.35);
                    tap_gr[k] = g * -sign * (0.65 + pan * 0.35);
                }

                // Stage A: Convolve current buffer with sparse fracture/debris IR (chaining into itself!)
                let drv = base_drv * (1.0 + stg as f32 * 0.45) * (if action == 2 { 1.25 } else { 0.85 });
                let mut pk = 0.0f32;
                for i in 0..n {
                    let mut sl = cur_l[i] * 0.72;
                    let mut sr_v = cur_r[i] * 0.72;
                    for k in 0..taps {
                        let d = tap_d[k];
                        if i >= d {
                            sl += cur_l[i - d] * tap_gl[k];
                            sr_v += cur_r[i - d] * tap_gr[k];
                        }
                    }
                    // Stage B: Nonlinear asymmetric fracture distortion (breaks smooth waves into jagged debris)
                    let dl = fast_tanh((sl + 0.16 * sl * sl.abs()) * drv);
                    let dr = fast_tanh((sr_v - 0.14 * sr_v * sr_v.abs()) * drv);
                    // Preserve natural envelope decay
                    let t = i as f32 * inv_sr;
                    let env = clamp((base_dur - t) / 0.045, 0.0, 1.0);
                    nxt_l[i] = dl * env;
                    nxt_r[i] = dr * env;
                    pk = pk.max(nxt_l[i].abs()).max(nxt_r[i].abs());
                }
                if pk > 0.92 {
                    let sc = 0.92 / pk;
                    for i in 0..n { nxt_l[i] *= sc; nxt_r[i] *= sc; }
                }
                cur_l.copy_from_slice(&nxt_l);
                cur_r.copy_from_slice(&nxt_r);
            }
            self.left[..n].copy_from_slice(&cur_l);
            self.right[..n].copy_from_slice(&cur_r);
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
                // 1: Deep Northern Forest Breeze & Sunlit Canopy Rustle (stereo-swaying trees + warm air)
                1 => {
                    let sway_l = 0.45 + 0.55 * (0.5 + 0.5 * (cyc + 0.2).sin()) * (0.75 + 0.25 * (cyc * 2.0).cos());
                    let sway_r = 0.45 + 0.55 * (0.5 + 0.5 * (cyc + 1.9).sin()) * (0.75 + 0.25 * (cyc * 2.0 + 1.1).cos());
                    // Warm pine/birch canopy airflow (380-1100 Hz)
                    let air_l = svf_l.process(wl, 360.0 + sway_l * (420.0 + bright * 380.0), 1.4, sr, 1) * sway_l * 0.42;
                    let air_r = svf_r.process(wr, 390.0 + sway_r * (420.0 + bright * 380.0), 1.4, sr, 1) * sway_r * 0.42;
                    // Delicate leaf rustle shimmer (2400-4600 Hz bandpass, never harsh hiss)
                    let leaf_l = svf2_l.process(wl, 2600.0 + sway_l * (1400.0 * bright), 1.6, sr, 1) * sway_l * sway_l * 0.22;
                    let leaf_r = svf2_r.process(wr, 2850.0 + sway_r * (1400.0 * bright), 1.6, sr, 1) * sway_r * sway_r * 0.22;
                    l = air_l + leaf_l + b1_l * 1.4 * sway_l;
                    r = air_r + leaf_r + b1_r * 1.4 * sway_r;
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

