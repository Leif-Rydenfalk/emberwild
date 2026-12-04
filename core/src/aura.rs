//! Home Aura Field (`compute` 20x20x20 emitter scan + `enclosure` 512-cell 3D DFS flood fill)
//! 1:1 Rust/WASM port of src/magic/field.js.
//!
//! Flat C ABI, zero JS callbacks during queries:
//! - Maintains a direct-mapped 16x16x16 base-id section cache (4096 slots, O(1) gen clear, recycled 8 KB buffers).
//! - Uniform non-emitting sections (air, stone, dirt) are skipped in O(1) during the 20x20x20 emitter scan.
//! - Enclosure DFS uses an O(1) generation-cleared open-addressed SeenSet (zero string keys, zero GC) and
//!   identical N6 LIFO traversal order so every unroofed porch ratio matches JS 1:1.
#![allow(static_mut_refs)]

const N: usize = 65536;
const SV: usize = 4096;
const SLOTS: usize = 16 * 16 * 16;
const UNLOADED: u16 = 0xFFFF;
const MAX_ASP: usize = 32;

pub const STATUS_OK: i32 = 0;
pub const STATUS_NEED_SECTION: i32 = 1;

// per-id flags (fl[id])
const F_WALLISH: u8 = 1;
const F_OPAQUE: u8 = 2;
const F_EMIT: u8 = 4;

const CELL: i32 = 4;
const SPAN: i32 = 2;
const R_F: f64 = 8.0;
const FALL_F: f64 = 3.0;

const N6: [(i32, i32, i32); 6] = [
    (1, 0, 0), (-1, 0, 0), (0, 1, 0), (0, -1, 0), (0, 0, 1), (0, 0, -1),
];

#[inline(always)]
fn slot_of(cx: i32, cy: i32, cz: i32) -> usize {
    ((cx & 15) | ((cy & 15) << 4) | ((cz & 15) << 8)) as usize
}

#[inline(always)]
fn pack_xyz(x: i32, y: i32, z: i32) -> u64 {
    let xu = (x as i64 + 1_048_576) as u64 & 0x1F_FFFF;
    let zu = (z as i64 + 1_048_576) as u64 & 0x1F_FFFF;
    let yu = (y as i64 + 65_536) as u64 & 0x3_FFFF;
    (xu << 39) | (zu << 18) | yu
}

struct SeenSet {
    keys: Vec<u64>,
    gens: Vec<u32>,
    gen: u32,
    mask: usize,
}

impl SeenSet {
    fn new(cap_pow2: usize) -> Self {
        let cap = cap_pow2.max(2048).next_power_of_two();
        Self { keys: vec![0; cap], gens: vec![0; cap], gen: 1, mask: cap - 1 }
    }

    fn clear(&mut self) {
        self.gen = self.gen.wrapping_add(1);
        if self.gen == 0 {
            self.gens.fill(0);
            self.gen = 1;
        }
    }

    #[inline(always)]
    fn hash(k: u64, mask: usize) -> usize {
        (k.wrapping_mul(0x9E37_79B9_7F4A_7C15) >> 32) as usize & mask
    }

    #[inline(always)]
    fn contains(&self, k: u64) -> bool {
        let g = self.gen;
        let mut i = Self::hash(k, self.mask);
        loop {
            if self.gens[i] != g { return false; }
            if self.keys[i] == k { return true; }
            i = (i + 1) & self.mask;
        }
    }

    #[inline(always)]
    fn insert(&mut self, k: u64) -> bool {
        let g = self.gen;
        let mut i = Self::hash(k, self.mask);
        loop {
            if self.gens[i] != g {
                self.keys[i] = k;
                self.gens[i] = g;
                return true;
            }
            if self.keys[i] == k { return false; }
            i = (i + 1) & self.mask;
        }
    }
}

