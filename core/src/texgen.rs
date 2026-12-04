//! Procedural 16x16 pixel-art texture synthesis kernels (1:1 port of src/textures.js,
//! src/rugged.js, and src/flora/paint.js hot paths) for wasm32.
//! Zero per-pixel heap allocations: all scratch buffers live inside TexGen and are reused
//! across all ~3,437 atlas tiles.

use core::f64::consts::PI;

const COOL_TEX: [f64; 3] = [34.0, 36.0, 78.0];
const WARM_TEX: [f64; 3] = [255.0, 236.0, 190.0];
const OUTLINE_TEX: [f64; 3] = [22.0, 16.0, 30.0];

const COOL_RUG: [f64; 3] = [22.0, 20.0, 52.0];
const DMG_TABLE: [f64; 8] = [0.35, 0.5, 0.25, 0.6, 0.45, 0.7, 0.9, 1.0];

const MOSS_DEFAULT: [[u8; 4]; 6] = [
    [0x0f, 0x1f, 0x0e, 255],
    [0x18, 0x30, 0x15, 255],
    [0x22, 0x46, 0x1b, 255],
    [0x32, 0x60, 0x24, 255],
    [0x47, 0x7c, 0x2e, 255],
    [0x5f, 0x96, 0x38, 255],
];

const LICHEN_RUG: [[[f64; 3]; 2]; 3] = [
    [[0x5c as f64, 0x6a as f64, 0x38 as f64], [0x7c as f64, 0x8a as f64, 0x48 as f64]],
    [[0x6a as f64, 0x4a as f64, 0x26 as f64], [0x8e as f64, 0x62 as f64, 0x32 as f64]],
    [[0x56 as f64, 0x60 as f64, 0x4e as f64], [0x76 as f64, 0x80 as f64, 0x6a as f64]],
];

#[inline(always)]
fn mulberry_next(state: &mut u32) -> f64 {
    *state = state.wrapping_add(0x6d2b79f5);
    let mut t = *state;
    t = (t ^ (t >> 15)).wrapping_mul(t | 1);
    t ^= t.wrapping_add((t ^ (t >> 7)).wrapping_mul(t | 61));
    ((t ^ (t >> 14)) as f64) / 4294967296.0
}

#[inline(always)]
fn u8_clamp(v: f64) -> u8 {
    if v <= 0.0 || v.is_nan() {
        return 0;
    }
    if v >= 255.0 {
        return 255;
    }
    let f = v.floor();
    let d = v - f;
    if d < 0.5 {
        f as u8
    } else if d > 0.5 {
        (f + 1.0) as u8
    } else {
        let fi = f as u32;
        if (fi & 1) == 0 {
            fi as u8
        } else {
            (fi + 1) as u8
        }
    }
}

#[inline(always)]
fn clamp_f(v: f64) -> f64 {
    if v < 0.0 {
        0.0
    } else if v > 255.0 {
        255.0
    } else {
        v
    }
}

#[inline(always)]
fn js_round(v: f64) -> f64 {
    (v + 0.5).floor()
}

#[inline(always)]
fn sm(t: f64) -> f64 {
    t * t * (3.0 - 2.0 * t)
}

#[inline(always)]
fn lerp(a: f64, b: f64, t: f64) -> f64 {
    a + (b - a) * t
}

#[inline(always)]
fn at(x: i32, y: i32) -> usize {
    (((y & 15) << 4) | (x & 15)) as usize
}

#[inline(always)]
fn mix3(a: [f64; 3], b: [f64; 3], t: f64) -> [f64; 3] {
    [
        a[0] + (b[0] - a[0]) * t,
        a[1] + (b[1] - a[1]) * t,
        a[2] + (b[2] - a[2]) * t,
    ]
}

#[inline(always)]
fn shade3(c: [f64; 3], f: f64) -> [f64; 3] {
    [clamp_f(c[0] * f), clamp_f(c[1] * f), clamp_f(c[2] * f)]
}

#[inline(always)]
fn lum3(r: f64, g: f64, b: f64) -> f64 {
    0.3 * r + 0.59 * g + 0.11 * b
}

#[inline(always)]
fn px_write(img: &mut [u8; 1024], x: i32, y: i32, c: [f64; 4]) {
    if x < 0 || y < 0 || x > 15 || y > 15 {
        return;
    }
    let i = ((y as usize) * 16 + (x as usize)) * 4;
    img[i] = u8_clamp(c[0]);
    img[i + 1] = u8_clamp(c[1]);
    img[i + 2] = u8_clamp(c[2]);
    img[i + 3] = u8_clamp(c[3]);
}

#[inline(always)]
fn px_write_u8(img: &mut [u8; 1024], x: i32, y: i32, c: [u8; 4]) {
    if x < 0 || y < 0 || x > 15 || y > 15 {
        return;
    }
    let i = ((y as usize) * 16 + (x as usize)) * 4;
    img[i] = c[0];
    img[i + 1] = c[1];
    img[i + 2] = c[2];
    img[i + 3] = c[3];
}

#[inline(always)]
fn pxw_write_u8(img: &mut [u8; 1024], x: i32, y: i32, c: [u8; 4]) {
    let i = at(x, y) * 4;
    img[i] = c[0];
    img[i + 1] = c[1];
    img[i + 2] = c[2];
    img[i + 3] = c[3];
}

#[inline(always)]
fn pick_ramp(ramp: &[u8], n: usize, t: f64) -> [u8; 4] {
    let mut k = (t * (n as f64)).floor() as i32;
    if k < 0 {
        k = 0;
    } else if k >= n as i32 {
        k = (n as i32) - 1;
    }
    let o = (k as usize) * 4;
    [ramp[o], ramp[o + 1], ramp[o + 2], ramp[o + 3]]
}

#[inline(always)]
fn td_torus(ax: f64, ay: f64, bx: f64, by: f64) -> f64 {
    let mut dx = (ax - bx).abs();
    let mut dy = (ay - by).abs();
    if 16.0 - dx < dx {
        dx = 16.0 - dx;
    }
    if 16.0 - dy < dy {
        dy = 16.0 - dy;
    }
    (dx * dx + dy * dy).sqrt()
}

fn vnoise_fill(rng: &mut u32, gx: usize, gy: usize, out: &mut [f32; 256]) {
    let n = gx * gy;
    let mut v = [0.0f32; 256];
    for i in 0..n {
        v[i] = mulberry_next(rng) as f32;
    }
    let gxf = gx as f64;
    let gyf = gy as f64;
    for y in 0..16usize {
        let fy = (y as f64) * gyf / 16.0;
        let iy = fy.floor() as usize;
        let ty = sm(fy - (iy as f64));
        let y0 = (iy % gy) * gx;
        let y1 = ((iy + 1) % gy) * gx;
        for x in 0..16usize {
            let fx = (x as f64) * gxf / 16.0;
            let ix = fx.floor() as usize;
            let tx = sm(fx - (ix as f64));
            let x0 = ix % gx;
            let x1 = (ix + 1) % gx;
            let a = v[y0 + x0] as f64;
            let b = v[y0 + x1] as f64;
            let c = v[y1 + x0] as f64;
            let d = v[y1 + x1] as f64;
            out[y * 16 + x] = lerp(lerp(a, b, tx), lerp(c, d, tx), ty) as f32;
        }
    }
}

fn fbm_fill(rng: &mut u32, specs: &[(usize, usize, f64)], out: &mut [f32; 256]) {
    out.fill(0.0);
    let mut tmp = [0.0f32; 256];
    let mut tw = 0.0f64;
    for &(gx, gy, w) in specs {
        vnoise_fill(rng, gx, gy, &mut tmp);
        for i in 0..256 {
            out[i] = ((out[i] as f64) + (tmp[i] as f64) * w) as f32;
        }
        tw += w;
    }
    for i in 0..256 {
        out[i] = ((out[i] as f64) / tw) as f32;
    }
    let mut mn = 9.0f64;
    let mut mx = -9.0f64;
    for i in 0..256 {
        let v = out[i] as f64;
        if v < mn {
            mn = v;
        }
        if v > mx {
            mx = v;
        }
    }
    let span = if mx - mn == 0.0 { 1.0 } else { mx - mn };
    for i in 0..256 {
        out[i] = (((out[i] as f64) - mn) / span) as f32;
    }
}

// ---------- HSL helpers (1:1 src/flora/paint.js) ----------
#[inline(always)]
fn rgb2hsl(r: u8, g: u8, b: u8) -> (f64, f64, f64) {
    let rf = (r as f64) / 255.0;
    let gf = (g as f64) / 255.0;
    let bf = (b as f64) / 255.0;
    let mx = rf.max(gf).max(bf);
    let mn = rf.min(gf).min(bf);
    let l = (mx + mn) * 0.5;
    if mx == mn {
        return (0.0, 0.0, l);
    }
    let d = mx - mn;
    let s = if l > 0.5 { d / (2.0 - mx - mn) } else { d / (mx + mn) };
    let h = if mx == rf {
        (gf - bf) / d + if gf < bf { 6.0 } else { 0.0 }
    } else if mx == gf {
        (bf - rf) / d + 2.0
    } else {
        (rf - gf) / d + 4.0
    };
    (h * 60.0, s, l)
}

#[inline(always)]
fn hsl2rgb(h_in: f64, s_in: f64, l_in: f64) -> [u8; 3] {
    let h = ((h_in % 360.0) + 360.0) % 360.0;
    let s = s_in.clamp(0.0, 1.0);
    let l = l_in.clamp(0.0, 1.0);
    let q = s * l.min(1.0 - l);
    let f = |n: f64| -> u8 {
        let k = (n + h / 30.0) % 12.0;
        let v = l - q * (-1.0f64).max((k - 3.0).min(9.0 - k).min(1.0));
        u8_clamp(js_round(v * 255.0))
    };
    [f(0.0), f(8.0), f(4.0)]
}

// ---------- torusNoise helper for barkKit ----------
struct TorusNoise {
    g: usize,
    gy: usize,
    v: [f32; 256],
}

impl TorusNoise {
    fn new(rng: &mut u32, g: usize, gy: usize) -> Self {
        let mut v = [0.0f32; 256];
        for i in 0..(g * gy) {
            v[i] = mulberry_next(rng) as f32;
        }
        Self { g, gy, v }
    }

    #[inline(always)]
    fn sample_xy(&self, x: usize, y: usize) -> f64 {
        let fx = ((x & 15) as f64) * (self.g as f64) * 0.0625;
        let fy = ((y & 15) as f64) * (self.gy as f64) * 0.0625;
        let ix = fx as usize;
        let iy = fy as usize;
        let tx = sm(fx - (ix as f64));
        let ty = sm(fy - (iy as f64));
        let g = self.g;
        let gy = self.gy;
        let y0 = (iy % gy) * g;
        let y1 = ((iy + 1) % gy) * g;
        let x0 = ix % g;
        let x1 = (ix + 1) % g;
        let a = self.v[y0 + x0] as f64;
        let b = self.v[y0 + x1] as f64;
        let c = self.v[y1 + x0] as f64;
        let d = self.v[y1 + x1] as f64;
        (a * (1.0 - tx) + b * tx) * (1.0 - ty) + (c * (1.0 - tx) + d * tx) * ty
    }
}

struct Noise1D {
    g: usize,
    v: [f64; 16],
}

impl Noise1D {
    fn new(rng: &mut u32, g: usize) -> Self {
        let mut v = [0.0f64; 16];
        for i in 0..g {
            v[i] = mulberry_next(rng);
        }
        Self { g, v }
    }

    #[inline(always)]
    fn sample(&self, u: f64) -> f64 {
        let f = u * (self.g as f64) / 16.0;
        let i = f.floor() as i32;
        let t = sm(f - (i as f64));
        let gi = self.g as i32;
        let a = (((i % gi) + gi) % gi) as usize;
        let b = ((((i + 1) % gi) + gi) % gi) as usize;
        self.v[a] * (1.0 - t) + self.v[b] * t
    }
}

pub struct TexGen {
    pub img: [u8; 1024],
    pub field: [f32; 256],
    pub cells_id: [i16; 256],
    pub cells_d1: [f32; 256],
    pub cells_d2: [f32; 256],
    pub cells_pts: [f32; 192],
    pub cells_tone: [f32; 64],
    pub ramp: [u8; 512], // up to 128 RGBA entries (palettes, alts, mortar, cavity, moss, glow)
    pub aux: [f64; 128], // scalar parameters (exact IEEE-754 f64 matching JS)
    pub pack_in: [u8; 2048], // pack palette + 256 indices
    pub rng: u32,
}

impl TexGen {
    pub fn new() -> Self {
        Self {
            img: [0; 1024],
            field: [0.0; 256],
            cells_id: [0; 256],
            cells_d1: [0.0; 256],
            cells_d2: [0.0; 256],
            cells_pts: [0.0; 192],
            cells_tone: [0.0; 64],
            ramp: [0; 512],
            aux: [0.0; 128],
            pack_in: [0; 2048],
            rng: 0,
        }
    }

    pub fn vnoise(&mut self, rng_in: u32, gx: u32, gy: u32) -> u32 {
        let mut r = rng_in;
        vnoise_fill(&mut r, gx as usize, gy as usize, &mut self.field);
        self.rng = r;
        r
    }

    pub fn fbm(&mut self, rng_in: u32, n_specs: u32) -> u32 {
        let mut r = rng_in;
        let n = (n_specs as usize).min(16);
        let mut specs = [(1usize, 1usize, 0.0f64); 16];
        for i in 0..n {
            specs[i] = (
                self.aux[i * 3] as usize,
                self.aux[i * 3 + 1] as usize,
                self.aux[i * 3 + 2] as f64,
            );
        }
        fbm_fill(&mut r, &specs[..n], &mut self.field);
        self.rng = r;
        r
    }

    pub fn cells(&mut self, rng_in: u32, n: u32, min_d: f32) -> u32 {
        let mut r = rng_in;
        let want = (n as usize).min(64);
        let md = min_d as f64;
        let mut pts = [[0.0f64; 3]; 64];
        let mut cnt = 0usize;
        for _ in 0..400 {
            if cnt >= want {
                break;
            }
            let p0 = mulberry_next(&mut r) * 16.0;
            let p1 = mulberry_next(&mut r) * 16.0;
            let p2 = mulberry_next(&mut r);
            let mut ok = true;
            for j in 0..cnt {
                if td_torus(p0, p1, pts[j][0], pts[j][1]) < md {
                    ok = false;
                    break;
                }
            }
            if ok {
                pts[cnt] = [p0, p1, p2];
                self.cells_pts[cnt * 3] = p0 as f32;
                self.cells_pts[cnt * 3 + 1] = p1 as f32;
                self.cells_pts[cnt * 3 + 2] = p2 as f32;
                self.cells_tone[cnt] = p2 as f32;
                cnt += 1;
            }
        }
        for y in 0..16usize {
            let py = (y as f64) + 0.5;
            for x in 0..16usize {
                let px = (x as f64) + 0.5;
                let mut a = 99.0f64;
                let mut b = 99.0f64;
                let mut k = 0i16;
                for j in 0..cnt {
                    let d = td_torus(px, py, pts[j][0], pts[j][1]);
                    if d < a {
                        b = a;
                        a = d;
                        k = j as i16;
                    } else if d < b {
                        b = d;
                    }
                }
                let idx = y * 16 + x;
                self.cells_id[idx] = k;
                self.cells_d1[idx] = a as f32;
                self.cells_d2[idx] = b as f32;
            }
        }
        self.rng = r;
        cnt as u32
    }

    pub fn relief(&mut self, n_ramp: u32, k: f32, c: f32, o: f32) {
        let nr = n_ramp as usize;
        let kf = k as f64;
        let cf = c as f64;
        let of = o as f64;
        for y in 0..16i32 {
            for x in 0..16i32 {
                let i = at(x, y);
                let h = self.field[i] as f64;
                let l = h - (self.field[at(x - 1, y - 1)] as f64);
                let t = of + (h - 0.5) * cf + 0.5 + l * kf;
                let col = pick_ramp(&self.ramp, nr, t);
                px_write_u8(&mut self.img, x, y, col);
            }
        }
    }

