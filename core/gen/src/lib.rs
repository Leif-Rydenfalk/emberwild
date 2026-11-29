//! The world generator's wasm module (src/core/pkg/gen_bg.wasm), apart from core_bg.wasm: it imports the host's
//! Math functions (pow, tanh, atan2, sin, cos, hypot) so its numbers are the engine's own, while core_bg.wasm is
//! instantiated with no imports (the audio worklet, the mixer tests). Sources live beside the other kernels.
#[path = "../../src/noise.rs"] pub mod noise;
#[path = "../../src/gen_math.rs"] pub mod gen_math;
#[path = "../../src/gen_terrain.rs"] pub mod gen_terrain;
#[path = "../../src/gen_caves.rs"] pub mod gen_caves;
#[path = "../../src/gen_api.rs"] pub mod gen_api;
