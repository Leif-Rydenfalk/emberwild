//! wasm exports of the world generator kernels (gen_terrain.rs, gen_caves.rs). Own global state, separate
//! from lib.rs State (light / mesh / noise / synth). Handles: one per WorldGen (seed).
//! JS glue: src/terrain/gencore.js.

use crate::gen_caves::{Caves, Pass};
use crate::gen_terrain::{Terrain, NOUT};

struct Gen { t: Terrain, c: Option<Box<Caves>>, p: Option<Box<Pass>> }
struct GenState { gens: Vec<Gen>, out: Vec<f64> }
static mut GS: *mut GenState = core::ptr::null_mut();

#[allow(static_mut_refs)]
fn gs() -> &'static mut GenState {
    unsafe {
        if GS.is_null() { GS = Box::into_raw(Box::new(GenState { gens: Vec::new(), out: vec![0.0; NOUT * 64] })); }
        &mut *GS
    }
}

/// a generator for this seed (any JS number, ToInt32 like WorldGen's `seed | 0`); returns its handle
#[no_mangle] pub extern "C" fn gen_new(seed: f64) -> u32 {
    let s = gs();
    s.gens.push(Gen { t: Terrain::new(seed), c: None, p: None });
    (s.gens.len() - 1) as u32
}
/// f64 output buffer (NOUT per column), at least n columns long
#[no_mangle] pub extern "C" fn gen_out(n: u32) -> *mut f64 {
    let s = gs();
    let need = n as usize * NOUT;
    if s.out.len() < need { s.out.resize(need, 0.0); }
    s.out.as_mut_ptr()
}
/// WorldGen._baseRaw(x, z) into out[0..17]
#[no_mangle] pub extern "C" fn gen_base_raw(h: u32, x: f64, z: f64, flags: u32) {
    let s = gs();
    let (t, o) = (&s.gens[h as usize].t, &mut s.out);
    t.base_raw(x, z, flags, &mut o[0..NOUT]);
}
/// _baseRaw on a grid: column (x0 + ix, z0 + iz) into out[(iz * nx + ix) * 17 ..]
#[no_mangle] pub extern "C" fn gen_base_grid(h: u32, x0: f64, z0: f64, nx: u32, nz: u32, flags: u32) {
    let s = gs();
    let need = (nx * nz) as usize * NOUT;
    if s.out.len() < need { s.out.resize(need, 0.0); }
    let (t, o) = (&s.gens[h as usize].t, &mut s.out);
    let mut k = 0;
    for iz in 0..nz { for ix in 0..nx {
        t.base_raw(x0 + ix as f64, z0 + iz as f64, flags, &mut o[k..k + NOUT]);
        k += NOUT;
    } }
}
fn caves(h: u32) -> &'static mut Caves {
    let g = &mut gs().gens[h as usize];
    if g.c.is_none() { g.c = Some(Box::new(Caves::new(g.t.seed as f64))); }
    g.c.as_mut().unwrap()
}
/// carveSection's noise grids for the section at (ox, oy, oz): G (125 x 12 f32) and F (729 f32), read
/// through gen_cave_g / gen_cave_f. flags: 1 noise, 2 stones, 4 veins (CAVE_PARAMS)
#[no_mangle] pub extern "C" fn gen_cave_grids(h: u32, ox: i32, oy: i32, oz: i32, flags: u32) { caves(h).grids(ox, oy, oz, flags); }
#[no_mangle] pub extern "C" fn gen_cave_g(h: u32) -> *const f32 { caves(h).g.as_ptr() }
#[no_mangle] pub extern "C" fn gen_cave_f(h: u32) -> *const f32 { caves(h).f.as_ptr() }

