//! The noise grids of carveSection (src/terrain/caves.js coarseGrid, slowGrid, detailGrid), ported line for
//! line: the 4-block warp + noise-cave density lattice, the 8-block slow fields (biome selectors, stone blobs,
//! veins) interpolated into it, and the 2-block value-noise detail grid. Output: the same Float32 G (125 x 12)
//! and F (729) arrays the JS builds, bit for bit. Lattice values are cached per world lattice point like the
//! JS latticeCache (exact: a slot holds the very f32 values the noise gives there).

use crate::gen_math::*;
use crate::noise::{to_uint32, Simplex};

const SEA: f64 = 120.0;
pub const P_NOISE: u32 = 1;
pub const P_STONES: u32 = 2;
pub const P_VEINS: u32 = 4;

const BITS: usize = 17;
const M: usize = (1 << BITS) - 1;

struct Lattice<const NV: usize> { kx: Vec<i32>, ky: Vec<i32>, kz: Vec<i32>, v: Vec<f32> }
impl<const NV: usize> Lattice<NV> {
    fn new() -> Self { Lattice { kx: vec![0; M + 1], ky: vec![i32::MIN; M + 1], kz: vec![0; M + 1], v: vec![0.0; (M + 1) * NV] } }
    #[inline] fn slot(ix: i32, iy: i32, iz: i32) -> usize { ((ix.wrapping_mul(73856093)) ^ (iy.wrapping_mul(19349663)) ^ (iz.wrapping_mul(83492791))) as u32 as usize & M }
    #[inline] fn find(&self, ix: i32, iy: i32, iz: i32) -> Option<usize> { let s = Self::slot(ix, iy, iz); if self.ky[s] == iy && self.kx[s] == ix && self.kz[s] == iz { Some(s) } else { None } }
    #[inline] fn put(&mut self, ix: i32, iy: i32, iz: i32) -> usize { let s = Self::slot(ix, iy, iz); self.kx[s] = ix; self.ky[s] = iy; self.kz[s] = iz; s }
}

pub struct Caves {
    seed: i32,
    w1: Simplex, w2: Simplex, w3: Simplex, ch: Simplex, sa: Simplex, sb: Simplex, sw: Simplex, na: Simplex, nb: Simplex,
    b1: Simplex, b2: Simplex, gr: Simplex, di: Simplex, an: Simplex, tu: Simplex, v1: Simplex, v2: Simplex,
    l4: Option<Lattice<4>>, l8: Option<Lattice<8>>,
    pub g: [f32; 125 * 12],
    pub f: [f32; 729],
    sl: [f32; 27 * 8],
    dh: [f64; 512],
    slw: [f64; 125 * 8],
    slb: [i32; 125],
    pub wc: [f64; 4],   // WCX WCY WCZ WR of the last tube query (caves.js module lets, carried across sections like the JS)
}

const OFF: [usize; 8] = [0, 3 * 8, 1 * 8, 4 * 8, 9 * 8, 12 * 8, 10 * 8, 13 * 8];

impl Caves {
    pub fn new(seed: f64) -> Caves {
        let seed = to_i32(seed);
        let s = |k: f64| Simplex::new(to_uint32(seed as f64 + 70000.0 + k * 7919.0));
        let mut c = Caves {
            seed,
            w1: s(1.), w2: s(2.), w3: s(3.), ch: s(4.), sa: s(5.), sb: s(6.), sw: s(7.), na: s(8.), nb: s(9.),
            b1: s(11.), b2: s(12.), gr: s(13.), di: s(14.), an: s(15.), tu: s(16.), v1: s(17.), v2: s(18.),
            l4: None, l8: None,
            g: [0.0; 1500], f: [0.0; 729], sl: [0.0; 216], dh: [0.0; 512], slw: [0.0; 1000], slb: [0; 125], wc: [0.0, 0.0, 0.0, 2.0],
        };
        // SLW: trilinear weights of the 8-block grid at the 4-block grid points
        for gz in 0..5i32 { for gx in 0..5i32 { for gy in 0..5i32 {
            let ix = (gx >> 1).min(1); let iy = (gy >> 1).min(1); let iz = (gz >> 1).min(1);
            let fx = (gx - ix * 2) as f64 / 2.0; let fy = (gy - iy * 2) as f64 / 2.0; let fz = (gz - iz * 2) as f64 / 2.0;
            let p = ((gz * 5 + gx) * 5 + gy) as usize;
            c.slb[p] = ((iz * 3 + ix) * 3 + iy) * 8;
            for k in 0..8 {
                let (ax, ay, az) = (k & 1, (k >> 1) & 1, k >> 2);
                c.slw[p * 8 + k] = (if ax != 0 { fx } else { 1.0 - fx }) * (if ay != 0 { fy } else { 1.0 - fy }) * (if az != 0 { fz } else { 1.0 - fz });
            }
        } } }
        c
    }