    pub fn rock(
        &mut self,
        rng_in: u32,
        n_ramp: u32,
        aniso: u32,
        n_cells: u32,
        cell_w: f32,
        k: f32,
        c: f32,
        o: f32,
        cracks: u32,
    ) -> u32 {
        let mut r = rng_in;
        let specs = if aniso != 0 {
            [(2usize, 1usize, 0.3f64), (4, 2, 0.4), (8, 4, 0.3)]
        } else {
            [(2usize, 2usize, 0.3f64), (4, 4, 0.45), (8, 8, 0.25)]
        };
        fbm_fill(&mut r, &specs, &mut self.field);
        let _cnt = self.cells(r, n_cells, 4.5);
        r = self.rng;
        let cw = cell_w as f64;
        for i in 0..256 {
            let e = (self.cells_d2[i] as f64) - (self.cells_d1[i] as f64);
            let cid = self.cells_id[i] as usize;
            let tone = self.cells_tone[cid] as f64;
            let add = if e < 0.7 { 0.0 } else { 0.25 + tone * 0.35 };
            self.field[i] = ((self.field[i] as f64) * 0.6 + add * cw) as f32;
        }
        self.relief(n_ramp, k, c, o);
        if cracks > 0 {
            let nr = n_ramp as usize;
            let dark = [self.ramp[0], self.ramp[1], self.ramp[2], self.ramp[3]];
            let lip_idx = (nr.saturating_sub(1)).min(3) * 4;
            let lip = [
                self.ramp[lip_idx],
                self.ramp[lip_idx + 1],
                self.ramp[lip_idx + 2],
                self.ramp[lip_idx + 3],
            ];
            let dark_sum = (dark[0] as u32) + (dark[1] as u32) + (dark[2] as u32) + 30;
            for _ in 0..cracks {
                let mut x = (mulberry_next(&mut r) * 16.0) as i32;
                let mut y = (mulberry_next(&mut r) * 16.0) as i32;
                let len = 5 + ((mulberry_next(&mut r) * 3.0) as i32);
                let dir_x = if mulberry_next(&mut r) < 0.5 { 1 } else { -1 };
                for _ in 0..len {
                    let wx = x & 15;
                    let wy = y & 15;
                    pxw_write_u8(&mut self.img, wx, wy, dark);
                    let li = at(wx + 1, wy + 1) * 4;
                    let csum = (self.img[li] as u32) + (self.img[li + 1] as u32) + (self.img[li + 2] as u32);
                    if csum > dark_sum {
                        pxw_write_u8(&mut self.img, wx + 1, wy + 1, lip);
                    }
                    if mulberry_next(&mut r) < 0.55 {
                        x += dir_x;
                    } else {
                        y += if mulberry_next(&mut r) < 0.7 { 1 } else { -1 };
                    }
                }
            }
        }
        self.rng = r;
        r
    }

    pub fn finish(&mut self, edge: u32, outline: u32) {
        let mut src = [0u8; 1024];
        src.copy_from_slice(&self.img);
        let is_a = |buf: &[u8; 1024], x: i32, y: i32| -> bool {
            x >= 0 && y >= 0 && x < 16 && y < 16 && buf[(((y << 4) | x) as usize) * 4 + 3] > 40
        };
        if edge != 0 {
            for y in 0..16i32 {
                for x in 0..16i32 {
                    if !is_a(&src, x, y) {
                        continue;
                    }
                    let i = (((y << 4) | x) as usize) * 4;
                    let c = [src[i] as f64, src[i + 1] as f64, src[i + 2] as f64];
                    let ca = src[i + 3] as f64;
                    if !is_a(&src, x - 1, y) || !is_a(&src, x, y - 1) {
                        let o = mix3(shade3(c, 1.14), WARM_TEX, 0.12);
                        px_write(&mut self.img, x, y, [o[0], o[1], o[2], ca]);
                    } else if !is_a(&src, x + 1, y) || !is_a(&src, x, y + 1) {
                        let o = mix3(shade3(c, 0.78), COOL_TEX, 0.1);
                        px_write(&mut self.img, x, y, [o[0], o[1], o[2], ca]);
                    }
                }
            }
        }
        if outline != 0 {
            let mut cur = [0u8; 1024];
            cur.copy_from_slice(&self.img);
            const DIRS: [(i32, i32); 4] = [(1, 0), (0, 1), (-1, 0), (0, -1)];
            for y in 0..16i32 {
                for x in 0..16i32 {
                    if is_a(&cur, x, y) {
                        continue;
                    }
                    for &(dx, dy) in &DIRS {
                        if is_a(&cur, x + dx, y + dy) {
                            let ni = ((((y + dy) << 4) | (x + dx)) as usize) * 4;
                            let nb = [cur[ni] as f64, cur[ni + 1] as f64, cur[ni + 2] as f64];
                            let o = mix3(shade3(nb, 0.42), OUTLINE_TEX, 0.38);
                            px_write(&mut self.img, x, y, [o[0], o[1], o[2], 255.0]);
                            break;
                        }
                    }
                }
            }
        }
    }

    pub fn seal_alpha(&mut self) {
        let mut mr = 0.0f64;
        let mut mg = 0.0f64;
        let mut mb = 0.0f64;
        let mut n = 0usize;
        for k in 0..256 {
            let i = k * 4;
            if self.img[i + 3] >= 250 {
                n += 1;
                mr += self.img[i] as f64;
                mg += self.img[i + 1] as f64;
                mb += self.img[i + 2] as f64;
            }
        }
        let f = if n > 0 {
            let nf = n as f64;
            [mr / nf * 0.55, mg / nf * 0.55, mb / nf * 0.55]
        } else {
            [40.0, 36.0, 34.0]
        };
        for k in 0..256 {
            let i = k * 4;
            let a = (self.img[i + 3] as f64) / 255.0;
            if a >= 1.0 {
                continue;
            }
            for c in 0..3 {
                self.img[i + c] = u8_clamp((self.img[i + c] as f64) * a + f[c] * (1.0 - a));
            }
            self.img[i + 3] = 255;
        }
    }

    pub fn icon_vibrance(&mut self, sat: f32, con: f32) {
        let sat_f = sat as f64;
        let con_f = con as f64;
        let mut sprite = false;
        for k in 0..256 {
            if self.img[k * 4 + 3] < 40 {
                sprite = true;
                break;
            }
        }
        for k in 0..256 {
            let i = k * 4;
            if self.img[i + 3] < 40 {
                continue;
            }
            let r = self.img[i] as f64;
            let g = self.img[i + 1] as f64;
            let b = self.img[i + 2] as f64;
            let l = lum3(r, g, b);
            let s0 = (r.max(g).max(b) - r.min(g).min(b)) / 255.0;
            let kk = 1.0 + (sat_f - 1.0) * (1.2 - s0);
            let l2 = 128.0 + (l - 128.0) * con_f;
            self.img[i] = u8_clamp(clamp_f(l2 + (r - l) * kk));
            self.img[i + 1] = u8_clamp(clamp_f(l2 + (g - l) * kk));
            self.img[i + 2] = u8_clamp(clamp_f(l2 + (b - l) * kk));
        }
        if !sprite {
            return;
        }
        let is_a = |buf: &[u8; 1024], x: i32, y: i32| -> bool {
            x >= 0 && y >= 0 && x < 16 && y < 16 && buf[(((y << 4) | x) as usize) * 4 + 3] > 40
        };
        let mut edge = 0usize;
        let mut dark = 0usize;
        for y in 0..16i32 {
            for x in 0..16i32 {
                if !is_a(&self.img, x, y) {
                    continue;
                }
                if !is_a(&self.img, x - 1, y)
                    || !is_a(&self.img, x + 1, y)
                    || !is_a(&self.img, x, y - 1)
                    || !is_a(&self.img, x, y + 1)
                {
                    edge += 1;
                    let i = (((y << 4) | x) as usize) * 4;
                    if lum3(self.img[i] as f64, self.img[i + 1] as f64, self.img[i + 2] as f64) < 60.0 {
                        dark += 1;
                    }
                }
            }
        }
        let outlined = edge > 0 && (dark as f64) / (edge as f64) > 0.55;
        let min_l = if outlined { 60.0 } else { 0.0 };
        let mut src = [0u8; 1024];
        src.copy_from_slice(&self.img);
        let sa = |x: i32, y: i32| -> bool {
            if x < 0 || y < 0 || x >= 16 || y >= 16 {
                return false;
            }
            let i = (((y << 4) | x) as usize) * 4;
            src[i + 3] > 40 && lum3(src[i] as f64, src[i + 1] as f64, src[i + 2] as f64) >= min_l
        };
        for y in 0..16i32 {
            for x in 0..16i32 {
                if !sa(x, y) {
                    continue;
                }
                let i = (((y << 4) | x) as usize) * 4;
                let c = [src[i] as f64, src[i + 1] as f64, src[i + 2] as f64];
                if !sa(x - 1, y) || !sa(x, y - 1) {
                    let o = mix3(shade3(c, 1.18), WARM_TEX, 0.14);
                    self.img[i] = u8_clamp(clamp_f(o[0]));
                    self.img[i + 1] = u8_clamp(clamp_f(o[1]));
                    self.img[i + 2] = u8_clamp(clamp_f(o[2]));
                } else if !sa(x + 1, y) || !sa(x, y + 1) {
                    let o = mix3(shade3(c, 0.8), COOL_TEX, 0.1);
                    self.img[i] = u8_clamp(clamp_f(o[0]));
                    self.img[i + 1] = u8_clamp(clamp_f(o[1]));
                    self.img[i + 2] = u8_clamp(clamp_f(o[2]));
                }
            }
        }
        if !outlined {
            self.finish(0, 1);
        }
    }

    pub fn calm(&mut self, k: f32, wrap: u32, step: f32) {
        let kf = k as f64;
        let step_f = step as f64;
        let wrap_b = wrap != 0;
        let mut h_arr = [0.0f32; 256];
        let mut s_arr = [0.0f32; 256];
        let mut l_arr = [0.0f32; 256];
        let mut g_arr = [-1i8; 256]; // 0..9 or 10 (meaning 99)

        #[derive(Copy, Clone, Default)]
        struct Grp {
            n: usize,
            l: f64,
            s: f64,
            hx: f64,
            hy: f64,
            h: f64,
            lo: f64,
            hi: f64,
        }
        let mut grps = [Grp::default(); 11];
        for i in 0..256 {
            if self.img[i * 4 + 3] < 8 {
                continue;
            }
            let (h, s, l) = rgb2hsl(self.img[i * 4], self.img[i * 4 + 1], self.img[i * 4 + 2]);
            h_arr[i] = h as f32;
            s_arr[i] = s as f32;
            l_arr[i] = l as f32;
            let gb: usize = if s < 0.12 {
                10
            } else {
                ((js_round(h / 36.0) as i32).rem_euclid(10)) as usize
            };
            g_arr[i] = gb as i8;
            let a = &mut grps[gb];
            a.n += 1;
            a.l += l;
            a.s += s;
            let rad = h * PI / 180.0;
            a.hx += rad.cos() * s;
            a.hy += rad.sin() * s;
        }
        for a in &mut grps {
            if a.n > 0 {
                let nf = a.n as f64;
                a.l /= nf;
                a.s /= nf;
                a.h = a.hy.atan2(a.hx) * 180.0 / PI;
            }
        }
        let mut b_arr = [0.0f32; 256];
        const DIRS: [(i32, i32); 4] = [(1, 0), (-1, 0), (0, 1), (0, -1)];
        for y in 0..16i32 {
            for x in 0..16i32 {
                let i = (y * 16 + x) as usize;
                let gi = g_arr[i];
                if gi < 0 {
                    continue;
                }
                let mut t = (l_arr[i] as f64) * 2.0;
                let mut n = 2.0;
                for &(dx, dy) in &DIRS {
                    let mut nx = x + dx;
                    let mut ny = y + dy;
                    if wrap_b {
                        nx &= 15;
                        ny &= 15;
                    } else if nx < 0 || ny < 0 || nx > 15 || ny > 15 {
                        continue;
                    }
                    let j = (ny * 16 + nx) as usize;
                    if g_arr[j] != gi {
                        continue;
                    }
                    t += l_arr[j] as f64;
                    n += 1.0;
                }
                b_arr[i] = (t / n) as f32;
            }
        }
        let mut dev_buf = [0.0f64; 256];
        for gb in 0..11 {
            if grps[gb].n == 0 {
                continue;
            }
            let al = grps[gb].l;
            let mut m = 0usize;
            for i in 0..256 {
                if g_arr[i] == gb as i8 {
                    dev_buf[m] = (b_arr[i] as f64) - al;
                    m += 1;
                }
            }
            dev_buf[..m].sort_by(|p, q| p.total_cmp(q));
            let lo_idx = ((m as f64) * 0.02).floor() as usize;
            let hi_raw = ((m as f64) * 0.98).ceil() as isize - 1;
            grps[gb].lo = if lo_idx < m { dev_buf[lo_idx] } else { 0.0 };
            grps[gb].hi = if hi_raw >= 0 && (hi_raw as usize) < m {
                dev_buf[hi_raw as usize]
            } else {
                0.0
            };
        }
        for i in 0..256 {
            let gb = g_arr[i];
            if gb < 0 {
                continue;
            }
            let a = &grps[gb as usize];
            let dev = (b_arr[i] as f64) - a.l;
            let l = if a.n > 6 && (dev <= a.lo || dev >= a.hi) && dev.abs() > 0.1 {
                let sgn = if dev > 0.0 { 1.0 } else if dev < 0.0 { -1.0 } else { 0.0 };
                a.l + sgn * 0.12
            } else {
                let snapped = js_round(dev * kf / step_f) * step_f + if dev * kf > 0.0 { 0.025 } else { -0.025 };
                a.l + snapped.clamp(-0.075, 0.075)
            };
            let s2 = a.s + ((s_arr[i] as f64) - a.s) * 0.55;
            let hi = h_arr[i] as f64;
            let dh = (((hi - a.h + 540.0) % 360.0 + 360.0) % 360.0) - 180.0;
            let h_final = if gb == 10 { hi } else { a.h + dh * 0.5 };
            let c = hsl2rgb(h_final, s2, l);
            self.img[i * 4] = c[0];
            self.img[i * 4 + 1] = c[1];
            self.img[i * 4 + 2] = c[2];
        }
    }

    /// Pack tile decode (indices in pack_in[0..256], RGBA palette in pack_in[256..256+n_pal*4])
    /// + harmonise + optional plaster noise + calm(calm_k, wrap=true, step=0.05)
    pub fn harmonise_pack(&mut self, rng_in: u32, is_plaster: u32, calm_k: f32) -> u32 {
        let mut r = rng_in;
        for k in 0..256 {
            let pi = self.pack_in[k] as usize;
            let po = 256 + pi * 4;
            let o = k * 4;
            self.img[o] = self.pack_in[po];
            self.img[o + 1] = self.pack_in[po + 1];
            self.img[o + 2] = self.pack_in[po + 2];
            self.img[o + 3] = self.pack_in[po + 3];
        }
        // harmonise
        for k in 0..256 {
            let i = k * 4;
            if self.img[i + 3] < 8 {
                continue;
            }
            let mut c = [self.img[i] as f64, self.img[i + 1] as f64, self.img[i + 2] as f64];
            let l = (0.3 * c[0] + 0.59 * c[1] + 0.11 * c[2]) / 255.0;
            let g = l * 255.0;
            c[0] += (g - c[0]) * 0.1;
            c[1] += (g - c[1]) * 0.1;
            c[2] += (g - c[2]) * 0.1;
            if l < 0.4 {
                c = mix3(c, COOL_TEX, (0.4 - l) * 0.18);
            } else if l > 0.6 {
                c = mix3(c, WARM_TEX, (l - 0.6) * 0.15);
            }
            self.img[i] = u8_clamp(clamp_f(c[0]));
            self.img[i + 1] = u8_clamp(clamp_f(c[1]));
            self.img[i + 2] = u8_clamp(clamp_f(c[2]));
        }
        if is_plaster != 0 {
            let mut m = [0.0f64; 3];
            for k in 0..256 {
                for c in 0..3 {
                    m[c] += self.img[k * 4 + c] as f64;
                }
            }
            for c in 0..3 {
                m[c] /= 256.0;
            }
            let mut n = [0.0f32; 256];
            vnoise_fill(&mut r, 4, 4, &mut n);
            for k in 0..256 {
                let nv = n[k] as f64;
                let f = 0.985 + if nv > 0.62 { 0.03 } else if nv < 0.3 { -0.025 } else { 0.0 };
                let o = k * 4;
                self.img[o] = u8_clamp(clamp_f(m[0] * f));
                self.img[o + 1] = u8_clamp(clamp_f(m[1] * f));
                self.img[o + 2] = u8_clamp(clamp_f(m[2] * f));
            }
        }
        self.calm(calm_k, 1, 0.05);
        self.rng = r;
        r
    }

