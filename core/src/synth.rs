//! Aetherplant Parametric Modular Synth, Bio-Acoustic Bird Syrinx, Game SFX, and Heavenly Shimmer Reverb IR
//! compiled to wasm32 with a flat C ABI (zero dependencies, zero allocations per sample).
//!
//! Used in real time by Emberwild's Web Audio engine (`src/audio/aetherplant.js`) and the
//! standalone Aetherplant Phase Plant-style synthesizer studio (`aetherplant.html`).

use core::f32::consts::PI;

const TAU: f32 = 2.0 * PI;

/// Fast deterministic PRNG (xorshift32) returning [-1.0, 1.0].
#[derive(Clone, Copy)]
pub struct Rng(pub u32);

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
    pub fn next_f32(&mut self) -> f32 {
        (self.next_u32() as f32) * (1.0 / 4294967295.0)
    }
    #[inline]
    pub fn signed(&mut self) -> f32 {
        self.next_f32() * 2.0 - 1.0
    }
}

#[inline]
fn clamp(x: f32, a: f32, b: f32) -> f32 {
    if x < a { a } else if x > b { b } else { x }
}

#[inline]
fn fast_tanh(x: f32) -> f32 {
    let x = clamp(x, -4.5, 4.5);
    let x2 = x * x;
    x * (27.0 + x2) / (27.0 + 9.0 * x2)
}

#[inline]
fn wavefold(x: f32, drive: f32) -> f32 {
    let g = 1.0 + drive * 9.0;
    (x * g).sin() * 0.8 + fast_tanh(x * g * 0.5) * 0.25
}

/// 2-pole Chamberlin State-Variable Filter (LP, BP, HP, Notch).
#[derive(Clone, Copy, Default)]
struct Svf {
    low: f32,
    band: f32,
}

impl Svf {
    #[inline]
    fn process(&mut self, input: f32, cutoff: f32, q: f32, sr: f32, mode: u32) -> f32 {
        let f = clamp(2.0 * (PI * clamp(cutoff, 25.0, sr * 0.42) / sr).sin(), 0.001, 0.92);
        let damp = clamp(1.0 / clamp(q, 0.4, 18.0), 0.05, 2.0);
        let high = input - self.low - damp * self.band;
        self.band += f * high;
        self.low += f * self.band;
        // Soft-limit internal state for stability at high resonance
        self.band = clamp(self.band, -4.0, 4.0);
        self.low = clamp(self.low, -4.0, 4.0);
        match mode {
            1 => self.band,
            2 => high,
            3 => self.low + high, // notch
            _ => self.low,
        }
    }
}

/// Evaluate one of 8 procedural wavetables at phase p in [0, 1).
#[inline]
fn eval_wavetable(table: u32, p: f32) -> f32 {
    let ph = p * TAU;
    match table {
        // 0: Pure Sine
        0 => ph.sin(),
        // 1: Warm Analog Saw (band-softened)
        1 => {
            let mut s = 0.0f32;
            for k in 1..=8 {
                let kf = k as f32;
                s += (ph * kf).sin() / kf;
            }
            s * 0.62
        }
        // 2: Hollow Square / Clarinet (odd harmonics)
        2 => {
            let mut s = 0.0f32;
            for k in [1.0f32, 3.0, 5.0, 7.0, 9.0] {
                s += (ph * k).sin() / k;
            }
            s * 0.78
        }
        // 3: Glass Crystal (bell-like upper partials)
        3 => {
            ph.sin() * 0.55
                + (ph * 2.0).sin() * 0.28
                + (ph * 3.0).sin() * 0.14
                + (ph * 5.0).sin() * 0.18
                + (ph * 7.0).sin() * 0.09
        }
        // 4: Vocal Formant ("Aah/Ooh")
        4 => {
            ph.sin() * 0.48
                + (ph * 2.0).sin() * 0.42
                + (ph * 3.0).sin() * 0.34
                + (ph * 4.0).sin() * 0.16
                + (ph * 6.0).sin() * 0.22
                + (ph * 8.0).sin() * 0.10
        }
        // 5: Celestial Choir (heavenly fifth + octave shimmer)
        5 => {
            ph.sin() * 0.50
                + (ph * 2.0).sin() * 0.36
                + (ph * 3.0).sin() * 0.24
                + (ph * 4.0).sin() * 0.18
                + (ph * 6.0).sin() * 0.14
                + (ph * 8.0).sin() * 0.08
        }
        // 6: Bowed Symphonic Strings
        6 => {
            let mut s = 0.0f32;
            for k in 1..=10 {
                let kf = k as f32;
                let w = if k % 2 == 0 { 0.78 } else { 1.0 };
                s += (ph * kf + kf * 0.37).sin() * w / kf.powf(0.88);
            }
            s * 0.52
        }
        // 7: Ember Brass / Horn
        _ => {
            ph.sin() * 0.44
                + (ph * 2.0).sin() * 0.42
                + (ph * 3.0).sin() * 0.36
                + (ph * 4.0).sin() * 0.26
                + (ph * 5.0).sin() * 0.20
                + (ph * 6.0).sin() * 0.14
                + (ph * 7.0).sin() * 0.09
        }
    }
}

