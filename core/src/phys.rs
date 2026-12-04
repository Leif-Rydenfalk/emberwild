//! Swept AABB Entity Collision (`move`, `boxFree`) + Neighbour-Dependent Connect Shapes (`collideFor`)
//! 1:1 Rust/WASM port of src/physics.js + src/connect.js.
//!
//! Flat C ABI, zero JS callbacks during physics:
//! - Maintains a direct-mapped 16x16x16 RAW block-id section cache (4096 slots, O(1) gen clear, recycled 8 KB buffers).
//! - Pre-checks all sections intersecting the sweep volume (+1 neighbor margin for connected blocks) before gathering.
//!   On a cache miss returns STATUS_NEED_SECTION so JS bulk-copies that section and re-enters.
//! - If an unloaded cell (raw == 0xFFFF) is encountered inside the sweep box, returns STATUS_UNLOADED so JS runs
//!   its exact `unloadedAir` / `PHYS.lodLeft` fallback without diverging.
//! - Exact IEEE 754 f64 arithmetic, exact box order, exact clip/step-up tolerances (1e-7, 1e-6, 1e-9).
#![allow(static_mut_refs)]

const N: usize = 65536;
const SV: usize = 4096;
const SLOTS: usize = 16 * 16 * 16;
const UNLOADED: u16 = 0xFFFF;

pub const STATUS_OK: i32 = 0;
pub const STATUS_NEED_SECTION: i32 = 1;
pub const STATUS_UNLOADED: i32 = 2;

// collision kind per block id (kind[id])
const K_NONE: u8 = 0;
const K_FULL: u8 = 1;
const K_BOXES: u8 = 2;
const K_FENCE: u8 = 3;
const K_WALL: u8 = 4;
const K_PANE: u8 = 5;
const K_BALUSTRADE: u8 = 6;
const K_STAIRS: u8 = 7;
const K_DOOR: u8 = 8;

// neighbor flags per base block id (nb_fl[id])
const NB_FULL: u8 = 1;
const NB_GATE_X: u8 = 2;
const NB_GATE_Z: u8 = 4;
const NB_BAL_POST: u8 = 8;

const H4: [(i32, i32); 4] = [(1, 0), (-1, 0), (0, 1), (0, -1)];

#[inline(always)]
fn slot_of(cx: i32, cy: i32, cz: i32) -> usize {
    ((cx & 15) | ((cy & 15) << 4) | ((cz & 15) << 8)) as usize
}

// turn a 1/16 box made for +z to direction bit i (0:+x, 1:-x, 2:+z, 3:-z)
#[inline(always)]
fn turn_box(b: [u8; 6], i: usize) -> [u8; 6] {
    match i {
        2 => b,
        3 => [b[0], b[1], 16 - b[5], b[3], b[4], 16 - b[2]],
        0 => [b[2], b[1], b[0], b[5], b[4], b[3]],
        _ => [16 - b[5], b[1], b[0], 16 - b[2], b[4], b[3]],
    }
}

struct Slot {
    tag: (i32, i32, i32),
    gen: u32,
    kind: u8, // 0 = empty, 1 = uniform, 2 = raw, 3 = unloaded
    uni: u16,
    data: Option<Box<[u16; SV]>>,
}

pub struct PhysWorld {
    base: Vec<u16>,
    kind: Vec<u8>,
    nb_fl: Vec<u8>,
    extra: Vec<u8>,       // stairs: (dir & 3) | (top << 2); door: (axis & 1) | (open << 1)
    box_start: Vec<u32>,  // N + 1
    boxes: Vec<f64>,      // 6 f64 per static box (already divided by 16.0: exact JS q[i] / 16)
    stage: Vec<u16>,
    gen: u32,
    slots: Vec<Slot>,
    pool: Vec<Box<[u16; SV]>>,
}

pub struct PhysState {
    w: PhysWorld,
    qbox: Vec<f64>,       // gathered world-space boxes (6 f64 per box)
    out_f64: [f64; 4],    // [x, y, z, flags]
    out_meta: [i32; 4],   // [status, miss_cx, miss_cy, miss_cz]
}

static mut PHYS: *mut PhysState = core::ptr::null_mut();

