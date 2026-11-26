//! Seeded simplex noise, bit-compatible with src/noise.js: same mulberry32 shuffle of the
//! permutation, same f64 operation order (no FMA, no reassociation), same gradient table.

pub fn to_uint32(v: f64) -> u32 {
    // ECMAScript ToUint32
    if !v.is_finite() { return 0; }
    v.trunc().rem_euclid(4294967296.0) as u32
}

pub struct Mulberry(u32);
impl Mulberry {
    pub fn new(seed: u32) -> Self { Mulberry(seed) }
    #[inline]
    pub fn next(&mut self) -> f64 {
        self.0 = self.0.wrapping_add(0x6d2b79f5);
        let mut t = self.0;
        t = (t ^ (t >> 15)).wrapping_mul(t | 1);
        t ^= t.wrapping_add((t ^ (t >> 7)).wrapping_mul(t | 61));
        ((t ^ (t >> 14)) as f64) / 4294967296.0
    }
}

const G3: [f64; 36] = [
    1., 1., 0., -1., 1., 0., 1., -1., 0., -1., -1., 0., 1., 0., 1., -1., 0., 1., 1., 0., -1., -1., 0., -1., 0., 1., 1.,
    0., -1., 1., 0., 1., -1., 0., -1., -1.,
];

pub struct Simplex {
    pub perm: [u8; 512],
    /// gradient offset (perm % 12) * 3, so the hot loop does one lookup
    g3: [u8; 512],
}

#[inline(always)]
fn and255(v: f64) -> usize { ((v as i64) & 255) as usize }

impl Simplex {
    pub fn new(seed: u32) -> Self {
        let mut r = Mulberry::new(seed);
        let mut p = [0u8; 256];
        for i in 0..256 { p[i] = i as u8; }
        for i in (1..256usize).rev() {
            let j = (r.next() * (i + 1) as f64) as usize;
            p.swap(i, j);
        }
        let mut perm = [0u8; 512];
        let mut g3 = [0u8; 512];
        for i in 0..512 { perm[i] = p[i & 255]; g3[i] = (perm[i] % 12) * 3; }
        Simplex { perm, g3 }
    }

    pub fn n2(&self, xin: f64, yin: f64) -> f64 {
        const F2: f64 = 0.3660254037844386;
        const G2: f64 = 0.21132486540518713;
        let perm = &self.perm;
        let gt = &self.g3;
        let s = (xin + yin) * F2;
        let i = (xin + s).floor();
        let j = (yin + s).floor();
        let t = (i + j) * G2;
        let x0 = xin - (i - t);
        let y0 = yin - (j - t);
        let (i1, j1) = if x0 > y0 { (1usize, 0usize) } else { (0, 1) };
        let x1 = x0 - i1 as f64 + G2;
        let y1 = y0 - j1 as f64 + G2;
        let x2 = x0 - 1.0 + 2.0 * G2;
        let y2 = y0 - 1.0 + 2.0 * G2;
        let ii = and255(i);
        let jj = and255(j);
        let mut n = 0.0f64;
        let mut tt = 0.5 - x0 * x0 - y0 * y0;
        if tt > 0.0 {
            let g = gt[ii + perm[jj] as usize] as usize;
            tt *= tt;
            n += tt * tt * (G3[g] * x0 + G3[g + 1] * y0);
        }
        tt = 0.5 - x1 * x1 - y1 * y1;
        if tt > 0.0 {
            let g = gt[ii + i1 + perm[jj + j1] as usize] as usize;
            tt *= tt;
            n += tt * tt * (G3[g] * x1 + G3[g + 1] * y1);
        }
        tt = 0.5 - x2 * x2 - y2 * y2;
        if tt > 0.0 {
            let g = gt[ii + 1 + perm[jj + 1] as usize] as usize;
            tt *= tt;
            n += tt * tt * (G3[g] * x2 + G3[g + 1] * y2);
        }
        70.0 * n
    }

