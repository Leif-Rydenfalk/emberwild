//! Visibility culling kernels (1:1 parity with JS):
//! 1. `cull_flood`: 3D section visibility BFS flood-fill (`src/world.js cull()`).
//! 2. `forest_cull_run`: Far-forest per-tree 6-plane frustum + chunk/surface mask culling & bucket packing (`src/lod/farforest.js fill()`).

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
    // Stats: [total_kept, total_quads, culled_frustum, culled_mask, culled_bounds]
    pub stats: [u32; 5],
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
            stats: [0; 5],
        }
    }

    pub fn begin(&mut self, frustum_on: bool, mask_on: bool, mask_x: i32, mask_z: i32, mask_n: i32) {
        self.frustum_on = frustum_on;
        self.mask_on = mask_on && mask_n > 0;
        self.mask_x = mask_x;
        self.mask_z = mask_z;
        self.mask_n = mask_n;
        self.counts = [0; FOREST_NB];
        self.stats = [0; 5];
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
        let use_frust = self.frustum_on;
        let use_mask = self.mask_on;
        let mx = self.mask_x;
        let mz = self.mask_z;
        let mn = self.mask_n;
        let p = self.planes;
        let want_f2 = f == 2;
        let exact_b = exact != 0;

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
                let q2 = models[mo + 1];
                if q2 > 0 {
                    (models[mo], q2)
                } else if !exact_b && models[mo + 3] > 0 {
                    (models[mo + 2], models[mo + 3])
                } else {
                    continue;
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
    }
}
