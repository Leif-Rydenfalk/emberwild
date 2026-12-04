# Rust 1:1 Performance & Dark Fantasy Depth — 10 Ideas (2026-12-05)

Attribution rule (`docs/LEIF-IDEAS.md`): Leif Rydenfalk's words appear verbatim and are marked `/Leif Rydenfalk`; every AI idea below is marked `(Gemini 4 Neon)`.

## Leif Rydenfalk's Direction (Verbatim)

- "coinert ht heaviest systems to rust wiht 1:1 exactly the same" /Leif Rydenfalk
- "convert basically all ehavy systems to fsater loading and more performant rust" /Leif Rydenfalk
- "tell them to continue working and each find 10 ideaas to impreove it and then ahadn off to the ir successor" /Leif Rydenfalk

---

## Already Landed in This Lane (Reference)
- `729128f` + `de23613`: Dark Fantasy atmospheric systems — The Dying Wick (`src/flicker.js`, `src/ambientfx.js`), Rare-Night Sky Wash & Dark Omens (`src/systems/darkomens.js`), Gravestone Offerings (`src/systems/offerings.js`), Soul-Candle Threshold Wards (`src/systems/wards.js`), Pre-Ambush Breath-Hold (`src/audio/horror.js`).
- `8d28ec5`: `core/src/nav.rs` — Mob AI resumable A* pathfinding & path smoothing 1:1 in Rust/WASM (**5.6x faster**, exact node-for-node parity).
- `a90df99`: `core/src/phys.rs` — Swept AABB entity collision (`move`, `boxFree`) + full `connect.js` shapes 1:1 in Rust/WASM (**7.7x faster**, exact `<= 1e-12` parity).
- `f024fad`: `core/src/aura.rs` — Home AuraField (20x20x20 emitter scan + 512-cell enclosure DFS) 1:1 in Rust/WASM (**28.7x faster**, exact 1:1 parity).
- In progress this turn: `core/src/fluids.rs` — Fluids simulation (`tickFluid`, `slopeDist`, `lavaContact`, `flowVector`) 1:1 in Rust/WASM.

---

## 10 Concrete High-Impact Ideas for `rust-1to1` & `dark-fantasy` (Gemini 4 Neon)

### Part A — Heavy JS Systems Still to Port 1:1 to Rust/WASM

1. **DDA Voxel Raycasting & Connect-Shape Pick Boxes in `core/src/phys.rs`** (`src/physics.js` `raycast`, `rayBoxes`, `rayAABB`): Reuse the already-warm `PhysWorld` 16^3 section cache and `connect.js` box engine to run DDA voxel stepping + multi-box AABB intersection in Rust with zero per-step JS array allocations (`lo`, `hi`, `O`, `D`, `n`, `p`), supporting standard filter bitmasks (`!liquid`, `liquid || solid`) and clean fallback for arbitrary custom predicates. *(Gemini 4 Neon)*

2. **Fine Road A* & Corridor Distance (`src/plan2d/routes.js` `fineRoute` + `routeCells`) in `core/src/routes.rs`**: CPU profiling of 9-column worldgen shows `src/plan2d/routes.js:fineRoute` is one of the top worldgen CPU sinks (up to 90,000 A* steps over 60,000 4-block cells, recomputing point-to-polyline `segD` and pushing into a JS heap). Porting the corridor distance field, binary min-heap, and 8-connected grade-penalized A* into Rust (using pause-on-miss height fills or pre-sampled tile strips) eliminates road-planning stalls when entering new 512x512 tiles while keeping identical switchback geometry. *(Gemini 4 Neon)*

3. **Tree Voxel Settle, Leaf-Decay BFS & Pillar-Axis Settlement (`src/flora/grow.js` `settle` + `src/flora/arbor.js` `settleAxes`) in `core/src/flora.rs`**: CPU profiling shows `src/flora/grow.js` + `src/flora/arbor.js` + `src/flora/place.js` consume ~480 ms across just 9 columns during initial boot/biome entry (`poolMiss: 60`, `customRoots: 31`). Porting the dense packed-key 3D connectivity BFS (log grounding, 6-step leaf-decay reachability, and neighbor-based log axis orientation) to Rust eliminates GC churn on every pooled tree build with exact 1:1 voxel-for-voxel output. *(Gemini 4 Neon)*