fn phys() -> &'static mut PhysState {
    unsafe {
        if PHYS.is_null() {
            let slots = (0..SLOTS)
                .map(|_| Slot { tag: (0, 0, 0), gen: 0, kind: 0, uni: 0, data: None })
                .collect();
            PHYS = Box::into_raw(Box::new(PhysState {
                w: PhysWorld {
                    base: (0..N as u32).map(|i| i as u16).collect(),
                    kind: vec![0; N],
                    nb_fl: vec![0; N],
                    extra: vec![0; N],
                    box_start: vec![0; N + 1],
                    boxes: Vec::new(),
                    stage: vec![0; SV],
                    gen: 1,
                    slots,
                    pool: Vec::new(),
                },
                qbox: Vec::with_capacity(6 * 512),
                out_f64: [0.0; 4],
                out_meta: [0; 4],
            }));
        }
        &mut *PHYS
    }
}

impl PhysWorld {
    fn clear_world(&mut self) {
        self.gen = self.gen.wrapping_add(1);
        if self.gen == 0 {
            for s in &mut self.slots {
                s.gen = 0;
                s.kind = 0;
                if let Some(d) = s.data.take() { self.pool.push(d); }
            }
            self.gen = 1;
        }
    }

    #[inline(always)]
    fn has_section(&self, cx: i32, cy: i32, cz: i32) -> bool {
        let s = &self.slots[slot_of(cx, cy, cz)];
        s.gen == self.gen && s.kind != 0 && s.tag == (cx, cy, cz)
    }

    #[inline(always)]
    fn check_box(&self, x0: i32, x1: i32, y0: i32, y1: i32, z0: i32, z1: i32) -> Option<(i32, i32, i32)> {
        let (cx0, cx1) = (x0 >> 4, x1 >> 4);
        let (cy0, cy1) = (y0 >> 4, y1 >> 4);
        let (cz0, cz1) = (z0 >> 4, z1 >> 4);
        for cy in cy0..=cy1 {
            for cz in cz0..=cz1 {
                for cx in cx0..=cx1 {
                    if !self.has_section(cx, cy, cz) {
                        return Some((cx, cy, cz));
                    }
                }
            }
        }
        None
    }

    fn put_uniform(&mut self, cx: i32, cy: i32, cz: i32, raw_id: u16) {
        let s = &mut self.slots[slot_of(cx, cy, cz)];
        if let Some(d) = s.data.take() { self.pool.push(d); }
        s.tag = (cx, cy, cz);
        s.gen = self.gen;
        s.kind = if raw_id == UNLOADED { 3 } else { 1 };
        s.uni = raw_id;
    }

    fn put_unloaded(&mut self, cx: i32, cy: i32, cz: i32) {
        let s = &mut self.slots[slot_of(cx, cy, cz)];
        if let Some(d) = s.data.take() { self.pool.push(d); }
        s.tag = (cx, cy, cz);
        s.gen = self.gen;
        s.kind = 3;
        s.uni = UNLOADED;
    }

    fn put_raw(&mut self, cx: i32, cy: i32, cz: i32) {
        let mut buf = self.pool.pop().unwrap_or_else(|| Box::new([0u16; SV]));
        buf.copy_from_slice(&self.stage[..SV]);
        let s = &mut self.slots[slot_of(cx, cy, cz)];
        if let Some(old) = s.data.replace(buf) { self.pool.push(old); }
        s.tag = (cx, cy, cz);
        s.gen = self.gen;
        s.kind = 2;
        s.uni = 0;
    }

    fn set_cell(&mut self, x: i32, y: i32, z: i32, raw_id: i32) {
        let (cx, cy, cz) = (x >> 4, y >> 4, z >> 4);
        let s = &mut self.slots[slot_of(cx, cy, cz)];
        if s.gen != self.gen || s.kind == 0 || s.tag != (cx, cy, cz) { return; }
        let id = if raw_id < 0 || raw_id >= N as i32 { UNLOADED } else { raw_id as u16 };
        let idx = ((x & 15) + ((z & 15) << 4) + ((y & 15) << 8)) as usize;
        if s.kind == 1 || s.kind == 3 {
            if s.uni == id { return; }
            let mut buf = self.pool.pop().unwrap_or_else(|| Box::new([0u16; SV]));
            buf.fill(s.uni);
            buf[idx] = id;
            s.data = Some(buf);
            s.kind = 2;
        } else if let Some(d) = s.data.as_mut() {
            d[idx] = id;
        }
    }