    fn coarse(&mut self, ox: i32, oy: i32, oz: i32, fl: u32) {
        let l4 = self.l4.get_or_insert_with(Lattice::new);
        for gz in 0..5i32 { for gx in 0..5i32 { for gy in 0..5i32 {
            let (x, y, z) = (ox + gx * 4, oy + gy * 4, oz + gz * 4);
            let o = (((gz * 5 + gx) * 5 + gy) * 12) as usize;
            if let Some(s) = l4.find(x >> 2, y >> 2, z >> 2) {
                let b = s * 4; self.g[o] = l4.v[b]; self.g[o + 1] = l4.v[b + 1]; self.g[o + 2] = l4.v[b + 2]; self.g[o + 3] = l4.v[b + 3];
                continue;
            }
            let (xf, yf, zf) = (x as f64, y as f64, z as f64);
            let fine = self.w2.n3(xf / 19.0, yf / 15.0, zf / 19.0);
            let wx = self.w1.n3(xf / 70.0, yf / 50.0, zf / 70.0) * 14.0 + fine * 4.0;
            let wy = self.w2.n3(xf / 70.0, yf / 50.0, zf / 70.0) * 9.0 + fine * 2.0;
            let wz = self.w3.n3(xf / 70.0, yf / 50.0, zf / 70.0) * 14.0 - self.w3.n3(xf / 19.0, yf / 15.0, zf / 19.0) * 4.0;
            let (xx, yy, zz, dep) = (xf + wx, yf + wy, zf + wz, SEA + 20.0 - yf);
            let mut d = 99.0;
            if fl & P_NOISE != 0 {
                let ch = self.ch.n3(xx / 90.0, yy / 55.0, zz / 90.0) * 0.75 + self.ch.n3(xx / 34.0, yy / 24.0, zz / 34.0) * 0.25;
                let cthr = 0.42 - 0.1 * sstep(20.0, 260.0, dep) + 0.14 * sstep(60.0, -20.0, dep) - 0.13 * sstep(110.0, 230.0, dep);
                d = (cthr - ch) * 30.0;
                let sa = self.sa.n3(xx / 75.0, yy / 45.0, zz / 75.0);
                let sb = self.sb.n3(xx / 75.0, yy / 45.0, zz / 75.0);
                let sw = 0.04 + 0.08 * (self.sw.n3(xx / 120.0, yy / 80.0, zz / 120.0) * 0.5 + 0.5) + 0.05 * sstep(110.0, 230.0, dep);
                d = smin(d, (sqrt(sa * sa + sb * sb) - sw) * 55.0, 4.0);
                let na = self.na.n3(xx / 28.0, yy / 20.0, zz / 28.0);
                let nb = self.nb.n3(xx / 28.0, yy / 20.0, zz / 28.0);
                d = smin(d, (max(abs(na), abs(nb)) - 0.045 * sstep(-10.0, 60.0, dep)) * 50.0, 2.0);
            }
            let v = [d as f32, wx as f32, wy as f32, wz as f32];
            self.g[o..o + 4].copy_from_slice(&v);
            let b = l4.put(x >> 2, y >> 2, z >> 2) * 4;
            l4.v[b..b + 4].copy_from_slice(&v);
        } } }
    }

    fn slow(&mut self, ox: i32, oy: i32, oz: i32, fl: u32) {
        let l8 = self.l8.get_or_insert_with(Lattice::new);
        let (st, ve) = (fl & P_STONES != 0, fl & P_VEINS != 0);
        for gz in 0..3i32 { for gx in 0..3i32 { for gy in 0..3i32 {
            let (x, y, z) = (ox + gx * 8, oy + gy * 8, oz + gz * 8);
            let o = (((gz * 3 + gx) * 3 + gy) * 8) as usize;
            if let Some(s) = l8.find(x >> 3, y >> 3, z >> 3) { self.sl[o..o + 8].copy_from_slice(&l8.v[s * 8..s * 8 + 8]); continue; }
            let (xf, yf, zf) = (x as f64, y as f64, z as f64);
            let v = [
                self.b1.n3(xf / 200.0, yf / 140.0, zf / 200.0) as f32,
                self.b2.n3(xf / 200.0, yf / 140.0, zf / 200.0) as f32,
                if st { self.gr.n3(xf / 40.0, yf / 30.0, zf / 40.0) as f32 } else { 0.0 },
                if st { self.di.n3(xf / 40.0, yf / 30.0, zf / 40.0) as f32 } else { 0.0 },
                if st { self.an.n3(xf / 40.0, yf / 30.0, zf / 40.0) as f32 } else { 0.0 },
                if st { self.tu.n3(xf / 44.0, yf / 30.0, zf / 44.0) as f32 } else { 0.0 },
                if ve { self.v1.n3(xf / 70.0, yf / 60.0, zf / 70.0) as f32 } else { 0.0 },
                if ve { self.v2.n3(xf / 30.0, yf / 30.0, zf / 30.0) as f32 } else { 0.0 },
            ];
            self.sl[o..o + 8].copy_from_slice(&v);
            let b = l8.put(x >> 3, y >> 3, z >> 3) * 8;
            l8.v[b..b + 8].copy_from_slice(&v);
        } } }
        for p in 0..125usize {
            let o = p * 12; let sb = self.slb[p] as usize; let wp = p * 8;
            for q in 0..8usize {
                let mut v = 0.0f64;
                for k in 0..8usize { let w = self.slw[wp + k]; if w != 0.0 { v += self.sl[sb + OFF[k] + q] as f64 * w; } }
                self.g[o + 4 + q] = v as f32;
            }
        }
    }