    /// 1:1 port of src/flora/paint.js barkRaw
    /// aux layout:
    ///   0..3: base_r, base_g, base_b
    ///   3..5: lo, hi
    ///   5: lichen
    ///   6: drift (0 disables)
    ///   7: shed (NaN / <0 means default: scaly ? 0 : 0.12)
    ///   8: has_inner (0/1)
    ///   9: has_inner_col (0/1), 10..13: inner_r/g/b
    ///   13: aspen (0/1), 14: lenticels (u32)
    ///   15: has_lichen_col (0/1), 16..19: lc_r/g/b
    ///   19: moss (0/1)
    /// style: 0=furrow, 1=plated, 2=scaly, 3=birch, 4=smooth
    pub fn bark_raw(&mut self, rng_in: u32, style: u32) -> u32 {
        let mut r = rng_in;
        let base = [self.aux[0] as f64, self.aux[1] as f64, self.aux[2] as f64];
        let lo = self.aux[3] as f64;
        let hi = self.aux[4] as f64;
        let lichen = self.aux[5] as f64;
        let drift = self.aux[6] as f64;
        let shed_in = self.aux[7] as f64;
        let has_inner = self.aux[8] != 0.0;
        let has_inner_col = self.aux[9] != 0.0;
        let aspen = self.aux[13] != 0.0;
        let lent = self.aux[14] as usize;
        let has_lc = self.aux[15] != 0.0;
        let moss = self.aux[19] != 0.0;

        // barkTones(base, 7, lo, hi)
        let cool = [26.0, 24.0, 36.0];
        let warm = [236.0, 214.0, 176.0];
        let mut tn = [[0u8; 4]; 7];
        for k in 0..7 {
            let t = (k as f64) / 6.0;
            let f = lo + (hi - lo) * t.powf(0.9);
            let mut c = shade3(base, f);
            if t < 0.5 {
                c = mix3(c, cool, (0.5 - t) * 0.35);
            } else {
                c = mix3(c, warm, (t - 0.5) * 0.12);
            }
            tn[k] = [
                u8_clamp(js_round(clamp_f(c[0]))),
                u8_clamp(js_round(clamp_f(c[1]))),
                u8_clamp(js_round(clamp_f(c[2]))),
                255,
            ];
        }

        let mut t_arr = [0.0f32; 256];
        let low = TorusNoise::new(&mut r, 4, 4);
        let mid = TorusNoise::new(&mut r, 8, 8);
        let fib = TorusNoise::new(&mut r, 16, 2);

        if style == 0 {
            // furrow
            let n = 3 + if mulberry_next(&mut r) < 0.55 { 1 } else { 0 };
            let mut strands = [[0.0f64; 6]; 4];
            for k in 0..n {
                let sgn = if (k & 1) != 0 { 1.0 } else { -1.0 };
                strands[k] = [
                    (k as f64) * 16.0 / (n as f64) + (mulberry_next(&mut r) - 0.5) * 2.2,
                    (0.55 + mulberry_next(&mut r) * 1.05) * sgn,
                    mulberry_next(&mut r) * 6.283,
                    0.15 + mulberry_next(&mut r) * 0.45,
                    mulberry_next(&mut r) * 6.283,
                    0.5 + mulberry_next(&mut r) * 0.55,
                ];
            }
            let m = (mulberry_next(&mut r) * 3.0) as usize;
            let mut checks = [(0i32, 0i32, 0i32); 3];
            for k in 0..m {
                checks[k] = (
                    (mulberry_next(&mut r) * 16.0) as i32,
                    (mulberry_next(&mut r) * 16.0) as i32,
                    2 + (mulberry_next(&mut r) * 3.0) as i32,
                );
            }
            for y in 0..16i32 {
                let yf = (y as f64) + 0.5;
                let mut fxs = [0.0f64; 4];
                for k in 0..n {
                    let s = &strands[k];
                    fxs[k] = s[0] + s[1] * (yf / 16.0 * 6.283 + s[2]).sin() + s[3] * (yf / 16.0 * 12.566 + s[4]).sin();
                }
                for x in 0..16i32 {
                    let xf = (x as f64) + 0.5;
                    let mut d = 9.0f64;
                    let mut side = 0i32;
                    let mut w = 0.6f64;
                    for k in 0..n {
                        let dx = xf - fxs[k];
                        let mut da = dx.abs();
                        while da >= 16.0 { da -= 16.0; }
                        let dd = da.min(16.0 - da);
                        if dd < d {
                            d = dd;
                            w = strands[k][5];
                            let mut wd = dx;
                            while wd < -8.0 { wd += 16.0; }
                            while wd >= 8.0 { wd -= 16.0; }
                            side = if wd > 0.0 { 1 } else { -1 };
                        }
                    }
                    let ridge = ((d - w) / 2.6).clamp(0.0, 1.0);
                    let mut tv = if d < w {
                        0.3
                    } else {
                        1.6 + ridge * 3.1
                            + if side > 0 && d < w + 1.2 { 0.9 } else { 0.0 }
                            - if side < 0 && d < w + 1.2 { 0.8 } else { 0.0 }
                    };
                    tv += (fib.sample_xy(x as usize, y as usize) - 0.5) * 1.4
                        + (mid.sample_xy(x as usize, y as usize) - 0.5) * 0.5
                        + (low.sample_xy(x as usize, y as usize) - 0.5) * 0.9;
                    t_arr[at(x, y)] = tv as f32;
                }
            }
            for k in 0..m {
                let (cx, cy, l) = checks[k];
                for q in 0..l {
                    let i = at(cx + q, cy);
                    if t_arr[i] > 2.0 {
                        t_arr[i] = 0.9;
                        let j = at(cx + q, cy - 1);
                        t_arr[j] = (t_arr[j] + 0.7).min(6.0);
                    }
                }
            }
        } else if style == 1 || style == 2 {
            // plated / scaly
            let scaly = style == 2;
            let n = if scaly {
                14 + (mulberry_next(&mut r) * 6.0) as usize
            } else {
                6 + (mulberry_next(&mut r) * 4.0) as usize
            };
            let ax = if scaly { 1.15 } else { 1.9 };
            let ay = if scaly { 0.85 } else { 0.42 };
            let shed_p = if shed_in >= 0.0 { shed_in } else if scaly { 0.0 } else { 0.12 };
            let mut p = [(0.0f64, 0.0f64, 0.0f64, false); 24];
            for k in 0..n {
                p[k] = (
                    mulberry_next(&mut r) * 16.0,
                    mulberry_next(&mut r) * 16.0,
                    (mulberry_next(&mut r) - 0.5) * 1.6,
                    mulberry_next(&mut r) < shed_p,
                );
            }
            for y in 0..16i32 {
                let yf = (y as f64) + 0.5;
                for x in 0..16i32 {
                    let xf = (x as f64) + 0.5;
                    let mut a = 99.0f64;
                    let mut b = 99.0f64;
                    let mut ia = 0usize;
                    let mut ox = 0.0f64;
                    let mut oy = 0.0f64;
                    for k in 0..n {
                        let mut dx = xf - p[k].0;
                        dx -= js_round(dx / 16.0) * 16.0;
                        let mut dy = yf - p[k].1;
                        dy -= js_round(dy / 16.0) * 16.0;
                        let dd = (dx * dx * ax + dy * dy * ay).sqrt();
                        if dd < a {
                            b = a;
                            a = dd;
                            ia = k;
                            ox = dx;
                            oy = dy;
                        } else if dd < b {
                            b = dd;
                        }
                    }
                    let e = b - a;
                    let pk = p[ia];
                    let tv = if if scaly { e < 0.6 && oy > -0.4 } else { e < 0.7 } {
                        if scaly { 0.9 } else { 0.15 }
                    } else {
                        let mut t = 3.2 + pk.2 + if scaly { (-ox - oy) * 0.5 } else { -oy * 0.22 - ox * 0.12 };
                        if e < 1.5 {
                            t += if scaly { -0.5 } else if oy < 0.0 { 1.0 } else { -0.7 };
                        }
                        if pk.3 {
                            t += 1.2;
                        }
                        t += (fib.sample_xy(x as usize, y as usize) - 0.5) * if scaly { 0.5 } else { 1.0 }
                            + (mid.sample_xy(x as usize, y as usize) - 0.5) * 0.4;
                        t
                    };
                    t_arr[at(x, y)] = tv as f32;
                }
            }
            if has_inner {
                for k in 0..256 {
                    if (t_arr[k] as f64) > 4.6 && low.sample_xy(k & 15, k >> 4) > 0.62 {
                        t_arr[k] = 7.0;
                    }
                }
            }
            if scaly && mulberry_next(&mut r) < 0.35 {
                let x = (mulberry_next(&mut r) * 16.0) as i32;
                let y = (mulberry_next(&mut r) * 16.0) as i32;
                t_arr[at(x, y)] = 8.0;
            }
        } else if style == 3 {
            // birch
            for y in 0..16i32 {
                for x in 0..16i32 {
                    t_arr[at(x, y)] = (4.7
                        + (low.sample_xy(x as usize, y as usize) - 0.5) * 1.8
                        + (fib.sample_xy(x as usize, y as usize) - 0.5) * 0.5) as f32;
                }
            }
            let nl = 4 + (mulberry_next(&mut r) * 6.0) as usize;
            for _ in 0..nl {
                let x0 = (mulberry_next(&mut r) * 16.0) as i32;
                let y0 = (mulberry_next(&mut r) * 16.0) as i32;
                let l = 2 + (mulberry_next(&mut r) * if aspen { 2.0 } else { 5.0 }) as i32;
                for q in 0..l {
                    t_arr[at(x0 + q, y0)] = if q == 0 || q == l - 1 { 2.2 } else { 1.2 };
                    let j = at(x0 + q, y0 + 1);
                    if t_arr[j] < 5.4 {
                        t_arr[j] = 5.4;
                    }
                }
            }
            let mc = 1 + (mulberry_next(&mut r) * 2.0) as usize;
            for _ in 0..mc {
                let x0 = (mulberry_next(&mut r) * 16.0) as i32;
                let y0 = (mulberry_next(&mut r) * 16.0) as i32;
                let l = 3 + (mulberry_next(&mut r) * 4.0) as i32;
                for q in 0..l {
                    t_arr[at(x0 + q, y0)] = 6.0;
                    t_arr[at(x0 + q, y0 + 1)] = 7.0;
                }
            }
            let me = if aspen {
                1 + (mulberry_next(&mut r) * 2.0) as usize
            } else if mulberry_next(&mut r) < 0.35 {
                1
            } else {
                0
            };
            for _ in 0..me {
                let cx = (mulberry_next(&mut r) * 16.0) as i32;
                let cy = (mulberry_next(&mut r) * 16.0) as i32;
                let hw = if aspen { 2 } else { 1 + (mulberry_next(&mut r) * 2.0) as i32 };
                let hh = if aspen { 1 } else { 2 + (mulberry_next(&mut r) * 2.0) as i32 };
                for dy in -hh..=hh {
                    let w = js_round(
                        (hw as f64) * (1.0 - (dy.abs() as f64) / ((hh + 1) as f64))
                            + if aspen && dy == 0 { 1.0 } else { 0.0 },
                    ) as i32;
                    for dx in -w..=w {
                        let v = if dx.abs() == w || dy.abs() == hh {
                            1.8
                        } else if dy == 0 || mulberry_next(&mut r) < 0.3 {
                            0.6
                        } else {
                            1.1
                        };
                        t_arr[at(cx + dx, cy + dy)] = v;
                    }
                }
            }
        } else {
            // smooth
            for y in 0..16i32 {
                for x in 0..16i32 {
                    t_arr[at(x, y)] = (3.5
                        + (low.sample_xy(x as usize, 0) - 0.5) * 1.2
                        + (fib.sample_xy(x as usize, y as usize) - 0.5) * 1.5
                        + (mid.sample_xy(x as usize, y as usize) - 0.5) * 0.3) as f32;
                }
            }
            let m = 3 + (mulberry_next(&mut r) * 2.0) as usize;
            for k in 0..m {
                let mut x = js_round((k as f64) * 16.0 / (m as f64) + mulberry_next(&mut r) * 3.0) as i32;
                let y0 = (mulberry_next(&mut r) * 16.0) as i32;
                let l = 7 + (mulberry_next(&mut r) * 9.0) as i32;
                for q in 0..l {
                    let end = q == 0 || q == l - 1;
                    if q % 4 == 3 && mulberry_next(&mut r) < 0.6 {
                        x += if mulberry_next(&mut r) < 0.5 { -1 } else { 1 };
                    }
                    t_arr[at(x, y0 + q)] = if end { 2.4 } else { 1.4 };
                    t_arr[at(x + 1, y0 + q)] += if end { 0.5 } else { 1.1 };
                }
            }
            let mw = 2 + (mulberry_next(&mut r) * 3.0) as usize;
            for _ in 0..mw {
                let x0 = (mulberry_next(&mut r) * 16.0) as i32;
                let y0 = (mulberry_next(&mut r) * 16.0) as i32;
                let l = 3 + (mulberry_next(&mut r) * 5.0) as i32;
                for q in 0..l {
                    t_arr[at(x0 + q, y0)] -= 0.7;
                    t_arr[at(x0 + q, y0 + 1)] += 0.35;
                }
            }
            for _ in 0..lent {
                let x0 = (mulberry_next(&mut r) * 16.0) as i32;
                let y0 = (mulberry_next(&mut r) * 16.0) as i32;
                let l = 2 + (mulberry_next(&mut r) * 3.0) as i32;
                for q in 0..l {
                    t_arr[at(x0 + q, y0)] = 1.3;
                }
            }
            if mulberry_next(&mut r) < 0.22 {
                let cx = (mulberry_next(&mut r) * 16.0) as i32;
                let cy = (mulberry_next(&mut r) * 16.0) as i32;
                for q in -3..=3i32 {
                    let dy = q.abs() >> 1;
                    t_arr[at(cx + q, cy + dy)] = 1.1;
                    t_arr[at(cx + q, cy + dy + 1)] += 0.5;
                }
            }
        }

        let inner: [u8; 4] = if has_inner_col {
            [
                u8_clamp(self.aux[10] as f64),
                u8_clamp(self.aux[11] as f64),
                u8_clamp(self.aux[12] as f64),
                255,
            ]
        } else {
            let m = mix3(
                [tn[4][0] as f64, tn[4][1] as f64, tn[4][2] as f64],
                [190.0, 110.0, 60.0],
                0.45,
            );
            [
                u8_clamp(js_round(m[0])),
                u8_clamp(js_round(m[1])),
                u8_clamp(js_round(m[2])),
                255,
            ]
        };
        let resin: [u8; 4] = [214, 160, 70, 255];

        for i in 0..256 {
            let t = t_arr[i] as f64;
            let c = if t == 7.0 {
                inner
            } else if t == 8.0 {
                resin
            } else {
                let k = t.clamp(0.0, 6.0);
                let k0 = k.floor() as usize;
                let f = k - (k0 as f64);
                if f < 0.5 || k0 == 6 { tn[k0] } else { tn[k0 + 1] }
            };
            let o = i * 4;
            self.img[o] = c[0];
            self.img[o + 1] = c[1];
            self.img[o + 2] = c[2];
            self.img[o + 3] = c[3];
        }

        if drift != 0.0 {
            let hn = TorusNoise::new(&mut r, 2, 2);
            let vn = TorusNoise::new(&mut r, 4, 4);
            let pale = ((tn[3][0] as f64) + (tn[3][1] as f64) + (tn[3][2] as f64)) / 3.0 > 150.0;
            let shift = (mulberry_next(&mut r) - 0.5) * 0.08;
            for y in 0..16i32 {
                for x in 0..16i32 {
                    let i = at(x, y) * 4;
                    let w = (hn.sample_xy(x as usize, y as usize) - 0.5) * 0.34 * drift + shift;
                    let v = 1.0 + (vn.sample_xy(x as usize, y as usize) - 0.5) * 0.2 * drift;
                    let hw = if pale { 0.0 } else { w };
                    self.img[i] = u8_clamp(clamp_f((self.img[i] as f64) * v * (1.0 + hw * 0.5)));
                    self.img[i + 1] = u8_clamp(clamp_f((self.img[i + 1] as f64) * v * (1.0 + hw * 0.12)));
                    self.img[i + 2] = u8_clamp(clamp_f((self.img[i + 2] as f64) * v * (1.0 - hw * 0.4)));
                }
            }
        }

        if lichen > 0.0 {
            let l_n = TorusNoise::new(&mut r, 4, 4);
            let m_n = TorusNoise::new(&mut r, 8, 8);
            let thr = 1.0 - 0.22 * lichen;
            let lc = if has_lc {
                [self.aux[16] as f64, self.aux[17] as f64, self.aux[18] as f64]
            } else {
                [124.0, 134.0, 112.0]
            };
            for y in 0..16i32 {
                for x in 0..16i32 {
                    let v = l_n.sample_xy(x as usize, y as usize) * 0.7 + m_n.sample_xy((x & 14) as usize, (y & 14) as usize) * 0.3;
                    let i = at(x, y);
                    let o = i * 4;
                    if v > thr && (t_arr[i] as f64) > 2.2 {
                        let mt = if (v - thr) < 0.04 { 0.55 } else { 0.25 };
                        let mm = mix3(lc, [self.img[o] as f64, self.img[o + 1] as f64, self.img[o + 2] as f64], mt);
                        self.img[o] = u8_clamp(js_round(mm[0]));
                        self.img[o + 1] = u8_clamp(js_round(mm[1]));
                        self.img[o + 2] = u8_clamp(js_round(mm[2]));
                        self.img[o + 3] = 255;
                    } else if moss && (t_arr[i] as f64) < 1.2 && v > thr - 0.12 {
                        let mc = if (y & 1) != 0 { [52u8, 74, 38, 255] } else { [62u8, 88, 44, 255] };
                        self.img[o] = mc[0];
                        self.img[o + 1] = mc[1];
                        self.img[o + 2] = mc[2];
                        self.img[o + 3] = 255;
                    }
                }
            }
        }
        self.rng = r;
        r
    }

