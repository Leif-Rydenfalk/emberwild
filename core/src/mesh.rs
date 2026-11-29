//! Section mesher: a port of worker.js meshRegion (emitCube / emitBox / emitCross) producing the
//! same vertex stream world.js consumes (pos f32x3, uv f32x2, lt u8x4 = sky,r,g,b *17,
//! fx u8x2 = shade*ao*255, anim; quads of 4 vertices drawn with the shared quad index).
//! Optional greedy mode merges coplanar opaque full-cube faces whose four corners carry identical
//! light, AO, tile and anim; the opaque buffer then uses tile-local UVs (block units) plus a per-
//! vertex u16 tile id, so the shader can repeat the atlas tile with fract().

use crate::light::{ix, Region};
use crate::tables::*;

pub struct Buf {
    pub pos: Vec<f32>,
    pub uv: Vec<f32>,
    pub lt: Vec<u8>,
    pub fx: Vec<u8>,
    pub tile: Vec<u16>,
    /// greedy encoding: uv = tile-local block units, tile id per vertex
    pub local: bool,
}
impl Buf {
    fn new() -> Self {
        let n = 1 << 15;
        Buf { pos: Vec::with_capacity(n * 3), uv: Vec::with_capacity(n * 2), lt: Vec::with_capacity(n * 4), fx: Vec::with_capacity(n * 2), tile: Vec::new(), local: false }
    }
    fn clear(&mut self, local: bool) {
        self.pos.clear(); self.uv.clear(); self.lt.clear(); self.fx.clear(); self.tile.clear(); self.local = local;
    }
    pub fn verts(&self) -> usize { self.fx.len() / 2 }
    #[inline(always)]
    fn raw(&mut self, x: f64, y: f64, z: f64, u: f64, v: f64, lt: [u8; 4], sh: u8, an: u8) {
        self.pos.extend_from_slice(&[x as f32, y as f32, z as f32]);
        self.uv.extend_from_slice(&[u as f32, v as f32]);
        self.fx.extend_from_slice(&[sh, an]);
        self.lt.extend_from_slice(&lt);
    }
    #[inline(always)]
    fn vert(&mut self, x: f64, y: f64, z: f64, u: f64, v: f64, s: f64, r: f64, g: f64, b: f64, sh: f64, an: u8) {
        self.raw(x, y, z, u, v, [q17(s), q17(r), q17(g), q17(b)], (sh * 255.0 + 0.5) as u8, an);
    }
    /// atlas vertex from a tile and tile-local (fu, fv): the worker's inset formula, or local+tile in greedy encoding
    #[inline(always)]
    fn tvert(&mut self, x: f64, y: f64, z: f64, tile: u16, cols: f64, rows: f64, fu: f64, fv: f64, s: f64, r: f64, g: f64, b: f64, sh: f64, an: u8) {
        if self.local {
            self.vert(x, y, z, fu, fv, s, r, g, b, sh, an);
            self.tile.push(tile);
        } else {
            let tc = (tile as f64) % cols;
            let tr = (tile as f64 / cols).floor();
            self.vert(x, y, z, (tc + UVE + fu * UVK) / cols, 1.0 - (tr + 1.0 - UVE - fv * UVK) / rows, s, r, g, b, sh, an);
        }
    }
}
#[inline(always)]
fn q17(v: f64) -> u8 { (v * 17.0 + 0.5) as u8 }

const UVE: f64 = 0.0005;
const UVK: f64 = 1.0 - 2.0 * UVE;
const AO: [f64; 4] = [1.0, 0.78, 0.6, 0.45];
const SIGNS: [(i32, i32); 4] = [(-1, -1), (1, -1), (1, 1), (-1, 1)];

struct Face { n: [i32; 3], r: [i32; 3], u: [i32; 3], sh: f64, tile: usize }
// tile slot: 0 top, 1 bottom, 2 side, 3 front
const FACES: [Face; 6] = [
    Face { n: [1, 0, 0], r: [0, 0, -1], u: [0, 1, 0], sh: 0.62, tile: 2 },
    Face { n: [-1, 0, 0], r: [0, 0, 1], u: [0, 1, 0], sh: 0.62, tile: 2 },
    Face { n: [0, 1, 0], r: [1, 0, 0], u: [0, 0, -1], sh: 1.0, tile: 0 },
    Face { n: [0, -1, 0], r: [1, 0, 0], u: [0, 0, 1], sh: 0.5, tile: 1 },
    Face { n: [0, 0, 1], r: [1, 0, 0], u: [0, 1, 0], sh: 0.8, tile: 3 },
    Face { n: [0, 0, -1], r: [-1, 0, 0], u: [0, 1, 0], sh: 0.8, tile: 2 },
];