    fn detail(&mut self, ox: i32, oy: i32, oz: i32) {
        let sd = to_i32(self.seed as f64 + 74001.0); let s1 = to_i32(sd as f64 + 1.0);
        let (oxf, oyf, ozf) = (ox as f64, oy as f64, oz as f64);
        let xb = floor(oxf / 6.0) as i32; let yb = floor(oyf / 4.5) as i32; let zb = floor(ozf / 6.0) as i32;
        let nx = floor((oxf + 16.0) / 6.0) as i32 - xb + 2; let ny = floor((oyf + 16.0) / 4.5) as i32 - yb + 2; let nz = floor((ozf + 16.0) / 6.0) as i32 - zb + 2;
        for iz in 0..nz { for ix in 0..nx { for iy in 0..ny {
            self.dh[((iz * 8 + ix) * 8 + iy) as usize] = hash3i(xb + ix, yb + iy, zb + iz, s1);
        } } }
        let dh = &self.dh;
        for gz in 0..9i32 { for gx in 0..9i32 { for gy in 0..9i32 {
            let (x, y, z) = (ox + gx * 2, oy + gy * 2, oz + gz * 2);
            let (vx, vy, vz) = (x as f64 / 6.0, y as f64 / 4.5, z as f64 / 6.0);
            let (xi, yi, zi) = (floor(vx), floor(vy), floor(vz));
            let (fx, fy, fz) = (vx - xi, vy - yi, vz - zi);
            let ux = fx * fx * (3.0 - 2.0 * fx); let uy = fy * fy * (3.0 - 2.0 * fy); let uz = fz * fz * (3.0 - 2.0 * fz);
            let (mx, my, mz) = (1.0 - ux, 1.0 - uy, 1.0 - uz);
            let h = (((zi as i32 - zb) * 8 + (xi as i32 - xb)) * 8 + (yi as i32 - yb)) as usize;
            let mut v = 0.0f64;
            v += (dh[h] - 0.5) * mx * my * mz;
            v += (dh[h + 8] - 0.5) * ux * my * mz;
            v += (dh[h + 1] - 0.5) * mx * uy * mz;
            v += (dh[h + 9] - 0.5) * ux * uy * mz;
            v += (dh[h + 64] - 0.5) * mx * my * uz;
            v += (dh[h + 72] - 0.5) * ux * my * uz;
            v += (dh[h + 65] - 0.5) * mx * uy * uz;
            v += (dh[h + 73] - 0.5) * ux * uy * uz;
            self.f[((gz * 9 + gx) * 9 + gy) as usize] = ((hash3i(x >> 1, y >> 1, z >> 1, sd) - 0.5) * 1.4 + v * 2.0 * 3.2) as f32;
        } } }
    }

    /// coarseGrid + slowGrid (into g) and detailGrid (into f) for the section at (ox, oy, oz)
    pub fn grids(&mut self, ox: i32, oy: i32, oz: i32, fl: u32) {
        self.coarse(ox, oy, oz, fl);
        self.slow(ox, oy, oz, fl);
        self.detail(ox, oy, oz);
    }
}

// ======================= stonesPass + densityPass (caves.js), on a section copy in wasm memory =======================
pub const P_LEDGES: u32 = 8;
// block ids the passes place (CaveIds slots; -1 = the block does not exist)
pub const ID_STONE: usize = 0; pub const ID_DUSK: usize = 1; pub const ID_GLOOM: usize = 2; pub const ID_WATER: usize = 3; pub const ID_LAVA: usize = 4;
pub const ID_GRANITE: usize = 5; pub const ID_DIORITE: usize = 6; pub const ID_ANDESITE: usize = 7; pub const ID_TUFF: usize = 8; pub const ID_COPPER: usize = 9;
pub const ID_RAWCU: usize = 10; pub const ID_RAWFE: usize = 11; pub const ID_DEEPFE: usize = 12; pub const ID_IRON: usize = 13;
pub const NIDS: usize = 16;

/// the per-section buffers JS fills before cave_pass and reads after
pub struct Pass {
    pub d: [u16; 4096],
    pub up: [u16; 256],       // the row above the section (ly 16), 0 where unknown
    pub below: [u16; 256],    // the row below (ly -1), 1 where unknown (sea mouths)
    pub sh: [i32; 256], pub cap: [i32; 256], pub rtop: [f64; 256],
    pub wet: [u8; 256], pub hard: [u8; 256], pub sea: [u8; 256],
    pub act: [u8; 64],
    pub co: [u32; 64],        // offset of each cell's object list in ob (u32::MAX: none)
    pub ob: Vec<f64>,
    pub rv: Vec<f64>,         // the section's ravines
    pub mark: [u8; 4096],
    pub wb: [f32; 4096 * 3],
    pub dob: [f32; 4096],
    pub nat: Vec<u8>,         // 65536: natural rock / soil a cave may cut
    pub ids: [i32; NIDS],
}
impl Pass {
    pub fn new() -> Box<Pass> {
        Box::new(Pass { d: [0; 4096], up: [0; 256], below: [1; 256], sh: [0; 256], cap: [0; 256], rtop: [0.0; 256], wet: [0; 256], hard: [0; 256], sea: [0; 256],
            act: [0; 64], co: [u32::MAX; 64], ob: Vec::new(), rv: Vec::new(), mark: [0; 4096], wb: [0.0; 4096 * 3], dob: [0.0; 4096], nat: vec![0; 65536], ids: [-1; NIDS] })
    }
}

/// the shared per-voxel scratch of the object terms (caves.js module lets V_* and WC*)
struct Vx { do_: f64, open: bool, river: bool, tun: f64, bridge: bool, wcx: f64, wcy: f64, wcz: f64, wr: f64 }