    /// 1:1 port of src/flora/paint.js woodPlanks
    pub fn wood_planks(
        &mut self,
        rng_in: u32,
        base_r: f32,
        base_g: f32,
        base_b: f32,
        cap: f32,
        nails_on: u32,
        has_glow: u32,
        gr: u32,
        gg: u32,
        gb: u32,
    ) -> u32 {
        let mut r = rng_in;
        let mut b = [base_r as f64, base_g as f64, base_b as f64];
        let l0 = b[0] * 0.3 + b[1] * 0.59 + b[2] * 0.11;
        if l0 > cap as f64 {
            b = shade3(b, (cap as f64) / l0);
        }
        let sh = [28.0, 18.0, 36.0];
        let li = [240.0, 206.0, 150.0];
        let ff = [0.42, 0.62, 0.76, 0.88, 1.0, 1.12];
        let mut w_ramp = [[0u8; 4]; 6];
        for k in 0..6 {
            let mut c = shade3(b, ff[k]);
            if k < 3 {
                c = mix3(c, sh, ((3 - k) as f64) * 0.09);
            } else if k > 3 {
                c = mix3(c, li, ((k - 3) as f64) * 0.05);
            }
            let g = c[0] * 0.3 + c[1] * 0.59 + c[2] * 0.11;
            for j in 0..3 {
                c[j] = g + (c[j] - g) * 0.86;
            }
            w_ramp[k] = [
                u8_clamp(js_round(c[0])),
                u8_clamp(js_round(c[1])),
                u8_clamp(js_round(c[2])),
                255,
            ];
        }
        let mut t_arr = [0i8; 256];
        let mut nails = [(0i32, 0i32); 4];
        let mut n_nails = 0usize;
        for bd in 0..4i32 {
            let y0 = bd * 4;
            let bt: i8 = if mulberry_next(&mut r) < 0.25 {
                -1
            } else if mulberry_next(&mut r) < 0.2 {
                1
            } else {
                0
            };
            let jx = (mulberry_next(&mut r) * 16.0) as i32;
            let rows = [Noise1D::new(&mut r, 4), Noise1D::new(&mut r, 3), Noise1D::new(&mut r, 4)];
            let has_line = mulberry_next(&mut r) < 0.7;
            let (l_ry, l_x0, l_len) = if has_line {
                (
                    (mulberry_next(&mut r) * 3.0) as i32,
                    (mulberry_next(&mut r) * 16.0) as i32,
                    4 + (mulberry_next(&mut r) * 7.0) as i32,
                )
            } else {
                (0, 0, 0)
            };
            for ry in 0..3i32 {
                for x in 0..16i32 {
                    let gv = rows[ry as usize].sample((x + ry * 3) as f64);
                    let mut t: i8 = (if gv < 0.32 { 2 } else if gv < 0.68 { 3 } else { 4 }) + bt;
                    if ry == 0 {
                        t += 1;
                    }
                    if has_line && ry == l_ry && ((x - l_x0 + 16) & 15) < l_len {
                        t -= 1;
                    }
                    t_arr[((y0 + ry) * 16 + x) as usize] = t.clamp(1, 5);
                }
            }
            for x in 0..16i32 {
                t_arr[((y0 + 3) * 16 + x) as usize] = 0;
            }
            for ry in 0..3i32 {
                t_arr[((y0 + ry) * 16 + jx) as usize] = 0;
                let k = ((y0 + ry) * 16 + ((jx + 1) & 15)) as usize;
                t_arr[k] = (t_arr[k] + 1).min(5);
            }
            if nails_on != 0 && mulberry_next(&mut r) < 0.45 {
                let off = if mulberry_next(&mut r) < 0.5 { 2 } else { -2 };
                nails[n_nails] = ((jx + off) & 15, y0 + 1);
                n_nails += 1;
            }
            if mulberry_next(&mut r) < 0.35 {
                let sy = y0 + 1 + (mulberry_next(&mut r) * 2.0) as i32;
                let sx = (mulberry_next(&mut r) * 16.0) as i32;
                let sl = 3 + (mulberry_next(&mut r) * 4.0) as i32;
                for q in 0..sl {
                    let k = (sy * 16 + ((sx + q) & 15)) as usize;
                    if t_arr[k] > 0 {
                        t_arr[k] = 1;
                    }
                }
            }
        }
        if mulberry_next(&mut r) < 0.45 {
            let bd = (mulberry_next(&mut r) * 4.0) as i32;
            let x = (mulberry_next(&mut r) * 16.0) as i32;
            let y = bd * 4 + 1;
            const KNOT: [(i32, i32, i8); 8] = [
                (-1, 0, 2), (2, 0, 2), (0, -1, 2), (1, -1, 2), (0, 1, 2), (1, 1, 2), (0, 0, 1), (1, 0, 1),
            ];
            for &(dx, dy, t) in &KNOT {
                let yy = y + dy;
                if (yy & 3) != 3 {
                    t_arr[(((yy & 15) * 16) + ((x + dx) & 15)) as usize] = t;
                }
            }
        }
        for i in 0..256 {
            let c = w_ramp[t_arr[i] as usize];
            let o = i * 4;
            self.img[o] = c[0];
            self.img[o + 1] = c[1];
            self.img[o + 2] = c[2];
            self.img[o + 3] = 255;
        }
        let nail0 = [34u8, 30, 34, 255];
        let nail1 = [86.0, 82.0, 88.0];
        let nm = mix3([w_ramp[2][0] as f64, w_ramp[2][1] as f64, w_ramp[2][2] as f64], nail1, 0.5);
        let nail_l = [
            u8_clamp(js_round(nm[0])),
            u8_clamp(js_round(nm[1])),
            u8_clamp(js_round(nm[2])),
            255,
        ];
        for i in 0..n_nails {
            let (x, y) = nails[i];
            pxw_write_u8(&mut self.img, x, y, nail0);
            let yp = if y - 1 < 0 { 15 } else { y - 1 };
            let ti = t_arr[(((y + 15) & 15) * 16 + x) as usize].min(5) as usize;
            pxw_write_u8(&mut self.img, x, yp, w_ramp[ti]);
            pxw_write_u8(&mut self.img, x - 1, y, nail_l);
        }
        let g = Noise1D::new(&mut r, 3);
        let h = Noise1D::new(&mut r, 2);
        for y in 0..16i32 {
            let hv = h.sample(y as f64) * 0.4;
            for x in 0..16i32 {
                let v = g.sample(x as f64) * 0.6 + hv;
                if v < 0.3 {
                    let o = ((y * 16 + x) as usize) * 4;
                    self.img[o] = u8_clamp((self.img[o] as f64) * 0.86);
                    self.img[o + 1] = u8_clamp((self.img[o + 1] as f64) * 0.86);
                    self.img[o + 2] = u8_clamp((self.img[o + 2] as f64) * 0.9);
                }
            }
        }
        if has_glow != 0 {
            let gc = [gr as u8, gg as u8, gb as u8, 255];
            for _ in 0..3 {
                let x = (mulberry_next(&mut r) * 16.0) as i32;
                let y = ((mulberry_next(&mut r) * 4.0) as i32) * 4 + 1;
                pxw_write_u8(&mut self.img, x, y, gc);
            }
        }
        self.rng = r;
        r
    }

    /// 1:1 port of src/rugged.js age() post-processor
    /// aux: 0=dark, 1=dmg_mul, 2=cool, 3=sat (0=off), 4=grime, 5=crack, 6=pits, 7=moss
    pub fn rugged_age(&mut self, rng_in: u32, k: u32) -> u32 {
        let mut r = rng_in;
        let dark = self.aux[0] as f64;
        let dmg = DMG_TABLE[(k & 7) as usize] * (self.aux[1] as f64);
        let cool = self.aux[2] as f64;
        let sat = self.aux[3] as f64;
        let grime = self.aux[4] as f64;
        let crack = self.aux[5] as f64;
        let pits = self.aux[6] as f64;
        let moss = self.aux[7] as f64;

        for i in 0..256 {
            let p = i * 4;
            if self.img[p + 3] < 8 {
                continue;
            }
            let r0 = self.img[p] as f64;
            let g0 = self.img[p + 1] as f64;
            let b0 = self.img[p + 2] as f64;
            let lm = (r0 * 0.3 + g0 * 0.59 + b0 * 0.11) / 255.0;
            let f = dark * (0.88 + 0.24 * lm);
            let mut c = [r0 * f, g0 * f, b0 * f];
            if lm < 0.35 {
                c = mix3(c, COOL_RUG, (0.35 - lm) * cool);
            }
            if sat != 0.0 {
                let g = c[0] * 0.3 + c[1] * 0.59 + c[2] * 0.11;
                c[0] = g + (c[0] - g) * sat;
                c[1] = g + (c[1] - g) * sat;
                c[2] = g + (c[2] - g) * sat;
            }
            self.img[p] = u8_clamp(clamp_f(c[0]));
            self.img[p + 1] = u8_clamp(clamp_f(c[1]));
            self.img[p + 2] = u8_clamp(clamp_f(c[2]));
        }

        let put = |img: &mut [u8; 1024], x: i32, y: i32, c: [f64; 3]| {
            let p = at(x, y) * 4;
            if img[p + 3] < 8 {
                return;
            }
            img[p] = u8_clamp(clamp_f(c[0]));
            img[p + 1] = u8_clamp(clamp_f(c[1]));
            img[p + 2] = u8_clamp(clamp_f(c[2]));
        };
        let get = |img: &[u8; 1024], x: i32, y: i32| -> [f64; 3] {
            let p = at(x, y) * 4;
            [img[p] as f64, img[p + 1] as f64, img[p + 2] as f64]
        };

        if grime > 0.0 {
            let mut g_f = [0.0f32; 256];
            fbm_fill(&mut r, &[(2, 2, 0.6), (4, 4, 0.4)], &mut g_f);
            let gk = grime * (0.5 + dmg * 0.6);
            for i in 0..256 {
                let gv = g_f[i] as f64;
                let f = if gv < 0.28 {
                    1.0 - gk * 0.3
                } else if gv < 0.46 {
                    1.0 - gk * 0.12
                } else {
                    1.0
                };
                if f < 1.0 {
                    let p = i * 4;
                    self.img[p] = u8_clamp(clamp_f((self.img[p] as f64) * f));
                    self.img[p + 1] = u8_clamp(clamp_f((self.img[p + 1] as f64) * f));
                    self.img[p + 2] = u8_clamp(clamp_f((self.img[p + 2] as f64) * (f + (1.0 - f) * 0.3)));
                }
            }
        }

        let n_cr = js_round(crack * dmg * (1.0 + mulberry_next(&mut r) * 2.0)) as i32;
        for _ in 0..n_cr {
            let mut x = (mulberry_next(&mut r) * 16.0) as i32;
            let mut y = (mulberry_next(&mut r) * 16.0) as i32;
            let dx = if mulberry_next(&mut r) < 0.5 { 1 } else { -1 };
            let len = 3 + (mulberry_next(&mut r) * 5.0) as i32;
            for _ in 0..len {
                let c = get(&self.img, x, y);
                put(&mut self.img, x, y, shade3(c, 0.42));
                let l = get(&self.img, x + 1, y + 1);
                if lum3(l[0], l[1], l[2]) > lum3(c[0], c[1], c[2]) * 0.8 {
                    put(&mut self.img, x + 1, y + 1, shade3(l, 1.14));
                }
                if mulberry_next(&mut r) < 0.5 {
                    x += dx;
                } else {
                    y += 1;
                }
            }
        }

        let n_p = js_round(pits * (2.0 + dmg * 4.0)) as i32;
        for _ in 0..n_p {
            let x = (mulberry_next(&mut r) * 16.0) as i32;
            let y = (mulberry_next(&mut r) * 16.0) as i32;
            let c0 = get(&self.img, x, y);
            put(&mut self.img, x, y, shade3(c0, 0.55));
            let c1 = get(&self.img, x + 1, y + 1);
            put(&mut self.img, x + 1, y + 1, shade3(c1, 1.12));
        }

        if moss > 0.0 {
            let mut m_f = [0.0f32; 256];
            fbm_fill(&mut r, &[(4, 4, 0.6), (8, 8, 0.4)], &mut m_f);
            for y in 0..16i32 {
                for x in 0..16i32 {
                    let v = m_f[at(x, y)] as f64;
                    if v > 1.0 - moss * 0.4 {
                        let mi = if v > 1.0 - moss * 0.2 { 4 } else { 2 + (((x + y) & 1) as usize) };
                        let mc = MOSS_DEFAULT[mi];
                        put(&mut self.img, x, y, [mc[0] as f64, mc[1] as f64, mc[2] as f64]);
                    }
                }
            }
        }

        self.rng = r;
        r
    }

