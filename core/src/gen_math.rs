//! JS-exact scalar maths for the world generator ports (gen_terrain.rs, gen_caves.rs).
//!
//! Every function here returns the very bits the JS expression returns in V8: f64 everywhere, the same
//! operation order, no FMA (wasm32 has none and LLVM never contracts without fast-math), JS Math.min/max
//! semantics (wasm f64.min/max), JS ToInt32 / Math.imul integer hashing. The transcendentals JS takes from
//! the engine (Math.pow, tanh, atan2, sin, cos) are imported from the host (core.js passes the engine's own
//! Math functions), so wasm and the JS path agree bit for bit on any engine. Math.hypot is V8's algorithm
//! (Torque MathHypot: normalise by the largest, Kahan sum, sqrt * max), checked against the engine by
//! test/gen_core.test.mjs.

#[cfg(target_arch = "wasm32")]
#[link(wasm_import_module = "env")]
extern "C" {
    fn js_pow(x: f64, y: f64) -> f64;
    fn js_tanh(x: f64) -> f64;
    fn js_atan2(y: f64, x: f64) -> f64;
    fn js_sin(x: f64) -> f64;
    fn js_cos(x: f64) -> f64;
    fn js_hypot(x: f64, y: f64) -> f64;
}

#[cfg(target_arch = "wasm32")]
#[inline(always)] pub fn pow(x: f64, y: f64) -> f64 { unsafe { js_pow(x, y) } }
#[cfg(target_arch = "wasm32")]
#[inline(always)] pub fn tanh(x: f64) -> f64 { unsafe { js_tanh(x) } }
#[cfg(target_arch = "wasm32")]
#[inline(always)] pub fn atan2(y: f64, x: f64) -> f64 { unsafe { js_atan2(y, x) } }
#[cfg(target_arch = "wasm32")]
#[inline(always)] pub fn sin(x: f64) -> f64 { unsafe { js_sin(x) } }
#[cfg(target_arch = "wasm32")]
#[inline(always)] pub fn cos(x: f64) -> f64 { unsafe { js_cos(x) } }

#[cfg(not(target_arch = "wasm32"))]
pub fn pow(x: f64, y: f64) -> f64 { x.powf(y) }
#[cfg(not(target_arch = "wasm32"))]
pub fn tanh(x: f64) -> f64 { x.tanh() }
#[cfg(not(target_arch = "wasm32"))]
pub fn atan2(y: f64, x: f64) -> f64 { y.atan2(x) }
#[cfg(not(target_arch = "wasm32"))]
pub fn sin(x: f64) -> f64 { x.sin() }
#[cfg(not(target_arch = "wasm32"))]
pub fn cos(x: f64) -> f64 { x.cos() }

/// JS Math.min(a, b) / Math.max(a, b): NaN if either is NaN, -0 below +0
#[inline(always)] pub fn min(a: f64, b: f64) -> f64 { if a < b { a } else if b < a { b } else if a == b { if a.is_sign_negative() { a } else { b } } else { f64::NAN } }
#[inline(always)] pub fn max(a: f64, b: f64) -> f64 { if a > b { a } else if b > a { b } else if a == b { if a.is_sign_positive() { a } else { b } } else { f64::NAN } }

#[inline(always)] pub fn abs(a: f64) -> f64 { a.abs() }
#[inline(always)] pub fn floor(a: f64) -> f64 { a.floor() }
#[inline(always)] pub fn sqrt(a: f64) -> f64 { a.sqrt() }

/// JS Math.round: floor(x + 0.5) except it keeps -0 and the 0.49999999999999994 case
#[inline] pub fn round(x: f64) -> f64 {
    if !x.is_finite() || x == 0.0 { return x; }
    let f = x.floor();
    let r = if x - f >= 0.5 { f + 1.0 } else { f };
    if r == 0.0 && x < 0.0 { -0.0 } else { r }
}

