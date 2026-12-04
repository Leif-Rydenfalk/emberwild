//! Visibility culling kernels (1:1 parity with JS):
//! 1. `cull_flood`: 3D section visibility BFS flood-fill (`src/world.js cull()`).
//! 2. `forest_cull_run`: Far-forest per-tree 6-plane frustum + chunk/surface mask culling, distance `f=4` LOD & bucket packing (`src/lod/farforest.js fill()`).
//! 3. `run_cull`: FarSurface chunk-run backface + frustum culling & adjacent-run coalescing (`src/lod.js runCull()`).

/// Face-pair connectivity bit index (matches `src/world.js` `CULL_PAIR`).
/// Faces: 0 +x, 1 -x, 2 +y, 3 -y, 4 +z, 5 -z.
const CULL_PAIR: [u8; 36] = {
    let mut t = [0u8; 36];
    let mut k = 0u8;
    let mut a = 0usize;
    while a < 6 {
        let mut b = a + 1;
        while b < 6 {
            t[a * 6 + b] = k;
            t[b * 6 + a] = k;
            k += 1;
            b += 1;
        }
        a += 1;
    }
    t
};

pub struct CullState {
    pub conn: Vec<u16>,
    pub seen: Vec<u32>,
    pub vis: Vec<u32>,
    pub q: Vec<i32>,
    pub stamp: u32,
}

impl CullState {
    pub fn new() -> Self {
        Self {
            conn: Vec::new(),
            seen: Vec::new(),
            vis: Vec::new(),
            q: Vec::new(),
            stamp: 0,
        }
    }

    pub fn ensure(&mut self, n: usize) {
        if self.conn.len() < n {
            self.conn.resize(n, 0x7fff);
            self.seen.resize(n * 7, 0);
            self.vis.resize(n, 0);
            self.q.resize(n * 7 * 2, 0);
        }
    }

    /// Runs the exact 1:1 monotonic 6-face BFS visibility flood from camera section `(R, cby, R)`.
    /// Writes `vis[i] == stamp` for all reached sections and returns `(stamp, enclosed)`.
    pub fn flood(&mut self, d: usize, yn: usize, r: usize, cby: usize) -> (u32, u32) {
        let n = d * d * yn;
        self.ensure(n);
        let stamp = self.stamp.wrapping_add(1);
        let stamp = if stamp == 0 {
            self.seen[..n * 7].fill(0);
            self.vis[..n].fill(0);
            1
        } else {
            stamp
        };
        self.stamp = stamp;

        let dx_step: [isize; 6] = [
            (yn * d) as isize,
            -((yn * d) as isize),
            1,
            -1,
            yn as isize,
            -(yn as isize),
        ];

        let start = ((r * d) + r) * yn + cby;
        let mut qh = 0usize;
        let mut qt = 0usize;
        self.q[qt] = start as i32;
        qt += 1;
        self.q[qt] = 6;
        qt += 1;
        self.vis[start] = stamp;
        self.seen[start * 7 + 6] = stamp;

        let conn = &self.conn;
        let seen = &mut self.seen;
        let vis = &mut self.vis;
        let q = &mut self.q;

        while qh < qt {
            let idx = q[qh] as usize;
            let ef = q[qh + 1] as usize;
            qh += 2;
            let bits = conn[idx];
            let by = idx % yn;
            let tmp = (idx - by) / yn;
            let bz = tmp % d;
            let bx = tmp / d;

            for f in 0..6usize {
                if ef != 6 && (f == ef || (bits & (1u16 << CULL_PAIR[ef * 6 + f])) == 0) {
                    continue;
                }
                let back = match f {
                    0 => bx < r,
                    1 => bx > r,
                    2 => by < cby,
                    3 => by > cby,
                    4 => bz < r,
                    _ => bz > r,
                };
                if back {
                    continue;
                }
                let oob = match f {
                    0 => bx == d - 1,
                    1 => bx == 0,
                    2 => by == yn - 1,
                    3 => by == 0,
                    4 => bz == d - 1,
                    _ => bz == 0,
                };
                if oob {
                    continue;
                }
                let nn = (idx as isize + dx_step[f]) as usize;
                let nf = f ^ 1;
                let sk = nn * 7 + nf;
                if seen[sk] == stamp {
                    continue;
                }
                seen[sk] = stamp;
                vis[nn] = stamp;
                q[qt] = nn as i32;
                q[qt + 1] = nf as i32;
                qt += 2;
            }
        }

        // 26 neighbors around camera section always visible (matches world.js lines 2337-2340)
        for a in -1isize..=1 {
            let bx = r as isize + a;
            if bx < 0 || bx >= d as isize { continue; }
            for b2 in -1isize..=1 {
                let bz = r as isize + b2;
                if bz < 0 || bz >= d as isize { continue; }
                for c2 in -1isize..=1 {
                    let by = cby as isize + c2;
                    if by < 0 || by >= yn as isize { continue; }
                    vis[((bx as usize) * d + (bz as usize)) * yn + (by as usize)] = stamp;
                }
            }
        }

        // Enclosed check: flood did not reach top or any side boundary of box
        let mut enclosed = 1u32;
        'outer: for bx in 0..d {
            for bz in 0..d {
                let base = (bx * d + bz) * yn;
                if vis[base + yn - 1] == stamp {
                    enclosed = 0;
                    break 'outer;
                }
                if bx == 0 || bz == 0 || bx == d - 1 || bz == d - 1 {
                    for by in 0..yn {
                        if vis[base + by] == stamp {
                            enclosed = 0;
                            break 'outer;
                        }
                    }
                }
            }
        }