const PI: f64 = core::f64::consts::PI;
#[inline] fn ledge(xx: f64, yy: f64, zz: f64, cx: f64, cz: f64, y0: f64, hh: f64, s: f64) -> f64 {
    if s > 0.0 || s < -5.0 { return -99.0; }
    let a = atan2(zz - cz, xx - cx); let pitch = 11.0; let ry = yy - y0 - (a + PI) / (2.0 * PI) * pitch;
    let m = ((ry % pitch) + pitch) % pitch;
    if m < 1.3 && yy > y0 + 2.0 && yy < y0 + hh { 1.0 } else { -99.0 }
}
#[inline] fn min3(a: f64, b: f64, c: f64) -> f64 { min(min(a, b), c) }

/// one tube's distance (tubeSDF); ob[p..] = n1 r0 vary i97 i13 mouth river nseg (i a0 a1 a2 vx vy vz L2)*nseg
#[inline] fn tube_sdf(ob: &[f64], p: usize, x: f64, y: f64, z: f64, v: &mut Vx) -> f64 {
    let n1 = ob[p]; let r0 = ob[p + 1]; let vary = ob[p + 2]; let i97 = ob[p + 3]; let i13 = ob[p + 4]; let mouth = ob[p + 5] != 0.0;
    let ns = ob[p + 7] as usize;
    let mut best = 1e9f64; let mut bu = 0.0f64;
    let mut q = p + 8;
    for _ in 0..ns {
        let i = ob[q]; let a0 = ob[q + 1]; let a1 = ob[q + 2]; let a2 = ob[q + 3]; let vx = ob[q + 4]; let vy = ob[q + 5]; let vz = ob[q + 6]; let l2 = ob[q + 7];
        let mut t = ((x - a0) * vx + (y - a1) * vy + (z - a2) * vz) / l2; t = if t < 0.0 { 0.0 } else if t > 1.0 { 1.0 } else { t };
        let dx = x - a0 - vx * t; let dy = y - a1 - vy * t; let dz = z - a2 - vz * t; let d = dx * dx + dy * dy * 1.4 + dz * dz;
        if d < best { best = d; bu = i + t; v.wcy = a1 + vy * t; v.wcx = a0 + vx * t; v.wcz = a2 + vz * t; }
        q += 8;
    }
    let u = bu / n1;
    let mut r = r0 * (1.0 + vary * sin(u * 23.0 + i97) * cos(u * 9.7 + i13));
    if mouth { r *= 1.0 + 1.4 * max(0.0, 1.0 - u * 6.0); }
    v.wr = max(1.6, r);
    sqrt(best) - v.wr
}
/// tubesTerm over a list at ob[p] (count first); returns the index after it
fn tubes_term(ob: &[f64], mut p: usize, xt: f64, yt: f64, zt: f64, det: f64, dk: f64, is_mouth: bool, v: &mut Vx) -> usize {
    let n = ob[p] as usize; p += 1;
    for _ in 0..n {
        let river = ob[p + 6] != 0.0; let ns = ob[p + 7] as usize;
        let mut s = tube_sdf(ob, p, xt, yt, zt, v) - det * dk; let fl = v.wcy - v.wr * 0.55; let hd = hypot(xt - v.wcx, zt - v.wcz);
        if yt < fl && yt > fl - 2.2 && hd < v.wr * 0.9 { v.bridge = true; }
        if yt > fl - 1.5 { s = max(s, fl - yt); }
        if yt >= fl && yt < fl + 2.6 && hd < 1.3 { s = min(s, -1.0); }
        if is_mouth && s < 2.0 { v.open = true; }
        if river && s < 0.0 && yt < fl + 1.0 { v.river = true; }
        if s < v.tun { v.tun = s; }
        v.do_ = smin(v.do_, s, 3.0);
        p += 8 + ns * 8;
    }
    p
}
fn skip_tubes(ob: &[f64], mut p: usize) -> usize { let n = ob[p] as usize; p += 1; for _ in 0..n { let ns = ob[p + 7] as usize; p += 8 + ns * 8; } p }

