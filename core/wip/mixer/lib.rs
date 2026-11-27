//! Emberwild core kernels for wasm32 with a flat C ABI (no JS objects cross the boundary).
//! JS (src/core/core.js) writes typed arrays straight into wasm memory through the pointers
//! returned here, calls a kernel, and reads results through views. No wasm-bindgen shim.
//!
//! State is one global instance (wasm is single threaded; each worker has its own instance).

pub mod light;
pub mod mesh;
pub mod mixer;
pub mod noise;
pub mod synth;
pub mod tables;

use light::Region;
use mesh::Mesher;
use noise::Simplex;
use synth::SynthEngine;
use mixer::Mixer;
use tables::*;

pub struct State {
    pub t: Tables,
    pub r: Option<Region>,
    pub mesher: Option<Mesher>,
    pub noise: Vec<Simplex>,
    pub scratch: Vec<f64>,
    pub synth: SynthEngine,
    pub mix: Mixer,
}

static mut STATE: *mut State = core::ptr::null_mut();

#[allow(static_mut_refs)]
pub fn st() -> &'static mut State {
    unsafe {
        if STATE.is_null() {
            STATE = Box::into_raw(Box::new(State {
                t: Tables::new(),
                r: None,
                mesher: None,
                noise: Vec::new(),
                scratch: Vec::new(),
                synth: SynthEngine::new(),
                mix: Mixer::new(),
            }));
        }
        &mut *STATE
    }
}

// ---------- tables ----------
#[no_mangle] pub extern "C" fn tables_n() -> u32 { N as u32 }
#[no_mangle] pub extern "C" fn tables_bytes() -> *mut u8 { st().t.bytes.as_mut_ptr() }
#[no_mangle] pub extern "C" fn tables_tiles() -> *mut u16 { st().t.tiles.as_mut_ptr() }
#[no_mangle] pub extern "C" fn tables_box_start() -> *mut u32 { st().t.box_start.as_mut_ptr() }
/// reserve room for `n` boxes (6 bytes each) and return where to write them
#[no_mangle] pub extern "C" fn tables_boxes(n: u32) -> *mut u8 {
    let t = &mut st().t;
    t.boxes.clear();
    t.boxes.resize(n as usize * 6, 0);
    t.boxes.as_mut_ptr()
}
/// neighbour-dependent shapes: reserve n shapes / nb boxes; JS fills tables_sbox_start (n+1) and the boxes
#[no_mangle] pub extern "C" fn tables_shapes(n: u32, nb: u32) -> *mut u8 {
    let t = &mut st().t;
    t.sbox_start = vec![0; n as usize + 1];
    t.sboxes.clear(); t.sboxes.resize(nb as usize * 6, 0);
    t.sboxes.as_mut_ptr()
}
#[no_mangle] pub extern "C" fn tables_sbox_start() -> *mut u32 { st().t.sbox_start.as_mut_ptr() }
#[no_mangle] pub extern "C" fn tables_cols(c: f64) { st().t.cols = c; st().t.rows = c; }
/// atlas rows (call after tables_cols when the atlas is taller than wide)
#[no_mangle] pub extern "C" fn tables_rows(r: f64) { st().t.rows = r; }