    #[inline(always)]
    fn get_raw(&self, x: i32, y: i32, z: i32) -> i32 {
        let (cx, cy, cz) = (x >> 4, y >> 4, z >> 4);
        let s = &self.slots[slot_of(cx, cy, cz)];
        if s.gen != self.gen || s.tag != (cx, cy, cz) { return -1; }
        match s.kind {
            1 => s.uni as i32,
            2 => {
                let d = s.data.as_ref().unwrap();
                let v = d[((x & 15) + ((z & 15) << 4) + ((y & 15) << 8)) as usize];
                if v == UNLOADED { -1 } else { v as i32 }
            }
            _ => -1,
        }
    }

    // base id like world.get(x, y, z)
    #[inline(always)]
    fn get_base(&self, x: i32, y: i32, z: i32) -> i32 {
        let v = self.get_raw(x, y, z);
        if v > 0 && (v as usize) < N { self.base[v as usize] as i32 } else { v }
    }

    #[inline(always)]
    fn push_box16(out: &mut Vec<f64>, bx: f64, by: f64, bz: f64, q: [u8; 6]) {
        out.push(bx + (q[0] as f64) * 0.0625);
        out.push(by + (q[1] as f64) * 0.0625);
        out.push(bz + (q[2] as f64) * 0.0625);
        out.push(bx + (q[3] as f64) * 0.0625);
        out.push(by + (q[4] as f64) * 0.0625);
        out.push(bz + (q[5] as f64) * 0.0625);
    }

    #[inline(always)]
    fn push_static_boxes(&self, out: &mut Vec<f64>, id: usize, bx: f64, by: f64, bz: f64) {
        let s = self.box_start[id] as usize;
        let e = self.box_start[id + 1] as usize;
        for bi in s..e {
            let o = bi * 6;
            out.push(bx + self.boxes[o]);
            out.push(by + self.boxes[o + 1]);
            out.push(bz + self.boxes[o + 2]);
            out.push(bx + self.boxes[o + 3]);
            out.push(by + self.boxes[o + 4]);
            out.push(bz + self.boxes[o + 5]);
        }
    }

    // 1:1 port of src/connect.js connectMask
    fn connect_mask(&self, k: u8, x: i32, y: i32, z: i32) -> u8 {
        let mut m = 0u8;
        for (i, &(dx, dz)) in H4.iter().enumerate() {
            let nid = self.get_base(x + dx, y, z + dz);
            let (nk, nfl) = if nid > 0 && (nid as usize) < N {
                (self.kind[nid as usize], self.nb_fl[nid as usize])
            } else {
                (0, 0)
            };
            let is_full = (nfl & NB_FULL) != 0;
            let gate_ok = (dz == 0 && (nfl & NB_GATE_X) != 0) || (dx == 0 && (nfl & NB_GATE_Z) != 0);
            let ok = match k {
                K_FENCE => nk == K_FENCE || is_full || gate_ok,
                K_WALL => nk == K_WALL || is_full || gate_ok,
                K_BALUSTRADE => nk == K_BALUSTRADE || (nfl & NB_BAL_POST) != 0 || is_full || gate_ok,
                K_PANE => nk == K_PANE || is_full || nk == K_WALL,
                _ => false,
            };
            if ok { m |= 1 << i; }
        }
        if k == K_WALL && self.get_base(x, y + 1, z) > 0 { m |= 16; }
        m
    }