        (stamp, enclosed)
    }
}

// ---------- FarForest per-tree frustum + chunk/surface mask culling & bucket packing ----------
// Matches `src/lod/farforest.js` (`NB = 19`, `B0 = 3`, `B1 = 12`, `FOREST_STRIDE = 5`).
pub const FOREST_NB: usize = 19;
const FOREST_CAP: [u32; FOREST_NB] = [
    8, 12, 16, 24, 32, 48, 64, 96, 128, 192, 256, 384, 512, 768, 1024, 1536, 2048, 3072, 4096,
];

#[inline]
fn bucket_of(q: u32) -> usize {
    let mut i = 0usize;
    while i < FOREST_NB - 1 && FOREST_CAP[i] < q {
        i += 1;
    }
    i
}

pub struct ForestCullState {
    // 6 normalized frustum planes: [nx, ny, nz, d] * 6 = 24 f32s; plane test: nx*x + ny*y + nz*z + d >= -radius
    pub planes: [f32; 24],
    pub frustum_on: bool,
    // Chunk + surface mask (RG8 bytes, mask_n x mask_n x 2), origin (mask_x, mask_z)
    pub mask: Vec<u8>,
    pub mask_x: i32,
    pub mask_z: i32,
    pub mask_n: i32,
    pub mask_on: bool,
    // Model lookup table per slot: 4 u32s per slot: [off_f2, quads_f2, off_f4, quads_f4] (quads==0 => absent)
    pub models: Vec<u32>,
    // Scratch input buffer for one tile's trees (5 f32s per tree: x, y, z, slot, orient)
    pub input: Vec<f32>,
    // Per-bucket packed outputs
    pub counts: [u32; FOREST_NB],
    pub ti: [Vec<f32>; FOREST_NB],
    pub tm: [Vec<f32>; FOREST_NB],
    // Distance-adaptive f=4 LOD (past f4_dist_sq horizontal from camera, pick f=4 when available on non-exact tiles)
    pub cam_x: f64,
    pub cam_z: f64,
    pub f4_dist_sq: f64,
    // Stats: [total_kept, total_quads, culled_frustum, culled_mask, culled_bounds, f4_lod]
    pub stats: [u32; 6],
}