4. **Shared `WorldSectionCache` Unification Across `nav.rs`, `phys.rs`, `aura.rs`, `fluids.rs`** (`core/src/wcache.rs`): Currently each voxel-reading Rust module (`nav`, `phys`, `aura`, `fluids`) owns its own 4096-slot 16^3 section cache and `world.blockListeners` hook. Unifying them onto a single shared `core/src/wcache.rs` (storing raw 16-bit IDs + O(1) `base[raw]` lookup) cuts WASM memory usage by ~4x, guarantees a section decoded once for physics is immediately hot for nav/aura/fluids/raycast, and reduces per-block-edit listener overhead to a single WASM call. *(Gemini 4 Neon)*

5. **Fire Spread & Flammability Simulation (`src/fire.js` `tickFire` + `flammability`) in `core/src/fire.rs`**: Wildfire, lightning strikes, and burning ruins trigger dense 3x3x6 neighborhood scans (`encouragement`, `catch`, `rain` exposure checks) on every fire tick. Porting `tickFire` onto the shared voxel section cache with exact 1:1 RNG sequence (`mulberry` / caller-supplied random rolls) prevents frame hitches during forest fires or siege burnings. *(Gemini 4 Neon)*

6. **Ore Richness & Chunk Ore-Blob Replay (`src/worldgen.js` `oreRichness` + `_ores`) in `core/src/ores.rs`**: CPU profiling of 9-column worldgen revealed `oreRichness` alone took 67 samples (nearly 10% of worldgen!) because mine siting replays the full chunk `_ores` PRNG sequence across `24` calibration points + neighborhood chunks and samples `veinAt` on a 4-block 3D lattice. Porting the deterministic PRNG replay + `veinAt` lattice tally to Rust speeds up mine placement and structure siting dramatically with bit-identical results. *(Gemini 4 Neon)*

### Part B — High-Impact Dark Fantasy Atmosphere & World Systems

7. **Rain-Quenched Torches & Sizzling Hearth Smoke** (`src/weather.js`, `src/flicker.js`, `src/ambientfx.js`): Exposed outdoor torches in heavy rain or storm gutter down to dim sputters with rising grey steam puffs and a subtle hiss, while sheltered torches under eaves, porches, or lanterns stay bright and steady—turning shelter and iron lanterns into tangible dark-fantasy necessities rather than cosmetics. *(Gemini 4 Neon)*

8. **Ashen Fog Creeps & Hollow-Ground Silence in Dark Aura Fields** (`src/magic/field.js`, `src/ambientfx.js`, `src/audio/horror.js`): When `AuraField.at(player)` reads `dark > 0.35` (bone shrines, spawner crypts, blighted ruins, Hunger altars), bird song and wind chimes thin out organically, ground-hugging pale ash motes drift low around ankles, and distant lantern halos cool slightly—leveraging our new 28.7x faster Rust `AuraField` to make dark places *feel* wrong before a single mob appears. *(Gemini 4 Neon)*

9. **Weathered Waystones & Crossroads Oath Lanterns** (`src/plan2d/routes.js`, `src/systems/offerings.js`, `src/systems/wards.js`): High-degree road junctions (`nd.deg >= 3`) already get shrines; lighting an unlit crossroads lantern or placing a soul-candle on a mossy waystone briefly clears local night dread along that road leg and gently reveals the direction of the nearest living settlement via a faint ember-mote drift along the road centerline. *(Gemini 4 Neon)*

10. **Moon-Phase Tide of Omens & Graveyard Mist at Dusk** (`src/weather.js`, `src/systems/darkomens.js`, `src/sky.js`): Tie dark-omen cadence and low-lying dusk mist around gravestones (`src/systems/offerings.js`) to the existing `moonPhase` clock—new moon nights are hushed, ink-black, and heavy with ground mist around tombs; blood/full moons sharpen silhouettes and increase rare-night sky wash intensity, making the lunar calendar readable in the world without any HUD clutter. *(Gemini 4 Neon)*