#[derive(Clone, Copy, Default)]
struct Corner { o1: isize, o2: isize, o3: isize, px: f64, py: f64, pz: f64, fu: f64, fv: f64 }

pub struct Mesher {
    pub bufs: [Buf; 3], // opaque, cutout, trans
    dn: [isize; 6],
    c: [[Corner; 4]; 6],
    rx: usize,
    ra: usize,
    // greedy masks: per face, per slice, 16x16 keys (0 = empty)
    mask: Vec<u64>,
    pub quads_in: u32,   // opaque quads before merging (greedy mode)
    y0: i32,
    pub tile_only: bool,
    /// flat light: every cube face takes the light of the cell in front of it (stepped, pixel-art
    /// look); with greedy, faces then merge whenever tile, anim and AO agree
    pub flat: bool,
}

#[inline(always)]
fn add(i: usize, o: isize) -> usize { (i as isize + o) as usize }

impl Mesher {
    pub fn new(rx: usize, ra: usize) -> Self {
        let off = |v: [i32; 3]| v[0] as isize + v[2] as isize * rx as isize + v[1] as isize * ra as isize;
        let mut dn = [0isize; 6];
        let mut c = [[Corner::default(); 4]; 6];
        for (f, fc) in FACES.iter().enumerate() {
            dn[f] = off(fc.n);
            for (k, &(sr, su)) in SIGNS.iter().enumerate() {
                let o1 = off(fc.r) * sr as isize;
                let o2 = off(fc.u) * su as isize;
                let p = |a: usize| 0.5 + 0.5 * (fc.n[a] + fc.r[a] * sr + fc.u[a] * su) as f64;
                c[f][k] = Corner { o1, o2, o3: o1 + o2, px: p(0), py: p(1), pz: p(2), fu: if sr < 0 { 0.0 } else { 1.0 }, fv: if su < 0 { 0.0 } else { 1.0 } };
            }
        }
        Mesher { bufs: [Buf::new(), Buf::new(), Buf::new()], dn, c, rx, ra, mask: vec![0; 6 * 16 * 256], quads_in: 0, y0: 0, tile_only: false, flat: false }
    }

    /// smooth light + AO at a face corner; ni = region index of the cell in front of the face.
    /// Values are rounded to f32 like the worker's Float32Array scratch.
    #[inline(always)]
    fn corner(r: &Region, opq: &[u8], ni: usize, c: &Corner) -> [f32; 5] {
        let reg = &r.region;
        let j1 = add(ni, c.o1);
        let j2 = add(ni, c.o2);
        let p1 = opq[ix(reg[j1])] as u32;
        let p2 = opq[ix(reg[j2])] as u32;
        let j3 = add(ni, c.o3);
        let p3 = if p1 != 0 && p2 != 0 { 1 } else { opq[ix(reg[j3])] as u32 };
        let (mut s, mut rr, mut g, mut b, mut n) = (r.sky[ni] as u32, r.lr[ni] as u32, r.lg[ni] as u32, r.lb[ni] as u32, 1u32);
        if p1 == 0 { s += r.sky[j1] as u32; rr += r.lr[j1] as u32; g += r.lg[j1] as u32; b += r.lb[j1] as u32; n += 1; }
        if p2 == 0 { s += r.sky[j2] as u32; rr += r.lr[j2] as u32; g += r.lg[j2] as u32; b += r.lb[j2] as u32; n += 1; }
        if p3 == 0 { s += r.sky[j3] as u32; rr += r.lr[j3] as u32; g += r.lg[j3] as u32; b += r.lb[j3] as u32; n += 1; }
        let nf = n as f64;
        let ao = AO[if p1 != 0 && p2 != 0 { 3 } else { (p1 + p2 + p3) as usize }];
        [(s as f64 / nf) as f32, (rr as f64 / nf) as f32, (g as f64 / nf) as f32, (b as f64 / nf) as f32, ao as f32]
    }

