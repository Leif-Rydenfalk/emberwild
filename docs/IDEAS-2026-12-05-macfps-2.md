# M1 FPS, Telemetry & Rust/WASM 1:1 Ideas — Round 3 — 2026-12-05 (`emberwild-macfps-2`)

Attribution rule (see `docs/LEIF-IDEAS.md`): Leif Rydenfalk's words are quoted verbatim and marked `/Leif Rydenfalk`. Every AI-proposed idea below is marked `(Gemini 4 Neon)`.

## Leif Rydenfalk's direction (verbatim)
- "tell them to continue working and each find 10 ideaas to impreove it and then ahadn off to the ir successor" /Leif Rydenfalk
- "you have all of hte fps data you need when i run the game on my mac. cmake sure hte game collects data we need for optimziation. use rust to optimize hot paths and unoptimized code" /Leif Rydenfalk
- "coinert ht heaviest systems to rust wiht 1:1 exactly the same" /Leif Rydenfalk
- "never ever sacrifice looks for performance" /Leif Rydenfalk

## Round 3 Progress (carrying forward queued items from `docs/IDEAS-2026-12-05-macfps.md`)
- Implementing in Round 3 (`emberwild-macfps-2`):
  - **FarForest distance-adaptive `f=4` LOD past 900 blocks + live-tile library compaction/eviction** (`core/src/cull.rs`, `src/lod/farforest.js`) — stops `full=3802` library saturation and cuts distant forest triangles without hurting One Look.
  - **`LOD.runCull()` 1:1 Rust/WASM** (`core/src/cull.rs`, `src/lod.js`) — zero-allocation frustum/backface/run-coalescing pass for FarSurface meshes.
  - **Lean non-Vibrant `world.FRAG` variant (`#ifdef EW_VIBRANT`) + `applyCull` empty-pool visibility & `_md` buffer reuse** (`src/world.js`, `src/main.js`, `tools/glcheck.mjs`) — drops One Look chunk fragment shaders from 15 → 11 samplers on Apple Silicon M1.
  - **`Particles.update()` 1:1 Rust/WASM** (`core/src/particles.rs`, `src/particles.js`) — full swap-remove + physics + wind/swirl/nearKill/anim/fade inner loop in Rust/WASM.
  - **Telemetry & tooling upgrade** (`src/perf.js`, `tools/m1stats.py`, `tools/perfbench.mjs`) — surfaces all Round 1–3 M1 fields (`renBy`, `fldBy`, `entBy`, `voxBy`, `p90`, `jank`, `gpuBound`/`cpuBound`, `wasm`, `lod.forest`, `callsBy`) and adds a deterministic Rust-vs-JS benchmark & parity gate.
- Still queued from Round 1/2 (`docs/IDEAS-2026-12-05-macfps.md`):
  - **#6**: Audio `ambience.js` / `emitters.js` section emitter scans & occlusion raymarch 1:1 Rust/WASM (`core/src/ambience.rs`).

---

## 10 New Concrete High-Impact Ideas for M1 FPS & 1:1 Rust/WASM (`emberwild-macfps-2` -> `emberwild-macfps-3`) (Gemini 4 Neon)

1. **FarTrees (`src/lod/fartrees.js`) frustum + chunk/surface-mask culling in Rust/WASM (`core/src/cull.rs`)** *(Gemini 4 Neon)*
   - `FarTrees.fill()` currently uploads every sprite tree of every picked near tile (up to 120,000 instances) with zero CPU frustum or mask culling, pushing all behind-camera and chunk-covered sprites through vertex shading (`maskAt()`/`surfAt()`) on Apple M1.
   - Adding a `fartrees_cull` pass in `core/src/cull.rs` (sharing the same 6-plane frustum + `maskData` test as `forest_cull`) cuts FarTrees vertex invocations by ~70–85% and eliminates JS Map lookups per tree (`this.meta.get(L[i+3])`) with 100% identical One Look pixels.

2. **Port `LOD.draw()` & `LOD.fillStructs()` (quadtree tile culling, horizon check, structure box & far-light packing) 1:1 to Rust/WASM (`core/src/cull.rs`)** *(Gemini 4 Neon)*
   - Every frame, `LOD.draw()` iterates all picked + fading tiles with Three.js `Box3`/`Frustum.intersectsBox` and JS `boxHidden()` horizon tests; `LOD.fillStructs()` iterates up to 40,000 structure boxes + 65,536 far lights doing per-box site-overlap and surface-mask checks.
   - Moving `boxHidden` (`src/lod/horizon.js`) and the `fillStructs` box/light filter+pack loop to Rust/WASM cuts `cpu.lod` spikes during flight and eliminates temporary array/object allocations.

3. **Port `WaterScape` (`src/audio/waterscape.js`) `WaterMap.lists()`, river flood-clustering (`sources()`), and `hillOcclusion()` 1:1 to Rust/WASM (`core/src/ambience.rs`)** *(Gemini 4 Neon)*
   - Real M1 telemetry flagged `audio.amb.beds.water` at 2–6.5 ms spikes every 0.5 s from iterating ~3,000 `WaterMap` cells in a JS `Map`, building temporary 28-block bucket grids for river component DFS, and raymarching bilinear heightfields in JS.
   - Storing the active `WaterMap` cells in a flat Rust toroidal grid and running `lists`, `sources` river clustering, and `hillOcclusion` in WASM cuts `audio.amb.beds.water` to <0.15 ms with exact 1:1 parity.