    // 1:1 port of src/connect.js collideFor
    fn push_connect_boxes(&self, out: &mut Vec<f64>, id: usize, k: u8, x: i32, y: i32, z: i32) {
        let (bx, by, bz) = (x as f64, y as f64, z as f64);
        match k {
            K_STAIRS => {
                let info = self.extra[id];
                let dir = (info & 3) as usize;
                let top = (info & 4) != 0;
                let (hx, hz) = H4[dir];
                let slab: [u8; 6] = if top { [0, 8, 0, 16, 16, 16] } else { [0, 0, 0, 16, 8, 16] };
                let (y0, y1) = if top { (0u8, 8u8) } else { (8u8, 16u8) };
                let half = |d: usize| -> [u8; 6] {
                    match d {
                        0 => [8, y0, 0, 16, y1, 16],
                        1 => [0, y0, 0, 8, y1, 16],
                        2 => [0, y0, 8, 16, y1, 16],
                        _ => [0, y0, 0, 16, y1, 8],
                    }
                };
                let quarter = |a: usize, b: usize| -> [u8; 6] {
                    let xs = if H4[a].0 != 0 { H4[a].0 } else { H4[b].0 };
                    let zs = if H4[a].1 != 0 { H4[a].1 } else { H4[b].1 };
                    let (qx0, qx1) = if xs > 0 { (8, 16) } else { (0, 8) };
                    let (qz0, qz1) = if zs > 0 { (8, 16) } else { (0, 8) };
                    [qx0, y0, qz0, qx1, y1, qz1]
                };
                let nb_stair = |dx: i32, dz: i32| -> Option<(usize, bool)> {
                    let nid = self.get_base(x + dx, y, z + dz);
                    if nid > 0 && (nid as usize) < N && self.kind[nid as usize] == K_STAIRS {
                        let ni = self.extra[nid as usize];
                        Some(((ni & 3) as usize, (ni & 4) != 0))
                    } else { None }
                };
                let perp = |od: usize| -> bool { (H4[od].0 != 0) != (hx != 0) };
                Self::push_box16(out, bx, by, bz, slab);
                if let Some((bd, bt)) = nb_stair(hx, hz) {
                    if bt == top && perp(bd) {
                        Self::push_box16(out, bx, by, bz, quarter(dir, bd));
                        return;
                    }
                }
                if let Some((fd, ft)) = nb_stair(-hx, -hz) {
                    if ft == top && perp(fd) {
                        Self::push_box16(out, bx, by, bz, half(dir));
                        Self::push_box16(out, bx, by, bz, quarter(fd, dir ^ 1));
                        return;
                    }
                }
                Self::push_box16(out, bx, by, bz, half(dir));
            }
            K_DOOR => {
                let info = self.extra[id];
                let axis = info & 1;
                let open = (info & 2) != 0;
                if !open {
                    self.push_static_boxes(out, id, bx, by, bz);
                    return;
                }
                let (dx, dz) = if axis == 0 { (1, 0) } else { (0, 1) };
                let nid = self.get_base(x - dx, y, z - dz);
                let mirrored = nid > 0 && (nid as usize) < N && self.kind[nid as usize] == K_DOOR && (self.extra[nid as usize] & 1) == axis;
                let q = if axis == 0 {
                    if mirrored { [13, 0, 0, 16, 16, 16] } else { [0, 0, 0, 3, 16, 16] }
                } else {
                    if mirrored { [0, 0, 13, 16, 16, 16] } else { [0, 0, 0, 16, 16, 3] }
                };
                Self::push_box16(out, bx, by, bz, q);
            }
            K_FENCE | K_WALL | K_PANE | K_BALUSTRADE => {
                let mask = self.connect_mask(k, x, y, z);
                let tall = k != K_PANE; // fence, wall, balustrade collide 0..24
                let emit = |out: &mut Vec<f64>, mut q: [u8; 6]| {
                    if tall { q[1] = 0; q[4] = 24; }
                    Self::push_box16(out, bx, by, bz, q);
                };
                let m4 = mask & 15;
                let straight = m4 == 3 || m4 == 12;
                if k == K_BALUSTRADE && straight {
                    // BAL_RUN boxes: all mapped to y:0..24; preserve exact count & footprint
                    const BAL_Z: [[u8; 6]; 10] = [
                        [4, 0, 0, 12, 3, 16], [3, 13, 0, 13, 16, 16],
                        [6, 3, 2, 10, 5, 6], [7, 5, 3, 9, 7, 5], [6, 7, 2, 10, 11, 6], [7, 11, 3, 9, 13, 5],
                        [6, 3, 10, 10, 5, 14], [7, 5, 11, 9, 7, 13], [6, 7, 10, 10, 11, 14], [7, 11, 11, 9, 13, 13],
                    ];
                    if m4 == 12 {
                        for &b in &BAL_Z { emit(out, b); }
                    } else {
                        for &b in &BAL_Z { emit(out, [b[2], b[1], b[0], b[5], b[4], b[3]]); }
                    }
                    return;
                }
                if k == K_WALL && straight && (mask & 16) == 0 {
                    emit(out, if m4 == 3 { [0, 0, 5, 16, 14, 11] } else { [5, 0, 0, 11, 14, 16] });
                    return;
                }
                if !(k == K_PANE && m4 != 0 && straight) {
                    let post = match k {
                        K_BALUSTRADE => [3, 0, 3, 13, 13, 13],
                        K_FENCE => [6, 0, 6, 10, 16, 10],
                        K_WALL => [4, 0, 4, 12, 16, 12],
                        _ => [7, 0, 7, 9, 16, 9],
                    };
                    emit(out, post);
                }
                if k == K_BALUSTRADE {
                    emit(out, [2, 13, 2, 14, 16, 14]);
                }
                for i in 0..4 {
                    if (mask & (1 << i)) != 0 {
                        match k {
                            K_FENCE => {
                                emit(out, turn_box([7, 12, 10, 9, 15, 16], i));
                                emit(out, turn_box([7, 6, 10, 9, 9, 16], i));
                            }
                            K_WALL => emit(out, turn_box([5, 0, 8, 11, 14, 16], i)),
                            K_PANE => emit(out, turn_box([7, 0, 9, 9, 16, 16], i)),
                            K_BALUSTRADE => {
                                emit(out, turn_box([4, 0, 13, 12, 3, 16], i));
                                emit(out, turn_box([3, 13, 13, 13, 16, 16], i));
                            }
                            _ => {}
                        }
                    }
                }
            }
            _ => self.push_static_boxes(out, id, bx, by, bz),
        }
    }

