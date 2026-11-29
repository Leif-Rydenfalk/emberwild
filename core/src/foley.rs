//! Synced from repo:aetherplant/crates/aetherplant-dsp/src/foley.rs (86debce).
//! Physical Foley, Fracture & Granular Impact Synthesis Engine (Zero-Synth, Pure Acoustic Physics).
//!
//! Unlike musical synthesizers (which use periodic sine oscillators), real physical foley
//! (breaking wood, crumbling stone, shattering glass, crunching gravel/snow) is composed of:
//! 1. Sub-millisecond Dirac/noise fracture impulses (stick-slip fiber tears, brittle cracks)
//! 2. Heavily-damped resonant cavity filters (SVF/biquad formants excited ONLY by impulses)
//! 3. Stochastic granular debris clouds (30-65 gravity-bouncing splinters, rubble chunks & shards)
//! 4. Multi-stage physical surface/cavity convolution + subtle asymmetric transient breakup.

use core::f32::consts::TAU;

#[inline]
fn clamp(x: f32, lo: f32, hi: f32) -> f32 {
    if x < lo { lo } else if x > hi { hi } else { x }
}

#[inline]
fn fast_tanh(x: f32) -> f32 {
    let x = clamp(x, -6.0, 6.0);
    let x2 = x * x;
    x * (27.0 + x2) / (27.0 + 9.0 * x2)
}

#[derive(Clone, Copy)]
struct Rng(u32);
impl Rng {
    fn new(seed: u32) -> Self { Self(if seed == 0 { 0x9E37_79B9 } else { seed }) }
    #[inline]
    fn next_u32(&mut self) -> u32 {
        let mut x = self.0;
        x ^= x << 13;
        x ^= x >> 17;
        x ^= x << 5;
        self.0 = x;
        x
    }
    #[inline]
    fn f32(&mut self) -> f32 { (self.next_u32() >> 8) as f32 * (1.0 / 16_777_216.0) }
    #[inline]
    fn signed(&mut self) -> f32 { self.f32() * 2.0 - 1.0 }
}

/// Damped 2-pole resonant modal/cavity filter (impulse-excited — NEVER a free-running synth oscillator).
#[derive(Clone, Copy, Default)]
struct Resonator {
    y1: f32,
    y2: f32,
    a1: f32,
    a2: f32,
    gain: f32,
}
impl Resonator {
    fn new(freq: f32, decay_ms: f32, sr: f32, gain: f32) -> Self {
        let f = clamp(freq, 40.0, sr * 0.45);
        let tau = (decay_ms * 0.001).max(0.0012);
        let r = (-1.0 / (tau * sr)).exp();
        let w = TAU * f / sr;
        Self {
            y1: 0.0,
            y2: 0.0,
            a1: 2.0 * r * w.cos(),
            a2: -(r * r),
            gain: gain * (1.0 - r),
        }
    }
    #[inline]
    fn tick(&mut self, x: f32) -> f32 {
        let y = x * self.gain + self.a1 * self.y1 + self.a2 * self.y2;
        self.y2 = self.y1;
        self.y1 = y;
        y
    }
}

/// Render a single impulse-excited damped grain directly into stereo mix buffers.
#[allow(clippy::too_many_arguments)]
fn add_grain(
    out_l: &mut [f32],
    out_r: &mut [f32],
    sr: f32,
    t0: f32,
    dur_ms: f32,
    f1: f32,
    f2: f32,
    dec1_ms: f32,
    dec2_ms: f32,
    noise_mix: f32,
    amp: f32,
    pan: f32,
    rng: &mut Rng,
) {
    let start = (t0 * sr) as usize;
    let len = ((dur_ms * 0.001 * sr) as usize).max(16);
    if start >= out_l.len() { return; }
    let lim = len.min(out_l.len() - start);
    let mut r1 = Resonator::new(f1, dec1_ms, sr, 1.0);
    let mut r2 = Resonator::new(f2, dec2_ms, sr, 0.72);
    let pl = (0.5 * (1.0 - pan)).sqrt();
    let pr = (0.5 * (1.0 + pan)).sqrt();
    let imp_len = ((0.0016 * sr) as usize).max(4);
    let mut lp = 0.0f32;
    for i in 0..lim {
        let exc = if i < imp_len {
            let env = 1.0 - (i as f32 / imp_len as f32);
            (rng.signed() * 0.85 + if i == 0 { 0.9 } else { 0.0 }) * env
        } else {
            0.0
        };
        // Short broadband crackle burst for raw physical transient realism
        let crack = if i < imp_len * 3 {
            let raw = rng.signed();
            lp += 0.35 * (raw - lp);
            (raw - lp * 0.5) * (1.0 - (i as f32 / (imp_len * 3) as f32)) * noise_mix
        } else {
            0.0
        };
        let s = (r1.tick(exc) + r2.tick(exc) + crack) * amp;
        out_l[start + i] += s * pl;
        out_r[start + i] += s * pr;
    }
}

