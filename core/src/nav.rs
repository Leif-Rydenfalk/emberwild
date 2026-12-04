//! Mob AI & Villager A* Pathfinding + Path Smoothing kernels (1:1 Rust/WASM port of
//! src/systems/parity/ai/nav.js and src/villagers/path.js).
//!
//! Flat C ABI, zero JS callbacks during search:
//! - Maintains a direct-mapped 16x16x16 section cache (4096 slots, O(1) gen clear, recycled 8 KB buffers).
//! - Before popping the next heap node, checks that every 16^3 section touched by expanding that node is
//!   cached. On a cache miss, returns STATUS_NEED_SECTION with (miss_cx, miss_cy, miss_cz) WITHOUT
//!   popping the node; JS bulk-copies that single section into wasm memory and re-enters.
//! - Uses identical f64 heuristics, identical binary min-heap sift-up/sift-down tie-breaking, identical
//!   neighbor iteration order, and identical block-flag tables so paths are 1:1 identical to JS.
#![allow(static_mut_refs)]

const N: usize = 65536;
const SV: usize = 4096;
const SLOTS: usize = 16 * 16 * 16;
const UNLOADED: u16 = 0xFFFF;
const NO_PARENT: u32 = u32::MAX;
const MAX_SEARCHES: usize = 256;

pub const STATUS_OK: i32 = 0;
pub const STATUS_NEED_SECTION: i32 = 1;

// nav.js profile bitflags
const PF_CLIMB: u32 = 1;
const PF_SWIM: u32 = 2;
const PF_DOOR_OPEN: u32 = 4;
const PF_DOOR_BREAK: u32 = 8;
const PF_NO_GAP: u32 = 16;
const PF_WIDE: u32 = 32;

// nav.js per-id flags (fl[id])
const F_HAZARD: u8 = 1;
const F_WATER: u8 = 2;
const F_FLOOR: u8 = 4;
const F_CLIMB: u8 = 8;
const F_DOOR: u8 = 16;
const F_LOW: u8 = 32;
const F_SOLID: u8 = 64;
const F_LIQUID: u8 = 128;

// extra per-id flags (ex[id])
const E_DOOR_OPEN: u8 = 1;
const E_TRAPDOOR: u8 = 2;
const E_FOLK_BLOCKS: u8 = 4;
const E_FOLK_FLOOR_OK: u8 = 8;

const ORTHO: [(i32, i32, f64); 4] = [(1, 0, 1.0), (-1, 0, 1.0), (0, 1, 1.0), (0, -1, 1.0)];
const FP2: [(i32, i32); 4] = [(0, 0), (1, 0), (0, 1), (1, 1)];
const CARD4: [(i32, i32); 4] = [(1, 0), (-1, 0), (0, 1), (0, -1)];
const FOLK_DY: [i32; 4] = [0, 1, -1, -2];

#[inline(always)]
fn slot_of(cx: i32, cy: i32, cz: i32) -> usize {
    ((cx & 15) | ((cy & 15) << 4) | ((cz & 15) << 8)) as usize
}

#[inline(always)]
fn nav_key(x: i32, y: i32, z: i32) -> u64 {
    let xz = ((x & 0x3ff) as u64) | (((z & 0x3ff) as u64) << 10);
    (xz << 12) | ((y.wrapping_add(2048) & 0xfff) as u64)
}

#[inline(always)]
fn folk_key(x: i32, y: i32, z: i32) -> u64 {
    (((x as i64 + 32768) * 65536 + (z as i64 + 32768)) * 512 + (y as i64 + 128)) as u64
}

// Fast open-addressed u64 -> (f64, u32) table with O(1) generation clear and zero SipHash overhead.
struct SeenMap {
    keys: Vec<u64>,
    vals: Vec<f64>,
    aux: Vec<u32>,
    gens: Vec<u32>,
    gen: u32,
    len: usize,
    mask: usize,
}

impl SeenMap {
    fn new(cap_pow2: usize) -> Self {
        let cap = cap_pow2.max(64).next_power_of_two();
        Self {
            keys: vec![0; cap],
            vals: vec![0.0; cap],
            aux: vec![NO_PARENT; cap],
            gens: vec![0; cap],
            gen: 1,
            len: 0,
            mask: cap - 1,
        }
    }