struct Slot {
    tag: (i32, i32, i32),
    gen: u32,
    kind: u8, // 0 = empty, 1 = uniform, 2 = raw, 3 = unloaded
    uni: u16,
    data: Option<Box<[u16; SV]>>,
}

pub struct AuraWorld {
    base: Vec<u16>,
    fl: Vec<u8>,
    emit_light: Vec<f64>,
    emit_pow: Vec<f64>,
    emit_start: Vec<u32>,   // N + 1
    emit_idx: Vec<u8>,      // aspect index per entry
    emit_val: Vec<f64>,     // aspect value per entry
    n_asp: usize,
    stage: Vec<u16>,
    gen: u32,
    slots: Vec<Slot>,
    pool: Vec<Box<[u16; SV]>>,
}

struct EncFlood {
    started: bool,
    qx: i32,
    qy: i32,
    qz: i32,
    roofed: u32,
    visits: u32,
    stack: Vec<(i32, i32, i32)>,
    seen: SeenSet,
}

impl EncFlood {
    fn new() -> Self {
        Self {
            started: false,
            qx: 0, qy: 0, qz: 0,
            roofed: 0, visits: 0,
            stack: Vec::with_capacity(1024),
            seen: SeenSet::new(4096),
        }
    }
}

pub struct AuraState {
    w: AuraWorld,
    enc: EncFlood,
    // out_f64 layout: [0..MAX_ASP] raw aspects, [MAX_ASP] pow, [MAX_ASP+1] light, [MAX_ASP+2] emitter count, [MAX_ASP+3] enclosure
    out_f64: [f64; MAX_ASP + 4],
    out_meta: [i32; 4], // [status, miss_cx, miss_cy, miss_cz]
}

static mut AURA: *mut AuraState = core::ptr::null_mut();

fn aura() -> &'static mut AuraState {
    unsafe {
        if AURA.is_null() {
            let slots = (0..SLOTS)
                .map(|_| Slot { tag: (0, 0, 0), gen: 0, kind: 0, uni: 0, data: None })
                .collect();
            AURA = Box::into_raw(Box::new(AuraState {
                w: AuraWorld {
                    base: (0..N as u32).map(|i| i as u16).collect(),
                    fl: vec![0; N],
                    emit_light: vec![0.0; N],
                    emit_pow: vec![0.0; N],
                    emit_start: vec![0; N + 1],
                    emit_idx: Vec::new(),
                    emit_val: Vec::new(),
                    n_asp: 0,
                    stage: vec![0; SV],
                    gen: 1,
                    slots,
                    pool: Vec::new(),
                },
                enc: EncFlood::new(),
                out_f64: [0.0; MAX_ASP + 4],
                out_meta: [0; 4],
            }));
        }
        &mut *AURA
    }
}

