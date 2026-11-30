//! Acoustics kernels (the audio's ray tracing, Leif 2026-11-29: "cached and very fast, in Rust ... in parallel
//! with the rest of the work"). Runs in the acoustics worker (src/audio/acousticsworker.js), never on the main
//! thread. It keeps a bounded window of the voxel sections round the listener (block ids as `world.get` sees them,
//! the base id of orientable blocks, plus the sky/block light the renderer computed) and answers:
//!   ac_probe      the room probe (src/audio/acoustics.js probe: 24 rays, enclosure / mean free path / absorption)
//!   ac_occ        the occlusion of a straight path (src/audio/propagation.js occlusionOf)
//!   ac_cave_rays  the cave rays (src/audio/caves.js castRay) along a direction set
//!   ac_flood      the reachable-air flood (src/audio/caves.js AirFlood, run to completion in 600-cell steps)
//!   ac_mouths     cave mouths seen from the surface (src/audio/caves.js findMouths)
//!   ac_portals    the openings round the head (src/audio/portals.js tracePortals) and ac_shelter (windShelter)
//! Each kernel is a line-for-line port of its JS twin over the same per-id tables (written by JS from the main
//! thread's BLOCKS), so the sounds are the same; test/acoustics.test.mjs checks every one against the JS on
//! the same worlds. One global state (each worker has its own wasm instance).
#![allow(static_mut_refs)]
use std::collections::HashMap;

const N: usize = 65536;
const SV: usize = 4096;
const SLOTS: usize = 16 * 16 * 16; // direct-mapped by (cx, cy, cz) mod 16 with a tag: a window of 9 x 7 x 9 never collides

// per-id flags (base ids)
pub const F_SOLID: u8 = 1;     // def.solid
pub const F_LIQUID: u8 = 2;    // def.liquid
pub const F_OPAQUE: u8 = 4;    // def.opaque (skyExposed)
pub const F_WATER: u8 = 8;     // caves kindOf 'water'
pub const F_LAVA: u8 = 16;     // caves kindOf 'lava'
pub const F_DEF: u8 = 32;      // BLOCKS[id] exists
pub const F_PPASS: u8 = 64;    // portals info()[0]: passable

struct Slot { tag: (i32, i32, i32), live: bool, uni: u16, d: Option<Box<[u16]>>, luni: i16, l: Option<Box<[u8]>> }

pub struct Ac {
    base: Vec<u16>, fl: Vec<u8>, absorb: Vec<f64>, cost: Vec<f64>, psky: Vec<f64>, pcost: Vec<f64>,
    // staging written by JS: 4096 ids, 4096 light bytes, the f64 in/out buffer, f32 table staging
    st_ids: Vec<u16>, st_light: Vec<u8>, io: Vec<f64>, tf: Vec<f64>,
    slots: Vec<Slot>, pool16: Vec<Box<[u16]>>, pool8: Vec<Box<[u8]>>, live: u32,
    seen: Vec<u64>, rng: u32,
}
static mut AC: *mut Ac = core::ptr::null_mut();
fn ac() -> &'static mut Ac {
    unsafe {
        if AC.is_null() {
            let slots = (0..SLOTS).map(|_| Slot { tag: (0, 0, 0), live: false, uni: 0, d: None, luni: -1, l: None }).collect();
            AC = Box::into_raw(Box::new(Ac {
                base: (0..N as u32).map(|i| i as u16).collect(), fl: vec![0; N], absorb: vec![0.3; N], cost: vec![0.0; N], psky: vec![1.0; N], pcost: vec![1.0; N],
                st_ids: vec![0; SV], st_light: vec![0; SV], io: vec![0.0; 4096], tf: vec![0.0; N],
                slots, pool16: Vec::new(), pool8: Vec::new(), live: 0, seen: vec![0; (1 << 21) / 64], rng: 0x9e3779b9,
            }));
        }
        &mut *AC
    }
}
#[inline(always)] fn slot_of(cx: i32, cy: i32, cz: i32) -> usize { ((cx & 15) | ((cy & 15) << 4) | ((cz & 15) << 8)) as usize }

