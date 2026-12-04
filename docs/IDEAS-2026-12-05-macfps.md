# M1 FPS, Telemetry & Rust/WASM 1:1 Ideas — 2026-12-05 (macfps lane)

Attribution rule (see `docs/LEIF-IDEAS.md`): Leif Rydenfalk's words are quoted verbatim and marked `/Leif Rydenfalk`. Every AI-proposed idea below is marked `(Gemini 4 Neon)`.

## Leif Rydenfalk's direction (verbatim)
- "you have all of hte fps data you need when i run the game on my mac. cmake sure hte game collects data we need for optimziation. use rust to optimize hot paths and unoptimized code" /Leif Rydenfalk
- "coinert ht heaviest systems to rust wiht 1:1 exactly the same" /Leif Rydenfalk
- "convert basically all ehavy systems to fsater loading and more performant rust" /Leif Rydenfalk
- "tell them to continue working and each find 10 ideaas to impreove it and then ahadn off to the ir successor" /Leif Rydenfalk
- "never ever sacrifice looks for performance" /Leif Rydenfalk

## Already landed in `1210e43` (Round 1, verified 85/85 tests + `glcheck ALL OK` + `SMOKE OK`)
- Expanded telemetry collector (`src/perf.js`, `src/metricspost.js`, `src/main.js`): Apple Metal inner-scene query split fix, per-frame GPU query bucketing, `gl` GPU tag, `p90`/`jank`/`cpuP50`/`cpuP95`/`gpuBound`/`cpuBound`, `renBy`/`fldBy`/`entBy`/`voxBy`, `entStats`/`fldStats`/`wasm`, 16 KB protected trimming.
- Rust/WASM 1:1 kernels (`core/src/cull.rs`, `core/src/fields.rs`, main-thread `core.ready(m)`): `cull_flood` (~3.5×), `forest_cull` (6.8× faster, ~71% fewer FarForest triangles + early `farHidden()` before `texelFetch(treeVox)`), `leaf_scan` (4.1×), `vox_fill` (2.3× + 50% fewer Metal 3D uploads when Vibrant GI is off), `plant_pack` (>95% fewer plant triangles).
- CPU/material fixes: frustum-culled `MobBatch`, cached batch keys & mob material lists, partial GPU buffer update ranges, standardized/disposed drop `MeshBasicMaterial`, uniform-section shortcut in `PointLights`.

---

## 10 Concrete High-Impact Ideas for M1 FPS & 1:1 Rust/WASM (Gemini 4 Neon)

1. **Eliminate 3× vertex-stage `atlas` texture fetches per leaf vertex in `src/leaffield.js` via precomputed `tileMean` texture** *(Gemini 4 Neon — implementing in Round 2)*
   - `leaffield.js VERT` currently executes 3 random `texture2D(atlas, ...)` fetches + 3 `hash44` calls per vertex (up to ~930k vertex invocations/frame → ~2.7M vertex-stage giant-atlas fetches/frame on M1!) just to compute the constant mean RGB `vBase` of each leaf/bark tile.
   - Precompute the exact same 3-sample mean (using the exact same `hash44` coordinates!) once on the CPU when the atlas binds into a tiny `tileMean` DataTexture (1024 × `ceil(n/1024)` RGBA8, ~4–16 KB) so the vertex shader does 1 tiny `texelFetch` instead of 3 random `texture2D(atlas)` fetches — 100% One Look identical.

2. **Port `GrassField.scanColumn()` (surface + canopy + plant + 6-step sun-contact shade scan) 1:1 to Rust/WASM (`core/src/fields.rs`)** *(Gemini 4 Neon — implementing in Round 2)*
   - `GrassField.scanColumn()` scans up to `16×16×80 = 20,480` voxels plus up to `1,536` `w.get()` contact-shadow raymarch lookups per chunk column on the main thread (`cpu.fields` p95 = 9.9 ms, max = 37.8 ms).
   - Moving the 16×16 scan + 6-step sun-contact shadow march into `core/src/fields.rs` (`grass_scan_column`) gives 5–8× faster column scans with strict 1:1 byte-exact parity on `surfData`, `canoData`, `plantData`, `modelBlk`, and `modelTop`.

3. **Cache per-frame camera frustum corners in `GrassField` `viewWindow` + allocation-free `LeafField.assemble()`** *(Gemini 4 Neon — implementing in Round 2)*
   - `GrassField` calls `viewWindow()` 3 times per frame (once per ring), repeating `cam.projectionMatrix.invert()` and 8 frustum-corner unprojections 3 times for the exact same camera. Caching the 8 frustum corners keyed to the frame/camera cuts `viewWindow` work by ~3×.
   - Removing per-call temporary arrays (`keys`, `parts`, `sk`, `Ls`, `flatMap`) and string splits in `LeafField.assemble()` eliminates GC pressure in `cpu.fields`.

