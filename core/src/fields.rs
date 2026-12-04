//! Per-frame field & voxel kernels (1:1 bit-exact parity with JS):
//! 1. `VoxelFillState`: `src/render/vibrant/voxels.js` `VoxelVolume.fill()` (4096-cell section swizzle & RGBA pack).
//! 2. `LeafScanState`: `src/leaffield.js` `LeafField.scanChunk()` inner block scan, neighbor bitmask, light probe,
//!    27-cell log search + `inCrown` raymarch, and 12-float record emission.
//! 3. `plant_pack_active`: `src/grassfield.js` active plant instance compaction from toroidal `plantData`.

pub struct VoxelFillState {
    pub occ: Vec<u8>,
    pub alb: Vec<u8>,
    pub emi: Vec<u8>,
    pub sec: Vec<u16>,
    pub out_buf: Vec<u8>,
    pub out_ebuf: Vec<u8>,
}

impl VoxelFillState {
    pub fn new() -> Self {
        Self {
            occ: Vec::new(),
            alb: Vec::new(),
            emi: Vec::new(),
            sec: vec![0u16; 4096],
            out_buf: vec![0u8; 4096 * 4],
            out_ebuf: vec![0u8; 4096 * 4],
        }
    }

    pub fn init_tables(&mut self, n: usize) {
        self.occ.resize(n, 0);
        self.alb.resize(n * 3, 128);
        self.emi.resize(n * 4, 0);
    }

    /// Exact 1:1 port of `VoxelVolume.fill(sec)`.
    /// Section order: `x + z*16 + y*256`; output 3D texture order: `x + y*16 + z*256`.
    /// When `with_emi == 0`, skips filling `out_ebuf` (used when Vibrant GI is off).
    pub fn fill(&mut self, uniform_id: i32, with_emi: u32) {
        let occ = &self.occ;
        let alb = &self.alb;
        let emi = &self.emi;
        let b = &mut self.out_buf;
        let e = &mut self.out_ebuf;
        let max_id = occ.len();
        let do_emi = with_emi != 0;

        if uniform_id == -2 {
            // null section
            b.fill(0);
            if do_emi { e.fill(0); }
            return;
        }
        if uniform_id >= 0 {
            let id = (uniform_id as usize).min(max_id.saturating_sub(1));
            let o0 = occ[id];
            let a0 = alb[id * 3];
            let a1 = alb[id * 3 + 1];
            let a2 = alb[id * 3 + 2];
            for i in 0..4096usize {
                let p = i * 4;
                b[p] = o0;
                b[p + 1] = a0;
                b[p + 2] = a1;
                b[p + 3] = a2;
            }
            if do_emi {
                let e0 = emi[id * 4];
                let e1 = emi[id * 4 + 1];
                let e2 = emi[id * 4 + 2];
                let e3 = emi[id * 4 + 3];
                for i in 0..4096usize {
                    let p = i * 4;
                    e[p] = e0;
                    e[p + 1] = e1;
                    e[p + 2] = e2;
                    e[p + 3] = e3;
                }
            }
            return;
        }

        let sec = &self.sec;
        for y in 0..16usize {
            for z in 0..16usize {
                let s = z * 16 + y * 256;
                let d = y * 16 + z * 256;
                for x in 0..16usize {
                    let id = sec[s + x] as usize;
                    let o = (d + x) * 4;
                    if id < max_id {
                        b[o] = occ[id];
                        b[o + 1] = alb[id * 3];
                        b[o + 2] = alb[id * 3 + 1];
                        b[o + 3] = alb[id * 3 + 2];
                        if do_emi {
                            e[o] = emi[id * 4];
                            e[o + 1] = emi[id * 4 + 1];
                            e[o + 2] = emi[id * 4 + 2];
                            e[o + 3] = emi[id * 4 + 3];
                        }
                    } else {
                        b[o] = 0; b[o + 1] = 0; b[o + 2] = 0; b[o + 3] = 0;
                        if do_emi { e[o] = 0; e[o + 1] = 0; e[o + 2] = 0; e[o + 3] = 0; }
                    }
                }
            }
        }
    }
}