    /// 1:1 port of src/rugged.js masonry()
    /// ramp layout (each entry = 4 bytes RGBA):
    ///   pal: 0..pal_len
    ///   alts: pal_len .. pal_len + n_alts*pal_len (up to 4 alts)
    ///   mortar: 3 entries at mortar_off
    ///   cavity: 3 entries at cavity_off
    ///   mossPal: moss_len entries at moss_off
    ///   glowCols: glow_len entries at glow_off
    /// aux layout:
    ///   0: lay_type (0=brick, 1=cobble, 2=slab, 3=shingle)
    ///   1: bw, 2: jit, 3: split, 4: merge, 5: drift (0/1)
    ///   6: n_courses, 7..15: courses[0..n_courses]
    ///   15: cobble_n0, 16: cobble_n1, 17: cobble_minD, 18: cobble_gap
    ///   19: dmg_mul, 20: dmg_add
    ///   21: pal_len, 22: n_alts, 23: altP
    ///   24: mortar_off, 25: cavity_off, 26: moss_off, 27: moss_len
    ///   28: glow_off, 29: glow_len, 30: glow_n, 31: glow_where (0=mortar, 1=other)
    ///   32: n_tones, 33..41: tones[0..n_tones]
    ///   41: rough, 42: rim, 43: chip, 44: spall, 45: missing
    ///   46: crack, 47: pits, 48: salt, 49..52: salt_r/g/b
    ///   52: lichen, 53: moss, 54: soot, 55: grime
    pub fn rugged_masonry(&mut self, rng_in: u32, mr_seed: u32, k: u32) -> u32 {
        let mut r = rng_in;
        let mut mr = mr_seed;
        let lay_type = self.aux[0] as u32;
        let dmg = ((self.aux[19] as f64) * DMG_TABLE[(k & 7) as usize] + (self.aux[20] as f64)).min(1.2);
        let pal_len = self.aux[21] as usize;
        let n_alts = self.aux[22] as usize;
        let alt_p = self.aux[23] as f64;
        let mortar_off = (self.aux[24] as usize) * 4;
        let cavity_off = (self.aux[25] as usize) * 4;
        let moss_off = (self.aux[26] as usize) * 4;
        let moss_len = self.aux[27] as usize;
        let glow_off = (self.aux[28] as usize) * 4;
        let glow_len = self.aux[29] as usize;
        let glow_n = self.aux[30] as usize;
        let glow_where = self.aux[31] as u32;
        let n_tones = self.aux[32] as usize;
        let rough = self.aux[41] as f64;
        let rim = self.aux[42] as f64;
        let chip = self.aux[43] as f64;
        let spall = self.aux[44] as f64;
        let missing = self.aux[45] as f64;
        let crack = self.aux[46] as f64;
        let pits = self.aux[47] as f64;
        let salt = self.aux[48] as f64;
        let salt_col = [self.aux[49] as f64, self.aux[50] as f64, self.aux[51] as f64];
        let lichen = self.aux[52] as f64;
        let moss = self.aux[53] as f64;
        let soot = self.aux[54] as f64;
        let grime = self.aux[55] as f64;

        #[derive(Copy, Clone, Default)]
        struct Stone {
            x0: i32,
            y0: i32,
            w: i32,
            h: i32,
            cx: f64,
            cy: f64,
            edge: bool,
            t: f64,
            rp_idx: usize, // 0=pal, 1..=n_alts
            tilt: f64,
        }

        let mut id = [-1i16; 256];
        let mut stones = [Stone::default(); 64];
        let mut n_stones = 0usize;

        if lay_type == 1 {
            // cobbleLayout
            let n0 = self.aux[15] as i32;
            let n1 = self.aux[16] as i32;
            let n_want = (n0 + ((mulberry_next(&mut r) * ((n1 - n0 + 1) as f64)) as i32)) as usize;
            let min_d = self.aux[17] as f64;
            let gap_base = self.aux[18] as f64;
            let mut pts = [[0.0f64; 4]; 32];
            let mut pc = 0usize;
            for _ in 0..500 {
                if pc >= n_want || pc >= 32 {
                    break;
                }
                let p0 = mulberry_next(&mut r) * 16.0;
                let p1 = mulberry_next(&mut r) * 16.0;
                let p2 = 0.75 + mulberry_next(&mut r) * 0.6;
                let p3 = mulberry_next(&mut r) * 3.14;
                let mut ok = true;
                for j in 0..pc {
                    if td_torus(p0, p1, pts[j][0], pts[j][1]) < min_d {
                        ok = false;
                        break;
                    }
                }
                if ok {
                    pts[pc] = [p0, p1, 1.0 / p2, p3];
                    stones[pc] = Stone { cx: p0, cy: p1, ..Default::default() };
                    pc += 1;
                }
            }
            // hoist cos/sin per stone out of the 16x16 loop (256x fewer trig calls)
            let mut p_cs = [(0.0f64, 0.0f64); 32];
            for j in 0..pc {
                p_cs[j] = (pts[j][3].cos(), pts[j][3].sin());
            }
            n_stones = pc;
            for y in 0..16i32 {
                let yf = (y as f64) + 0.5;
                for x in 0..16i32 {
                    let xf = (x as f64) + 0.5;
                    let mut a = 99.0f64;
                    let mut b = 99.0f64;
                    let mut kk = 0usize;
                    for j in 0..pc {
                        let p = pts[j];
                        let mut dx = (xf - p[0]).abs();
                        let mut dy = (yf - p[1]).abs();
                        if 16.0 - dx < dx { dx = 16.0 - dx; }
                        if 16.0 - dy < dy { dy = 16.0 - dy; }
                        let (cs, sn) = p_cs[j];
                        let u = (dx * cs + dy * sn).abs();
                        let v = (-dx * sn + dy * cs).abs();
                        let d = ((dx * dx + dy * dy).sqrt() * 0.55 + u.max(v) * 0.45) * p[2];
                        if d < a {
                            b = a;
                            a = d;
                            kk = j;
                        } else if d < b {
                            b = d;
                        }
                    }
                    let gap = gap_base + if (x * 13 + y * 7 + (kk as i32) * 5) % 7 == 0 { 0.35 } else { 0.0 };
                    if b - a >= gap {
                        id[at(x, y)] = kk as i16;
                    }
                }
            }
        } else if lay_type == 2 {
            // slabLayout
            stones[0] = Stone { x0: 0, y0: 0, w: 15, h: 15, ..Default::default() };
            n_stones = 1;
            for y in 0..15i32 {
                for x in 0..15i32 {
                    id[at(x, y)] = 0;
                }
            }
        } else {
            // brickLayout / shingle
            let bw = self.aux[1] as i32;
            let jit = self.aux[2] as i32;
            let split_p = self.aux[3] as f64;
            let merge_p = self.aux[4] as f64;
            let drift = self.aux[5] != 0.0;
            let n_courses = self.aux[6] as usize;
            let mut y0 = 0i32;
            for c in 0..n_courses {
                let h = self.aux[7 + c] as i32;
                let dr_off = if drift { ((mulberry_next(&mut mr) * 3.0) as i32) - 1 } else { 0 };
                let phase = (((c as i32) % 2) * (bw >> 1) + dr_off + 16) % 16;
                let mut joints = [0i32; 32];
                let mut nj = 0usize;
                let mut x = phase;
                while x < phase + 16 {
                    let jv = (x + bw - 1) % 16;
                    if !joints[..nj].contains(&jv) {
                        joints[nj] = jv;
                        nj += 1;
                    }
                    x += bw;
                }
                joints[..nj].sort();
                let has15 = joints[..nj].contains(&15);
                let fix0 = if !has15 { joints[0] } else { 15 };
                let fix1 = if !has15 { joints[nj - 1] } else { 15 };
                let is_fixed = |v: i32| v == fix0 || v == fix1;

                let mut moved = [0i32; 32];
                let mut nm = nj;
                for i in 0..nj {
                    moved[i] = if is_fixed(joints[i]) {
                        joints[i]
                    } else {
                        joints[i] + (((mulberry_next(&mut r) * ((2 * jit + 1) as f64)) as i32) - jit)
                    };
                }
                if split_p != 0.0 && mulberry_next(&mut r) < split_p && bw >= 6 {
                    let kk = (mulberry_next(&mut r) * (nm as f64)) as usize;
                    if !(!has15 && kk == nm - 1) {
                        let a = moved[kk];
                        let b = moved[(kk + 1) % nm] + if kk + 1 == nm { 16 } else { 0 };
                        if b - a >= 7 {
                            moved[nm] = (a + 2 + ((mulberry_next(&mut r) * ((b - a - 4) as f64)) as i32)) % 16;
                            nm += 1;
                        }
                    }
                }
                let mut js = [0i32; 32];
                let mut njs = 0usize;
                for i in 0..nm {
                    let v = (moved[i] + 16) % 16;
                    if !js[..njs].contains(&v) {
                        js[njs] = v;
                        njs += 1;
                    }
                }
                js[..njs].sort();
                if merge_p != 0.0 && njs > 2 && mulberry_next(&mut r) < merge_p {
                    let kk = (mulberry_next(&mut r) * (njs as f64)) as usize;
                    if !is_fixed(js[kk]) {
                        for i in kk..(njs - 1) {
                            js[i] = js[i + 1];
                        }
                        njs -= 1;
                    }
                }
                if njs == 0 {
                    let sid = n_stones;
                    stones[sid] = Stone { x0: 0, y0, w: 16, h: h - 1, edge: true, ..Default::default() };
                    n_stones += 1;
                    for xx in 0..16i32 {
                        for yy in y0..(y0 + h - 1) {
                            id[at(xx, yy)] = sid as i16;
                        }
                    }
                } else {
                    for kk in 0..njs {
                        let a = js[kk] + 1;
                        let b = if kk + 1 < njs { js[kk + 1] } else { js[0] + 16 };
                        if b - a < 1 {
                            continue;
                        }
                        let edge = b > 16 && a < 32 && (a <= 15 && b - 1 >= 16);
                        let sid = n_stones;
                        stones[sid] = Stone { x0: a, y0, w: b - a, h: h - 1, edge, ..Default::default() };
                        n_stones += 1;
                        for xx in a..b {
                            for yy in y0..(y0 + h - 1) {
                                id[at(xx, yy)] = sid as i16;
                            }
                        }
                    }
                }
                y0 += h;
            }
        }

        // per stone tone, ramp, tilt
        for i in 0..n_stones {
            let rr = if stones[i].edge { &mut mr } else { &mut r };
            let ti = (mulberry_next(rr) * (n_tones as f64)) as usize;
            stones[i].t = (self.aux[33 + ti] as f64) + (mulberry_next(rr) - 0.5) * 0.04;
            stones[i].rp_idx = if n_alts > 0 && mulberry_next(rr) < alt_p {
                1 + ((mulberry_next(rr) * (n_alts as f64)) as usize)
            } else {
                0
            };
            stones[i].tilt = (mulberry_next(rr) - 0.5) * 0.12;
        }

        let cut = |id: &mut [i16; 256], x: i32, y: i32, v: i16| {
            let i = at(x, y);
            if id[i] >= 0 {
                id[i] = v;
            }
        };

        // ---- erosion ----
        if lay_type == 3 {
            for i in 0..n_stones {
                let s = stones[i];
                if s.w >= 3 {
                    let y1 = s.y0 + s.h - 1;
                    cut(&mut id, s.x0, y1, -1);
                    cut(&mut id, s.x0 + s.w - 1, y1, -1);
                }
            }
        }
        if lay_type != 1 {
            let pc = (chip * (0.15 + 0.35 * dmg)).min(0.55);
            for i in 0..n_stones {
                let s = stones[i];
                if s.w < 3 || s.h < 2 {
                    continue;
                }
                let x1 = s.x0 + s.w - 1;
                let y1 = s.y0 + s.h - 1;
                let corners = [(s.x0, s.y0, 1, 1), (x1, s.y0, -1, 1), (s.x0, y1, 1, -1), (x1, y1, -1, -1)];
                for &(cx, cy, sx, sy) in &corners {
                    if mulberry_next(&mut r) > pc {
                        continue;
                    }
                    cut(&mut id, cx, cy, -1);
                    if mulberry_next(&mut r) < 0.35 * dmg {
                        cut(&mut id, cx + sx, cy, -2);
                        cut(&mut id, cx, cy + sy, -2);
                        if mulberry_next(&mut r) < 0.5 {
                            cut(&mut id, cx + sx * 2, cy, -2);
                        }
                    }
                }
                if mulberry_next(&mut r) < 0.5 * dmg * chip {
                    let top = mulberry_next(&mut r) < 0.5;
                    let yy = if top { s.y0 } else { y1 };
                    let x = s.x0 + 1 + ((mulberry_next(&mut r) * ((s.w - 2).max(1) as f64)) as i32);
                    let len = 1 + ((mulberry_next(&mut r) * 3.0 * dmg) as i32);
                    for q in 0..len {
                        cut(&mut id, x + q, yy, -1);
                    }
                }
            }
        } else {
            let nc = (dmg * 4.0) as i32;
            const D4: [(i32, i32); 4] = [(1, 0), (-1, 0), (0, 1), (0, -1)];
            for _ in 0..nc {
                let x = (mulberry_next(&mut r) * 16.0) as i32;
                let y = (mulberry_next(&mut r) * 16.0) as i32;
                if id[at(x, y)] < 0 {
                    continue;
                }
                let mut nb = 0;
                for &(dx, dy) in &D4 {
                    if id[at(x + dx, y + dy)] < 0 {
                        nb += 1;
                    }
                }
                if nb >= 1 {
                    cut(&mut id, x, y, -1);
                }
            }
        }

        // spalls
        let n_spall = js_round(spall * dmg * 2.2 * (0.6 + mulberry_next(&mut r) * 0.8)) as i32;
        for _ in 0..n_spall {
            let x = (mulberry_next(&mut r) * 16.0) as i32;
            let y = (mulberry_next(&mut r) * 16.0) as i32;
            if id[at(x, y)] < 0 || id[at(x + 1, y)] < 0 || id[at(x, y + 1)] < 0 {
                continue;
            }
            cut(&mut id, x, y, -2);
            cut(&mut id, x + 1, y, -2);
            if mulberry_next(&mut r) < 0.6 { cut(&mut id, x + 2, y, -2); }
            if mulberry_next(&mut r) < 0.5 { cut(&mut id, x, y + 1, -2); }
            if mulberry_next(&mut r) < 0.3 { cut(&mut id, x + 1, y + 1, -2); }
        }

        // missing brick
        if missing > 0.0 && dmg >= 0.9 && lay_type == 0 && mulberry_next(&mut r) < 0.6 * missing {
            let mut cand = [0usize; 64];
            let mut nc = 0usize;
            for i in 0..n_stones {
                let s = stones[i];
                if !s.edge && s.w >= 3 && s.w <= 9 {
                    cand[nc] = i;
                    nc += 1;
                }
            }
            if nc > 0 {
                let si = cand[(mulberry_next(&mut r) * (nc as f64)) as usize];
                let s = stones[si];
                for xx in s.x0..(s.x0 + s.w) {
                    for yy in s.y0..(s.y0 + s.h) {
                        if mulberry_next(&mut r) < 0.92 || yy == s.y0 + s.h - 1 {
                            id[at(xx, yy)] = -2;
                        }
                    }
                }
            }
        }

        // ---- shading ----
        let mut n_f = [0.0f32; 256];
        let mut g_f = [0.0f32; 256];
        fbm_fill(&mut r, &[(4, 4, 0.6), (8, 8, 0.4)], &mut n_f);
        fbm_fill(&mut r, &[(2, 2, 0.6), (4, 4, 0.4)], &mut g_f);

        let ramp_entry = |ramp: &[u8; 512], off: usize, idx: usize| -> [f64; 3] {
            let o = off + idx * 4;
            [ramp[o] as f64, ramp[o + 1] as f64, ramp[o + 2] as f64]
        };

        for y in 0..16i32 {
            for x in 0..16i32 {
                let i = at(x, y);
                let v = id[i];
                let o = i * 4;
                let c: [f64; 3];
                if v >= 0 {
                    let s = stones[v as usize];
                    let nv = n_f[i] as f64;
                    let blot = if nv > 0.66 { 1.0 } else if nv < 0.33 { -1.0 } else { 0.0 };
                    let mut t = s.t + blot * rough * 0.5 + if lay_type == 1 { 0.0 } else { s.tilt };
                    if lay_type == 1 {
                        let mut dx = (x as f64) + 0.5 - s.cx;
                        dx -= js_round(dx / 16.0) * 16.0;
                        let mut dy = (y as f64) + 0.5 - s.cy;
                        dy -= js_round(dy / 16.0) * 16.0;
                        t += -(dx + dy) * 0.022;
                    }
                    let up = id[at(x, y - 1)] >= 0;
                    let lf = id[at(x - 1, y)] >= 0;
                    let dn = id[at(x, y + 1)] >= 0;
                    let rt = id[at(x + 1, y)] >= 0;
                    if lay_type == 3 && y == s.y0 {
                        t -= 0.2;
                    }
                    if !up && !lf {
                        t += 0.26 * rim;
                    } else if !up || !lf {
                        t += 0.17 * rim;
                    }
                    if !dn || !rt {
                        t -= (if !dn && !rt { 0.24 } else { 0.15 }) * rim;
                    } else if id[at(x + 1, y + 1)] < 0 {
                        t -= 0.08;
                    }
                    let roff = s.rp_idx * pal_len * 4;
                    let cu = pick_ramp(&self.ramp[roff..roff + pal_len * 4], pal_len, t);
                    c = [cu[0] as f64, cu[1] as f64, cu[2] as f64];
                } else {
                    let deep = v == -2;
                    let poff = if deep { cavity_off } else { mortar_off };
                    let s_up = id[at(x, y - 1)] >= 0 || id[at(x - 1, y)] >= 0 || id[at(x - 1, y - 1)] >= 0;
                    let s_dn = id[at(x, y + 1)] >= 0 || id[at(x + 1, y)] >= 0;
                    let mut col = ramp_entry(&self.ramp, poff, if s_up { 0 } else if s_dn { 2 } else { 1 });
                    if !deep && !s_up && ((x * 7 + y * 3) % 5 == 0) {
                        col = mix3(col, ramp_entry(&self.ramp, poff, 0), 0.5);
                    }
                    c = col;
                }
                self.img[o] = u8_clamp(c[0]);
                self.img[o + 1] = u8_clamp(c[1]);
                self.img[o + 2] = u8_clamp(c[2]);
                self.img[o + 3] = 255;
            }
        }

        let put_m = |img: &mut [u8; 1024], x: i32, y: i32, c: [f64; 3]| {
            let o = at(x, y) * 4;
            img[o] = u8_clamp(clamp_f(c[0]));
            img[o + 1] = u8_clamp(clamp_f(c[1]));
            img[o + 2] = u8_clamp(clamp_f(c[2]));
            img[o + 3] = 255;
        };
        let get_m = |img: &[u8; 1024], x: i32, y: i32| -> [f64; 3] {
            let o = at(x, y) * 4;
            [img[o] as f64, img[o + 1] as f64, img[o + 2] as f64]
        };

        // ---- weathering ----
        // cracks
        let n_cr = js_round(crack * dmg * (1.2 + mulberry_next(&mut r) * 1.6)) as i32;
        for _ in 0..n_cr {
            let mut x = (mulberry_next(&mut r) * 16.0) as i32;
            let mut y = (mulberry_next(&mut r) * 16.0) as i32;
            if id[at(x, y)] < 0 {
                continue;
            }
            let len = 4 + ((mulberry_next(&mut r) * 7.0 * (dmg + 0.3).min(1.0)) as i32);
            let dx = if mulberry_next(&mut r) < 0.5 { 1 } else { -1 };
            let s = stones[id[at(x, y)] as usize];
            let roff = s.rp_idx * pal_len * 4;
            let dark = shade3(ramp_entry(&self.ramp, roff, 0), 0.7);
            let lip_col = ramp_entry(&self.ramp, roff, pal_len - 2);
            for _ in 0..len {
                if id[at(x, y)] >= 0 {
                    put_m(&mut self.img, x, y, dark);
                    if id[at(x + 1, y + 1)] >= 0 {
                        let c = get_m(&self.img, x + 1, y + 1);
                        put_m(&mut self.img, x + 1, y + 1, mix3(c, lip_col, 0.45));
                    }
                } else if mulberry_next(&mut r) < 0.6 {
                    break;
                }
                if mulberry_next(&mut r) < 0.45 {
                    x += dx;
                } else {
                    y += 1;
                }
                if mulberry_next(&mut r) < 0.12 {
                    x -= dx;
                }
            }
        }

        // pits
        let n_p = js_round(pits * (2.0 + dmg * 4.0)) as i32;
        for _ in 0..n_p {
            let x = (mulberry_next(&mut r) * 16.0) as i32;
            let y = (mulberry_next(&mut r) * 16.0) as i32;
            if id[at(x, y)] < 0 || id[at(x + 1, y + 1)] < 0 {
                continue;
            }
            let s = stones[id[at(x, y)] as usize];
            let roff = s.rp_idx * pal_len * 4;
            let rp1 = ramp_entry(&self.ramp, roff, 1);
            let rp_hi = ramp_entry(&self.ramp, roff, pal_len - 2);
            put_m(&mut self.img, x, y, rp1);
            if mulberry_next(&mut r) < 0.4 && id[at(x + 1, y)] >= 0 {
                put_m(&mut self.img, x + 1, y, rp1);
            }
            let c = get_m(&self.img, x + 1, y + 1);
            put_m(&mut self.img, x + 1, y + 1, mix3(c, rp_hi, 0.5));
        }

        // salt bloom
        if salt > 0.0 {
            let mut s_f = [0.0f32; 256];
            fbm_fill(&mut r, &[(4, 4, 0.5), (8, 8, 0.5)], &mut s_f);
            let thr = 1.0 - salt * (0.45 + dmg * 0.3);
            for y in 0..16i32 {
                for x in 0..16i32 {
                    let i = at(x, y);
                    if (s_f[i] as f64) < thr {
                        continue;
                    }
                    let near_j = id[at(x, y - 1)] < 0 || id[at(x, y - 2)] < 0 || id[i] < 0;
                    if near_j {
                        let c = get_m(&self.img, x, y);
                        put_m(&mut self.img, x, y, mix3(c, salt_col, if id[i] < 0 { 0.35 } else { 0.28 }));
                    }
                }
            }
        }

        // lichen
        let n_li = js_round(lichen * (1.0 + mulberry_next(&mut r) * 2.5)) as i32;
        const LCELLS: [(i32, i32); 6] = [(0, 0), (1, 0), (0, 1), (1, 1), (-1, 0), (2, 1)];
        for _ in 0..n_li {
            let x = (mulberry_next(&mut r) * 16.0) as i32;
            let y = (mulberry_next(&mut r) * 16.0) as i32;
            if id[at(x, y)] < 0 {
                continue;
            }
            let col = LICHEN_RUG[(mulberry_next(&mut r) * 3.0) as usize];
            let cnt = (2 + (mulberry_next(&mut r) * 4.0) as usize).min(6);
            for &(dx, dy) in &LCELLS[..cnt] {
                if id[at(x + dx, y + dy)] >= 0 {
                    let c = get_m(&self.img, x + dx, y + dy);
                    put_m(&mut self.img, x + dx, y + dy, mix3(c, col[if ((dx + dy) & 1) != 0 { 0 } else { 1 }], 0.7));
                }
            }
        }

        // moss
        if moss > 0.0 {
            let mut m_f = [0.0f32; 256];
            fbm_fill(&mut r, &[(4, 4, 0.55), (8, 8, 0.45)], &mut m_f);
            let mut m = [0u8; 256];
            for y in 0..16i32 {
                for x in 0..16i32 {
                    let i = at(x, y);
                    let mut v = m_f[i] as f64;
                    if id[i] < 0 { v += 0.16; }
                    if id[at(x, y + 1)] < 0 { v += 0.08; }
                    if id[at(x, y - 1)] < 0 { v += 0.05; }
                    if v > 1.02 - moss * 0.62 {
                        m[i] = 1;
                    }
                }
            }
            for y in 0..16i32 {
                for x in 0..16i32 {
                    let i = at(x, y);
                    if m[i] == 0 {
                        continue;
                    }
                    let up = m[at(x, y - 1)] != 0;
                    let lf = m[at(x - 1, y)] != 0;
                    let dn = m[at(x, y + 1)] != 0;
                    let mut t: i32 = 2 + if (m_f[i] as f64) > 0.8 { 1 } else { 0 };
                    if !up || !lf { t += 1; }
                    if !dn { t -= 1; }
                    if id[i] < 0 { t -= 1; }
                    let ti = t.clamp(0, (moss_len as i32) - 1) as usize;
                    put_m(&mut self.img, x, y, ramp_entry(&self.ramp, moss_off, ti));
                    if !dn && m[at(x, y + 1)] == 0 {
                        let c = get_m(&self.img, x, y + 1);
                        put_m(&mut self.img, x, y + 1, shade3(c, 0.72));
                    }
                }
            }
            let n_st = js_round(moss * 3.0) as i32;
            for _ in 0..n_st {
                let x = (mulberry_next(&mut r) * 16.0) as i32;
                let mut y = (mulberry_next(&mut r) * 16.0) as i32;
                for _ in 0..6 {
                    if m[at(x, y)] != 0 {
                        break;
                    }
                    y -= 1;
                }
                if m[at(x, y)] == 0 {
                    continue;
                }
                let l = 1 + (mulberry_next(&mut r) * 3.0) as i32;
                for s in 1..=l {
                    let ti = (2 - s).max(0) as usize;
                    put_m(&mut self.img, x, y + s, ramp_entry(&self.ramp, moss_off, ti));
                }
            }
        }

        // soot
        let n_soot = js_round(soot * (0.5 + dmg * 2.2) * (0.5 + mulberry_next(&mut r))) as i32;
        for _ in 0..n_soot {
            let x = (mulberry_next(&mut r) * 16.0) as i32;
            let y0 = (mulberry_next(&mut r) * 16.0) as i32;
            let len = 4 + (mulberry_next(&mut r) * 9.0) as i32;
            let w = if mulberry_next(&mut r) < 0.35 { 2 } else { 1 };
            let f0 = 0.58 + mulberry_next(&mut r) * 0.14;
            for s in 0..len {
                for dx in 0..w {
                    let f = f0 + (1.0 - f0) * ((s as f64) / (len as f64)) + if dx != 0 { 0.1 } else { 0.0 };
                    if f >= 0.97 {
                        continue;
                    }
                    let c = get_m(&self.img, x + dx, y0 + s);
                    put_m(&mut self.img, x + dx, y0 + s, shade3(c, f));
                }
            }
        }

        // grime
        let gk = grime * (0.6 + dmg * 0.5);
        if gk > 0.0 {
            for i in 0..256 {
                let gv = g_f[i] as f64;
                let f = if gv < 0.3 {
                    1.0 - gk * 0.32
                } else if gv < 0.5 {
                    1.0 - gk * 0.14
                } else {
                    1.0
                };
                if f < 1.0 {
                    let o = i * 4;
                    self.img[o] = u8_clamp(clamp_f((self.img[o] as f64) * f));
                    self.img[o + 1] = u8_clamp(clamp_f((self.img[o + 1] as f64) * f));
                    self.img[o + 2] = u8_clamp(clamp_f((self.img[o + 2] as f64) * (f + (1.0 - f) * 0.25)));
                }
            }
        }

        // glow
        if glow_len > 0 && glow_n > 0 {
            let mut q = 0usize;
            for _ in 0..80 {
                if q >= glow_n {
                    break;
                }
                let x = (mulberry_next(&mut r) * 16.0) as i32;
                let y = (mulberry_next(&mut r) * 16.0) as i32;
                let v = id[at(x, y)];
                let skip = if glow_where == 0 { v >= 0 } else { v < 0 && v != -2 };
                if skip {
                    continue;
                }
                let ci = (mulberry_next(&mut r) * (glow_len as f64)) as usize;
                put_m(&mut self.img, x, y, ramp_entry(&self.ramp, glow_off, ci));
                q += 1;
                if mulberry_next(&mut r) < 0.4 {
                    put_m(&mut self.img, x + 1, y, ramp_entry(&self.ramp, glow_off, 0));
                }
            }
        }

        self.cells_id.copy_from_slice(&id);
        self.rng = r;
        r
    }

