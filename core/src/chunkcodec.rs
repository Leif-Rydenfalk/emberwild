//! 1:1 Rust/WASM sparse 16x16x16 voxel Section bit-pack/unpack & palette codec
//! (ports src/chunkstore.js buildSection() and Section.decode()).
//! Zero per-call heap allocations: reuses one global ChunkCodec scratch instance per wasm module.

pub const SV: usize = 4096;

pub struct ChunkCodec {
    pub flat: [u16; SV],
    pub pal: [u16; 256],
    pub packed: [u8; SV],
    seen: [u32; 65536],
    slot: [u8; 65536],
    stamp: u32,
}

impl ChunkCodec {
    pub fn new() -> Self {
        Self {
            flat: [0; SV],
            pal: [0; 256],
            packed: [0; SV],
            seen: [0; 65536],
            slot: [0; 65536],
            stamp: 0,
        }
    }

    /// Encode `flat[0..4096]` into `pal` and `packed`.
    /// Returns `(bits << 16) | n`:
    ///   - bits == 0: uniform section (`pal[0]` holds the block id, n == 1)
    ///   - bits == 1 | 2 | 4 | 8: palette-packed (`pal[0..n]`, `packed[0..(4096*bits)>>3]`)
    ///   - bits == 16: >256 distinct ids (raw u16, caller keeps flat)
    pub fn encode(&mut self) -> u32 {
        let first = self.flat[0];
        let mut uniform = true;
        for i in 1..SV {
            if self.flat[i] != first {
                uniform = false;
                break;
            }
        }
        if uniform {
            self.pal[0] = first;
            return 1; // bits = 0, n = 1
        }

        self.stamp = self.stamp.wrapping_add(1);
        if self.stamp == 0 {
            self.seen.fill(0);
            self.stamp = 1;
        }
        let st = self.stamp;
        let mut n: usize = 0;
        for i in 0..SV {
            let v = self.flat[i] as usize;
            if self.seen[v] != st {
                self.seen[v] = st;
                if n < 256 {
                    self.slot[v] = n as u8;
                    self.pal[n] = v as u16;
                }
                n += 1;
            }
        }
        if n > 256 {
            return (16u32 << 16) | (n as u32);
        }

        let bits: u32 = if n <= 2 {
            1
        } else if n <= 4 {
            2
        } else if n <= 16 {
            4
        } else {
            8
        };

        match bits {
            8 => {
                for i in 0..SV {
                    self.packed[i] = self.slot[self.flat[i] as usize];
                }
            }
            4 => {
                for j in 0..(SV / 2) {
                    let k = j * 2;
                    let s0 = self.slot[self.flat[k] as usize];
                    let s1 = self.slot[self.flat[k + 1] as usize];
                    self.packed[j] = s0 | (s1 << 4);
                }
            }
            2 => {
                for j in 0..(SV / 4) {
                    let k = j * 4;
                    let s0 = self.slot[self.flat[k] as usize];
                    let s1 = self.slot[self.flat[k + 1] as usize];
                    let s2 = self.slot[self.flat[k + 2] as usize];
                    let s3 = self.slot[self.flat[k + 3] as usize];
                    self.packed[j] = s0 | (s1 << 2) | (s2 << 4) | (s3 << 6);
                }
            }
            _ => {
                // 1 bit per voxel
                for j in 0..(SV / 8) {
                    let k = j * 8;
                    let mut v = self.slot[self.flat[k] as usize];
                    v |= self.slot[self.flat[k + 1] as usize] << 1;
                    v |= self.slot[self.flat[k + 2] as usize] << 2;
                    v |= self.slot[self.flat[k + 3] as usize] << 3;
                    v |= self.slot[self.flat[k + 4] as usize] << 4;
                    v |= self.slot[self.flat[k + 5] as usize] << 5;
                    v |= self.slot[self.flat[k + 6] as usize] << 6;
                    v |= self.slot[self.flat[k + 7] as usize] << 7;
                    self.packed[j] = v;
                }
            }
        }
        (bits << 16) | (n as u32)
    }

    /// Decode `packed` + `pal` for `bits` in {1, 2, 4, 8} into `flat[0..4096]`.
    pub fn decode(&mut self, bits: u32) {
        let pal = &self.pal;
        match bits {
            8 => {
                for i in 0..SV {
                    self.flat[i] = pal[self.packed[i] as usize];
                }
            }
            4 => {
                for j in 0..(SV / 2) {
                    let v = self.packed[j] as usize;
                    let k = j * 2;
                    self.flat[k] = pal[v & 15];
                    self.flat[k + 1] = pal[(v >> 4) & 15];
                }
            }
            2 => {
                for j in 0..(SV / 4) {
                    let v = self.packed[j] as usize;
                    let k = j * 4;
                    self.flat[k] = pal[v & 3];
                    self.flat[k + 1] = pal[(v >> 2) & 3];
                    self.flat[k + 2] = pal[(v >> 4) & 3];
                    self.flat[k + 3] = pal[(v >> 6) & 3];
                }
            }
            1 => {
                let p0 = pal[0];
                let p1 = pal[1];
                for j in 0..(SV / 8) {
                    let v = self.packed[j];
                    let k = j * 8;
                    self.flat[k] = if (v & 1) != 0 { p1 } else { p0 };
                    self.flat[k + 1] = if (v & 2) != 0 { p1 } else { p0 };
                    self.flat[k + 2] = if (v & 4) != 0 { p1 } else { p0 };
                    self.flat[k + 3] = if (v & 8) != 0 { p1 } else { p0 };
                    self.flat[k + 4] = if (v & 16) != 0 { p1 } else { p0 };
                    self.flat[k + 5] = if (v & 32) != 0 { p1 } else { p0 };
                    self.flat[k + 6] = if (v & 64) != 0 { p1 } else { p0 };
                    self.flat[k + 7] = if (v & 128) != 0 { p1 } else { p0 };
                }
            }
            _ => {}
        }
    }
}

static mut CODEC: *mut ChunkCodec = core::ptr::null_mut();

#[allow(static_mut_refs)]
#[inline(always)]
fn cc() -> &'static mut ChunkCodec {
    unsafe {
        if CODEC.is_null() {
            CODEC = Box::into_raw(Box::new(ChunkCodec::new()));
        }
        &mut *CODEC
    }
}

#[no_mangle] pub extern "C" fn cc_flat_ptr() -> *mut u16 { cc().flat.as_mut_ptr() }
#[no_mangle] pub extern "C" fn cc_pal_ptr() -> *mut u16 { cc().pal.as_mut_ptr() }
#[no_mangle] pub extern "C" fn cc_packed_ptr() -> *mut u8 { cc().packed.as_mut_ptr() }
#[no_mangle] pub extern "C" fn cc_encode() -> u32 { cc().encode() }
#[no_mangle] pub extern "C" fn cc_decode(bits: u32) { cc().decode(bits); }
