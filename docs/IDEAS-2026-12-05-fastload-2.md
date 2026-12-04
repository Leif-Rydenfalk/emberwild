# Faster Loading & Heavy Startup/Content Systems to Rust — 10 Ideas, Wave 2 (2026-12-05)

Attribution rule (see `docs/LEIF-IDEAS.md`): Leif Rydenfalk's words are quoted verbatim and marked `/Leif Rydenfalk`; every AI idea below is marked `(Gemini 4 Neon)`.

## Direction from Leif Rydenfalk

Leif Rydenfalk's words, verbatim:
- "convert basically all ehavy systems to fsater loading and more performant rust" /Leif Rydenfalk
- "tell them to continue working and each find 10 ideaas to impreove it and then ahadn off to the ir successor" /Leif Rydenfalk

## Previously Landed on `main` (`a93d50a`, `e9bcdad`)
- Wave 1+2 (`a93d50a`): `core/src/texgen.rs` Phase 1 (2.73× faster atlas synthesis, 0 tiles >1 LSB diff across 3,437 tiles), memoized `WebAssembly.compileStreaming` + shared `WebAssembly.Module` across workers, activated `genLoad` in `worker.js` (2.91× faster spawn ring), transitive `modulepreload` + WASM preloads, lazy `devkit.js` + `shots.js` + decoupled `lodworker.js`, exact-item recipe index.
- Wave 3 (`e9bcdad`): `core/src/chunkcodec.rs` (1:1 Rust/WASM `Section` bit-pack/unpack palette codec, 2.65×–8.05× faster), shared `genModule` + `genHostHypot` across `worker.js` / `lodworker.js` / `sitesworker.js`, Brotli (`.br`) precompression in `server/build.mjs`.

---

## 10 Concrete High-Impact Fastload Ideas — Wave 2 (Gemini 4 Neon)

1. **Incremental Recipe Index & Zero-Rebuild `CLASSIC.apply()` (`src/recipes.js`, `src/classic/parity.js`, `src/stonecut.js`)** — Profiling revealed `finalizeRecipes(true)` burns ~500–720 ms synchronously on every single boot: `CLASSIC.apply()` calls `RECIPES.unshift(...)` + `invalidateRecipes()` ~102 times inside its main loop, triggering ~102 full index rebuilds (~100,000+ recipe re-indexings), plus repeated `Object.values(ITEMS)` scans in `fuelTag()` and O(N) `RECIPES.some(...)` checks. Adding O(1) incremental prepend indexing (`prependRecipe`), a `Set` for `_ref` deduplication, cached `fuelTag` item lists, and cached stonecutter family lookups cuts `finalizeRecipes(true)` from ~500–720 ms down to <30 ms with 100% identical recipe/smelt/cut/fuel tables. `(Gemini 4 Neon)`

2. **Phase 2 of `core/src/texgen.rs` — Bark Plates, Wood Rings, Dirt, Ashlar, Cracks & Leaf Underside** — Profiling `buildAtlas()` after Phase 1 showed the top remaining JS procedural painters are `woodRings` + `barkPlates` (272 log tiles), `dirtP` (soil/turf/podzol), `ashlar`, `crack`, `oreClusters`, `vineStrands`, and `leafUnder`, plus 3,437 per-tile `Set` allocations in `buildAtlas()`. Porting these painters 1:1 to `core/src/texgen.rs` and eliminating per-tile allocation overhead slashes cold first-visit atlas bake time. `(Gemini 4 Neon)`

3. **IndexedDB Compiled Atlas Persistence (`src/atlas_cache.js`, `ew-atlas-cache`)** — Cache the compiled 512×2048 RGBA atlas buffer (keyed by an FNV-1a 64-bit fingerprint over `TEX.names`, tile geometry, `ICON_VIBRANCE`, `USE_VALUABLES`, and pack-baked state) in IndexedDB. Kicking off the IndexedDB read in parallel with `core_bg.wasm` streaming compilation lets repeat visits restore the full pack-baked atlas in <15 ms (skipping both 3,437 procedural tile paints AND the texture pack repaint), with `?nocache` bypass for A/B benchmarking. `(Gemini 4 Neon)`