// ---------- region ----------
/// (re)allocate the padded region: rx*rz*ry cells, margin m (sideways). Returns cell count.
#[no_mangle] pub extern "C" fn region_init(rx: u32, rz: u32, ry: u32, m: u32) -> u32 {
    let s = st();
    let ok = matches!(&s.r, Some(r) if r.rx == rx as usize && r.rz == rz as usize && r.ry == ry as usize && r.m == m as usize);
    if !ok {
        s.r = Some(Region::new(rx as usize, rz as usize, ry as usize, m as usize));
        s.mesher = Some(Mesher::new(rx as usize, (rx * rz) as usize));
    }
    rx * rz * ry
}
fn reg() -> &'static mut Region { st().r.as_mut().expect("region_init first") }
#[no_mangle] pub extern "C" fn region_ptr() -> *mut u16 { reg().region.as_mut_ptr() }
#[no_mangle] pub extern "C" fn region_top() -> *mut u8 { reg().top.as_mut_ptr() }
#[no_mangle] pub extern "C" fn region_shape() -> *mut u16 { reg().shape.as_mut_ptr() }
#[no_mangle] pub extern "C" fn region_sky() -> *mut u8 { reg().sky.as_mut_ptr() }
#[no_mangle] pub extern "C" fn region_lr() -> *mut u8 { reg().lr.as_mut_ptr() }
#[no_mangle] pub extern "C" fn region_lg() -> *mut u8 { reg().lg.as_mut_ptr() }
#[no_mangle] pub extern "C" fn region_lb() -> *mut u8 { reg().lb.as_mut_ptr() }

// ---------- light ----------
#[no_mangle] pub extern "C" fn sky_light() { let s = st(); light::sky_light(s.r.as_mut().unwrap(), &s.t); }
#[no_mangle] pub extern "C" fn block_light() -> u32 { let s = st(); light::block_light(s.r.as_mut().unwrap(), &s.t) as u32 }
/// worker.js computeLight: sky (or zero when !sky_on), block light (or zero when !emit)
#[no_mangle] pub extern "C" fn compute_light(sky_on: u32, emit: u32) {
    let s = st();
    let r = s.r.as_mut().unwrap();
    if sky_on != 0 { light::sky_light(r, &s.t); } else { r.sky.fill(0); }
    if emit != 0 { light::block_light(r, &s.t); } else { r.lr.fill(0); r.lg.fill(0); r.lb.fill(0); }
}
#[no_mangle] pub extern "C" fn light_hash(sy: u32) -> u32 { light::light_hash(reg(), sy as usize) }

// ---------- mesh ----------
/// mesh the section at region index `base`; returns total vertex count over the 3 buffers.
/// greedy: 0 off, 1 merge faces with identical light/AO/tile, 2 stats only (merge by tile, light wrong),
/// 3 flat light per cube face (light of the cell in front, stepped look) + merge by tile/anim/AO
#[no_mangle] pub extern "C" fn mesh(base: u32, y0: i32, greedy: u32) -> u32 {
    let s = st();
    let m = s.mesher.as_mut().unwrap();
    m.tile_only = greedy == 2;
    m.flat = greedy == 3;
    m.mesh(s.r.as_ref().unwrap(), &s.t, base as usize, y0, greedy != 0);
    m.bufs.iter().map(|b| b.verts() as u32).sum()
}
fn buf(b: u32) -> &'static mut mesh::Buf { &mut st().mesher.as_mut().unwrap().bufs[b as usize] }
#[no_mangle] pub extern "C" fn mesh_verts(b: u32) -> u32 { buf(b).verts() as u32 }
#[no_mangle] pub extern "C" fn mesh_pos(b: u32) -> *const f32 { buf(b).pos.as_ptr() }
#[no_mangle] pub extern "C" fn mesh_uv(b: u32) -> *const f32 { buf(b).uv.as_ptr() }
#[no_mangle] pub extern "C" fn mesh_lt(b: u32) -> *const u8 { buf(b).lt.as_ptr() }
#[no_mangle] pub extern "C" fn mesh_fx(b: u32) -> *const u8 { buf(b).fx.as_ptr() }
#[no_mangle] pub extern "C" fn mesh_tile(b: u32) -> *const u16 { buf(b).tile.as_ptr() }
/// opaque quads before greedy merging (last greedy mesh call)
#[no_mangle] pub extern "C" fn mesh_quads_in() -> u32 { st().mesher.as_ref().unwrap().quads_in }

