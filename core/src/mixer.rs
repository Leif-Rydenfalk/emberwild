//! Voice mixer for the audio worklet (Leif: "the sound budget must be at least 10x ... using Rust and WASM"):
//! thousands of tracked sample voices, the loudest ~1000 mixed per 128-frame block, in place of one Web Audio
//! node chain per sound. Driven from src/audio/mixer-worklet.js (the AudioWorkletProcessor); the JS side is
//! src/audio/mixer.js.
//!
//! Per voice: gain, playback rate (linear interpolation, 32.32 fixed-point position), loop (with loop points),
//! start delay and offset, biquad high-pass and low-pass (distance, occlusion, the caller's brightness), and in
//! 3-D against the listener: the engine's distance law, equal-power pan, a small interaural delay and head shadow
//! on the far ear, air absorption, Doppler from the relative radial velocity. Every parameter can glide
//! (setTargetAtTime). Out: NDRY stereo dry buses (world, near, ambience, ui, music) and NSEND stereo reverb sends
//! (the native ConvolverNodes take them), early-reflection taps from the sends back into the world bus.
//! Voices past the audible count are virtual: they keep their place in time and cost almost nothing.
//!
//! Hot loop layout (SIMD, wasm simd128 when built with it; a scalar [f32; 4] fallback otherwise): audible voices
//! are packed four to a group (a stereo voice takes two lanes). Per group: 1. each lane resamples into an
//! interleaved block [frame][lane]; 2. both biquads and the head-shadow one-pole run across the four lanes at
//! once; 3. a 4x4 transpose back to per-lane rows; 4. per lane the gain ramps and the bus/send sums run four
//! frames at a time.
//!
//! flags: 1 loop, 2 positional, 8 no distance attenuation (the caller attenuates), 16 air (distance high-cut)

pub const BLOCK: usize = 128;
pub const NDRY: usize = 5;
pub const NSEND: usize = 2;
pub const NOUT: usize = NDRY + NSEND;
const HIST: usize = 32; // far-ear history (interaural delay, <= 31 frames)
const ITD_MAX: f32 = 0.00066; // s: the widest interaural delay
const FP: f64 = 4294967296.0; // 32.32 fixed point
const INV_FP: f32 = 1.0 / 4294967296.0;

// ------------------------------------------------------------------ four lanes
#[cfg(all(target_arch = "wasm32", target_feature = "simd128"))]
mod f4 {
    use core::arch::wasm32::*;
    #[derive(Clone, Copy)]
    pub struct F4(pub v128);
    impl F4 {
        #[inline(always)] pub fn splat(x: f32) -> F4 { F4(f32x4_splat(x)) }
        #[inline(always)] pub fn new(a: f32, b: f32, c: f32, d: f32) -> F4 { F4(f32x4(a, b, c, d)) }
        #[inline(always)] pub unsafe fn load(p: *const f32) -> F4 { F4(v128_load(p as *const v128)) }
        #[inline(always)] pub unsafe fn store(self, p: *mut f32) { v128_store(p as *mut v128, self.0) }
        #[inline(always)] pub fn add(self, o: F4) -> F4 { F4(f32x4_add(self.0, o.0)) }
        #[inline(always)] pub fn sub(self, o: F4) -> F4 { F4(f32x4_sub(self.0, o.0)) }
        #[inline(always)] pub fn mul(self, o: F4) -> F4 { F4(f32x4_mul(self.0, o.0)) }
        #[inline(always)] pub fn lane(self, i: usize) -> f32 { let mut a = [0f32; 4]; unsafe { self.store(a.as_mut_ptr()); } a[i] }
        // rows a b c d (each four frames of one lane, or four lanes of one frame) -> columns
        #[inline(always)]
        pub fn transpose(a: F4, b: F4, c: F4, d: F4) -> (F4, F4, F4, F4) {
            let t0 = i32x4_shuffle::<0, 4, 1, 5>(a.0, b.0); let t1 = i32x4_shuffle::<2, 6, 3, 7>(a.0, b.0);
            let t2 = i32x4_shuffle::<0, 4, 1, 5>(c.0, d.0); let t3 = i32x4_shuffle::<2, 6, 3, 7>(c.0, d.0);
            (F4(i64x2_shuffle::<0, 2>(t0, t2)), F4(i64x2_shuffle::<1, 3>(t0, t2)), F4(i64x2_shuffle::<0, 2>(t1, t3)), F4(i64x2_shuffle::<1, 3>(t1, t3)))
        }
    }
}
#[cfg(not(all(target_arch = "wasm32", target_feature = "simd128")))]
mod f4 {
    #[derive(Clone, Copy)]
    pub struct F4(pub [f32; 4]);
    impl F4 {
        #[inline(always)] pub fn splat(x: f32) -> F4 { F4([x; 4]) }
        #[inline(always)] pub fn new(a: f32, b: f32, c: f32, d: f32) -> F4 { F4([a, b, c, d]) }
        #[inline(always)] pub unsafe fn load(p: *const f32) -> F4 { F4(core::ptr::read_unaligned(p as *const [f32; 4])) }
        #[inline(always)] pub unsafe fn store(self, p: *mut f32) { core::ptr::write_unaligned(p as *mut [f32; 4], self.0) }
        #[inline(always)] pub fn add(self, o: F4) -> F4 { let (a, b) = (self.0, o.0); F4([a[0] + b[0], a[1] + b[1], a[2] + b[2], a[3] + b[3]]) }
        #[inline(always)] pub fn sub(self, o: F4) -> F4 { let (a, b) = (self.0, o.0); F4([a[0] - b[0], a[1] - b[1], a[2] - b[2], a[3] - b[3]]) }
        #[inline(always)] pub fn mul(self, o: F4) -> F4 { let (a, b) = (self.0, o.0); F4([a[0] * b[0], a[1] * b[1], a[2] * b[2], a[3] * b[3]]) }
        #[inline(always)] pub fn lane(self, i: usize) -> f32 { self.0[i] }
        #[inline(always)]
        pub fn transpose(a: F4, b: F4, c: F4, d: F4) -> (F4, F4, F4, F4) {
            let (a, b, c, d) = (a.0, b.0, c.0, d.0);
            (F4([a[0], b[0], c[0], d[0]]), F4([a[1], b[1], c[1], d[1]]), F4([a[2], b[2], c[2], d[2]]), F4([a[3], b[3], c[3], d[3]]))
        }
    }
}
use f4::F4;