impl AuraWorld {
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
        let id = if raw_id == UNLOADED { UNLOADED } else { self.base[raw_id as usize] };
        let s = &mut self.slots[slot_of(cx, cy, cz)];
        if let Some(d) = s.data.take() { self.pool.push(d); }
        s.tag = (cx, cy, cz);
        s.gen = self.gen;
        s.kind = if id == UNLOADED { 3 } else { 1 };
        s.uni = id;
    }

    fn put_unloaded(&mut self, cx: i32, cy: i32, cz: i32) {
        let s = &mut self.slots[slot_of(cx, cy, cz)];
        if let Some(d) = s.data.take() { self.pool.push(d); }
        s.tag = (cx, cy, cz);
        s.gen = self.gen;
        s.kind = 3;
        s.uni = UNLOADED;
    }

    fn put_raw(&mut self, cx: i32, cy: i32, cz: i32, map_base: bool) {
        let mut buf = self.pool.pop().unwrap_or_else(|| Box::new([0u16; SV]));
        if map_base {
            for i in 0..SV {
                let v = self.stage[i];
                buf[i] = if v == UNLOADED { UNLOADED } else { self.base[v as usize] };
            }
        } else {
            buf.copy_from_slice(&self.stage[..SV]);
        }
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
        let id = if raw_id < 0 || raw_id >= N as i32 { UNLOADED } else { self.base[raw_id as usize] };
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
    fn get_cell(&self, x: i32, y: i32, z: i32) -> i32 {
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

    #[inline(always)]
    fn wallish(&self, b: i32) -> bool {
        if b < 0 { return true; }
        if b == 0 || (b as usize) >= N { return false; }
        (self.fl[b as usize] & F_WALLISH) != 0
    }

    #[inline(always)]
    fn opaque(&self, b: i32) -> bool {
        b > 0 && (b as usize) < N && (self.fl[b as usize] & F_OPAQUE) != 0
    }
}

// ================================================================ C ABI exports

#[no_mangle] pub extern "C" fn aura_base_ptr() -> *mut u16 { aura().w.base.as_mut_ptr() }
#[no_mangle] pub extern "C" fn aura_fl_ptr() -> *mut u8 { aura().w.fl.as_mut_ptr() }
#[no_mangle] pub extern "C" fn aura_light_ptr() -> *mut f64 { aura().w.emit_light.as_mut_ptr() }
#[no_mangle] pub extern "C" fn aura_pow_ptr() -> *mut f64 { aura().w.emit_pow.as_mut_ptr() }
#[no_mangle] pub extern "C" fn aura_emit_start_ptr() -> *mut u32 { aura().w.emit_start.as_mut_ptr() }
#[no_mangle]
pub extern "C" fn aura_emit_alloc(n_entries: u32, n_asp: u32) {
    let w = &mut aura().w;
    w.n_asp = (n_asp as usize).min(MAX_ASP);
    w.emit_idx.clear();
    w.emit_idx.resize(n_entries as usize, 0);
    w.emit_val.clear();
    w.emit_val.resize(n_entries as usize, 0.0);
}
#[no_mangle] pub extern "C" fn aura_emit_idx_ptr() -> *mut u8 { aura().w.emit_idx.as_mut_ptr() }
#[no_mangle] pub extern "C" fn aura_emit_val_ptr() -> *mut f64 { aura().w.emit_val.as_mut_ptr() }
#[no_mangle] pub extern "C" fn aura_stage_ptr() -> *mut u16 { aura().w.stage.as_mut_ptr() }
#[no_mangle] pub extern "C" fn aura_out_f64_ptr() -> *const f64 { aura().out_f64.as_ptr() }
#[no_mangle] pub extern "C" fn aura_meta_ptr() -> *const i32 { aura().out_meta.as_ptr() }

#[no_mangle] pub extern "C" fn aura_clear_world() { aura().w.clear_world(); }
#[no_mangle] pub extern "C" fn aura_put_uniform(cx: i32, cy: i32, cz: i32, raw_id: u32) { aura().w.put_uniform(cx, cy, cz, raw_id as u16); }
#[no_mangle] pub extern "C" fn aura_put_unloaded(cx: i32, cy: i32, cz: i32) { aura().w.put_unloaded(cx, cy, cz); }
#[no_mangle] pub extern "C" fn aura_put_raw(cx: i32, cy: i32, cz: i32, map_base: u32) { aura().w.put_raw(cx, cy, cz, map_base != 0); }
#[no_mangle] pub extern "C" fn aura_set_cell(x: i32, y: i32, z: i32, raw_id: i32) { aura().w.set_cell(x, y, z, raw_id); }

/// Scan the 20x20x20 voxel region around cell (cx, cy, cz) for emitting blocks (1:1 port of AuraField.compute emitter sum).
/// Writes out_f64[0..n_asp] = raw aspects, [MAX_ASP] = pow, [MAX_ASP+1] = light, [MAX_ASP+2] = emitter count.
#[no_mangle]
pub extern "C" fn aura_scan(cx: i32, cy: i32, cz: i32) -> i32 {
    let st = aura();
    let x0 = (cx - SPAN) * CELL;
    let y0 = (cy - SPAN) * CELL;
    let z0 = (cz - SPAN) * CELL;
    let x1 = (cx + SPAN) * CELL + CELL - 1;
    let y1 = (cy + SPAN) * CELL + CELL - 1;
    let z1 = (cz + SPAN) * CELL + CELL - 1;

    if let Some((mcx, mcy, mcz)) = st.w.check_box(x0, x1, y0, y1, z0, z1) {
        st.out_meta = [STATUS_NEED_SECTION, mcx, mcy, mcz];
        return STATUS_NEED_SECTION;
    }

    let w = &st.w;
    let qx = (cx * CELL) as f64 + (CELL as f64) * 0.5;
    let qy = (cy * CELL) as f64 + (CELL as f64) * 0.5;
    let qz = (cz * CELL) as f64 + (CELL as f64) * 0.5;

    let mut raw = [0.0f64; MAX_ASP];
    let mut n = 0u32;
    let mut light = 0.0f64;
    let mut pow = 0.0f64;

    // Iterate intersecting 16^3 sections so uniform non-emitting sections (air/stone/dirt) skip in O(1)!
    let (scx0, scx1) = (x0 >> 4, x1 >> 4);
    let (scy0, scy1) = (y0 >> 4, y1 >> 4);
    let (scz0, scz1) = (z0 >> 4, z1 >> 4);

    for scy in scy0..=scy1 {
        let sy_lo = y0.max(scy << 4);
        let sy_hi = y1.min((scy << 4) + 15);
        for scz in scz0..=scz1 {
            let sz_lo = z0.max(scz << 4);
            let sz_hi = z1.min((scz << 4) + 15);
            for scx in scx0..=scx1 {
                let s = &w.slots[slot_of(scx, scy, scz)];
                if s.kind == 3 || s.kind == 0 { continue; }
                if s.kind == 1 {
                    let id = s.uni as usize;
                    if id == 0 || id >= N || (w.fl[id] & F_EMIT) == 0 { continue; }
                }
                let sx_lo = x0.max(scx << 4);
                let sx_hi = x1.min((scx << 4) + 15);
                let data_opt = s.data.as_deref();
                let uni = s.uni;
                for y in sy_lo..=sy_hi {
                    let ey = (y as f64) + 0.5 - qy;
                    let ey2 = ey * ey;
                    let y_off = ((y & 15) << 8) as usize;
                    for z in sz_lo..=sz_hi {
                        let ez = (z as f64) + 0.5 - qz;
                        let eyz2 = ey2 + ez * ez;
                        if eyz2 > R_F * R_F { continue; }
                        let yz_off = y_off + (((z & 15) << 4) as usize);
                        for x in sx_lo..=sx_hi {
                            let b = match data_opt {
                                Some(d) => d[yz_off + ((x & 15) as usize)],
                                None => uni,
                            };
                            if b == 0 || b == UNLOADED { continue; }
                            let id = b as usize;
                            if (w.fl[id] & F_EMIT) == 0 { continue; }
                            let ex = (x as f64) + 0.5 - qx;
                            let d2 = ex * ex + eyz2;
                            let d = d2.sqrt();
                            if d > R_F { continue; }
                            let df = d / FALL_F;
                            let wgt = (1.0 - d / R_F) / (1.0 + df * df);
                            let es = w.emit_start[id] as usize;
                            let ee = w.emit_start[id + 1] as usize;
                            for k in es..ee {
                                raw[w.emit_idx[k] as usize] += w.emit_val[k] * wgt;
                            }
                            let ep = w.emit_pow[id];
                            if ep != 0.0 { pow += ep * wgt; }
                            let el = w.emit_light[id];
                            if el != 0.0 {
                                let lv = el - d;
                                if lv > light { light = lv; }
                            }
                            n += 1;
                        }
                    }
                }
            }
        }
    }

    for i in 0..MAX_ASP { st.out_f64[i] = raw[i]; }
    st.out_f64[MAX_ASP] = pow;
    st.out_f64[MAX_ASP + 1] = light;
    st.out_f64[MAX_ASP + 2] = n as f64;
    st.out_meta = [STATUS_OK, 0, 0, 0];
    STATUS_OK
}

/// Start enclosure flood fill (1:1 port of AuraField.enclosure(qx, qy, qz)).
#[no_mangle]
pub extern "C" fn aura_enc_start(qx: f64, qy: f64, qz: f64) {
    let e = &mut aura().enc;
    e.started = false;
    e.qx = qx.floor() as i32;
    e.qy = qy.floor() as i32 - 1;
    e.qz = qz.floor() as i32;
    e.roofed = 0;
    e.visits = 0;
    e.stack.clear();
    e.seen.clear();
}

/// Run enclosure DFS until completion or a missing section.
/// On STATUS_OK writes out_f64[MAX_ASP + 3] = enclosure (0..1).
#[no_mangle]
pub extern "C" fn aura_enc_run() -> i32 {
    let st = aura();
    let w = &st.w;
    let e = &mut st.enc;

    if !e.started {
        if let Some((mcx, mcy, mcz)) = w.check_box(e.qx, e.qx, e.qy - 1, e.qy + 2, e.qz, e.qz) {
            st.out_meta = [STATUS_NEED_SECTION, mcx, mcy, mcz];
            return STATUS_NEED_SECTION;
        }
        let mut found = false;
        for &dy in &[0, -1, 1, 2] {
            if !w.wallish(w.get_cell(e.qx, e.qy + dy, e.qz)) {
                e.qy += dy;
                found = true;
                break;
            }
        }
        e.started = true;
        if !found {
            st.out_f64[MAX_ASP + 3] = 0.0;
            st.out_meta = [STATUS_OK, 0, 0, 0];
            return STATUS_OK;
        }
        e.stack.push((e.qx, e.qy, e.qz));
    }

    while let Some(&(x, y, z)) = e.stack.last() {
        // Pre-check all sections touched by roof scan (y+1..y+12) and N6 neighbors (x±1, y±1, z±1)
        if let Some((mcx, mcy, mcz)) = w.check_box(x - 1, x + 1, y - 1, y + 12, z - 1, z + 1) {
            st.out_meta = [STATUS_NEED_SECTION, mcx, mcy, mcz];
            return STATUS_NEED_SECTION;
        }
        e.stack.pop();
        let k = pack_xyz(x, y, z);
        if !e.seen.insert(k) { continue; }
        e.visits += 1;

        let mut roof = false;
        for u in 1..=12 {
            let b = w.get_cell(x, y + u, z);
            if b < 0 || w.opaque(b) {
                roof = true;
                break;
            }
        }
        if !roof {
            st.out_f64[MAX_ASP + 3] = 0.35 * (e.roofed as f64) / (e.visits as f64);
            st.out_meta = [STATUS_OK, 0, 0, 0];
            return STATUS_OK;
        }
        e.roofed += 1;
        if e.visits >= 512 {
            st.out_f64[MAX_ASP + 3] = 0.5;
            st.out_meta = [STATUS_OK, 0, 0, 0];
            return STATUS_OK;
        }
        for &(dx, dy, dz) in &N6 {
            let (nx, ny, nz) = (x + dx, y + dy, z + dz);
            if !w.wallish(w.get_cell(nx, ny, nz)) && !e.seen.contains(pack_xyz(nx, ny, nz)) {
                e.stack.push((nx, ny, nz));
            }
        }
    }

    st.out_f64[MAX_ASP + 3] = if e.visits >= 4 { 1.0 } else { 0.3 };
    st.out_meta = [STATUS_OK, 0, 0, 0];
    STATUS_OK
}