4. **Non-Blocking Parallel Shader Warmup & Target Deduplication (`src/warmup.js`)** — `warmShaders()` currently calls both `renderer.compile(warm, camera, scene)` AND `renderer.compile(scene, camera)` across `[null, composerRT, farRT]` synchronously, even though `warm` already proxies every scene material and `farRT` only ever draws `farScene` (never the main `scene` with fog/lights). Deduplicating scene/target compiles and using Three.js r170's `renderer.compileAsync` (`KHR_parallel_shader_compile`) removes main-thread stalls during boot and allows warming behind the title screen. `(Gemini 4 Neon)`

5. **Off-Main-Thread Procedural Atlas Synthesis Worker (`src/atlasworker.js`)** — On a first-ever visit (IndexedDB atlas cache miss), run procedural tile synthesis in a dedicated worker using the shared compiled `core_bg.wasm` module and transfer the finished `Uint8ClampedArray` back zero-copy while the main thread initializes Three.js, WebGL, Sky, World, and UI in parallel, eliminating first-visit main-thread boot blocking. `(Gemini 4 Neon)`

6. **Split & Lazy-Load Mob Art Species Registry (`src/mobs/art/index.js`, 142 KB across 16 modules)** — Separate the tiny `playerArm` / `player` first-person hand skin from the 142 KB of animal/monster/golem/forest/horror species definitions so `main.js` loads only the player arm synchronously and dynamically imports the full mob art species registry right after the title screen paints (keeping `mobpaintworker.js` feeding nets in parallel). `(Gemini 4 Neon)`

7. **Lazy-Load Lore Prose & Saga Corpora (`src/lore/stories.js` 67 KB, `src/lore/saga.js` 24 KB, `src/lore/fragments.js` 27 KB)** — Split tiny deterministic RNG/name helpers (`rngOf`, `pick`, `wear`, `placeOf`) from the 118 KB of narrative/inscription prose tables so prose chunks load asynchronously only when generating structures in workers or opening lore lecterns/books, cutting ~118 KB raw (~45 KB gz) from the initial main-thread parse/download. `(Gemini 4 Neon)`

8. **Rust/WASM Procedural Item & Sprite Painter Batch Kernel (`core/src/texgen.rs` `tex_paint_art_batch`)** — Profiling showed ~587 tiles in `src/content/*.js` and ~271 tiles in `src/content/imported.js` still execute closure-heavy JS pixel-art helpers (`paint((px, r) => fill/speck/bevel/bricks/planks/art)`). Encoding those declarative tile specs into a compact flat bytecode buffer and executing them inside `core/src/texgen.rs` eliminates ~130 ms of JS closure & pixel-array allocation during cold atlas synthesis. `(Gemini 4 Neon)`

9. **Lazy-Load Content Station UIs & Screen DOM Builders (`src/content/alchemy.js`, `src/content/kitchen.js`, `src/ui.js`)** — Content modules currently bundle hundreds of lines of station UI/screen HTML builders and event handlers into the same files that chunk workers and boot must import just for block/item IDs. Splitting pure ID registration from UI screen modules cuts both worker bundle size and main-thread initial parse/compile time. `(Gemini 4 Neon)`

10. **HTTP/1.1 Boot Chunk Coalescing & Preload Budget (`server/build.mjs`)** — `dist/` currently emits 238 files (~68 boot chunks), causing TCP/HTTP/1.1 6-connection slot queuing stalls on cold loads and mobile networks. Grouping small always-booted modules (and auditing esbuild's `splitting` graph) reduces boot round-trips while keeping lazy chunks (`devkit`, `shots`, `mcimport`, `net`, `texture_pack_data`) strictly separate. `(Gemini 4 Neon)`
