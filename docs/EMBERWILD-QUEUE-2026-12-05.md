# Emberwild Master Future Queue (2026-12-05)

> Priority rule (Leif Rydenfalk, 2026-12-05, verbatim):
> - `"alright but lets not waste any agy session on this until we have claude to do the features dec 10"` /Leif Rydenfalk
> - `"i watn everytihng to b implemented in the future and put it in teh emberwild queue but foreman and teh business comes first"` /Leif Rydenfalk
> - `"unless we can get thsu so good it becomes wiral and the best open soruce game ever"` /Leif Rydenfalk
> - `"dont yse agy use ai with claude with opus 5.5. claude code underneath."` /Leif Rydenfalk

All Emberwild Claude Code jobs are queued at **`p2`–`p1`** (strictly below business/foreman/revenue jobs at `p5`–`p6`). No `agy` sessions are spent on Emberwild; Claude Code (`claude-opus-5-5`, plus `claude-fable-5-2` for water & shaders) executes this queue whenever business slots are free / after Dec 10.

## Queued Lanes (in Emberwild priority order, all below business)

1. **`emberwild-water-fable`** (`claude-fable-5-2`, `p2`, `~/dev/emberwild-wt-water-shaders`)
   - Design & implement Emberwild's water and core shaders with extraordinary visual taste, crisp pixel-art fidelity, depth absorption, shoreline foam, ripples/reflections, underwater light/caustics, seamless LOD water match, and lean M1 GPU cost. Preserve Leif's beloved pre-`024c263` sky look + co-rotating pixel-art star grid (`c2455c2`).
2. **`emberwild-rust-render`** (`claude-opus-5-5`, `p2`, `~/dev/emberwild-wt-rust-render`)
   - Simple, strongly-typed Rust/WASM Render State & LOD Lifecycle State Machine (`core/src/render_state.rs`, `core/src/lod.rs`, `core/src/render_hot.rs`) making illegal LOD/loading/handoff states unrepresentable at compile time, backed by exhaustive invariant tests, plus cherry-picking ONLY subtle detailed sky polish from `024c263` (no rewrite!).
3. **`emberwild-menu-audio`** (`claude-opus-5-5`, `p2`, `~/dev/emberwild-wt-menu-audio`)
   - Simple, mysterious old-school Minecraft-style main menu (remove 3D title text, basically no heavy menu graphics), menu music starting earlier, crisp menu button hover/click/back sounds, and deep expansion of `core/src/synth.rs` + `core/src/foley.rs` + `src/audio/` with creative sci-fi dark hellscape moody synths, plucks, and rich SFX everywhere.
4. **`emberwild-inv-anim`** (`claude-opus-5-5`, `p2`, `~/dev/emberwild-wt-inv-anim`)
   - Remove the goofy/weird current inventory animation; FIRST perfect crisp, natural pixel-art inventory animation for one hero item, then extend cleanly by item nature (blades gleam/settle, potions gently slosh/bubble, torches/candles flicker warm embers, food steams, bows subtly tense, books flutter a page, lanterns sway gently) + awesome SFX, visual effects, and tactile animations everywhere.
5. **`emberwild-kingdoms`** (`claude-opus-5-5`, `p1`, `~/dev/emberwild-wt-respect`)
   - Large-scale, type-safe Rust/WASM Kingdom & Civilization Simulation (`core/src/kingdoms.rs`) deeply unified with `core/src/villagers.rs`, `core/src/loregen.rs`, and the Living Story/Chronicle engine per `docs/IDEAS-2026-12-05-kingdoms-story-lore.md` and `docs/DARK-FANTASY-STORY-ARCHITECTURE.md` (preserving the exact classic Minecraft progression spine in parallel — Leif Rydenfalk endorsed Gemini 4 Neon's 4-layer causal story design verbatim) (all 10 Kingdoms improvements + 10 Story/Lore integration mechanisms).
6. **`emberwild-magic-lore`** (`claude-opus-5-5`, `p1`, `~/dev/emberwild-wt-darkfantasy`)
   - Deep live gameplay wiring & follow-ups for `core/src/magic.rs`, `core/src/loregen.rs`, `src/magic/procgen.js`, `src/lore/chronicle.js`, and deep `src/itemprops.js` (`ff35b96` ideas + combat/forging/enchanting UI/ruins/relics/trade integration).
7. **`emberwild-vertical-slabs`** (`claude-opus-5-5`, `p2`, `~/dev/emberwild`)
   - Leif Rydenfalk (2026-12-05, verbatim): `"queue ti add vertical slabs to satisfy and make builders happy"`. Full vertical slabs for all slab materials (wood, stone, brick, deepslate, sandstone, copper, blackstone, etc.) in type-safe Rust/WASM + mesher + collision/raycast + crafting/stonecutter recipes + intuitive face/edge placement snapping (N/S/E/W halves, double-slab merge, AO/lighting & waterlogging parity).
8. **Remaining 1:1 Rust/WASM Conversions & Lane Idea Backlogs**
   - `docs/IDEAS-2026-12-05-fastload.md` (remaining boot/lazy-load/off-thread atlas items)
   - `docs/IDEAS-2026-12-05-macfps.md` + `macfps-2.md` (remaining M1 GPU/draw-call/audio-scan Rust ports)
   - `docs/IDEAS-2026-12-05-lod.md` (remaining LOD Rust/impostor/FarSurface cliff-skirt items)
   - `docs/IDEAS-2026-12-05-rust-1to1-darkfantasy.md` (`routes.rs`, `flora.rs`, `wcache.rs`, `fire.rs`, `ores.rs` + dark atmosphere)
   - `docs/IDEAS-2026-12-05-sky.md` (verified subtle polish without touching beloved sky look)
   - `docs/DARK-FANTASY-IDEAS-2026-12-05.md` (50+ dark fantasy concepts)

## Viral / Best Open-Source Game Polish Bar
Every feature landed from this queue should aim for unmistakable craft, 60 FPS smoothness on M1 Mac, zero loading/LOD glitches (proven by Rust state invariants + Chrome GTX 1060 boot gate), atmospheric audio/visual cohesion, and zero-friction web playability at `https://play.ce-net.com/emberwild/`.
