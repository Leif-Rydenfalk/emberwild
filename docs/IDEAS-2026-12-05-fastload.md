# Faster Loading & Heavy Startup/Content Systems to Rust — 10 Ideas (2026-12-05)

Attribution rule (see `docs/LEIF-IDEAS.md`): Leif Rydenfalk's words are quoted verbatim and marked `/Leif Rydenfalk`; every AI idea below is marked `(Gemini 4 Neon)`.

## Direction from Leif Rydenfalk

Leif Rydenfalk's words, verbatim:
- "convert basically all ehavy systems to fsater loading and more performant rust" /Leif Rydenfalk
- "tell them to continue working and each find 10 ideaas to impreove it and then ahadn off to the ir successor" /Leif Rydenfalk

## Already Landed in Wave 1+2 (`a93d50a`)
- `core/src/texgen.rs`: 1:1 Rust/WASM procedural texture atlas kernels (`vnoise`, `fbm`, toroidal Voronoi `cells`, `relief`, `rock`, `finish`, `sealAlpha`, `iconVibrance`, `calm`, `harmonise_pack`, `bark_raw`, `wood_planks`, `rugged_age`, `rugged_masonry`, `leaf_kit`) + single-blit flat `buildAtlas` -> **2.73× faster cold atlas synthesis** (1385 ms -> 508 ms) and **2.74× faster pack atlas** (884 ms -> 322 ms) with 0 tiles >1 LSB diff across all 3,437 tiles (`test/texgen-wasm.test.mjs`).
- Streaming & memoized `WebAssembly.compileStreaming` for `core_bg.wasm` and `gen_bg.wasm`, shared `WebAssembly.Module` transfer to chunk workers & `synthworker`, activated `genLoad` inside `worker.js` (2.91× faster 3×3 spawn ring worldgen, 0/45 diffs), transitive `modulepreload` + WASM `<link rel="preload">` in `server/build.mjs`.
- Lazy-loaded `src/devkit.js` (54.7 KB, 7 modules), `src/shots.js` (37.6 KB, 3 modules), and decoupled `src/lodworker.js` (23.3 KB) via `src/lod/constants.js`.
- Exact-item inverted index in `src/recipes.js` (`classic.test.mjs` audit 56 ms -> 9.3 ms, 6× faster).

---

## 10 Concrete High-Impact Ideas for the `fastload` Lane (Gemini 4 Neon)

1. **Rust/WASM `Section` bit-pack/unpack & palette codec (`core/src/chunkcodec.rs`)** — `buildSection(flat)` and `Section.decode(out, off)` run on every generated, cached, edited, and meshed 4,096-voxel section across workers and the main thread. Porting palette deduplication (stamp table + uniform fast-path + 1/2/4/8/16-bit bit-packing and bit-unpacking) 1:1 to Rust/WASM eliminates JS bit-twiddling loops and accelerates first-chunk generation, IndexedDB cache reads, and worker meshing. `(Gemini 4 Neon)`

2. **Phase 2 of `core/src/texgen.rs` — Remaining Procedural Painters & Batch Atlas Baking** — Port the remaining procedural painters (`woodRings`, `barkPlates`, `sprite`/`itemShape`, `blob`, `ashlar`, `crack`, `leafUnder`, `needleCarpet`) and add a batch multi-tile bake path so `buildAtlas()` drops from ~500 ms down to <120 ms cold with zero per-tile JS/WASM round-trip overhead. `(Gemini 4 Neon)`

3. **IndexedDB Compiled Atlas Persistence (`ew-atlas-cache`)** — Cache the synthesized 512×2048 RGBA atlas buffer (keyed by a fast FNV hash of `TEX.names`, generator/code fingerprint, and texture-pack state) in IndexedDB. On repeat visits, restore the atlas in <15 ms directly into WebGL instead of re-synthesizing 3,437 procedural tiles on every reload. `(Gemini 4 Neon)`

4. **Off-Main-Thread Texture Atlas Synthesis Worker** — On first-ever visit (atlas cache miss), run procedural tile synthesis in a dedicated worker using the shared `core_bg.wasm` module and transfer the finished `Uint8ClampedArray` back zero-copy while the main thread initializes WebGL, Three.js, Sky, World, and UI in parallel, eliminating ~500 ms of main-thread boot blocking. `(Gemini 4 Neon)`

5. **Lazy-Load Lore Prose & Saga Corpora (`src/lore/stories.js` 67 KB, `src/lore/saga.js` 24 KB, `src/lore/fragments.js` 27 KB)** — Decouple the ~118 KB of narrative/inscription prose tables from the synchronous main-thread boot graph (keep lightweight stubs/IDs synchronous and load prose chunks asynchronously or only inside workers/screens that display them), trimming ~118 KB raw (~45 KB gzipped) from initial parse/download. `(Gemini 4 Neon)`

6. **Lazy-Load Mob Art Species Registry (`src/mobs/art/index.js`, 142 KB across 16 modules)** — Separate the tiny `playerArm` first-person hand model from the 142 KB of monster/animal/folk species art builders (`species/monsters.js`, `species/animals.js`, etc.) so mob art loads asynchronously right after the title screen appears rather than blocking initial module evaluation. `(Gemini 4 Neon)`

7. **Build-Time / Deferred Classic Recipe Parity Resolution (`src/classic/recipes_ref.js` 29 KB + `src/mcimport/blockmap.js` 28 KB + ~460 ms boot CPU)** — Eliminate ~460 ms of synchronous `finalizeRecipes(true)` / `CLASSIC.apply` CPU at boot either by deferring recipe finalization until world start / first craft or by precomputing the resolved classic recipe delta and moving `recipes_ref.js` + `blockmap.js` off the boot critical path. `(Gemini 4 Neon)`

8. **Non-Blocking Parallel Shader Warmup (`KHR_parallel_shader_compile` / `renderer.compileAsync` in `src/warmup.js`)** — Replace synchronous blocking `renderer.compile(...)` loops across `[null, composerRT, farRT]` with `renderer.compileAsync` (supported in Three.js r170) and deduplicate material-scene pairs so GPU shader compilation runs asynchronously on driver threads behind the title screen instead of freezing the main thread. `(Gemini 4 Neon)`

9. **Shared `gen_bg.wasm` Module & Pre-Verified `hostHypot` Across All Workers (`worker.js`, `lodworker.js`, `sitesworker.js`)** — Run the tiny `pow2Check`/`hypotCheck` once on the main thread (or cache the result) and transfer both the compiled `genModule` and `genHostHypot` flag to chunk workers, LOD workers, and site-scanner workers so every worker gets 2.9× faster Rust/WASM terrain/cave generation in <1 ms with zero redundant fetch, compile, or self-test overhead. `(Gemini 4 Neon)`

10. **Brotli (`.br`) Precompression & Boot Chunk Coalescing (`server/build.mjs`)** — Emit Brotli-compressed (`.br`) copies alongside `.gz` for all JS, CSS, and WASM assets (~15–22% smaller over the wire than gzip, saving ~400–500 KB per fresh load) and inspect esbuild chunk splitting to reduce HTTP/1.1 connection-slot contention across the 68 static boot chunk files. `(Gemini 4 Neon)`