/// Math.hypot(a, b): the Rust copy of V8's algorithm (hypot_v8) when the host's Math.hypot was checked to give the
/// same bits (gen_set_host_hypot(0) after the self-test in src/core/genwasm.js), else the host's own (any engine)
pub static mut HOST_HYPOT: bool = true;
#[cfg(target_arch = "wasm32")]
#[allow(static_mut_refs)]
#[inline(always)] pub fn hypot(a: f64, b: f64) -> f64 { if unsafe { HOST_HYPOT } { unsafe { js_hypot(a, b) } } else { hypot_v8(a, b) } }
#[cfg(not(target_arch = "wasm32"))]
pub fn hypot(a: f64, b: f64) -> f64 { hypot_v8(a, b) }
/// V8 Math.hypot(a, b) (Torque MathHypot)
#[inline] pub fn hypot_v8(a: f64, b: f64) -> f64 {
    let (aa, ab) = (a.abs(), b.abs());
    let nan = a.is_nan() || b.is_nan();
    let mut m = 0.0f64;
    if !a.is_nan() && aa > m { m = aa; }
    if !b.is_nan() && ab > m { m = ab; }
    if m == f64::INFINITY { return f64::INFINITY; }
    if nan { return f64::NAN; }
    if m == 0.0 { return 0.0; }
    let mut sum = 0.0f64;
    let mut comp = 0.0f64;
    for v in [aa, ab] {
        let n = v / m;
        let summand = n * n - comp;
        let pre = sum + summand;
        comp = (pre - sum) - summand;
        sum = pre;
    }
    sum.sqrt() * m
}
/// V8 Math.hypot(a, b, c)
#[inline] pub fn hypot3(a: f64, b: f64, c: f64) -> f64 {
    let vs = [a.abs(), b.abs(), c.abs()];
    let nan = a.is_nan() || b.is_nan() || c.is_nan();
    let mut m = 0.0f64;
    for v in vs { if !v.is_nan() && v > m { m = v; } }
    if m == f64::INFINITY { return f64::INFINITY; }
    if nan { return f64::NAN; }
    if m == 0.0 { return 0.0; }
    let mut sum = 0.0f64;
    let mut comp = 0.0f64;
    for v in vs {
        let n = v / m;
        let summand = n * n - comp;
        let pre = sum + summand;
        comp = (pre - sum) - summand;
        sum = pre;
    }
    sum.sqrt() * m
}

/// ECMAScript ToInt32 (x | 0)
#[inline] pub fn to_i32(v: f64) -> i32 {
    if v.is_finite() && v >= -2147483648.0 && v < 2147483648.0 { return v as i32; }   // trunc
    if !v.is_finite() { return 0; }
    (v.trunc().rem_euclid(4294967296.0) as u64 as u32) as i32
}

/// src/noise.js hash3 on int32 coordinates
#[inline] pub fn hash3i(x: i32, y: i32, z: i32, s: i32) -> f64 {
    let mut h = ((x as u32) ^ 0x9e3779b9u32).wrapping_mul(0x85ebca6b);
    h = (h ^ (h >> 15) ^ (y as u32)).wrapping_mul(0xc2b2ae35);
    h = (h ^ (h >> 13) ^ (z as u32)).wrapping_mul(0x27d4eb2f);
    h = (h ^ (h >> 16) ^ (s as u32)).wrapping_mul(0x165667b1);
    h ^= h >> 15; h = h.wrapping_mul(0x85ebca6b);
    h ^= h >> 13; h = h.wrapping_mul(0xc2b2ae35);
    h ^= h >> 16;
    h as f64 / 4294967296.0
}
/// hash3 on JS numbers (each coordinate through ToInt32, as `x | 0` does)
#[inline] pub fn hash3(x: f64, y: f64, z: f64, s: f64) -> f64 { hash3i(to_i32(x), to_i32(y), to_i32(z), to_i32(s)) }

#[inline(always)] pub fn sstep(e0: f64, e1: f64, x: f64) -> f64 {
    let mut t = (x - e0) / (e1 - e0);
    t = if t < 0.0 { 0.0 } else if t > 1.0 { 1.0 } else { t };
    t * t * (3.0 - 2.0 * t)
}
#[inline(always)] pub fn lerp(a: f64, b: f64, t: f64) -> f64 { a + (b - a) * t }
/// caves.js smin
#[inline(always)] pub fn smin(a: f64, b: f64, k: f64) -> f64 {
    let h = max(k - abs(a - b), 0.0) / k;
    min(a, b) - h * h * k * 0.25
}
/// JS ToFloat32 (a store into a Float32Array)
#[inline(always)] pub fn f32r(v: f64) -> f64 { (v as f32) as f64 }