    fn clear(&mut self) {
        self.len = 0;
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

    fn grow(&mut self) {
        let new_cap = self.keys.len() * 2;
        let new_mask = new_cap - 1;
        let mut nk = vec![0u64; new_cap];
        let mut nv = vec![0.0f64; new_cap];
        let mut na = vec![NO_PARENT; new_cap];
        let mut ng = vec![0u32; new_cap];
        let g = self.gen;
        for i in 0..self.keys.len() {
            if self.gens[i] == g {
                let k = self.keys[i];
                let mut j = Self::hash(k, new_mask);
                while ng[j] == g {
                    j = (j + 1) & new_mask;
                }
                nk[j] = k;
                nv[j] = self.vals[i];
                na[j] = self.aux[i];
                ng[j] = g;
            }
        }
        self.keys = nk;
        self.vals = nv;
        self.aux = na;
        self.gens = ng;
        self.mask = new_mask;
    }

    #[inline(always)]
    fn get(&self, k: u64) -> Option<f64> {
        let g = self.gen;
        let mut i = Self::hash(k, self.mask);
        loop {
            if self.gens[i] != g {
                return None;
            }
            if self.keys[i] == k {
                return Some(self.vals[i]);
            }
            i = (i + 1) & self.mask;
        }
    }

    #[inline(always)]
    fn get_aux(&self, k: u64) -> u32 {
        let g = self.gen;
        let mut i = Self::hash(k, self.mask);
        loop {
            if self.gens[i] != g {
                return NO_PARENT;
            }
            if self.keys[i] == k {
                return self.aux[i];
            }
            i = (i + 1) & self.mask;
        }
    }

    #[inline(always)]
    fn insert(&mut self, k: u64, v: f64) {
        self.insert_aux(k, v, NO_PARENT);
    }

    #[inline(always)]
    fn insert_aux(&mut self, k: u64, v: f64, a: u32) {
        if (self.len + 1) * 10 >= self.keys.len() * 7 {
            self.grow();
        }
        let g = self.gen;
        let mut i = Self::hash(k, self.mask);
        loop {
            if self.gens[i] != g {
                self.keys[i] = k;
                self.vals[i] = v;
                self.aux[i] = a;
                self.gens[i] = g;
                self.len += 1;
                return;
            }
            if self.keys[i] == k {
                self.vals[i] = v;
                self.aux[i] = a;
                return;
            }
            i = (i + 1) & self.mask;
        }
    }
}

// Same binary min-heap sift-up / sift-down tie-breaking as nav.js & villagers/path.js
struct MinHeap {
    data: Vec<(f64, u32)>,
}

impl MinHeap {
    fn new() -> Self { Self { data: Vec::with_capacity(256) } }
    fn clear(&mut self) { self.data.clear(); }
    #[inline(always)] fn is_empty(&self) -> bool { self.data.is_empty() }
    #[inline(always)] fn peek_idx(&self) -> u32 { self.data[0].1 }

    #[inline(always)]
    fn push(&mut self, f: f64, idx: u32) {
        self.data.push((f, idx));
        let mut i = self.data.len() - 1;
        while i > 0 {
            let p = (i - 1) >> 1;
            if self.data[p].0 <= self.data[i].0 { break; }
            self.data.swap(p, i);
            i = p;
        }
    }

    #[inline(always)]
    fn pop(&mut self) -> u32 {
        let top = self.data[0].1;
        let last = self.data.pop().unwrap();
        let len = self.data.len();
        if len > 0 {
            self.data[0] = last;
            let mut i = 0usize;
            loop {
                let a = 2 * i + 1;
                let b = a + 1;
                let mut m = i;
                if a < len && self.data[a].0 < self.data[m].0 { m = a; }
                if b < len && self.data[b].0 < self.data[m].0 { m = b; }
                if m == i { break; }
                self.data.swap(i, m);
                i = m;
            }
        }
        top
    }
}

#[derive(Clone, Copy)]
struct Node {
    x: i32,
    y: i32,
    z: i32,
    g: f64,
    up: u32,
    jump: u8,
}

struct MobSearch {
    active: bool,
    stamp: u32,
    gx: i32,
    gy: i32,
    gz: i32,
    prof_h: i32,
    max_fall: i32,
    flags: u32,
    total: u32,
    n: u32,
    best: u32,
    best_h: f64,
    done: bool,
    over: bool,
    ver: u32,
    nodes: Vec<Node>,
    heap: MinHeap,
    seen: SeenMap,
}

impl MobSearch {
    fn new() -> Self {
        Self {
            active: false,
            stamp: 0,
            gx: 0, gy: 0, gz: 0,
            prof_h: 2, max_fall: 3, flags: 0,
            total: 0, n: 0, best: 0, best_h: 0.0,
            done: false, over: false, ver: 0,
            nodes: Vec::with_capacity(256),
            heap: MinHeap::new(),
            seen: SeenMap::new(1024),
        }
    }