    // Gather all overlapping collision boxes into `out`. Returns Ok(box_count) or Err(STATUS_UNLOADED).
    fn gather(&self, out: &mut Vec<f64>, sx0: f64, sy0: f64, sz0: f64, sx1: f64, sy1: f64, sz1: f64) -> Result<usize, i32> {
        out.clear();
        let x0 = sx0.floor() as i32 - 1;
        let y0 = sy0.floor() as i32 - 1;
        let z0 = sz0.floor() as i32 - 1;
        let x1 = sx1.floor() as i32 + 1;
        let y1 = sy1.floor() as i32 + 1;
        let z1 = sz1.floor() as i32 + 1;
        for y in y0..=y1 {
            let by = y as f64;
            for z in z0..=z1 {
                let bz = z as f64;
                for x in x0..=x1 {
                    let b = self.get_raw(x, y, z);
                    if b == 0 { continue; }
                    if b < 0 { return Err(STATUS_UNLOADED); }
                    let id = b as usize;
                    if id >= N { continue; }
                    let k = self.kind[id];
                    match k {
                        K_NONE => {}
                        K_FULL => {
                            let bx = x as f64;
                            out.push(bx); out.push(by); out.push(bz);
                            out.push(bx + 1.0); out.push(by + 1.0); out.push(bz + 1.0);
                        }
                        K_BOXES => self.push_static_boxes(out, id, x as f64, by, bz),
                        _ => self.push_connect_boxes(out, id, k, x, y, z),
                    }
                }
            }
        }
        Ok(out.len() / 6)
    }
}

#[inline(always)]
fn clip(axis: usize, n: usize, q: &[f64], bb: &[f64; 6], mut v: f64) -> f64 {
    let a1 = (axis + 1) % 3;
    let a2 = (axis + 2) % 3;
    let mut o = 0usize;
    for _ in 0..n {
        if q[o + a1 + 3] <= bb[a1] || q[o + a1] >= bb[a1 + 3] || q[o + a2 + 3] <= bb[a2] || q[o + a2] >= bb[a2 + 3] {
            o += 6;
            continue;
        }
        if v > 0.0 && q[o + axis] >= bb[axis + 3] - 1e-7 {
            let d = q[o + axis] - bb[axis + 3];
            if d < v { v = d; }
        } else if v < 0.0 && q[o + axis + 3] <= bb[axis] + 1e-7 {
            let d = q[o + axis + 3] - bb[axis];
            if d > v { v = d; }
        }
        o += 6;
    }
    v
}