    #[allow(clippy::too_many_arguments)]
    #[inline(always)]
    fn exposed(&self, r: &Region, opq: &[u8], leaf: &[u8], i: usize) -> bool {
        for f in 0..6 { let n = r.region[add(i, self.dn[f])]; if n == 0 || (opq[ix(n)] == 0 && leaf[ix(n)] == 0) { return true; } }
        false
    }
    fn emit_cube(&mut self, r: &Region, t: &Tables, bi: usize, x: i32, y: i32, z: i32, ri: usize, id: usize, anim: u8, greedy: bool) {
        let opq = t.t(OPQ);
        let leaf = t.t(LEAF);
        let (er, eg, eb) = (t.t(ER)[id] as f64, t.t(EG)[id] as f64, t.t(EB)[id] as f64);
        for f in 0..6 {
            let fc = &FACES[f];
            let ni = add(ri, self.dn[f]);
            let nb = r.region[ni];
            if opq[ix(nb)] != 0 { continue; }
            if nb as usize == id {
                // fancy leaves: faces between two leaf cells are drawn when either cell touches open
                // air (inner faces up to ~2 blocks into a canopy show through the gaps), else culled
                // one double-sided quad per leaf pair: only the +x/+y/+z face of the pair is emitted
                if leaf[id] == 0 || f & 1 == 1 || !(self.exposed(r, opq, leaf, ri) || self.exposed(r, opq, leaf, ni)) { continue; }
            }
            let tile = t.tiles[id * 6 + f];
            let rot = face_rot(t, id, f);
            let mut q = [[0f32; 5]; 4];
            for k in 0..4 { q[k] = Self::corner(r, opq, ni, &self.c[f][k]); }
            if self.flat {
                let (s, lr, lg, lb) = (r.sky[ni] as f32, r.lr[ni] as f32, r.lg[ni] as f32, r.lb[ni] as f32);
                for k in 0..4 { q[k][0] = s; q[k][1] = lr; q[k][2] = lg; q[k][3] = lb; }
            }
            let flip = (q[0][4] as f64 + q[2][4] as f64) < (q[1][4] as f64 + q[3][4] as f64);
            if greedy && rot == 0 {
                self.quads_in += 1;
                // per-corner quantised attributes; merge only when all four corners agree
                let at = |k: usize| -> u64 {
                    let qk = &q[k];
                    let lt = [q17(qk[0] as f64), q17(mx(qk[1] as f64, er)), q17(mx(qk[2] as f64, eg)), q17(mx(qk[3] as f64, eb))];
                    let sh = (fc.sh * qk[4] as f64 * 255.0 + 0.5) as u8;
                    u32::from_le_bytes(lt) as u64 | (sh as u64) << 32
                };
                let a0 = at(0);
                // tile_only: stats mode estimating merges if light came from a per-section light volume (wrong light!)
                if self.tile_only || (a0 == at(1) && a0 == at(2) && a0 == at(3)) {
                    let a0 = if self.tile_only { bi as u64 } else { a0 };   // tile_only: buffer index in the low bits
                    let key = 1u64 << 63 | a0 | (anim as u64) << 40 | (tile as u64) << 48;
                    let (sl, a, b) = plane(f, x, y - self.y0, z);
                    self.mask[(f * 16 + sl) * 256 + b * 16 + a] = key;
                    continue;
                }
            }
            let cols = t.cols;
            let buf = &mut self.bufs[bi];
            for kk in 0..4 {
                let k = if flip { (kk + 1) & 3 } else { kk };
                let cc = &self.c[f][k];
                let qk = &q[k];
                let (fu, fv) = rotuv(cc.fu, cc.fv, rot);
                buf.tvert(x as f64 + cc.px, y as f64 + cc.py, z as f64 + cc.pz, tile, cols, t.rows, fu, fv,
                    qk[0] as f64, mx(qk[1] as f64, er), mx(qk[2] as f64, eg), mx(qk[3] as f64, eb), fc.sh * qk[4] as f64, anim);
            }
        }
    }