    #[inline(always)]
    fn h(&self, x: i32, y: i32, z: i32) -> f64 {
        ((x - self.gx).abs() + (z - self.gz).abs()) as f64 * 1.05 + (y - self.gy).abs() as f64 * 1.2
    }
}

#[derive(Clone, Copy)]
struct FolkNode {
    x: i32,
    y: i32,
    z: i32,
    g: f64,
}

struct FolkSearch {
    active: bool,
    gx: i32,
    gy: i32,
    gz: i32,
    max: u32,
    n: u32,
    reach: f64,
    best: u32,
    best_h: f64,
    reached: Option<u32>,
    nodes: Vec<FolkNode>,
    heap: MinHeap,
    cost: SeenMap,
    avoid: SeenMap,
    has_avoid: bool,
}

impl FolkSearch {
    fn new() -> Self {
        Self {
            active: false,
            gx: 0, gy: 0, gz: 0,
            max: 600, n: 0, reach: 1.5,
            best: 0, best_h: 0.0, reached: None,
            nodes: Vec::with_capacity(512),
            heap: MinHeap::new(),
            cost: SeenMap::new(2048),
            avoid: SeenMap::new(64),
            has_avoid: false,
        }
    }

    #[inline(always)]
    fn h(&self, x: i32, y: i32, z: i32) -> f64 {
        ((x - self.gx).abs() + (z - self.gz).abs() + (y - self.gy).abs()) as f64
    }

    #[inline(always)]
    fn done(&self, x: i32, y: i32, z: i32) -> bool {
        let dx = (x - self.gx).abs();
        let dz = (z - self.gz).abs();
        let m = if dx > dz { dx } else { dz };
        (m as f64) <= self.reach && (y - self.gy).abs() <= 2
    }
}

struct Slot {
    tag: (i32, i32, i32),
    gen: u32,
    kind: u8, // 0 = empty, 1 = uniform, 2 = raw, 3 = unloaded
    uni: u16,
    data: Option<Box<[u16; SV]>>,
}

pub struct NavWorld {
    base: Vec<u16>,
    fl: Vec<u8>,
    ex: Vec<u8>,
    stage: Vec<u16>,
    gen: u32,
    slots: Vec<Slot>,
    pool: Vec<Box<[u16; SV]>>,
}

pub struct NavState {
    w: NavWorld,
    path_io: Vec<i32>,
    avoid_io: Vec<f64>,
    out_meta: [i32; 8],
    searches: Vec<MobSearch>,
    stamp: u32,
    folk: FolkSearch,
}

static mut NAV: *mut NavState = core::ptr::null_mut();

fn nav() -> &'static mut NavState {
    unsafe {
        if NAV.is_null() {
            let slots = (0..SLOTS)
                .map(|_| Slot { tag: (0, 0, 0), gen: 0, kind: 0, uni: 0, data: None })
                .collect();
            NAV = Box::into_raw(Box::new(NavState {
                w: NavWorld {
                    base: (0..N as u32).map(|i| i as u16).collect(),
                    fl: vec![0; N],
                    ex: vec![0; N],
                    stage: vec![0; SV],
                    gen: 1,
                    slots,
                    pool: Vec::new(),
                },
                path_io: Vec::with_capacity(1024),
                avoid_io: Vec::with_capacity(64),
                out_meta: [0; 8],
                searches: Vec::with_capacity(32),
                stamp: 0,
                folk: FolkSearch::new(),
            }));
        }
        &mut *NAV
    }
}

impl NavWorld {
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

    // check if every section intersecting [x0..=x1] x [y0..=y1] x [z0..=z1] is cached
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