    pub fn n3(&self, xin: f64, yin: f64, zin: f64) -> f64 {
        let f3: f64 = 1.0 / 3.0;
        let g: f64 = 1.0 / 6.0;
        let perm = &self.perm;
        let gt = &self.g3;
        let s = (xin + yin + zin) * f3;
        let i = (xin + s).floor();
        let j = (yin + s).floor();
        let k = (zin + s).floor();
        let t = (i + j + k) * g;
        let x0 = xin - (i - t);
        let y0 = yin - (j - t);
        let z0 = zin - (k - t);
        let (i1, j1, k1, i2, j2, k2): (usize, usize, usize, usize, usize, usize) = if x0 >= y0 {
            if y0 >= z0 { (1, 0, 0, 1, 1, 0) } else if x0 >= z0 { (1, 0, 0, 1, 0, 1) } else { (0, 0, 1, 1, 0, 1) }
        } else if y0 < z0 { (0, 0, 1, 0, 1, 1) } else if x0 < z0 { (0, 1, 0, 0, 1, 1) } else { (0, 1, 0, 1, 1, 0) };
        let x1 = x0 - i1 as f64 + g;
        let y1 = y0 - j1 as f64 + g;
        let z1 = z0 - k1 as f64 + g;
        let x2 = x0 - i2 as f64 + 2.0 * g;
        let y2 = y0 - j2 as f64 + 2.0 * g;
        let z2 = z0 - k2 as f64 + 2.0 * g;
        let x3 = x0 - 1.0 + 0.5;
        let y3 = y0 - 1.0 + 0.5;
        let z3 = z0 - 1.0 + 0.5;
        let ii = and255(i);
        let jj = and255(j);
        let kk = and255(k);
        let p = |a: usize| perm[a] as usize;
        let mut n = 0.0f64;
        let mut tt = 0.6 - x0 * x0 - y0 * y0 - z0 * z0;
        if tt > 0.0 {
            let q = gt[ii + p(jj + p(kk))] as usize;
            tt *= tt;
            n += tt * tt * (G3[q] * x0 + G3[q + 1] * y0 + G3[q + 2] * z0);
        }
        tt = 0.6 - x1 * x1 - y1 * y1 - z1 * z1;
        if tt > 0.0 {
            let q = gt[ii + i1 + p(jj + j1 + p(kk + k1))] as usize;
            tt *= tt;
            n += tt * tt * (G3[q] * x1 + G3[q + 1] * y1 + G3[q + 2] * z1);
        }
        tt = 0.6 - x2 * x2 - y2 * y2 - z2 * z2;
        if tt > 0.0 {
            let q = gt[ii + i2 + p(jj + j2 + p(kk + k2))] as usize;
            tt *= tt;
            n += tt * tt * (G3[q] * x2 + G3[q + 1] * y2 + G3[q + 2] * z2);
        }
        tt = 0.6 - x3 * x3 - y3 * y3 - z3 * z3;
        if tt > 0.0 {
            let q = gt[ii + 1 + p(jj + 1 + p(kk + 1))] as usize;
            tt *= tt;
            n += tt * tt * (G3[q] * x3 + G3[q + 1] * y3 + G3[q + 2] * z3);
        }
        32.0 * n
    }

    pub fn fbm2(&self, x: f64, y: f64, oct: u32, lac: f64, gain: f64) -> f64 {
        let (mut a, mut f, mut s, mut t) = (1.0f64, 1.0f64, 0.0f64, 0.0f64);
        for _ in 0..oct { s += a * self.n2(x * f, y * f); t += a; a *= gain; f *= lac; }
        s / t
    }

    pub fn fbm3(&self, x: f64, y: f64, z: f64, oct: u32) -> f64 {
        let (mut a, mut f, mut s, mut t) = (1.0f64, 1.0f64, 0.0f64, 0.0f64);
        for _ in 0..oct { s += a * self.n3(x * f, y * f, z * f); t += a; a *= 0.5; f *= 2.0; }
        s / t
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn perm_is_permutation() {
        let s = Simplex::new(12345);
        let mut seen = [false; 256];
        for i in 0..256 { seen[s.perm[i] as usize] = true; assert_eq!(s.perm[i], s.perm[i + 256]); }
        assert!(seen.iter().all(|&b| b));
    }
    #[test]
    fn range() {
        let s = Simplex::new(7);
        for i in 0..1000 {
            let v = s.n3(i as f64 * 0.37, i as f64 * -0.11, 3.3);
            assert!(v.abs() <= 1.01);
        }
        assert_eq!(to_uint32(-1.0), 4294967295);
    }
}