    /// 1:1 port of src/textures.js leafKit()
    /// ramp[0..20] = 5 RGBA colors of rp; ramp[20..32] = 3 RGBA colors of BLOSSOM[wood] if style==blossom
    /// style: 0=broad, 1=maple, 2=small, 3=needle, 4=scale, 5=frond, 6=blossom, 7=glow, 8=shard
    pub fn leaf_kit(&mut self, rng_in: u32, style: u32) -> u32 {
        let mut r = rng_in;
        let mut rp = [[0u8; 4]; 5];
        for i in 0..5 {
            rp[i] = [self.ramp[i * 4], self.ramp[i * 4 + 1], self.ramp[i * 4 + 2], self.ramp[i * 4 + 3]];
        }
        self.img.fill(0);

        let n_gaps = 1 + if mulberry_next(&mut r) < 0.6 { 1 } else { 0 };
        let mut gaps = [[0.0f64; 4]; 2];
        for k in 0..n_gaps {
            gaps[k] = [
                mulberry_next(&mut r) * 16.0,
                mulberry_next(&mut r) * 16.0,
                1.1 + mulberry_next(&mut r) * 1.0,
                mulberry_next(&mut r) * 6.283,
            ];
        }
        let mut open = [0u8; 256];
        for y in 0..16i32 {
            let yf = (y as f64) + 0.5;
            for x in 0..16i32 {
                let xf = (x as f64) + 0.5;
                for k in 0..n_gaps {
                    let g = gaps[k];
                    let mut dx = xf - g[0];
                    dx -= js_round(dx / 16.0) * 16.0;
                    let mut dy = yf - g[1];
                    dy -= js_round(dy / 16.0) * 16.0;
                    if (dx * dx + dy * dy).sqrt() < g[2] + 0.6 * (dy.atan2(dx) * 2.0 + g[3]).sin() {
                        open[at(x, y)] = 1;
                        break;
                    }
                }
            }
        }
        let mut filled = 0usize;
        let put = |img: &mut [u8; 1024], filled: &mut usize, x: i32, y: i32, c: [u8; 4]| {
            let i = at(x, y);
            if open[i] != 0 {
                return;
            }
            if img[i * 4 + 3] == 0 {
                *filled += 1;
            }
            let o = i * 4;
            img[o] = c[0];
            img[o + 1] = c[1];
            img[o + 2] = c[2];
            img[o + 3] = c[3];
        };

        let needle = style == 3 || style == 4;
        let frond = style == 5;

        if !needle && !frond {
            let small = style == 2;
            let nb = if small { 11usize } else { 8usize };
            let r0 = if small { 2.6 } else { 3.6 };
            let r1 = if small { 3.4 } else { 4.8 };
            let mut bl = [(0.0f64, 0.0f64, 0.0f64, 0.0f64, 0.0f64); 11];
            for k in 0..nb {
                bl[k] = (
                    mulberry_next(&mut r) * 16.0,
                    mulberry_next(&mut r) * 16.0,
                    r0 + mulberry_next(&mut r) * (r1 - r0),
                    mulberry_next(&mut r) * 6.283,
                    (4 + (mulberry_next(&mut r) * 3.0) as i32) as f64,
                );
            }
            bl[..nb].sort_by(|a, b| a.1.total_cmp(&b.1));
            let mut own = [-1i8; 256];
            let mut sh = [0.0f32; 256];
            for j in 0..nb {
                let (bx, by, br, ph, lobes) = bl[j];
                for y in 0..16i32 {
                    let mut dy = (y as f64) + 0.5 - by;
                    dy -= js_round(dy / 16.0) * 16.0;
                    for x in 0..16i32 {
                        let mut dx = (x as f64) + 0.5 - bx;
                        dx -= js_round(dx / 16.0) * 16.0;
                        let d = (dx * dx + dy * dy).sqrt();
                        let rr = br + 0.75 * (dy.atan2(dx) * lobes + ph).sin();
                        if d > rr {
                            continue;
                        }
                        let idx = at(x, y);
                        own[idx] = j as i8;
                        sh[idx] = ((-(dx * 0.62 + dy * 0.78) / rr) * 0.5 + 0.5 - if d / rr > 0.82 { 0.18 } else { 0.0 }) as f32;
                    }
                }
            }
            for y in 0..16i32 {
                for x in 0..16i32 {
                    let i = at(x, y);
                    let j = own[i];
                    if j < 0 {
                        continue;
                    }
                    let up = own[at(x, y - 1)];
                    let lf = own[at(x - 1, y)];
                    let under = (up >= 0 && up != j && up > j) || (lf >= 0 && lf != j && lf > j);
                    let mut t = sh[i] as f64;
                    if under {
                        t -= 0.35;
                    }
                    let k = if t > 0.8 { 4 } else if t > 0.58 { 3 } else if t > 0.36 { 2 } else if t > 0.16 { 1 } else { 0 };
                    put(&mut self.img, &mut filled, x, y, rp[k]);
                }
            }
            for j in 0..nb {
                let (bx, by, br, _, _) = bl[j];
                for _ in 0..2 {
                    let x = js_round(bx - br * 0.35 + (mulberry_next(&mut r) - 0.5) * 2.0) as i32;
                    let y = js_round(by - br * 0.45 + (mulberry_next(&mut r) - 0.5) * 1.5) as i32;
                    if self.img[at(x, y) * 4 + 3] != 0 {
                        put(&mut self.img, &mut filled, x, y, rp[4]);
                        if mulberry_next(&mut r) < 0.6 {
                            put(&mut self.img, &mut filled, x + 1, y, rp[3]);
                        }
                    }
                }
                for _ in 0..2 {
                    let x = js_round(bx + (mulberry_next(&mut r) - 0.3) * br) as i32;
                    let y = js_round(by + (mulberry_next(&mut r) - 0.2) * br * 0.8) as i32;
                    if self.img[at(x, y) * 4 + 3] != 0 {
                        put(&mut self.img, &mut filled, x, y, rp[1]);
                        put(&mut self.img, &mut filled, x + 1, y + 1, rp[0]);
                    }
                }
            }
        } else {
            let spray = |img: &mut [u8; 1024], filled: &mut usize, r: &mut u32, x0: i32, y0: i32, tone: [[u8; 4]; 4]| {
                let dx = if mulberry_next(r) < 0.5 { 1 } else { -1 };
                let len = 3 + (mulberry_next(r) * 3.0) as i32;
                for q in 0..len {
                    let x = x0 + q * dx;
                    let y = y0 + (q >> 1);
                    put(img, filled, x, y, tone[0]);
                    if style == 3 {
                        put(img, filled, x, y - 1, tone[if (q & 1) != 0 { 1 } else { 2 }]);
                        if q % 2 != 0 {
                            put(img, filled, x, y + 1, tone[1]);
                        }
                    } else {
                        put(img, filled, x + 1, y, tone[if (q & 1) != 0 { 1 } else { 2 }]);
                    }
                }
                if mulberry_next(r) < 0.4 {
                    put(img, filled, x0 + len * dx, y0 + (len >> 1), rp[4]);
                }
            };
            let frond_rib = |img: &mut [u8; 1024], filled: &mut usize, r: &mut u32, x0: i32, y0: i32, tone: [[u8; 4]; 4]| {
                let mut x = x0;
                let mut y = y0;
                let dx = if mulberry_next(r) < 0.5 { 1 } else { -1 };
                for q in 0..7i32 {
                    put(img, filled, x, y, tone[1]);
                    if q % 2 == 0 {
                        put(img, filled, x, y - 1, tone[2]);
                        put(img, filled, x, y + 1, tone[0]);
                    }
                    x += dx;
                    if q > 3 {
                        y += 1;
                    }
                }
            };
            let back = [rp[0], rp[0], rp[1], rp[1]];
            for _ in 0..400 {
                if (filled as f64) / 256.0 >= 0.38 {
                    break;
                }
                let x = (mulberry_next(&mut r) * 16.0) as i32;
                let y = (mulberry_next(&mut r) * 16.0) as i32;
                if needle {
                    spray(&mut self.img, &mut filled, &mut r, x, y, back);
                } else {
                    frond_rib(&mut self.img, &mut filled, &mut r, x, y, back);
                }
            }
            for _ in 0..100 {
                if (filled as f64) / 256.0 >= 0.72 {
                    break;
                }
                let cx = mulberry_next(&mut r) * 16.0;
                let cy = mulberry_next(&mut r) * 16.0;
                let n = 3 + (mulberry_next(&mut r) * 3.0) as usize;
                for _ in 0..n {
                    let a = mulberry_next(&mut r) * 6.283;
                    let d = mulberry_next(&mut r) * 2.4;
                    let x = js_round(cx + a.cos() * d) as i32;
                    let y = js_round(cy + a.sin() * d * 0.8) as i32;
                    let up = (y as f64) < cy - 0.4;
                    let down = (y as f64) > cy + 1.2;
                    let tone = if up {
                        [rp[2], rp[3], rp[4], rp[4]]
                    } else if down {
                        [rp[0], rp[1], rp[2], rp[2]]
                    } else {
                        [rp[1], rp[2], rp[3], rp[3]]
                    };
                    if needle {
                        spray(&mut self.img, &mut filled, &mut r, x, y, tone);
                    } else {
                        frond_rib(&mut self.img, &mut filled, &mut r, x, y, tone);
                    }
                }
                if !needle && mulberry_next(&mut r) < 0.6 {
                    put(&mut self.img, &mut filled, js_round(cx) as i32, js_round(cy - 2.0) as i32, rp[4]);
                }
            }
        }

        if style == 6 {
            // blossom
            let b0 = [self.ramp[20], self.ramp[21], self.ramp[22], self.ramp[23]];
            let b1 = [self.ramp[24], self.ramp[25], self.ramp[26], self.ramp[27]];
            let b2 = [self.ramp[28], self.ramp[29], self.ramp[30], self.ramp[31]];
            for _ in 0..5 {
                let x = (mulberry_next(&mut r) * 16.0) as i32;
                let y = (mulberry_next(&mut r) * 16.0) as i32;
                put(&mut self.img, &mut filled, x, y - 1, b1);
                put(&mut self.img, &mut filled, x - 1, y, b1);
                put(&mut self.img, &mut filled, x + 1, y, b0);
                put(&mut self.img, &mut filled, x, y + 1, b0);
                put(&mut self.img, &mut filled, x, y, b2);
            }
        }
        if style == 7 {
            // glow
            let g = mix3([rp[4][0] as f64, rp[4][1] as f64, rp[4][2] as f64], [255.0, 255.0, 255.0], 0.5);
            let gc = [u8_clamp(g[0]), u8_clamp(g[1]), u8_clamp(g[2]), 255];
            for _ in 0..6 {
                let x = (mulberry_next(&mut r) * 16.0) as i32;
                let y = (mulberry_next(&mut r) * 16.0) as i32;
                put(&mut self.img, &mut filled, x, y, gc);
            }
        }
        if style == 8 {
            // shard
            let tip = [230u8, 250, 255, 255];
            for _ in 0..5 {
                let x = (mulberry_next(&mut r) * 16.0) as i32;
                let y = (mulberry_next(&mut r) * 16.0) as i32;
                put(&mut self.img, &mut filled, x, y, tip);
                put(&mut self.img, &mut filled, x, y + 1, rp[3]);
                put(&mut self.img, &mut filled, x, y + 2, rp[2]);
            }
        }
        self.rng = r;
        r
    }

