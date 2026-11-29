//! Per-block-id property tables, written once by JS (core.js buildTables) after block registration.

pub const N: usize = 65536;   // the whole u16 block id space (orientation variants live at 4000+, wagon_wheel_x at 32800: at 32768 ids wrapped onto other blocks)

// byte table slots inside `bytes` (each N long); order is mirrored in src/core/core.js
pub const OPQ: usize = 0;     // opaque full cube (culls neighbours, darkens AO)
pub const SHAPE: usize = 1;   // 0 none, 1 cube, 2 cross, 3 boxes, 4 liquid, 5 portal
pub const CUT: usize = 2;     // cutout material
pub const TRANS: usize = 3;   // translucent material
pub const LIQ: usize = 4;     // liquid
pub const DOP: usize = 5;     // def.opaque (raw flag, picks the box material)
pub const FILT: usize = 6;    // light.js filterOf
pub const FR: usize = 7;
pub const FG: usize = 8;
pub const FB: usize = 9;
pub const ER: usize = 10;     // emitted RGB levels
pub const EG: usize = 11;
pub const EB: usize = 12;
pub const EMIT: usize = 13;   // def.light
pub const ANIM: usize = 14;   // def.anim
pub const ANIMC: usize = 15;  // def.anim || (EMIT >= 12 ? 6 : EMIT > 0 ? 7 : 0)  (cubes and boxes; filled in JS, core.js)
pub const ROT: usize = 17;    // quarter turns of top/bottom textures (orientable blocks)
pub const ROTS: usize = 18;   // quarter turns of the side faces, 2 bits each: +x, -x, +z, -z (lying logs' bark grain)
pub const LEAF: usize = 16;   // leaves: 'fancy' see-through rendering (inner faces near the canopy surface drawn)
pub const NB: usize = 19;

pub struct Tables {
    pub bytes: Vec<u8>,          // NB * N
    pub tiles: Vec<u16>,         // N * 6: tile per face in mesher order +x, -x, +y, -y, +z, -z
    pub box_start: Vec<u32>,     // N + 1: boxes of id are box_start[id]..box_start[id+1] (in boxes of 6)
    pub boxes: Vec<u8>,          // 6 per box: x0 y0 z0 x1 y1 z1 (1/16 units)
    pub sbox_start: Vec<u32>,    // shape index -> first box in sboxes (n + 1 entries)
    pub sboxes: Vec<u8>,         // boxes of neighbour-dependent shapes (src/shapes.js), 6 bytes each
    pub cols: f64,               // atlas tiles per row (textures.js COLS)
    pub rows: f64,               // atlas rows (textures.js ATLAS_ROWS): v divides by this
}

impl Tables {
    pub fn new() -> Self {
        let mut bytes = vec![0u8; NB * N];
        for s in [FILT, FR, FG, FB] { bytes[s * N..(s + 1) * N].fill(15); }
        Tables { bytes, tiles: vec![0; N * 6], box_start: vec![0; N + 1], boxes: Vec::new(), sbox_start: vec![0, 0], sboxes: Vec::new(), cols: 32.0, rows: 32.0 }
    }
    #[inline(always)]
    pub fn t(&self, slot: usize) -> &[u8] { &self.bytes[slot * N..(slot + 1) * N] }
}