// ---------- noise ----------
/// new Simplex(seed) (seed is any JS number; ToUint32 like mulberry). Returns a handle.
#[no_mangle] pub extern "C" fn simplex_new(seed: f64) -> u32 {
    let s = st();
    s.noise.push(Simplex::new(noise::to_uint32(seed)));
    (s.noise.len() - 1) as u32
}
#[no_mangle] pub extern "C" fn simplex_perm(h: u32) -> *const u8 { st().noise[h as usize].perm.as_ptr() }
#[no_mangle] pub extern "C" fn n2(h: u32, x: f64, y: f64) -> f64 { st().noise[h as usize].n2(x, y) }
#[no_mangle] pub extern "C" fn n3(h: u32, x: f64, y: f64, z: f64) -> f64 { st().noise[h as usize].n3(x, y, z) }
#[no_mangle] pub extern "C" fn fbm2(h: u32, x: f64, y: f64, oct: u32, lac: f64, gain: f64) -> f64 { st().noise[h as usize].fbm2(x, y, oct, lac, gain) }
#[no_mangle] pub extern "C" fn fbm3(h: u32, x: f64, y: f64, z: f64, oct: u32) -> f64 { st().noise[h as usize].fbm3(x, y, z, oct) }
/// f64 scratch for grid results (valid until the next scratch call that grows it)
#[no_mangle] pub extern "C" fn scratch(n: u32) -> *mut f64 {
    let s = &mut st().scratch;
    if s.len() < n as usize { s.resize(n as usize, 0.0); }
    s.as_mut_ptr()
}
/// out[iz*nx + ix] = fbm2((x0 + ix*xs) / xd, (z0 + iz*zs) / zd)  (oct 0 = plain n2)
#[no_mangle] pub extern "C" fn grid2(h: u32, nx: u32, nz: u32, x0: f64, xs: f64, xd: f64, z0: f64, zs: f64, zd: f64, oct: u32, lac: f64, gain: f64) -> *const f64 {
    let s = st();
    let n = (nx * nz) as usize;
    if s.scratch.len() < n { s.scratch.resize(n, 0.0); }
    let sx = &s.noise[h as usize];
    for iz in 0..nz as usize {
        let z = (z0 + iz as f64 * zs) / zd;
        for ixx in 0..nx as usize {
            let x = (x0 + ixx as f64 * xs) / xd;
            s.scratch[iz * nx as usize + ixx] = if oct == 0 { sx.n2(x, z) } else { sx.fbm2(x, z, oct, lac, gain) };
        }
    }
    s.scratch.as_ptr()
}
/// out[(iz*nx + ix)*ny + iy] = n3 / fbm3 at ((x0+ix*xs)/xd, (y0+iy*ys)/yd, (z0+iz*zs)/zd)  (oct 0 = plain n3)
#[no_mangle] pub extern "C" fn grid3(h: u32, nx: u32, ny: u32, nz: u32, x0: f64, xs: f64, xd: f64, y0: f64, ys: f64, yd: f64, z0: f64, zs: f64, zd: f64, oct: u32) -> *const f64 {
    let s = st();
    let n = (nx * ny * nz) as usize;
    if s.scratch.len() < n { s.scratch.resize(n, 0.0); }
    let sx = &s.noise[h as usize];
    let mut o = 0usize;
    for iz in 0..nz as usize {
        let z = (z0 + iz as f64 * zs) / zd;
        for ixx in 0..nx as usize {
            let x = (x0 + ixx as f64 * xs) / xd;
            for iy in 0..ny as usize {
                let y = (y0 + iy as f64 * ys) / yd;
                s.scratch[o] = if oct == 0 { sx.n3(x, y, z) } else { sx.fbm3(x, y, z, oct) };
                o += 1;
            }
        }
    }
    s.scratch.as_ptr()
}

// ---------- aetherplant parametric synth, birds, sfx & shimmer reverb ----------
#[no_mangle] pub extern "C" fn synth_params_ptr() -> *mut f32 { st().synth.params.as_mut_ptr() }
#[no_mangle] pub extern "C" fn synth_out_left() -> *const f32 { st().synth.left.as_ptr() }
#[no_mangle] pub extern "C" fn synth_out_right() -> *const f32 { st().synth.right.as_ptr() }