// ---------- LeafField.scanChunk() 1:1 Rust port ----------
// Exact neighbor order D6 and light probe order LORD from `src/leaffield.js`.
const D6: [(i32, i32, i32); 6] = [(1, 0, 0), (-1, 0, 0), (0, 1, 0), (0, -1, 0), (0, 0, 1), (0, 0, -1)];
const LORD: [usize; 6] = [2, 0, 1, 4, 5, 3];
pub const LEAF_STRIDE: usize = 12;

/// Exact 1:1 port of `src/leaffield.js` `h3(x, y, z)`.
/// Uses f64 for the initial linear combination + ToInt32 truncation so large coordinates match JS bit-for-bit.
#[inline]
fn leaf_h3(x: i32, y: i32, z: i32) -> f64 {
    let sum = (x as f64) * 374761393.0 + (y as f64) * 668265263.0 + (z as f64) * 2147483647.0;
    let mut h = (sum as i64) as i32;
    h = (h ^ ((h as u32) >> 13) as i32).wrapping_mul(1274126177);
    let u = ((h ^ ((h as u32) >> 16) as i32) as u32) as f64;
    u / 4294967296.0
}

pub struct LeafScanState {
    // Per-block-id tables (length n_blocks, up to 65536)
    pub lf: Vec<u8>,
    pub tile: Vec<u16>,
    pub closed: Vec<u8>,
    pub logt: Vec<u16>,
    pub snow: Vec<u8>,
    pub valid: Vec<u8>, // 1 if BLOCKS[id] !== undefined
    // Padded block grid: 26 x 26 x ny (lx in -5..20 -> lx+5 in 0..25; lz in -5..20 -> lz+5 in 0..25; y in y0..y0+ny)
    pub grid: Vec<u16>,
    // Light grid: 18 x 18 x (ny + 2) (lx in -1..16 -> lx+1 in 0..17; lz in -1..16 -> lz+1 in 0..17; y in y0-1..y0+ny)
    // Value 0..255 = packed (sky<<4)|blk, 0xFFFF = missing (-1)
    pub light: Vec<u16>,
    // Output records (12 f32s per leaf block)
    pub out: Vec<f32>,
    // Meta: [count, branches, ya_bits_as_f32, yb_bits_as_f32]
    pub meta: [f32; 4],
    // Scratch log buckets: grid of (gx in -2..5 -> 8, gz in -2..5 -> 8, gy in 0..gy_n)
    log_heads: Vec<i32>,
    log_data: Vec<i32>, // [lx, y, lz, bark_tile, next]
}

impl LeafScanState {
    pub fn new() -> Self {
        Self {
            lf: Vec::new(),
            tile: Vec::new(),
            closed: Vec::new(),
            logt: Vec::new(),
            snow: Vec::new(),
            valid: Vec::new(),
            grid: Vec::new(),
            light: Vec::new(),
            out: Vec::new(),
            meta: [0.0; 4],
            log_heads: Vec::new(),
            log_data: Vec::new(),
        }
    }

    pub fn init_tables(&mut self, n: usize) {
        self.lf.resize(n, 0);
        self.tile.resize(n, 0);
        self.closed.resize(n, 0);
        self.logt.resize(n, 0);
        self.snow.resize(n, 0);
        self.valid.resize(n, 0);
    }

    pub fn prepare(&mut self, ny: usize) {
        let g_len = 26 * 26 * ny;
        if self.grid.len() < g_len {
            self.grid.resize(g_len, 0);
        }
        let l_len = 18 * 18 * (ny + 2);
        if self.light.len() < l_len {
            self.light.resize(l_len, 0xFFFF);
        }
    }