    #[allow(clippy::too_many_arguments)]
    fn emit_box(&mut self, r: &Region, t: &Tables, bi: usize, x: i32, y: i32, z: i32, ri: usize, bx: &[u8], id: usize, anim: u8, liquid_top: Option<f64>) {
        let lo = [bx[0] as f64 / 16.0, bx[1] as f64 / 16.0, bx[2] as f64 / 16.0];
        let mut hi = [bx[3] as f64 / 16.0, bx[4] as f64 / 16.0, bx[5] as f64 / 16.0];
        if let Some(lt) = liquid_top { hi[1] = lt; }
        let ctr = [(lo[0] + hi[0]) / 2.0, (lo[1] + hi[1]) / 2.0, (lo[2] + hi[2]) / 2.0];
        let half = [(hi[0] - lo[0]) / 2.0, (hi[1] - lo[1]) / 2.0, (hi[2] - lo[2]) / 2.0];
        let shape = t.t(SHAPE)[id];
        let is_cube = shape == 1 || shape == 4 || shape == 5;
        let (opq, liq, filt) = (t.t(OPQ), t.t(LIQ), t.t(FILT));
        let (er, eg, eb) = (t.t(ER)[id] as f64, t.t(EG)[id] as f64, t.t(EB)[id] as f64);
        let cols = t.cols;
        for f in 0..6 {
            let fc = &FACES[f];
            let n = fc.n;
            let axis = if n[0] != 0 { 0 } else if n[1] != 0 { 1 } else { 2 };
            let dir = n[axis];
            let on_edge = if dir > 0 { hi[axis] >= 1.0 } else { lo[axis] <= 0.0 };
            let ni = add(ri, self.dn[f]);
            let nb = r.region[ni];
            if on_edge || (liquid_top.is_some() && f == 2) {
                if opq[ix(nb)] != 0 && on_edge { continue; }
                if nb as usize == id && (is_cube || liq[id] != 0) { continue; }
                if liq[id] != 0 && f == 2 && liquid_top.is_some() && liq[ix(nb)] != 0 { continue; }
            }
            let tile = t.tiles[id * 6 + f];
            let rot = face_rot(t, id, f);
            let ra = if fc.r[0] != 0 { 0 } else if fc.r[1] != 0 { 1 } else { 2 };
            let ua = if fc.u[0] != 0 { 0 } else if fc.u[1] != 0 { 1 } else { 2 };
            let (rs, us) = (fc.r[ra], fc.u[ua]);
            let fu0 = if rs > 0 { lo[ra] } else { 1.0 - hi[ra] };
            let fu1 = if rs > 0 { hi[ra] } else { 1.0 - lo[ra] };
            let fv0 = if us > 0 { lo[ua] } else { 1.0 - hi[ua] };
            let fv1 = if us > 0 { hi[ua] } else { 1.0 - lo[ua] };
            let smooth = on_edge && is_cube;
            let li = if filt[ix(nb)] < 15 { ni } else { ri };
            for k in 0..4 {
                let (sr, su) = SIGNS[k];
                let p = |a: usize| ctr[a] + (n[a] + fc.r[a] * sr + fc.u[a] * su) as f64 * half[a];
                let (s, rr, g, b, ao);
                if smooth {
                    let q = Self::corner(r, opq, ni, &self.c[f][k]);
                    s = q[0] as f64; rr = q[1] as f64; g = q[2] as f64; b = q[3] as f64; ao = q[4] as f64;
                } else {
                    s = r.sky[li] as f64; rr = r.lr[li] as f64; g = r.lg[li] as f64; b = r.lb[li] as f64; ao = 1.0;
                }
                let fu = if sr < 0 { fu0 } else { fu1 };
                let fv = if su < 0 { fv0 } else { fv1 };
                let (fu, fv) = rotuv(fu, fv, rot);
                self.bufs[bi].tvert(x as f64 + p(0), y as f64 + p(1), z as f64 + p(2), tile, cols, t.rows, fu, fv,
                    s, mx(rr, er), mx(g, eg), mx(b, eb), fc.sh * ao, anim);
            }
        }
    }