impl Ac {
    // block id at a cell (base id), -1 when its section is not in the window (unloaded)
    #[inline(always)]
    pub fn get_i(&self, x: i32, y: i32, z: i32) -> i32 {
        let (cx, cy, cz) = (x >> 4, y >> 4, z >> 4);
        let s = &self.slots[slot_of(cx, cy, cz)];
        if !s.live || s.tag != (cx, cy, cz) { return -1; }
        match &s.d { None => s.uni as i32, Some(d) => d[((x & 15) + ((z & 15) << 4) + ((y & 15) << 8)) as usize] as i32 }
    }
    #[inline(always)] pub fn get(&self, x: f64, y: f64, z: f64) -> i32 { self.get_i(x.floor() as i32, y.floor() as i32, z.floor() as i32) }
    #[inline(always)] fn flag(&self, id: i32) -> u8 { if id <= 0 { 0 } else { self.fl[id as usize] } }
    // acoustics.js solid(): solid or liquid
    #[inline(always)] fn solid_or_liquid(&self, id: i32) -> bool { self.flag(id) & (F_SOLID | F_LIQUID) != 0 }
    // caves.js isSolid(): def.solid
    #[inline(always)] fn solid(&self, id: i32) -> bool { self.flag(id) & F_SOLID != 0 }
    fn light_i(&self, x: i32, y: i32, z: i32) -> i32 {
        let (cx, cy, cz) = (x >> 4, y >> 4, z >> 4);
        let s = &self.slots[slot_of(cx, cy, cz)];
        if !s.live || s.tag != (cx, cy, cz) { return -1; }
        match &s.l { None => s.luni as i32, Some(l) => l[((x & 15) + ((z & 15) << 4) + ((y & 15) << 8)) as usize] as i32 }
    }
    // nothing opaque above (x, y, z) in the window; past the window's top the renderer's sky light of the last cell
    // walked decides (sky light 0 up there: under a mountain, not open)
    pub fn sky_exposed(&self, x: f64, y: f64, z: f64) -> bool {
        let (x, z) = (x.floor() as i32, z.floor() as i32);
        let yf = y.floor() as i32;
        let mut yy = yf + 1; let mut last = (yf, false);
        loop {
            let (cx, cy, cz) = (x >> 4, yy >> 4, z >> 4);
            let s = &self.slots[slot_of(cx, cy, cz)];
            if !s.live || s.tag != (cx, cy, cz) { break; }
            match &s.d {
                None => { if s.uni > 0 && self.fl[s.uni as usize] & F_OPAQUE != 0 { return false; } last = (cy * 16 + 15, true); yy = cy * 16 + 16; }
                Some(d) => {
                    let top = cy * 16 + 16;
                    while yy < top { let b = d[((x & 15) + ((z & 15) << 4) + ((yy & 15) << 8)) as usize]; if b > 0 && self.fl[b as usize] & F_OPAQUE != 0 { return false; } yy += 1; }
                    last = (top - 1, true);
                }
            }
            if yy - yf > 512 { break; }
        }
        if last.1 { let l = self.light_i(x, last.0, z); if l >= 0 && (l >> 4) == 0 { return false; } }
        true
    }
    // portals.js info(): [pass, sky transmission, cost]; unloaded and unknown ids are air
    #[inline(always)] fn pinfo(&self, id: i32) -> (bool, f64, f64) {
        if id <= 0 { return (true, 1.0, 1.0); }
        let i = id as usize; (self.fl[i] & F_PPASS != 0, self.psky[i], self.pcost[i])
    }
    fn sky_at(&self, x: i32, y: i32, z: i32, max: i32) -> f64 {
        let mut t = 1.0;
        for k in 1..=max { let i = self.pinfo(self.get_i(x, y + k, z)); t *= i.1; if t < 0.03 { return 0.0; } }
        t
    }
    fn roof(&self, x: i32, y: i32, z: i32) -> f64 {
        let (mut n, mut seen) = (0.0, false);
        for k in 1..=12 {
            let i = self.pinfo(self.get_i(x, y + k, z));
            if !i.0 && i.1 < 0.5 { n += 1.0; seen = true; } else if seen { return n; }
        }
        if seen { 99.0 } else { 0.0 }
    }
    fn rand(&mut self) -> f64 { let mut x = self.rng; x ^= x << 13; x ^= x >> 17; x ^= x << 5; self.rng = x; (x as f64) / 4294967296.0 }
}