    /// Runs the exact 1:1 `LeafField.scanChunk()` scan over `[0..16) x [y0..y0+ny) x [0..16)`.
    /// Returns number of emitted leaf records (`out.len() == count * 12`).
    pub fn scan(&mut self, x0: i32, y0: i32, z0: i32, ny: i32) -> u32 {
        let ny_u = ny as usize;
        if ny <= 0 {
            self.out.clear();
            self.meta = [0.0, 0.0, f32::INFINITY, f32::NEG_INFINITY];
            return 0;
        }
        let lf = &self.lf;
        let tile = &self.tile;
        let cl = &self.closed;
        let lg = &self.logt;
        let snow = &self.snow;
        let valid = &self.valid;
        let max_id = lf.len();
        let grid = &self.grid;
        let light = &self.light;

        #[inline]
        fn gidx(lx: i32, ry: i32, lz: i32) -> usize {
            (ry as usize) * 676 + ((lz + 5) as usize) * 26 + ((lx + 5) as usize)
        }
        #[inline]
        fn lidx(lx: i32, ry: i32, lz: i32) -> usize {
            ((ry + 1) as usize) * 324 + ((lz + 1) as usize) * 18 + ((lx + 1) as usize)
        }

        // Build 4-block cell log spatial hash over lx in -5..20, lz in -5..20, y in y0..y0+ny
        // Cell coords: gx = lx >> 2 in -2..5 (8 values), gz = lz >> 2 in -2..5 (8 values)
        let gy0 = y0 >> 2;
        let gy1 = (y0 + ny - 1) >> 2;
        let gyn = (gy1 - gy0 + 1) as usize;
        let nbuckets = gyn * 64;
        if self.log_heads.len() < nbuckets {
            self.log_heads.resize(nbuckets, -1);
        } else {
            self.log_heads[..nbuckets].fill(-1);
        }
        self.log_data.clear();

        let mut has_logs = false;
        // Scan logs in the exact same order as JS: center chunk (0..16) first, then neighbors (-5..20 outside center)
        // Wait: JS iterates `for (let i = 0; i < ny*256; i++)` (y ascending, z ascending, x ascending), then neighbors (dz=-1..1, dx=-1..1, cy=lo..hi, ly=0..15, lz2, lx2).
        // Order within a bucket only affects ties when two logs have the exact same squared distance `dd` to a leaf.
        // We scan center first (exact JS order), then neighbors (exact JS dz/dx/cy/ly/lz2/lx2 order) for 100% tie-break parity!
        let mut add_log = |lx: i32, y: i32, lz: i32, bt: u16| {
            let gx = (lx >> 2) + 2;
            let gz = (lz >> 2) + 2;
            let gy = (y >> 2) - gy0;
            if gx < 0 || gx >= 8 || gz < 0 || gz >= 8 || gy < 0 || gy >= gyn as i32 {
                return;
            }
            let bi = (gy as usize) * 64 + (gz as usize) * 8 + (gx as usize);
            let node = (self.log_data.len() / 5) as i32;
            let prev = self.log_heads[bi];
            self.log_data.push(lx);
            self.log_data.push(y);
            self.log_data.push(lz);
            self.log_data.push(bt as i32);
            self.log_data.push(prev);
            self.log_heads[bi] = node;
            has_logs = true;
        };

        // 1) Center column logs
        for ry in 0..ny {
            let y = y0 + ry;
            let row_base = (ry as usize) * 676;
            for lz in 0..16i32 {
                let z_base = row_base + ((lz + 5) as usize) * 26 + 5;
                for lx in 0..16i32 {
                    let id = grid[z_base + lx as usize] as usize;
                    if id < max_id && lg[id] != 0 {
                        add_log(lx, y, lz, lg[id]);
                    }
                }
            }
        }
        // 2) Neighbor column logs (within 5 blocks of center: exact JS dz, dx, section cy, ly, lz2, lx2 order)
        let nsec = ny_u / 16;
        for dz in -1i32..=1 {
            for dx in -1i32..=1 {
                if dx == 0 && dz == 0 { continue; }
                let (ax, bx) = (if dx < 0 { 11 } else { 0 }, if dx > 0 { 4 } else { 15 });
                let (az, bz) = (if dz < 0 { 11 } else { 0 }, if dz > 0 { 4 } else { 15 });
                for sc in 0..nsec {
                    let sy0 = sc as i32 * 16;
                    for ly in 0..16i32 {
                        let ry = sy0 + ly;
                        let y = y0 + ry;
                        for lz2 in az..=bz {
                            let lz = lz2 + dz * 16;
                            for lx2 in ax..=bx {
                                let lx = lx2 + dx * 16;
                                let id = grid[gidx(lx, ry, lz)] as usize;
                                if id < max_id && lg[id] != 0 {
                                    add_log(lx, y, lz, lg[id]);
                                }
                            }
                        }
                    }
                }
            }
        }
        // Reverse each bucket linked list so iteration order matches JS array push order (first inserted visited first)!
        if has_logs {
            for head in &mut self.log_heads[..nbuckets] {
                let mut cur = *head;
                let mut prev = -1i32;
                while cur >= 0 {
                    let next = self.log_data[(cur as usize) * 5 + 4];
                    self.log_data[(cur as usize) * 5 + 4] = prev;
                    prev = cur;
                    cur = next;
                }
                *head = prev;
            }
        }

        self.out.clear();
        let mut branches = 0u32;
        let mut ya = f32::INFINITY;
        let mut yb = f32::NEG_INFINITY;

        // Exact JS scan order: y descending, lz ascending, lx ascending
        for ry in (0..ny).rev() {
            let y = y0 + ry;
            let row_base = (ry as usize) * 676;
            for lz in 0..16i32 {
                let z_base = row_base + ((lz + 5) as usize) * 26 + 5;
                for lx in 0..16i32 {
                    let id = grid[z_base + lx as usize] as usize;
                    if id >= max_id || lf[id] == 0 {
                        continue;
                    }
                    // 6-neighbor open mask
                    let mut mask = 0u32;
                    for i in 0..6usize {
                        let (ox, oy, oz) = D6[i];
                        let nry = ry + oy;
                        let nb = if nry >= 0 && nry < ny {
                            grid[gidx(lx + ox, nry, lz + oz)] as usize
                        } else {
                            0
                        };
                        let closed = if nb < max_id { cl[nb] != 0 } else { false };
                        let undef = nb > 0 && (nb >= max_id || valid[nb] == 0);
                        if !closed && !undef {
                            mask |= 1u32 << i;
                        }
                    }

                    // Light probe: brightest of up to 2 open neighbors in LORD order, else self
                    let mut sky = -1i32;
                    let mut blk = 0i32;
                    if mask != 0 {
                        let mut got = 0u32;
                        for &i in &LORD {
                            if (mask & (1u32 << i)) != 0 {
                                let (ox, oy, oz) = D6[i];
                                let v = light[lidx(lx + ox, ry + oy, lz + oz)];
                                if v != 0xFFFF {
                                    let s = ((v >> 4) & 15) as i32;
                                    let b = (v & 15) as i32;
                                    if s > sky { sky = s; }
                                    if b > blk { blk = b; }
                                }
                                got += 1;
                                if got >= 2 { break; }
                            }
                        }
                    } else {
                        let v = light[lidx(lx, ry, lz)];
                        if v != 0xFFFF {
                            sky = ((v >> 4) & 15) as i32;
                            blk = (v & 15) as i32;
                        }
                    }
                    if sky < 0 { sky = 15; blk = 0; }

                    // Leaves directly above (1..3)
                    let mut above = 0u32;
                    for k in 1..=3i32 {
                        let nry = ry + k;
                        let aid = if nry < ny { grid[gidx(lx, nry, lz)] as usize } else { 0 };
                        if aid < max_id && lf[aid] != 0 { above += 1; } else { break; }
                    }

                    // Flags: bit 0 conifer, bit 2 snow on top
                    let top_id = if ry + 1 < ny { grid[gidx(lx, ry + 1, lz)] as usize } else { 0 };
                    let mut flags = if lf[id] == 2 { 1u32 } else { 0u32 }
                        | if top_id < max_id && snow[top_id] != 0 { 4u32 } else { 0u32 };

                    // Branch search: ~40% of leaf blocks, 27-cell log lookup + inCrown raymarch
                    let mut bx = 0i32;
                    let mut by = 0i32;
                    let mut bz = 0i32;
                    let mut bt = 0i32;
                    if has_logs && leaf_h3(x0 + lx, y, z0 + lz) < 0.4 {
                        let mut best = 26.0f64;
                        let cgx = (lx >> 2) + 2;
                        let cgz = (lz >> 2) + 2;
                        let cgy = (y >> 2) - gy0;
                        for gy in (cgy - 1)..=(cgy + 1) {
                            if gy < 0 || gy >= gyn as i32 { continue; }
                            for gz in (cgz - 1)..=(cgz + 1) {
                                if gz < 0 || gz >= 8 { continue; }
                                for gx in (cgx - 1)..=(cgx + 1) {
                                    if gx < 0 || gx >= 8 { continue; }
                                    let mut cur = self.log_heads[(gy as usize) * 64 + (gz as usize) * 8 + (gx as usize)];
                                    while cur >= 0 {
                                        let o = (cur as usize) * 5;
                                        let ddx = self.log_data[o] - lx;
                                        let ddy = self.log_data[o + 1] - y;
                                        let ddz = self.log_data[o + 2] - lz;
                                        let dd = (ddx * ddx + ddy * ddy + ddz * ddz) as f64;
                                        if dd < best {
                                            best = dd;
                                            bx = ddx;
                                            by = ddy;
                                            bz = ddz;
                                            bt = self.log_data[o + 3];
                                        }
                                        cur = self.log_data[o + 4];
                                    }
                                }
                            }
                        }
                        if bt != 0 && best >= 3.2 {
                            // Exact inCrown(lx + bx, y + by, lz + bz, -bx, -by, -bz)
                            let sx = (lx + bx) as f64 + 0.5;
                            let sy = (y + by) as f64 + 0.5;
                            let sz = (lz + bz) as f64 + 0.5;
                            let vx = -bx as f64;
                            let vy = -by as f64;
                            let vz = -bz as f64;
                            let len = (vx * vx + vy * vy + vz * vz).sqrt();
                            let steps = (len * 2.0).ceil() as i32;
                            let mut ok = true;
                            for k in 1..steps {
                                let t = (k as f64) / (steps as f64);
                                let px = (sx + vx * t).floor() as i32;
                                let py = (sy + vy * t).floor() as i32;
                                let pz = (sz + vz * t).floor() as i32;
                                let pry = py - y0;
                                let cid = if pry >= 0 && pry < ny && px >= -5 && px < 21 && pz >= -5 && pz < 21 {
                                    grid[gidx(px, pry, pz)] as usize
                                } else {
                                    0
                                };
                                if cid >= max_id || (lf[cid] == 0 && lg[cid] == 0) {
                                    ok = false;
                                    break;
                                }
                            }
                            if ok {
                                flags |= 2;
                                branches += 1;
                            } else {
                                bt = 0; bx = 0; by = 0; bz = 0;
                            }
                        } else {
                            bt = 0; bx = 0; by = 0; bz = 0;
                        }
                    }

                    let yf = y as f32;
                    if yf < ya { ya = yf; }
                    if yf > yb { yb = yf; }
                    self.out.push((x0 + lx) as f32);
                    self.out.push(yf);
                    self.out.push((z0 + lz) as f32);
                    self.out.push(tile[id] as f32);
                    self.out.push((sky * 16 + blk) as f32);
                    self.out.push(mask as f32);
                    self.out.push(above as f32);
                    self.out.push(flags as f32);
                    self.out.push(bx as f32);
                    self.out.push(by as f32);
                    self.out.push(bz as f32);
                    self.out.push(bt as f32);
                }
            }
        }

        let count = (self.out.len() / LEAF_STRIDE) as u32;
        self.meta = [count as f32, branches as f32, ya, yb];
        count
    }
}