    fn emit_cross(&mut self, r: &Region, t: &Tables, x: i32, y: i32, z: i32, ri: usize, id: usize, anim: u8) {
        let cols = t.cols;
        let tile = t.tiles[id * 6] as f64;
        let tc = tile % cols;
        let tr = (tile / cols).floor();
        let s = r.sky[ri] as f64;
        let rr = mx(r.lr[ri] as f64, t.t(ER)[id] as f64);
        let g = mx(r.lg[ri] as f64, t.t(EG)[id] as f64);
        let b = mx(r.lb[ri] as f64, t.t(EB)[id] as f64);
        let rows = t.rows;
        let (u0, u1, v0, v1) = (tc / cols, (tc + 1.0) / cols, 1.0 - (tr + 1.0) / rows, 1.0 - tr / rows);
        let (xf, yf, zf) = (x as f64, y as f64, z as f64);
        let buf = &mut self.bufs[1];
        let mut q = |ax: f64, az: f64, bx: f64, bz: f64| {
            buf.vert(xf + ax, yf, zf + az, u0, v0, s, rr, g, b, 0.9, 0);
            buf.vert(xf + bx, yf, zf + bz, u1, v0, s, rr, g, b, 0.9, 0);
            buf.vert(xf + bx, yf + 1.0, zf + bz, u1, v1, s, rr, g, b, 0.9, anim);
            buf.vert(xf + ax, yf + 1.0, zf + az, u0, v1, s, rr, g, b, 0.9, anim);
            if buf.local { for _ in 0..4 { buf.tile.push(65535); } }   // 65535: atlas uv
        };
        q(0.15, 0.15, 0.85, 0.85);
        q(0.15, 0.85, 0.85, 0.15);
    }

    /// mesh the 16^3 section whose voxel (0,0,0) is at region index `base`; y0 = y of its bottom
    pub fn mesh(&mut self, r: &Region, t: &Tables, base: usize, y0: i32, greedy: bool) {
        for (k, b) in self.bufs.iter_mut().enumerate() { b.clear(greedy && (k == 0 || (self.tile_only && k == 1))); }
        self.quads_in = 0;
        self.y0 = y0;
        if greedy { self.mask.fill(0); }
        let (shape_t, trans, cut, liq, dop, anim_t, animc) = (t.t(SHAPE), t.t(TRANS), t.t(CUT), t.t(LIQ), t.t(DOP), t.t(ANIM), t.t(ANIMC));
        let (rx, ra) = (self.rx, self.ra);
        const FULL: [u8; 6] = [0, 0, 0, 16, 16, 16];
        for y in 0..16i32 {
            for z in 0..16i32 {
                let mut ri = base + z as usize * rx + y as usize * ra;
                for x in 0..16i32 {
                    let id16 = r.region[ri];
                    if id16 != 0 {
                        let id = ix(id16);
                        let sh = shape_t[id];
                        let wy = y0 + y;
                        match sh {
                            1 => {
                                let bi = if trans[id] != 0 { 2 } else if cut[id] != 0 { 1 } else { 0 };
                                self.emit_cube(r, t, bi, x, wy, z, ri, id, animc[id], greedy && (bi == 0 || (self.tile_only && bi == 1)));
                            }
                            2 => self.emit_cross(r, t, x, wy, z, ri, id, anim_t[id]),
                            3 => {
                                let bi = if trans[id] != 0 { 2 } else if cut[id] != 0 || dop[id] == 0 { 1 } else { 0 };   // translucent boxes (stained glass panes) blend
                                // a neighbour-dependent shape (fences, walls, stair corners...) replaces the block's own boxes
                                let si = r.shape[ri] as usize;
                                let (src, s0, s1) = if si != 0 && si + 1 < t.sbox_start.len() { (&t.sboxes, t.sbox_start[si] as usize, t.sbox_start[si + 1] as usize) }
                                    else { (&t.boxes, t.box_start[id] as usize, t.box_start[id + 1] as usize) };
                                for bk in s0..s1 {
                                    let bx: [u8; 6] = src[bk * 6..bk * 6 + 6].try_into().unwrap();
                                    self.emit_box(r, t, bi, x, wy, z, ri, &bx, id, animc[id], None);
                                }
                            }
                            4 => {
                                let bi = if trans[id] != 0 { 2 } else { 0 };
                                let lt = if liq[ix(r.region[ri + ra])] != 0 { 1.0 } else { 0.875 };
                                self.emit_box(r, t, bi, x, wy, z, ri, &FULL, id, anim_t[id], Some(lt));
                            }
                            5 => self.emit_box(r, t, 2, x, wy, z, ri, &FULL, id, anim_t[id], None),
                            _ => {}
                        }
                    }
                    ri += 1;
                }
            }
        }
        if greedy { self.greedy_emit(y0); }
    }