#[inline(always)]
fn shift(bb: &mut [f64; 6], axis: usize, v: f64) {
    bb[axis] += v;
    bb[axis + 3] += v;
}

// ================================================================ C ABI exports

#[no_mangle] pub extern "C" fn phys_base_ptr() -> *mut u16 { phys().w.base.as_mut_ptr() }
#[no_mangle] pub extern "C" fn phys_kind_ptr() -> *mut u8 { phys().w.kind.as_mut_ptr() }
#[no_mangle] pub extern "C" fn phys_nb_ptr() -> *mut u8 { phys().w.nb_fl.as_mut_ptr() }
#[no_mangle] pub extern "C" fn phys_extra_ptr() -> *mut u8 { phys().w.extra.as_mut_ptr() }
#[no_mangle] pub extern "C" fn phys_box_start_ptr() -> *mut u32 { phys().w.box_start.as_mut_ptr() }
#[no_mangle] pub extern "C" fn phys_boxes_alloc(n_boxes: u32) -> *mut f64 {
    let b = &mut phys().w.boxes;
    b.clear();
    b.resize(n_boxes as usize * 6, 0.0);
    b.as_mut_ptr()
}
#[no_mangle] pub extern "C" fn phys_stage_ptr() -> *mut u16 { phys().w.stage.as_mut_ptr() }
#[no_mangle] pub extern "C" fn phys_out_f64_ptr() -> *const f64 { phys().out_f64.as_ptr() }
#[no_mangle] pub extern "C" fn phys_meta_ptr() -> *const i32 { phys().out_meta.as_ptr() }

#[no_mangle] pub extern "C" fn phys_clear_world() { phys().w.clear_world(); }
#[no_mangle] pub extern "C" fn phys_put_uniform(cx: i32, cy: i32, cz: i32, raw_id: u32) { phys().w.put_uniform(cx, cy, cz, raw_id as u16); }
#[no_mangle] pub extern "C" fn phys_put_unloaded(cx: i32, cy: i32, cz: i32) { phys().w.put_unloaded(cx, cy, cz); }
#[no_mangle] pub extern "C" fn phys_put_raw(cx: i32, cy: i32, cz: i32) { phys().w.put_raw(cx, cy, cz); }
#[no_mangle] pub extern "C" fn phys_set_cell(x: i32, y: i32, z: i32, raw_id: i32) { phys().w.set_cell(x, y, z, raw_id); }