// ------------------------------------------------------------------ parameters
pub mod p {
    pub const GAIN: u32 = 0; pub const RATE: u32 = 1; pub const LP: u32 = 2; pub const HP: u32 = 3;
    pub const X: u32 = 4; pub const Y: u32 = 5; pub const Z: u32 = 6; pub const VX: u32 = 7; pub const VY: u32 = 8; pub const VZ: u32 = 9;
    pub const PAN: u32 = 10; pub const MAXD: u32 = 11; pub const SEND_A: u32 = 12; pub const SEND_B: u32 = 13;
    pub const STOP: u32 = 14; pub const LOOP: u32 = 15; pub const BUS: u32 = 16; pub const LOOP_START: u32 = 17; pub const LOOP_END: u32 = 18;
    pub const PRIO: u32 = 19;
}
// the smoothed ones (setTargetAtTime): index into Voice::cur / tgt / k
const S_GAIN: usize = 0; const S_RATE: usize = 1; const S_LP: usize = 2; const S_HP: usize = 3;
const S_X: usize = 4; const S_Y: usize = 5; const S_Z: usize = 6; const S_PAN: usize = 7; const S_SA: usize = 8; const S_SB: usize = 9;
const NS: usize = 10;

// biquad coefficients (RBJ), Q 1: Web Audio's BiquadFilterNode at Q = 0 dB, what every node-path filter uses; pass-through when off
#[derive(Clone, Copy)]
struct Coef { b0: f32, b1: f32, b2: f32, a1: f32, a2: f32, f: f32 }
const PASS: Coef = Coef { b0: 1.0, b1: 0.0, b2: 0.0, a1: 0.0, a2: 0.0, f: 0.0 };
fn coef(sr: f32, f: f32, high: bool) -> Coef {
    let w = 2.0 * core::f32::consts::PI * (f / sr).min(0.49);
    let (sw, cw) = (w.sin(), w.cos());
    let al = sw * 0.5; // sin w / (2 Q), Q = 1
    let a0 = 1.0 / (1.0 + al);
    let (b0, b1) = if high { ((1.0 + cw) * 0.5, -(1.0 + cw)) } else { ((1.0 - cw) * 0.5, 1.0 - cw) };
    Coef { b0: b0 * a0, b1: b1 * a0, b2: b0 * a0, a1: -2.0 * cw * a0, a2: (1.0 - al) * a0, f }
}

#[derive(Clone, Copy)]
pub struct Voice {
    pub on: bool, pub gen: u16, pub sample: u32, pub prio: u8, pub flags: u32, pub bus: u8,
    pub pos: u64, pub delay: u32, pub ls: u64, pub le: u64, // fixed-point position, loop points
    pub stopping: bool,
    cur: [f32; NS], tgt: [f32; NS], k: [f32; NS], moving: u32, // smoothed params (k: per-block factor)
    pub vx: f32, pub vy: f32, pub vz: f32, pub max_d: f32,
    hp: Coef, lp: Coef, z: [[f32; 5]; 2], hist: [[f32; HIST]; 2], // filter states per channel: hp z1 z2, lp z1 z2, far
    // this block's spatial result and the last block's (for the ramps)
    gl: f32, gr: f32, pgl: f32, pgr: f32, sh: f32, itd: f32, di: u32, dop: f32, air: f32, pub score: f32, heard: bool, fresh: bool, fading: bool,
}
impl Default for Voice {
    fn default() -> Self {
        let mut cur = [0.0; NS]; cur[S_RATE] = 1.0;
        Voice { on: false, gen: 0, sample: 0, prio: 0, flags: 0, bus: 0, pos: 0, delay: 0, ls: 0, le: 0, stopping: false,
            cur, tgt: cur, k: [0.0; NS], moving: 0, vx: 0.0, vy: 0.0, vz: 0.0, max_d: 48.0,
            hp: PASS, lp: PASS, z: [[0.0; 5]; 2], hist: [[0.0; HIST]; 2],
            gl: 0.0, gr: 0.0, pgl: 0.0, pgr: 0.0, sh: 0.0, itd: 0.0, di: 0, dop: 1.0, air: 0.0, score: 0.0, heard: false, fresh: true, fading: false }
    }
}

pub struct Sample { pub data: Vec<f32>, pub frames: usize, pub ch: usize, pub rate: f32 } // ch planes of frames + 1 (guard)

pub struct Mixer {
    pub sr: f32, pub voices: Vec<Voice>, pub samples: Vec<Sample>, free_samples: Vec<u32>, pub out: Vec<f32>, pub audible: usize,
    pub lis: [f32; 9], // x y z, forward x y z, velocity x y z (blocks per second)
    order: Vec<u32>, keys: Vec<f32>, next_free: usize,
    er: Vec<f32>, er_w: usize, pub er_taps: [f32; 12], // 6 x (delay s, gain)
    pub stats: [u32; 8], // active, mixed, virtual, steals, lanes, samples, sample MB x 100, starts
    // scratch (one group of four lanes)
    xin: Vec<f32>, xfar: Vec<f32>, rows: Vec<f32>, // [BLOCK*4], [BLOCK*4], 4 x (near BLOCK + far HIST+BLOCK)
}

#[inline(always)]
fn smooth_k(tc: f32, sr: f32) -> f32 { if tc <= 0.0 { 0.0 } else { (-(BLOCK as f32) / (tc * sr)).exp() } }

