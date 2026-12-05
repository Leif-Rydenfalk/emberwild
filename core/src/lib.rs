//! Emberwild core kernels for wasm32 with a flat C ABI (no JS objects cross the boundary).
//! JS (src/core/core.js) writes typed arrays straight into wasm memory through the pointers
//! returned here, calls a kernel, and reads results through views. No wasm-bindgen shim.
//!
//! State is one global instance (wasm is single threaded; each worker has its own instance).

pub mod acoustics;
pub mod aura;
pub mod chunkcodec;
pub mod cull;
pub mod fields;
pub mod fluids;
pub mod light;
pub mod loregen;
pub mod magic;
pub mod mesh;
pub mod mixer;
pub mod nav;
pub mod noise;
pub mod particles;
pub mod phys;
pub mod synth;
pub mod soundlab;
pub mod tables;
pub mod texgen;
pub mod villagers;

use cull::{CullState, ForestCullState, RunCullState};
use fields::{GrassScanState, LeafScanState, PlantPackState, VoxelFillState};
use light::Region;
use mesh::Mesher;
use noise::Simplex;
use particles::ParticlesState;
use synth::SynthEngine;
use tables::*;
use villagers::VillagerEngine;

pub struct State {
    pub t: Tables,
    pub r: Option<Region>,
    pub mesher: Option<Mesher>,
    pub noise: Vec<Simplex>,
    pub scratch: Vec<f64>,
    pub synth: SynthEngine,
    pub cull: CullState,
    pub forest: ForestCullState,
    pub run_cull: RunCullState,
    pub particles: ParticlesState,
    pub vox: VoxelFillState,
    pub leaf: LeafScanState,
    pub plant: PlantPackState,
    pub grass_scan: GrassScanState,
    pub villagers: VillagerEngine,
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
                cull: CullState::new(),
                forest: ForestCullState::new(),
                run_cull: RunCullState::new(),
                particles: ParticlesState::new(),
                vox: VoxelFillState::new(),
                leaf: LeafScanState::new(),
                plant: PlantPackState::new(),
                grass_scan: GrassScanState::new(),
                villagers: VillagerEngine::new(),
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

// ---------- aetherplant 86debce: Long Hall FDN reverb in place, the Dread Symphony and DnB Dread track mixers ----------
#[no_mangle] pub extern "C" fn synth_alloc_stereo(n: u32) -> u32 { st().synth.ensure_len(n as usize); n }
#[no_mangle] pub extern "C" fn synth_in_left() -> *mut f32 { st().synth.left.as_mut_ptr() }
#[no_mangle] pub extern "C" fn synth_in_right() -> *mut f32 { st().synth.right.as_mut_ptr() }
#[no_mangle]
pub extern "C" fn synth_process_long_hall(n: u32, sr: f32, rt60: f32, wet: f32, damp_hz: f32, mod_depth: f32) -> u32 {
    st().synth.process_long_hall_inplace(n as usize, sr, rt60, wet, damp_hz, mod_depth);
    n
}
#[no_mangle]
pub extern "C" fn synth_render_dread_track(sr: f32, seed: u32, dur_sec: f32, darkness: f32, danger: f32) -> u32 {
    st().synth.render_dread_track(sr, seed, dur_sec, darkness, danger) as u32
}
#[no_mangle]
pub extern "C" fn synth_render_dnb_dread(sr: f32, seed: u32, dur_sec: f32, darkness: f32, danger: f32) -> u32 {
    st().synth.render_dnb_dread(sr, seed, dur_sec, darkness, danger) as u32
}

// ---------- world visibility cull BFS (core/src/cull.rs) ----------
#[no_mangle] pub extern "C" fn cull_init(n: u32) -> *mut u16 { let c = &mut st().cull; c.ensure(n as usize); c.conn.as_mut_ptr() }
#[no_mangle] pub extern "C" fn cull_vis_ptr() -> *const u32 { st().cull.vis.as_ptr() }
#[no_mangle] pub extern "C" fn cull_stamp() -> u32 { st().cull.stamp }
/// Runs visibility flood; returns 1 if enclosed else 0 (read stamp via cull_stamp, vis array via cull_vis_ptr)
#[no_mangle] pub extern "C" fn cull_flood(d: u32, yn: u32, r: u32, cby: u32) -> u32 { st().cull.flood(d as usize, yn as usize, r as usize, cby as usize).1 }

// ---------- far-forest frustum + mask culling & bucket packing (core/src/cull.rs) ----------
#[no_mangle] pub extern "C" fn forest_planes_ptr() -> *mut f32 { st().forest.planes.as_mut_ptr() }
#[no_mangle] pub extern "C" fn forest_mask_ptr(bytes: u32) -> *mut u8 { let f = &mut st().forest; if f.mask.len() < bytes as usize { f.mask.resize(bytes as usize, 0); } f.mask.as_mut_ptr() }
#[no_mangle] pub extern "C" fn forest_models_ptr(slots: u32) -> *mut u32 { let f = &mut st().forest; f.models.resize(slots as usize * 4, 0); f.models.as_mut_ptr() }
#[no_mangle] pub extern "C" fn forest_in_ptr(floats: u32) -> *mut f32 { let f = &mut st().forest; if f.input.len() < floats as usize { f.input.resize(floats as usize, 0.0); } f.input.as_mut_ptr() }
#[no_mangle] pub extern "C" fn forest_begin(frustum_on: u32, mask_on: u32, mask_x: i32, mask_z: i32, mask_n: i32) { st().forest.begin(frustum_on != 0, mask_on != 0, mask_x, mask_z, mask_n); }
#[no_mangle] pub extern "C" fn forest_set_lod(cam_x: f64, cam_z: f64, f4_dist_sq: f64) { st().forest.set_lod(cam_x, cam_z, f4_dist_sq); }
#[no_mangle]
pub extern "C" fn forest_push(n_trees: u32, f_res: u32, exact: u32, x0: f32, z0: f32, x1: f32, z1: f32, max_total: u32, radius: f32) {
    st().forest.push_trees(n_trees as usize, f_res, exact, x0, z0, x1, z1, max_total, radius);
}
#[no_mangle] pub extern "C" fn forest_bucket_count(b: u32) -> u32 { st().forest.counts.get(b as usize).copied().unwrap_or(0) }
#[no_mangle] pub extern "C" fn forest_ti_ptr(b: u32) -> *const f32 { st().forest.ti[b as usize].as_ptr() }
#[no_mangle] pub extern "C" fn forest_tm_ptr(b: u32) -> *const f32 { st().forest.tm[b as usize].as_ptr() }
#[no_mangle] pub extern "C" fn forest_stats_ptr() -> *const u32 { st().forest.stats.as_ptr() }

// ---------- LOD.runCull chunk-run frustum + backface culling (core/src/cull.rs) ----------
#[no_mangle] pub extern "C" fn runcull_planes_ptr() -> *mut f64 { st().run_cull.planes.as_mut_ptr() }
#[no_mangle] pub extern "C" fn runcull_begin(ex: f64, ey: f64, ez: f64, bf: u32) { st().run_cull.begin(ex, ey, ez, bf != 0); }
#[no_mangle] pub extern "C" fn runcull_cand_ptr(len: u32) -> *mut f64 { st().run_cull.ensure_cand(len as usize) }
#[no_mangle] pub extern "C" fn runcull_mesh(n_runs: u32) -> u32 { st().run_cull.cull_mesh(n_runs as usize) }
#[no_mangle] pub extern "C" fn runcull_starts_ptr() -> *const i32 { st().run_cull.starts.as_ptr() }
#[no_mangle] pub extern "C" fn runcull_counts_ptr() -> *const i32 { st().run_cull.counts.as_ptr() }
#[no_mangle] pub extern "C" fn runcull_all() -> f64 { st().run_cull.all_idx }
#[no_mangle] pub extern "C" fn runcull_kept() -> f64 { st().run_cull.kept_idx }

// ---------- Particles.update 1:1 physics & swap-remove (core/src/particles.rs) ----------
#[no_mangle] pub extern "C" fn part_ensure(n: u32) { st().particles.ensure(n as usize); }
#[no_mangle] pub extern "C" fn part_pos_ptr() -> *mut f32 { st().particles.pos.as_mut_ptr() }
#[no_mangle] pub extern "C" fn part_vel_ptr() -> *mut f32 { st().particles.vel.as_mut_ptr() }
#[no_mangle] pub extern "C" fn part_col_ptr() -> *mut f32 { st().particles.col.as_mut_ptr() }
#[no_mangle] pub extern "C" fn part_uv_ptr() -> *mut f32 { st().particles.uv.as_mut_ptr() }
#[no_mangle] pub extern "C" fn part_lit_ptr() -> *mut f32 { st().particles.lit.as_mut_ptr() }
#[no_mangle] pub extern "C" fn part_misc_ptr() -> *mut f32 { st().particles.misc.as_mut_ptr() }
#[no_mangle] pub extern "C" fn part_org_ptr() -> *mut f32 { st().particles.org.as_mut_ptr() }
#[no_mangle] pub extern "C" fn part_life_ptr() -> *mut f32 { st().particles.life.as_mut_ptr() }
#[no_mangle] pub extern "C" fn part_life0_ptr() -> *mut f32 { st().particles.life0.as_mut_ptr() }
#[no_mangle] pub extern "C" fn part_size0_ptr() -> *mut f32 { st().particles.size0.as_mut_ptr() }
#[no_mangle] pub extern "C" fn part_grav_ptr() -> *mut f32 { st().particles.grav.as_mut_ptr() }
#[no_mangle] pub extern "C" fn part_drag_ptr() -> *mut f32 { st().particles.drag.as_mut_ptr() }
#[no_mangle] pub extern "C" fn part_spin_ptr() -> *mut f32 { st().particles.spin.as_mut_ptr() }
#[no_mangle] pub extern "C" fn part_swirl_ptr() -> *mut f32 { st().particles.swirl.as_mut_ptr() }
#[no_mangle] pub extern "C" fn part_base_ptr() -> *mut f32 { st().particles.base.as_mut_ptr() }
#[no_mangle] pub extern "C" fn part_anim_ptr() -> *mut u8 { st().particles.anim.as_mut_ptr() }
#[no_mangle] pub extern "C" fn part_flag_ptr() -> *mut u8 { st().particles.flag.as_mut_ptr() }
#[no_mangle] pub extern "C" fn part_col_idx_ptr() -> *const u32 { st().particles.col_idx.as_ptr() }
#[no_mangle] pub extern "C" fn part_col_old_ptr() -> *const f32 { st().particles.col_old.as_ptr() }
#[no_mangle] pub extern "C" fn part_col_n() -> u32 { st().particles.col_n }
#[no_mangle]
pub extern "C" fn part_step(
    n_in: u32, dt: f64, has_world: u32, has_nk: u32,
    nk_x: f64, nk_y: f64, nk_z: f64, nk_d_sq: f64,
    wind_x: f64, wind_z: f64,
) -> u32 {
    st().particles.step(n_in as usize, dt, has_world != 0, has_nk != 0, nk_x, nk_y, nk_z, nk_d_sq, wind_x, wind_z)
}

// ---------- voxel volume fill (core/src/fields.rs) ----------
#[no_mangle] pub extern "C" fn vox_tables_init(n: u32) { st().vox.init_tables(n as usize); }
#[no_mangle] pub extern "C" fn vox_occ_ptr() -> *mut u8 { st().vox.occ.as_mut_ptr() }
#[no_mangle] pub extern "C" fn vox_alb_ptr() -> *mut u8 { st().vox.alb.as_mut_ptr() }
#[no_mangle] pub extern "C" fn vox_emi_ptr() -> *mut u8 { st().vox.emi.as_mut_ptr() }
#[no_mangle] pub extern "C" fn vox_sec_ptr() -> *mut u16 { st().vox.sec.as_mut_ptr() }
#[no_mangle] pub extern "C" fn vox_out_ptr() -> *const u8 { st().vox.out_buf.as_ptr() }
#[no_mangle] pub extern "C" fn vox_emi_out_ptr() -> *const u8 { st().vox.out_ebuf.as_ptr() }
#[no_mangle] pub extern "C" fn vox_fill(uniform_id: i32, with_emi: u32) { st().vox.fill(uniform_id, with_emi); }

// ---------- leaf field scanChunk (core/src/fields.rs) ----------
#[no_mangle] pub extern "C" fn leaf_tables_init(n: u32) { st().leaf.init_tables(n as usize); }
#[no_mangle] pub extern "C" fn leaf_lf_ptr() -> *mut u8 { st().leaf.lf.as_mut_ptr() }
#[no_mangle] pub extern "C" fn leaf_tile_ptr() -> *mut u16 { st().leaf.tile.as_mut_ptr() }
#[no_mangle] pub extern "C" fn leaf_closed_ptr() -> *mut u8 { st().leaf.closed.as_mut_ptr() }
#[no_mangle] pub extern "C" fn leaf_logt_ptr() -> *mut u16 { st().leaf.logt.as_mut_ptr() }
#[no_mangle] pub extern "C" fn leaf_snow_ptr() -> *mut u8 { st().leaf.snow.as_mut_ptr() }
#[no_mangle] pub extern "C" fn leaf_valid_ptr() -> *mut u8 { st().leaf.valid.as_mut_ptr() }
#[no_mangle] pub extern "C" fn leaf_prepare(ny: u32) { st().leaf.prepare(ny as usize); }
#[no_mangle] pub extern "C" fn leaf_grid_ptr() -> *mut u16 { st().leaf.grid.as_mut_ptr() }
#[no_mangle] pub extern "C" fn leaf_light_ptr() -> *mut u16 { st().leaf.light.as_mut_ptr() }
#[no_mangle] pub extern "C" fn leaf_scan(x0: i32, y0: i32, z0: i32, ny: i32) -> u32 { st().leaf.scan(x0, y0, z0, ny) }
#[no_mangle] pub extern "C" fn leaf_out_ptr() -> *const f32 { st().leaf.out.as_ptr() }
#[no_mangle] pub extern "C" fn leaf_meta_ptr() -> *const f32 { st().leaf.meta.as_ptr() }

// ---------- grass field active plant compaction (core/src/fields.rs) ----------
#[no_mangle] pub extern "C" fn plant_data_ptr(bytes: u32) -> *mut u8 { let p = &mut st().plant; p.ensure(bytes as usize); p.data.as_mut_ptr() }
#[no_mangle] pub extern "C" fn plant_pack(s: i32, cam_x: i32, cam_z: i32, r: i32) -> u32 { st().plant.pack(s, cam_x, cam_z, r) }
#[no_mangle] pub extern "C" fn plant_out_ptr() -> *const f32 { st().plant.out.as_ptr() }

// ---------- grass field column surface/canopy/plant/shade scan (core/src/fields.rs) ----------
#[no_mangle] pub extern "C" fn grass_tables_init(n: u32) { st().grass_scan.init_tables(n as usize); }
#[no_mangle] pub extern "C" fn grass_ty_ptr() -> *mut u8 { st().grass_scan.ty.as_mut_ptr() }
#[no_mangle] pub extern "C" fn grass_leaf_ptr() -> *mut u8 { st().grass_scan.leaf.as_mut_ptr() }
#[no_mangle] pub extern "C" fn grass_sway_ptr() -> *mut u8 { st().grass_scan.sway.as_mut_ptr() }
#[no_mangle] pub extern "C" fn grass_flags_ptr() -> *mut u8 { st().grass_scan.flags.as_mut_ptr() }
#[no_mangle] pub extern "C" fn grass_prepare(n_secs: u32, grid_ny: u32) { st().grass_scan.prepare(n_secs as usize, grid_ny as usize); }
#[no_mangle] pub extern "C" fn grass_sec_kind_ptr() -> *mut u8 { st().grass_scan.sec_kind.as_mut_ptr() }
#[no_mangle] pub extern "C" fn grass_sec_uni_ptr() -> *mut u16 { st().grass_scan.sec_uni.as_mut_ptr() }
#[no_mangle] pub extern "C" fn grass_grid_ptr() -> *mut u16 { st().grass_scan.grid.as_mut_ptr() }
#[no_mangle]
pub extern "C" fn grass_scan(cy_lo: i32, n_secs: i32, grid_y0: i32, grid_ny: i32, y_bot: i32, y_top: i32, kdx: f64, kdy: f64, kdz: f64) {
    st().grass_scan.scan(cy_lo, n_secs, grid_y0, grid_ny, y_bot, y_top, kdx, kdy, kdz);
}
#[no_mangle] pub extern "C" fn grass_out_ptr() -> *const i32 { st().grass_scan.out.as_ptr() }
// ---------- villager work, expansion, pathing & coarse simulation (core/src/villagers.rs) ----------
#[no_mangle] pub extern "C" fn vill_sched_ctx() -> *mut f32 { st().villagers.sched_ctx.as_mut_ptr() }
#[no_mangle] pub extern "C" fn vill_sched_alloc(n: u32) -> *mut f32 { let v = &mut st().villagers; v.alloc_schedule(n as usize); v.folk_in.as_mut_ptr() }
#[no_mangle] pub extern "C" fn vill_sched_run(n: u32) -> u32 { st().villagers.schedule_batch(n as usize) as u32 }
#[no_mangle] pub extern "C" fn vill_sched_needs() -> *const f32 { st().villagers.folk_needs_out.as_ptr() }
#[no_mangle] pub extern "C" fn vill_sched_acts() -> *const u32 { st().villagers.folk_act_out.as_ptr() }

#[no_mangle] pub extern "C" fn vill_spatial_alloc(nf: u32, nt: u32) { st().villagers.alloc_spatial(nf as usize, nt as usize); }
#[no_mangle] pub extern "C" fn vill_spatial_folk() -> *mut f32 { st().villagers.folk_pos.as_mut_ptr() }
#[no_mangle] pub extern "C" fn vill_spatial_tasks() -> *mut f32 { st().villagers.task_in.as_mut_ptr() }
#[no_mangle] pub extern "C" fn vill_spatial_run(nf: u32, nt: u32, shift: u32, peer_r: f32) -> u32 { st().villagers.spatial_assign(nf as usize, nt as usize, shift, peer_r) as u32 }
#[no_mangle] pub extern "C" fn vill_spatial_peers() -> *const i32 { st().villagers.folk_peer_out.as_ptr() }
#[no_mangle] pub extern "C" fn vill_spatial_assigned() -> *const i32 { st().villagers.folk_task_out.as_ptr() }

#[no_mangle] pub extern "C" fn vill_path_init(px: u32, py: u32, pz: u32) -> *mut u8 { let v = &mut st().villagers; v.init_path_grid(px as usize, py as usize, pz as usize); v.path_cells.as_mut_ptr() }
#[no_mangle] pub extern "C" fn vill_path_find(sx: i32, sy: i32, sz: i32, gx: i32, gy: i32, gz: i32, max_exp: u32, reach: i32) -> u32 { st().villagers.path_find(sx, sy, sz, gx, gy, gz, max_exp, reach) as u32 }
#[no_mangle] pub extern "C" fn vill_path_out() -> *const i32 { st().villagers.path_out.as_ptr() }
#[no_mangle] pub extern "C" fn vill_path_partial() -> u32 { st().villagers.path_partial }

#[no_mangle] pub extern "C" fn vill_site_init(ox: i32, oz: i32, w: u32, h: u32) -> u32 { st().villagers.init_site_grid(ox, oz, w as usize, h as usize) as u32 }
#[no_mangle] pub extern "C" fn vill_site_heights() -> *mut i16 { st().villagers.site_height.as_mut_ptr() }
#[no_mangle] pub extern "C" fn vill_site_flags() -> *mut u8 { st().villagers.site_flags.as_mut_ptr() }
#[no_mangle] pub extern "C" fn vill_survey_kinds() -> *mut u8 { st().villagers.survey_kind.as_mut_ptr() }
#[no_mangle] pub extern "C" fn vill_survey_scan(bx: i32, bz: i32, mt: u32, mr: u32, mc: u32, md: u32) -> u32 { st().villagers.survey_scan(bx, bz, mt, mr, mc, md) as u32 }
#[no_mangle] pub extern "C" fn vill_survey_out() -> *const i32 { st().villagers.survey_out.as_ptr() }
#[no_mangle] pub extern "C" fn vill_find_site(bx: i32, bz: i32, foot: i32, r0: i32, r1: i32, seed: u32) -> u32 { st().villagers.find_site(bx, bz, foot, r0, r1, seed) }
#[no_mangle] pub extern "C" fn vill_site_out() -> *const i32 { st().villagers.site_out.as_ptr() }
#[no_mangle] pub extern "C" fn vill_plan_structure(kind: u32, cx: i32, cy: i32, cz: i32, dx: i32, dz: i32, p0: i32, p1: i32) -> u32 { st().villagers.plan_structure(kind, cx, cy, cz, dx, dz, p0, p1) as u32 }
#[no_mangle] pub extern "C" fn vill_plan_out() -> *const i32 { st().villagers.plan_out.as_ptr() }

#[no_mangle] pub extern "C" fn vill_coarse_state() -> *mut f32 { st().villagers.coarse_state.as_mut_ptr() }
#[no_mangle] pub extern "C" fn vill_coarse_alloc(na: u32, ns: u32) { st().villagers.alloc_coarse(na as usize, ns as usize); }
#[no_mangle] pub extern "C" fn vill_coarse_folk() -> *mut u8 { st().villagers.coarse_folk.as_mut_ptr() }
#[no_mangle] pub extern "C" fn vill_coarse_mats() -> *mut u8 { st().villagers.coarse_job_mats.as_mut_ptr() }
#[no_mangle] pub extern "C" fn vill_coarse_run(na: u32) -> u32 { st().villagers.coarse_sim(na as usize) }

#[no_mangle] pub extern "C" fn vill_econ_meta() -> *mut f64 { st().villagers.econ_meta.as_mut_ptr() }
#[no_mangle] pub extern "C" fn vill_econ_slots() -> *mut u32 { st().villagers.econ_slots.as_mut_ptr() }
#[no_mangle] pub extern "C" fn vill_econ_stock() -> *mut f64 { st().villagers.econ_stock.as_mut_ptr() }
#[no_mangle] pub extern "C" fn vill_econ_made() -> *mut f64 { st().villagers.econ_made.as_mut_ptr() }
#[no_mangle] pub extern "C" fn vill_econ_need() -> *const f64 { st().villagers.econ_need.as_ptr() }
#[no_mangle] pub extern "C" fn vill_econ_price() -> *const f64 { st().villagers.econ_price.as_ptr() }
#[no_mangle] pub extern "C" fn vill_econ_workers() -> *const u32 { st().villagers.econ_workers.as_ptr() }
#[no_mangle] pub extern "C" fn vill_econ_hour() -> u32 { st().villagers.econ_hour() }
#[no_mangle] pub extern "C" fn vill_econ_prices() { st().villagers.econ_prices(); }

#[no_mangle] pub extern "C" fn vill_threat_alloc(w: u32, h: u32, nl: u32, nm: u32, ng: u32) -> u32 { st().villagers.threat_alloc(w as usize, h as usize, nl as usize, nm as usize, ng as usize) as u32 }
#[no_mangle] pub extern "C" fn vill_threat_lights() -> *mut f32 { st().villagers.threat_lights.as_mut_ptr() }
#[no_mangle] pub extern "C" fn vill_threat_mobs() -> *mut f32 { st().villagers.threat_mobs.as_mut_ptr() }
#[no_mangle] pub extern "C" fn vill_threat_guards() -> *mut f32 { st().villagers.threat_guards.as_mut_ptr() }
#[no_mangle] pub extern "C" fn vill_threat_compute(ox: i32, oz: i32, w: u32, h: u32, nl: u32, nm: u32, ng: u32) -> u32 { st().villagers.threat_compute(ox, oz, w as usize, h as usize, nl as usize, nm as usize, ng as usize) as u32 }
#[no_mangle] pub extern "C" fn vill_threat_field() -> *const f32 { st().villagers.threat_field.as_ptr() }
#[no_mangle] pub extern "C" fn vill_threat_safest(fx: f32, fz: f32, max_r: f32) -> u32 { st().villagers.threat_safest(fx, fz, max_r) }
#[no_mangle] pub extern "C" fn vill_threat_patrol(bx: f32, bz: f32, r_min: f32, r_max: f32) -> u32 { st().villagers.threat_patrol(bx, bz, r_min, r_max) }
#[no_mangle] pub extern "C" fn vill_threat_query_out() -> *const f32 { st().villagers.threat_query_out.as_ptr() }