impl ForestCullState {
    pub fn new() -> Self {
        Self {
            planes: [0.0; 24],
            frustum_on: false,
            mask: Vec::new(),
            mask_x: 0,
            mask_z: 0,
            mask_n: 0,
            mask_on: false,
            models: Vec::new(),
            input: Vec::new(),
            counts: [0; FOREST_NB],
            ti: core::array::from_fn(|_| Vec::new()),
            tm: core::array::from_fn(|_| Vec::new()),
            cam_x: 0.0,
            cam_z: 0.0,
            f4_dist_sq: 0.0,
            stats: [0; 6],
        }
    }

    pub fn set_lod(&mut self, cam_x: f64, cam_z: f64, f4_dist_sq: f64) {
        self.cam_x = cam_x;
        self.cam_z = cam_z;
        self.f4_dist_sq = f4_dist_sq;
    }

    pub fn begin(&mut self, frustum_on: bool, mask_on: bool, mask_x: i32, mask_z: i32, mask_n: i32) {
        self.frustum_on = frustum_on;
        self.mask_on = mask_on && mask_n > 0;
        self.mask_x = mask_x;
        self.mask_z = mask_z;
        self.mask_n = mask_n;
        self.counts = [0; FOREST_NB];
        self.stats = [0; 6];
        for b in 0..FOREST_NB {
            self.ti[b].clear();
            self.tm[b].clear();
        }
    }

    /// Processes `n_trees` trees from `self.input` inside `[x0, x1) x [z0, z1)`,
    /// choosing resolution `f` (2 or 4; `exact != 0` forbids fallback to the other resolution),
    /// culling against `mask` (matching `farHidden()` with `FAR_UNDER_SURF`) and the 6 frustum planes
    /// (sphere centered at `(x, y + 8.0, z)` with `radius`, matching `TREE_PULL`), and packing into buckets.
    pub fn push_trees(
        &mut self,
        n_trees: usize,
        f: u32,
        exact: u32,
        x0: f32,
        z0: f32,
        x1: f32,
        z1: f32,
        max_total: u32,
        radius: f32,
    ) {
        let model_slots = self.models.len() / 4;
        let mut total = self.stats[0];
        let mut quads = self.stats[1];
        let mut c_frust = self.stats[2];
        let mut c_mask = self.stats[3];
        let mut c_bounds = self.stats[4];
        let mut c_f4 = self.stats[5];
        let use_frust = self.frustum_on;
        let use_mask = self.mask_on;
        let mx = self.mask_x;
        let mz = self.mask_z;
        let mn = self.mask_n;
        let p = self.planes;
        let want_f2 = f == 2;
        let exact_b = exact != 0;
        let cam_x = self.cam_x;
        let cam_z = self.cam_z;
        let f4_dist_sq = self.f4_dist_sq;
        let use_f4_lod = want_f2 && !exact_b && f4_dist_sq > 0.0;

        let inp = &self.input;
        let models = &self.models;
        let mask = &self.mask;

        for i in 0..n_trees {
            if total >= max_total {
                break;
            }
            let o = i * 5;
            let x = inp[o];
            let z = inp[o + 2];
            if x < x0 || x >= x1 || z < z0 || z >= z1 {
                c_bounds += 1;
                continue;
            }
            let y = inp[o + 1];

            // Chunk / FarSurface mask test (exact match to farvert.js farHidden() under FAR_UNDER_SURF)
            if use_mask {
                let cx = (x * 0.0625).floor() as i32 - mx;
                let cz = (z * 0.0625).floor() as i32 - mz;
                if cx >= 0 && cz >= 0 && cx < mn && cz < mn {
                    let mi = ((cz * mn + cx) * 2) as usize;
                    if mi + 1 < mask.len() && (mask[mi] >= 255 || mask[mi + 1] >= 255) {
                        c_mask += 1;
                        continue;
                    }
                }
            }

            // 6-plane conservative frustum sphere test around (x, y + 8, z), radius = 22 (+ pad)
            if use_frust {
                let cy = y + 8.0;
                let neg_r = -radius;
                if p[0] * x + p[1] * cy + p[2] * z + p[3] < neg_r
                    || p[4] * x + p[5] * cy + p[6] * z + p[7] < neg_r
                    || p[8] * x + p[9] * cy + p[10] * z + p[11] < neg_r
                    || p[12] * x + p[13] * cy + p[14] * z + p[15] < neg_r
                    || p[16] * x + p[17] * cy + p[18] * z + p[19] < neg_r
                    || p[20] * x + p[21] * cy + p[22] * z + p[23] < neg_r
                {
                    c_frust += 1;
                    continue;
                }
            }

            let slot_f = inp[o + 3];
            if slot_f < 0.0 {
                continue;
            }
            let slot = slot_f as usize;
            if slot >= model_slots {
                continue;
            }
            let mo = slot * 4;
            let (off, q) = if want_f2 {
                let mut use_coarse = false;
                if use_f4_lod && models[mo + 3] > 0 {
                    let dx = x as f64 - cam_x;
                    let dz = z as f64 - cam_z;
                    if dx * dx + dz * dz > f4_dist_sq {
                        use_coarse = true;
                    }
                }
                if use_coarse {
                    c_f4 += 1;
                    (models[mo + 2], models[mo + 3])
                } else {
                    let q2 = models[mo + 1];
                    if q2 > 0 {
                        (models[mo], q2)
                    } else if !exact_b && models[mo + 3] > 0 {
                        (models[mo + 2], models[mo + 3])
                    } else {
                        continue;
                    }
                }
            } else {
                let q4 = models[mo + 3];
                if q4 > 0 {
                    (models[mo + 2], q4)
                } else if !exact_b && models[mo + 1] > 0 {
                    (models[mo], models[mo + 1])
                } else {
                    continue;
                }
            };
            if q > 4096 {
                continue;
            }
            let b = bucket_of(q);
            self.ti[b].push(x);
            self.ti[b].push(y);
            self.ti[b].push(z);
            self.ti[b].push(inp[o + 4]);
            self.tm[b].push(off as f32);
            self.tm[b].push(q as f32);
            self.counts[b] += 1;
            total += 1;
            quads += q;
        }

        self.stats[0] = total;
        self.stats[1] = quads;
        self.stats[2] = c_frust;
        self.stats[3] = c_mask;
        self.stats[4] = c_bounds;
        self.stats[5] = c_f4;
    }
}