impl Mixer {
    pub fn new() -> Self {
        Mixer { sr: 48000.0, voices: Vec::new(), samples: Vec::new(), free_samples: Vec::new(), out: vec![0.0; BLOCK * NOUT * 2], audible: 1024,
            lis: [0.0, 0.0, 0.0, 0.0, 0.0, -1.0, 0.0, 0.0, 0.0], order: Vec::new(), keys: Vec::new(), next_free: 0,
            er: Vec::new(), er_w: 0, er_taps: [0.0; 12], stats: [0; 8],
            xin: vec![0.0; BLOCK * 4], xfar: vec![0.0; BLOCK * 4], rows: vec![0.0; 4 * (BLOCK + HIST + BLOCK)] }
    }
    pub fn init(&mut self, sr: f32, max_voices: usize, audible: usize) {
        self.sr = sr; self.voices = vec![Voice::default(); max_voices.clamp(1, 65535)]; self.audible = audible.min(self.voices.len());
        self.order = Vec::with_capacity(max_voices); self.keys = vec![0.0; max_voices];
        self.er = vec![0.0; (sr as usize / 8).next_power_of_two() * 2]; self.er_w = 0;
    }
    // ---------------------------------------------------------------- samples
    pub fn sample_alloc(&mut self, frames: usize, ch: usize, rate: f32) -> u32 {
        let ch = ch.clamp(1, 2);
        let s = Sample { data: vec![0.0; (frames + 1) * ch], frames, ch, rate: if rate > 0.0 { rate } else { 1.0 } };
        if let Some(id) = self.free_samples.pop() { self.samples[id as usize] = s; id } else { self.samples.push(s); (self.samples.len() - 1) as u32 }
    }
    pub fn sample_ptr(&mut self, id: u32) -> *mut f32 { self.samples.get_mut(id as usize).map_or(core::ptr::null_mut(), |s| s.data.as_mut_ptr()) }
    pub fn sample_free(&mut self, id: u32) {
        let Some(s) = self.samples.get_mut(id as usize) else { return };
        if s.frames == 0 && s.data.is_empty() { return; }
        *s = Sample { data: Vec::new(), frames: 0, ch: 1, rate: 1.0 };
        for v in self.voices.iter_mut() { if v.on && v.sample == id { v.on = false; } }
        self.free_samples.push(id);
    }
    // ---------------------------------------------------------------- voices
    fn handle(&self, i: usize) -> u32 { ((self.voices[i].gen as u32) << 16) | i as u32 }
    fn slot(&self, h: u32) -> Option<usize> {
        let i = (h & 0xffff) as usize;
        if i < self.voices.len() && self.voices[i].on && self.voices[i].gen as u32 == h >> 16 { Some(i) } else { None }
    }
    // a free slot, else steal the least important: lowest priority, then the quietest
    pub fn start(&mut self, sample: u32, prio: u8, flags: u32, delay_s: f32, offset_s: f32) -> u32 {
        let Some(sm) = self.samples.get(sample as usize) else { return 0 };
        if sm.frames < 2 || self.voices.is_empty() { return 0; }
        let n = self.voices.len(); let mut pick = None;
        for k in 0..n { let i = (self.next_free + k) % n; if !self.voices[i].on { pick = Some(i); break; } }
        if pick.is_none() {
            let mut best = usize::MAX; let mut bs = f32::MAX;
            for (i, v) in self.voices.iter().enumerate() {
                let s = v.prio as f32 * 1000.0 + v.score;
                if v.prio <= prio && s < bs { bs = s; best = i; }
            }
            if best == usize::MAX { return 0; }
            self.stats[3] += 1; pick = Some(best);
        }
        let i = pick.unwrap(); self.next_free = (i + 1) % n;
        let gen = self.voices[i].gen.wrapping_add(1).max(1);
        let frames = sm.frames as u64; let sr = self.sr;
        let off = ((offset_s.max(0.0) * sr) as u64).min(frames - 1);
        self.voices[i] = Voice { on: true, gen, sample, prio, flags, pos: off << 32, delay: (delay_s.max(0.0) * sr) as u32, ls: 0, le: frames << 32, ..Voice::default() };
        self.stats[7] += 1;
        self.handle(i)
    }
    pub fn set(&mut self, h: u32, pr: u32, v: f32, tc: f32) {
        let Some(i) = self.slot(h) else { return };
        let sr = self.sr; let frames = self.samples[self.voices[i].sample as usize].frames as u64;
        let o = &mut self.voices[i];
        fn smooth(o: &mut Voice, s: usize, v: f32, tc: f32, sr: f32) { o.tgt[s] = v; o.k[s] = smooth_k(tc, sr); if tc <= 0.0 { o.cur[s] = v; o.moving &= !(1 << s); } else { o.moving |= 1 << s; } }
        match pr {
            p::GAIN => smooth(o, S_GAIN, v.max(0.0), tc, sr), p::RATE => smooth(o, S_RATE, v.clamp(0.01, 16.0), tc, sr),
            p::LP => smooth(o, S_LP, v.max(0.0), tc, sr), p::HP => smooth(o, S_HP, v.max(0.0), tc, sr),
            p::X => smooth(o, S_X, v, tc, sr), p::Y => smooth(o, S_Y, v, tc, sr), p::Z => smooth(o, S_Z, v, tc, sr),
            p::PAN => smooth(o, S_PAN, v.clamp(-1.0, 1.0), tc, sr), p::SEND_A => smooth(o, S_SA, v.max(0.0), tc, sr), p::SEND_B => smooth(o, S_SB, v.max(0.0), tc, sr),
            p::VX => o.vx = v, p::VY => o.vy = v, p::VZ => o.vz = v,
            p::MAXD => o.max_d = v.max(1.0),
            p::STOP => { // stop with a fade (s); 0 stops at once
                if v <= 0.0 { o.on = false; return; }
                o.stopping = true; o.tgt[S_GAIN] = 0.0; o.k[S_GAIN] = smooth_k(v / 3.0, sr); o.moving |= 1 << S_GAIN;
            }
            p::LOOP => { if v > 0.5 { o.flags |= 1 } else { o.flags &= !1 } }
            p::BUS => o.bus = (v as u32).min(NDRY as u32 - 1) as u8,
            p::LOOP_START => o.ls = (((v.max(0.0) * sr) as u64).min(frames.saturating_sub(2))) << 32,
            p::LOOP_END => { let e = if v <= 0.0 { frames } else { ((v * sr) as u64).clamp(2, frames) }; o.le = e << 32; }
            p::PRIO => o.prio = v as u8,
            _ => {}
        }
        if o.le <= o.ls + (1u64 << 32) { o.ls = 0; }
    }
    // the listener's frame: where it hears from, which way, and how it moves (Doppler)
    fn spatial(&mut self, i: usize) {
        let l = self.lis; let sr = self.sr; let o = &mut self.voices[i];
        // glides (setTargetAtTime per block)
        if o.moving != 0 {
            for s in 0..NS { if o.moving & (1 << s) != 0 {
                o.cur[s] = o.tgt[s] + (o.cur[s] - o.tgt[s]) * o.k[s];
                if (o.cur[s] - o.tgt[s]).abs() <= 1e-5 * (1.0 + o.tgt[s].abs()) { o.cur[s] = o.tgt[s]; o.moving &= !(1 << s); }
            } }
        }
        let gain = o.cur[S_GAIN];
        if o.flags & 2 == 0 {
            // not in space: centred is full level on both sides (a mono node into a stereo bus), else equal-power pan
            let pan = o.cur[S_PAN];
            if pan == 0.0 { o.gl = gain; o.gr = gain; } else { let x = (pan + 1.0) * 0.5; o.gl = (1.0 - x).sqrt() * gain; o.gr = x.sqrt() * gain; }
            o.sh = 0.0; o.itd = 0.0; o.dop = 1.0; o.air = 0.0; o.score = gain; return;
        }
        let (dx, dy, dz) = (o.cur[S_X] - l[0], o.cur[S_Y] - l[1], o.cur[S_Z] - l[2]);
        let d2 = dx * dx + dy * dy + dz * dz; let d = d2.sqrt().max(0.001);
        // the engine's own law (audio.js att): 1/sqrt(1 + d^2/36), faded to nothing at maxD
        let att = if o.flags & 8 != 0 { 1.0 } else { let f = (d / o.max_d).min(1.0); (1.0 - f * f * f) / (1.0 + d2 / 36.0).sqrt() };
        // right of the facing (forward x up)
        let (fx, fz) = (l[3], l[5]); let fl = (fx * fx + fz * fz).sqrt().max(1e-6); let (rx, rz) = (-fz / fl, fx / fl);
        let side = ((dx * rx + dz * rz) / d).clamp(-1.0, 1.0);
        let x = (side + 1.0) * 0.5;
        o.gl = (1.0 - x).sqrt() * att * gain; o.gr = x.sqrt() * att * gain;
        o.itd = side * ITD_MAX * sr; // + : the left ear hears it late
        o.sh = side.abs() * 0.6;     // the far ear's high cut (one-pole amount)
        // Doppler: closing speed along the line (blocks/s; sound at 343 m/s, a block a metre)
        let vr = ((o.vx - l[6]) * dx + (o.vy - l[7]) * dy + (o.vz - l[8]) * dz) / d;
        o.dop = (343.0 / (343.0 + vr)).clamp(0.5, 2.0);
        // air: the far high end goes first (audio.js voice: 16 kHz / (1 + (d - 12) / 12) past 12 blocks)
        o.air = if o.flags & 16 != 0 && d > 12.0 { (16000.0 / (1.0 + (d - 12.0) / 12.0)).max(400.0) } else { 0.0 };
        o.score = gain * att;
    }
    // the filters this block (recomputed only when the cutoff moved by more than ~1 %)
    fn filters(&mut self, i: usize) {
        let sr = self.sr; let o = &mut self.voices[i];
        let mut lp = o.cur[S_LP]; if o.air > 0.0 && (lp <= 0.0 || o.air < lp) { lp = o.air; }
        let lp_on = lp > 0.0 && lp < sr * 0.45; let hp = o.cur[S_HP]; let hp_on = hp > 20.0;
        if !lp_on { if o.lp.f != 0.0 { o.lp = PASS; o.z[0][2] = 0.0; o.z[0][3] = 0.0; o.z[1][2] = 0.0; o.z[1][3] = 0.0; } }
        else if (lp - o.lp.f).abs() > o.lp.f * 0.01 { o.lp = coef(sr, lp, false); }
        if !hp_on { if o.hp.f != 0.0 { o.hp = PASS; o.z[0][0] = 0.0; o.z[0][1] = 0.0; o.z[1][0] = 0.0; o.z[1][1] = 0.0; } }
        else if (hp - o.hp.f).abs() > o.hp.f * 0.01 { o.hp = coef(sr, hp, true); }
    }