// ---------------------------------------------------------------- tables and data
/// f64 staging for one table (N long)
#[no_mangle] pub extern "C" fn ac_tf() -> *mut f64 { ac().tf.as_mut_ptr() }
/// copy the staging into table k: 0 absorb, 1 cost, 2 portal sky, 3 portal cost
#[no_mangle] pub extern "C" fn ac_table(k: u32, n: u32) {
    let a = ac(); let n = (n as usize).min(N);
    let dst = match k { 0 => &mut a.absorb, 1 => &mut a.cost, 2 => &mut a.psky, _ => &mut a.pcost };
    dst[..n].copy_from_slice(&a.tf[..n]);
}
#[no_mangle] pub extern "C" fn ac_flags() -> *mut u8 { ac().fl.as_mut_ptr() }
#[no_mangle] pub extern "C" fn ac_base() -> *mut u16 { ac().base.as_mut_ptr() }
#[no_mangle] pub extern "C" fn ac_ids() -> *mut u16 { ac().st_ids.as_mut_ptr() }
#[no_mangle] pub extern "C" fn ac_light() -> *mut u8 { ac().st_light.as_mut_ptr() }
#[no_mangle] pub extern "C" fn ac_io() -> *mut f64 { ac().io.as_mut_ptr() }
/// put a section: uniform >= 0 is its single (raw) id, else the 4096 raw ids in the staging (mapped to base ids)
#[no_mangle] pub extern "C" fn ac_put(cx: i32, cy: i32, cz: i32, uniform: i32) {
    let a = ac(); let i = slot_of(cx, cy, cz);
    let was = a.slots[i].live && a.slots[i].tag == (cx, cy, cz);
    if a.slots[i].live && !was { release(a, i); }
    if !a.slots[i].live { a.live += 1; a.slots[i].luni = -1; }
    let s = &mut a.slots[i]; s.tag = (cx, cy, cz); s.live = true;
    if uniform >= 0 {
        if let Some(d) = s.d.take() { a.pool16.push(d); }
        s.uni = a.base[uniform as usize & 0xffff];
    } else {
        let mut d = s.d.take().or_else(|| a.pool16.pop()).unwrap_or_else(|| vec![0u16; SV].into_boxed_slice());
        for k in 0..SV { d[k] = a.base[a.st_ids[k] as usize]; }
        s.d = Some(d);
    }
}
/// a section's light: uniform >= 0 its one value, -2 the 4096 bytes in the light staging
#[no_mangle] pub extern "C" fn ac_put_light(cx: i32, cy: i32, cz: i32, uniform: i32) {
    let a = ac(); let i = slot_of(cx, cy, cz);
    if !a.slots[i].live || a.slots[i].tag != (cx, cy, cz) { return; }
    let s = &mut a.slots[i];
    if uniform >= -1 { if let Some(l) = s.l.take() { a.pool8.push(l); } s.luni = uniform as i16; return; }
    let mut l = s.l.take().or_else(|| a.pool8.pop()).unwrap_or_else(|| vec![0u8; SV].into_boxed_slice());
    l.copy_from_slice(&a.st_light); s.l = Some(l);
}
fn release(a: &mut Ac, i: usize) {
    let s = &mut a.slots[i];
    if let Some(d) = s.d.take() { a.pool16.push(d); }
    if let Some(l) = s.l.take() { a.pool8.push(l); }
    s.live = false; a.live -= 1;
}
#[no_mangle] pub extern "C" fn ac_drop(cx: i32, cy: i32, cz: i32) {
    let a = ac(); let i = slot_of(cx, cy, cz);
    if a.slots[i].live && a.slots[i].tag == (cx, cy, cz) { release(a, i); }
    // keep the pools small: what the window can use again soon, no more
    while a.pool16.len() > 64 { a.pool16.pop(); }
    while a.pool8.len() > 64 { a.pool8.pop(); }
}
#[no_mangle] pub extern "C" fn ac_clear() { let a = ac(); for i in 0..SLOTS { if a.slots[i].live { release(a, i); } } a.pool16.clear(); a.pool8.clear(); }
#[no_mangle] pub extern "C" fn ac_live() -> u32 { ac().live }
/// one edited cell (base id); 1 when it landed in the window
#[no_mangle] pub extern "C" fn ac_set(x: i32, y: i32, z: i32, id: u32) -> u32 {
    let a = ac(); let (cx, cy, cz) = (x >> 4, y >> 4, z >> 4); let i = slot_of(cx, cy, cz);
    if !a.slots[i].live || a.slots[i].tag != (cx, cy, cz) { return 0; }
    let id = id as u16; let s = &mut a.slots[i]; let k = ((x & 15) + ((z & 15) << 4) + ((y & 15) << 8)) as usize;
    if s.d.is_none() {
        if s.uni == id { return 1; }
        let mut d = a.pool16.pop().unwrap_or_else(|| vec![0u16; SV].into_boxed_slice());
        d.fill(s.uni); s.d = Some(d);
    }
    s.d.as_mut().unwrap()[k] = id; 1
}
#[no_mangle] pub extern "C" fn ac_get(x: f64, y: f64, z: f64) -> i32 { ac().get(x, y, z) }
#[no_mangle] pub extern "C" fn ac_sky(x: f64, y: f64, z: f64) -> u32 { ac().sky_exposed(x, y, z) as u32 }