/// Swept AABB move (exact 1:1 port of src/physics.js move()).
/// On STATUS_OK writes out_f64 = [new_x, new_y, new_z, flags_bitmask] (bit 1 hitX, 2 hitY, 4 hitZ, 8 onGround).
#[no_mangle]
pub extern "C" fn phys_move(
    px: f64, py: f64, pz: f64,
    ew: f64, eh: f64,
    dx_in: f64, dy_in: f64, dz_in: f64,
    step_height: f64,
    was_on_ground: u32,
) -> i32 {
    let st = phys();
    let hw = ew * 0.5;
    let mut bb = [px - hw, py, pz - hw, px + hw, py + eh, pz + hw];
    let sx0 = bb[0].min(bb[0] + dx_in);
    let sy0 = bb[1].min(bb[1] + dy_in);
    let sz0 = bb[2].min(bb[2] + dz_in);
    let sx1 = bb[3].max(bb[3] + dx_in);
    let sy1 = bb[4].max(bb[4] + dy_in) + step_height;
    let sz1 = bb[5].max(bb[5] + dz_in);

    // Pre-check sections (+2 margin covers gather's ±1 and connectMask's ±1 neighbor reads)
    if let Some((mcx, mcy, mcz)) = st.w.check_box(
        sx0.floor() as i32 - 2, sx1.floor() as i32 + 2,
        sy0.floor() as i32 - 1, sy1.floor() as i32 + 2,
        sz0.floor() as i32 - 2, sz1.floor() as i32 + 2,
    ) {
        st.out_meta = [STATUS_NEED_SECTION, mcx, mcy, mcz];
        return STATUS_NEED_SECTION;
    }

    let boxes = match st.w.gather(&mut st.qbox, sx0, sy0, sz0, sx1, sy1, sz1) {
        Ok(n) => n,
        Err(code) => {
            st.out_meta = [code, 0, 0, 0];
            return code;
        }
    };

    let orig = bb;
    let mut dy = clip(1, boxes, &st.qbox, &bb, dy_in);
    shift(&mut bb, 1, dy);
    let mut dx = clip(0, boxes, &st.qbox, &bb, dx_in);
    shift(&mut bb, 0, dx);
    let mut dz = clip(2, boxes, &st.qbox, &bb, dz_in);
    shift(&mut bb, 2, dz);
    let on_ground = dy_in < 0.0 && dy != dy_in;

    if step_height > 0.0 && (was_on_ground != 0 || on_ground) && (dx != dx_in || dz != dz_in) {
        let mut b2 = orig;
        let sy = clip(1, boxes, &st.qbox, &b2, step_height);
        shift(&mut b2, 1, sy);
        let sx = clip(0, boxes, &st.qbox, &b2, dx_in);
        shift(&mut b2, 0, sx);
        let sz = clip(2, boxes, &st.qbox, &b2, dz_in);
        shift(&mut b2, 2, sz);
        let down = clip(1, boxes, &st.qbox, &b2, -sy + if dy_in < 0.0 { dy_in } else { 0.0 });
        shift(&mut b2, 1, down);
        if sx * sx + sz * sz > dx * dx + dz * dz + 1e-6 {
            bb = b2;
            dx = sx;
            dz = sz;
            dy = sy + down;
        }
    }

    let hit_x = dx != dx_in;
    let hit_y = dy != dy_in;
    let hit_z = dz != dz_in;
    let og = on_ground || (dy_in < 0.0 && dy > dy_in + 1e-9 && dy != dy_in);
    let flags = (hit_x as u32) | ((hit_y as u32) << 1) | ((hit_z as u32) << 2) | ((og as u32) << 3);

    st.out_f64 = [(bb[0] + bb[3]) * 0.5, bb[1], (bb[2] + bb[5]) * 0.5, flags as f64];
    st.out_meta = [STATUS_OK, 0, 0, 0];
    STATUS_OK
}

/// Checks if AABB [x0, y0, z0, x1, y1, z1] is free of solid block boxes (1:1 port of src/physics.js boxFree()).
/// On STATUS_OK writes out_f64[0] = 1.0 (free) or 0.0 (blocked).
#[no_mangle]
pub extern "C" fn phys_box_free(x0: f64, y0: f64, z0: f64, x1: f64, y1: f64, z1: f64) -> i32 {
    let st = phys();
    if let Some((mcx, mcy, mcz)) = st.w.check_box(
        x0.floor() as i32 - 2, x1.floor() as i32 + 2,
        y0.floor() as i32 - 1, y1.floor() as i32 + 2,
        z0.floor() as i32 - 2, z1.floor() as i32 + 2,
    ) {
        st.out_meta = [STATUS_NEED_SECTION, mcx, mcy, mcz];
        return STATUS_NEED_SECTION;
    }

    let boxes = match st.w.gather(&mut st.qbox, x0, y0, z0, x1, y1, z1) {
        Ok(n) => n,
        Err(code) => {
            st.out_meta = [code, 0, 0, 0];
            return code;
        }
    };

    let q = &st.qbox;
    let mut free = true;
    let mut o = 0usize;
    for _ in 0..boxes {
        if q[o + 3] > x0 && q[o] < x1 && q[o + 4] > y0 && q[o + 1] < y1 && q[o + 5] > z0 && q[o + 2] < z1 {
            free = false;
            break;
        }
        o += 6;
    }
    st.out_f64[0] = if free { 1.0 } else { 0.0 };
    st.out_meta = [STATUS_OK, 0, 0, 0];
    STATUS_OK
}