    pub fn process(&mut self) {
        let n = BLOCK;
        for x in self.out.iter_mut() { *x = 0.0; }
        // who is heard: everyone when they fit, else the loudest (and most important) `audible`
        self.order.clear();
        for i in 0..self.voices.len() { if self.voices[i].on { self.spatial(i); self.order.push(i as u32); } }
        let active = self.order.len();
        if active > self.audible {
            for &i in self.order.iter() { let v = &self.voices[i as usize]; self.keys[i as usize] = v.prio as f32 * 10.0 + v.score * if v.heard { 1.5 } else { 1.0 }; }   // the heard ones keep their place unless clearly beaten (no flapping)
            let keys = &self.keys;
            self.order.select_nth_unstable_by(self.audible, |a, b| keys[*b as usize].partial_cmp(&keys[*a as usize]).unwrap_or(core::cmp::Ordering::Equal));
        }
        let mixed = active.min(self.audible);
        // the virtual ones: time moves on, nothing is heard; the ones heard last block fade out over this one
        let mut fading = 0usize;
        for k in mixed..active {
            let i = self.order[k] as usize;
            if self.voices[i].heard && !self.voices[i].stopping { self.voices[i].fading = true; self.order.swap(k, mixed + fading); fading += 1; } else { self.advance(i); }
        }
        // the heard ones (and the fading), four lanes at a time
        let mut lanes: [(u32, u8); 4] = [(0, 0); 4]; let mut nl = 0usize; let mut total_lanes = 0u32;
        for k in 0..mixed + fading {
            let i = self.order[k] as usize;
            if self.voices[i].stopping && self.voices[i].cur[S_GAIN] < 1e-3 { self.voices[i].on = false; continue; }
            self.filters(i);
            let ch = self.samples[self.voices[i].sample as usize].ch;
            let lanes_needed = if ch == 2 && self.voices[i].flags & 2 == 0 { 2 } else { 1 };
            if nl + lanes_needed > 4 { self.group(&lanes[..nl]); total_lanes += nl as u32; nl = 0; }
            for c in 0..lanes_needed { lanes[nl] = (i as u32, c as u8 | if lanes_needed == 2 { 2 } else { 0 }); nl += 1; }
        }
        if nl > 0 { self.group(&lanes[..nl]); total_lanes += nl as u32; }
        // positions move on (after the group pass, which reads them); the ramps start from here next block
        for k in 0..mixed {
            let i = self.order[k] as usize; let o = &mut self.voices[i];
            o.pgl = o.gl; o.pgr = o.gr; o.heard = true; o.fresh = false;
        }
        for k in mixed..active { let o = &mut self.voices[self.order[k] as usize]; if o.fading { o.z = [[0.0; 5]; 2]; o.hist = [[0.0; HIST]; 2]; } o.heard = false; o.fresh = false; o.fading = false; }
        self.early_reflections();
        let mut bytes = 0usize; for s in self.samples.iter() { bytes += s.data.len() * 4; }
        self.stats = [active as u32, mixed as u32, (active - mixed) as u32, self.stats[3], total_lanes, (self.samples.len() - self.free_samples.len()) as u32, (bytes / 10_000) as u32, self.stats[7]];
        let _ = n;
    }
    fn step_of(&self, o: &Voice) -> u64 {
        let r = self.samples[o.sample as usize].rate;
        ((o.cur[S_RATE] * o.dop * r) as f64 * FP) as u64
    }
    // a virtual voice: keep time
    fn advance(&mut self, i: usize) {
        let n = BLOCK as u32; let step = self.step_of(&self.voices[i]); let o = &mut self.voices[i];
        if o.stopping && o.cur[S_GAIN] < 1e-3 { o.on = false; return; }
        if o.delay >= n { o.delay -= n; return; }
        let run = (n - o.delay) as u64; o.delay = 0;
        o.pos = o.pos.wrapping_add(step.wrapping_mul(run));
        if o.pos >= o.le {
            if o.flags & 1 != 0 && o.le > o.ls { o.pos = o.ls + (o.pos - o.le) % (o.le - o.ls); } else { o.on = false; }
        }
        if o.heard || o.fading { o.z = [[0.0; 5]; 2]; o.hist = [[0.0; HIST]; 2]; } // it comes back clean
    }
    // stage 1: one lane's samples into the interleaved block; returns false when the voice ended
    fn resample(&mut self, i: usize, c: usize, lane: usize, commit: bool) -> bool {
        let n = BLOCK; let step = self.step_of(&self.voices[i]);
        let (xin, samples, voices) = (&mut self.xin, &self.samples, &mut self.voices);
        let o = &mut voices[i]; let sm = &samples[o.sample as usize];
        let plane = sm.frames + 1;
        let positional_stereo = sm.ch == 2 && o.flags & 2 != 0;
        let d = &sm.data[c.min(sm.ch - 1) * plane..]; let d2 = if positional_stereo { &sm.data[plane..] } else { d };
        let mut s = 0usize; let mut pos = o.pos; let mut ended = false; let mut delay = o.delay;
        if delay as usize >= n { for k in 0..n { xin[k * 4 + lane] = 0.0; } if commit { o.delay -= n as u32; } return true; }
        while s < delay as usize { xin[s * 4 + lane] = 0.0; s += 1; }
        delay = 0;
        let looped = o.flags & 1 != 0 && o.le > o.ls;
        while s < n {
            if pos >= o.le { if looped { pos = o.ls + (pos - o.le) % (o.le - o.ls); } else { ended = true; break; } }
            let avail = if step == 0 { n as u64 } else { (o.le - pos + step - 1) / step };
            let m = (avail as usize).min(n - s);
            unsafe {
                if positional_stereo {
                    for k in 0..m {
                        let ip = (pos >> 32) as usize; let fr = (pos as u32) as f32 * INV_FP;
                        let a = *d.get_unchecked(ip) + *d2.get_unchecked(ip); let b = *d.get_unchecked(ip + 1) + *d2.get_unchecked(ip + 1);
                        *xin.get_unchecked_mut((s + k) * 4 + lane) = (a + (b - a) * fr) * 0.5; pos = pos.wrapping_add(step);
                    }
                } else {
                    for k in 0..m {
                        let ip = (pos >> 32) as usize; let fr = (pos as u32) as f32 * INV_FP;
                        let a = *d.get_unchecked(ip); let b = *d.get_unchecked(ip + 1);
                        *xin.get_unchecked_mut((s + k) * 4 + lane) = a + (b - a) * fr; pos = pos.wrapping_add(step);
                    }
                }
            }
            s += m;
            if step == 0 { break; }
        }
        while s < n { xin[s * 4 + lane] = 0.0; s += 1; }
        if commit { o.pos = pos; o.delay = delay; if ended { o.on = false; } }
        !ended
    }
    // stages 1-4 for up to four lanes: (voice, channel | 2 when the voice is split over two lanes)
    fn group(&mut self, lanes: &[(u32, u8)]) {
        let n = BLOCK; let nl = lanes.len();
        // 1. resample; the second lane of a split voice commits its position
        for (l, &(i, c)) in lanes.iter().enumerate() {
            let split = c & 2 != 0; let ch = (c & 1) as usize;
            self.resample(i as usize, ch, l, !split || ch == 1);
        }
        for l in nl..4 { for s in 0..n { self.xin[s * 4 + l] = 0.0; } }
        // 2. filters and head shadow across the lanes
        let mut st = [[0f32; 4]; 5]; let mut cf = [[0f32; 4]; 10]; let mut ash = [1f32; 4];
        for (l, &(i, c)) in lanes.iter().enumerate() {
            let o = &self.voices[i as usize]; let ch = (c & 1) as usize;
            for k in 0..5 { st[k][l] = o.z[ch][k]; }
            let (h, p) = (o.hp, o.lp);
            let v = [h.b0, h.b1, h.b2, h.a1, h.a2, p.b0, p.b1, p.b2, p.a1, p.a2];
            for k in 0..10 { cf[k][l] = v[k]; }
            ash[l] = 1.0 - o.sh;
        }
        for l in nl..4 { cf[0][l] = 1.0; cf[5][l] = 1.0; }
        let ld = |a: &[f32; 4]| F4::new(a[0], a[1], a[2], a[3]);
        let (hb0, hb1, hb2, ha1, ha2) = (ld(&cf[0]), ld(&cf[1]), ld(&cf[2]), ld(&cf[3]), ld(&cf[4]));
        let (lb0, lb1, lb2, la1, la2) = (ld(&cf[5]), ld(&cf[6]), ld(&cf[7]), ld(&cf[8]), ld(&cf[9]));
        let a_sh = ld(&ash);
        let (mut h1, mut h2, mut l1, mut l2, mut far) = (ld(&st[0]), ld(&st[1]), ld(&st[2]), ld(&st[3]), ld(&st[4]));
        unsafe {
            let px = self.xin.as_mut_ptr(); let pf = self.xfar.as_mut_ptr();
            for s in 0..n {
                let x = F4::load(px.add(s * 4));
                let y = hb0.mul(x).add(h1); h1 = hb1.mul(x).sub(ha1.mul(y)).add(h2); h2 = hb2.mul(x).sub(ha2.mul(y));
                let w = lb0.mul(y).add(l1); l1 = lb1.mul(y).sub(la1.mul(w)).add(l2); l2 = lb2.mul(y).sub(la2.mul(w));
                far = far.add(w.sub(far).mul(a_sh));
                w.store(px.add(s * 4)); far.store(pf.add(s * 4));
            }
        }
        // keep the states (flushing the tiny ones: no denormals)
        let fl = |x: f32| if x.abs() < 1e-20 { 0.0 } else { x };
        for (l, &(i, c)) in lanes.iter().enumerate() {
            let o = &mut self.voices[i as usize]; let ch = (c & 1) as usize;
            o.z[ch] = [fl(h1.lane(l)), fl(h2.lane(l)), fl(l1.lane(l)), fl(l2.lane(l)), fl(far.lane(l))];
        }
        // 3. transpose to rows: lane l near at rows[l*RS .. +BLOCK], far at rows[l*RS + BLOCK .. + HIST + BLOCK]
        const RS: usize = BLOCK + HIST + BLOCK;
        for (l, &(i, c)) in lanes.iter().enumerate() {
            let o = &self.voices[i as usize]; let ch = (c & 1) as usize;
            self.rows[l * RS + BLOCK..l * RS + BLOCK + HIST].copy_from_slice(&o.hist[ch]);
        }
        unsafe {
            let px = self.xin.as_ptr(); let pf = self.xfar.as_ptr(); let pr = self.rows.as_mut_ptr();
            let mut s = 0;
            while s < n {
                let (a, b, c, d) = F4::transpose(F4::load(px.add(s * 4)), F4::load(px.add(s * 4 + 4)), F4::load(px.add(s * 4 + 8)), F4::load(px.add(s * 4 + 12)));
                a.store(pr.add(s)); b.store(pr.add(RS + s)); c.store(pr.add(2 * RS + s)); d.store(pr.add(3 * RS + s));
                let (a, b, c, d) = F4::transpose(F4::load(pf.add(s * 4)), F4::load(pf.add(s * 4 + 4)), F4::load(pf.add(s * 4 + 8)), F4::load(pf.add(s * 4 + 12)));
                let o = BLOCK + HIST + s;
                a.store(pr.add(o)); b.store(pr.add(RS + o)); c.store(pr.add(2 * RS + o)); d.store(pr.add(3 * RS + o));
                s += 4;
            }
        }
        // 4. per lane: gains, the interaural delay, the buses and the sends
        for (l, &(i, c)) in lanes.iter().enumerate() {
            let ch = (c & 1) as usize; let split = c & 2 != 0;
            let row = l * RS;
            {
                let o = &mut self.voices[i as usize];
                o.hist[ch].copy_from_slice(&self.rows[row + BLOCK + BLOCK..row + BLOCK + BLOCK + HIST]);
                // the interaural delay walks a frame per block (no jumps)
                let want = (o.itd.abs() as u32).min(HIST as u32 - 1);
                if !split { if want > o.di { o.di += 1; } else if want < o.di { o.di -= 1; } }
            }
            let o = &self.voices[i as usize];
            // a new voice starts at its level (its own attack), one coming back from virtual fades in over the block
            let (g0l, g0r) = if o.heard { (o.pgl, o.pgr) } else if o.fresh { (o.gl, o.gr) } else { (0.0, 0.0) };
            let (mut gl0, mut gl1, mut gr0, mut gr1) = (g0l, o.gl, g0r, o.gr);
            if o.fading { gl1 = 0.0; gr1 = 0.0; }
            if split { if ch == 0 { gr0 = 0.0; gr1 = 0.0; } else { gl0 = 0.0; gl1 = 0.0; } }
            // the ears: the near one hears the voice, the far one the shadowed, delayed copy
            let near = row; let farp = row + BLOCK + HIST - o.di as usize;
            let (lsrc, rsrc) = if o.flags & 2 == 0 || o.itd == 0.0 { (near, near) } else if o.itd > 0.0 { (farp, near) } else { (near, farp) };
            let bus = o.bus as usize; let (sa, sb) = (o.cur[S_SA], o.cur[S_SB]);
            let _ = o;
            let out = &mut self.out; let rows = &self.rows;
            let mut acc = |dst: usize, src: usize, g0: f32, g1: f32| {
                if g0 == 0.0 && g1 == 0.0 { return; }
                let dg = (g1 - g0) / n as f32;
                let mut g = F4::new(g0, g0 + dg, g0 + 2.0 * dg, g0 + 3.0 * dg); let d4 = F4::splat(4.0 * dg);
                unsafe {
                    let po = out.as_mut_ptr().add(dst * BLOCK); let ps = rows.as_ptr().add(src);
                    let mut s = 0;
                    while s < n { let y = F4::load(po.add(s)).add(F4::load(ps.add(s)).mul(g)); y.store(po.add(s)); g = g.add(d4); s += 4; }
                }
            };
            acc(bus * 2, lsrc, gl0, gl1); acc(bus * 2 + 1, rsrc, gr0, gr1);
            if sa > 0.0 { acc(NDRY * 2, lsrc, gl0 * sa, gl1 * sa); acc(NDRY * 2 + 1, rsrc, gr0 * sa, gr1 * sa); }
            if sb > 0.0 { acc(NDRY * 2 + 2, lsrc, gl0 * sb, gl1 * sb); acc(NDRY * 2 + 3, rsrc, gr0 * sb, gr1 * sb); }
        }
    }
    // early reflections on the sends: six taps of the room (from the acoustic probe) into the world bus
    fn early_reflections(&mut self) {
        let n = BLOCK; let sr = self.sr;
        if self.er.is_empty() || !self.er_taps.iter().skip(1).step_by(2).any(|g| *g > 0.0) { return; }
        let m = self.er.len() / 2 - 1; let (a, b) = (NDRY * 2 * n, (NDRY * 2 + 2) * n);
        for s in 0..n {
            let w = self.er_w;
            let (inl, inr) = (self.out[a + s] + self.out[b + s], self.out[a + n + s] + self.out[b + n + s]);
            self.er[2 * w] = inl; self.er[2 * w + 1] = inr;
            let (mut el, mut erv) = (0.0, 0.0);
            for k in 0..6 {
                let (dt, g) = (self.er_taps[2 * k], self.er_taps[2 * k + 1]); if g <= 0.0 { continue; }
                let j = (w + m + 1 - ((dt * sr) as usize).min(m)) & m;
                if k % 2 == 0 { el += self.er[2 * j] * g; erv += self.er[2 * j + 1] * g * 0.8; } else { erv += self.er[2 * j + 1] * g; el += self.er[2 * j] * g * 0.8; }
            }
            self.out[s] += el; self.out[n + s] += erv;
            self.er_w = (w + 1) & m;
        }
    }
}