    // ---------- Phase 2 procedural painters (1:1 ports of flora/paint.js & textures.js) ----------

    /// 1:1 port of src/flora/paint.js barkRamp
    fn build_bark_ramp(base_r: f64, base_g: f64, base_b: f64) -> [[u8; 4]; 6] {
        let mut b = [base_r, base_g, base_b];
        let l0 = b[0] * 0.3 + b[1] * 0.59 + b[2] * 0.11;
        if l0 > 90.0 {
            b = shade3(b, 90.0 / l0);
        }
        let sh = [30.0, 20.0, 40.0];
        let li = [236.0, 200.0, 150.0];
        let ff = [0.44, 0.62, 0.76, 0.88, 0.99, 1.1];
        let mut out = [[0u8; 4]; 6];
        for k in 0..6 {
            let mut c = shade3(b, ff[k]);
            if k < 3 {
                c = mix3(c, sh, ((3 - k) as f64) * 0.07);
            } else if k > 3 {
                c = mix3(c, li, ((k - 3) as f64) * 0.05);
            }
            let l = (c[0] + c[1] + c[2]) / 3.0;
            for j in 0..3 {
                c[j] = clamp_f(l + (c[j] - l) * 1.1);
            }
            out[k] = [
                u8_clamp(js_round(c[0])),
                u8_clamp(js_round(c[1])),
                u8_clamp(js_round(c[2])),
                255,
            ];
        }
        out
    }

    /// 1:1 port of src/flora/paint.js woodRamp
    fn build_wood_ramp(base_r: f64, base_g: f64, base_b: f64, cap: f64) -> [[u8; 4]; 6] {
        let mut b = [base_r, base_g, base_b];
        let l0 = b[0] * 0.3 + b[1] * 0.59 + b[2] * 0.11;
        if l0 > cap {
            b = shade3(b, cap / l0);
        }
        let sh = [28.0, 18.0, 36.0];
        let li = [240.0, 206.0, 150.0];
        let ff = [0.42, 0.62, 0.76, 0.88, 1.0, 1.12];
        let mut out = [[0u8; 4]; 6];
        for k in 0..6 {
            let mut c = shade3(b, ff[k]);
            if k < 3 {
                c = mix3(c, sh, ((3 - k) as f64) * 0.09);
            } else if k > 3 {
                c = mix3(c, li, ((k - 3) as f64) * 0.05);
            }
            let g = c[0] * 0.3 + c[1] * 0.59 + c[2] * 0.11;
            for j in 0..3 {
                c[j] = g + (c[j] - g) * 0.86;
            }
            out[k] = [
                u8_clamp(js_round(c[0])),
                u8_clamp(js_round(c[1])),
                u8_clamp(js_round(c[2])),
                255,
            ];
        }
        out
    }

    /// 1:1 port of src/flora/paint.js barkPlates
    pub fn bark_plates(
        &mut self,
        rng_in: u32,
        br: f32,
        bg: f32,
        bb: f32,
        has_moss: u32,
        mr: f32,
        mg: f32,
        mb: f32,
    ) -> u32 {
        let mut r = rng_in;
        let b_ramp = Self::build_bark_ramp(br as f64, bg as f64, bb as f64);
        let col_tone = Noise1D::new(&mut r, 8);
        let sway = Noise1D::new(&mut r, 2);
        let sway_amp = 0.6 + mulberry_next(&mut r) * 0.6;
        let mut streak: [Noise1D; 16] = core::array::from_fn(|_| {
            let g = 2 + (mulberry_next(&mut r) * 3.0) as usize;
            Noise1D::new(&mut r, g)
        });
        let _ = &mut streak;
        let mut t_arr = [0i8; 256];
        for y in 0..16 {
            let off = js_round((sway.sample(y as f64) - 0.5) * 2.0 * sway_amp) as i32;
            for x in 0..16 {
                let cx = ((x as i32 - off + 16) & 15) as usize;
                let c = col_tone.sample(cx as f64);
                let s = streak[cx].sample(y as f64);
                let mut t: i8 = if c < 0.3 { 2 } else if c < 0.66 { 3 } else { 4 };
                if s > 0.74 {
                    t += 1;
                } else if s < 0.24 {
                    t -= 1;
                }
                t_arr[y * 16 + x] = t.clamp(1, 4);
            }
        }
        let nf = 2 + if mulberry_next(&mut r) < 0.55 { 1 } else { 0 };
        let mut used = [0i32; 3];
        let mut used_n = 0usize;
        for _ in 0..nf {
            let mut x = (mulberry_next(&mut r) * 16.0) as i32;
            for _ in 0..6 {
                let mut too_close = false;
                for j in 0..used_n {
                    let d = (used[j] - x).abs();
                    if d.min(16 - d) < 4 {
                        too_close = true;
                        break;
                    }
                }
                if !too_close {
                    break;
                }
                x = (mulberry_next(&mut r) * 16.0) as i32;
            }
            used[used_n] = x;
            used_n += 1;
            let y0 = (mulberry_next(&mut r) * 16.0) as i32;
            let len = 9 + (mulberry_next(&mut r) * 8.0) as i32;
            for s in 0..len {
                let y = (y0 + s) & 15;
                let end = s == 0 || s == len - 1;
                let idx = ((y as usize) * 16) + ((x & 15) as usize);
                t_arr[idx] = if end { 1 } else { 0 };
                if !end {
                    let li = ((y as usize) * 16) + (((x - 1) & 15) as usize);
                    let ri = ((y as usize) * 16) + (((x + 1) & 15) as usize);
                    t_arr[li] = (t_arr[li] - 1).max(1);
                    if t_arr[ri] < 4 && t_arr[ri] > 0 {
                        t_arr[ri] = (t_arr[ri] + 1).min(4);
                    }
                }
                if mulberry_next(&mut r) < 0.14 {
                    x += if mulberry_next(&mut r) < 0.5 { 1 } else { -1 };
                }
            }
        }
        if mulberry_next(&mut r) < 0.6 {
            let x0 = (mulberry_next(&mut r) * 16.0) as i32;
            let y = (mulberry_next(&mut r) * 16.0) as i32;
            let w = 2 + (mulberry_next(&mut r) * 2.0) as i32;
            for q in 0..w {
                let cx = ((x0 + q) & 15) as usize;
                let i = (y as usize) * 16 + cx;
                if t_arr[i] > 0 {
                    t_arr[i] = 1;
                }
                let j = (((y + 1) & 15) as usize) * 16 + cx;
                if t_arr[j] > 0 && t_arr[j] < 4 {
                    t_arr[j] += 1;
                }
            }
        }
        for i in 0..256 {
            let c = b_ramp[t_arr[i] as usize];
            let o = i * 4;
            self.img[o] = c[0];
            self.img[o + 1] = c[1];
            self.img[o + 2] = c[2];
            self.img[o + 3] = 255;
        }
        if has_moss != 0 {
            let moss = [mr as f64, mg as f64, mb as f64];
            let m0 = shade3(moss, 0.45);
            let m1 = shade3(moss, 0.58);
            let m2 = shade3(moss, 0.72);
            let mc = [
                [u8_clamp(m0[0]), u8_clamp(m0[1]), u8_clamp(m0[2]), 255],
                [u8_clamp(m1[0]), u8_clamp(m1[1]), u8_clamp(m1[2]), 255],
                [u8_clamp(m2[0]), u8_clamp(m2[1]), u8_clamp(m2[2]), 255],
            ];
            for _ in 0..2 {
                let x = used[(mulberry_next(&mut r) * (used_n as f64)) as usize];
                let y = (mulberry_next(&mut r) * 16.0) as i32;
                let h = 2 + (mulberry_next(&mut r) * 3.0) as i32;
                for s in 0..h {
                    pxw_write_u8(&mut self.img, x, y + s, mc[if s == 0 { 2 } else { 1 }]);
                    if mulberry_next(&mut r) < 0.5 {
                        pxw_write_u8(&mut self.img, x + 1, y + s, mc[0]);
                    }
                }
            }
        }
        self.rng = r;
        r
    }

    /// 1:1 port of src/flora/paint.js woodRings
    pub fn wood_rings(
        &mut self,
        rng_in: u32,
        rr: f32,
        rg: f32,
        rb: f32,
        br: f32,
        bg: f32,
        bb: f32,
        cap: f32,
    ) -> u32 {
        let mut r = rng_in;
        let r_ramp = Self::build_wood_ramp(rr as f64, rg as f64, rb as f64, cap as f64);
        let b_ramp = Self::build_bark_ramp(br as f64, bg as f64, bb as f64);
        let ph = mulberry_next(&mut r) * 6.283;
        let wob = 0.5 + mulberry_next(&mut r) * 0.6;
        let cx = 7.5 + (mulberry_next(&mut r) - 0.5);
        let cy = 7.5 + (mulberry_next(&mut r) - 0.5);
        for y in 0..16 {
            for x in 0..16 {
                let dx = (x as f64) - 7.5;
                let dy = (y as f64) - 7.5;
                let m = dx.abs().max(dy.abs());
                let c = if m > 6.6 {
                    let k = if x == 0 || y == 0 {
                        3
                    } else if (x * 5 + y * 3) % 3 == 0 {
                        1
                    } else {
                        2
                    };
                    b_ramp[k]
                } else if m > 5.6 {
                    r_ramp[4]
                } else {
                    let ex = (x as f64) - cx;
                    let ey = (y as f64) - cy;
                    let a = ey.atan2(ex);
                    let d = ex.abs().max(ey.abs()) * 0.4
                        + ex.hypot(ey) * 0.6
                        + (a * 3.0 + ph).sin() * wob * 0.35;
                    let mut t: i32 = if ((d * 0.9).floor() as i32) % 2 != 0 { 2 } else { 3 };
                    if d < 2.6 {
                        t -= 1;
                    }
                    if d < 0.9 {
                        t = 0;
                    }
                    r_ramp[t.max(0) as usize]
                };
                let o = (y * 16 + x) * 4;
                self.img[o] = c[0];
                self.img[o + 1] = c[1];
                self.img[o + 2] = c[2];
                self.img[o + 3] = 255;
            }
        }
        if mulberry_next(&mut r) < 0.75 {
            let a = mulberry_next(&mut r) * 6.283;
            let l = 2 + (mulberry_next(&mut r) * 2.0) as i32;
            for s in 3..(3 + l) {
                let px = js_round(cx + a.cos() * (s as f64)) as i32;
                let py = js_round(cy + a.sin() * (s as f64)) as i32;
                pxw_write_u8(&mut self.img, px, py, r_ramp[0]);
            }
        }
        self.rng = r;
        r
    }

    /// 1:1 port of src/flora/paint.js vineStrands (reads 4 ramp colors + optional 5th glow from self.ramp[0..20])
    pub fn vine_strands(&mut self, rng_in: u32, has_glow: u32) -> u32 {
        let mut r = rng_in;
        let c_stem = [self.ramp[0], self.ramp[1], self.ramp[2], self.ramp[3]];
        let c_d = [self.ramp[4], self.ramp[5], self.ramp[6], self.ramp[7]];
        let c_m = [self.ramp[8], self.ramp[9], self.ramp[10], self.ramp[11]];
        let c_l = [self.ramp[12], self.ramp[13], self.ramp[14], self.ramp[15]];
        let leaf0: [(i32, i32, [u8; 4]); 5] = [
            (1, -1, c_l), (0, 0, c_m), (1, 0, c_m), (2, 0, c_d), (1, 1, c_d),
        ];
        let leaf1: [(i32, i32, [u8; 4]); 4] = [
            (0, 0, c_m), (1, 0, c_l), (0, 1, c_d), (1, 1, c_m),
        ];
        let strand = |img: &mut [u8; 1024], r: &mut u32, x0: i32, y0: i32, len: i32, phase: i32| {
            let at_x = |y: i32| x0 + js_round((((y + phase) as f64) * PI / 8.0).sin() * 1.1) as i32;
            for y in y0..(y0 + len) {
                px_write_u8(img, at_x(y), y, c_stem);
            }
            let mut side: i32 = if mulberry_next(r) < 0.5 { 1 } else { -1 };
            let mut y = y0 + (mulberry_next(r) * 2.0) as i32;
            while y < y0 + len - 1 {
                let ax = at_x(y);
                if mulberry_next(r) < 0.65 {
                    for &(dx, dy, c) in &leaf0 {
                        px_write_u8(img, ax + side * (dx + 1), y + dy, c);
                    }
                } else {
                    for &(dx, dy, c) in &leaf1 {
                        px_write_u8(img, ax + side * (dx + 1), y + dy, c);
                    }
                }
                y += 2 + (mulberry_next(r) * 2.0) as i32;
                side = -side;
            }
            if len < 16 {
                px_write_u8(img, at_x(y0 + len), y0 + len, c_l);
                px_write_u8(img, at_x(y0 + len - 1) + 1, y0 + len - 1, c_m);
            }
        };
        let x1 = 3 + (mulberry_next(&mut r) * 2.0) as i32;
        let p1 = (mulberry_next(&mut r) * 16.0) as i32;
        strand(&mut self.img, &mut r, x1, 0, 16, p1);
        let x2 = 11 + (mulberry_next(&mut r) * 2.0) as i32;
        let p2 = (mulberry_next(&mut r) * 16.0) as i32;
        strand(&mut self.img, &mut r, x2, 0, 16, p2);
        let x3 = 7 + (mulberry_next(&mut r) * 2.0) as i32;
        let l3 = 6 + (mulberry_next(&mut r) * 7.0) as i32;
        let p3 = (mulberry_next(&mut r) * 16.0) as i32;
        strand(&mut self.img, &mut r, x3, 0, l3, p3);
        if has_glow != 0 {
            let glow = [self.ramp[16], self.ramp[17], self.ramp[18], self.ramp[19]];
            let mut n = 0usize;
            for _ in 0..60 {
                if n >= 4 {
                    break;
                }
                let x = (mulberry_next(&mut r) * 16.0) as i32;
                let y = (mulberry_next(&mut r) * 16.0) as i32;
                if self.img[((y as usize) * 16 + (x as usize)) * 4 + 3] != 0 {
                    px_write_u8(&mut self.img, x, y, glow);
                    n += 1;
                }
            }
        }
        self.rng = r;
        r
    }

    /// 1:1 port of src/textures.js dirtP (reads ramp of length n_ramp from self.ramp)
    pub fn dirt(&mut self, rng_in: u32, n_ramp: u32, pebbles: u32) -> u32 {
        let mut r = rng_in;
        let n = n_ramp as usize;
        fbm_fill(&mut r, &[(2, 2, 0.1), (4, 4, 0.3), (8, 8, 0.6)], &mut self.field);
        let mut t = [0.0f32; 256];
        for y in 0..16i32 {
            for x in 0..16i32 {
                let i = at(x, y);
                let h = self.field[i] as f64;
                let lh = h - (self.field[at(x - 1, y - 1)] as f64);
                t[i] = (0.46 + (h - 0.5) * 0.5 + lh * 0.55 + (mulberry_next(&mut r) - 0.5) * 0.3) as f32;
            }
        }
        let m = 5 + (mulberry_next(&mut r) * 3.0) as i32;
        for _ in 0..m {
            let x = (mulberry_next(&mut r) * 16.0) as i32;
            let y = (mulberry_next(&mut r) * 16.0) as i32;
            t[at(x, y)] += 0.3;
            t[at(x + 1, y)] -= 0.05;
            t[at(x, y + 1)] -= 0.05;
            t[at(x + 1, y + 1)] -= 0.3;
            t[at(x + 2, y + 1)] -= 0.12;
            t[at(x + 1, y + 2)] -= 0.12;
        }
        for i in 0..256 {
            let idx = ((t[i] as f64) * (n as f64)).floor() as i32;
            let k = idx.clamp(0, (n as i32) - 1) as usize;
            let ro = k * 4;
            let o = i * 4;
            self.img[o] = self.ramp[ro];
            self.img[o + 1] = self.ramp[ro + 1];
            self.img[o + 2] = self.ramp[ro + 2];
            self.img[o + 3] = self.ramp[ro + 3];
        }
        if mulberry_next(&mut r) < 0.34 {
            let mut x = (mulberry_next(&mut r) * 16.0) as i32;
            let mut y = (mulberry_next(&mut r) * 16.0) as i32;
            let dx = if mulberry_next(&mut r) < 0.5 { 1 } else { -1 };
            let len = 4 + (mulberry_next(&mut r) * 3.0) as i32;
            let r_n2 = [
                self.ramp[(n - 2) * 4] as f64,
                self.ramp[(n - 2) * 4 + 1] as f64,
                self.ramp[(n - 2) * 4 + 2] as f64,
            ];
            let r_0 = [self.ramp[0], self.ramp[1], self.ramp[2], self.ramp[3]];
            let rm = mix3(r_n2, [190.0, 160.0, 118.0], 0.35);
            let rc = [
                u8_clamp(js_round(rm[0])),
                u8_clamp(js_round(rm[1])),
                u8_clamp(js_round(rm[2])),
                255,
            ];
            for _ in 0..len {
                pxw_write_u8(&mut self.img, x, y, rc);
                pxw_write_u8(&mut self.img, x, y + 1, r_0);
                x += dx;
                if mulberry_next(&mut r) < 0.5 {
                    y += if mulberry_next(&mut r) < 0.5 { 1 } else { -1 };
                }
            }
        }
        if pebbles != 0 {
            let mp = 1 + (mulberry_next(&mut r) * 2.0) as i32;
            for _ in 0..mp {
                let x = (mulberry_next(&mut r) * 16.0) as i32;
                let y = (mulberry_next(&mut r) * 16.0) as i32;
                pxw_write_u8(&mut self.img, x, y, [0xb0, 0xa0, 0x8c, 255]);
                pxw_write_u8(&mut self.img, x + 1, y, [0x8a, 0x7a, 0x68, 255]);
                pxw_write_u8(&mut self.img, x, y + 1, [0x7a, 0x6a, 0x58, 255]);
                pxw_write_u8(&mut self.img, x + 1, y + 1, [0x3e, 0x30, 0x24, 255]);
            }
        }
        let grit = [
            self.ramp[(n - 1) * 4],
            self.ramp[(n - 1) * 4 + 1],
            self.ramp[(n - 1) * 4 + 2],
            self.ramp[(n - 1) * 4 + 3],
        ];
        for _ in 0..5 {
            let x = (mulberry_next(&mut r) * 16.0) as i32;
            let y = (mulberry_next(&mut r) * 16.0) as i32;
            pxw_write_u8(&mut self.img, x, y, grit);
        }
        self.rng = r;
        r
    }