fn pass(h: u32) -> &'static mut Pass {
    let g = &mut gs().gens[h as usize];
    if g.p.is_none() { g.p = Some(Pass::new()); }
    g.p.as_mut().unwrap()
}
// the section pass buffers (JS fills them, gen_cave_pass works on them): pointers stay valid until gen_p_ob /
// gen_p_rv grow their vectors (memory may grow: re-fetch views when memory.buffer changes)
#[no_mangle] pub extern "C" fn gen_p_d(h: u32) -> *mut u16 { pass(h).d.as_mut_ptr() }
#[no_mangle] pub extern "C" fn gen_p_up(h: u32) -> *mut u16 { pass(h).up.as_mut_ptr() }
#[no_mangle] pub extern "C" fn gen_p_below(h: u32) -> *mut u16 { pass(h).below.as_mut_ptr() }
#[no_mangle] pub extern "C" fn gen_p_sh(h: u32) -> *mut i32 { pass(h).sh.as_mut_ptr() }
#[no_mangle] pub extern "C" fn gen_p_cap(h: u32) -> *mut i32 { pass(h).cap.as_mut_ptr() }
#[no_mangle] pub extern "C" fn gen_p_rtop(h: u32) -> *mut f64 { pass(h).rtop.as_mut_ptr() }
#[no_mangle] pub extern "C" fn gen_p_wet(h: u32) -> *mut u8 { pass(h).wet.as_mut_ptr() }
#[no_mangle] pub extern "C" fn gen_p_hard(h: u32) -> *mut u8 { pass(h).hard.as_mut_ptr() }
#[no_mangle] pub extern "C" fn gen_p_sea(h: u32) -> *mut u8 { pass(h).sea.as_mut_ptr() }
#[no_mangle] pub extern "C" fn gen_p_act(h: u32) -> *mut u8 { pass(h).act.as_mut_ptr() }
#[no_mangle] pub extern "C" fn gen_p_co(h: u32) -> *mut u32 { pass(h).co.as_mut_ptr() }
#[no_mangle] pub extern "C" fn gen_p_mark(h: u32) -> *mut u8 { pass(h).mark.as_mut_ptr() }
#[no_mangle] pub extern "C" fn gen_p_wb(h: u32) -> *mut f32 { pass(h).wb.as_mut_ptr() }
#[no_mangle] pub extern "C" fn gen_p_dob(h: u32) -> *mut f32 { pass(h).dob.as_mut_ptr() }
#[no_mangle] pub extern "C" fn gen_p_nat(h: u32) -> *mut u8 { pass(h).nat.as_mut_ptr() }
#[no_mangle] pub extern "C" fn gen_p_ids(h: u32) -> *mut i32 { pass(h).ids.as_mut_ptr() }
/// the cell object lists (f64), n long
#[no_mangle] pub extern "C" fn gen_p_ob(h: u32, n: u32) -> *mut f64 { let p = pass(h); if p.ob.len() < n as usize { p.ob.resize(n as usize, 0.0); } p.ob.as_mut_ptr() }
/// the section's ravines (f64), n long; n 0 = none
#[no_mangle] pub extern "C" fn gen_p_rv(h: u32, n: u32) -> *mut f64 { let p = pass(h); p.rv.clear(); p.rv.resize(n as usize, 0.0); p.rv.as_mut_ptr() }
/// stonesPass + densityPass on the section buffers (gen_cave_grids first). flags: CAVE_PARAMS bits (1 noise
/// 2 stones 4 veins 8 ledges), opts: 1 surf, 2 surf.col, 4 run stonesPass, 8 some cell active.
/// Returns changed (bit 0) | carved voxels << 1
#[no_mangle] pub extern "C" fn gen_cave_pass(h: u32, ox: i32, oy: i32, oz: i32, flags: u32, opts: u32) -> u32 {
    let ps: *mut Pass = pass(h);
    let c = caves(h);
    c.pass(unsafe { &mut *ps }, ox, oy, oz, opts & 1 != 0, opts & 2 != 0, flags, opts & 4 != 0, opts & 8 != 0)
}

/// test hooks: the JS-exact helpers, checked against the engine by test/gen_core.test.mjs
#[no_mangle] pub extern "C" fn gen_t_hypot(a: f64, b: f64) -> f64 { crate::gen_math::hypot_v8(a, b) }
/// 1: Math.hypot from the host (default), 0: the Rust copy of V8's (only after the self-test showed it equal)
#[no_mangle] pub extern "C" fn gen_set_host_hypot(on: u32) { unsafe { crate::gen_math::HOST_HYPOT = on != 0; } }
/// the tube-query carry (caves.js WCX WCY WCZ WR), read and set from JS so both paths share it
#[no_mangle] pub extern "C" fn gen_wc(h: u32) -> *mut f64 { caves(h).wc.as_mut_ptr() }
#[no_mangle] pub extern "C" fn gen_t_hash3(x: f64, y: f64, z: f64, s: f64) -> f64 { crate::gen_math::hash3(x, y, z, s) }
#[no_mangle] pub extern "C" fn gen_t_round(x: f64) -> f64 { crate::gen_math::round(x) }