// ---------- LOD.runCull: FarSurface chunk-run backface + frustum culling & run coalescing ----------
// Exact 1:1 IEEE-754 f64 parity with `src/lod.js runCull()` and Three.js `Frustum.intersectsBox()`.
const RC_MEMO_SIZE: usize = 4096;
const RC_MEMO_MASK: usize = RC_MEMO_SIZE - 1;

pub struct RunCullState {
    // 6 frustum planes from Three.js Frustum: [nx, ny, nz, constant] * 6
    pub planes: [f64; 24],
    pub eye: [f64; 3],
    pub backface: bool,
    // Staging input: [cx, cz, byteStart, idxCount, dir, lim] * n_runs
    pub cand: Vec<f64>,
    // Packed multi-draw output runs
    pub starts: Vec<i32>,
    pub counts: Vec<i32>,
    // Stamp-cleared open-addressed chunk frustum cache
    memo_key: Vec<i64>,
    memo_stamp: Vec<u32>,
    memo_val: Vec<u8>,
    stamp: u32,
    // Running frame totals (exact match to JS `all` and `kept`)
    pub all_idx: f64,
    pub kept_idx: f64,
}

impl RunCullState {
    pub fn new() -> Self {
        Self {
            planes: [0.0; 24],
            eye: [0.0; 3],
            backface: true,
            cand: Vec::new(),
            starts: Vec::new(),
            counts: Vec::new(),
            memo_key: vec![0; RC_MEMO_SIZE],
            memo_stamp: vec![0; RC_MEMO_SIZE],
            memo_val: vec![0; RC_MEMO_SIZE],
            stamp: 0,
            all_idx: 0.0,
            kept_idx: 0.0,
        }
    }