    /// merge the recorded uniform faces into rectangles, slice by slice
    fn greedy_emit(&mut self, y0: i32) {
        for f in 0..6 {
            let fc = &FACES[f];
            // axis and sign of r and u on the plane grid (a along |r|, b along |u|)
            let ra = if fc.r[0] != 0 { 0 } else if fc.r[1] != 0 { 1 } else { 2 };
            let ua = if fc.u[0] != 0 { 0 } else if fc.u[1] != 0 { 1 } else { 2 };
            let (rs, us) = (fc.r[ra], fc.u[ua]);
            for sl in 0..16 {
                let mo = (f * 16 + sl) * 256;
                for b in 0..16 {
                    let mut a = 0;
                    while a < 16 {
                        let key = self.mask[mo + b * 16 + a];
                        if key == 0 { a += 1; continue; }
                        let mut w = 1;
                        while a + w < 16 && self.mask[mo + b * 16 + a + w] == key { w += 1; }
                        let mut h = 1;
                        'grow: while b + h < 16 {
                            for k in 0..w { if self.mask[mo + (b + h) * 16 + a + k] != key { break 'grow; } }
                            h += 1;
                        }
                        for bb in b..b + h { for k in 0..w { self.mask[mo + bb * 16 + a + k] = 0; } }
                        let lt = (key as u32).to_le_bytes();
                        let sh = (key >> 32) as u8;
                        let an = (key >> 40) as u8;
                        let tile = (key >> 48) as u16 & 0x7fff;
                        let bi = if self.tile_only { (key & 3) as usize } else { 0 };
                        let lt = if self.tile_only { [0u8; 4] } else { lt };
                        let buf = &mut self.bufs[bi];
                        for k in 0..4 {
                            let (sr, su) = SIGNS[k];
                            let cc = &self.c[f][k];
                            // block that holds this corner: the far end along +r*sr / +u*su
                            let ga = if rs * sr > 0 { a + w - 1 } else { a };
                            let gb = if us * su > 0 { b + h - 1 } else { b };
                            let mut p = [0i32; 3];
                            p[ra] = ga as i32; p[ua] = gb as i32; p[norm_axis(f)] = sl as i32;
                            let fu = if sr < 0 { 0.0 } else { w as f64 };
                            let fv = if su < 0 { 0.0 } else { h as f64 };
                            buf.raw(p[0] as f64 + cc.px, (p[1] + y0) as f64 + cc.py, p[2] as f64 + cc.pz, fu, fv, lt, sh, an);
                            buf.tile.push(tile);
                        }
                        a += w;
                    }
                }
            }
        }
    }
}

/// texture quarter turns of face f of block id: top/bottom from ROT, sides from ROTS (2 bits each)
#[inline(always)]
fn face_rot(t: &Tables, id: usize, f: usize) -> u8 {
    if f == 2 || f == 3 { t.t(ROT)[id] } else { (t.t(ROTS)[id] >> ([0u8, 2, 0, 0, 4, 6][f])) & 3 }
}
/// quarter turns of a tile-local uv: (u, v) -> (1 - v, u), `rot` times (orientable tops/bottoms)
#[inline(always)]
fn rotuv(u: f64, v: f64, rot: u8) -> (f64, f64) {
    let (mut u, mut v) = (u, v);
    for _ in 0..(rot & 3) { let t = u; u = 1.0 - v; v = t; }
    (u, v)
}

#[inline(always)]
fn mx(a: f64, b: f64) -> f64 { if a > b { a } else { b } }

fn norm_axis(f: usize) -> usize { let n = FACES[f].n; if n[0] != 0 { 0 } else if n[1] != 0 { 1 } else { 2 } }

/// (slice along the normal, a along |r| axis, b along |u| axis) of a block for face f
#[inline(always)]
fn plane(f: usize, x: i32, y: i32, z: i32) -> (usize, usize, usize) {
    let fc = &FACES[f];
    let p = [x, y, z];
    let ra = if fc.r[0] != 0 { 0 } else if fc.r[1] != 0 { 1 } else { 2 };
    let ua = if fc.u[0] != 0 { 0 } else if fc.u[1] != 0 { 1 } else { 2 };
    (p[norm_axis(f)] as usize, p[ra] as usize, p[ua] as usize)
}