4. **FarForest distance-adaptive voxel LOD (`f=4` past 900 blocks) + tree-library eviction/dedup to stop `full=3802` overflow** *(Gemini 4 Neon — next for `emberwild-macfps-2`)*
   - Real M1 `v0.53.169` telemetry showed `lod.forest.full = 3802` (`libQuads = 524,285`, 32 MB `treeVox` texture 100% saturated by 6,318 models!).
   - Selecting `f=4` models (~4× fewer quads, still ~1 voxel per far big pixel) past ~900 blocks in `src/lod/farforest.js` and evicting unreferenced library slots stops dropped distant trees and cuts far-forest triangles another 40–60% without hurting One Look.

5. **Port `LOD.runCull()` (FarSurface chunk-run frustum + backface plane culling) 1:1 to Rust/WASM (`core/src/cull.rs`)** *(Gemini 4 Neon — next for `emberwild-macfps-2`)*
   - `src/lod.js runCull()` runs every frame over all 42–50 FarSurface patches (`~500–800` chunk-face runs) using a JS `Map` and Three.js `Box3`/`Frustum.intersectsBox`, contributing to `cpu.lod` (3.0 ms median, 5.8 ms p95).
   - Batching all patch runs into a flat WASM pass in `core/src/cull.rs` eliminates `Map` churn and cuts `runCull` to <0.1 ms.

6. **Port `Audio` spatial ambience / water-bed / emitter / cave-sense voxel scans (`src/audio/ambience.js`, `src/audio/emitters.js`) 1:1 to Rust/WASM** *(Gemini 4 Neon — next for `emberwild-macfps-2`)*
   - Real M1 telemetry shows `tick:audio` is the #2 heaviest tick system (**3.14 ms median, 8.35 ms p95**; `audio.ambience`, `audio.ax`, `audio.amb.beds.water`, `audio.emitters`).
   - Porting the surrounding-voxel sense & water/emitter accumulation loops to a dedicated `core/src/ambience.rs` module cuts audio tick spikes by 2–4 ms/tick with exact parity.

7. **Reduce chunk draw-call fragmentation (`callsBy.chunks` 52 → 109 in `v0.53.169`) in `src/world.js` / `src/secpool.js`** *(Gemini 4 Neon — next for `emberwild-macfps-2`)*
   - Investigate why `callsBy.chunks` doubled between `v0.53.167` (52.5) and `v0.53.169` (109, p95 150) on M1; coalesce adjacent visible section ranges in `SecPool` / `applyCull()` and avoid redundant `geometry.groups` rebuilds so draw calls drop back under ~60.

8. **Compile a lean non-Vibrant `world.FRAG` shader variant when `vibOn == 0` (One Look default) to cut sampler & register pressure on Apple Silicon** *(Gemini 4 Neon — next for `emberwild-macfps-2`)*
   - `tools/glcheck.mjs` warns `world.FRAG` binds **15 of 16 samplers** (`shadowTex`, `giTex`, `probeTex`, etc. stay declared even when Vibrant is off).
   - Guarding Vibrant-only samplers and branches behind `#ifdef EW_VIBRANT` (compiled only when Vibrant is enabled) frees 3–4 samplers and reduces Apple M1 fragment register pressure with 100% identical One Look pixels.

9. **Port `Particles.update()` (`src/particles.js`) physics & instanced attribute packing 1:1 to Rust/WASM** *(Gemini 4 Neon — next for `emberwild-macfps-2`)*
   - `Particles.update(dt)` iterates SOA typed arrays for up to 4,000 active particles every frame (gravity, drag, wind flutter, swirl, swap-remove, GPU attribute packing). Moving the inner loop to Rust/WASM removes per-frame JS float overhead during rain, magic, and combat bursts.

10. **Upgrade `tools/m1stats.py` + add automated GPU/triangle regression summary on `debian`** *(Gemini 4 Neon — next for `emberwild-macfps-2`)*
    - Extend `tools/m1stats.py` to print the new Round 1 telemetry fields (`renBy`, `fldBy`, `entBy`, `voxBy`, `p90`, `jank`, `gpuBound`/`cpuBound`, `wasm`, `fldStats`, `entStats`) side by side across versions, and add a lightweight headless perf-check script so every future M1 optimization has before/after proof.