// ---------- GrassField active plant list compaction ----------
pub struct PlantPackState {
    pub data: Vec<u8>,   // S * S * 16 bytes (plantData)
    pub out: Vec<f32>,   // [wx, wz, lv] * active_count
}

impl PlantPackState {
    pub fn new() -> Self {
        Self { data: Vec::new(), out: Vec::new() }
    }

    pub fn ensure(&mut self, bytes: usize) {
        if self.data.len() < bytes {
            self.data.resize(bytes, 0);
        }
    }

    /// Scans the `(2*r) x (2*r)` square around `(cam_x, cam_z)` in toroidal `plantData` of side `s`,
    /// emitting `[wx, wz, lv]` ONLY for active standing (`lv = 0..n_stand-1`) and hanging (`lv = 4..4+n_hang-1`) plants.
    pub fn pack(&mut self, s: i32, cam_x: i32, cam_z: i32, r: i32) -> u32 {
        self.out.clear();
        if s <= 0 || r <= 0 { return 0; }
        let su = s as usize;
        let data = &self.data;
        if data.len() < su * su * 16 { return 0; }
        let x0 = cam_x - r;
        let z0 = cam_z - r;
        let side = r * 2;
        for dz in 0..side {
            let wz = z0 + dz;
            let tz = (((wz % s) + s) % s) as usize;
            let row = tz * su;
            for dx in 0..side {
                let wx = x0 + dx;
                let tx = (((wx % s) + s) % s) as usize;
                let o = (row + tx) * 16;
                // Standing plants (lv 0..3): P0.r + P0.g > 0, count = P0.b & 15
                if (data[o] | data[o + 1]) != 0 {
                    let n = (data[o + 2] & 15).min(4);
                    for lv in 0..n {
                        self.out.push(wx as f32);
                        self.out.push(wz as f32);
                        self.out.push(lv as f32);
                    }
                }
                // Hanging plants (lv 4..11): P2.r + P2.g > 0, count = P2.b
                if (data[o + 8] | data[o + 9]) != 0 {
                    let n = data[o + 10].min(8);
                    for k in 0..n {
                        self.out.push(wx as f32);
                        self.out.push(wz as f32);
                        self.out.push((4 + k) as f32);
                    }
                }
            }
        }
        (self.out.len() / 3) as u32
    }
}

