//! WorldGen._baseRaw (src/worldgen.js) and the 2D biome shaping it calls (src/terrain/biomes.js shape,
//! hotMask, swampMask), ported line for line: same noises, constants and f64 operation order, so every
//! output is bit-identical to the JS (see gen_math.rs for the rules). One call per column or per grid.

use crate::gen_math::*;
use crate::noise::{to_uint32, Simplex};

pub const SEA: f64 = 120.0;
const CSPL: [f64; 26] = [-1.3, 36., -0.8, 48., -0.55, 70., -0.36, 95., -0.24, 108., -0.15, 115., -0.08, 120.5, -0.03, 123., 0.04, 126., 0.2, 133., 0.45, 146., 0.75, 160., 1.2, 178.];

// TP flags (src/terrain/params.js), bit per flag
pub const F_EROSION: u32 = 1;
pub const F_LANDMARK: u32 = 2;
pub const F_WARPCLIM: u32 = 4;
pub const F_ECOTONES: u32 = 8;
pub const F_CANYONS: u32 = 16;
pub const F_FJORDS: u32 = 32;
pub const F_NATWATER: u32 = 64;

/// number of f64 outputs of base_raw: h C E T Hm V mtn land rt bw dw sw isle pl canyon fj ws
pub const NOUT: usize = 17;

pub struct Terrain {
    pub seed: i32,
    nw1: Simplex, nw2: Simplex, nw3: Simplex, nw4: Simplex,
    n_c: Simplex, n_e: Simplex, n_w: Simplex, n_r: Simplex, n_h: Simplex, n_d: Simplex,
    n_pl: Simplex, n_t: Simplex, n_hm: Simplex, n_v: Simplex, n_ms: Simplex, n_rv: Simplex,
    n_rw: Simplex, n_rp: Simplex, n_mi: Simplex, n_sw: Simplex,
    n_cw1: Simplex, n_cw2: Simplex, n_can: Simplex, n_ec: Simplex, n_lm: Simplex,
    // biomes.js N(g)
    b_ws: Simplex, b_ho: Simplex, b_tr: Simplex, b_rv: Simplex,
}

fn spline(p: &[f64], x: f64) -> f64 {
    if x <= p[0] { return p[1]; }
    let mut i = 2;
    while i < p.len() {
        if x <= p[i] { return p[i - 1] + (p[i + 1] - p[i - 1]) * (x - p[i - 2]) / (p[i] - p[i - 2]); }
        i += 2;
    }
    p[p.len() - 1]
}

#[inline(always)] fn fbm(n: &Simplex, x: f64, y: f64, oct: u32) -> f64 { n.fbm2(x, y, oct, 2.0, 0.5) }

fn erosion_fbm(n: &Simplex, x: f64, z: f64, oct: u32) -> f64 {
    let (mut s, mut a, mut f, mut dx, mut dz, mut t) = (0.0f64, 1.0f64, 1.0f64, 0.0f64, 0.0f64, 0.0f64);
    for _ in 0..oct {
        let e = 0.02;
        let v = n.n2(x * f, z * f);
        let vx = (n.n2(x * f + e, z * f) - v) / e;
        let vz = (n.n2(x * f, z * f + e) - v) / e;
        dx += vx * a * 0.35; dz += vz * a * 0.35;
        s += a * v / (1.0 + dx * dx + dz * dz); t += a; a *= 0.5; f *= 2.03;
    }
    s / t
}
#[inline(always)] fn hot_mask(t: f64) -> f64 { sstep(0.44, 0.56, t) }
#[inline(always)] fn swamp_mask(t: f64, hm: f64, e: f64, c: f64) -> f64 { sstep(-0.25, -0.12, t) * sstep(-0.15, 0.05, hm) * sstep(0.46, 0.6, e) * sstep(0.55, 0.25, c) }