    pub fn begin(&mut self, ex: f64, ey: f64, ez: f64, backface: bool) {
        self.eye = [ex, ey, ez];
        self.backface = backface;
        self.all_idx = 0.0;
        self.kept_idx = 0.0;
        let next = self.stamp.wrapping_add(1);
        if next == 0 {
            self.memo_stamp.fill(0);
            self.stamp = 1;
        } else {
            self.stamp = next;
        }
    }

    pub fn ensure_cand(&mut self, len: usize) -> *mut f64 {
        if self.cand.len() < len {
            self.cand.resize(len, 0.0);
        }
        let max_runs = len / 6;
        if self.starts.len() < max_runs {
            self.starts.resize(max_runs, 0);
            self.counts.resize(max_runs, 0);
        }
        self.cand.as_mut_ptr()
    }

    #[inline(always)]
    fn intersects_chunk(&self, cx: f64, cz: f64) -> bool {
        let min_x = cx * 16.0;
        let max_x = min_x + 16.0;
        let min_z = cz * 16.0;
        let max_z = min_z + 16.0;
        let p = &self.planes;
        let mut i = 0usize;
        while i < 24 {
            let nx = p[i];
            let ny = p[i + 1];
            let nz = p[i + 2];
            let c = p[i + 3];
            let vx = if nx > 0.0 { max_x } else { min_x };
            let vy = if ny > 0.0 { 448.0 } else { -64.0 };
            let vz = if nz > 0.0 { max_z } else { min_z };
            if nx * vx + ny * vy + nz * vz + c < 0.0 {
                return false;
            }
            i += 4;
        }
        true
    }

    #[inline(always)]
    fn chunk_visible(&mut self, cx: f64, cz: f64) -> bool {
        let cxi = cx as i64;
        let czi = cz as i64;
        let key = cxi.wrapping_mul(131072).wrapping_add(czi);
        let stamp = self.stamp;
        let mut slot = ((key as u64).wrapping_mul(0x9e3779b97f4a7c15) >> 52) as usize & RC_MEMO_MASK;
        for _ in 0..16 {
            if self.memo_stamp[slot] == stamp {
                if self.memo_key[slot] == key {
                    return self.memo_val[slot] != 0;
                }
                slot = (slot + 1) & RC_MEMO_MASK;
            } else {
                let vis = self.intersects_chunk(cx, cz);
                self.memo_stamp[slot] = stamp;
                self.memo_key[slot] = key;
                self.memo_val[slot] = if vis { 1 } else { 0 };
                return vis;
            }
        }
        self.intersects_chunk(cx, cz)
    }

    pub fn cull_mesh(&mut self, n_runs: usize) -> u32 {
        let bf = self.backface;
        let eye = self.eye;
        let mut n = 0usize;
        let mut last: f64 = -1.0;
        let mut all = self.all_idx;
        let mut kept = self.kept_idx;

        for r in 0..n_runs {
            let i = r * 6;
            let cx = self.cand[i];
            let cz = self.cand[i + 1];
            let st = self.cand[i + 2];
            let c = self.cand[i + 3];
            let d = self.cand[i + 4] as i32;
            let lim = self.cand[i + 5];
            all += c;
            if bf && d >= 0 && d < 6 {
                let e = eye[(d >> 1) as usize];
                if if (d & 1) != 0 { e > lim + 0.25 } else { e < lim - 0.25 } {
                    continue;
                }
            }
            if !self.chunk_visible(cx, cz) {
                continue;
            }
            kept += c;
            let ci = c as i32;
            if n > 0 && st == last {
                self.counts[n - 1] = self.counts[n - 1].wrapping_add(ci);
            } else {
                self.starts[n] = st as i32;
                self.counts[n] = ci;
                n += 1;
            }
            last = st + c * 4.0;
        }
        self.all_idx = all;
        self.kept_idx = kept;
        n as u32
    }
}