    fn invalidate_section(&mut self, cx: i32, cy: i32, cz: i32) {
        let s = &mut self.slots[slot_of(cx, cy, cz)];
        if s.gen == self.gen && s.tag == (cx, cy, cz) {
            s.kind = 0;
            if let Some(d) = s.data.take() { self.pool.push(d); }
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
    fn tf(&self, id: i32) -> u8 {
        if id > 0 && (id as usize) < N { self.fl[id as usize] } else { 0 }
    }

    #[inline(always)]
    fn passable(&self, id: i32, flags: u32) -> bool {
        if id == 0 { return true; }
        if id < 0 { return false; }
        let uid = id as usize;
        if uid >= N { return true; }
        let f = self.fl[uid];
        if (f & F_HAZARD) != 0 { return false; }
        let ex = self.ex[uid];
        if (f & F_DOOR) != 0 {
            return (ex & E_DOOR_OPEN) != 0 || (flags & (PF_DOOR_OPEN | PF_DOOR_BREAK)) != 0;
        }
        if (ex & E_TRAPDOOR) != 0 { return true; }
        if (f & F_CLIMB) != 0 { return true; }
        if (f & F_LIQUID) != 0 { return (flags & PF_SWIM) != 0; }
        (f & F_SOLID) == 0 || (f & F_LOW) != 0
    }

    #[inline(always)]
    fn floor_at(&self, x: i32, y: i32, z: i32) -> bool {
        let f = self.tf(self.get_cell(x, y - 1, z));
        (f & F_FLOOR) != 0 && (f & F_HAZARD) == 0
    }

    #[inline(always)]
    fn climbable(&self, x: i32, y: i32, z: i32) -> bool {
        (self.tf(self.get_cell(x, y, z)) & F_CLIMB) != 0
    }

    #[inline(always)]
    fn liquid_water(&self, id: i32) -> bool {
        (self.tf(id) & F_WATER) != 0
    }

    #[inline(always)]
    fn pass_at(&self, x: i32, y: i32, z: i32, flags: u32) -> bool {
        if (flags & PF_WIDE) == 0 {
            return self.passable(self.get_cell(x, y, z), flags);
        }
        for &(a, b) in &FP2 {
            if !self.passable(self.get_cell(x + a, y, z + b), flags) { return false; }
        }
        true
    }

    #[inline(always)]
    fn headroom(&self, x: i32, y: i32, z: i32, prof_h: i32, flags: u32) -> bool {
        for k in 0..prof_h {
            if !self.pass_at(x, y + k, z, flags) { return false; }
        }
        true
    }

    #[inline(always)]
    fn standable1(&self, x: i32, y: i32, z: i32, prof_h: i32, flags: u32) -> bool {
        for k in 0..prof_h {
            if !self.passable(self.get_cell(x, y + k, z), flags) { return false; }
        }
        if self.floor_at(x, y, z) { return true; }
        if (flags & PF_SWIM) != 0 && self.liquid_water(self.get_cell(x, y, z)) { return true; }
        if self.climbable(x, y, z) { return true; }
        if (flags & PF_CLIMB) != 0 {
            for &(dx, dz) in &CARD4 {
                if (self.tf(self.get_cell(x + dx, y, z + dz)) & F_SOLID) != 0 { return true; }
            }
        }
        false
    }

    #[inline(always)]
    fn standable(&self, x: i32, y: i32, z: i32, prof_h: i32, flags: u32) -> bool {
        if (flags & PF_WIDE) == 0 {
            return self.standable1(x, y, z, prof_h, flags);
        }
        let mut ok = false;
        for &(a, b) in &FP2 {
            for k in 0..prof_h {
                if !self.passable(self.get_cell(x + a, y + k, z + b), flags) { return false; }
            }
            if !ok && self.standable1(x + a, y, z + b, prof_h, flags) { ok = true; }
        }
        ok
    }

    // villagers/path.js + mobs/folk.js rules
    #[inline(always)]
    fn folk_blocks(&self, id: i32) -> bool {
        if id < 0 { return true; }
        if id == 0 { return false; }
        let uid = id as usize;
        if uid >= N { return false; }
        (self.ex[uid] & E_FOLK_BLOCKS) != 0
    }

    #[inline(always)]
    fn folk_floor_ok(&self, id: i32) -> bool {
        if id <= 0 { return false; }
        let uid = id as usize;
        if uid >= N { return false; }
        (self.ex[uid] & E_FOLK_FLOOR_OK) != 0
    }

    #[inline(always)]
    fn folk_standable(&self, x: i32, y: i32, z: i32) -> bool {
        !self.folk_blocks(self.get_cell(x, y, z))
            && !self.folk_blocks(self.get_cell(x, y + 1, z))
            && self.folk_floor_ok(self.get_cell(x, y - 1, z))
    }

    fn clear_line(&self, x0: i32, y: i32, z0: i32, x1: i32, z1: i32, prof_h: i32, flags: u32, hw: f64) -> bool {
        let dx = (x1 - x0) as f64;
        let dz = (z1 - z0) as f64;
        let l = dx.hypot(dz);
        let n = (l * 2.0).ceil() as i32;
        let sw = (if hw != 0.0 { hw } else { 0.3 }) + 0.02;
        let denom = if l != 0.0 { l } else { 1.0 };
        let px = -dz / denom * sw;
        let pz = dx / denom * sw;
        let nf = n as f64;
        for i in 1..=n {
            let t = (i as f64) / nf;
            let x = (x0 as f64) + 0.5 + dx * t;
            let z = (z0 as f64) + 0.5 + dz * t;
            if !self.standable((x + px).floor() as i32, y, (z + pz).floor() as i32, prof_h, flags)
                || !self.standable((x - px).floor() as i32, y, (z - pz).floor() as i32, prof_h, flags)
            {
                return false;
            }
            if (self.tf(self.get_cell(x.floor() as i32, y, z.floor() as i32)) & F_DOOR) != 0 {
                return false;
            }
        }
        true
    }
}

// ================================================================ C ABI exports

#[no_mangle] pub extern "C" fn nav_base_ptr() -> *mut u16 { nav().w.base.as_mut_ptr() }
#[no_mangle] pub extern "C" fn nav_fl_ptr() -> *mut u8 { nav().w.fl.as_mut_ptr() }
#[no_mangle] pub extern "C" fn nav_ex_ptr() -> *mut u8 { nav().w.ex.as_mut_ptr() }
#[no_mangle] pub extern "C" fn nav_stage_ptr() -> *mut u16 { nav().w.stage.as_mut_ptr() }
#[no_mangle] pub extern "C" fn nav_meta_ptr() -> *const i32 { nav().out_meta.as_ptr() }

#[no_mangle]
pub extern "C" fn nav_path_buf(len_i32: u32) -> *mut i32 {
    let s = nav();
    if s.path_io.len() < len_i32 as usize {
        s.path_io.resize(len_i32 as usize, 0);
    }
    s.path_io.as_mut_ptr()
}

#[no_mangle]
pub extern "C" fn nav_avoid_buf(len_f64: u32) -> *mut f64 {
    let s = nav();
    if s.avoid_io.len() < len_f64 as usize {
        s.avoid_io.resize(len_f64 as usize, 0.0);
    }
    s.avoid_io.as_mut_ptr()
}

#[no_mangle] pub extern "C" fn nav_clear_world() { nav().w.clear_world(); }
#[no_mangle] pub extern "C" fn nav_put_uniform(cx: i32, cy: i32, cz: i32, raw_id: u32) { nav().w.put_uniform(cx, cy, cz, raw_id as u16); }
#[no_mangle] pub extern "C" fn nav_put_unloaded(cx: i32, cy: i32, cz: i32) { nav().w.put_unloaded(cx, cy, cz); }
#[no_mangle] pub extern "C" fn nav_put_raw(cx: i32, cy: i32, cz: i32, map_base: u32) { nav().w.put_raw(cx, cy, cz, map_base != 0); }
#[no_mangle] pub extern "C" fn nav_set_cell(x: i32, y: i32, z: i32, raw_id: i32) { nav().w.set_cell(x, y, z, raw_id); }
#[no_mangle] pub extern "C" fn nav_invalidate_section(cx: i32, cy: i32, cz: i32) { nav().w.invalidate_section(cx, cy, cz); }

// ---------- Mob resumable A* (src/systems/parity/ai/nav.js) ----------

#[no_mangle]
pub extern "C" fn nav_start_search(
    fx: i32, fy: i32, fz: i32,
    gx: i32, gy: i32, gz: i32,
    prof_h: i32, max_fall: i32, flags: u32, total: u32,
) -> u32 {
    let st = nav();
    st.stamp = st.stamp.wrapping_add(1);
    let stamp = st.stamp;

    // Pick a free slot, grow up to MAX_SEARCHES, or recycle the oldest active slot
    let idx = if let Some(i) = st.searches.iter().position(|s| !s.active) {
        i
    } else if st.searches.len() < MAX_SEARCHES {
        st.searches.push(MobSearch::new());
        st.searches.len() - 1
    } else {
        let mut oldest = 0usize;
        let mut best_age = 0u32;
        for (i, s) in st.searches.iter().enumerate() {
            let age = stamp.wrapping_sub(s.stamp);
            if age >= best_age { best_age = age; oldest = i; }
        }
        oldest
    };

    let s = &mut st.searches[idx];
    s.active = true;
    s.stamp = stamp;
    s.gx = gx; s.gy = gy; s.gz = gz;
    s.prof_h = prof_h.max(1);
    s.max_fall = max_fall.max(0);
    s.flags = flags;
    s.total = total;
    s.n = 0;
    s.best = 0;
    s.done = false;
    s.over = false;
    s.ver = 0;
    s.nodes.clear();
    s.heap.clear();
    s.seen.clear();

    let h0 = s.h(fx, fy, fz);
    s.best_h = h0;
    s.nodes.push(Node { x: fx, y: fy, z: fz, g: 0.0, up: NO_PARENT, jump: 0 });
    s.heap.push(h0, 0);
    s.seen.insert(nav_key(fx, fy, fz), 0.0);
    idx as u32
}

#[no_mangle]
pub extern "C" fn nav_free_search(handle: u32) {
    let st = nav();
    if let Some(s) = st.searches.get_mut(handle as usize) {
        s.active = false;
    }
}

/// Expands up to `lim` more nodes for search `handle`.
/// Writes out_meta = [status, spent, done, over, ver, miss_cx, miss_cy, miss_cz] and returns status.
#[no_mangle]
pub extern "C" fn nav_step_search(handle: u32, lim: u32) -> i32 {
    let st = nav();
    let idx = handle as usize;
    if idx >= st.searches.len() || !st.searches[idx].active {
        st.out_meta = [STATUS_OK, 0, 0, 1, 0, 0, 0, 0];
        return STATUS_OK;
    }
    st.stamp = st.stamp.wrapping_add(1);
    let stamp = st.stamp;

    let world = &st.w;
    let s = &mut st.searches[idx];
    s.stamp = stamp;

    let mut n = 0u32;
    let wide = if (s.flags & PF_WIDE) != 0 { 1 } else { 0 };
    let reach_xz = 3; // covers 1-block gap jump (2) + climb neighbor (1)

    while !s.heap.is_empty() && n < lim && !s.done {
        let peek_i = s.heap.peek_idx() as usize;
        let c = s.nodes[peek_i];

        // Pre-check every 16^3 section that expanding `c` could read BEFORE popping it
        if let Some((mcx, mcy, mcz)) = world.check_box(
            c.x - reach_xz,
            c.x + reach_xz + wide,
            c.y - s.max_fall - 2,
            c.y + s.prof_h + 2,
            c.z - reach_xz,
            c.z + reach_xz + wide,
        ) {
            s.n += n;
            st.out_meta = [
                STATUS_NEED_SECTION,
                n as i32,
                s.done as i32,
                s.over as i32,
                s.ver as i32,
                mcx, mcy, mcz,
            ];
            return STATUS_NEED_SECTION;
        }

        let ci = s.heap.pop();
        n += 1;
        let hc = s.h(c.x, c.y, c.z);
        if hc < s.best_h {
            s.best_h = hc;
            s.best = ci;
            s.ver += 1;
        }
        if (c.x - s.gx).abs() <= 1 && (c.z - s.gz).abs() <= 1 && (c.y - s.gy).abs() <= 1 {
            s.best = ci;
            s.done = true;
            s.ver += 1;
            break;
        }

        let ph = s.prof_h;
        let fl = s.flags;
        let mf = s.max_fall;

        for &(dx, dz, dc) in &ORTHO {
            let nx = c.x + dx;
            let nz = c.z + dz;
            let mut ny: Option<i32> = None;
            let mut extra = 0.0f64;

            if world.standable(nx, c.y, nz, ph, fl) {
                ny = Some(c.y);
            } else if world.pass_at(c.x, c.y + ph, c.z, fl) && world.standable(nx, c.y + 1, nz, ph, fl) {
                ny = Some(c.y + 1);
                extra = 0.5;
            } else if world.headroom(nx, c.y, nz, ph, fl) {
                let mut drop = 0i32;
                let mut fy = c.y - 1;
                let fy_min = c.y - mf - 1;
                while fy >= fy_min {
                    drop += 1;
                    if !world.pass_at(nx, fy + 1, nz, fl) { break; }
                    if world.standable(nx, fy, nz, ph, fl) {
                        if drop <= mf {
                            ny = Some(fy);
                            extra = (drop as f64) * 0.3;
                        }
                        break;
                    }
                    fy -= 1;
                }
                if ny.is_none() && (fl & PF_NO_GAP) == 0 {
                    let jx = nx + dx;
                    let jz = nz + dz;
                    if world.pass_at(nx, c.y, nz, fl)
                        && world.pass_at(nx, c.y + 1, nz, fl)
                        && world.standable(jx, c.y, jz, ph, fl)
                    {
                        let k = nav_key(jx, c.y, jz);
                        let gg = c.g + 2.5;
                        if gg < s.seen.get(k).unwrap_or(f64::INFINITY) {
                            s.seen.insert(k, gg);
                            let ni = s.nodes.len() as u32;
                            let f = gg + s.h(jx, c.y, jz);
                            s.nodes.push(Node { x: jx, y: c.y, z: jz, g: gg, up: ci, jump: 1 });
                            s.heap.push(f, ni);
                        }
                    }
                }
            }

            if (fl & PF_CLIMB) != 0 || world.climbable(c.x, c.y, c.z) {
                if world.standable(c.x, c.y + 1, c.z, ph, fl) && (world.climbable(c.x, c.y, c.z) || (fl & PF_CLIMB) != 0) {
                    let k = nav_key(c.x, c.y + 1, c.z);
                    let gg = c.g + 1.2;
                    if gg < s.seen.get(k).unwrap_or(f64::INFINITY) {
                        s.seen.insert(k, gg);
                        let ni = s.nodes.len() as u32;
                        let f = gg + s.h(c.x, c.y + 1, c.z);
                        s.nodes.push(Node { x: c.x, y: c.y + 1, z: c.z, g: gg, up: ci, jump: 0 });
                        s.heap.push(f, ni);
                    }
                }
            }

            let Some(ny_v) = ny else { continue; };
            let mut cost = dc + extra;
            let cell = world.get_cell(nx, ny_v, nz);
            if world.liquid_water(cell) { cost += 1.5; }
            if (world.tf(cell) & F_DOOR) != 0 { cost += 1.0; }
            let k = nav_key(nx, ny_v, nz);
            let gg = c.g + cost;
            if gg < s.seen.get(k).unwrap_or(f64::INFINITY) {
                s.seen.insert(k, gg);
                let ni = s.nodes.len() as u32;
                let f = gg + s.h(nx, ny_v, nz);
                s.nodes.push(Node { x: nx, y: ny_v, z: nz, g: gg, up: ci, jump: 0 });
                s.heap.push(f, ni);
            }
        }
    }

    s.n += n;
    if !s.done && (s.heap.is_empty() || s.n >= s.total) {
        s.over = true;
    }
    st.out_meta = [
        STATUS_OK,
        n as i32,
        s.done as i32,
        s.over as i32,
        s.ver as i32,
        0, 0, 0,
    ];
    STATUS_OK
}

/// Writes the current best path [x, y, z, jump, ...] into nav_path_buf and returns waypoint count (0 = none).
#[no_mangle]
pub extern "C" fn nav_result_path(handle: u32) -> u32 {
    let st = nav();
    let idx = handle as usize;
    if idx >= st.searches.len() || !st.searches[idx].active { return 0; }
    let s = &st.searches[idx];
    if s.best == 0 { return 0; }

    let mut count = 0usize;
    let mut cur = s.best;
    while cur != NO_PARENT && s.nodes[cur as usize].up != NO_PARENT {
        count += 1;
        cur = s.nodes[cur as usize].up;
    }
    if count == 0 { return 0; }

    st.path_io.resize(count * 4, 0);
    cur = s.best;
    let mut pos = count;
    while cur != NO_PARENT && s.nodes[cur as usize].up != NO_PARENT {
        pos -= 1;
        let nd = s.nodes[cur as usize];
        let o = pos * 4;
        st.path_io[o] = nd.x;
        st.path_io[o + 1] = nd.y;
        st.path_io[o + 2] = nd.z;
        st.path_io[o + 3] = nd.jump as i32;
        cur = nd.up;
    }
    count as u32
}

/// Smooths the `len` waypoints currently in nav_path_buf ([x, y, z, jump, ...]) in place.
/// Returns STATUS_OK (with out_meta[1] = new waypoint count) or STATUS_NEED_SECTION.
#[no_mangle]
pub extern "C" fn nav_smooth(
    fx: i32, fy: i32, fz: i32,
    len: u32,
    prof_h: i32, flags: u32, hw: f64,
) -> i32 {
    let st = nav();
    let n = len as usize;
    if n < 3 {
        st.out_meta = [STATUS_OK, n as i32, 0, 0, 0, 0, 0, 0];
        return STATUS_OK;
    }
    let wide = if (flags & PF_WIDE) != 0 { 1 } else { 0 };
    let ph = prof_h.max(1);

    // Pre-check bounding box of all waypoints + shoulder margin
    let (mut x0, mut x1) = (fx, fx);
    let (mut y0, mut y1) = (fy, fy);
    let (mut z0, mut z1) = (fz, fz);
    for k in 0..n {
        let o = k * 4;
        let (wx, wy, wz) = (st.path_io[o], st.path_io[o + 1], st.path_io[o + 2]);
        if wx < x0 { x0 = wx; } if wx > x1 { x1 = wx; }
        if wy < y0 { y0 = wy; } if wy > y1 { y1 = wy; }
        if wz < z0 { z0 = wz; } if wz > z1 { z1 = wz; }
    }
    if let Some((mcx, mcy, mcz)) = st.w.check_box(
        x0 - 2, x1 + 2 + wide,
        y0 - 1, y1 + ph + 1,
        z0 - 2, z1 + 2 + wide,
    ) {
        st.out_meta = [STATUS_NEED_SECTION, 0, 0, 0, 0, mcx, mcy, mcz];
        return STATUS_NEED_SECTION;
    }

    let mut out_len = 0usize;
    let (mut ax, mut ay, mut az) = (fx, fy, fz);
    let mut i = 0usize;
    while i < n {
        let mut j = i;
        let k_hi = (n - 1).min(i + 8);
        let mut k = k_hi;
        while k > i {
            let ko = k * 4;
            let (wx, wy, wz, wj) = (st.path_io[ko], st.path_io[ko + 1], st.path_io[ko + 2], st.path_io[ko + 3]);
            if wy == ay && wj == 0 {
                let mut flat = true;
                for m in i..=k {
                    let mo = m * 4;
                    if st.path_io[mo + 1] != ay || st.path_io[mo + 3] != 0 {
                        flat = false;
                        break;
                    }
                }
                if flat && st.w.clear_line(ax, ay, az, wx, wz, ph, flags, hw) {
                    j = k;
                    break;
                }
            }
            k -= 1;
        }
        let jo = j * 4;
        let oo = out_len * 4;
        let (jx, jy, jz, jj) = (st.path_io[jo], st.path_io[jo + 1], st.path_io[jo + 2], st.path_io[jo + 3]);
        st.path_io[oo] = jx;
        st.path_io[oo + 1] = jy;
        st.path_io[oo + 2] = jz;
        st.path_io[oo + 3] = jj;
        out_len += 1;
        ax = jx; ay = jy; az = jz;
        i = j + 1;
    }

    st.out_meta = [STATUS_OK, out_len as i32, 0, 0, 0, 0, 0, 0];
    STATUS_OK
}

// ---------- Villager A* (src/villagers/path.js) ----------

#[no_mangle]
pub extern "C" fn nav_folk_start(
    fx: i32, fy: i32, fz: i32,
    gx: i32, gy: i32, gz: i32,
    max: u32, reach: f64, avoid_len: u32,
) {
    let st = nav();
    let f = &mut st.folk;
    f.active = true;
    f.gx = gx; f.gy = gy; f.gz = gz;
    f.max = max;
    f.n = 0;
    f.reach = reach;
    f.best = 0;
    f.reached = None;
    f.nodes.clear();
    f.heap.clear();
    f.cost.clear();
    f.avoid.clear();
    f.has_avoid = avoid_len > 0;
    if avoid_len > 0 {
        for i in 0..avoid_len as usize {
            let k = st.avoid_io[i] as i64 as u64;
            f.avoid.insert(k, 1.0);
        }
    }
    let h0 = f.h(fx, fy, fz);
    f.best_h = h0;
    f.nodes.push(FolkNode { x: fx, y: fy, z: fz, g: 0.0 });
    f.cost.insert_aux(folk_key(fx, fy, fz), 0.0, NO_PARENT);
    f.heap.push(h0, 0);
}

/// Runs villager A* until completion, budget exhaustion, or a missing section.
/// out_meta = [status, waypoint_count, is_partial, 0, 0, miss_cx, miss_cy, miss_cz].
/// Waypoints are written to nav_path_buf as [x, y, z, ...].
#[no_mangle]
pub extern "C" fn nav_folk_run() -> i32 {
    let st = nav();
    let world = &st.w;
    let f = &mut st.folk;

    while !f.heap.is_empty() && f.n < f.max {
        let peek_i = f.heap.peek_idx() as usize;
        let cur = f.nodes[peek_i];

        if let Some((mcx, mcy, mcz)) = world.check_box(
            cur.x - 1, cur.x + 1,
            cur.y - 3, cur.y + 2,
            cur.z - 1, cur.z + 1,
        ) {
            st.out_meta = [STATUS_NEED_SECTION, 0, 0, 0, 0, mcx, mcy, mcz];
            return STATUS_NEED_SECTION;
        }

        f.n += 1;
        let ci = f.heap.pop();
        let ck = folk_key(cur.x, cur.y, cur.z);
        let g0 = f.cost.get(ck).unwrap_or(cur.g);
        let hh = f.h(cur.x, cur.y, cur.z);
        if hh < f.best_h {
            f.best_h = hh;
            f.best = ci;
        }
        if f.done(cur.x, cur.y, cur.z) {
            f.reached = Some(ci);
            break;
        }

        for &(dx, dz) in &CARD4 {
            let nx = cur.x + dx;
            let nz = cur.z + dz;
            for &dy in &FOLK_DY {
                let ny = cur.y + dy;
                if dy == 1 && world.folk_blocks(world.get_cell(cur.x, cur.y + 2, cur.z)) {
                    continue;
                }
                if !world.folk_standable(nx, ny, nz) {
                    continue;
                }
                let k = folk_key(nx, ny, nz);
                let mut c = g0 + 1.0 + if dy != 0 { 0.5 } else { 0.0 };
                if f.has_avoid && f.avoid.get(k).is_some() {
                    c += 12.0;
                }
                if c < f.cost.get(k).unwrap_or(f64::INFINITY) {
                    f.cost.insert_aux(k, c, ci);
                    let ni = f.nodes.len() as u32;
                    f.nodes.push(FolkNode { x: nx, y: ny, z: nz, g: c });
                    f.heap.push(c + f.h(nx, ny, nz), ni);
                }
                break;
            }
        }
    }

    let (end_idx, partial) = match f.reached {
        Some(ci) => (ci, 0i32),
        None => {
            if f.best != 0 { (f.best, 1i32) } else {
                st.out_meta = [STATUS_OK, -1, 0, 0, 0, 0, 0, 0];
                return STATUS_OK;
            }
        }
    };

    // Trace via cost.get_aux(folk_key(c)) exactly like JS `came.get(K(...c))`
    let mut count = 0usize;
    let mut cur = end_idx;
    while cur != NO_PARENT {
        let nd = f.nodes[cur as usize];
        let parent = f.cost.get_aux(folk_key(nd.x, nd.y, nd.z));
        if parent == NO_PARENT { break; }
        count += 1;
        cur = parent;
    }
    st.path_io.resize(count * 3, 0);
    let mut pos = count;
    let mut c = end_idx;
    while c != NO_PARENT && pos > 0 {
        let nd = f.nodes[c as usize];
        let parent = f.cost.get_aux(folk_key(nd.x, nd.y, nd.z));
        if parent == NO_PARENT { break; }
        pos -= 1;
        let o = pos * 3;
        st.path_io[o] = nd.x;
        st.path_io[o + 1] = nd.y;
        st.path_io[o + 2] = nd.z;
        c = parent;
    }
    st.out_meta = [STATUS_OK, count as i32, partial, 0, 0, 0, 0, 0];
    STATUS_OK
}