impl Caves {
    /// stonesPass on pass.d (G/F from grids); true if anything changed
    fn stones(&self, ps: &mut Pass, ox: i32, oy: i32, oz: i32, fl: u32) -> bool {
        let g = &self.g; let f = &self.f;
        let id = ps.ids; let (st, du, gloom) = (id[ID_STONE], id[ID_DUSK], id[ID_GLOOM]);
        let (pv, pst) = (fl & P_VEINS != 0, fl & P_STONES != 0);
        let mut may = [0u8; 64]; let mut any_may = false;
        for cz2 in 0..4usize { for cx2 in 0..4usize { for cy2 in 0..4usize {
            let (mut gr, mut di, mut an, mut tu, mut v1lo, mut v1hi, mut v2) = (-9.0f64, -9.0f64, -9.0f64, -9.0f64, 9.0f64, -9.0f64, -9.0f64);
            for k in 0..8usize {
                let o = (((cz2 + (k >> 2)) * 5 + cx2 + ((k >> 1) & 1)) * 5 + cy2 + (k & 1)) * 12;
                let (a6, a7, a8, a9, a10, a11) = (g[o + 6] as f64, g[o + 7] as f64, g[o + 8] as f64, g[o + 9] as f64, g[o + 10] as f64, g[o + 11] as f64);
                if a6 > gr { gr = a6; } if a7 > di { di = a7; } if a8 > an { an = a8; } if a9 > tu { tu = a9; }
                if a10 < v1lo { v1lo = a10; } if a10 > v1hi { v1hi = a10; } if a11 > v2 { v2 = a11; }
            }
            let j = 0.12;
            let vein = pv && v1hi + j * 0.3 > -0.07 && v1lo - j * 0.3 < 0.07 && v2 > -0.1;
            let stone = pst && (gr + j > 0.5 || di + j > 0.53 || an + j > 0.48 || tu + j > 0.5);
            let m = vein || stone;
            may[(cz2 * 4 + cx2) * 4 + cy2] = m as u8; if m { any_may = true; }
        } } }
        if !any_may { return false; }
        let seed5 = to_i32(self.seed as f64 + 5.0);
        let mut changed = false;
        let mut cs = [0.0f32; 30];
        let isst = |o: i32| o == st || o == du || o == gloom;
        for lz in 0..16usize { for lx in 0..16usize {
            let (cx2, cz2) = (lx >> 2, lz >> 2); let fx = (lx & 3) as f64 / 4.0; let fz = (lz & 3) as f64 / 4.0; let col_base = lx + (lz << 4);
            let mc = (cz2 * 4 + cx2) * 4;
            if may[mc] == 0 && may[mc + 1] == 0 && may[mc + 2] == 0 && may[mc + 3] == 0 { continue; }
            let mut any = false;
            for ly in 0..16usize { if isst(ps.d[col_base + (ly << 8)] as i32) { any = true; break; } }
            if !any { continue; }
            for gy in 0..5usize {
                if !((gy < 4 && may[mc + gy] != 0) || (gy > 0 && may[mc + gy - 1] != 0)) { continue; }
                for q in 0..6usize {
                    let ff = 6 + q;
                    let o00 = ((cz2 * 5 + cx2) * 5 + gy) * 12 + ff; let o10 = ((cz2 * 5 + cx2 + 1) * 5 + gy) * 12 + ff;
                    let o01 = (((cz2 + 1) * 5 + cx2) * 5 + gy) * 12 + ff; let o11 = (((cz2 + 1) * 5 + cx2 + 1) * 5 + gy) * 12 + ff;
                    cs[gy * 6 + q] = (g[o00] as f64 * (1.0 - fx) * (1.0 - fz) + g[o10] as f64 * fx * (1.0 - fz) + g[o01] as f64 * (1.0 - fx) * fz + g[o11] as f64 * fx * fz) as f32;
                }
            }
            let (dgx, dgz) = (lx >> 1, lz >> 1);
            let mut ly = 0usize;
            while ly < 16 {
                if may[mc + (ly >> 2)] == 0 { ly |= 3; ly += 1; continue; }
                let i = col_base + (ly << 8); let o = ps.d[i] as i32;
                if !isst(o) { ly += 1; continue; }
                let gy = ly >> 2; let fy = (ly & 3) as f64 / 4.0; let a0 = gy * 6; let a1 = a0 + 6; let y = oy + ly as i32;
                let c = |k: usize| cs[k] as f64;
                let jit = f[(dgz * 9 + dgx) * 9 + (ly >> 1)] as f64 * 0.03;
                if pv {
                    let v1 = (c(a0 + 4) + (c(a1 + 4) - c(a0 + 4)) * fy) + jit * 0.3;
                    if v1 > -0.07 && v1 < 0.07 && (c(a0 + 5) + (c(a1 + 5) - c(a0 + 5)) * fy) > -0.1 {
                        let h = hash3i(ox + lx as i32, y, oz + lz as i32, seed5); let up = y > 0;
                        let or = |a: i32| if a >= 0 { a } else { o };
                        if up && (y as f64) < SEA + 40.0 {
                            let nb = if h < 0.07 { id[ID_COPPER].max(0) } else if h < 0.075 && id[ID_RAWCU] >= 0 { id[ID_RAWCU] } else { or(id[ID_GRANITE]) };
                            ps.d[i] = nb as u16; changed = true; ly += 1; continue;
                        }
                        if !up && y > -400 {
                            let fe = if id[ID_DEEPFE] >= 0 { id[ID_DEEPFE] } else { id[ID_IRON].max(0) };
                            let nb = if h < 0.2 { fe } else if h < 0.215 && id[ID_RAWFE] >= 0 { id[ID_RAWFE] } else { or(id[ID_TUFF]) };
                            ps.d[i] = nb as u16; changed = true; ly += 1; continue;
                        }
                    }
                }
                if pst {
                    if o == st && y > 30 {
                        if (c(a0) + (c(a1) - c(a0)) * fy) + jit > 0.5 && id[ID_GRANITE] >= 0 { ps.d[i] = id[ID_GRANITE] as u16; changed = true; }
                        else if (c(a0 + 1) + (c(a1 + 1) - c(a0 + 1)) * fy) + jit > 0.53 && id[ID_DIORITE] >= 0 { ps.d[i] = id[ID_DIORITE] as u16; changed = true; }
                        else if (c(a0 + 2) + (c(a1 + 2) - c(a0 + 2)) * fy) + jit > 0.48 && id[ID_ANDESITE] >= 0 { ps.d[i] = id[ID_ANDESITE] as u16; changed = true; }
                    } else if o != st && (c(a0 + 3) + (c(a1 + 3) - c(a0 + 3)) * fy) + jit > 0.5 && id[ID_TUFF] >= 0 { ps.d[i] = id[ID_TUFF] as u16; changed = true; }
                }
                ly += 1;
            }
        } }
        changed
    }

