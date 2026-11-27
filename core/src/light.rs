//! Sky + RGB block light over a padded region (index x + z*RX + y*RX*RZ), same semantics and
//! results as src/light.js (flood fill is a max-plus fixed point, so the result is exact).

use crate::tables::*;

pub struct Region {
    pub rx: usize,
    pub rz: usize,
    pub ry: usize,
    pub ra: usize,
    pub rn: usize,
    pub m: usize,
    pub region: Vec<u16>,
    /// per cell shape index (src/shapes.js) for neighbour-dependent box shapes; 0 = the block's own boxes
    pub shape: Vec<u16>,
    pub top: Vec<u8>,
    pub sky: Vec<u8>,
    pub lr: Vec<u8>,
    pub lg: Vec<u8>,
    pub lb: Vec<u8>,
    /// neighbour-exists bits per cell: 1 -x, 2 +x, 4 -z, 8 +z, 16 -y, 32 +y
    border: Vec<u8>,
    buckets: [Vec<u32>; 16],
    seeds: Vec<u32>,
    cur: Vec<u8>,
}

#[inline(always)]
pub fn ix(id: u16) -> usize { (id as usize) & (N - 1) }

impl Region {
    pub fn new(rx: usize, rz: usize, ry: usize, m: usize) -> Self {
        let ra = rx * rz;
        let rn = ra * ry;
        let mut border = vec![0u8; rn];
        for y in 0..ry { for z in 0..rz { for x in 0..rx {
            let mut b = 0u8;
            if x > 0 { b |= 1; } if x + 1 < rx { b |= 2; }
            if z > 0 { b |= 4; } if z + 1 < rz { b |= 8; }
            if y > 0 { b |= 16; } if y + 1 < ry { b |= 32; }
            border[x + z * rx + y * ra] = b;
        }}}
        Region {
            rx, rz, ry, ra, rn, m,
            region: vec![0; rn], shape: vec![0; rn], top: vec![0; ra], sky: vec![0; rn], lr: vec![0; rn], lg: vec![0; rn], lb: vec![0; rn],
            border, buckets: Default::default(), seeds: Vec::with_capacity(4096), cur: vec![0; ra],
        }
    }
}

/// Spread light from the seeds in `buckets` (bucketed by level): levels only decrease along a
/// step, so processing 15 -> 2 settles every cell once. Same fixed point as light.js flood (max over
/// paths of level - 1 - filter per step). `fc` is the per-cell filter of this channel.
fn flood<F: Fn(usize) -> u8>(l: &mut [u8], fc: F, border: &[u8], buckets: &mut [Vec<u32>; 16], rx: usize, ra: usize) {
    for lv in (2..16usize).rev() {
        let mut k = 0;
        while k < buckets[lv].len() {
            let i = buckets[lv][k] as usize;
            k += 1;
            if l[i] as usize != lv { continue; }
            let b = border[i];
            let base = lv as i32 - 1;
            macro_rules! step {
                ($bit:expr, $j:expr) => {
                    if b & $bit != 0 {
                        let j = $j;
                        let nl = base - fc(j) as i32;    // fc = 15 (blocked) never passes: base <= 14
                        if nl > l[j] as i32 { l[j] = nl as u8; if nl >= 2 { buckets[nl as usize].push(j as u32); } }
                    }
                };
            }
            step!(1, i - 1);
            step!(2, i + 1);
            step!(4, i - rx);
            step!(8, i + rx);
            step!(16, i - ra);
            step!(32, i + ra);
        }
        buckets[lv].clear();
    }
    buckets[0].clear(); buckets[1].clear();
}

pub fn sky_light(r: &mut Region, t: &Tables) {
    let (rx, rz, ry, ra) = (r.rx, r.rz, r.ry, r.ra);
    let Region { region, top, sky, cur, buckets, border, .. } = r;
    let filt = t.t(FILT);
    cur.copy_from_slice(top);
    let mut y_lit: isize = -1;
    for y in (0..ry).rev() {
        let base = y * ra;
        let mut any = 0u8;
        let row = &region[base..base + ra];
        let out = &mut sky[base..base + ra];
        for c in 0..ra {
            let mut l = cur[c];
            if l != 0 {
                let f = filt[ix(row[c])];
                l = if f >= 15 { 0 } else { l.saturating_sub(f) };
                cur[c] = l;
                any |= l;
            }
            out[c] = l;
        }
        if any == 0 { sky[..base].fill(0); break; }
        y_lit = y as isize;
    }
    if y_lit < 0 { return; }
    for y in (y_lit as usize)..ry {
        for z in 0..rz {
            let mut i = z * rx + y * ra;
            for x in 0..rx {
                let l = sky[i];
                if l >= 2 {
                    let m = l - 1;
                    let pass = |j: usize| sky[j] < m && filt[ix(region[j])] < 15;
                    if (x > 0 && pass(i - 1)) || (x < rx - 1 && pass(i + 1)) || (z > 0 && pass(i - rx)) || (z < rz - 1 && pass(i + rx)) {
                        buckets[l as usize].push(i as u32);
                    }
                }
                i += 1;
            }
        }
    }
    let reg: &[u16] = region;
    flood(sky, |j| filt[ix(reg[j])], border, buckets, rx, ra);
}

/// returns false when the region holds no emitter (arrays are zeroed either way)
pub fn block_light(r: &mut Region, t: &Tables) -> bool {
    let (rx, ra) = (r.rx, r.ra);
    let Region { region, lr, lg, lb, buckets, seeds, border, .. } = r;
    lr.fill(0); lg.fill(0); lb.fill(0);
    let emit = t.t(EMIT);
    seeds.clear();
    for (i, &id) in region.iter().enumerate() { if emit[ix(id)] != 0 { seeds.push(i as u32); } }
    if seeds.is_empty() { return false; }
    for (l, e, f) in [(lr, t.t(ER), t.t(FR)), (lg, t.t(EG), t.t(FG)), (lb, t.t(EB), t.t(FB))] {
        let mut any = false;
        for &s in seeds.iter() {
            let i = s as usize;
            let ev = e[ix(region[i])];
            if ev != 0 { l[i] = ev; any = true; if ev >= 2 { buckets[(ev as usize).min(15)].push(s); } }
        }
        if any { let reg: &[u16] = region; flood(l, |j| f[ix(reg[j])], border, buckets, rx, ra); }
    }
    true
}

/// worker.js lightHash: FNV over the section (at region y sy..sy+16, x/z M..M+16) and its 1-block shell
pub fn light_hash(r: &Region, sy: usize) -> u32 {
    let mut h: u32 = 2166136261;
    let m = r.m;
    for y in (sy - 1)..(sy + 17) {
        for z in (m - 1)..(m + 17) {
            let mut i = m - 1 + z * r.rx + y * r.ra;
            for _ in 0..18 {
                let v = r.sky[i] as u32 | ((r.lr[i] as u32) << 4) | ((r.lg[i] as u32) << 8) | ((r.lb[i] as u32) << 12);
                h = (h ^ v).wrapping_mul(16777619);
                i += 1;
            }
        }
    }
    h
}