#[no_mangle]
pub extern "C" fn synth_render_voice(sr: f32, freq: f32, dur: f32, vel: f32, seed: u32) -> u32 {
    st().synth.render_voice(sr, freq, dur, vel, seed) as u32
}

#[no_mangle]
pub extern "C" fn synth_render_bird(
    sr: f32, base_freq: f32, sweep_ratio: f32, contour: u32,
    trill_rate: f32, trill_depth: f32, syllables: u32, spacing: f32,
    syl_dur: f32, brightness: f32, breath: f32, seed: u32,
) -> u32 {
    st().synth.render_bird(
        sr, base_freq, sweep_ratio, contour,
        trill_rate, trill_depth, syllables, spacing,
        syl_dur, brightness, breath, seed,
    ) as u32
}

#[no_mangle]
pub extern "C" fn synth_render_sfx(
    sr: f32, kind: u32, pitch: f32, dur: f32,
    resonance: f32, grit: f32, brightness: f32, seed: u32,
) -> u32 {
    st().synth.render_sfx(sr, kind, pitch, dur, resonance, grit, brightness, seed) as u32
}

#[no_mangle]
pub extern "C" fn synth_render_drum(sr: f32, kind: u32, pitch: f32, dur: f32, punch: f32, seed: u32) -> u32 {
    st().synth.render_drum(sr, kind, pitch, dur, punch, seed) as u32
}

#[no_mangle]
pub extern "C" fn synth_render_material(sr: f32, material: u32, action: u32, intensity: f32, pitch: f32, seed: u32) -> u32 {
    st().synth.render_material(sr, material, action, intensity, pitch, seed) as u32
}

#[no_mangle]
pub extern "C" fn synth_render_weather(sr: f32, kind: u32, dur: f32, intensity: f32, brightness: f32, seed: u32) -> u32 {
    st().synth.render_weather(sr, kind, dur, intensity, brightness, seed) as u32
}

#[no_mangle]
pub extern "C" fn synth_render_reverb_ir(sr: f32, preset: u32, dur: f32, damp: f32, shimmer: f32) -> u32 {
    st().synth.render_reverb_ir(sr, preset, dur, damp, shimmer) as u32
}

// ---------- voice mixer (audio worklet): thousands of voices, the loudest ~1000 mixed per 128-frame block ----------
#[no_mangle] pub extern "C" fn mix_init(sr: f32, max_voices: u32, audible: u32) { st().mix.init(sr, max_voices as usize, audible as usize) }
#[no_mangle] pub extern "C" fn mix_sample_alloc(len: u32) -> u32 { st().mix.sample_alloc(len as usize) }
#[no_mangle] pub extern "C" fn mix_sample_ptr(id: u32) -> *mut f32 { st().mix.samples[id as usize].as_mut_ptr() }
#[no_mangle] pub extern "C" fn mix_start(sample: u32, prio: u32, flags: u32, delay: f32, offset: f32) -> u32 { st().mix.start(sample, prio as u8, flags, delay, offset) }
#[no_mangle] pub extern "C" fn mix_set(h: u32, p: u32, v: f32, tc: f32) { st().mix.set(h, p, v, tc) }
#[no_mangle] pub extern "C" fn mix_listener_ptr() -> *mut f32 { st().mix.lis.as_mut_ptr() }
#[no_mangle] pub extern "C" fn mix_er_ptr() -> *mut f32 { st().mix.er_taps.as_mut_ptr() }
#[no_mangle] pub extern "C" fn mix_process() { st().mix.process() }
#[no_mangle] pub extern "C" fn mix_out_ptr() -> *const f32 { st().mix.out.as_ptr() }
#[no_mangle] pub extern "C" fn mix_stats_ptr() -> *const u32 { st().mix.stats.as_ptr() }