    /// densityPass on pass.d; returns the number of carved voxels
    #[allow(clippy::cognitive_complexity)]
    fn density(&self, ps: &mut Pass, ox: i32, oy: i32, oz: i32, has_surf: bool, has_col: bool, fl: u32, vx: &mut Vx) -> u32 {
        let g = &self.g; let f = &self.f;
        let water = ps.ids[ID_WATER].max(0) as u16; let lava = ps.ids[ID_LAVA].max(0) as u16;
        let ledges = fl & P_LEDGES != 0;
        let mut cd = [0.0f32; 20]; let mut cf = [0.0f32; 9];
        let mut carved = 0u32;
        // ravines near the column: (index into rv, dd, ut, top)
        let mut rvl: [(usize, f64, f64, f64); 64] = [(0, 0.0, 0.0, 0.0); 64];
        let nrv = if ps.rv.is_empty() { 0 } else { ps.rv[0] as usize };
        for lz in 0..16usize { for lx in 0..16usize {
            let (cx2, cz2) = (lx >> 2, lz >> 2); let cb = (cz2 * 4 + cx2) * 4;
            if ps.act[cb] == 0 && ps.act[cb + 1] == 0 && ps.act[cb + 2] == 0 && ps.act[cb + 3] == 0 { continue; }
            let fx = (lx & 3) as f64 / 4.0; let fz = (lz & 3) as f64 / 4.0;
            let (dgx, dgz) = (lx >> 1, lz >> 1); let ex = (lx & 1) as f64 / 2.0; let ez = (lz & 1) as f64 / 2.0;
            for cy2 in 0..4usize {
                if ps.act[cb + cy2] == 0 { continue; }
                for gy in cy2..=cy2 + 1 { for ff in 0..4usize {
                    let o00 = ((cz2 * 5 + cx2) * 5 + gy) * 12 + ff; let o10 = ((cz2 * 5 + cx2 + 1) * 5 + gy) * 12 + ff;
                    let o01 = (((cz2 + 1) * 5 + cx2) * 5 + gy) * 12 + ff; let o11 = (((cz2 + 1) * 5 + cx2 + 1) * 5 + gy) * 12 + ff;
                    cd[gy * 4 + ff] = (g[o00] as f64 * (1.0 - fx) * (1.0 - fz) + g[o10] as f64 * fx * (1.0 - fz) + g[o01] as f64 * (1.0 - fx) * fz + g[o11] as f64 * fx * fz) as f32;
                } }
                for gy in cy2 * 2..=cy2 * 2 + 2 {
                    cf[gy] = (f[(dgz * 9 + dgx) * 9 + gy] as f64 * (1.0 - ex) * (1.0 - ez) + f[(dgz * 9 + dgx + 1) * 9 + gy] as f64 * ex * (1.0 - ez) + f[((dgz + 1) * 9 + dgx) * 9 + gy] as f64 * (1.0 - ex) * ez + f[((dgz + 1) * 9 + dgx + 1) * 9 + gy] as f64 * ex * ez) as f32;
                }
            }
            let col = lx + (lz << 4);
            let sea_m = has_surf && ps.sea[col] != 0;
            let cap_y = if has_surf { if sea_m { 1e9 } else { ps.cap[col] as f64 } } else { 1e9 };
            let top_y = if has_surf { ps.sh[col] as f64 } else { 1e9 };
            let wet_c = has_surf && (ps.wet[col] != 0 || ps.hard[col] != 0);
            let surf_h = if has_surf { ps.sh[col] as f64 } else { 0.0 };
            let x = (ox + lx as i32) as f64; let z = (oz + lz as i32) as f64;
            // ravines near this column
            let mut rn = 0usize;
            { let rv = &ps.rv; let mut p = 1usize;
              for _ in 0..nrv {
                let (x0, x1, z0, z1, w) = (rv[p], rv[p + 1], rv[p + 2], rv[p + 3], rv[p + 4]); let np = rv[p + 9] as usize; let pts = p + 10;
                if !(x < x0 || x > x1 || z < z0 || z > z1) {
                    let mut dd = 1e9f64; let mut ut = 0.0f64;
                    for i in 0..np - 1 {
                        let (a0, a1) = (rv[pts + i * 2], rv[pts + i * 2 + 1]); let (b0, b1) = (rv[pts + i * 2 + 2], rv[pts + i * 2 + 3]);
                        let vxx = b0 - a0; let vzz = b1 - a1; let l2 = vxx * vxx + vzz * vzz;
                        let mut t = ((x - a0) * vxx + (z - a1) * vzz) / l2; t = if t < 0.0 { 0.0 } else if t > 1.0 { 1.0 } else { t };
                        let e = hypot(x - a0 - vxx * t, z - a1 - vzz * t);
                        if e < dd { dd = e; ut = (i as f64 + t) / (np - 1) as f64; }
                    }
                    if !(dd > w * 2.0 + 8.0) { rvl[rn] = (p, dd, ut, if has_surf { ps.sh[col] as f64 } else { ps.rtop[col] }); rn += 1; }
                }
                p = pts + np * 2;
              } }
            let mut ly = 0usize;
            while ly < 16 {
                if ps.act[cb + (ly >> 2)] == 0 { ly |= 3; ly += 1; continue; }
                let y = (oy + ly as i32) as f64;
                if y > top_y + 2.0 { break; }
                let gy = ly >> 2; let fy = (ly & 3) as f64 / 4.0; let a0 = gy * 4; let a1 = a0 + 4;
                let cp = ps.co[cb + gy];
                let no_obj = cp == u32::MAX && rn == 0;
                let c = |k: usize| cd[k] as f64;
                let d = c(a0) + (c(a1) - c(a0)) * fy;
                let dgy = ly >> 1; let ey = (ly & 1) as f64 / 2.0; let det = cf[dgy] as f64 + (cf[dgy + 1] as f64 - cf[dgy] as f64) * ey;
                if no_obj && d + det >= 0.0 { ly += 1; continue; }
                let wx = c(a0 + 1) + (c(a1 + 1) - c(a0 + 1)) * fy; let wy = c(a0 + 2) + (c(a1 + 2) - c(a0 + 2)) * fy; let wz = c(a0 + 3) + (c(a1 + 3) - c(a0 + 3)) * fy;
                let (xx, yy, zz) = (x + wx, y + wy, z + wz);
                let dn = if y <= cap_y { d } else { 99.0 };
                vx.do_ = 99.0; vx.open = false; vx.river = false; vx.tun = 99.0; vx.bridge = false;
                if cp != u32::MAX {
                    let ob = &ps.ob; let mut p = cp as usize;
                    // chambers
                    let n = ob[p] as usize; p += 1;
                    if n > 0 {
                        let mut dobj = vx.do_;
                        for _ in 0..n {
                            let (cx, cy, cz, rx, ry, rz, rough, floor_k, spiral) = (ob[p], ob[p + 1], ob[p + 2], ob[p + 3], ob[p + 4], ob[p + 5], ob[p + 6], ob[p + 7], ob[p + 8] != 0.0);
                            let np = ob[p + 9] as usize; let pp = p + 10; p = pp + np * 3;
                            if abs(xx - cx) > rx + 10.0 || abs(zz - cz) > rz + 10.0 || abs(yy - cy) > ry + 10.0 { continue; }
                            let (qa, qb, qc) = ((xx - cx) / rx, (yy - cy) / ry, (zz - cz) / rz);
                            let q = sqrt(qa * qa + qb * qb + qc * qc);
                            let mut s = (q - 1.0) * min3(rx, ry, rz) * 0.9 - det * rough;
                            s = max(s, (cy - ry * floor_k) - (y + wy * 0.15) + det * 0.15);
                            for j in 0..np { let (px, pz, pr) = (ob[pp + j * 3], ob[pp + j * 3 + 1], ob[pp + j * 3 + 2]); s = max(s, pr * (1.0 + 0.6 * abs((yy - cy) / ry)) - hypot(xx - px, zz - pz)); }
                            if ledges && spiral { s = max(s, ledge(xx, yy, zz, cx, cz, cy - ry, ry * 2.0, s)); }
                            dobj = smin(dobj, s, 6.0);
                        }
                        vx.do_ = dobj;
                    }
                    // tunnels
                    let nw = ob[p] as usize; let pm = skip_tubes(ob, p); let nm = ob[pm] as usize; let pcol = skip_tubes(ob, pm);
                    if nw > 0 || nm > 0 {
                        let (xt, yt, zt) = (x + wx * 0.6, y + wy * 0.15, z + wz * 0.6);
                        tubes_term(ob, p, xt, yt, zt, det, 0.4, false, vx);
                        tubes_term(ob, pm, xt, yt, zt, det, 0.6, true, vx);
                    }
                    // colossal caverns
                    p = pcol;
                    let n = ob[p] as usize; p += 1;
                    for _ in 0..n {
                        let (cx, cy, cz, rx, ry, rz, cfloor, id7) = (ob[p], ob[p + 1], ob[p + 2], ob[p + 3], ob[p + 4], ob[p + 5], ob[p + 6], ob[p + 7]);
                        let np = ob[p + 8] as usize; let pp = p + 9; let ni = ob[pp + np * 3] as usize; let pi = pp + np * 3 + 1; p = pi + ni * 5;
                        let (qa, qb, qc) = ((xx - cx) / rx, (yy - cy) / ry, (zz - cz) / rz);
                        let q = sqrt(qa * qa + qb * qb + qc * qc);
                        if q > 1.25 { continue; }
                        let mut s = (q - 1.0) * ry * 0.9 - det * 3.0 + dn * 0.25;
                        s = max(s, cfloor + sin(xx / 23.0 + id7) * cos(zz / 29.0) * 6.0 - yy);
                        for j in 0..np { let (px, pz, pr) = (ob[pp + j * 3], ob[pp + j * 3 + 1], ob[pp + j * 3 + 2]); s = max(s, pr * (1.0 + 0.7 * abs((yy - cy) / ry)) - hypot(xx - px, zz - pz) + det); }
                        for j in 0..ni {
                            let b = pi + j * 5; let (ix, iz, ir, iy, it) = (ob[b], ob[b + 1], ob[b + 2], ob[b + 3], ob[b + 4]);
                            let iq = hypot((xx - ix) / ir, (zz - iz) / ir); let up = yy - iy;
                            if iq < 1.3 && up > -it * 3.0 && up < 2.0 { s = max(s, -((iq - 1.0) * ir + max(0.0, -up) * (ir / (it * 3.0)) - det)); }
                        }
                        if ledges { s = max(s, ledge(xx, yy, zz, cx, cz, cfloor, ry * 1.6, s)); }
                        vx.do_ = smin(vx.do_, s, 10.0);
                    }
                    // ravines and shafts come below (ravines are per column, shafts per cell)
                    let ns = ob[p] as usize; p += 1;
                    if rn > 0 { self.ravines(&ps.rv, &rvl[..rn], xx, yy, x, y, det, vx); }
                    for _ in 0..ns {
                        let (sx, sz, stop, sbot, sr, i71, i37, i31, htx, tx, htz, tz) = (ob[p], ob[p + 1], ob[p + 2], ob[p + 3], ob[p + 4], ob[p + 5], ob[p + 6], ob[p + 7], ob[p + 8] != 0.0, ob[p + 9], ob[p + 10] != 0.0, ob[p + 11]);
                        p += 12;
                        if y > stop || y < sbot - 4.0 { continue; }
                        let bend = if htx { max(0.0, min(1.0, (stop - y) / max(1.0, stop - sbot))) } else { 0.0 };
                        let ax = sx + (if htx { (tx - sx) * bend * bend } else { 0.0 }) + sin(y / 17.0 + i71) * 3.5;
                        let az = sz + (if htz { (tz - sz) * bend * bend } else { 0.0 }) + cos(y / 21.0 + i37) * 3.5;
                        let mut s = hypot(xx - ax, zz - az) - sr * (1.0 + 0.3 * sin(y / 7.0 + i31)) - det;
                        if ledges && sr > 3.0 { s = max(s, ledge(xx, yy, zz, ax, az, sbot, stop - sbot, s)); }
                        if s < 2.0 && y >= surf_h - 3.0 { vx.open = true; }
                        vx.do_ = smin(vx.do_, max(s, sbot - yy), 3.0);
                    }
                } else if rn > 0 { self.ravines(&ps.rv, &rvl[..rn], xx, yy, x, y, det, vx); }
                let dob = vx.do_;
                let dt = smin(dn + det, dob, 5.0);
                if dt >= 0.0 || vx.bridge { ly += 1; continue; }
                if y > cap_y && (wet_c || (!vx.open && dob > 0.0)) { ly += 1; continue; }
                let i = lx + (lz << 4) + (ly << 8); let o = ps.d[i];
                if ps.nat[o as usize] == 0 { ly += 1; continue; }
                { let up = if ly < 15 { ps.d[i + 256] } else if has_col { ps.up[col] } else { 0 };
                  if up != 0 && ps.nat[up as usize] == 0 && up != water && up != lava { ly += 1; continue; } }
                let mi = i;
                ps.dob[mi] = dob as f32;
                if vx.river && dn + det > 3.0 { ps.d[i] = water; ps.mark[mi] = 2; carved += 1; ly += 1; continue; }
                if sea_m {
                    let y0 = y; let below = if ly > 0 { ps.d[i - 256] } else { ps.below[col] };
                    if y0 < 2.0 || y0 > SEA || below == 0 { ly += 1; continue; }
                    ps.d[i] = water; ps.mark[mi] = 5; carved += 1; ly += 1; continue;
                }
                ps.d[i] = 0; ps.mark[mi] = if vx.tun < 1.0 || dob < -0.5 { 4 } else { 1 }; carved += 1;
                let wk = mi * 3; ps.wb[wk] = (wx * 2.2) as f32; ps.wb[wk + 1] = (wy * 1.5) as f32; ps.wb[wk + 2] = (wz * 2.2) as f32;
                ly += 1;
            }
        } }
        carved
    }