impl Terrain {
    pub fn new(seed: f64) -> Terrain {
        let seed = to_i32(seed);
        let s = |k: f64| Simplex::new(to_uint32(seed as f64 + k * 7919.0));
        let b = |k: f64| Simplex::new(to_uint32(seed as f64 + 61000.0 + k * 7907.0));
        Terrain {
            seed,
            nw1: s(1.), nw2: s(2.), nw3: s(3.), nw4: s(4.),
            n_c: s(5.), n_e: s(6.), n_w: s(7.), n_r: s(8.), n_h: s(9.), n_d: s(10.),
            n_pl: s(11.), n_t: s(12.), n_hm: s(13.), n_v: s(14.), n_ms: s(15.), n_rv: s(16.),
            n_rw: s(17.), n_rp: s(18.), n_mi: s(21.), n_sw: s(24.),
            n_cw1: s(60.), n_cw2: s(61.), n_can: s(62.), n_ec: s(65.), n_lm: s(66.),
            b_ws: b(1.), b_ho: b(2.), b_tr: b(3.), b_rv: b(4.),
        }
    }

    // lone landmark peak (WorldGen._landmark; the cell value is recomputed instead of cached: same numbers)
    fn landmark(&self, x: f64, z: f64, mtn: f64) -> f64 {
        let ss = 6400.0;
        let gx = floor(x / ss); let gz = floor(z / ss); let s = self.seed as f64 + 7001.0;
        if hash3(gx, 1.0, gz, s) > 0.55 { return 0.0; }
        let tx = if hash3(gx, 2.0, gz, s) < 0.5 { 1.0 / 3.0 } else { 2.0 / 3.0 };
        let tz = if hash3(gx, 3.0, gz, s) < 0.5 { 1.0 / 3.0 } else { 2.0 / 3.0 };
        let lx = gx * ss + tx * ss + (hash3(gx, 4.0, gz, s) - 0.5) * 500.0;
        let lz = gz * ss + tz * ss + (hash3(gx, 5.0, gz, s) - 0.5) * 500.0;
        let lr = 520.0 + hash3(gx, 6.0, gz, s) * 420.0;
        let la = 140.0 + hash3(gx, 7.0, gz, s) * 70.0;
        let dx = x - lx; let dz = z - lz; let dd = hypot(dx, dz) / lr;
        if dd >= 1.0 { return 0.0; }
        let ridge = 1.0 - abs(self.n_lm.n2(atan2(dz, dx) * 2.2, dd * 3.0));
        la * pow(1.0 - dd, 2.1) * (0.7 + 0.3 * ridge * ridge) * (1.0 - 0.7 * mtn)
    }

    /// biomes.js shape(); returns (h, ws)
    #[allow(clippy::too_many_arguments)]
    fn shape(&self, wx: f64, wz: f64, mut h: f64, c: f64, e: f64, t: f64, hm: f64, v: f64, mtn: f64, rid: f64, land: f64, bw: f64, pl: f64) -> (f64, f64) {
        let _ = hm;
        let mut ws = 0.0;
        if land > 0.5 && mtn < 0.6 { ws = sstep(0.16, 0.24, e) * sstep(0.5, 0.42, e) * sstep(0.1, 0.28, c) * (1.0 - mtn) * (1.0 - pl) * land * (1.0 - hot_mask(t)); }
        if ws > 0.01 { let r = 1.0 - abs(fbm(&self.b_ws, wx / 170.0, wz / 170.0, 3)); h += ws * (r * r * 46.0 + self.b_ws.n2(wx / 31.0, wz / 31.0) * 4.0); }
        if mtn > 0.3 && v < 0.0 && rid > 0.3 { h += sstep(0.3, 0.7, mtn) * sstep(0.0, -0.35, v) * pow(rid, 3.0) * 55.0; }
        if bw > 0.3 {
            let er = bw * sstep(0.45, 0.6, v) * sstep(-0.05, -0.2, hm);
            if er > 0.05 {
                let p = abs(self.b_ho.n2(wx / 10.0, wz / 10.0));
                if p > 0.42 { h += er * min(1.0, (p - 0.42) / 0.1) * (12.0 + 14.0 * abs(self.b_ho.n2(wx / 70.0, wz / 70.0)) + self.b_ho.n2(wx / 3.0, wz / 3.0) * 3.0); }
            }
        }
        if c < -0.15 {
            let tr = 1.0 - abs(fbm(&self.b_tr, wx / 1100.0, wz / 1100.0, 2)); let dz = sstep(-0.3, -0.55, c);
            if dz > 0.0 && tr > 0.93 { h -= dz * sstep(0.93, 0.985, tr) * 24.0; }
            let rv = abs(self.b_rv.n2(wx / 420.0, wz / 420.0));
            if rv < 0.02 && c < -0.2 { let f = 1.0 - rv / 0.02; h -= sstep(-0.2, -0.3, c) * min(1.0, f / 0.35) * (9.0 + 9.0 * abs(self.b_rv.n2(wx / 90.0, wz / 90.0))); }
            if h < 40.0 { h = 40.0; }
        }
        (h, ws)
    }