// ------------------------------------------------------------------ the flat C ABI (src/audio/mixer.js)
static mut MIX: *mut Mixer = core::ptr::null_mut();
#[allow(static_mut_refs)]
fn mx() -> &'static mut Mixer { unsafe { if MIX.is_null() { MIX = Box::into_raw(Box::new(Mixer::new())); } &mut *MIX } }
#[no_mangle] pub extern "C" fn mix_init(sr: f32, max_voices: u32, audible: u32) { mx().init(sr, max_voices as usize, audible as usize) }
#[no_mangle] pub extern "C" fn mix_sample_alloc(frames: u32, ch: u32, rate: f32) -> u32 { mx().sample_alloc(frames as usize, ch as usize, rate) }
#[no_mangle] pub extern "C" fn mix_sample_ptr(id: u32) -> *mut f32 { mx().sample_ptr(id) }
#[no_mangle] pub extern "C" fn mix_sample_free(id: u32) { mx().sample_free(id) }
#[no_mangle] pub extern "C" fn mix_start(sample: u32, prio: u32, flags: u32, delay: f32, offset: f32) -> u32 { mx().start(sample, prio as u8, flags, delay, offset) }
#[no_mangle] pub extern "C" fn mix_set(h: u32, p: u32, v: f32, tc: f32) { mx().set(h, p, v, tc) }
#[no_mangle] pub extern "C" fn mix_listener_ptr() -> *mut f32 { mx().lis.as_mut_ptr() }
#[no_mangle] pub extern "C" fn mix_er_ptr() -> *mut f32 { mx().er_taps.as_mut_ptr() }
#[no_mangle] pub extern "C" fn mix_process() { mx().process() }
#[no_mangle] pub extern "C" fn mix_out_ptr() -> *const f32 { mx().out.as_ptr() }
#[no_mangle] pub extern "C" fn mix_stats_ptr() -> *const u32 { mx().stats.as_ptr() }
#[no_mangle] pub extern "C" fn mix_alive(h: u32) -> u32 { mx().slot(h).is_some() as u32 }
#[no_mangle] pub extern "C" fn mix_simd() -> u32 { if cfg!(all(target_arch = "wasm32", target_feature = "simd128")) { 1 } else { 0 } }
#[no_mangle] pub extern "C" fn mix_outs() -> u32 { NOUT as u32 }

