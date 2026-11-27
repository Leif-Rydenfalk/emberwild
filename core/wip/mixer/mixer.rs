//! Voice mixer for the audio worklet (Leif: "the sound budget must be at least 10x"): thousands of tracked
//! sample voices, the loudest ~1000 mixed per 128-frame block. Per voice: gain (smoothed), playback rate with
//! linear interpolation, loop, start delay, one-pole-free biquad low-pass and high-pass (distance, occlusion),
//! 3-D position against the listener (distance attenuation, equal-power pan, a small interaural delay and head
//! shadow on the far ear, Doppler from the relative radial velocity), two reverb sends. Out: dry L/R, send A
//! L/R, send B L/R, ambience dry L/R (the native ConvolverNodes take the sends), early-reflection taps on the sends.
//! flags: 1 loop, 2 positional, 4 the ambience bus, 8 pan only (the caller attenuates: beds)
//! Voices past the audible count are virtual: they keep their place in time but cost nothing.

pub const BLOCK: usize = 128;
const ITD_MAX: f32 = 0.00066; // s: the widest interaural delay

#[derive(Clone, Copy, Default)]
struct Biquad { b0: f32, b1: f32, b2: f32, a1: f32, a2: f32, z1: f32, z2: f32, f: f32 }
impl Biquad {
    fn set(&mut self, sr: f32, f: f32, high: bool) {
        if (f - self.f).abs() < 0.5 { return; }
        self.f = f;
        let w = 2.0 * core::f32::consts::PI * (f / sr).min(0.49);
        let (sw, cw) = (w.sin(), w.cos());
        let al = sw / (2.0 * core::f32::consts::FRAC_1_SQRT_2);
        let a0 = 1.0 + al;
        let (b0, b1) = if high { ((1.0 + cw) / 2.0, -(1.0 + cw)) } else { ((1.0 - cw) / 2.0, 1.0 - cw) };
        self.b0 = b0 / a0; self.b1 = b1 / a0; self.b2 = b0 / a0; self.a1 = -2.0 * cw / a0; self.a2 = (1.0 - al) / a0;
    }
    #[inline(always)]
    fn run(&mut self, x: f32) -> f32 { // transposed direct form II
        let y = self.b0 * x + self.z1;
        self.z1 = self.b1 * x - self.a1 * y + self.z2;
        self.z2 = self.b2 * x - self.a2 * y;
        y
    }
}

#[derive(Clone, Copy)]
pub struct Voice {
    pub amb: bool, pub no_att: bool,
    pub on: bool, pub gen: u16, pub sample: u32, pub prio: u8, pub looped: bool, pub positional: bool,
    pub pos: f64, pub rate: f32, pub delay: u32, pub end: f64,
    pub gain: f32, pub g_t: f32, pub tc: f32, pub stop_fade: f32,
    pub lp: f32, pub hp: f32, lpf: Biquad, hpf: Biquad,
    pub x: f32, pub y: f32, pub z: f32, pub vx: f32, pub vy: f32, pub vz: f32,
    pub pan: f32, pub max_d: f32, pub send_a: f32, pub send_b: f32,
    gl: f32, gr: f32, ga: f32, gb: f32, shadow: f32, itd: f32, dop: f32, pub score: f32,
    ring: [f32; 32], rw: u32, far: f32,
}
impl Default for Voice {
    fn default() -> Self {
        Voice { amb: false, no_att: false, on: false, gen: 0, sample: 0, prio: 0, looped: false, positional: false, pos: 0.0, rate: 1.0, delay: 0, end: 0.0,
            gain: 0.0, g_t: 0.0, tc: 0.0, stop_fade: 0.0, lp: 0.0, hp: 0.0, lpf: Biquad::default(), hpf: Biquad::default(),
            x: 0.0, y: 0.0, z: 0.0, vx: 0.0, vy: 0.0, vz: 0.0, pan: 0.0, max_d: 48.0, send_a: 0.0, send_b: 0.0,
            gl: 0.0, gr: 0.0, ga: 0.0, gb: 0.0, shadow: 0.0, itd: 0.0, dop: 1.0, score: 0.0, ring: [0.0; 32], rw: 0, far: 0.0 }
    }
}

pub struct Mixer {
    pub sr: f32, pub voices: Vec<Voice>, pub samples: Vec<Vec<f32>>, pub out: Vec<f32>, pub audible: usize,
    pub lis: [f32; 9], // x y z, forward x y z, velocity x y z
    order: Vec<u32>, er: Vec<f32>, er_w: usize, pub er_taps: [f32; 12], // 6 x (delay s, gain)
    pub stats: [u32; 4], // active, mixed, virtual, steals
}