    /// WorldGen._baseRaw(x, z) -> out[0..NOUT]
    pub fn base_raw(&self, x: f64, z: f64, fl: u32, out: &mut [f64]) {
        let wx = x + fbm(&self.nw1, x / 1400.0, z / 1400.0, 3) * 170.0 + self.nw3.n2(x / 210.0, z / 210.0) * 22.0;
        let wz = z + fbm(&self.nw2, x / 1400.0, z / 1400.0, 3) * 170.0 + self.nw4.n2(x / 210.0, z / 210.0) * 22.0;
        let c = fbm(&self.n_c, wx / 5600.0, wz / 5600.0, 5) * 1.9 + 0.22;
        let e = fbm(&self.n_e, wx / 1900.0, wz / 1900.0, 3) * 1.6;
        let w = fbm(&self.n_w, wx / 900.0, wz / 900.0, 2) * 1.6;
        let land = sstep(-0.14, 0.02, c);
        let mut h = spline(&CSPL, c);
        let mtn = sstep(-0.02, 0.4, c) * sstep(0.3, -0.45, e);
        let mut rid = 0.0;
        if mtn > 0.001 {
            let (mut s, mut a, mut f, mut ww, mut t) = (0.0f64, 1.0f64, 1.0f64, 1.0f64, 0.0f64);
            for _ in 0..5 {
                let mut v = 1.0 - abs(self.n_r.n2(wx * f / 700.0, wz * f / 700.0)); v *= v; v *= ww; ww = min(1.0, v * 1.8);
                s += v * a; t += a; a *= 0.5; f *= 2.07;
            }
            rid = s / t;
            let pv = 0.55 + 0.45 * (1.0 - abs(3.0 * abs(w) - 2.0));
            h += mtn * (pow(rid, 1.6) * 235.0 + rid * 28.0) * pv;
            if h > 285.0 { h = 285.0 + 58.0 * tanh((h - 285.0) / 58.0); }
        }
        let h_amp = (3.0 + 24.0 * sstep(0.6, -0.25, e)) * land * (1.0 - 0.5 * mtn);
        h += (if fl & F_EROSION != 0 { erosion_fbm(&self.n_h, wx / 300.0, wz / 300.0, 4) } else { fbm(&self.n_h, wx / 300.0, wz / 300.0, 4) }) * h_amp * 1.7 + self.n_d.n2(x / 37.0, z / 37.0) * 1.3 * land;
        if fl & F_LANDMARK != 0 && land > 0.5 { h += self.landmark(x, z, mtn); }
        h += (1.0 - land) * fbm(&self.n_d, x / 140.0, z / 140.0, 2) * 7.0;
        let (mut qx, mut qz) = (x, z);
        if fl & F_WARPCLIM != 0 {
            qx += fbm(&self.n_cw1, x / 2200.0, z / 2200.0, 3) * 700.0 + self.n_cw2.n2(x / 450.0, z / 450.0) * 140.0;
            qz += fbm(&self.n_cw2, x / 2200.0 + 91.0, z / 2200.0 - 37.0, 3) * 700.0 + self.n_cw1.n2(x / 450.0 - 13.0, z / 450.0) * 140.0;
        }
        let jit = if fl & F_ECOTONES != 0 { self.n_ec.n2(x / 31.0, z / 31.0) * 0.035 + self.n_ec.n2(x / 17.0 + 7.0, z / 17.0) * 0.012 } else { 0.0 };
        let tt = fbm(&self.n_t, qx / 7600.0, qz / 7600.0, 3) * 1.35 + self.n_d.n2(x / 70.0, z / 70.0) * 0.04 + jit;
        let hm = fbm(&self.n_hm, qx / 6400.0 + 311.0, qz / 6400.0 - 97.0, 3) * 1.5 + self.n_d.n2(x / 70.0 + 50.0, z / 70.0) * 0.04 - jit;
        let vv = fbm(&self.n_v, qx / 2600.0, qz / 2600.0, 2) * 1.7 + jit * 2.0;
        let pl = sstep(0.28, 0.48, fbm(&self.n_pl, wx / 1600.0, wz / 1600.0, 2) * 1.6) * land * (1.0 - mtn) * sstep(0.08, 0.4, c);
        if pl > 0.0 {
            let hp = h + 30.0 * pl; let st = 15.0; let q = hp / st; let f0 = floor(q); let fr = q - f0;
            h = lerp(h, (f0 + sstep(0.3, 0.7, fr)) * st, pl);
        }
        let bw = hot_mask(tt) * sstep(0.15, 0.3, vv) * land;
        if bw > 0.0 {
            let m = sstep(0.0, 0.25, fbm(&self.n_ms, wx / 260.0, wz / 260.0, 3)) * 42.0;
            let hp = h + m; let st = 7.0; let q = hp / st; let f0 = floor(q); let fr = q - f0;
            h = lerp(h, (f0 + sstep(0.2, 0.5, fr)) * st, bw);
        }
        let dw = hot_mask(tt) * (1.0 - sstep(0.15, 0.3, vv)) * land;
        if dw > 0.0 { h += dw * pow(abs(self.n_ms.n2(wx / 90.0, wz / 140.0)), 0.7) * 9.0; }
        let sw = swamp_mask(tt, hm, e, c) * (1.0 - mtn) * land;
        if sw > 0.0 { h = lerp(h, SEA + 0.6 + fbm(&self.n_sw, x / 34.0, z / 34.0, 2) * 2.4, sw * sstep(SEA + 40.0, SEA + 6.0, h)); }
        let mut isle = 0.0;
        if c < -0.45 {
            isle = sstep(0.62, 0.8, fbm(&self.n_mi, x / 900.0, z / 900.0, 3) * 1.6) * sstep(-0.45, -0.6, c);
            if isle > 0.0 { h = lerp(h, max(h, SEA + 2.0 + fbm(&self.n_h, x / 90.0, z / 90.0, 3) * 14.0), isle); }
        }
        let mut canyon = 99.0;
        let cz0 = max(max(bw, dw * 0.8), pl) * land;
        if fl & F_CANYONS != 0 && cz0 > 0.15 {
            let cxw = x + self.n_can.n2(x / 300.0, z / 300.0) * 60.0; let czw = z + self.n_can.n2(x / 300.0 + 40.0, z / 300.0) * 60.0;
            canyon = abs(fbm(&self.n_can, cxw / 1700.0, czw / 1700.0, 3)) / 0.011;
            if canyon < 3.2 {
                let d = 26.0 + 30.0 * cz0; let f = if canyon < 1.0 { 1.0 } else { 1.0 - sstep(1.0, 3.2, canyon) };
                let steps = 4.0; let q = f * steps; let fs = (floor(q) + sstep(0.75, 1.0, q - floor(q))) / steps;
                h = max(SEA + 3.0, h - d * fs);
            }
        }
        let (h2, ws) = self.shape(wx, wz, h, c, e, tt, hm, vv, mtn, rid, land, bw, pl);
        h = h2;
        let fj = if fl & F_FJORDS != 0 { sstep(-0.2, -0.5, tt) * sstep(0.15, 0.45, mtn) * sstep(0.4, 0.12, c) } else { 0.0 };
        let rxw = x + fbm(&self.n_rw, x / 700.0, z / 700.0, 2) * 110.0; let rzw = z + fbm(&self.n_rw, x / 700.0 + 77.0, z / 700.0 - 31.0, 2) * 110.0;
        let rv = abs(fbm(&self.n_rv, rxw / 2600.0, rzw / 2600.0, 4));
        let pres = sstep(-0.7, -0.3, fbm(&self.n_rp, x / 3500.0, z / 3500.0, 2) * 1.6);
        let width = 0.0085 * (1.0 + 2.6 * sstep(0.3, -0.1, c) + 1.5 * fj) * max(pres, fj) * (1.0 - 0.65 * sstep(0.4, 0.9, mtn) * (1.0 - fj)) * (1.0 - 0.6 * bw);
        let mut rt = 99.0;
        if width > 0.0005 {
            let nb = &self.n_ec;
            let nw = fl & F_NATWATER != 0 && rv / width < 7.0;
            let wv = if !nw { 1.0 } else { 0.45 + 1.2 * (0.5 + 0.5 * nb.n2(x / 160.0 + 311.0, z / 160.0 - 77.0)) * (0.8 + 0.4 * (0.5 + 0.5 * nb.n2(x / 55.0, z / 55.0 + 711.0))) };
            rt = rv / (width * wv);
            if nw && rt < 4.0 { rt += (nb.n2(x / 27.0 + 101.0, z / 27.0) * 0.45 + nb.n2(x / 11.0, z / 11.0 + 57.0) * 0.22 + nb.n2(x / 5.0 + 13.0, z / 5.0) * 0.1) * sstep(0.2, 1.0, rt); }
            let k = lerp(lerp(8.0, 2.6, min(1.0, mtn * 1.4 + pl * 0.6 + bw * 0.8)), 1.7, fj) * (if nw { 0.55 + 0.9 * (0.5 + 0.5 * nb.n2(x / 70.0 - 31.0, z / 70.0)) } else { 1.0 });
            if rt < k {
                let mut target;
                if rt < 1.0 {
                    target = SEA - 1.2 - (2.0 + 5.0 * sstep(0.2, -0.1, c) + 16.0 * fj) * (1.0 - rt * rt) + (if nw { self.n_ec.n2(x / 9.0, z / 9.0 + 211.0) * 0.8 } else { 0.0 });
                    let isl = self.n_ec.n2(x / 31.0 - 401.0, z / 31.0) * 0.65 + self.n_ec.n2(x / 13.0, z / 13.0 - 401.0) * 0.35;
                    if nw && fj == 0.0 && rt > 0.2 && wv > 1.0 && isl > 0.42 { target = max(target, SEA - 1.6 + (isl - 0.42) * 9.0); }
                } else { target = lerp(SEA + 0.5, h, pow(sstep(1.0, k, rt), 0.85)); }
                if target < h { h = target; }
            }
        }
        out[0] = h; out[1] = c; out[2] = e; out[3] = tt; out[4] = hm; out[5] = vv; out[6] = mtn; out[7] = land; out[8] = rt;
        out[9] = bw; out[10] = dw; out[11] = sw; out[12] = isle; out[13] = pl; out[14] = canyon; out[15] = fj; out[16] = ws;
    }
}