// ---------------------------------------------------------------- kernels (io: f64 in/out buffer)
/// acoustics.js probe(): rays in io[0 .. 3n] (dx dy dz); out: io[0..6] hits dsum asum upHits ups near, io[6] walls,
/// then (t, absorb) per wall in ray order (JS sorts them)
#[no_mangle] pub extern "C" fn ac_probe(x: f64, y: f64, z: f64, n: u32, max: f64) -> u32 {
    let a = ac(); let n = n as usize; let rays: Vec<f64> = a.io[..n * 3].to_vec();
    let (mut hits, mut dsum, mut asum, mut up_hits, mut ups, mut near) = (0.0, 0.0, 0.0, 0.0, 0.0, max);
    let mut walls: Vec<(f64, f64)> = Vec::with_capacity(n);
    let steps = (max * 2.0) as i32;
    for r in 0..n {
        let (dx, dy, dz) = (rays[r * 3], rays[r * 3 + 1], rays[r * 3 + 2]);
        let mut hit = 0.0;
        for s in 1..=steps {
            let t = s as f64 * 0.5; let id = a.get(x + dx * t, y + dy * t, z + dz * t);
            if id < 0 { break; }
            if a.solid_or_liquid(id) { hit = t; let ab = a.absorb[id as usize]; asum += ab; if t < near { near = t; } walls.push((t, ab)); break; }
        }
        if dy > 0.3 { ups += 1.0; if hit != 0.0 { up_hits += 1.0; } }
        if hit != 0.0 { hits += 1.0; dsum += hit; } else { dsum += max; }
    }
    let o = &mut a.io; o[0] = hits; o[1] = dsum; o[2] = asum; o[3] = up_hits; o[4] = ups; o[5] = near; o[6] = walls.len() as f64;
    for (k, w) in walls.iter().enumerate() { o[7 + k * 2] = w.0; o[8 + k * 2] = w.1; }
    walls.len() as u32
}
fn occ_of(a: &Ac, ax: f64, ay: f64, az: f64, bx: f64, by: f64, bz: f64, cap: f64) -> f64 {
    let (dx, dy, dz) = (bx - ax, by - ay, bz - az); let d = (dx * dx + dy * dy + dz * dz).sqrt();
    if d < 0.75 { return 0.0; }
    let n = (d / 0.5).ceil() as i32; let mut occ = 0.0; let mut last: i32 = -1;
    for i in 1..n {
        let t = i as f64 / n as f64;
        let (x, y, z) = ((ax + dx * t).floor() as i32, (ay + dy * t).floor() as i32, (az + dz * t).floor() as i32);
        let k = ((x & 1023) << 20) | ((z & 1023) << 10) | (y & 1023);
        if k == last { continue; } last = k;
        let id = a.get_i(x, y, z); if id <= 0 { continue; }
        occ += a.cost[id as usize];
        if occ >= cap { return cap; }
    }
    occ
}
/// propagation.js occlusionOf() for the path a -> b
#[no_mangle] pub extern "C" fn ac_occ(ax: f64, ay: f64, az: f64, bx: f64, by: f64, bz: f64, cap: f64) -> f64 { occ_of(ac(), ax, ay, az, bx, by, bz, cap) }
/// caves.js castRay() along each of n directions in io[0 .. 3n]; out per ray: free, found (0 none, 1 water, 2 lava), fd
#[no_mangle] pub extern "C" fn ac_cave_rays(x: f64, y: f64, z: f64, n: u32, max: u32) -> u32 {
    let a = ac(); let n = n as usize; let dirs: Vec<f64> = a.io[..n * 3].to_vec();
    for r in 0..n {
        let (d0, d1, d2) = (dirs[r * 3], dirs[r * 3 + 1], dirs[r * 3 + 2]);
        let (mut free, mut found, mut fd) = (max as f64, 0.0, 0.0);
        for t in 1..=max {
            let t = t as f64; let id = a.get(x + d0 * t, y + d1 * t, z + d2 * t);
            if id < 0 { free = t; break; }
            let f = a.flag(id);
            if found == 0.0 && id > 0 { if f & F_WATER != 0 { found = 1.0; fd = t; } else if f & F_LAVA != 0 { found = 2.0; fd = t; } }
            if f & F_SOLID != 0 { free = t; break; }
        }
        a.io[r * 3] = free; a.io[r * 3 + 1] = found; a.io[r * 3 + 2] = fd;
    }
    n as u32
}
/// caves.js findMouths() over the n directions in io; out: count, then (x, y, z, t, size) sorted by size desc, t asc
#[no_mangle] pub extern "C" fn ac_mouths(x: f64, y: f64, z: f64, n: u32, max: u32) -> u32 {
    let a = ac(); let n = n as usize; let dirs: Vec<f64> = a.io[..n * 3].to_vec();
    let mut out: Vec<[f64; 5]> = Vec::new();
    for r in 0..n {
        let (d0, d1, d2) = (dirs[r * 3], dirs[r * 3 + 1], dirs[r * 3 + 2]);
        if d1 > 0.15 { continue; }
        let mut under = 0.0; let mut at: Option<[f64; 4]> = None;
        for t in 2..=max {
            let t = t as f64; let (px, py, pz) = (x + d0 * t, y + d1 * t, z + d2 * t); let id = a.get(px, py, pz);
            if id < 0 || a.solid(id) { break; }
            let dark = !a.sky_exposed(px, py, pz);
            if dark { if at.is_none() { at = Some([px, py, pz, t]); } under += 1.0; } else if at.is_some() { at = None; under = 0.0; }
        }
        if let Some(p) = at { if under >= 5.0 { out.push([p[0], p[1], p[2], p[3], under]); } }
    }
    out.sort_by(|p, q| q[4].partial_cmp(&p[4]).unwrap().then(p[3].partial_cmp(&q[3]).unwrap()));
    let o = &mut a.io; o[0] = out.len() as f64;
    for (k, m) in out.iter().enumerate() { if 1 + k * 5 + 5 > o.len() { break; } o[1 + k * 5..1 + k * 5 + 5].copy_from_slice(m); }
    out.len() as u32
}
/// caves.js AirFlood run to completion in steps of `budget` cells (the JS did 600 a tick; the step edges decide the
/// cells seen after the cap, so they are kept). out: volume, open, far, best anc (-1), best n, water d anc ax ay az,
/// lava d anc ax ay az, then near cell of the best / water / lava ancestors (3 each, NaN when none), then farPts count
/// and 3 each
#[no_mangle] pub extern "C" fn ac_flood(x: f64, y: f64, z: f64, budget: u32) -> u32 {
    const CAP: usize = 3000; const R: i32 = 40; const NEAR: i32 = 6; const FAR: i32 = 14;
    let a = ac();
    let (ox, oy, oz) = (x.floor() as i32, y.floor() as i32, z.floor() as i32);
    let key = |dx: i32, dy: i32, dz: i32| -> i32 { (dx + 64) | ((dy + 64) << 7) | ((dz + 64) << 14) };
    for w in a.seen.iter_mut() { *w = 0; }
    let mut seen_n: usize = 1; a.seen[0] |= 1;            // the JS marks key 0 (not the origin's key) at the start
    let mut q: Vec<[i32; 5]> = vec![[0, 0, 0, 0, -1]]; let mut qi = 0usize;
    let mut near: HashMap<i32, [i32; 3]> = HashMap::new();
    let mut far_order: Vec<(i32, u32)> = Vec::new(); let mut far_ix: HashMap<i32, usize> = HashMap::new(); let mut far_n: u32 = 0;
    let mut far_pts: Vec<[f64; 3]> = Vec::new();
    let mut water: Option<(i32, i32, [i32; 3])> = None; let mut lava: Option<(i32, i32, [i32; 3])> = None;
    const N6: [[i32; 3]; 6] = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
    loop {
        let mut b = budget as i64;
        while qi < q.len() && { let ok = b > 0; b -= 1; ok } {
            let [dx, dy, dz, d, anc] = q[qi]; qi += 1;
            for nb in N6.iter() {
                let (nx, ny, nz) = (dx + nb[0], dy + nb[1], dz + nb[2]);
                if nx.abs() > R || ny.abs() > R || nz.abs() > R { continue; }
                let k = key(nx, ny, nz); let (wi, bit) = ((k >> 6) as usize, 1u64 << (k & 63));
                if a.seen[wi] & bit != 0 { continue; } a.seen[wi] |= bit; seen_n += 1;
                let id = a.get_i(ox + nx, oy + ny, oz + nz);
                if id < 0 { continue; }
                let f = a.flag(id); let kind = if id > 0 { if f & F_WATER != 0 { 1 } else if f & F_LAVA != 0 { 2 } else { 0 } } else { 0 };
                let nd = d + 1; let a2 = if nd == NEAR { k } else { anc };
                if nd == NEAR { near.insert(k, [nx, ny, nz]); }
                if kind == 1 && water.map_or(true, |w| nd < w.0) { water = Some((nd, a2, [nx, ny, nz])); }
                if kind == 2 && lava.map_or(true, |l| nd < l.0) { lava = Some((nd, a2, [nx, ny, nz])); }
                if f & F_SOLID != 0 || kind != 0 { continue; }
                if nd >= FAR && a2 >= 0 {
                    match far_ix.get(&a2) { Some(&i) => far_order[i].1 += 1, None => { far_ix.insert(a2, far_order.len()); far_order.push((a2, 1)); } }
                    far_n += 1;
                    let c = [(ox + nx) as f64 + 0.5, (oy + ny) as f64 + 0.5, (oz + nz) as f64 + 0.5];
                    if far_pts.len() < 12 { far_pts.push(c); } else if a.rand() < 12.0 / far_n as f64 { let j = (a.rand() * 12.0) as usize; far_pts[j.min(11)] = c; }
                }
                if seen_n < CAP { q.push([nx, ny, nz, nd, a2]); }
            }
        }
        if qi >= q.len() || seen_n >= CAP { break; }
    }
    let (mut best, mut bn) = (-1i32, 0u32);
    for &(k, n) in far_order.iter() { if n > bn { bn = n; best = k; } }
    let nan = f64::NAN;
    let at = |k: i32| -> [f64; 3] { match near.get(&k) { Some(c) => [(ox + c[0]) as f64 + 0.5, (oy + c[1]) as f64 + 0.5, (oz + c[2]) as f64 + 0.5], None => [nan, nan, nan] } };
    let o = &mut a.io;
    o[0] = seen_n as f64; o[1] = if seen_n >= CAP { 1.0 } else { 0.0 }; o[2] = far_n as f64; o[3] = best as f64; o[4] = bn as f64;
    let put = |o: &mut Vec<f64>, at0: usize, w: Option<(i32, i32, [i32; 3])>, pos: [f64; 3]| {
        match w {
            None => { o[at0] = -1.0; for j in 0..3 { o[at0 + 1 + j] = nan; } }
            Some((d, anc, c)) => {
                o[at0] = d as f64;
                let p = if anc >= 0 { pos } else { [(ox + c[0]) as f64 + 0.5, (oy + c[1]) as f64 + 0.5, (oz + c[2]) as f64 + 0.5] };
                o[at0 + 1] = p[0]; o[at0 + 2] = p[1]; o[at0 + 3] = p[2];
            }
        }
    };
    let bp = if best >= 0 { at(best) } else { [nan, nan, nan] }; o[5] = bp[0]; o[6] = bp[1]; o[7] = bp[2];
    let wp = water.map_or([nan; 3], |w| if w.1 >= 0 { at(w.1) } else { [nan; 3] }); put(o, 8, water, wp);
    let lp = lava.map_or([nan; 3], |l| if l.1 >= 0 { at(l.1) } else { [nan; 3] }); put(o, 12, lava, lp);
    o[16] = far_pts.len() as f64;
    for (k, p) in far_pts.iter().enumerate() { o[17 + k * 3] = p[0]; o[18 + k * 3] = p[1]; o[19 + k * 3] = p[2]; }
    seen_n as u32
}
/// portals.js tracePortals(); out: reach, open, dist, dx, dy, dz, area, cells, roof, enclosed
#[no_mangle] pub extern "C" fn ac_portals(hx: f64, hy: f64, hz: f64, cap: u32, max_dist: i32) -> u32 {
    let a = ac(); let (hx, hy, hz) = (hx.floor() as i32, hy.floor() as i32, hz.floor() as i32);
    let own = a.sky_at(hx, hy, hz, 24); let roof = a.roof(hx, hy, hz);
    let o = |a: &mut Ac, v: [f64; 10]| { a.io[..10].copy_from_slice(&v); };
    if own > 0.85 { o(a, [1.0, own, 0.0, 0.0, 1.0, 0.0, 99.0, 0.0, 0.0, 0.0]); return 1; }
    let mut seen: HashMap<(i32, i32, i32), i32> = HashMap::new();
    let mut buckets: Vec<Vec<[i32; 3]>> = vec![Vec::new(); (max_dist * 2 + 1).max(1) as usize];
    buckets[0].push([hx, hy, hz]); seen.insert((hx, hy, hz), 0);
    let (mut n, mut area, mut near, mut sx, mut sy, mut sz, mut w) = (0u32, 0.0f64, 99i32, 0.0f64, 0.0f64, 0.0f64, 0.0f64);
    let leak = if own > 0.03 { own } else { 0.0 };
    const D6: [[i32; 3]; 6] = [[1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1], [0, 1, 0], [0, -1, 0]];
    let mut d = 0i32;
    while d <= max_dist * 2 && n < cap {
        let b = std::mem::take(&mut buckets[d as usize]);
        let mut bi = 0;
        while bi < b.len() && n < cap {
            let [x, y, z] = b[bi]; bi += 1;
            if *seen.get(&(x, y, z)).unwrap() < d { continue; }
            n += 1;
            let ceil = a.pinfo(a.get_i(x, y + 1, z));
            if n > 1 && (ceil.0 || ceil.1 > 0.0) {
                let t = a.sky_at(x, y, z, 20);
                if t > 0.03 {
                    let wt = t / (1.0 + d as f64 / 8.0);
                    area += t; if d < near { near = d; }
                    sx += (x as f64 + 0.5 - hx as f64) * wt; sy += (y as f64 + 1.0 - hy as f64) * wt; sz += (z as f64 + 0.5 - hz as f64) * wt; w += wt;
                }
            }
            for dd in D6.iter() {
                let (nx, ny, nz) = (x + dd[0], y + dd[1], z + dd[2]);
                let ni = a.pinfo(a.get_i(nx, ny, nz));
                if !ni.0 && ni.2 == 0.0 { continue; }
                let nd = d + if ni.0 { 1 } else { ni.2.ceil() as i32 };
                if nd > max_dist { continue; }
                if let Some(&od) = seen.get(&(nx, ny, nz)) { if od <= nd { continue; } }
                seen.insert((nx, ny, nz), nd); buckets[nd as usize].push([nx, ny, nz]);
            }
        }
        d += 1;
    }
    let _ = w;
    let len = { let l = (sx * sx + sy * sy + sz * sz).sqrt(); if l == 0.0 { 1.0 } else { l } };
    let aperture = 1.0 - (-area / 5.0).exp();
    let reach_n = if near < 99 { aperture / (1.0 + near as f64 / 7.0) } else { 0.0 };
    let reach = (reach_n.max(leak * 0.6)).min(1.0);
    let open = if near < 99 { aperture } else { leak };
    let enclosed = near >= 99 && leak < 0.03;
    o(a, [reach, open, if near < 99 { near as f64 } else { 99.0 }, sx / len, sy / len, sz / len, area, n as f64, roof, if enclosed { 1.0 } else { 0.0 }]);
    n
}
/// portals.js windShelter()
#[no_mangle] pub extern "C" fn ac_shelter(x: f64, y: f64, z: f64, dx: f64, dz: f64, reach: i32) -> f64 {
    let a = ac(); let l = { let l = (dx * dx + dz * dz).sqrt(); if l == 0.0 { 1.0 } else { l } }; let (ux, uz) = (-dx / l, -dz / l);
    let mut sum = 0.0;
    for dy in [0.4, 1.6, 3.0] {
        for k in 1..=reach {
            let kf = k as f64; let id = a.get_i((x + ux * kf).floor() as i32, (y + dy).floor() as i32, (z + uz * kf).floor() as i32);
            if id <= 0 { continue; }
            let i = a.pinfo(id);
            sum += if !i.0 { (if i.1 > 0.0 { (1.0 - i.1) * 0.6 + 0.15 } else { 1.0 }) * (1.0 - kf / (reach as f64 + 4.0)) } else { 0.0 };
        }
    }
    1.0 - (-sum / 4.0).exp()
}