/// True Physical Foley & Fracture Engine for all 16 materials × 5 actions.
/// material: 0=Stone, 1=Duskstone, 2=Wood, 3=Planks, 4=Grass, 5=Dirt/Mud, 6=Gravel, 7=Sand,
///           8=Snow, 9=Ice, 10=Glass, 11=Metal, 12=Crystal, 13=Leaves, 14=Wool, 15=Slime/Water
/// action:   0=Footstep, 1=Dig/Hit, 2=Break/Shatter, 3=Place, 4=Heavy Land
pub fn render_physical_material(
    out_l: &mut [f32],
    out_r: &mut [f32],
    sr: f32,
    material: u32,
    action: u32,
    intensity: f32,
    pitch: f32,
    seed: u32,
) -> usize {
    let sr = clamp(sr, 4000.0, 96000.0);
    let intensity = clamp(intensity, 0.2, 1.5);
    let pitch = clamp(pitch, 0.4, 2.5);
    let dur = match action {
        0 => 0.24f32, // footstep
        1 => 0.28,    // dig / hit
        2 => match material {
            9 | 10 | 12 => 0.78, // glass / ice / crystal shatter cascade
            0 | 1 | 6   => 0.68, // stone / rubble crumble
            2 | 3       => 0.58, // wood fiber tear -> snap -> splinters
            _           => 0.52,
        },
        3 => 0.26,    // place
        _ => 0.44,    // heavy land
    };
    let n = ((dur * sr) as usize).min(out_l.len()).min(out_r.len());
    for i in 0..n { out_l[i] = 0.0; out_r[i] = 0.0; }

    let mut rng = Rng::new(seed.wrapping_mul(0x9E37_79B9) ^ (material * 97 + action * 31));
    let act_gain = match action { 0 => 0.65, 1 => 0.85, 2 => 1.0, 3 => 0.80, _ => 1.0 } * intensity;

    match material {
        // =========================================================================
        // WOOD & PLANKS (2, 3): Real fibrous stress creaks -> dry SNAP -> splinters
        // =========================================================================
        2 | 3 => {
            let p = pitch * if material == 3 { 1.18 } else { 0.96 };
            if action == 2 {
                // Phase 1: Accelerating pre-snap wood fiber stress tears (0..78ms)
                let pre_cracks = 7usize;
                for k in 0..pre_cracks {
                    let u = k as f32 / pre_cracks as f32;
                    let t0 = 0.004 + (1.0 - (1.0 - u) * (1.0 - u)) * 0.072 + rng.f32() * 0.006;
                    add_grain(
                        &mut out_l[..n], &mut out_r[..n], sr, t0, 26.0,
                        (950.0 + rng.f32() * 1400.0) * p, (2400.0 + rng.f32() * 1800.0) * p,
                        4.5, 2.5, 0.95, (0.28 + u * 0.45) * act_gain, rng.signed() * 0.4, &mut rng,
                    );
                }
                // Phase 2: CATASTROPHIC DRY WOOD SNAP (at t = 78ms — crisp, woody, ZERO bell pitch!)
                let t_snap = 0.078;
                // Hollow oak cavity thump (175Hz + 430Hz, heavily damped 18ms!)
                add_grain(&mut out_l[..n], &mut out_r[..n], sr, t_snap, 65.0, 175.0 * p, 430.0 * p, 19.0, 13.0, 0.85, 1.35 * act_gain, 0.0, &mut rng);
                // Sharp dry fibrous crackle burst (920Hz + 2350Hz, 9ms decay!)
                add_grain(&mut out_l[..n], &mut out_r[..n], sr, t_snap + 0.002, 42.0, 920.0 * p, 2350.0 * p, 9.5, 5.5, 1.35, 1.25 * act_gain, -0.15, &mut rng);
                // Secondary split rip 22ms later (wood splitting in two halves!)
                add_grain(&mut out_l[..n], &mut out_r[..n], sr, t_snap + 0.022, 48.0, 310.0 * p, 1480.0 * p, 14.0, 6.5, 1.15, 0.95 * act_gain, 0.22, &mut rng);
                // Phase 3: 24 tumbling wooden splinters & chips scattering (95..460ms)
                for k in 0..24 {
                    let u = k as f32 / 24.0;
                    let t0 = t_snap + 0.032 + u * u * 0.36 + rng.f32() * 0.024;
                    let f_lo = (260.0 + rng.f32() * 640.0) * p;
                    let f_hi = (1100.0 + rng.f32() * 2600.0) * p;
                    let a = (0.58 * (-u * 1.65).exp() * (0.45 + rng.f32() * 0.75)) * act_gain;
                    add_grain(&mut out_l[..n], &mut out_r[..n], sr, t0, 30.0, f_lo, f_hi, 8.5, 4.0, 0.75, a, rng.signed() * 0.78, &mut rng);
                }
            } else {
                // Hollow dry wooden knock / footstep / place / hit
                add_grain(&mut out_l[..n], &mut out_r[..n], sr, 0.002, 55.0, 195.0 * p, 480.0 * p, 16.0, 10.0, 0.75, 1.15 * act_gain, 0.0, &mut rng);
                add_grain(&mut out_l[..n], &mut out_r[..n], sr, 0.005, 34.0, 880.0 * p, 1950.0 * p, 7.5, 4.5, 0.90, 0.72 * act_gain, rng.signed() * 0.3, &mut rng);
                if action == 4 || action == 1 {
                    for k in 0..4 {
                        add_grain(&mut out_l[..n], &mut out_r[..n], sr, 0.025 + k as f32 * 0.024, 24.0, (320.0 + rng.f32() * 500.0) * p, 1400.0 * p, 7.0, 3.5, 0.65, 0.38 * act_gain, rng.signed() * 0.5, &mut rng);
                    }
                }
            }
        }

        // =========================================================================
        // STONE & DUSKSTONE (0, 1): Blunt fracture -> 34 tumbling rock chunks
        // =========================================================================
        0 | 1 => {
            let p = pitch * if material == 1 { 0.80 } else { 1.0 };
            // Primary blunt rock impact + brittle shear crack
            add_grain(&mut out_l[..n], &mut out_r[..n], sr, 0.001, 75.0, 115.0 * p, 290.0 * p, 22.0, 14.0, 0.95, 1.35 * act_gain, 0.0, &mut rng);
            add_grain(&mut out_l[..n], &mut out_r[..n], sr, 0.003, 35.0, 1450.0 * p, 3600.0 * p, 6.5, 3.5, 1.45, 1.05 * act_gain, 0.1, &mut rng);
            let chunks = if action == 2 { 34usize } else if action == 4 { 14 } else { 6 };
            for k in 0..chunks {
                let u = k as f32 / chunks as f32;
                let t0 = 0.016 + u * u * (if action == 2 { 0.54 } else { 0.18 }) + rng.f32() * 0.018;
                let f1 = (240.0 + rng.f32() * 980.0) * p;
                let f2 = (1200.0 + rng.f32() * 2800.0) * p;
                let a = (0.68 * (-u * 1.45).exp() * (0.35 + rng.f32() * 0.85)) * act_gain;
                add_grain(&mut out_l[..n], &mut out_r[..n], sr, t0, 36.0, f1, f2, 9.0, 4.0, 0.95, a, rng.signed() * 0.82, &mut rng);
            }
        }

        // =========================================================================
        // GLASS, ICE & CRYSTAL (10, 9, 12): Razor crack -> 52 micro-shard clinks
        // =========================================================================
        9 | 10 | 12 => {
            let is_crystal = material == 12;
            let p = pitch * if material == 9 { 0.78 } else { 1.0 };
            // Razor-sharp initial fracture impulse
            add_grain(&mut out_l[..n], &mut out_r[..n], sr, 0.001, 28.0, 2600.0 * p, 6400.0 * p, 6.0, 3.5, 1.65, 1.35 * act_gain, 0.0, &mut rng);
            if material == 9 {
                // Ice also has a deep sub-surface pressure crack!
                add_grain(&mut out_l[..n], &mut out_r[..n], sr, 0.004, 60.0, 220.0 * p, 780.0 * p, 18.0, 10.0, 1.0, 0.95 * act_gain, 0.0, &mut rng);
            }
            let shards = if action == 2 { 52usize } else if action == 4 { 20 } else { 8 };
            for k in 0..shards {
                let u = k as f32 / shards as f32;
                let t0 = 0.008 + u * u * (if action == 2 { 0.62 } else { 0.16 }) + rng.f32() * 0.022;
                let f1 = (2400.0 + rng.f32() * 4800.0) * p;
                let f2 = f1 * (1.37 + rng.f32() * 0.85);
                let dec = if is_crystal { 28.0 + rng.f32() * 32.0 } else { 7.5 + rng.f32() * 14.0 };
                let a = (0.52 * (-u * 1.30).exp() * (0.3 + rng.f32() * 0.85)) * act_gain;
                add_grain(&mut out_l[..n], &mut out_r[..n], sr, t0, dec * 3.0, f1, f2, dec, dec * 0.6, 0.85, a, rng.signed() * 0.88, &mut rng);
            }
        }

        // =========================================================================
        // METAL (11): Sharp steel impact + damped clangorous plate modes + rattle
        // =========================================================================
        11 => {
            let p = pitch;
            add_grain(&mut out_l[..n], &mut out_r[..n], sr, 0.001, 140.0, 460.0 * p, 1180.0 * p, 48.0, 32.0, 1.1, 1.15 * act_gain, 0.0, &mut rng);
            add_grain(&mut out_l[..n], &mut out_r[..n], sr, 0.003, 120.0, 1890.0 * p, 3420.0 * p, 36.0, 22.0, 0.9, 0.85 * act_gain, 0.18, &mut rng);
            if action == 2 {
                for k in 0..14 {
                    let u = k as f32 / 14.0;
                    add_grain(&mut out_l[..n], &mut out_r[..n], sr, 0.025 + u * u * 0.34, 70.0, (720.0 + rng.f32() * 1900.0) * p, (2400.0 + rng.f32() * 2600.0) * p, 22.0, 14.0, 0.7, 0.45 * (-u).exp() * act_gain, rng.signed() * 0.7, &mut rng);
                }
            }
        }

        // =========================================================================
        // GRANULAR EARTH, GRAVEL, SAND, SNOW, GRASS, LEAVES, WOOL, SLIME (4..8, 13..15)
        // =========================================================================
        _ => {
            let (f_lo, f_hi, dec, grains) = match material {
                6 => (420.0,  3200.0, 7.5,  if action == 2 { 48usize } else { 18 }), // Gravel crunch
                7 => (1400.0, 5800.0, 4.5,  if action == 2 { 55 } else { 22 }),      // Sand hiss/pour
                8 => (900.0,  4200.0, 6.0,  if action == 2 { 44 } else { 16 }),      // Crisp Snow crunch
                13 => (1200.0, 4800.0, 5.5, if action == 2 { 40 } else { 15 }),      // Dry Leaves rustle
                14 => (110.0, 480.0,  14.0, if action == 2 { 14 } else { 6 }),       // Muffled Wool thump
                15 => (220.0, 920.0,  18.0, if action == 2 { 22 } else { 10 }),      // Wet Slime squelch
                _  => (180.0, 1400.0, 10.0, if action == 2 { 34 } else { 14 }),      // Dirt / Grass
            };
            // Subtle earth body thump
            add_grain(&mut out_l[..n], &mut out_r[..n], sr, 0.002, 50.0, 95.0 * pitch, 240.0 * pitch, 18.0, 10.0, 0.8, 0.85 * act_gain, 0.0, &mut rng);
            let span = if action == 2 { dur * 0.72 } else { dur * 0.45 };
            for k in 0..grains {
                let u = k as f32 / grains as f32;
                let t0 = 0.004 + u * span * (0.4 + 0.6 * u) + rng.f32() * 0.014;
                let f1 = (f_lo + rng.f32() * (f_hi - f_lo) * 0.5) * pitch;
                let f2 = (f_lo + rng.f32() * (f_hi - f_lo)) * pitch;
                let a = (0.48 * (-u * 1.2).exp() * (0.35 + rng.f32() * 0.8)) * act_gain;
                add_grain(&mut out_l[..n], &mut out_r[..n], sr, t0, dec * 3.5, f1, f2, dec, dec * 0.6, 1.35, a, rng.signed() * 0.75, &mut rng);
            }
        }
    }

    // 2-STAGE PHYSICAL SURFACE/CAVITY CONVOLUTION + NONLINEAR TRANSIENT BREAKUP
    // Chains short physical micro-reflections (0.8..28ms) + asymmetric breakup so every impact sits in real physical air!
    let mut cur_l = out_l[..n].to_vec();
    let mut cur_r = out_r[..n].to_vec();
    let mut nxt_l = vec![0.0f32; n];
    let mut nxt_r = vec![0.0f32; n];
    let stages = if action == 2 { 2usize } else { 1usize };
    for stg in 0..stages {
        let taps = 8usize;
        let mut td = [0usize; 8];
        let mut tgl = [0.0f32; 8];
        let mut tgr = [0.0f32; 8];
        let span = if stg == 0 { 14.0 } else { 32.0 };
        for k in 0..taps {
            let ms = 0.7 + ((k as f32 + 0.4 + rng.f32() * 0.5) / taps as f32).powi(2) * span;
            td[k] = ((ms * sr) / 1000.0) as usize;
            let g = 0.24 * (-(k as f32) * 0.22).exp() * if k % 2 == 0 { 1.0 } else { -1.0 };
            let pan = rng.signed() * 0.6;
            tgl[k] = g * (0.65 - pan * 0.35);
            tgr[k] = -g * (0.65 + pan * 0.35);
        }
        let drv = if action == 2 { 1.85 + stg as f32 * 0.55 } else { 1.35 };
        for i in 0..n {
            let mut l = cur_l[i];
            let mut r = cur_r[i];
            for k in 0..taps {
                if i >= td[k] {
                    l += cur_l[i - td[k]] * tgl[k];
                    r += cur_r[i - td[k]] * tgr[k];
                }
            }
            nxt_l[i] = fast_tanh((l + 0.10 * l * l.abs()) * drv);
            nxt_r[i] = fast_tanh((r - 0.10 * r * r.abs()) * drv);
        }
        cur_l.copy_from_slice(&nxt_l);
        cur_r.copy_from_slice(&nxt_r);
    }

    // Peak-normalize cleanly to 0.90 + smooth 25ms tail fade
    let fade_n = ((0.025 * sr) as usize).min(n);
    let mut pk = 0.0f32;
    for i in 0..n {
        let f = if i >= n - fade_n { (n - i) as f32 / fade_n.max(1) as f32 } else { 1.0 };
        out_l[i] = cur_l[i] * f;
        out_r[i] = cur_r[i] * f;
        pk = pk.max(out_l[i].abs()).max(out_r[i].abs());
    }
    if pk > 0.90 {
        let sc = 0.90 / pk;
        for i in 0..n { out_l[i] *= sc; out_r[i] *= sc; }
    } else if pk > 0.001 && pk < 0.65 {
        let sc = (0.75 / pk).min(4.0);
        for i in 0..n { out_l[i] *= sc; out_r[i] *= sc; }
    }
    n
}