/// Persistent stereo output buffer + parameter buffer inside WASM memory.
pub struct SynthEngine {
    pub params: [f32; 64],
    pub left: Vec<f32>,
    pub right: Vec<f32>,
}

impl SynthEngine {
    pub fn new() -> Self {
        let mut params = [0.0f32; 64];
        // Sensible default harmonic partials (indices 32..48)
        for i in 0..16 {
            params[32 + i] = 1.0 / ((i + 1) as f32);
        }
        Self {
            params,
            left: Vec::new(),
            right: Vec::new(),
        }
    }

    fn ensure_len(&mut self, n: usize) {
        if self.left.len() < n {
            self.left.resize(n, 0.0);
        }
        if self.right.len() < n {
            self.right.resize(n, 0.0);
        }
        for i in 0..n {
            self.left[i] = 0.0;
            self.right[i] = 0.0;
        }
    }

    /// Render a full Phase Plant-style parametric voice into `left`/`right`.
    ///
    /// Parameter layout in `self.params[0..64]`:
    ///  0: harm_level (0..1)       1: harm_tilt (-1..1)        2: wt_level (0..1)        3: wt_table_a (0..7)
    ///  4: wt_table_b (0..7)       5: wt_morph (0..1)          6: unison (1..5)          7: detune_cents (0..50)
    ///  8: fm_depth_hz (0..2000)   9: fm_ratio (0.25..12)     10: fm_decay (0.02..4)    11: sub_level (0..1)
    /// 12: noise_level (0..0.5)   13: piano_hammer (0..1)     14: shimmer_amt (0..1)    15: drive (0..1)
    /// 16: filter_mode (0..3)     17: cutoff_hz (60..18000)   18: reso (0.5..14)        19: filter_env_hz (-6000..10000)
    /// 20: atk (0.002..3)         21: dec (0.02..5)           22: sus (0..1)            23: rel (0.03..6)
    /// 24: lfo1_rate (0.05..16)   25: lfo1_to_cut (0..1)      26: lfo1_to_vib (0..1)    27: lfo2_rate (0.05..12)
    /// 28: lfo2_to_morph (0..1)   29: stereo_width (0..1)     30: dist_mode (0=tube,1=fold) 31: harmonic_oct (-2..2)
    /// 32..48: 16 harmonic partial amplitudes (0..1)
    pub fn render_voice(&mut self, sr: f32, freq: f32, dur: f32, vel: f32, seed: u32) -> usize {
        let sr = clamp(sr, 4000.0, 96000.0);
        let p = self.params;
        let atk = clamp(p[20], 0.002, 3.0);
        let dec = clamp(p[21], 0.02, 5.0);
        let sus = clamp(p[22], 0.0, 1.0);
        let rel = clamp(p[23], 0.03, 6.0);
        let note_dur = clamp(dur, 0.05, 14.0);
        let total_dur = clamp(note_dur + rel, 0.08, 16.0);
        let n = (total_dur * sr) as usize;
        self.ensure_len(n);

        let harm_level = clamp(p[0], 0.0, 1.0);
        let harm_tilt = clamp(p[1], -1.0, 1.0);
        let wt_level = clamp(p[2], 0.0, 1.0);
        let wt_a = (p[3] as u32).min(7);
        let wt_b = (p[4] as u32).min(7);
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
        let reso = clamp(p[18], 0.5, 14.0);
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

        // Precompute tilted harmonic weights
        let mut h_weights = [0.0f32; 16];
        let mut h_sum = 0.0f32;
        for k in 0..16 {
            let w = clamp(p[32 + k], 0.0, 1.0) * ((k + 1) as f32).powf(harm_tilt * 0.75);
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
            phases[u] = rng.next_f32() * 0.15; // slight organic phase spread
            let norm = if uni == 1 { 0.0 } else { (u as f32 / (uni - 1) as f32) * 2.0 - 1.0 };
            detune_mults[u] = 2.0f32.powf((norm * detune_cents) / 1200.0);
            let pan = norm * 0.75 * stereo_width;
            let angle = (pan + 1.0) * 0.25 * PI;
            pans_l[u] = angle.cos();
            pans_r[u] = angle.sin();
        }

        let mut fm_phase = 0.0f32;
        let mut sub_phase = 0.0f32;
        let mut shim_phase_oct = 0.0f32;
        let mut shim_phase_5th = 0.0f32;
        let mut svf_l = Svf::default();
        let mut svf_r = Svf::default();
        let inv_sr = 1.0 / sr;
        let uni_gain = 1.0 / (uni as f32).sqrt();
        let vel = clamp(vel, 0.05, 1.0);

        for i in 0..n {
            let t = i as f32 * inv_sr;

            // ADSR envelope
            let env = if t < note_dur {
                if t < atk {
                    t / atk
                } else if t < atk + dec {
                    let u = (t - atk) / dec;
                    1.0 + (sus - 1.0) * (1.0 - (-3.5 * u).exp()) / (1.0 - (-3.5f32).exp())
                } else {
                    sus
                }
            } else {
                let tr = t - note_dur;
                let end_lvl = if note_dur < atk {
                    note_dur / atk
                } else if note_dur < atk + dec {
                    let u = (note_dur - atk) / dec;
                    1.0 + (sus - 1.0) * (1.0 - (-3.5 * u).exp()) / (1.0 - (-3.5f32).exp())
                } else {
                    sus
                };
                end_lvl * (-4.5 * tr / rel).exp()
            };

            if env < 0.00005 && t > atk {
                continue;
            }

            // LFOs
            let lfo1 = (TAU * lfo1_rate * t).sin();
            let lfo2 = (TAU * lfo2_rate * t).sin();

            // Vibrato & FM
            let vib_mult = 2.0f32.powf((lfo1 * lfo1_vib * 28.0) / 1200.0);
            let f_inst = freq * oct_mult * vib_mult;
            fm_phase = (fm_phase + f_inst * fm_ratio * inv_sr) % 1.0;
            let fm_env = (-t / fm_decay).exp();
            let fm_mod = (fm_phase * TAU).sin() * fm_depth * vel * fm_env;

            // Morph position
            let morph = clamp(wt_morph_base + lfo2 * lfo2_morph * 0.45, 0.0, 1.0);

            let mut sl = 0.0f32;
            let mut sr_acc = 0.0f32;

            // Unison oscillator stack (16-partial additive + dual wavetable morph)
            for u in 0..uni {
                let fu = (f_inst * detune_mults[u] + fm_mod).max(16.0);
                phases[u] = (phases[u] + fu * inv_sr).rem_euclid(1.0);
                let ph = phases[u];
                let mut sample = 0.0f32;

                if harm_level > 0.005 && h_norm > 0.0 {
                    let mut h_acc = 0.0f32;
                    let base_rad = ph * TAU;
                    // Slight piano string inharmonicity when piano_hammer > 0
                    let inharm = piano_hammer * 0.00035;
                    for k in 0..16 {
                        let w = h_weights[k];
                        if w > 0.002 {
                            let kf = (k + 1) as f32;
                            // Skip partials above Nyquist
                            if fu * kf < sr * 0.46 {
                                // Higher partials decay naturally faster on piano/harp plucks
                                let damp = if piano_hammer > 0.05 {
                                    (-t * (0.25 + kf * 0.35 * piano_hammer)).exp()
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

            // Piano hammer transient (felt thump + woody click in first 25ms)
            if piano_hammer > 0.01 && t < 0.04 {
                let felt = rng.signed() * (-t * 140.0).exp() * piano_hammer * 0.28 * vel;
                let knock = (TAU * (freq * 4.2) * t).sin() * (-t * 95.0).exp() * piano_hammer * 0.16 * vel;
                sl += felt + knock;
                sr_acc += felt * 0.9 + knock;
            }

            // Sub oscillator (-1 octave)
            if sub_level > 0.005 {
                sub_phase = (sub_phase + (freq * 0.5) * inv_sr) % 1.0;
                let sub = (sub_phase * TAU).sin() * sub_level * 0.55;
                sl += sub;
                sr_acc += sub;
            }

            // Heavenly Shimmer layer (octave-up + twelfth crystalline angelic overtone)
            if shimmer_amt > 0.005 {
                let swell = (1.0 - (-t * 1.8).exp()) * shimmer_amt;
                shim_phase_oct = (shim_phase_oct + freq * 2.002 * inv_sr) % 1.0;
                shim_phase_5th = (shim_phase_5th + freq * 2.998 * inv_sr) % 1.0;
                let sh_l = (shim_phase_oct * TAU).sin() * 0.22 + (shim_phase_5th * TAU).sin() * 0.12;
                let sh_r = (shim_phase_oct * TAU + 1.1).sin() * 0.22 + (shim_phase_5th * TAU + 0.7).sin() * 0.12;
                sl += sh_l * swell;
                sr_acc += sh_r * swell;
            }

            // Air / Breath noise
            if noise_level > 0.002 {
                let ns = rng.signed() * noise_level * 0.22;
                sl += ns;
                sr_acc += rng.signed() * noise_level * 0.22;
            }

            // Filter with envelope + LFO1 modulation + velocity brightness
            let f_env = (-t / (dec * 0.85 + 0.05)).exp();
            let cut = clamp(
                cutoff_base + filter_env_amt * f_env * vel + lfo1 * lfo1_cut * 2400.0,
                50.0,
                sr * 0.42,
            );
            sl = svf_l.process(sl, cut, reso, sr, filter_mode);
            sr_acc = svf_r.process(sr_acc, cut, reso, sr, filter_mode);

            // Saturation / Wavefold
            if drive > 0.02 {
                if dist_mode == 1 {
                    sl = sl * (1.0 - drive * 0.5) + wavefold(sl, drive) * drive * 0.65;
                    sr_acc = sr_acc * (1.0 - drive * 0.5) + wavefold(sr_acc, drive) * drive * 0.65;
                } else {
                    let g = 1.0 + drive * 3.5;
                    sl = fast_tanh(sl * g) / fast_tanh(g);
                    sr_acc = fast_tanh(sr_acc * g) / fast_tanh(g);
                }
            }

            let amp = env * vel * 0.42;
            self.left[i] = fast_tanh(sl * amp);
            self.right[i] = fast_tanh(sr_acc * amp);
        }
        n
    }

    /// Parametric Bio-Acoustic Bird Syrinx Synthesizer.
    /// contour: 0=UpSweep, 1=DownSweep, 2=Arch, 3=Dip, 4=Warble, 5=DoubleChirp, 6=Cascade, 7=EtherealGlide
    #[allow(clippy::too_many_arguments)]
    pub fn render_bird(
        &mut self,
        sr: f32,
        base_freq: f32,
        sweep_ratio: f32,
        contour: u32,
        trill_rate: f32,
        trill_depth: f32,
        syllables: u32,
        spacing: f32,
        syl_dur: f32,
        brightness: f32,
        breath: f32,
        seed: u32,
    ) -> usize {
        let sr = clamp(sr, 4000.0, 96000.0);
        let syls = syllables.clamp(1, 16) as usize;
        let spacing = clamp(spacing, 0.03, 0.9);
        let syl_dur = clamp(syl_dur, 0.02, 0.85);
        let tail = 0.12;
        let total_dur = clamp((syls as f32) * spacing + syl_dur + tail, 0.12, 6.0);
        let n = (total_dur * sr) as usize;
        self.ensure_len(n);

        let mut rng = Rng::new(seed);
        let inv_sr = 1.0 / sr;
        let mut svf_l = Svf::default();
        let mut svf_r = Svf::default();

        for s in 0..syls {
            let t_start = s as f32 * spacing * (0.92 + rng.next_f32() * 0.16);
            let dur = syl_dur * (0.88 + rng.next_f32() * 0.24);
            let start_i = (t_start * sr) as usize;
            let len_i = (dur * sr) as usize;
            if start_i >= n {
                break;
            }
            let end_i = (start_i + len_i).min(n);

            // Natural per-syllable pitch drift (musical intervals for thrush/nightingale/cascade)
            let pitch_step = match contour {
                6 => 1.0 - (s as f32) * 0.065, // cascade downward
                4 => 0.92 + rng.next_f32() * 0.22, // lively warble
                5 => if s % 2 == 0 { 1.0 } else { 1.18 }, // double-chirp call & answer
                _ => 0.96 + rng.next_f32() * 0.09,
            };
            let f0 = clamp(base_freq * pitch_step, 260.0, 8200.0);
            let pan = clamp(rng.signed() * 0.35, -0.7, 0.7);
            let angle = (pan + 1.0) * 0.25 * PI;
            let pl = angle.cos();
            let pr = angle.sin();

            let mut phase1 = 0.0f32;
            let mut phase2 = 0.0f32;

            for i in start_i..end_i {
                let u = (i - start_i) as f32 / (len_i.max(1) as f32);
                let t_loc = (i - start_i) as f32 * inv_sr;

                // Syrinx pitch contour
                let mult = match contour {
                    0 => 1.0 + (sweep_ratio - 1.0) * u.powf(0.8),                             // Up-sweep
                    1 => sweep_ratio - (sweep_ratio - 1.0) * u.powf(0.75),                    // Down-sweep
                    2 => 1.0 + (sweep_ratio - 1.0) * (u * PI).sin(),                          // Arch
                    3 => sweep_ratio - (sweep_ratio - 1.0) * (u * PI).sin(),                  // Dip
                    4 => 1.0 + (sweep_ratio - 1.0) * 0.5 * (1.0 + (u * TAU * 2.0).sin()),     // Warble
                    5 => 1.0 + (sweep_ratio - 1.0) * (if u < 0.45 { u / 0.45 } else { 1.0 - (u - 0.45) / 0.55 }), // Double-chirp
                    6 => sweep_ratio * (1.0 - 0.35 * u) + 0.12 * (u * PI * 3.0).sin(),        // Cascade
                    _ => 1.0 + (sweep_ratio - 1.0) * (0.5 - 0.5 * (u * PI).cos()),            // Ethereal glide
                };

                // FM trill (dual-membrane syrinx modulation)
                let trill = (TAU * trill_rate * t_loc).sin() * trill_depth * 0.14;
                let f = clamp(f0 * mult * (1.0 + trill), 200.0, sr * 0.44);

                phase1 = (phase1 + f * inv_sr) % 1.0;
                // Second syrinx membrane slightly detuned for organic richness
                phase2 = (phase2 + f * 1.004 * inv_sr) % 1.0;

                // Pure vocal tone + controllable upper harmonics
                let mut sig = (phase1 * TAU).sin() * 0.72
                    + (phase2 * TAU).sin() * 0.28
                    + (phase1 * TAU * 2.0).sin() * brightness * 0.26
                    + (phase1 * TAU * 3.0).sin() * brightness * brightness * 0.12;

                // Subtle avian breath / trachea air
                if breath > 0.01 {
                    sig += rng.signed() * breath * 0.18;
                }

                // Smooth Hann-like syllable envelope (zero clicks)
                let att = clamp(u / 0.12, 0.0, 1.0);
                let rel_e = clamp((1.0 - u) / 0.22, 0.0, 1.0);
                let env = (att * rel_e).powf(0.85);

                // Formant resonator (vocal tract)
                let form_f = clamp(f * (1.15 + brightness * 0.6), 400.0, sr * 0.42);
                let out_l = svf_l.process(sig * env, form_f, 1.4 + brightness * 1.2, sr, 0);
                let out_r = svf_r.process(sig * env, form_f * 1.03, 1.4 + brightness * 1.2, sr, 0);

                self.left[i] += out_l * pl * 0.55;
                self.right[i] += out_r * pr * 0.55;
            }
        }

        // Soft normalize / saturate
        for i in 0..n {
            self.left[i] = fast_tanh(self.left[i]);
            self.right[i] = fast_tanh(self.right[i]);
        }
        n
    }

    /// Parametric Game SFX Synthesizer for Emberwild (modal hits, magic chimes, explosions, sword, bow, water, etc.).
    /// kind:
    ///   0=Stone/Block Impact  1=Wood Chop/Knock   2=Glass/Crystal Shatter  3=Metal/Anvil Ring
    ///   4=Sword Slash         5=Bow Twang/Arrow   6=Explosion/Thunder      7=Magic Enchant/Shimmer
    ///   8=Portal/Beacon Hum   9=Water Splash     10=XP/Level Fanfare      11=UI Click/Pop
    #[allow(clippy::too_many_arguments)]
    pub fn render_sfx(
        &mut self,
        sr: f32,
        kind: u32,
        pitch: f32,
        dur: f32,
        resonance: f32,
        grit: f32,
        brightness: f32,
        seed: u32,
    ) -> usize {
        let sr = clamp(sr, 4000.0, 96000.0);
        let dur = clamp(dur, 0.04, 4.5);
        let n = (dur * sr) as usize;
        self.ensure_len(n);

        let mut rng = Rng::new(seed);
        let inv_sr = 1.0 / sr;
        let pitch = clamp(pitch, 0.25, 4.0);
        let res = clamp(resonance, 0.0, 1.0);
        let grit = clamp(grit, 0.0, 1.0);
        let bright = clamp(brightness, 0.0, 1.0);

        let mut svf_l = Svf::default();
        let mut svf_r = Svf::default();

        // Modal frequency ratios per kind
        let ratios: [f32; 6] = match kind {
            0 => [1.0, 1.47, 2.09, 2.86, 3.74, 4.91], // stone
            1 => [1.0, 1.58, 2.42, 3.12, 4.21, 5.10], // wood
            2 => [1.0, 1.73, 2.61, 3.89, 5.42, 7.15], // crystal / glass
            3 => [1.0, 1.19, 1.50, 2.01, 2.52, 3.01], // metal / anvil / bell
            7 | 10 => [1.0, 1.25, 1.5, 2.0, 2.5, 3.0], // heavenly chord / chime
            _ => [1.0, 1.5, 2.0, 2.76, 3.5, 4.2],
        };
        let base_f = match kind {
            0 => 145.0 * pitch,
            1 => 210.0 * pitch,
            2 => 1180.0 * pitch,
            3 => 520.0 * pitch,
            4 => 380.0 * pitch,
            5 => 190.0 * pitch,
            6 => 62.0 * pitch,
            7 => 528.0 * pitch,
            8 => 110.0 * pitch,
            9 => 420.0 * pitch,
            10 => 523.25 * pitch,
            _ => 640.0 * pitch,
        };

        for i in 0..n {
            let t = i as f32 * inv_sr;
            let u = t / dur;
            let mut l = 0.0f32;
            let mut r = 0.0f32;

            match kind {
                // 0..3: Modal physical impacts (stone, wood, crystal, metal/anvil)
                0 | 1 | 2 | 3 => {
                    let decay_base = match kind {
                        0 => 14.0 - res * 9.0,
                        1 => 16.0 - res * 10.0,
                        2 => 4.0 - res * 2.5,
                        _ => 2.8 - res * 2.0,
                    };
                    for (k, &rat) in ratios.iter().enumerate() {
                        let kf = k as f32;
                        let f = base_f * rat;
                        let env = (-t * (decay_base + kf * (2.5 - res * 1.5))).exp();
                        let amp = (0.45 / (1.0 + kf * (0.6 - bright * 0.35))) * env;
                        l += (TAU * f * t).sin() * amp;
                        r += (TAU * f * 1.003 * t + kf * 0.4).sin() * amp;
                    }
                    // Strike grit/crackle
                    let strike = rng.signed() * (-t * (45.0 - grit * 25.0)).exp() * (0.25 + grit * 0.55);
                    l += strike;
                    r += rng.signed() * (-t * (45.0 - grit * 25.0)).exp() * (0.25 + grit * 0.55);
                }
                // 4: Sword Slash (air whoosh + metallic ring)
                4 => {
                    let whoosh_env = (u * PI).sin().powf(0.7);
                    let cut = 400.0 + (1.0 - u) * (3400.0 + bright * 4200.0);
                    let n_l = svf_l.process(rng.signed(), cut, 2.2 + res * 3.0, sr, 1);
                    let n_r = svf_r.process(rng.signed(), cut * 1.06, 2.2 + res * 3.0, sr, 1);
                    let ring = (TAU * (base_f * 3.2) * t).sin() * (-t * 10.0).exp() * (0.18 + bright * 0.25);
                    l = n_l * whoosh_env * 0.85 + ring;
                    r = n_r * whoosh_env * 0.85 + ring * 0.9;
                }
                // 5: Bow Twang & Arrow
                5 => {
                    let f = base_f * (1.0 + 0.35 * (-t * 18.0).exp());
                    let twang = ((TAU * f * t).sin() + (TAU * f * 2.0 * t).sin() * 0.4) * (-t * (7.0 - res * 3.5)).exp();
                    let air = svf_l.process(rng.signed(), 2200.0 + bright * 3000.0, 1.5, sr, 1) * (-t * 14.0).exp() * 0.45;
                    l = twang * 0.65 + air;
                    r = twang * 0.62 + air * 0.95;
                }
                // 6: Explosion / Thunder Boom
                6 => {
                    let sub_f = base_f * (1.0 + 1.8 * (-t * 9.0).exp());
                    let sub = (TAU * sub_f * t).sin() * (-t * (2.6 - res * 1.4)).exp() * 0.75;
                    let rumble = svf_l.process(rng.signed(), 180.0 + (1.0 - u) * (1400.0 + bright * 2500.0), 0.9, sr, 0)
                        * (-t * (1.6 - res * 0.7)).exp();
                    let crack = rng.signed() * (-t * 32.0).exp() * (0.35 + grit * 0.5);
                    l = fast_tanh((sub + rumble * 0.85 + crack) * (1.2 + grit * 1.8));
                    r = fast_tanh((sub + svf_r.process(rng.signed(), 190.0 + (1.0 - u) * 1500.0, 0.9, sr, 0) * (-t * 1.6).exp() * 0.85 + crack) * (1.2 + grit * 1.8));
                }
                // 7: Heavenly Magic Enchant / Shimmer
                7 => {
                    let env = (1.0 - (-t * 12.0).exp()) * (-t * (1.4 - res * 0.8)).exp();
                    for (k, &rat) in ratios.iter().enumerate() {
                        let kf = k as f32;
                        let vib = 1.0 + 0.008 * (TAU * (4.5 + kf * 0.7) * t).sin();
                        let f = base_f * rat * vib;
                        let st = (t - kf * 0.055).max(0.0);
                        let se = if t >= kf * 0.055 { (1.0 - (-st * 22.0).exp()) * (-st * (1.6 - res * 0.8)).exp() } else { 0.0 };
                        l += (TAU * f * t).sin() * se * 0.22;
                        r += (TAU * f * 1.005 * t + kf).sin() * se * 0.22;
                    }
                    let air = svf_l.process(rng.signed(), 4500.0 + bright * 4000.0, 2.0, sr, 1) * env * 0.14;
                    l += air;
                    r += air;
                }
                // 8: Portal / Beacon Resonant Hum
                8 => {
                    let env = (u * PI).sin().powf(0.45);
                    let mod_f = 1.0 + 0.04 * (TAU * 2.5 * t).sin();
                    let c1 = (TAU * base_f * mod_f * t).sin() * 0.45;
                    let c2 = (TAU * base_f * 1.5 * t + (TAU * 3.0 * t).sin() * 1.5).sin() * 0.35;
                    let c3 = (TAU * base_f * 2.005 * t).sin() * (0.2 + bright * 0.25);
                    l = (c1 + c2 + c3) * env;
                    r = (c1 - c2 * 0.8 + c3 * 1.1) * env;
                }
                // 9: Water Splash & Bubbles
                9 => {
                    let cut = 2800.0 * (-t * 3.5).exp() + 350.0;
                    let splash = svf_l.process(rng.signed(), cut, 1.2 + res * 2.0, sr, 0) * (-t * 3.2).exp();
                    let bub_f = base_f * (0.8 + 1.4 * ((t * 14.0) % 1.0));
                    let bub = (TAU * bub_f * t).sin() * (-t * 5.0).exp() * 0.28;
                    l = splash * 0.7 + bub;
                    r = svf_r.process(rng.signed(), cut * 1.08, 1.2, sr, 0) * (-t * 3.2).exp() * 0.7 + bub * 0.9;
                }
                // 10: XP Chime / Level-Up Fanfare
                10 => {
                    let notes = [1.0f32, 1.25, 1.5, 2.0];
                    for (k, &rat) in notes.iter().enumerate() {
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
                // 11: UI Click / Item Pop
                _ => {
                    let f = base_f * (1.0 + 0.55 * u);
                    let pop = (TAU * f * t).sin() * (-t * 38.0).exp() * 0.55;
                    let click = svf_l.process(rng.signed(), 2200.0 + bright * 3000.0, 2.0, sr, 1) * (-t * 95.0).exp() * 0.45;
                    l = pop + click;
                    r = pop + click;
                }
            }

            self.left[i] = fast_tanh(l * 0.88);
            self.right[i] = fast_tanh(r * 0.88);
        }
        n
    }

    /// Generate a stereo Convolution Reverb Impulse Response in Rust.
    /// preset:
    ///   0 = Heavenly Shimmer Cathedral (lush tail + angelic 528Hz/659Hz/988Hz/1056Hz golden harmonics)
    ///   1 = Concert Symphony Hall (warm orchestral decay, rich early reflections)
    ///   2 = Deep Stone Cavern (dark, long, resonant)
    ///   3 = Deep Forest Canopy (short, airy, diffused)
    ///   4 = Ember Vault (warm gritty low-mid reflections)
    ///   5 = Void Spire (ethereal tritone/fifth shimmer)
    ///   6 = Dark Plate (smooth studio plate)
    ///   7 = Hard Warehouse (punchy early reflections)
    pub fn render_reverb_ir(&mut self, sr: f32, preset: u32, dur: f32, damp: f32, shimmer: f32) -> usize {
        let sr = clamp(sr, 4000.0, 96000.0);
        let dur = clamp(dur, 0.3, 6.5);
        let n = (dur * sr) as usize;
        self.ensure_len(n);

        let (decay_pow, base_damp, base_shim, early_step) = match preset {
            0 => (2.25f32, 0.68f32, 0.032f32, 887usize), // Heavenly Shimmer Cathedral
            1 => (2.45, 0.74, 0.012, 653),              // Concert Symphony Hall
            2 => (1.95, 0.84, 0.0, 1021),               // Deep Stone Cavern
            3 => (3.20, 0.62, 0.004, 431),              // Deep Forest
            4 => (2.60, 0.78, 0.0, 521),                // Ember Vault
            5 => (2.10, 0.65, 0.028, 947),              // Void Spire
            6 => (2.85, 0.48, 0.008, 389),              // Dark Plate
            _ => (3.40, 0.54, 0.0, 293),                // Hard Warehouse
        };

        let damp_eff = clamp(base_damp * 0.5 + damp * 0.5, 0.15, 0.94);
        let shim_eff = clamp(base_shim + shimmer * 0.035, 0.0, 0.08);
        let inv_sr = 1.0 / sr;

        let mut rng_l = Rng::new(0x1A3C_7F11 ^ preset.wrapping_mul(7919));
        let mut rng_r = Rng::new(0x2F6B_9D43 ^ preset.wrapping_mul(104729));
        let mut lp_l = 0.0f32;
        let mut lp_r = 0.0f32;

        // Heavenly harmonic frequencies (D5/A5/C#6 or 528Hz/792Hz/1056Hz)
        let (f_l1, f_l2, f_r1, f_r2) = if preset == 5 {
            (587.33f32, 830.61f32, 783.99f32, 1174.66f32) // Void ethereal
        } else {
            (528.0f32, 792.0f32, 659.25f32, 1056.0f32) // Heavenly 528Hz + fifth + octave
        };

        let swell_n = (sr * 0.022).max(1.0);
        let early_n = (sr * 0.09) as usize;

        for i in 0..n {
            let t = i as f32 / (n as f32);
            let sec = i as f32 * inv_sr;
            let env = (1.0 - t).powf(decay_pow);
            let swell = clamp(i as f32 / swell_n, 0.0, 1.0);

            // Time-varying air damping (high frequencies die faster in the tail)
            let d_t = clamp(damp_eff + t * 0.16, 0.15, 0.97);
            lp_l = lp_l * d_t + rng_l.signed() * (1.0 - d_t);
            lp_r = lp_r * d_t + rng_r.signed() * (1.0 - d_t);

            let early_l = if i < early_n && i % early_step == 0 { rng_l.signed() * 0.72 } else { 0.0 };
            let early_r = if i < early_n && (i + 137) % early_step == 0 { rng_r.signed() * 0.72 } else { 0.0 };

            let (sh_l, sh_r) = if shim_eff > 0.0005 {
                let se = (1.0 - t).powf(2.6) * shim_eff * (1.0 - (-sec * 3.0).exp());
                (
                    ((TAU * f_l1 * sec).sin() * 0.65 + (TAU * f_l2 * sec).sin() * 0.35) * se,
                    ((TAU * f_r1 * sec).sin() * 0.65 + (TAU * f_r2 * sec).sin() * 0.35) * se,
                )
            } else {
                (0.0, 0.0)
            };

            self.left[i] = (lp_l * env + early_l * 0.35 + sh_l) * swell * 0.85;
            self.right[i] = (lp_r * env + early_r * 0.35 + sh_r) * swell * 0.85;
        }
        n
    }
}