#[cfg(test)]
mod tests {
    use super::*;
    fn mixer(n: usize) -> Mixer { let mut m = Mixer::new(); m.init(48000.0, n, n); m }
    fn sine(m: &mut Mixer, frames: usize, f: f32) -> u32 {
        let id = m.sample_alloc(frames, 1, 1.0);
        for i in 0..frames { m.samples[id as usize].data[i] = (i as f32 * f * 2.0 * core::f32::consts::PI / 48000.0).sin(); }
        id
    }
    fn rms(x: &[f32]) -> f32 { (x.iter().map(|v| v * v).sum::<f32>() / x.len() as f32).sqrt() }
    #[test] fn plays_centred_at_full_level_and_ends() {
        let mut m = mixer(8); let s = sine(&mut m, 4800, 440.0);
        let h = m.start(s, 1, 0, 0.0, 0.0); m.set(h, p::GAIN, 0.5, 0.0);
        m.process(); let l = rms(&m.out[0..BLOCK]); let r = rms(&m.out[BLOCK..2 * BLOCK]);
        assert!((l - 0.5 * 0.7071).abs() < 0.03, "l {l}"); assert!((l - r).abs() < 1e-6);
        for _ in 0..60 { m.process(); }
        assert_eq!(m.stats[0], 0, "a one-shot ends");
    }
    #[test] fn loops_and_loop_points() {
        let mut m = mixer(8); let s = sine(&mut m, 1000, 480.0);
        let h = m.start(s, 1, 1, 0.0, 0.0); m.set(h, p::GAIN, 1.0, 0.0); m.set(h, p::LOOP_END, 0.01, 0.0);
        for _ in 0..100 { m.process(); }
        assert_eq!(m.stats[0], 1); assert!(rms(&m.out[0..BLOCK]) > 0.3);
    }
    #[test] fn pans_right_with_delay_and_shadow_on_the_left() {
        let mut m = mixer(8); let s = sine(&mut m, 48000, 3000.0);
        m.lis = [0.0, 0.0, 0.0, 0.0, 0.0, -1.0, 0.0, 0.0, 0.0]; // facing -z: right is +x
        let h = m.start(s, 1, 2, 0.0, 0.0); m.set(h, p::GAIN, 1.0, 0.0); m.set(h, p::X, 3.0, 0.0);
        for _ in 0..40 { m.process(); }
        let l = rms(&m.out[0..BLOCK]); let r = rms(&m.out[BLOCK..2 * BLOCK]);
        assert!(r > l * 3.0, "l {l} r {r}");
        assert_eq!(m.voices[(h & 0xffff) as usize].di, 31);
    }
    #[test] fn distance_attenuates_and_maxd_silences() {
        let mut m = mixer(8); let s = sine(&mut m, 48000, 440.0);
        let near = m.start(s, 1, 3, 0.0, 0.0); m.set(near, p::GAIN, 1.0, 0.0); m.set(near, p::Z, -2.0, 0.0);
        m.process(); m.process(); let a = rms(&m.out[0..BLOCK]);
        m.set(near, p::Z, -30.0, 0.0); m.process(); m.process(); let b = rms(&m.out[0..BLOCK]);
        m.set(near, p::Z, -60.0, 0.0); m.process(); m.process(); let c = rms(&m.out[0..BLOCK]);
        assert!(a > b * 4.0 && c < 1e-6, "{a} {b} {c}");
    }
    #[test] fn lowpass_darkens() {
        let mut m = mixer(8); let s = sine(&mut m, 48000, 8000.0);
        let h = m.start(s, 1, 1, 0.0, 0.0); m.set(h, p::GAIN, 1.0, 0.0);
        m.process(); m.process(); let a = rms(&m.out[0..BLOCK]);
        m.set(h, p::LP, 500.0, 0.0); for _ in 0..4 { m.process(); } let b = rms(&m.out[0..BLOCK]);
        m.set(h, p::LP, 0.0, 0.0); m.set(h, p::HP, 20000.0, 0.0); for _ in 0..4 { m.process(); }
        assert!(b < a * 0.05, "{a} {b}");
    }
    #[test] fn doppler_raises_an_approaching_voice() {
        let mut m = mixer(8); let s = sine(&mut m, 48000, 440.0);
        let h = m.start(s, 1, 2 | 8, 0.0, 0.0); m.set(h, p::Z, -10.0, 0.0); m.set(h, p::VZ, 34.3, 0.0); m.set(h, p::GAIN, 1.0, 0.0);
        m.process(); assert!((m.voices[(h & 0xffff) as usize].dop - 1.111).abs() < 0.01);
    }
    #[test] fn virtual_past_audible_and_stereo_split() {
        let mut m = Mixer::new(); m.init(48000.0, 64, 8);
        let st = m.sample_alloc(9600, 2, 1.0);
        for i in 0..9600 { m.samples[st as usize].data[i] = 0.5; m.samples[st as usize].data[9601 + i] = -0.25; }
        let h = m.start(st, 2, 1, 0.0, 0.0); m.set(h, p::GAIN, 1.0, 0.0);
        let s = sine(&mut m, 9600, 440.0);
        for _ in 0..20 { let v = m.start(s, 0, 1, 0.0, 0.0); m.set(v, p::GAIN, 0.01, 0.0); }
        m.process(); m.process();
        assert_eq!(m.stats[0], 21); assert_eq!(m.stats[1], 8); assert_eq!(m.stats[2], 13);
        let mut sum = 0.0; let mut sumr = 0.0; for k in 0..BLOCK { sum += m.out[k]; sumr += m.out[BLOCK + k]; }
        assert!(sum / BLOCK as f32 > 0.45 && sumr / (BLOCK as f32) < -0.2, "stereo kept: {} {}", sum / BLOCK as f32, sumr / BLOCK as f32);
    }
    #[test] fn a_voice_losing_its_place_fades_out() {
        let mut m = Mixer::new(); m.init(48000.0, 8, 1); let s = sine(&mut m, 48000, 440.0);
        let a = m.start(s, 1, 1, 0.0, 0.0); m.set(a, p::GAIN, 0.2, 0.0); m.process();
        let b = m.start(s, 1, 1, 0.0, 0.0); m.set(b, p::GAIN, 0.25, 0.0); m.process();
        assert_eq!(m.stats[1], 1); assert!(!m.voices[(b & 0xffff) as usize].heard, "hysteresis: 0.25 does not beat a heard 0.2");
        m.set(b, p::GAIN, 1.0, 0.0); m.process();
        assert!(m.voices[(b & 0xffff) as usize].heard && !m.voices[(a & 0xffff) as usize].heard);
        assert_eq!(m.stats[4], 2, "the loser is mixed once more, fading");
    }
    #[test] fn glides_and_stop_fade() {
        let mut m = mixer(8); let s = sine(&mut m, 48000, 440.0);
        let h = m.start(s, 1, 1, 0.0, 0.0); m.set(h, p::GAIN, 1.0, 0.0); m.process();
        m.set(h, p::STOP, 0.05, 0.0);
        for _ in 0..80 { m.process(); }
        assert_eq!(m.stats[0], 0);
    }
    #[test] fn delay_and_free() {
        let mut m = mixer(8); let s = sine(&mut m, 4800, 440.0);
        let h = m.start(s, 1, 0, 0.01, 0.0); m.set(h, p::GAIN, 1.0, 0.0);
        m.process(); assert!(rms(&m.out[0..BLOCK]) < 1e-6);
        for _ in 0..3 { m.process(); } assert!(rms(&m.out[0..BLOCK]) > 0.1);
        m.sample_free(s); m.process(); assert_eq!(m.stats[0], 0);
        assert_eq!(m.sample_alloc(10, 1, 1.0), s, "the slot is reused");
    }
}