// ---------- GrassField.scanColumn() 1:1 Rust port ----------
// Exact 1:1 port of `src/grassfield.js` `scanColumn(cx, cz, py)` vertical surface/canopy/plant scan + 6-step sun contact shade.
pub const GRASS_COL_STRIDE: usize = 13;

pub struct GrassScanState {
    // Per-block tables (length n_blocks, up to 65536)
    pub ty: Vec<u8>,
    pub leaf: Vec<u8>,
    pub sway: Vec<u8>,
    pub flags: Vec<u8>, // bit 0: solid && cube, bit 1: shape === 'cross'
    // Per-section metadata for center column sections cy_lo..=cy_hi
    pub sec_kind: Vec<u8>,  // 0 = missing, 1 = uniform, 2 = dense
    pub sec_uni: Vec<u16>,  // uniform block id when sec_kind == 1
    // Padded 26 x 26 x grid_ny block grid: lx in -5..20 -> lx+5, lz in -5..20 -> lz+5, ry = y - grid_y0
    pub grid: Vec<u16>,
    // Output: 256 columns * 13 i32s:
    // [hit_y (i32::MIN if none), hit_id, above, leaf_y, shade,
    //  stand_bot, stand_n, stand_by, stand_top,
    //  hang_top, hang_n, hang_ty, hang_tip]
    pub out: Vec<i32>,
}