    /// 1:1 port of src/textures.js ashlar
    pub fn ashlar(&mut self, rng_in: u32, n_ramp: u32) -> u32 {
        let mut r = rng_in;
        let n = n_ramp as usize;
        fbm_fill(&mut r, &[(4, 4, 0.6), (8, 8, 0.4)], &mut self.field);
        let r0 = [self.ramp[0], self.ramp[1], self.ramp[2], self.ramp[3]];
        let r1 = [self.ramp[4], self.ramp[5], self.ramp[6], self.ramp[7]];
        for y in 0..16i32 {
            for x in 0..16i32 {
                let m = x == 0 || y == 0 || x == 15 || y == 15;
                let d = x == 1 || y == 1;
                let tool = if (x * 3 + y * 5) % 11 == 0 { -0.12 } else { 0.0 };
                let c = if m {
                    if x == 15 || y == 15 { r0 } else { r1 }
                } else {
                    let t = if d { 0.72 } else { 0.4 + (self.field[at(x, y)] as f64) * 0.3 } + tool;
                    pick_ramp(&self.ramp, n, t)
                };
                let o = ((y as usize) * 16 + (x as usize)) * 4;
                self.img[o] = c[0];
                self.img[o + 1] = c[1];
                self.img[o + 2] = c[2];
                self.img[o + 3] = c[3];
            }
        }
        let r2 = [self.ramp[8], self.ramp[9], self.ramp[10], self.ramp[11]];
        for _ in 0..3 {
            let x = 1 + (mulberry_next(&mut r) * 14.0) as i32;
            px_write_u8(&mut self.img, x, 0, r2);
            px_write_u8(&mut self.img, 0, x, r2);
        }
        self.rng = r;
        r
    }

    /// 1:1 port of src/textures.js crack (operates in-place on self.img)
    pub fn crack(
        &mut self,
        rng_in: u32,
        n: u32,
        len: u32,
        dark_rgba: u32,
        has_lip: u32,
        lip_rgba: u32,
    ) -> u32 {
        let mut r = rng_in;
        let dr = (dark_rgba & 255) as u8;
        let dg = ((dark_rgba >> 8) & 255) as u8;
        let db = ((dark_rgba >> 16) & 255) as u8;
        let da = ((dark_rgba >> 24) & 255) as u8;
        let dark = [dr, dg, db, da];
        let lip = [
            (lip_rgba & 255) as u8,
            ((lip_rgba >> 8) & 255) as u8,
            ((lip_rgba >> 16) & 255) as u8,
            ((lip_rgba >> 24) & 255) as u8,
        ];
        let dsum = (dr as u32) + (dg as u32) + (db as u32) + 30;
        for _ in 0..n {
            let mut x = (mulberry_next(&mut r) * 16.0) as i32;
            let mut y = (mulberry_next(&mut r) * 16.0) as i32;
            let l = (len as i32) + (mulberry_next(&mut r) * 3.0) as i32;
            let dir_x = if mulberry_next(&mut r) < 0.5 { 1 } else { -1 };
            for _ in 0..l {
                let wx = x & 15;
                let wy = y & 15;
                pxw_write_u8(&mut self.img, wx, wy, dark);
                if has_lip != 0 {
                    let o = at(wx + 1, wy + 1) * 4;
                    let csum = (self.img[o] as u32) + (self.img[o + 1] as u32) + (self.img[o + 2] as u32);
                    if csum > dsum {
                        pxw_write_u8(&mut self.img, wx + 1, wy + 1, lip);
                    }
                }
                if mulberry_next(&mut r) < 0.55 {
                    x += dir_x;
                } else {
                    y += if mulberry_next(&mut r) < 0.7 { 1 } else { -1 };
                }
            }
        }
        self.rng = r;
        r
    }

    /// 1:1 port of src/textures.js leafUnder post-process (in-place on self.img)
    pub fn leaf_under(&mut self) {
        for q in 0..256 {
            let i = q * 4;
            if self.img[i + 3] < 8 {
                continue;
            }
            let c = mix3(
                shade3([self.img[i] as f64, self.img[i + 1] as f64, self.img[i + 2] as f64], 0.86),
                COOL_TEX,
                0.06,
            );
            self.img[i] = u8_clamp(clamp_f(c[0]));
            self.img[i + 1] = u8_clamp(clamp_f(c[1]));
            self.img[i + 2] = u8_clamp(clamp_f(c[2]));
        }
    }

    /// 1:1 port of src/textures.js oreClusters (operates in-place on self.img, reads 4 ramp colors from self.ramp[0..16])
    /// Stores placed (cx, cy) pairs into cells_pts[0..cnt*2] and returns cnt (rng stored in self.rng).
    pub fn ore_clusters(&mut self, rng_in: u32, n: u32, sz: u32, glint: u32, glossy: u32) -> u32 {
        const VEINS: [&[&str]; 10] = [
            &[".##", "###", "##."],
            &["##.", "###", ".##"],
            &["###", "##."],
            &[".#.", "###", "##."],
            &["##", "###", ".#"],
            &["#..", "###", ".##"],
            &[".##", "##."],
            &["##", "##"],
            &[".###", "###."],
            &["##.", ".##", ".#."],
        ];
        let mut r = rng_in;
        let rp = [
            [self.ramp[0], self.ramp[1], self.ramp[2], self.ramp[3]],
            [self.ramp[4], self.ramp[5], self.ramp[6], self.ramp[7]],
            [self.ramp[8], self.ramp[9], self.ramp[10], self.ramp[11]],
            [self.ramp[12], self.ramp[13], self.ramp[14], self.ramp[15]],
        ];
        let mut pts = [(0i32, 0i32); 32];
        let mut pn = 0usize;
        let want = (n as usize).min(32);
        for _ in 0..120 {
            if pn >= want {
                break;
            }
            let cx = (mulberry_next(&mut r) * 16.0) as i32;
            let cy = (mulberry_next(&mut r) * 16.0) as i32;
            let mut ok = true;
            for j in 0..pn {
                let dx = (pts[j].0 - cx).abs();
                let dy = (pts[j].1 - cy).abs();
                if dx.min(16 - dx) + dy.min(16 - dy) < 6 {
                    ok = false;
                    break;
                }
            }
            if ok {
                pts[pn] = (cx, cy);
                self.cells_pts[pn * 2] = cx as f32;
                self.cells_pts[pn * 2 + 1] = cy as f32;
                pn += 1;
            }
        }
        for p_idx in 0..pn {
            let (cx, cy) = pts[p_idx];
            let small = sz < 5;
            let si = if small {
                6 + (mulberry_next(&mut r) * 2.0) as usize
            } else {
                (mulberry_next(&mut r) * (VEINS.len() as f64)) as usize
            };
            let shape = VEINS[si];
            let fx = mulberry_next(&mut r) < 0.5;
            let fy = mulberry_next(&mut r) < 0.3;
            let mut mask = [false; 256];
            let mut list = [0usize; 16];
            let mut ln = 0usize;
            let sh_h = shape.len();
            let sh_w = shape[0].len();
            for (y, row) in shape.iter().enumerate() {
                for (x, ch) in row.bytes().enumerate() {
                    if ch == b'#' {
                        let rx = if fx { sh_w - 1 - x } else { x } as i32;
                        let ry = if fy { sh_h - 1 - y } else { y } as i32;
                        let idx = at(cx + rx, cy + ry);
                        if !mask[idx] {
                            mask[idx] = true;
                            list[ln] = idx;
                            ln += 1;
                        }
                    }
                }
            }
            // rim
            const RIM: [(i32, i32, f64); 5] = [
                (1, 0, 0.6), (0, 1, 0.6), (1, 1, 0.66), (-1, 0, 0.8), (0, -1, 0.8),
            ];
            for j in 0..ln {
                let k = list[j];
                let x = (k & 15) as i32;
                let y = (k >> 4) as i32;
                for &(dx, dy, f) in &RIM {
                    let ni = at(x + dx, y + dy);
                    if !mask[ni] {
                        let o = ni * 4;
                        let c = shade3([self.img[o] as f64, self.img[o + 1] as f64, self.img[o + 2] as f64], f);
                        self.img[o] = u8_clamp(c[0]);
                        self.img[o + 1] = u8_clamp(c[1]);
                        self.img[o + 2] = u8_clamp(c[2]);
                    }
                }
            }
            let mut has_first = false;
            let mut fx0 = 0i32;
            let mut fy0 = 0i32;
            for j in 0..ln {
                let k = list[j];
                let x = (k & 15) as i32;
                let y = (k >> 4) as i32;
                let lit = !mask[at(x - 1, y)] || !mask[at(x, y - 1)];
                let dk = !mask[at(x + 1, y)] || !mask[at(x, y + 1)];
                let col = if glossy != 0 {
                    if lit { rp[2] } else if dk { rp[0] } else { rp[1] }
                } else if lit && !dk {
                    rp[2]
                } else if dk && !lit {
                    rp[0]
                } else {
                    rp[1]
                };
                pxw_write_u8(&mut self.img, x, y, col);
                if lit && !dk && (!has_first || x + y < fx0 + fy0) {
                    has_first = true;
                    fx0 = x;
                    fy0 = y;
                }
            }
            if glint != 0 && has_first {
                pxw_write_u8(&mut self.img, fx0, fy0, rp[3]);
            }
        }
        self.rng = r;
        pn as u32
    }
}

// ---------- C ABI exports (zero-allocation global TexGen instance per wasm module) ----------
static mut TEXGEN: *mut TexGen = core::ptr::null_mut();

#[allow(static_mut_refs)]
#[inline(always)]
fn tg() -> &'static mut TexGen {
    unsafe {
        if TEXGEN.is_null() {
            TEXGEN = Box::into_raw(Box::new(TexGen::new()));
        }
        &mut *TEXGEN
    }
}

#[no_mangle] pub extern "C" fn tex_img_ptr() -> *mut u8 { tg().img.as_mut_ptr() }
#[no_mangle] pub extern "C" fn tex_field_ptr() -> *mut f32 { tg().field.as_mut_ptr() }
#[no_mangle] pub extern "C" fn tex_cells_id_ptr() -> *const i16 { tg().cells_id.as_ptr() }
#[no_mangle] pub extern "C" fn tex_cells_d1_ptr() -> *const f32 { tg().cells_d1.as_ptr() }
#[no_mangle] pub extern "C" fn tex_cells_d2_ptr() -> *const f32 { tg().cells_d2.as_ptr() }
#[no_mangle] pub extern "C" fn tex_cells_pts_ptr() -> *const f32 { tg().cells_pts.as_ptr() }
#[no_mangle] pub extern "C" fn tex_cells_tone_ptr() -> *const f32 { tg().cells_tone.as_ptr() }
#[no_mangle] pub extern "C" fn tex_ramp_ptr() -> *mut u8 { tg().ramp.as_mut_ptr() }
#[no_mangle] pub extern "C" fn tex_aux_ptr() -> *mut f64 { tg().aux.as_mut_ptr() }
#[no_mangle] pub extern "C" fn tex_pack_ptr() -> *mut u8 { tg().pack_in.as_mut_ptr() }
#[no_mangle] pub extern "C" fn tex_rng_state() -> u32 { tg().rng }

#[no_mangle] pub extern "C" fn tex_vnoise(rng: u32, gx: u32, gy: u32) -> u32 { tg().vnoise(rng, gx, gy) }
#[no_mangle] pub extern "C" fn tex_fbm(rng: u32, n_specs: u32) -> u32 { tg().fbm(rng, n_specs) }
#[no_mangle] pub extern "C" fn tex_cells(rng: u32, n: u32, min_d: f32) -> u32 { tg().cells(rng, n, min_d) }
#[no_mangle] pub extern "C" fn tex_relief(n_ramp: u32, k: f32, c: f32, o: f32) { tg().relief(n_ramp, k, c, o); }
#[no_mangle]
pub extern "C" fn tex_rock(
    rng: u32, n_ramp: u32, aniso: u32, n_cells: u32, cell_w: f32, k: f32, c: f32, o: f32, cracks: u32,
) -> u32 {
    tg().rock(rng, n_ramp, aniso, n_cells, cell_w, k, c, o, cracks)
}
#[no_mangle] pub extern "C" fn tex_finish(edge: u32, outline: u32) { tg().finish(edge, outline); }
#[no_mangle] pub extern "C" fn tex_seal_alpha() { tg().seal_alpha(); }
#[no_mangle] pub extern "C" fn tex_icon_vibrance(sat: f32, con: f32) { tg().icon_vibrance(sat, con); }
#[no_mangle] pub extern "C" fn tex_calm(k: f32, wrap: u32, step: f32) { tg().calm(k, wrap, step); }
#[no_mangle] pub extern "C" fn tex_harmonise_pack(rng: u32, is_plaster: u32, calm_k: f32) -> u32 { tg().harmonise_pack(rng, is_plaster, calm_k) }
#[no_mangle] pub extern "C" fn tex_bark_raw(rng: u32, style: u32) -> u32 { tg().bark_raw(rng, style) }
#[no_mangle]
pub extern "C" fn tex_wood_planks(
    rng: u32, br: f32, bg: f32, bb: f32, cap: f32, nails: u32, has_glow: u32, gr: u32, gg: u32, gb: u32,
) -> u32 {
    tg().wood_planks(rng, br, bg, bb, cap, nails, has_glow, gr, gg, gb)
}
#[no_mangle] pub extern "C" fn tex_rugged_age(rng: u32, k: u32) -> u32 { tg().rugged_age(rng, k) }
#[no_mangle] pub extern "C" fn tex_rugged_masonry(rng: u32, mr_seed: u32, k: u32) -> u32 { tg().rugged_masonry(rng, mr_seed, k) }
#[no_mangle] pub extern "C" fn tex_leaf_kit(rng: u32, style: u32) -> u32 { tg().leaf_kit(rng, style) }
#[no_mangle]
pub extern "C" fn tex_bark_plates(rng: u32, br: f32, bg: f32, bb: f32, has_moss: u32, mr: f32, mg: f32, mb: f32) -> u32 {
    tg().bark_plates(rng, br, bg, bb, has_moss, mr, mg, mb)
}
#[no_mangle]
pub extern "C" fn tex_wood_rings(rng: u32, rr: f32, rg: f32, rb: f32, br: f32, bg: f32, bb: f32, cap: f32) -> u32 {
    tg().wood_rings(rng, rr, rg, rb, br, bg, bb, cap)
}
#[no_mangle] pub extern "C" fn tex_vine_strands(rng: u32, has_glow: u32) -> u32 { tg().vine_strands(rng, has_glow) }
#[no_mangle] pub extern "C" fn tex_dirt(rng: u32, n_ramp: u32, pebbles: u32) -> u32 { tg().dirt(rng, n_ramp, pebbles) }
#[no_mangle] pub extern "C" fn tex_ashlar(rng: u32, n_ramp: u32) -> u32 { tg().ashlar(rng, n_ramp) }
#[no_mangle]
pub extern "C" fn tex_crack(rng: u32, n: u32, len: u32, dark_rgba: u32, has_lip: u32, lip_rgba: u32) -> u32 {
    tg().crack(rng, n, len, dark_rgba, has_lip, lip_rgba)
}
#[no_mangle] pub extern "C" fn tex_leaf_under() { tg().leaf_under(); }
#[no_mangle] pub extern "C" fn tex_ore_clusters(rng: u32, n: u32, sz: u32, glint: u32, glossy: u32) -> u32 { tg().ore_clusters(rng, n, sz, glint, glossy) }