impl Mixer {
    pub fn new() -> Self {
        Mixer { sr: 48000.0, voices: Vec::new(), samples: Vec::new(), out: vec![0.0; BLOCK * 8], audible: 1024, lis: [0.0, 0.0, 0.0, 0.0, 0.0, -1.0, 0.0, 0.0, 0.0],
            order: Vec::new(), er: Vec::new(), er_w: 0, er_taps: [0.0; 12], stats: [0; 4] }
    }
    pub fn init(&mut self, sr: f32, max_voices: usize, audible: usize) {
        self.sr = sr; self.voices = vec![Voice::default(); max_voices]; self.audible = audible.min(max_voices);
        self.order = Vec::with_capacity(max_voices); self.er = vec![0.0; (sr as usize / 8).next_power_of_two() * 2]; self.er_w = 0;
    }
    pub fn sample_alloc(&mut self, len: usize) -> u32 { self.samples.push(vec![0.0; len]); (self.samples.len() - 1) as u32 }
    fn handle(&self, i: usize) -> u32 { ((self.voices[i].gen as u32) << 16) | i as u32 }
    fn slot(&self, h: u32) -> Option<usize> {
        let i = (h & 0xffff) as usize;
        if i < self.voices.len() && self.voices[i].on && self.voices[i].gen as u32 == h >> 16 { Some(i) } else { None }
    }
    // a free slot, else steal the least important: lowest priority, then the quietest
    pub fn start(&mut self, sample: u32, prio: u8, flags: u32, delay_s: f32, offset_s: f32) -> u32 {
        if sample as usize >= self.samples.len() || self.voices.is_empty() { return 0; }
        let mut pick = self.voices.iter().position(|v| !v.on);
        if pick.is_none() {
            let mut best = usize::MAX; let mut bs = f32::MAX;
            for (i, v) in self.voices.iter().enumerate() {
                let s = v.prio as f32 * 1000.0 + v.score;
                if v.prio <= prio && s < bs { bs = s; best = i; }
            }
            if best == usize::MAX { return 0; }
            self.stats[3] += 1; pick = Some(best);
        }
        let i = pick.unwrap();
        let gen = self.voices[i].gen.wrapping_add(1).max(1);
        let len = self.samples[sample as usize].len() as f64;
        self.voices[i] = Voice { on: true, gen, sample, prio, looped: flags & 1 != 0, positional: flags & 2 != 0, amb: flags & 4 != 0, no_att: flags & 8 != 0,
            pos: (offset_s as f64 * self.sr as f64).min(len - 1.0).max(0.0), delay: (delay_s.max(0.0) * self.sr) as u32, end: len, ..Voice::default() };
        self.handle(i)
    }
    pub fn set(&mut self, h: u32, p: u32, v: f32, tc: f32) {
        let Some(i) = self.slot(h) else { return };
        let o = &mut self.voices[i];
        match p {
            0 => { o.g_t = v; o.tc = tc; if tc <= 0.0 { o.gain = v; } }
            1 => o.rate = v.max(0.01), 2 => o.lp = v, 3 => o.hp = v,
            4 => o.x = v, 5 => o.y = v, 6 => o.z = v, 7 => o.vx = v, 8 => o.vy = v, 9 => o.vz = v,
            10 => o.pan = v.clamp(-1.0, 1.0), 11 => o.max_d = v.max(1.0), 12 => o.send_a = v, 13 => o.send_b = v,
            14 => o.stop_fade = v.max(0.0005), // stop with a fade (s)
            15 => o.looped = v > 0.5,
            _ => {}
        }
    }
    // the listener's frame: where it hears from, which way, and how it moves (Doppler)
    fn spatial(&mut self, i: usize) {
        let l = self.lis; let o = &mut self.voices[i];
        if !o.positional {
            let a = (o.pan + 1.0) * 0.25 * core::f32::consts::PI;
            o.gl = a.cos(); o.gr = a.sin(); o.shadow = 0.0; o.itd = 0.0; o.dop = 1.0; o.score = o.gain; return;
        }
        let (dx, dy, dz) = (o.x - l[0], o.y - l[1], o.z - l[2]);
        let d = (dx * dx + dy * dy + dz * dz).sqrt().max(0.001);
        // the engine's own law: 1/sqrt(1 + d^2/36), faded to nothing at maxD
        let fade = 1.0 - (d / o.max_d).min(1.0).powi(3);
        let att = if o.no_att { 1.0 } else { fade / (1.0 + d * d / 36.0).sqrt() };
        // right of the facing (forward x right = up)
        let (fx, fz) = (l[3], l[5]); let (rx, rz) = (-fz, fx);
        let side = ((dx * rx + dz * rz) / d).clamp(-1.0, 1.0);
        let a = (side + 1.0) * 0.25 * core::f32::consts::PI;
        o.gl = a.cos() * att; o.gr = a.sin() * att;
        o.itd = side * ITD_MAX * self.sr; // + : the left ear hears it late
        o.shadow = side.abs() * 0.6;      // the far ear's high cut (one-pole amount)
        // Doppler: closing speed along the line (blocks/s; sound at 343 m/s, a block a metre)
        let vr = ((o.vx - l[6]) * dx + (o.vy - l[7]) * dy + (o.vz - l[8]) * dz) / d;
        o.dop = (343.0 / (343.0 + vr)).clamp(0.5, 2.0);
        o.score = o.gain * att;
    }
    pub fn process(&mut self) {
        let n = BLOCK; let sr = self.sr;
        for x in self.out.iter_mut() { *x = 0.0; }
        // who is heard: everyone when they fit, else the loudest (and most important) `audible`
        self.order.clear();
        for i in 0..self.voices.len() { if self.voices[i].on { self.spatial(i); self.order.push(i as u32); } }
        let active = self.order.len();
        if active > self.audible {
            let vs = &self.voices;
            self.order.select_nth_unstable_by(self.audible, |a, b| {
                let (x, y) = (&vs[*a as usize], &vs[*b as usize]);
                (y.prio as f32 * 10.0 + y.score).partial_cmp(&(x.prio as f32 * 10.0 + x.score)).unwrap_or(core::cmp::Ordering::Equal)
            });
        }
        let mixed = active.min(self.audible);
        for k in 0..active {
            let i = self.order[k] as usize;
            let virt = k >= mixed;
            let o = &mut self.voices[i];
            // gain smoothing (setTargetAtTime per block) and a stop fade
            if o.stop_fade > 0.0 { o.g_t = 0.0; o.tc = o.stop_fade / 3.0; }
            let g0 = o.gain;
            if o.tc > 0.0 { o.gain = o.g_t + (o.gain - o.g_t) * (-(n as f32) / (o.tc * sr)).exp(); } else { o.gain = o.g_t; }
            if o.stop_fade > 0.0 && o.gain < 1e-4 { o.on = false; continue; }
            let step = (o.rate * o.dop) as f64;
            if o.delay as usize >= n { o.delay -= n as u32; continue; }
            let d0 = o.delay as usize; o.delay = 0;
            if virt { // keep time, cost nothing
                o.pos += step * (n - d0) as f64;
                if o.pos >= o.end { if o.looped { o.pos %= o.end; } else { o.on = false; } }
                continue;
            }
            let lp_on = o.lp > 0.0 && o.lp < sr * 0.45; let hp_on = o.hp > 20.0;
            if lp_on { o.lpf.set(sr, o.lp, false); } if hp_on { o.hpf.set(sr, o.hp, true); }
            let buf = &self.samples[o.sample as usize]; let len = buf.len();
            let (gl0, gr0) = (o.gl * g0, o.gr * g0); let (gl1, gr1) = (o.gl * o.gain, o.gr * o.gain);
            let inv = 1.0 / n as f32;
            let itd = o.itd; let sh = o.shadow; let (sa, sb) = (o.send_a, o.send_b);
            // the far ear: darker (a one-pole head shadow) and later (a whole-sample interaural delay, <= 31)
            let di = (itd.abs() as u32).min(31); let a_sh = 1.0 - sh; let mut far = o.far; let mut rw = o.rw;
            let (out_l, rest) = self.out.split_at_mut(n); let (out_r, rest) = rest.split_at_mut(n);
            let (al, rest) = rest.split_at_mut(n); let (ar, rest) = rest.split_at_mut(n); let (bl, rest) = rest.split_at_mut(n); let (br, rest) = rest.split_at_mut(n);
            let (ml, mr) = rest.split_at_mut(n); let (dl, dr) = if o.amb { (ml, mr) } else { (out_l, out_r) };
            let mut p = o.pos; let mut ended = false; let last = (len - 1) as f64;
            let (lp_c, hp_c) = (&mut o.lpf, &mut o.hpf); let ring = &mut o.ring;
            for s in d0..n {
                if p >= last { if o.looped { p -= last; } else { ended = true; break; } }
                let ip = p as usize; let fr = (p - ip as f64) as f32;
                let (a0, a1) = unsafe { (*buf.get_unchecked(ip), *buf.get_unchecked(ip + 1)) };
                let mut x = a0 + (a1 - a0) * fr;
                if hp_on { x = hp_c.run(x); }
                if lp_on { x = lp_c.run(x); }
                let xf = if di > 0 || sh > 0.0 {
                    far += (x - far) * a_sh;
                    ring[(rw & 31) as usize] = far; let r = ring[((rw + 32 - di) & 31) as usize]; rw = rw.wrapping_add(1); r
                } else { x };
                let t = s as f32 * inv;
                let (l, r) = if itd > 0.0 { (xf, x) } else { (x, xf) };
                let (lv, rv) = (l * (gl0 + (gl1 - gl0) * t), r * (gr0 + (gr1 - gr0) * t));
                dl[s] += lv; dr[s] += rv;
                if sa > 0.0 { al[s] += lv * sa; ar[s] += rv * sa; }
                if sb > 0.0 { bl[s] += lv * sb; br[s] += rv * sb; }
                p += step;
            }
            o.far = far; o.rw = rw;
            o.pos = p;
            if ended { o.on = false; }
        }
        // early reflections on the sends: six taps of the room (from the acoustic probe)
        if self.er_taps.iter().skip(1).step_by(2).any(|g| *g > 0.0) && !self.er.is_empty() {
            let m = self.er.len() / 2 - 1;
            for s in 0..n {
                let w = self.er_w;
                let (inl, inr) = (self.out[2 * n + s] + self.out[4 * n + s], self.out[3 * n + s] + self.out[5 * n + s]);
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
        self.stats = [active as u32, mixed as u32, (active - mixed) as u32, self.stats[3]];
    }
}