impl GrassScanState {
    pub fn new() -> Self {
        Self {
            ty: Vec::new(),
            leaf: Vec::new(),
            sway: Vec::new(),
            flags: Vec::new(),
            sec_kind: Vec::new(),
            sec_uni: Vec::new(),
            grid: Vec::new(),
            out: vec![0i32; 256 * GRASS_COL_STRIDE],
        }
    }

    pub fn init_tables(&mut self, n: usize) {
        self.ty.resize(n, 0);
        self.leaf.resize(n, 0);
        self.sway.resize(n, 0);
        self.flags.resize(n, 0);
    }

    pub fn prepare(&mut self, n_secs: usize, grid_ny: usize) {
        if self.sec_kind.len() < n_secs {
            self.sec_kind.resize(n_secs, 0);
            self.sec_uni.resize(n_secs, 0);
        }
        let g_len = 26 * 26 * grid_ny;
        if self.grid.len() < g_len {
            self.grid.resize(g_len, 0);
        }
    }

    pub fn scan(
        &mut self,
        cy_lo: i32,
        n_secs: i32,
        grid_y0: i32,
        grid_ny: i32,
        y_bot: i32,
        y_top: i32,
        kdx: f64,
        kdy: f64,
        kdz: f64,
    ) {
        let max_id = self.ty.len();
        let ty_t = &self.ty;
        let lf_t = &self.leaf;
        let sw_t = &self.sway;
        let fl_t = &self.flags;
        let sec_kind = &self.sec_kind;
        let sec_uni = &self.sec_uni;
        let grid = &self.grid;
        let out = &mut self.out;

        #[inline]
        fn gidx(lx: i32, ry: i32, lz: i32) -> usize {
            (ry as usize) * 676 + ((lz + 5) as usize) * 26 + ((lx + 5) as usize)
        }

        let is_open = |a: i32| -> bool {
            if a == 0 { return true; }
            if a > 0 && (a as usize) < max_id {
                let u = a as usize;
                return (fl_t[u] & 2) != 0 || lf_t[u] == 1;
            }
            false
        };
        let is_solid_cube = |id: usize| -> bool { id < max_id && (fl_t[id] & 1) != 0 };

        for lz in 0..16i32 {
            for lx in 0..16i32 {
                let mut above: i32 = -2;
                let mut leaf_y: i32 = -1;
                let mut r_n: i32 = 0;
                let mut r_top: i32 = 0;
                let mut r_bot: i32 = 0;
                let mut r_top_y: i32 = 0;
                let mut has_stand = false;
                let mut stand_bot: i32 = 0;
                let mut stand_n: i32 = 0;
                let mut stand_by: i32 = 0;
                let mut stand_top: i32 = 0;
                let mut has_hang = false;
                let mut hang_top: i32 = 0;
                let mut hang_n: i32 = 0;
                let mut hang_ty: i32 = 0;
                let mut hang_tip: i32 = 0;

                let mut hit_y: i32 = i32::MIN;
                let mut hit_id: i32 = 0;

                // Walk sections descending from cy_lo + n_secs - 1 down to cy_lo (exact match to JS cys.sort((a,b) => b-a))
                'sec_loop: for si in (0..n_secs).rev() {
                    let kind = sec_kind[si as usize];
                    if kind == 0 { continue; }
                    let cy = cy_lo + si;
                    let sy_hi = cy * 16 + 15;
                    let sy_lo = cy * 16;
                    if sy_lo > y_top || sy_hi < y_bot { continue; }

                    if kind == 1 {
                        let id = sec_uni[si as usize] as usize;
                        let y_step = sy_hi.min(y_top);
                        // step(id, y_step)
                        if id < max_id && sw_t[id] == 1 {
                            if r_n == 0 { r_top = id as i32; r_top_y = y_step; }
                            r_bot = id as i32;
                            r_n += 1;
                        } else if r_n > 0 {
                            if id == 0 {
                                if !has_hang { has_hang = true; hang_top = r_top; hang_n = r_n; hang_ty = r_top_y; hang_tip = r_bot; }
                            } else if !has_stand && id > 0 {
                                has_stand = true; stand_bot = r_bot; stand_n = r_n; stand_by = y_step + 1; stand_top = r_top;
                            }
                            r_n = 0;
                        }
                        if id < max_id && lf_t[id] == 1 {
                            leaf_y = sy_lo;
                        } else if id > 0 && is_solid_cube(id) && is_open(above) && sy_hi <= y_top {
                            hit_y = sy_hi;
                            hit_id = id as i32;
                            break 'sec_loop;
                        }
                        above = id as i32;
                        continue;
                    }

                    let y0 = sy_hi.min(y_top);
                    let y1 = sy_lo.max(y_bot);
                    for y in (y1..=y0).rev() {
                        let ry = y - grid_y0;
                        let id = if ry >= 0 && ry < grid_ny { grid[gidx(lx, ry, lz)] as usize } else { 0 };
                        // step(id, y)
                        if id < max_id && sw_t[id] == 1 {
                            if r_n == 0 { r_top = id as i32; r_top_y = y; }
                            r_bot = id as i32;
                            r_n += 1;
                        } else if r_n > 0 {
                            if id == 0 {
                                if !has_hang { has_hang = true; hang_top = r_top; hang_n = r_n; hang_ty = r_top_y; hang_tip = r_bot; }
                            } else if !has_stand && id > 0 {
                                has_stand = true; stand_bot = r_bot; stand_n = r_n; stand_by = y + 1; stand_top = r_top;
                            }
                            r_n = 0;
                        }
                        if id < max_id && lf_t[id] == 1 {
                            leaf_y = y;
                        } else if id > 0 && is_open(above) && is_solid_cube(id) {
                            hit_y = y;
                            hit_id = id as i32;
                            break 'sec_loop;
                        }
                        above = id as i32;
                    }
                }

                // 6-step sun-contact shadow raymarch when ground is a grass type
                let mut shade: i32 = 3;
                if hit_y != i32::MIN && hit_id > 0 && (hit_id as usize) < max_id && ty_t[hit_id as usize] > 0 && kdy > 0.05 {
                    let fx0 = (lx as f64) + 0.5;
                    let fy0 = (hit_y as f64) + 1.1;
                    let fz0 = (lz as f64) + 0.5;
                    for step_i in 1..=6i32 {
                        let t = (step_i as f64) * 0.75;
                        let bx = (fx0 + kdx * t).floor() as i32;
                        let by = (fy0 + kdy * t).floor() as i32;
                        let bz = (fz0 + kdz * t).floor() as i32;
                        let bry = by - grid_y0;
                        let b = if bry >= 0 && bry < grid_ny && bx >= -5 && bx < 21 && bz >= -5 && bz < 21 {
                            grid[gidx(bx, bry, bz)] as usize
                        } else {
                            0
                        };
                        if b > 0 && is_solid_cube(b) {
                            shade = if step_i <= 2 { 0 } else if step_i <= 4 { 1 } else { 2 };
                            break;
                        }
                    }
                }

                let o = ((lz as usize) * 16 + (lx as usize)) * GRASS_COL_STRIDE;
                out[o] = hit_y;
                out[o + 1] = hit_id;
                out[o + 2] = above;
                out[o + 3] = leaf_y;
                out[o + 4] = shade;
                out[o + 5] = if has_stand { stand_bot } else { 0 };
                out[o + 6] = if has_stand { stand_n } else { 0 };
                out[o + 7] = if has_stand { stand_by } else { 0 };
                out[o + 8] = if has_stand { stand_top } else { 0 };
                out[o + 9] = if has_hang { hang_top } else { 0 };
                out[o + 10] = if has_hang { hang_n } else { 0 };
                out[o + 11] = if has_hang { hang_ty } else { 0 };
                out[o + 12] = if has_hang { hang_tip } else { 0 };
            }
        }
    }
}