4. **Port `FlickerField.update()` (`src/flicker.js`) + `PointLights.update()` section scan (`src/render/vibrant/lights.js`) 1:1 to Rust/WASM** *(Gemini 4 Neon)*
   - `FlickerField.update()` runs 256×2 multi-octave quintic noise evaluations in JS every frame (`cpu.vox`), and `PointLights.update()` decodes up to 5×3×5 = 75 sections (307,200 voxels) in JS every 20 frames and on every block edit.
   - Porting both to Rust/WASM with bit-exact `ewFH` / `flickerP` / `dreadFlickerP` parity and direct palette-filtered section scanning eliminates periodic `vox.lights` spikes on M1.

5. **Port `FarForest.borrowList()` + `tileGround()` bilinear re-grounding (`src/lod/forestgen.js`, `src/lod/farforest.js`) 1:1 to Rust/WASM (`core/src/cull.rs`)** *(Gemini 4 Neon)*
   - While approaching near tiles before sprite trees arrive, `FarForest.fill()` scans up to `BORROW_SCAN = 60,000` parent trees per refill in JS (`borrowList` + closure `tileGround` per tree), causing multi-millisecond `lod.trees` frame hitches during fast flight.
   - Passing the height layer slice + parent forest buffer to a `forest_borrow` kernel in `core/src/cull.rs` makes tile-boundary handover sub-millisecond with 1:1 float-exact grounding.

6. **Port `SecPool.write()` Int16 vertex quantization + `World.applyCull()` visible-run coalescing (`src/secpool.js`, `src/world.js`) 1:1 to Rust/WASM** *(Gemini 4 Neon)*
   - Every chunk section upload on the main thread (`pump`) runs a JS `Math.round((sp[k] + off) * 256)` loop across thousands of vertices in `SecPool.write()`, and `World.applyCull()` loops over all region sections/ranges in JS.
   - Performing Int16 position quantization directly inside the worker (or a WASM pack helper) and coalescing visible ranges in Rust cuts main-thread `pumpP95` upload stalls during fast streaming.

7. **Strip `WATERONLY` water-surface / SSR / refraction dead code from non-water `world.FRAG` (`opaque`, `cutout`, `trans`)** *(Gemini 4 Neon)*
   - Even with Vibrant samplers stripped via `#ifdef EW_VIBRANT`, `world.FRAG` compiles the full ~140-line water surface / waveSlope / foam / Fresnel / Snell block inside `opaque` and `cutout` passes where `an > 1.5 && an < 2.5` is never hit (only `water` draws water surfaces; `trans` has `NOWATER`).
   - Guarding the water-surface block behind `#ifndef EW_SOLID` and `#ifndef NOWATER` shrinks `opaque` / `cutout` / `trans` fragment shader bytecode and register footprint on Apple M1 TBDR without changing a single pixel.

8. **Zero-allocation `AmbientFX.update0()` (`src/ambientfx.js`) with O(1) live ambient particle counter & batched block sampling** *(Gemini 4 Neon)*
   - `AmbientFX` runs every frame (`fx.total` ~3 ms on M1), scanning the full `Particles.flag` array to count live ambient particles, allocating `THREE.Color` clones (`col()`, `mcol()`) and per-particle option objects on every emission, and running dozens of scattered `world.get()` calls.
   - Tracking `liveAmbient` directly in `Particles` (`emit` / `swap-remove`), reusing scratch `Color`/option objects, and fast-pathing chunk-section lookups removes GC churn and halves `fx.total`.

9. **Eliminate per-frame `world.mats.water` `grabScene()` blit when no water region is actually in the view frustum** *(Gemini 4 Neon)*
   - `world.mats.water.onBeforeRender` executes a full-resolution `grabScene` color + depth render-target copy (`gpuBy.scene` overhead + TBDR tile resolve/reload penalty on Apple Silicon).
   - Verifying that fully culled water pools (`mesh.visible = false` in `applyCull`) and tiny/far-only water sections never trigger unnecessary blits, and exposing `waterBlits` / `waterSeen` in `src/perf.js` telemetry, keeps M1 GPU frame time clean inland and in forests.

10. **Expanded per-kernel WASM timing & GPU draw-call/overdraw telemetry + automated `tools/perfbench.mjs` CI gate** *(Gemini 4 Neon)*
    - Track every Rust/WASM kernel's active status and ms (`cull`, `forest`, `runCull`, `grass`, `leaf`, `vox`, `particles`, `audio`), plus `farForest` library occupancy (`libPct`, `compacts`, `evicted`, `f4Lod`) and `world` sampler/draw-call stats (`chunksVis`, `chunksEmpty`, `vibShaders`) in `src/perf.js` + `tools/m1stats.py`, so every M1 run immediately pinpoints remaining CPU vs GPU wins.