    /// ravinesTerm; rv[p..] = x0 x1 z0 z1 w depth id31 id50 ledge npts (x z)*
    #[allow(clippy::too_many_arguments)]
    fn ravines(&self, rv: &[f64], near: &[(usize, f64, f64, f64)], xx: f64, yy: f64, x: f64, y: f64, det: f64, vx: &mut Vx) {
        for &(p, dd, ut, top) in near {
            let (w, depth, id31, id50, ledge_w) = (rv[p + 4], rv[p + 5], rv[p + 6], rv[p + 7], rv[p + 8]);
            let ramp = min3(1.0, ut / 0.45, (1.0 - ut) / 0.45); let bot = top - depth * ramp;
            if yy < bot - 6.0 || y > top + 1.0 { continue; }
            let f = (top - yy) / depth; let ends = min3(1.0, ut * 6.0, (1.0 - ut) * 6.0);
            let step_off = if floor((yy + id31) / 5.0) % 2.0 != 0.0 { ledge_w } else { 0.0 };
            let hw = (w * (1.0 - pow(max(0.0, f), 1.6)) * (0.75 + 0.5 * (0.5 + 0.5 * sin(ut * 17.0 + id50) * cos(yy / 13.0))) + step_off) * ends + 0.6;
            let s = dd + (xx - x) * 0.6 - hw - det * 0.9;
            if s < 2.0 && y >= top - 3.0 { vx.open = true; }
            vx.do_ = smin(vx.do_, max(s, bot - yy), 4.0);
        }
    }

    /// stonesPass + densityPass for the section in `ps` (grids() first). Returns changed (bit 0) | carved << 1
    pub fn pass(&mut self, ps: &mut Pass, ox: i32, oy: i32, oz: i32, has_surf: bool, has_col: bool, fl: u32, do_stones: bool, any_act: bool) -> u32 {
        let changed = if do_stones { self.stones(ps, ox, oy, oz, fl) } else { false };
        ps.mark.fill(0);
        if !any_act { return changed as u32; }
        let mut vx = Vx { do_: 99.0, open: false, river: false, tun: 99.0, bridge: false, wcx: self.wc[0], wcy: self.wc[1], wcz: self.wc[2], wr: self.wc[3] };
        let carved = self.density(ps, ox, oy, oz, has_surf, has_col, fl, &mut vx);
        self.wc = [vx.wcx, vx.wcy, vx.wcz, vx.wr];
        (changed as u32) | (carved << 1)
    }
}
