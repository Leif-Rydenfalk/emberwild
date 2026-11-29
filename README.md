# Emberwild

**You wake in a world whose story already happened.** Ruins, fallen empires, sealed vaults and tablets in a script
nobody speaks are all that is left. Emberwild is a voxel survival sandbox that runs in the browser: classic block-game
mechanics (mining, crafting, smelting, enchanting, farming, villagers, redstone-like circuits, two bosses) with
our own names, art and lore, in a medieval world of quiet magic. There are no quest lists and almost no text. You
find its depth by exploring.

- **An endless old world:** 58 biomes, procedural trees, oceans and sea caves, and castles, towns and cities that grew around
  a keep. Far terrain is drawn out to 16 km.
- **Three realms:** the Overworld, the Ember Realm and the Void Isles, each with its own sky, mobs and structures.
- **Classic balance:** drops, durability, food, smelting and enchanting start at the familiar numbers. The extras (home aura,
  materials, elixirs) are small, bounded and found by noticing them.
- **The world moves with you:** dead colonies revive through trade and help, while dark empires spread. It works in multiplayer too.
- **Built to grow while you play:** mods hot-reload in the running game, saves migrate forward, and inventories are never lost.

## Screenshots

Rendered on a GTX 1060 from the development build (v0.53.59, 2026-11-29), seed 7. Every shot comes from the fixed scene set in `tools/scenes.json` (below), so the same views can be retaken on every renderer version.

**Night and the art reference** (camera, time and moon set to match `docs/art/reference/`):

| | | |
|---|---|---|
| ![A lone watchtower on a jagged peak under a blood moon](docs/img/blood-moon-watchtower.jpg) | ![A watchtower with lit windows on a crag under the aurora and the Milky Way](docs/img/aurora-crag-tower.jpg) | ![A castle among the stony peaks against the sunset](docs/img/stony-peaks-sunset.jpg) |
| Blood moon over a watchtower on a jagged peak (ref 02) | A crag tower under the aurora and the Milky Way (ref 04) | Stony peaks at sunset (ref 03) |
| ![A forest at night under the stars](docs/img/night-forest.jpg) | ![Settlement lights across a valley at night](docs/img/far-lights-night.jpg) | ![A starling murmuration at dusk over the savanna](docs/img/dusk-murmuration.jpg) |
| A forest under the stars | Settlement lights across a valley | A starling murmuration at dusk |

**Overworld biomes:**

| | | |
|---|---|---|
| ![Cherry grove on a mountainside above a lake](docs/img/cherry-grove.jpg) | ![Shadow vale: coloured trees and pink valley floor](docs/img/shadow-vale.jpg) | ![Blighted woods on a coast with sea stacks](docs/img/blighted-woods.jpg) |
| Cherry grove | Shadow vale | Blighted woods on the coast |
| ![Mangrove swamp](docs/img/mangrove-swamp.jpg) | ![A desert fort among acacias](docs/img/desert-oasis.jpg) | ![A valley seen from the snowy peaks](docs/img/snowy-peaks.jpg) |
| Mangrove swamp | Desert fort by an oasis | A valley from the snowy peaks |
| ![Mountain valley in the far view](docs/img/far-valley.jpg) | ![Mossy ruins in a forest clearing](docs/img/forest-ruins.jpg) | ![Pixel-grass meadow](docs/img/meadow-v0.53.48.jpg) |
| Far view over a mountain valley | Mossy ruins in a forest clearing | Pixel-grass meadow |

**Ember Realm and earlier shots:**

| | | |
|---|---|---|
| ![The Ember Realm](docs/img/ember-realm.jpg) | ![Glimmerwood](docs/img/glimmerwood.jpg) | ![Frost spires](docs/img/frost-spires.jpg) |
| ![Sunflower plains by a lake](docs/img/plains.jpg) | ![Jagged peaks](docs/img/peaks.jpg) | ![An old forest on the plateau](docs/img/old-forest.jpg) |

### Scene set (tools/scenes.json, tools/scenes.mjs)

A fixed, reusable set of named scenes for comparing renderer versions (Leif 2026-11-29: "have a template of scenes we can reuse throughout different renderer versions"): seed 7, exact camera (position or target + distance, yaw, pitch), time of day, moon phase, weather, and setup js per scene (spawn mobs, a murmuration or a V of geese, open the inventory or the report panel, a blood moon). Groups: Reference (ref-01..ref-07, recreating `docs/art/reference/01-07`), Overworld biomes, Ember Realm, Void Isles, Structures (castles, settlements, relics), Night, Water, Birds, Creatures, UI.
- `node tools/scenes.mjs [--only a,b] [--group Birds] [--version V] [--against V] [url]` renders the set through `tools/debshot.mjs` in batches of at most 6 shots (a realm-travel shot first in the Ember Realm / Void Isles, a restore shot last that leaves the shared warm page as it was), one batch every 3 minutes, waiting in-page until the near ring has streamed in. Pass `https://play.ce-net.com/emberwild/` to shoot the live build.
- Output: `docs/scenes/<version>/` (JPEG q85, 1600 px) with `manifest.json`, `index.html` (contact sheet by group) and `compare.html` (side by side with the previous version, and the art reference beside each ref scene); `docs/scenes/index.html` lists every version.

### Player screenshots and reports (src/shots.js, server/src/shots.rs)

What players actually see, from their own machine, with the frame data (Leif 2026-11-29: "yes send screenshots, of course; always approve").
- Automatic: one 960 px WebP (JPEG on Safari) per perf sample (every 10 s) and per frame spike over 100 ms (at most once a minute), grabbed right after the draw and encoded asynchronously; Options "Send Screenshots" (on in the dev build) turns them off; automated browsers (debshot) never send them on their own.
- F8: one screenshot. Ctrl+B (or Ctrl+Shift+B), or Report in the pause menu (touch): the Report panel: thumbnail, what's wrong, tags (bug, rendering, performance, sound, gameplay, idea), Send (screenshot + text + tags + settings, last perf sample, recent spikes and console errors, plus the repro dump) or Screenshot only.
- Repro dump (src/shots.js `dump()`, taken in the same task as the reported frame, gzip): seed, world, mode, GEN_VERSION, build, settings version, weather (state, shown amounts, clock), exact pose and camera, GPU string + WebGL limits + extensions, memory (JS heap, renderer.info, block data, pools), every column/section within 3 columns (held / sent / meshed / visible / culled / fading, light slot, pool ranges, stand-ins, overrides), LOD tiles within 384 blocks, a 64^3 block snapshot (RLE) + the player's edits within 4 columns, block entities, mobs and drops near, inventory, effects, systems' saves, the full perf sample, 30 s of frame times, the spike log, the last 200 console lines. Typical size 10-100 KB gzip. Automatic shots carry `ctx` (seed, build, GPU, memory, section summary).
- Server: `POST /api/shot` and `POST /api/report` (meta JSON line + "\n" + image, 600 KB cap for shots, 4 MB for reports, whose meta starts `{"dumpBytes":N` with the dump in the last N bytes -> `<name>.dump.json.gz`; 12 shots / 6 reports a minute per client) store into `saves/shots/` and `saves/reports/` (`YYYY-MM-DD/<HHMMSS-ms>-<ver>-<browser>.webp` + `.json`, `index.jsonl`); `GET /api/shots?n=`, `GET /api/reports?n=`.
- Gallery: https://play.ce-net.com/shots-live/ and https://play.ce-net.com:8443/shots-live/ (newest first, report text on top).
- Builders: `node tools/lastshots.mjs [n]` copies the newest shots to `$TMPDIR/ew-lastshots`; `node tools/lastshots.mjs --reports` lists new reports (text, tags, errors, spikes, and a compact dump summary) and copies them with their dumps to `$TMPDIR/ew-reports`; `node tools/replay-report.mjs <report.json|latest> [--shot]` rebuilds the report on debian (same seed, mode, realm, pose, time, weather, settings, canvas size, the snapshot blocks, edits, inventory, mobs; GEN_VERSION checked) and writes `compare.jpg` (player | replay).

## Look (art direction, 2026-11-29)

Target (Leif): the Minecraft movie's richness and filmic light, pushed toward medieval dark fantasy and a dream: a huge, old,
magical world that feels mysterious, never a flat "computer-generated" block game. The shot to beat is the mossy ruin in a
clearing in golden evening light.

- **Style:** stylised, hand-painted pixel art (crisp 16 px texels, no smoothing), cartoony shapes with moody light.
  Every texture is built from a few deliberate light / dark clusters lit from the top-left, never per-pixel noise.
- **Everything reads as pixels and voxels (Leif 2026-11-29: "all rendering needs to be pixelated and look voxel"):**
  nearest-filtered textures, geometry and particles built from cubes or square texels (1/16 block at the smallest),
  hard-edged square particles, blocky clouds, pixel-snapped light patterns and shadows. The filmic grade, bloom and
  aerial haze sit on top of a crisp voxel image; they never blur it. Smooth round sprites, thin anti-aliased blades,
  soft volumetric puffs and smooth gradients across a near block face are bugs.
- **Palette:** rich saturated greens (moss, emerald, olive) and warm golds / honey browns for the lit world; deep blue-violet
  for shade, night and distance; ember orange and arcane teal / violet are the accents for fire and magic.
- **Value structure:** true blacks in deep shade (never a grey veil, never washed blacks), clean whites only in the sky,
  sun and glints; most of the frame lives in rich midtones. Contrast is a firm S about middle grey; nothing clips.
- **Saturation:** vibrance first (muted colours gain more than vivid ones) on a moderate base saturation, so stone, wood and
  shade gain colour depth while grass and sunsets never go neon. Valuables (ores, gems, gold) stay the most saturated things.
- **Light and shadow colours:** sunlight golden-warm, skylight and shadow cool blue-violet (split tone in the grade);
  golden hour amber-rose; night deep indigo with a cold moon and warm torch pools.
- **Night (Leif 2026-11-29: "lighting things at night ... look very bad because of low contrast and badly saturated colors";
  "the moon must shine bright"):** a per-hour grade (`post.js` `nightG`, eased in through dusk): a bounded S about a low
  pivot lifts moonlit tops and edges out of the dark, a chroma keep (`chromaK`) stops AgX greying saturated light (torch
  pools stay rich amber, not orange-grey), more vibrance, blue-violet shade and coloured (never neutral) blacks. A clear full
  moon is a crisp silver key (`keyRad` 0.32 x phase x elevation x cloud) about 2.5-3 stops over its shade and the eye opens
  a little more (exposure cap 1.5 vs 1.1); new moon under overcast stays near black, torches the only light.
- **The moon (Leif: "smaller ... a fantasy moon", then "keep the colours simple like the real moon, just dark spots and
  bigger dark spots ... just don't make it look like our moon"):** ~7 degrees high (MOON.size 37 at 300, larger near the
  horizon), crisp 40 px pixel art in real-moon greys: a pale grey-white disc, a few big dark grey seas and smaller dark
  crater spots in our own layout, phases with a crisp terminator, bright but with its seas readable (MOON.bright 0.95: brighter washed the disc to a cream blob), a soft blooming corona
  (the sky's own Mie glow cut to a third: it hid the disc), neutral high, a little amber low, blood-red over cursed ground
  (dread). Night sky violet-blue with a violet horizon mist (MOODS nightTop / nightHor, art reference 04 / 05).
- **Aurora (Leif: "shifting too rapidly and flickering"):** slow continuous curtains (~8x slower), smooth rays, a folding hem,
  brightness breathing over tens of seconds; no per-frame random terms.
- **Atmosphere:** aerial perspective cools and lightens toward blue / violet with distance; dusk fills the air with golden
  haze; mist in valleys at dawn; highlights bloom softly (dreamlike glow, never smeared).
- **Biomes** grade around this: deserts and badlands hot and bright, jungles humid and lush, taiga and snow cold and crisp,
  swamps murky green but still coloured, dark forest deep and cool.

- **Masonry, wood and ground (Leif 2026-11-29: "cobblestone and brick textures must look a lot more rugged ... darker and
  more damaged; basically all textures"; "the wood texture and look is bad"; bark "make it procedural ... not similar
  patterns"):** cobble, every brick family, roof slates and clay tiles come from one engine (`src/rugged.js` `masonry`,
  materials in `src/rugged_set.js`): an irregular stone mask (joints that wander, split and merge per variant; courses and
  the edge brick fixed per material so walls line up), cut by broken corners, nibbled arrises, spalls and the odd missing
  brick, then lit from that mask (rim light top-left, cast shadow into deep mortar) and weathered: cracks with a lit lip,
  pits, lichen, moss out of the joints, salt bloom, soot streaks, grime. Every masonry, log side and plank tile has 8
  variants (the last two the rare battered ones); unlisted `*_bricks` / `*_tiles` derive their palette from their old
  painter. Stone, dirt, sand, gravel and the deep stones are their old painters aged (`age`: darker S, cooler shadows,
  grime, cracks). Bark (`barkKit` in `src/flora/paint.js`, 2026-11-29: Leif "10x better with natural procedural generation") is
  procedural per real bark type, every variant another seamless tile: furrowed oak / maple / linden (corky ridges, wandering
  fissures that fork into long diamonds), plated pine / larch (stretched plates, black fissures, flaking lit rims, shed
  plates of warm inner bark), scaly spruce / fir (shingled scales), smooth beech / cherry (mottling, ring wrinkles,
  lenticels) and chalky birch / aspen (lenticel dashes, papery curls, black diamonds or eyes); no knot eyes, muted lichen; the chunk shader keys a bark side's variant, a texel shift and a per-tree colour drift by
  trunk column and face (tileInfo kind bit 64), never by height, so the grain runs unbroken up a trunk. Planks and log
  tops are the shared wood kit (`woodPlanks`: deep seams, lit arris, per-board tone, grain runs, end joints, nail heads,
  knots, splits; `woodRings`). Atlas: 32 x 128 tiles.

Where it lives: grade `src/post.js` (`LOOKS.cinematic`, `BIOME_GRADE`; AgX tonemap `TONE_GLSL` in `src/sky.js`), sky / haze
colours `MOODS` in `src/sky.js`, tile art `src/textures.js` (stone: `stoneP`; leaves: `leafKit` clumps) and
`src/flora/paint.js` (bark: `barkPlates`, shared by every wood family), the old reel `src/oldfilm.js` + the grade's `film` uniform.

- **Textures (Leif: "like Minecraft but more realistic; our own art"):** classic 16x16 readability and silhouettes, with richer
  material realism inside the grid: more tonal steps, wood grain, pores and chips in stone, moss in clumps, mortar depth,
  metal sheen; one light direction (top-left); our own designs, never copies.
- **Water, ice, snow, see-through blocks (Leif 2026-11-29: "the water and snow need to be upgraded completely with
  reflections"; "snow and ice look like shit"; "too many materials which are supposed to be transparent are opaque"):**
  water reads its wave field at the 1/16 texel centre (ripples, glints, foam and mirror break into texels) and, with
  reflections on, mirrors shores, trees and houses as voxels: the reflected ray is marched per pixel through the voxel
  volume (`traceReflN` in `src/world.js`; main.js keeps the volume filled while reflections are on, `voxOn`), sky beyond.
  Screen copy (Leif 2026-11-29: "water reflection and a lot better texture and transparency"): before the first water
  draw of a frame `World.grabScene` blits the composer target's colour + depth (MSAA resolve) into `world.copy`; the water
  shader (WATERONLY) then refracts the real floor through each texel's wave normal, absorbs along the real path length
  (Beer-Lambert: 1 block clear, 5 teal, 15 navy), rings anything that meets the surface with breathing foam texels,
  and mirrors what is on screen by screen-space reflection (`ssrTrace`, 20 steps + 4 bisection, 10 on phones) with the
  voxel ray for what is off screen, then the sky as the camera sees it (`screenSky`: clouds, sun, moon) and the baked
  dome (`skyProbe`, sky.js skyRT) beyond. Crest texels catch the sky (two-tone pixel water) and sun-path texels sparkle.
  Under water, other targets and `?ssr=0` keep the old alpha blend.
  Water always reads (Leif 2026-11-29: "water is still not visible at all"): at least 45 % water colour at the surface
  (copy path `wT x 0.55`, blend path alpha >= 0.5); the body colour is the LOD sea's (`colOf`) from the real depth, the
  pixel water tile up close; texel detail (crests, sparkles, foam, snapped waves and depth) fades out by ~60-120 blocks
  so far water never aliases. The surface ring (`src/lod/farmesh.js`) meshes the real water surface at every level
  (rivers narrower than an LOD cell used to vanish there); the LOD water hides under the ring. Gate: `test/water.test.mjs`.
  Glass (anim 8) and clear ice (anim 9, set in `registerBlock`) get a Fresnel sky / voxel mirror and a texel-faceted sun
  glint; ice deepens to blue at grazing views and its cracks twinkle; packed / blue ice (tileInfo kind bit 128) the same
  sheen on an opaque body. Snow tiles (tileInfo flag 128) are crisp near-white with cool blue shade, wrap light and pixel
  sparkle in every biome; in cold biomes (worker `tintGrid` alpha = cold share) snow settles texel by texel on leaves,
  roofs and every open top, with a ragged rim on crown sides. Stained glass panes blend (trans buffer, all three
  meshers). `test/transparency.test.mjs` meshes every see-through block and checks its buffer and tile alpha.
- **Old reel (Leif: "an old effect on every screen, UI and the main game" ... "discreet, composed well"):** one click-through
  overlay above game and UI: barely visible fine grain (12 steps a second, compositor only) and a gentle vignette; in the
  grade pass a warm-red halation round bloomed highlights, a hair of chromatic fringe at the extreme edges only, and a
  faint teal-shadow / sepia-highlight bias. Felt, not noticed; no scratches. Options "Old Film" 0..100 % (0 = off), default 50 %.

## Quick start

Requirements: **Node 24** (npm), a WebGL2 browser. **Rust** (stable, with the `wasm32-unknown-unknown` target) is only
needed for the static server and the wasm core. A built `src/core/pkg/core_bg.wasm` is checked in.

```sh
npm install                  # esbuild (the only dependency)
npm run dev                  # http://localhost:8766/ from the source, live reload on save
npm test                     # fast suite (~25 s); npm run test:slow for sweeps and soaks
npm run smoke                # the whole boot in node: registries, atlas, worker first ring (<20 s)
npm run build                # bundle into dist/ (hashed shared chunks, gzip copies)
V=v1.0 npm run publish       # smoke + changed tests + build into _iter/v1.0, then switch emberwild/ to it

cd server && cargo build --release            # static server: keep-alive, gzip, ETag/304, /api/metrics, /api/errors
./server/target/release/emberwild-serve 0.0.0.0:8765 .   # then open http://localhost:8765/emberwild/
npm run build:core           # rebuild the wasm core (core/, Rust) into src/core/pkg
node server-mp/main.js       # optional multiplayer server (see server-mp/)
```

URL options: `?autoplay&seed=42` jumps straight into a world, `?debug` shows the overlay, `?noadapt` turns off adaptive quality.

## Project layout

| path | what |
|---|---|
| `src/` | the game: `main.js` (loop, input, interaction), `world.js` + `worker.js` (streaming, light, meshing), `worldgen.js` + `terrain/`, `structgen/` (structures), `textures.js` (procedural pixel art), `entities.js` + `mobs/`, `villagers/`, `empires/`, `systems/`, `ui.js`, `audio/` |
| `core/` | Rust kernels (light flood fill, section mesher, noise) compiled to `src/core/pkg/core_bg.wasm` |
| `server/` | `emberwild-serve` (Rust static server and player metrics), `dev.mjs` (live-reload dev server), `build.mjs` (bundle) |
| `server-mp/` | authoritative multiplayer server (node, WebSocket) |
| `mods/` | mods (see [docs/MODDING.md](docs/MODDING.md)); `"mods"` in index.json stays a plain list of file names, new entries go under `"entries"` |
| `assets/` | recorded CC0 sounds, a few CC-BY-SA texture tiles (licences inside) |
| `test/` | `*.test.mjs` fast suite, `*.slow.mjs` sweeps, `smoke.mjs`, `run.mjs` |
| `bench/` | perf tools: `optimize.mjs` and `health.mjs` (player metrics), `summary.mjs` (history), core benches |
| `vendor/` | three.js r170 (MIT), its post-processing passes, fonts (OFL) |

Credits and licences: [CREDITS.md](CREDITS.md).

## Status

2026-11-27: the shipped build is **v0.19.3**. `emberwild/` is a symlink to `_iter/<version>/`, and `V=... npm run publish` switches it only after the checks pass. Open games see a small update glyph and step over when the player chooses. Feature coverage is tracked in [Features (status)](#features-status). The older plan for v0.3 is kept under [Roadmap (v0.3)](#roadmap-v03).

This README is the single source for features, plan and architecture. Update it in place and do not add parallel plan files. [docs/MODDING.md](docs/MODDING.md) is the modder's reference.

## Main-thread budget (performance owner, 2026-11-29)

Every system outside rendering costs under 1-2 ms of a frame on an M1, and nothing grows with the session. Big or cold work goes to a worker or is sliced against a deadline; caches have caps. Tests: `test/budget.test.mjs`, `test/sitescan.test.mjs`.
- **Structure-site scans** (`src/sitescan.js`, `src/sitesworker.js`): the far calls (6 km box), the callers (1.2 km) and the empires' occupied castles (5 km) ask the sites worker, which has its own WorldGen for the seed and returns plain records. Without a worker (node), the box is walked in 128-block sub-tiles within 1.5 ms per tick. A cold 1500-block `gen.st.near` tile used to take 0.5-2.6 s of one frame (`tick:audio.far+caves`), and it filled the main thread's site cache.
- **Callers' choir loops** are rendered in the synth worker (`kind: 'choir'`, about 300 ms each). The idle-step generator is only the fallback. The cache holds 3 loops.
- **world_sim**: an hour is split into civ slices of 250 settlements, then daughters and caravans, then the war, then the rest, one phase per tick, in the same order as before. A catch-up after a stall runs one phase per tick too. It used to run six whole hours in one tick (40-220 ms).
- **parity_support settle pass**: processes one row at a time against a 1.5 ms deadline and resumes mid-section. Its queue is read by index, with no `shift()`.
- **Saving**: `Save.saveChunks` writes only the edit sections whose content signature changed since the last save that landed. It used to rewrite every edited section every 30 s.
- **Perf names**: `tick:other` is now split into `main.frozen`, `main.warmup`, `main.arrive`, `main.title`, `main.voidHold` and `main.music`. Audio is split into `audio.far`, `audio.callers` and `audio.caves`, and ambience into `audio.amb.*`.
- **Memory watch** (`src/memwatch.js`): every report's `ctx.census` lists the size of each queue, cache and map that grows with a session, and `ctx.heapHist` gives the heap every 30 s.
- **Acoustics in a worker, in Rust** (round 2; Leif: "how can that ever freeze? It should be cached and very fast, in Rust ... in parallel"). `core/src/acoustics.rs` (in `core_bg.wasm`, the module the chunk workers already use) holds the audio's ray tracing: the room probe (reverb, room size), the 48 cave rays, the air flood, cave mouths, portals and wind shelter, and the occlusion of every positioned sound. The far rays of the echoes (`src/audio/echorays.js`) run in the same worker, past its window over the generator's heightmap.
  - `src/audio/acousticsworker.js` keeps a window of 9 x 7 x 9 sections round the listener (block ids and the renderer's light; 1-7 MB, never a world copy). `src/audio/acousticsbridge.js` on the main thread sends a section when it lands or is replaced, an edit as one cell (`world.blockListeners`), and drops what leaves the window. It caches one scene per listener cell and one path per source cell and head cell, and refreshes the current cell every 2 s.
  - Edits and new sections within 56 blocks invalidate the cached scenes. The audio reads the cache; without a worker (node, a failed worker) it traces on the main thread as before.
  - Same sounds: `test/acoustics.test.mjs` checks every kernel against its JS twin on one world (rooms, caves, glass, leaves, a door, water, lava, a cave mouth) at about 50 spots.
  - Measured on debian (Chrome, GTX 1060, a loaded 4-core box), per call on the main thread, old path vs worker path:

    | Step | Old path, avg / max | Worker path, avg / max |
    |---|---|---|
    | Reverb probe + far rays | 11.2 / 24.5 ms | 0.11 / 0.8 ms |
    | Caves | 0.63 / 11.7 ms | 0.02 / 1.3 ms |
    | Sound paths | up to 2.3 ms | 0 ms |

    A whole scene takes 0.1-1.8 ms in the worker. The bridge costs 0.3-0.9 ms a tick, with rare peaks of 5-16 ms (GC on the loaded box).
- **Shared tick budget** (`src/budget.js`, `game.budget`): every system and main step is timed each tick.
  - Sliced systems take `budget.deadline(cap)`: their own cap, but never past what is left of the systems' 2 ms (at least 0.25 ms). These are parity_support's settle pass, parity_populate (one chunk a tick, a second only within budget), parity_markers and villagers (the hourly work and offline catch-ups of far settlements: one of each per tick, the rest within budget).
  - `budget.add(name, fn)` queues deferrable work into what is left of the tick.
  - Every report carries `ctx.budget`: per system the average and maximum ms, the tick of the maximum and the ticks over budget. Aura's steps report as `aura.<step>`.
- **Aura charge step**: it reads the field through the budgeted `soft()` path (at most 3 cold cells a round), so 81 cold field cells no longer land in one tick (a 75 ms aura spike in the probe).
- **world_sim snapshot** (`src/save.js` SPLIT): the ~450 KB realm snapshot lives in its own IndexedDB record (`<world>#sys#world_sim`). It is written only when the realm hands back a new snapshot (every 2 min), not structured-cloned with the meta every 30 s. `listWorlds` puts it back, and old saves load as before.
- **Publish swap**: a release's index.html names its own folder for every asset (`tools/pinpaths.mjs` in `npm run iter`: `dist/...` -> `/_iter/<V>/dist/...`). Chunks, workers and `pkg/*.wasm` follow `main.js`'s URL, so a page that loads while the `/emberwild/` symlink moves keeps its own files. `npm run prune` keeps six old builds served. Shot bundles keep relative paths.
- **Open** (round 2):
  - Startup spikes remain in the probe's budget report: audio 392 ms in its first tick (audio start), villagers 145 ms and world_sim 98 ms in the first ticks after load. aura.life is 2 ms on average with a 16 ms max, and main.randomTicks is 1.3 ms on average with a 35 ms max.
  - The amb.beds spike was not reproduced in the probe (25 ms worst audio tick after start).
  - Heap on Leif's M1 (v0.53.69): 298 -> 1003 MB in 17 minutes. The census counts stay flat except world.pinned (4.5k -> 5k sections) and world.modified (`ctx.census.pinnedMB` and `modifiedCells` now give their bytes).

## Rendering status (RENDERING-STATUS, one owner; updated in place)

One rendering owner at a time (Leif 2026-11-29). The rules: never lower looks, post-processing, LOD or 1:1 detail for frame rate. Remove only wasted work, and prove each optimisation with A/B shots at the same pose.

**Fixed (in the tree, 2026-11-29):**

- **Water on Apple GPUs.** The water shader variant used more than 16 texture units, so it failed to compile on the M1 and water was invisible. Every chunk, ring and structure variant now uses 16 or fewer: water uses 14, the others 15. Water no longer declares samplers it never reads; it keeps the baked-sky reflection.
- **Shader checks.** `tools/glcheck.mjs` counts samplers per variant: more than 16 fails, more than 14 warns.
- **Shader error reports** now name the variant's #defines.
- **Quality ladder.** It has a single level, so nothing visible ever steps down. The 1:1 ring is no longer narrowed by projected size.
- **LOD terrain.**
  - Tiles fully under the shown 1:1 ring are no longer drawn. Like tiles under chunks, the vertex shader only collapsed them.
  - Tiles wholly beyond the smooth distance (321 blocks) are drawn on a geometry without the inner sides, which have zero area there. At one pose this took LOD triangles from 1.37 M to 0.65 M.
- **Structure markers.** Carts, pens and guards are now planned in the worker, so the main thread never builds a castle plan (up to 1.8 s in one tick before).
- **skyExposed** no longer allocates.
- **Leaf-field twig strips** also find logs in neighbouring chunks, and are drawn only along cells that are leaf or log. No strip floats or crosses open air.
- **Leaf faces inside chunks.** In columns the particle leaf field draws, the chunk shader used to discard every pixel of the leaf faces. The worker now puts leaf faces first in each section, and the draw ranges skip them. At a forest pose that was 78% of the cutout quads. A/B: the same image.
- **Water turns to air while swimming (fixed).** A head or body in a seagrass, kelp or waterlogged cell counted as air, so swimming and the under-water view switched off. The test is in test/parity.test.mjs.
- **GPU memory.** On desktop the canvas has no MSAA and no depth buffer: the frame is drawn in the composer's MSAA targets, and only the grade's full-screen pass reaches the canvas.
- **Lost GPU context.** Drawing stops and the world is saved; when the browser restores the context, the game restarts from the save.

**Round 2 (in the tree, 2026-11-29 evening):**

- **GPU memory: one composer target.** Only one of the composer's two full-size 4x MSAA half-float targets was ever needed: the scene draws into it, the glow reads it, the grade draws to the canvas. The second target only alternated with the first because of a pointless swap after the grade. It is now a 1 x 1 stand-in, which saves about 55 MB at Leif's 1440 x 778 buffer (pixel ratio 1, the browser scales it to his retina) for the same image. Leif's M1 broke in the near world at about 1.2-1.4 GB of GPU buffers (flat colours, white noise, black shards: buffers that failed to allocate). The far ring alone still holds 500-700 MB there.
- **Far ring vertices are compact again.** The LOD worker calls farmesh.js `packPart` (Int16 positions, half-float uvs) before transferring a mesh: about 22 bytes a vertex instead of about 31, roughly 30 % less of the ring's 500-700 MB. The call was lost when lodworker.js was overwritten with an older copy in v0.53.54; fardraw.js already handled the format.
- **Chunk workers on a loaded machine.** On Leif's M1, jobs took 1-36 s and 4 workers were replaced in 5 minutes. A job now expires after 45 s while its worker is quiet, or 2 minutes while it still talks (was 20 s). A worker is replaced only after 90 s of silence (was 30 s). Before, expired jobs were asked again on top of queues that were already late, and replacements threw away busy workers' work and caches.
- **Light contrast** (Leif: "more contrast between light; light must have a greater effect", then "even more light and dark contrast and saturation and popping colours"). The changes are in the light terms:
  - Sun and sky: the sun is stronger (2.2 -> 2.6) and the sky fill in shade weaker (x 0.62). A sunlit face now sits about 3 stops over its shaded side; it was about 2. The exposure meters both, so sunlit ground keeps its brightness.
  - Interiors: sky visibility uses the fourth power (it was the cube), so rooms lit only by their door read dark.
  - Torches: brighter and a little warmer (2.2 -> 3.0); the hue still comes from light.js. A torch near the eye now pulls the exposure down about half as much, so its pool stays brighter than the dark around it.
  - Night: the moon's fill is lower (0.3 -> 0.2) and its key higher (0.32 -> 0.42). The eye opens less at night: 1.1 at full moon, 0.8 moonless (was 1.5 / 1.1).
  - Caves: the eye opens at most to 0.62 (was 0.9).
  - Grade: contrast 1.24 -> 1.34 and vibrance 0.85 -> 1.2. Saturation is eased on skin and wood oranges, so the arm and planks do not turn orange.
- **Pixel-art far terrain** (Leif: triangle terrain "IF we apply a heavy pixelation filter to make it look like distant pixel art + proper lighting"). The LOD tile shader shades on a world-space texel grid on the facet plane, with power-of-two cells of about 2 screen pixels. Colour, normal, smooth blend, valley darkening and fog are taken at each cell's centre (the varyings are extrapolated along their screen derivatives), so every cell is one flat colour. On top of that:
  - a per-texel value jitter;
  - light in half-stop bands, with a 4x4 ordered dither anchored to the world;
  - valleys and hollows darkened by up to 38 % (each corner is compared with the ring of cells around it).
- **Pixel-art sky and clouds** (Leif: "apply a pixelation effect on the clouds and stuff"). The sky dome is shaded on a grid anchored to the sky direction: about 220 cells over the screen height, with square azimuth cells and a whole number per row, so nothing crawls while turning. Each cell takes the sky, the sun and the cloud target at its centre direction. Sky light comes in quarter-stop bands, cloud cover in 6 steps and cloud light in third-stop bands, all with an ordered dither keyed to the cell.
- **No graphics settings** (Leif: "no graphic settings; it must be set automatically for me"):
  - Options has no graphics control left: no resolution, render distance, brightness, vibrance, film, bloom, frame cap, clouds, tier, far view, fog, volumetric light, grass, leaves, shadows, AO, reflections, vignette, particles or night.
  - Every graphics value (settings_baseline.js `GRAPHICS_KEYS`) is set from the device class on every load: desktop gets the full look, phones the same look from their device profile (mobile.js, applied on every load).
  - SETTINGS_V 9 rebuilt every save once. Controls, audio, FOV, interface and accessibility settings are kept.
- **Sealed caves.** The visibility flood follows straight lines of sight: from the camera's section it only steps away from it along each axis. Turning still never changes what is hidden, and a cave reached only down a shaft further off is no longer drawn under the camera (test/cull.test.mjs).
- **Leaves behind leaves** (Leif: "don't render the leaves behind the leaves you see"). In the leaf field:
  - a closed leaf block more than 12 blocks away keeps only its dark core;
  - a block whose open faces all look away from the camera keeps only its core beyond 6 blocks (with a 1.5-block margin past each face plane, so edge-on silhouettes keep their leaves).
- **Water at grazing angles** (it read as a pale white mirror). The Fresnel reflection tops out at about 0.72 on calm water and 0.58 on rough water, and the mirrored horizon comes back up to 18 % deeper at low angles.
- **Tick spikes:**
  - The far calls (audio/far.js) scan their 6 km structure box a sixteenth per tick; the whole box in one tick was a 221 ms spike on Leif's M1.
  - Drops lying still on the ground move one tick in ten; piles of drops cost up to 107 ms a tick.
  - The settling pass over freshly loaded sections (systems/parity/support.js) handles 4 rows at a time and resumes on the next tick. A whole section full of unsupported blocks to pop was a 133 ms tick.
- **Horizon occlusion** (src/lod/horizon.js, test/horizon.test.mjs). LOD worker 0 builds a table of the ground's horizon around the eye from the generator's exact heights: 512 azimuth bins x 91 distances to 2.4 km, each 8-block cell taken at its lowest corner minus 3 blocks. It takes about 140 ms of that worker, at most twice a second, and only after the eye has moved 3 blocks. Ring patches, 1:1 far sites and LOD tiles whose whole box lies under it are not drawn.
  - The test is conservative for any eye within 6 blocks of where the table was made, and the brute-force sight-line test checks that. Beyond that radius nothing is hidden until the next table lands.
  - It is never used with the eye under the ground. A tunnel or arch right through a ridge could show a sliver of what the ridge hides.
  - `?horizon=0` turns it off.
- **Sealed caves draw nothing far.** When the visibility flood reaches neither the top nor the sides of the loaded box, the eye is in a sealed cave or room. The LOD pass is then skipped entirely: terrain, ring, far castles. Leif, in a cave: "how is this basically empty and laggy?" at 4.6 M triangles and 10 fps. Any opening counts as open (test/cull.test.mjs).
- **Bloom: subtle HDR** (Leif: "bloom looks bad; make it HDR and less noticeable"). Only light more than 2.2x white after exposure glows (was 1.0), at 0.35 strength (was 0.5). The tight levels that put a halo on every lit edge weigh 0.22 / 0.38 (was 0.7 / 0.65), and the wide soft ones carry the glow.
- **Draw order.** Opaque meshes are already drawn front to back within each material: three sorts by material, then by the depth of the bounding-sphere centre, and the ring and region pools share a few materials.

**Round 3 (in the tree, 2026-11-29 night; Leif: "instead of normal anti-aliasing we can simply render noisy details and features and terrain as pixel art like the sky"):**

- **The far view is a half-resolution pixel-art pass.** LOD terrain, the 1:1 ring, far castles and far lights draw in their own scene into a target at half the canvas, with no MSAA. That target is composited over the sky with nearest upscaling: each far pixel is a crisp 2 x 2 block, and the far view costs a quarter of the fragments. The near voxel world draws over it at full resolution. The depth clear between the two passes, a mid-pass flush on tile GPUs, is gone. `?farpx=1` draws the far pass at full resolution (lod.js renderFar).
- **No MSAA.** The scene target is single-sampled: pixel art is the anti-aliasing. This frees 4 samples a pixel, the resolve and the MSAA blit in the water's screen copy.
- **No giant blocks.**
  - The LOD terrain is always the smooth surface, shaded as pixel art; it used to draw cubes of 2-16-block cells out to 320 blocks.
  - The surface ring ends where real blocks 1:1 end (cr + 208). The band of 2-block cells beyond it is gone; the pixel-art LOD terrain carries on from there.
  - The LOD tree boxes are gone. Forests beyond the ring are one canopy layer at every cell size until real-size pixel-art impostors replace them. LOD cache version 7.
- **No flat plane under floating castles.** Placeholder ground (a root square whose tile has not arrived) is drawn as pure haze instead of a flat land-coloured plane at sea level.
- **lodworker.js audit.** In v0.53.54 the Distant Horizons section system (secgen / secmesh, about 900 lines over lod.js and lodworker.js) was swapped wholesale for the older heightfield tiles. The lost `packPart` call is restored. The DH sections are not: they draw coarse voxel boxes, which is exactly the "huge version of the same block" Leif now rejects. Real-size pixel-art impostors take their place in the plan.

**Round 4 (in the tree, 2026-11-29 late; Leif: "the pixelation system is a stylized version of anti-aliasing: render many pixels as one pixel, simulating bigger anti-aliasing, with faster rendering, better look and more detail"):** every big pixel is now the average of the detail under it, paid once or spread over frames, never one point sample that shimmers.

- **Impostors of far castles, towers and villages** (src/lod/impostors.js). A site farther than 420 blocks (back to geometry inside 380) is no longer drawn as geometry every frame. Its real mesh, with the chunk material, real lighting and textures, is rendered once from the eye in the eye's exact perspective at 2 x 2 samples per screen pixel (the image filter then averages 2 x 2 of those: 4 x 4 real samples per big pixel). A resolve averages the covered samples of each pixel, keeps a pixel when at least half of its samples are covered, and stores the nearest depth. The sprite is a quad through the site's centre facing the bake eye, and every texel writes its real depth (gl_FragDepth along its ray), so hills in front of a castle and behind it occlude it as the geometry would.
  - It is rendered again only when the eye has moved enough to shift some part of the site by 0.75 far pixels, the light changed (sun, sky, fog, weather), a new mesh arrived, or the canvas was resized; anyway every 30 s. Turning the camera never re-renders. A bake costs the site's triangles once, at most about 120 k triangles a frame, spread over frames.
  - Water parts stay geometry. Sites carry their real height range now (the plan box was 0-400), which also tightens their culling spheres. `?imp=0` turns impostors off.
  - A/B at the same pose (debian, a 284 k-quad castle at about 330 blocks with the threshold lowered to show it): the same silhouette, colours and occlusion as the geometry, with less speckle. Shots: scratchpad imp4 (castle-ab, moved-ab, dusk-ab).
- **Far trees as sprites of their real models** (src/lod/treesprites.js in the LOD worker, src/lod/fartrees.js). Every tree of a near LOD tile (cells of 2-4 blocks, from the end of the surface ring out to about 770 blocks) stands at its true place and size: flora treesIn with the real voxel model the chunk stamps, drawn from the side into a 64 x 64 sprite (one texel per block: front-most block colour, top colour where open above, darker toward the back of the crown). There is one sprite per look (leaves, log, conifer or broadleaf, height in 4-block and reach in 3-block steps), in a 768-layer texture array with mipmaps (prefiltered: a tree a few pixels tall is the average of its blocks), camera-facing, lit and fogged like the LOD terrain, and hidden where chunks or the ring show the real tree. Those tiles draw no canopy layer; coarser tiles keep it. Tree work runs one 64 x 64 block per worker turn (treesIn can take seconds on a fresh tile). LOD cache version 8. `?fartrees=0` turns them off.
- **The far view is pixelated as an image** (src/lod/fartaa.js; Leif 201520: "render the triangles normally, then slap a pixelation filter on the actual already-drawn image, not pixelate the texture"). The far pass covers LOD terrain, the surface ring, far castles (impostors), far trees and far lights. It is drawn at full resolution, then each 2 x 2 block of the real rendered pixels is averaged (an area filter: the anti-aliasing; colour premultiplied by coverage, so silhouette edges blend over the sky). It is upscaled nearest as crisp blocks: 2 x 2 screen pixels, and 4 x 4 beyond 700 blocks (decided per 4 x 4 block from the depth, so the farther, the more pixelated).
  - A temporal pass stabilises it. Each frame the grid is shifted by a sub-pixel Halton offset; last frame's result is reprojected by depth, clamped to the current 3 x 3 neighbourhood and blended at 1/8, so each big pixel converges to the mean of what is under it.
  - The history restarts after a frame gap over 250 ms (menus, tab switches) and when the far pass is hidden.
  - A/B (debian): far slopes and tree edges lose their speckle and dither noise. `?fartaa=0` turns the temporal pass off; the area filter always runs.

- **Prefiltered block textures** (world.js atlasPx): built, then switched off by default after Leif's clarification (pixelation is a filter on the rendered image, not on textures). `?pxavg=1` shows it for A/B. The atlas keeps its mipmaps; the chunk shader reads level 0 explicitly.
- **The hand and held item as pixel art** (src/handpx.js). They draw into their own half-resolution target and are composited over the scene with nearest upscaling, before the glow and the grade. `?handpx=0` turns it off.
- **A held apple no longer glows in the dark.** The hand's light floor is 0.08 (was 0.35) over exposure.
- **Snow glints** (Leif: "so noisy ... should be stable", "this glimmer effect is just weird"). They have no time term any more, so a glint holds still while you stand and moves with you as you walk. They show only by day, only within about 32 blocks, and are softer.
- **The moon** is pixelated on a 12-cell grid (was 40) with a hard edge (Leif: "should be more pixelated", "needs fewer pixels").
- **Night** (Leif: "why is the mountain black"; gap list: moonlit rims, blue / violet fill). Open ground in the chunk shader, the LOD terrain and the far trees gets a blue-violet sky fill at night, and a moonlit rim on edges seen side-on. Caves stay dark (it scales with sky visibility).
- **Far lights.** The far light points are 1.5 x brighter. The coarse structure boxes light far fewer window cells (Leif: "what are these light blocks, they just look bad"); the light points carry the rest.
- **Below the world floor** (y < -1025, The Deep), the LOD pass and the sky dome are hidden.
- **Foliage colour.** Plains, meadow, forest and birch tints are deeper greens, and the extra biome push is 1.05 (was 1.15). The grade gives foliage greens 20 % less saturation, mirrored in post.js's CPU copy.
- **Unloaded cells never block movement** (physics.js; Leif: "why can't I fly into it; loading must never stop me moving"). A cell whose section has not streamed in is air above the generator's ground, and rock below it (it used to be rock everywhere).

**Round 5 (in the tree, 2026-11-29 ~21:15; Leif ~20:45: "all LOD stuff and mountains should be rendered with a similar or the same pixel-art filter effect as the sky is. And the water too. And particles. It makes it look like vibrant visuals"):**

- **One shared pixel-art filter** (post.js `pxArt`, in the grade pass, no extra pass). It works on the already rendered image, never on textures. The scene target's alpha is the mask: 1 = crisp, 0 = pixel art.
  - Crisp (alpha 1): opaque and cutout chunk faces (world.js now writes alpha 1 there instead of the texel alpha), grass, leaves, entities, the hand (handpx.js), the sky (it keeps its own grid).
  - Pixel art: the far view's composite (lod.js farQuad), the water (world.js `mats.water`), particles (particles.js writes alpha 0) and rain (rain.js). Each multiplies the mask by (1 - its coverage) through a separate alpha blend, so colours blend exactly as before.
  - Each masked pixel takes the average of the masked real pixels of its 2 x 2 block (an area filter, which is the anti-aliasing), then gets the sky's character: light in quarter-stop bands of the exposed image, a 4 x 4 ordered dither keyed to the big pixel, and 10 % more colour. The far view arrives already averaged and temporally stable (lod/fartaa.js, 4 x 4 beyond 700 blocks).
  - `?pxpost=0` turns it off.
  - A/B (debian, same pose): the far mountains have smooth shading with sky-like bands and dither instead of grid speckle, and the water is posterised 2 x 2 pixel art. Shots: scratchpad r4/px2 (castle1k-a/-b, river-a/-b), zooms r4/zoom-castle.png and r4/zoom-river.png.
- **The LOD terrain renders normally.** The world-space texel grid and half-stop light bands in the LOD shader made a second, world-anchored pixel grid that beat against the image filter's screen grid, which showed as speckle and crawl. They are now off; `?lodpx=1` brings them back for A/B (uniform `lodGrid`).
- **The sky without the circular pattern** (Leif 201805: "I like the pixelation but not the distortion", "spherical looking and circular pattern"). The dome's cells used to be elevation rows x azimuth cells, which drew rings round the zenith. They are now an equi-angular cube map anchored to the world. On a cube face every grid line is a great circle, so it shows as a straight line on screen, and the cells are equal in angle, with an even number per face so they meet at the edges. The same bands, dither, colours and cloud steps. Shots: r4/px3 (sky-up40, sky-up80).
- **Far ground colours averaged as light** (lod/blockcolors.js). Block colours for the far view were the average of the texture's sRGB values, which is darker and more saturated than the same texture averaged as light, and the near view's distant texels are now averaged as light by the image filter. LOD cache version 9 (lodworker.js) rebuilds cached tiles.
- **Render tests** brought in line with the one look: framecap (the ladder is one full-quality level; the controller is tested on a test ladder), lifecycle (columns next to the player are shown at once, so the dither-in is judged on a column away from it), plantmodels (no 3D plant models in the one look; the builder is tested with an explicit radius). worldring and cubic pass here; they had failed under load.
- **The Deep streams no surface band.** More than 12 sections (192 blocks) below a column's surface band, world.js no longer asks for that band. From down there it cannot be seen, and 3000 blocks down every column still queued its surface sections ahead of the deep ones around the player. The sky-exposure test already treats space below an unloaded band as closed, so no daylight reaches deep sections.

**Round 6 (in the tree, 2026-11-29 21:25-22:40; Leif's M1 on v0.53.67: 6.7-8.2 M triangles at 0.3-1.8 fps; "pixel art version is bad ... sometimes sharp and sometimes not ... blurry"; "why is it wobbling"; "never have the 'shaping the world' popup"):**

- **Where the triangles were.** The 1:1 surface ring (lod/farsurf.js) held 4-5.4 M quads (`lod.surf.quads` in Leif's rows), 70-80 % of what his M1 drew. Rounds 3-4 did not multiply anything: the ring was 2-4.4 M quads from v0.53.58 on, and v0.53.65's low numbers came from a session that never loaded. Beyond the chunks one block covers under 3 screen pixels (556 / d at 778 px and 70 degrees), which is less than one big pixel of the far view. The 1:1 ring is now only the 48-block hand-over band (R1 208 -> 48; `?surf1=N` for A/B). Past it, the far tree sprites of the real tree models, the LOD terrain (block colours averaged as light) and the castle impostors carry the view.
- **Crisp pixel art in the far view** (lod.js renderFar, lod/fartaa.js COMPOSE_FRAG):
  - The far pass draws at half resolution, a quarter of its fragments.
  - Each big pixel is one flat colour: the mean of the 2 x 2 half-resolution pixels under it, so 4 x 4 screen pixels; beyond 900 blocks 8 x 8.
  - Nearest upscale, no bilinear blending, no temporal pass, no jitter. `?fartaa=1` brings the old temporal pass back, for A/B only.
- **The big-pixel grid is anchored to the view direction** (Leif: "wobbling"). The grid's origin moves with yaw and pitch (f pixels a radian, mod 8), and the far pass is drawn shifted back by the same amount. A far object keeps its big pixels while you look around, the way the sky's cube grid already does. Measured on debian with two frames 0.0031 rad apart: the far blocks match pixel for pixel after a 2 px shift, and only sea glints and a few single blocks differ. Shots: scratchpad r5r/wob (wob0, wob1, wobcmp.png).
- **The shared filter (post.js pxArt)** uses the same lattice: big pixels of 4 x 4, a hard edge (a pixel the mask touches takes its big pixel's colour, with no partial mix), the glow read once per big pixel, and flat quarter-stop bands without the ordered dither. The dither drew a 4 px checkerboard over the far sea and slopes (r5r/ab2 vista-zoom.png).
- **The moon is a true 16 x 16 pixel-art sprite** (sky.js moonSprite):
  - a pixel circle in four real-moon greys, with our own seas and craters and a darker rim;
  - nearest sampling;
  - phases lit per sprite pixel, so the half moon is exactly 8 columns;
  - clouds veil it once per sprite pixel;
  - the soft halo behind it is unchanged.
  - Shots: r5r/run3/mf-zoom.png (full moon) and r5r/run4/mh-zoom.png (half moon).
- **Clouds from above** (sky.js DECK_F; Leif: "I can't be above the clouds"). The volumetric layer reached the screen only through the sky dome, which every mountain and chunk covers. From the cloud base up, a pass lays the same cloud target over the world: depth-tested at the deck's mid height, read once per 4 x 4 big pixel with the dome's cover steps and light bands. Inside the slab it is mist. The dome then leaves out its clouds below the horizon. Shot: r5r/ab2/abovecloud.png.
- **No loading screen after the first boot** (main.js tickFrozen / tickPlay):
  - A teleport, respawn, portal or fast travel lets go at once, with no overlay. Unloaded cells are the generator's ground (physics.js).
  - A surface drop stands on the generator's height, and arrivals that need real blocks (a portal platform) settle when the 3 x 3 ground lands.
  - The void hold (freezing the player when their section was late) is gone; it still counts `stats_voidHolds`.
  - The first boot ends as soon as 9 of the 25 columns round the player are in. It used to hang at "shaping the world... 90%" while the section at the eye was air nobody had asked for.
- **Black shards over preview terrain** (Leif 221541). Facet tiles (previews, veils, coarse fallbacks) collapse loaded chunks per vertex (y - 600). A triangle with one vertex in a loaded chunk became a spike down through the ground, visible through any hole in the near ring. Fragments over shown chunks are now discarded in the LOD fragment shader.
- **"Terrain is blue"** (Leif 221337: right after boot, every tile in view was a veiled preview). The loading veil is lighter (30 % -> 10 % extra haze), and placeholder ground is capped at 45 % haze (was 70 %), so land reads as land while it builds.
- **Water seams.** The wave heave scales with the shore and depth values, which were per block, so neighbours heaved their shared edge differently and opened pixel cracks onto the floor. They are now per corner (worker.js cornerWf: the same four cells for every face sharing the corner). Water tops are no longer merged into rectangles, whose T-junctions cracked the same way.
- **Snow on leaf crowns** (Leif 220610: flat white slabs floating in the particle leaves). A snow layer lying on a leaf block goes into the leaf range of the chunk mesh (worker.js snowOnLeaf), so it is skipped where the leaf field draws. The field whitens the upward-facing leaves of that block instead (flag 4).
- **CPU on the main thread** (debian probe, streaming at the spawn / standing still):
  - world.applyCull: one state byte per section in a cached list instead of string signatures. 4.2 -> 0.6 ms a frame streaming, 1.0 -> 0.4 standing.
  - The leaf field bumps covVer only when a column really joins or leaves. Every band refresh re-ran the cull over all regions, ~60 calls a frame while standing still; now 18.
  - Connectivity marks the flood dirty only when some section's bits change. Faces that only close (a section streamed in) re-flood after 400 ms, while openings still re-flood within 100 ms. world.cull: 2.3 -> 0.3 ms a frame standing.
  - The leaf field chunk scan is 2.6x faster with identical records (verified against the old code on 18,818 random records): numeric log-cell keys, direct flat-column neighbour reads and a typed output.
  - world.update evicts at most ~3 ms of columns a call.
  - Non-player edits (ticks, growth, support) share 3 ms of instant meshing a frame; player edits always mesh at once.
  - `setMany(list, { generated: true })` changes blocks without recording them in world.modified, for generator fixes such as support settling.
  - The server backup sends only the sections edited since the last one (backupworker.js keeps the rest).
  - perf.js treats any 'name.step' as inside 'name' when 'name' is a key.

**Round 7 (in the tree, 2026-11-29 22:30-23:20; Leif's M1 on v0.53.69: lod 150 ms of main thread a frame, 3.2 fps; reports 222733-223032: "castle got completely removed when I went up close", "loads and unloads and sometimes goes away completely and then comes back a couple seconds later", "lots of lag going towards it"):**

- **Impostor bakes were the main-thread cost** (`lod.imp.ms` 230 ms smoothed in his v0.53.69 rows, ~60-100 bakes a second). Each bake rendered the whole far scene (~2,500 objects walked, sorted and matrix-updated) on a layer, and up to 120k triangles of bakes ran per frame, which could be dozens of small sites. Now:
  - the batch renders alone in a scene of its own (the same image);
  - at most 3 new bakes and 2.5 ms of bake work a frame (BAKE_N, BAKE_MS in lod/impostors.js); the rest waits, most urgent first.
- **Castles no longer vanish between the far mesh and the real chunk** (222905). A shown chunk hid the far castle mesh in its column at once, but the real tower sections above the surface band (and above the streaming window) came seconds later or never. The LOD worker now sends each site's highest section per chunk (`tops`, lodworker.js), FarStructs keeps them (`secTop`), and the chunk mask (lod.js updateMask) marks a column 254 instead of 255 until that section has landed. Until then the far castle keeps drawing behind the real chunk. A first version extended world.js band() instead; it is reverted (it could hold columns on sections the real generator leaves empty).
- **The hand-over ring draws only what the chunks do not cover.** Real-resolution far meshes (ring patches and 1:1 castles) are sorted by chunk in the worker (farmesh.js `runs`). lod.js hideUnder draws only the runs of chunks not yet shown, as geometry groups with adjacent runs merged. A 64 x 64 patch straddling the chunk edge used to submit all its quads, about half of them collapsed per vertex under shown chunks. On v0.53.70 the ring was still 1.3-2.8 M quads in his rows.
- **Found, for the world-generation owner (not rendering code):** chunk generation finds a site through `structures.js near()` with `foot + 4`. Castles of radius ~25 have `foot` 45, but their plan reaches 63-65 blocks (seed 426708327: castles -15083, -85676, 15915). About 1 % of their blocks (1,382-1,622 above the ground, the outer walls and corners) are never built in chunks, while the far mesh (plan.emit over the whole box) shows them. Fix: `foot` from the plan's real extent.
- Leif's 222807 "very small castle compared to the huge one in the LOD": the huge one is castle 68948 at (253, 750), extent 170 blocks, 263 blocks east of him. The tower he walked to at (-33..-136, 760) is a different, smaller site.

**Measured on Leif's M1 (v0.53.59, 17:46-17:53).** 3-6.8 M triangles, 1-5.5 fps. Streaming is healthy again: 400-500 chunk columns shown at rd 12, against about 190 while the workers were starving. With the full ring of 3.2 M quads, the M1 is GPU-bound at a 1440 x 778 buffer with 4x MSAA: GPU time grows with the triangle count (about 136 ms at 3 M, 247 ms at 4 M, 332 ms at 5 M), so the cost is the geometry. Horizon occlusion, the enclosed-cave skip and the compact ring vertices reach Leif with the publish after v0.53.60 (or with it, if they were in the tree at about 17:45); their effect on his numbers is not measured yet.

**Measured (debian, seed 7, standing on the surface):**

- Triangles in view, about 5.3 M: LOD terrain 1.2-1.4 M (before the fixes above), 1:1 ring and structures about 1.6 M, chunks about 1.0 M, grass about 0.75 M, leaves about 0.35 M.
- Sections deeper than 8 below the surface: 13 generated, and 96 of about 2,800 held on the main thread. Cave generation at the surface is mostly not the cost; surface sections and the base column are.
- Perf samples carry `engine.depth`, which counts sections by depth.

**Next (round 6 open items):**

- Verify on the M1: v0.53.70 measured 2.0-4.6 M triangles, 7-12 fps, GPU 168-560 ms (22:41-22:47); the ring runs and the bake budget come with the next publish.
- The far stage (Leif 23:00): far bands at and beyond ~900 blocks rendered into world-anchored equi-angular cube bitmaps (cells of 2 x 2 sky cells), rebuilt one face a frame only when the eye moved ~6 blocks, the light changed or tiles changed, composited behind the live far pass; terrain, structures (impostors) and trees as separate layers. Not started.
- Stutters on v0.53.70: render spikes up to 264 ms (shader compile or first upload), 'outside' frames of 120-194 ms (GC with a 550-950 MB heap: the chunk pools' CPU mirror is 80-280 MB of it; a GPU-only pool with copyBufferSubData would remove it).
- Layered far bitmaps (Leif 220112 / 220153): terrain and structures as separate pixel-art layers per distance band, rebuilt only on change.
- Full-height far castles (214954): a tall castle must show its whole height from afar (impostor bake bounds and the site's height range).
- One explicit loading scheduler (Leif 221648): (1) the ground under and round the player, (2) visible near sections nearest first in the view direction, (3) castles and big background features, (4) the detailed ring outward, with stage telemetry, for every case (spawn, teleport, flight, portal, respawn, Deep).
- Streaming speed for flight (M1: secMs 67, meshMs 166 median with 5 workers, ~20 columns/s against ~34 needed at sprint): find why the M1's sections cost 13x debian's 5 ms; direction-of-travel priority with cancellation; meshed-section cache.
- The cloud deck is depth-tested against the near world only; far mountains rising through the deck are covered by it (the far pass writes no main-scene depth).
- Ring-patch direction culling (one of +-x / +-z faces of a patch is always back-facing: about 15 % of the ring) and per-chunk ordering inside patches that straddle the chunk edge.
- Composer: 490 chunk draw calls when standing still. The leaf-range skip splits the cutout pools into one run per section; a separate leaf pool per region would remove ~190 draws.
- Shader compile stalls while loading (programs 39 -> 234): KHR_parallel_shader_compile and fewer variants.
- The rest of the earlier list: ice in the far view, roof light bleeding, white flashes, ice spike texture, messy far light cubes, a soak run.

## Backlog (paused 2026-11-27, v0.48.2 live)

What needs to be done, from Leif's play sessions. Leif adds bugs and ideas here while playing; nothing is being worked on until he says so.

**Leif's Ctrl+B reports, 2026-11-29.** Every report is a screenshot plus JSON with position, version and full state, on ops-1 under `saves/reports/2026-11-29/` (gallery: https://play.ce-net.com/shots-live/, list: `node tools/lastshots.mjs --reports --all`, replay: `node tools/replay-report.mjs <json>`). Reports sent before about 17:00 were lost to a 502, now fixed. Quotes are his words; the file is the stamp.

*Performance direction (Leif's own design, top priority for the rendering owner):*
- Render at lower resolution and present it as pixel art: where heavy detail turns into noise and aliasing, pixelate and average instead of anti-aliasing; the farther, the more pixelated (`173819-649`, `175302-496`).
- Impostors: render distant castles, trees, mountains, paths and lights once from the real mesh and textures at real size into a sprite, run the pixel-art filter, draw the sprite and swap to geometry up close; re-render only when something changes, like the time of day (`174916-469`, `175009-488`, chat 2026-11-29).
- Unplayably laggy everywhere: 5-9 fps on v0.53.58/59 (`170511-702` "so laggy", `171346-874`, `174806-830`).

*Reports 17:57-18:03 (v0.53.59):*
- Far terrain shows as a huge flat plane to the horizon with castle pieces floating above it ("what's up with the terrain", `175954-912`).
- Far terrain and trees drawn as giant blocks: "render them at their correct size but as pixel art, not a huge version of the same block" (`180040-384`); "the huge LOD trees need to stop; do proper pixel-art versions of the real generated meshes" (`175744-140`); "the huge tree LODs destroy the entire look and vibe, and a lot of structures are not rendered" (`180349-058`).
- "Distant terrain should be pixelated" (`175759-452`); "so noisy trees" (`175849-509`); "the forest is so noisy and can be switched to pixel-art rendering for the leaves, would also save huge performance" (`180308-477`).
- Weather: render thunder and clouds, more weather, fog, lightning streaks in the background (`180158-585`; backlog).
- Village placement: built in a forest ravine, "the worst possible location"; villages should pick open ground or clear the forest (`175925-552`; backlog, world generation).

*Gap list against the art references (docs/art/reference 01-07, scene builder 2026-11-29; scenes in tools/scenes.json, 44 of 49 still to render with `node tools/scenes.mjs --gap 200 https://play.ce-net.com/emberwild/`):*
- Night is crushed near-black so silhouettes don't read: needs a moonlit rim on terrain edges, a blue/violet fill, lit mist and a brighter, saturated night sky near the horizon.
- Moon: much bigger disc near the horizon for the references; a red sky and cloud glow under the blood moon; `game.weather.setMoon()` hook so scenes can set the phase.
- Mist pooled in chasms and valleys, and a red sea of clouds below peaks; depth haze on distant castles.
- Terrain: sheer crag needles and deep narrow chasms with bridges between them; lava or ember glow in cliff cracks; mossy cliff faces, glowing waterfalls.
- Structures: cathedral spire clusters (steep pointed roofs, pinnacles, buttresses, lit pointed windows) on crag tops; long gothic curtain walls with a pointed-arch gate; stone balustrades along paths, flagstone stairs.
- Mood props: gnarled dead trees, bats against the moon, bone-strewn valleys, violet dusk grade; a lone knight figure for compositions.
- The render service's own settle times out at 3 s on every shot; tools/scenes.mjs waits in the page for the near chunks instead.

*Reports 18:34-19:26 (v0.53.60, also played on Vivi's machine):*
- Light bleeding through the roof (`183436-272`); everything flickers white sometimes (`192049-890`); the mountain is black (`192303-988`); a weird glimmer effect (`185643-841`).
- Moon ugly, should be more pixelated (`183532-906`); distant trees noisy, spike ice texture needs fixing (`183601-254`).
- "LOD terrain is NOT good enough; grass and foliage must all show up, every single tree, and the colour of the ground must match" (`185629-108`).
- Leaves: even more detail close, more pixelated far (`192403-349`); tree shapes and leaf placement more natural (`192517-116`); the log texture should look 10x better with natural procedural variants (`192436-276`); more variation and procedural detail (`192453-766`); texture upgrade (`192112-452`).
- Trees (chat, 2026-11-29): "the red is just disgusting"; many pine trees, deeper greens; oaks sharper and taller.
- Liked: the castle far away (`192540-970`); the shadow spot (`192605-608`).
- Lore and magic: monsters spawn by light, not by height as in Minecraft: light fights evil and darkness, part of the magic system (`192641-758`).

*Reports 19:50-20:01 (v0.53.64, with full dumps: `node tools/replay-report.mjs saves/reports/2026-11-29/<stamp>.json --shot`):*
- Pixel-art flicker and noise (`195333-920`, `195553-396`); grass noise by the hill (`195240-673`).
- Sudden swap to a grey mess, a cave visible through it (`195333-920`, `195355-656`); a glitch gone one second later (`200015-734`, `200046-745`); a floating mountain (`195944-729`).
- Loading blocks movement: "can't move forward" (`195432-578`); "loading must never be noticeable and never ever stop me from moving through it" (`195650-776`); chunks not loading far enough to fly through (`200122-055`).
- Far castles as light blocks: "we need real structures far away like I described" (`195054-742`); fire and activity lights should flicker slightly; more lights and window holes in castles (`195154-970`).
- Water: more reflection, sky reflection, small waves that follow the flow, clear and dark-fantasy (`195726-667`, `195806-176`).
- Campfires: look bad; use the foliage system; you must throw wood, coal or other fuel on to light and keep them burning; things around them (`195855-784`; gameplay backlog).

*Reports 20:04-20:21 (v0.53.64, with dumps):*
- Pixelation means a post filter: "render the triangles normally, then slap a pixelation filter on the actual already-drawn image, not pixelate the texture" (`201520-667`); "render it and then apply a pixel-art filter on top and then show that to the user" (`201940-843`).
- Sky: likes the pixelation, not the spherical/circular distortion (`201805-409`); the moon needs fewer pixels and should read as a half moon (`202101-256`).
- Loading: "no chunk can look like this; loading must be far more reliable with better fallbacks" (`200502-208`); a grid pattern instead of keeping the previous coherent mesh (`201216-670`); "reuse what it already generated; don't redo work" (`201317-477`); laggy (`201520-640`).
- Ice: pops in late, the LOD should already know it's ice (`200533-680`); looks bad (`200544-153`); large natural cracks visible from afar, crack sounds when walking, new ice breaks if you jump on it (`200831-987`).
- Far lights as messy cubes (`202007-156`); LOD trees like the real ones, far, lit, dark-fantasy variants, deeper colours (`200434-421`).
- Castles: bigger windows, outside lanterns, balconies visible from afar (`200930-435`); more detail, rooms, spikier horrifying roofs (`201659-363`).
- Structures: "bigger, more scary and huge dark-fantasy structures, very creative, sometimes floating castles, huge craters and mining sites and huge underground mining networks, more ways to showcase humans being here" (`200738-271`); huge volcanoes and lava areas, evil biomes with evil castles, good areas with ice castles and marble castles, rich castles (`201016-059`).
- Sand in cold biomes looks random (`201148-696`).

*Reports 21:41-21:47 (v0.53.67, with dumps):*
- Trees: "make it look like an actual tree, fix the generation" (`214139-163`); "fix the tree shapes, make them look like fantasy trees; why is every tree messed up" (`214211-851`). In the tree (GEN_VERSION 18): fixed wood cross-sections, scaffold-limb crowns with distinct leaf clumps, gnarled ember / old / dark-forest oaks, clawing dead trees, one leaf colour per tree (flora/arbor.js); far tree sprites still to rebuild (rendering owner).
- Sugarcane: far more detail, grass-like at the base, realistic like the onions and carrots (`214312-409`). In the tree: the 3D model (plantmodels.js, fam 6 v 0) is a clump of 3-4 round jointed stalks with a node ring every third of a block, two blade leaves per stalk on alternate sides plus a top spindle, and 8 grass blades (a few dry) round the foot; the reeds tile redrawn to match (textures.js).
- Pixel art: "sometimes sharp and sometimes not, not enough pixelation, and you don't see far enough away" (`214356-751`); "it shouldn't look blurry ('suddigt'); it should look sharp and pixel art; make it pixelated, not blurry" (`214540-651`).
- Lag spikes still (`214716-480`); his M1 drew 6.7-8.2M triangles at 0.3-1.8 fps on v0.53.67.

*Reports 21:49-22:16 (v0.53.67-69, with dumps):*
- Tall castle not seen until close: "all of the structures must load, with performance" (`214954-221`).
- "Use actual pixel art; the ridge looks bad; terrain and structures should be separated in the rendering; very far away is not rendered correctly; still laggy; we should have many layers: many different independent bitmaps and pixel-art versions of the real world when it's far away" (`220112-741`); "I hate that it looks blurry; sharp pixel art with lights and beauty" (`220153-431`).
- Snow on dynamic particle leaves as flat white slabs (`220610-332`); terrain is blue (`221337-408`); glitch: purple surface with black shards (`221541-570`).
- "Explicitly handle every case of rendering and have a system for it. Render things close first, not things far away, and make sure movement is never restricted first. Then do castles and huge background features. Then expand the detailed terrain around the player, many chunks" (`221648-463`).
- Neon teal/magenta/yellow foliage patches look garish (seen in these shots).

*Reports 22:17-22:47 (v0.53.69-70, with dumps):*
- Far castles vs the real thing: removed when close (`222733-033`), a tiny castle where the LOD showed a huge one (`222807-938`), loads unreliably, mismatches, unloads and comes back seconds later (`222905-257`), suddenly gone (`223654-271`), shows up in pieces (`223813-992`); lag going towards it (`223032-292`); the real village takes too long to load when close (`224735-762`); a wrong "LOD pumpkin" (`224722-980`); a castle that looks good on LOD (`223003-373`).
- Noise in the LOD pixel art (`223247-315`); "we don't need to load highest detail of stuff so far away; as long as we're simulating stuff there we can have trees and things as pixel art" (`223639-569`).
- Glitching ice with black artefacts (`221747-228`).

*Sky and style:*
- Keep the current pixelated sky: "actually I like this sky a lot" (`173613-973`), "I love this sky, don't change it" (`173711-716`). Earlier he disliked the dome look of whole-sky pixelation (`173438-165`).
- Apply the same pixelation to distant terrain (`173711-716`) and to the hand and held items (`173613-973`; the normal Minecraft hand holding the pickaxe was missing).
- The ground is too busy to read ("my eyes can't comprehend what is going on"); night sky a little weird; too few lights from the castle; too little light contrast; the held apple glows with no light near (`175204-736`).
- Bloom: make it HDR, less noticeable and distracting (`172011-122`).
- Far castles: far too little LOD detail, too little light and contrast far away (`174806-830`, `174916-469`); castles don't look very good (`171346-874`).

*Rendering bugs:*
- Near terrain broken: flat green planes, white noise, black shards (`170406-395`, `170439-638`, `170511-702`, `170613-357`, `170700-095`).
- Weird black spots (`174732-855`); an "ant war" of black and white specks in the distance (`173524-401`).
- Water: white lines and incoherent waves; waves should be coherent and pixelated; the water should be transparent so you see the floor (`173950-601`, `174022-051`).
- Paths sit on top of the ground instead of in it (`171521-994`).
- Heavy aliasing and noise on red trees (`171422-003`) and from heavy detail (`173819-649`).
- An empty view (a sealed cave) still laggy (`172039-870`; fixed: far pass skipped in sealed caves).
- Unidentifiable burning material: wrong colours, not animated, no light, horrible texture (`174635-824`).

*Foliage and nature (backlog after performance):*
- Trees ugly near (`173308-800`), LOD trees very ugly (`173334-727`), ugly tree texture (`173922-239`).
- Foliage grass is almost neon green; it should match the grass block and read as one thing (`174153-855`); it double-renders and collides with itself (`174228-905`); a grid "plantation" pattern, too coherent and the wrong colour; use leaves or something there (`174420-523`).
- Grass should be everywhere, even on sand, especially next to water (`173922-239`); grass on roads more refined (`171346-874`).
- Sugarcane far more detailed and realistic; flowers ugly (`173922-239`); more beautiful flower variations, all flowers in the foliage system (`174315-740`); vines more natural (`174500-580`).

*Items and feel:*
- The bucket in the inventory should animate and spill some water when you move and stop quickly; the inventory should feel alive and move with you (`173650-480`).

*Lore (backlog):*
- One bad ending: the evil forcing the moon down onto the earth, destroying it; that is what you fight against. The moon sometimes a cartoon half-moon shape, switching; in the lore: why, how, and which magic controls it. Different nights and many scenarios for the mood of this weird dark-fantasy world (`171346-874`).

**Leif's chat requests still open (2026-11-29), besides the paused feature list below:** performance through pixel-art resolution and impostor sprites for distant structures, re-rendered only on change (see above); one rendering owner; no graphics settings at all (automatic); pixel-art far terrain and pixelated clouds; more light/dark contrast, saturation and popping colours; leaves hidden behind leaves not drawn and far crowns simplified invisibly; ice rendering glitches; tree branches; Minecraft-style water splashes (in progress); classic Minecraft hand (done; arm looks orange in daylight); full-state bug reports with replay (in progress); scene template and reference recreation (in progress); README gallery incl. Ember Realm and Void Isles (in progress).

**Endgame and story (Leif, 2026-11-29, for later; rendering and playability come first):** "In Minecraft you win by killing a dragon. In our game, which starts off 1:1 like Minecraft, that is only a small step. In our game you create a kingdom and economy and take over the world, and have 1000 magic power and netherite blocks and emerald and gold, and create 10 beacons and a huge empire, and defeat all evil in the world by creating magical beacons and spells to ban all evil for good, together with an army of a million wizards and workers. It starts off slow at first and quiet: you don't notice anything different from Minecraft as you play, but the lore is there; and the more kingdoms you find, the more people look up to you for help, feel your power and give you emeralds and gifts so you help them against the more and more dangerous evil, and you raise armies and protect kingdoms, using Minecraft-vanilla-like systems."
- Leif adds (2026-11-29): "I meant it when I said a million-wizard army; that should be easy with modern computers, across the kingdoms; your own scouts and maps and Minecraft-vanilla-like features to let you control the huge kingdoms and so many economies." So: armies and populations simulated at scale (GPU/worker simulation, aggregated far away, individuals near the player), scouts that explore and report, maps of your realm and kingdoms, vanilla-like control tools (banners, horns, maps, lecterns/war tables) to direct kingdoms and their economies.
- Leif adds (2026-11-29): "you will have your own workers and systems to send out orders on paper and scrolls and books. You do law and order using books and the enchanting table too: holy sacred law on books, which act as the enchants of the village and world as they are sent out and given to your scouts and mailmen. You need lots of power for the books to have any credibility; the more powerful you are, the more people listen and give you more power." So: written orders (paper, scrolls, books) carried by your workers, scouts and mailmen; laws written as enchanted books at the enchanting table that "enchant" a village or region once delivered (rules for trade, defence, worship, labour); their authority scales with your power, and obedience feeds power back (a loop).
- Leif adds (2026-11-29): "there's no one final boss. The final step is to create an army of 1 million+ wizards and have 10 beacons and stop evil for good. The more power and experience points you put into it, the more powerful it becomes, like enchanting books, for papers and law. Signed with diamonds and gold: your sigil plus your power, also made in the enchanting table. You create a sigil and then you give it your power in the enchanting table. Then you assign it to the law in a crafting table or in your inventory crafting grid. That's one law. A sigil is diamonds and gold." So: write the law or order (book and quill, paper) -> craft your sigil (diamonds + gold) -> empower it at the enchanting table with magic power and XP -> combine sigil and law in a crafting grid -> deliver. Authority is the sigil's power. The Hollow Warden is one great deed, not the end.
- Leif adds (2026-11-29): "the civilization should thrive and be simulated either way, but you give law and direction to your goals. People should work either way and build houses and expand and farm and have babies and schools to raise them. The towns and cities are simulated either way, and they connect together and trade with horses and goods."
- Leif adds (2026-11-29): "certain structures should call to you, with a heavenly harmony." (Sacred and magical places, later the beacon sites: a spatial choir heard from far away that guides you there.)
- Leif adds (2026-11-29): "I want some structure that goes so far underground from some places. Like a random church or castle leading to an underground city and systems hundreds of levels underground, an infinite maze, and an entire evil city and thriving evil civilization of trade and so many different rooms, and it connects together in underground tunnels to others, and entire networks, and impossible to explore everything. So huge it's incomprehensible. So deep underground it goes below ordinary bedrock, thousands and thousands of blocks underground." (The Deep: its own builder.)
- Leif adds (2026-11-29): "every location like this should showcase one ability of the power system or more. Lots of abilities. Powerful buildings like this have powerful warriors and workers and abilities and enchanting stations and libraries with extremely powerful books. BUT they are so well defended that stealing from there is almost impossible at the start without you having the abilities and power yourself, or a small army. Evil castles aren't just for anyone to explore."
- Backlog (Leif 2026-11-29, full words in "Idea pool addition: power from what you build"): warlords start only once you control a village of 50 villagers/workers; no hardcoded structures: power comes from what you build and decorate (chimney, powerful blocks, art, food, wealth, marble library, trapped monsters); good path = free villagers attract talent and philosophers, evil path = locked-up villagers still work; the decorated room you sleep in gives nightly stats and decides your main base; early on villagers just wake you from their beds.
- Design notes for when this starts: the dragon is a milestone, not the end; win condition = the rising tide of evil (armies, cursed places, empires) banished for good through 10 magical beacons and great spells powered by the home power system (1000 magic power, netherite/emerald/gold blocks, beacons), a kingdom economy and an army of wizards and workers raised from allied villages and kingdoms; kingdoms seek you out as your power grows, send emeralds and gifts, ask for protection; evil escalates over time and distance; everything presented through vanilla-like systems and quiet lore, never tutorials.

**The world simulation and the kingdom (`src/realm`, one system, 2026-11-29)**

Leif (verbatim): "work on many features in parallel. Start with the groundwork of huge armies and huge evil warlords with names and the work queue system and the features I've mentioned and how it plays out after you have defeated the [final boss] and everyone respects you enough to let you lead them and start your kingdom. There's no start-kingdom button: you manually talk to people and get followers and create orders, and more and more people respond and notice you and answer and help you, and you notice by them doing more and more things you say for you." Then: "make ONE builder do all of this so it's coherent with what I want and not 4 different systems."

*One data model, one hour.* Everything lives in one state `W` (`src/realm/world.js`) and one aggregated world hour, whether a player is near or not:
- **Settlements** (`model.js`): struct-of-arrays rows (typed arrays) for every hamlet, village, town, castle and city: people by age (children, students, adults, elders, wizards), skill, stock (food, wood, stone, goods, emeralds), houses, school seats, fields, walls, the watch, prosperity, dread, light, harm, grief, the threat it feels, its owner (free, or a warlord who holds it), flags (real, ruined, daughter, visited, seat, evil, deep) and ten **priority rows** (trade, defence, labour, farm, light, school, sanctuary, levy, tithe, roads) that laws multiply. About 2,000 settlements within 16 km of spawn at start (guessed from the generator's 640-block landmark grid, refined to the real site before you get near), growing to thousands as daughters are founded; 250k people at start, millions later. **Roads** join every settlement to its nearest few and bridge every cluster (one road net); **caravans** are rows walking them.
- **Civ** (`civ.js`), each hour per settlement: the watch by dread and the defence law; the hands split between fields, building (houses, fields, school seats, walls, mending), crafting and lamps by need and priorities; food grown and eaten (famine kills the weak first); births by food and room; children into school (skilled) or straight to work; a lit school with emeralds sends some students on as **wizards**; growth in size; crowded or out of land, a thriving place founds a **daughter hamlet** with a road home; every few hours a settlement with goods to spare sends a **horse caravan** to the neighbour that needs them most, paid in emeralds on arrival. Prosperity follows food, goods, housing, light and safety; dread follows the threat less what light, walls and the watch keep away.
- **War** (`war.js`, `warlords.js`, `armies.js`): 24 named warlords per world (deterministic: name in his people's tongue, title, epithet, temper cruel/cunning/zealous/hungry, people from the dark factions, seat and its kind, banner colours and sign, lieutenants, a history tied to the canon). They **rise one by one** (the first on day two, then faster as evil deepens); evil escalates with time, the seat's distance from spawn, your power and your realm (`evilLevel`, host ceiling `300 (1+L)^3`, up to 160k a warlord: a million soldiers and more across the world late on). Hosts are **regiments** (rows of up to 4,000 soldiers by kind), mustered at the seat from the dark, from places he holds and from the Deep's cities. Rested and strong, a warlord picks a target by temper (granaries, the weak, the rich, the lit, and those who follow you), marches, takes caravans on the way, **besieges** (abstract battles an hour at a time: Lanchester rounds with the squad morale rules, against the watch, the walls, the wizards and your regiments there) and **sacks** by temper (burned, stripped or held; refugees flee down the roads, sanctuaries first). Held places tithe until freed. Every hour each settlement's threat is the weight of the hosts near it.
- **Standing** (`standing.js`): every person, settlement and the world remember you (respect, trust, fear, known); deeds change them (defending, gifts, trade, help, healing, answering pleas, cruelty, theft, murder, bosses and warlords slain); word travels by rumour (delayed by distance) and along the roads every day. Pledges and the kingdom are hidden thresholds; nothing is shown.
- **Law** (`law.js`, `items.js`): laws multiply a settlement's priority rows by `1 + 1.6 x authority x obedience`; obedience is reviewed daily (a law nobody believes fades; one obeyed **feeds your power back**). Writs post **jobs** on a settlement's **work queue**; people take them by willingness (standing x the sigil's authority x the medium) and free hands; done, a job acts on the model (walls, houses, light, a levy or a muster of wizards as regiments of your realm, a march, tribute carried to you, a road, a scout). Messengers carry posts at walking pace; scouts walk out, see settlements and hosts, and come back.
- **Beacons** (`beacons.js`): ten old beacon sites per world, rings out from spawn on the golden angle. A beacon lit on a site while no host stands within 400 is a **ward** (hosts inside bleed morale and supply, warlords will not march on what lies under it, threat falls); its reach grows with your power and wizards. **All ten lit and a million wizards in your realm: the dark is banished for good** (every warlord falls, every host scatters; `W.banished`). The Hollow Warden is one great deed among many.

*How it reaches the player (materialization, `index.js`, `signs.js`).* The model's hour runs in phases, one per game tick (civ in slices of 800 settlements, then the war, then the rest): about 3-7 ms an hour on ops-1 in node, spread so no tick carries more than a slice. Near the player, and only there: a caravan within 140 blocks walks the road as pack horses (and the caravan moves as its lead horse does while you watch); a host within 200 stands in as real soldiers (`materializePlan`, at most 18 entities, each carrying count/n soldiers; each one killed costs the regiment that many; a siege you stand in is fought for real while the model waits; the warlord leads his siege or holds his seat in person, and if you kill him he falls in the model); refugees walk in on the road toward a village near you (villagers' survivors); tribute, a pledge's gifts and pleas arrive as a messenger who walks to you and hands over emeralds and a letter; war horns from a host's direction, bells over the hills for a siege; a village sacked while you were away has lost people when you come back. **Nothing in this system places or breaks a block**, so player builds are never touched. The real villages the villagers package makes near you are joined to the model by their bell (`registerSettlement`), so the village you walk into is the one the world has been simulating, and pledging sets its `vx.realm`, so the war horn's band grows with your realm.

*How the player acts on it.* No kingdom button and no UI: sneak-use a villager to **talk** (a gesture, a short line in the lore voice from what they think of you and how their place fares), give **gifts** (emeralds, gold, diamonds, food) or a **spoken order** shown by what you hold (a torch: light the lamps; wheat: sow; cobblestone: build; stone bricks: walls; a sword: take up arms; a book: teach; a hearth bell or bed: take in the fleeing; gravel: roads; a blank chart: send a scout the way you face). The war horn recruits followers as before. On paper: write on a Note, a Scroll or a Book and Quill (use it: a page opens), craft the **sigil** (gold ingots round a diamond), empower it at the enchanting table (use it on the table: up to 30 levels and a tenth of your magic power go into it), and seal: Note + sigil = Sealed Writ, Scroll + sigil = Sealed Scroll (copied to every settlement it names or all within 1,500 blocks), Book and Quill + sigil = Book of Law. Use it on a settlement's lectern, or hand it to a villager to carry. Kills by a settlement, trades, raids won, cures, bosses and warlords all count as deeds.

*Places of power (`places.js`).* Leif (verbatim): "every location like this should showcase one ability of the power system or more. Lots of abilities. Powerful buildings like this have powerful warriors and workers and abilities and enchanting stations and libraries with extremely powerful books. BUT they are so well defended that stealing from there is almost impossible at the start without you having the abilities and power yourself, or a small army. Evil castles aren't just for anyone to explore." Every significant settlement of the model (town, city, castle, a warlord's seat, a city of the Deep) has a power identity by its seed: one or two aspects of the magic system (their effects and enchantments), an ability (`power.js ABILITIES`) and a tier from its kind. Its **strength** comes from the simulation (watch, walls, wizards, prosperity, a warlord's garrison, less harm and siege weariness: a besieged or burned castle is easier). Gated by power, never UI: open a chest in a place that is not yours (or break blocks in a dark one) and, after one warning in a free town, the alarm goes up: defenders come, as many and as strong as its strength says (a free town's bellwards turn on you; a dark place sends its garrison's own soldiers, each one slain costing the garrison in the model); pledged or revered, you are welcome. Its chests hold books of its craft, rarer the stronger it is; revered there, its people share their art (a while of its aspect's effect, once a day).

*Quiet by default* (Leif: "keep them as ideas, not as law. We must feel what is balanced and fun. And keep the core Minecraft normal."): the classic game is untouched; this system adds no screen, no text on the HUD, no item you must use. No warlord rises until your own village has 50 villagers (below); until then, and until you go looking, all you notice are horses on the roads, villagers who start to know you and, late on, a horn far off.

*Others plug in here.* `registerSettlement(W, { x, z, y, kind, faction: 'folk' | 'evil', deep, pop, link })` adds any generated settlement to the one model (an existing one within 260 blocks is reused); the Deep's cities come in through `registerDeepCities(S, R, gen, box)` (src/deep/living.js) as evil, deep settlements whose roads are its tunnels: they trade among themselves and send their young to the nearest warlord. Beacon sites register with the sacred choir (`src/audio/callers.js`). Events go out on `g.events.emit('realm', kind, row)` (rise, march, siege, sack, held, freed, fall, refugees, founded, grown, famine, law, job, levy, tribute, beacon, dawn, scouted, delivered); `g.realm` is the API (near, at, nameOf, pledged, totals, willing, standing, kingdom, lords). Saved in `meta.systems.world_sim` (the world model with base64 typed columns, a few hundred KB, refreshed every two minutes or on a law, a fall or a beacon); a save from another model version is dropped and the world regenerated; the player's world and inventory are never touched.

*Round 2: your own village, how you keep people, fame, the gate (`home.js`, `estate.js`, 2026-11-29).* Leif's words in "Idea pool addition: power from what you build" are the source.
- **The gate.** Leif: "The warlords should start once I have my first 50 villagers in my own village I control / 50 workers. Not before." The model starts latent (`W.awakeAt` null): no warlord rises, no host musters, and `evilLevel` counts days only from the waking. With 50 villagers in your own village (`HOME.gate`), `war.js awaken` wakes the dark (event `awake`). The first warlord rises `WAR.awakeLagH` (48 h) later. It stays awake if villagers die. From 30 villagers, a faint horn now and then sounds from where the first warlord will rise (an omen, far away). A save from round 1 (warlords already risen, no `awakeAt`) goes latent on load (`world.js latent`). Its lords, hosts and seats are gone, its towns, roads, laws and your standing stay.
- **Your village.** It is built around your base: `SERVICES.homeBase` (src/works, the richest bed you have slept in), else the bed you sleep in. It holds the base's own hamlet (villagers/index.js `homeSettlement`), bells you set down and any settlement pledged to you within `HOME.villageR` (96 blocks). Villagers you breed, attract or recruit there count. The model's `ctx.home` (tribute, the kingdom's seat) is this base, and the base's hamlet is pledged to you for good (`B.own`, never unpledged).
- **Good and evil.** One villager at a time, in idle time (about 0.4 ms, no allocation), a flood fill runs over the cells they can walk. Oak doors open; walls, fences and water do not. A small closed pen or a 1x1 trading cell is "penned", while reaching 14 blocks out (or a big walled town) is free. Half or more penned is the evil path: they still work, farm and breed, but every day adds the deed `captor` (fear up, trust down, rumour), fewer people come (x0.35) and talent never comes. Few or none penned is the good path: deed `free_hand` each day, everyone comes, and so do the best talent (philosophers and writers as skilled librarians and cartographers for your library).
- **Attraction and fame.** Leif: "All paintings attract philosophers and writers and villagers. You don't have to place any specific combinations ... The more experience points you gain, the more people know about you ... Experience is power too." Arrivals per day come from `attraction()`: 0.25 + 4.2 x sat(fame + placePower's power, art, food, wealth, shelves and comfort at your base), scaled by path and slowing as the village fills. Everything adds up and nothing needs a combination. Fame = known-ness from deeds and rumours combined with lifetime experience earned (`xpFame`: spent levels still count; ~2,000 xp is well known). Standing's `known` everywhere rises with it (`ST.xpKnown`), so people listen sooner. XP levels stay the currency of sigils (authority) and enchanting, and the pot counts them as power (power.js `xp`). Arrivals walk in from about 30 blocks out while you are home. While you are away they wait (up to 8).
- **Beds.** Sleep in a bed a villager has claimed before they respect you and you lie down, then they come and wake you ("Hey. That is my bed."). No night is skipped and no spawn is set. Once they respect you (respect >= 0.45, or your power >= 0.35 with some respect), they let you have it and find another. From then on your bed is reserved in every settlement around it, and nobody touches it.
- **Estates (the averaged model).** Leif: "you automate and become irrelevant and fight the bigger kingdom ... People in Minecraft already create insane farms, and here they are extremely valuable." Near a base (yours, and every home you claimed), every ~half game hour the chests within 40 blocks are counted. Production is what they gained less what your own inventory gave or took. A hopper farm, a water-stream farm or the villagers' stores all count, and putting your mined stone away does not. That gives a slow-averaged rate per item and the chest it lands in. When you leave (192 blocks or another dimension) the hour is noted. When you come back, rate x hours (at most 72) goes into those chests as far as they fit. Each base's food rate also feeds its settlement in the world model every hour, so farms feed people and people feed armies. At most 16 estates, with nothing per frame.
- **API.** `g.realm.home()` returns `{ base, count, gate, awake, path, share, power, fame, xp, perDay, talent, pending, arrived, talents }`. Events: `realm` `awake`, `omen`, `arrived`, `woken`, `estate`. Tests: `test/realm-home.test.mjs` covers the gate at 50 in the pure model and the live latch, migration, enclosed pens vs doors, open land and big towns, the path classification and its deeds, the attraction curve (monotone, bounded, good > 2.5x evil, talent only when free, days to fifty), fame from XP, bed verdicts and the live wake-up, own-village counting, and estate measuring and catch-up. The world_sim tick with a 60-villager village averages 0.02 ms in node on ops-1. The slow ticks are the model's own hour phases (unchanged). The fill and the base reading run in `g.idle`.
- **Open after round 2** (done in round 3, below): standing orders, ambassadors, road-walking caravans and messengers, your regiments as real soldiers, signs along a march. Still open: the want wall, heirlooms, lost people in ruins, torn map quarters, tavern rumours and festivals.

*Round 3: standing orders, levies, ambassadors, roads, the gate for the empires (`orders.js`, `colonies.js`, `signs.js`, `src/army/followers.js`, 2026-11-29).* Leif: "One sigil is one book telling someone to do something for you and helping you with farming, crafting in the kitchen, preparing feasts, moving items, trading, joining your army and fighting by your side ... it's very efficiently calculated with averages and available resources when you leave ... Ambassadors spreading your orders and setting up settlements and farms for you and building buildings for you."
- **Standing orders.** Write the order (Note, Scroll or Book and Quill), seal it with your sigil, then use the sealed thing on the place: sneak-use a pot to cook (or to set a feast if the words say "feast"), use it on farmland or a crop to farm, or use it on a chest to move items or trade. The words say what to do (cook, meal, stew; feast, banquet; farm, harvest, sow; move, carry, haul, fetch; trade, sell, market). On a pot or a field the block is enough. Lecterns still take laws and writs as before. A blank order on a chest just opens the chest. Each order is one record: one sigil, one task, standing until the block is broken. A villager of your own village (or any willing villager within 40 blocks, by standing and the sigil's power) takes it and walks the route with the classic path finder (`squad.js steer`), working the real blocks:
  - **cook**: ingredients go from the chests into the pot's own slots (the kitchen's recipes, best match first), plus water and stirring. The pot cooks on its own fire, so no fire means no food. The cook serves the dishes with bowls from the chests and puts them in a chest.
  - **feast**: a feast's ingredients are set out as the feast block on a table top next to the order (at most 4 standing), or put in a chest.
  - **farm**: ripe crops are reaped and replanted, and bare farmland is sown from the chest's seeds. The harvest goes into the chest.
  - **move**: items go from this chest to the nearest other chest within 24 blocks (or the one the words point to: east, north...). Only the items the words name are moved, or everything if none are named.
  - **trade**: the chest's goods are carried toward the nearest settlement of the world model and sold at about classic villager prices (20 wheat or 4 iron for an emerald). The place's stores grow and its emeralds pay.
- **Orders by hand.** Sneak-use a villager with a sealed order. "Follow / join me / fight by my side" swears them into your war-horn band. No lumen is paid (the sigil paid), and a strong sigil makes room for a few more. Any other order binds that villager to the nearest pot, field or chest. A writ with deeds and a Book of Law are still carried to their settlement as before.
- **Away.** When you leave (96 blocks), the hour is noted. When you come back, each order catches up hours x its measured pace (at most 72 h), faster at a stronger station (`SERVICES.works.placePower`: what you built round it). It runs cycle by cycle with the real limits: ingredients, bowls, a lit fire, seeds, room in the chests, the market's emeralds. Fields away yield a harvest per ~30 h per cell. What orders put in chests is not counted again by the estates (`estate.js notProduced`). The food they make feeds your settlement in the world model every hour. Motes only (gold: done, grey: wanting), no text.
- **Your regiments at your side.** A regiment of your realm garrisoned within 120 blocks stands in as up to 8 real soldiers (`followers.js spawnLevy`, the follower AI). They guard a post by their camp. Blow the war horn near them and they come to your side and follow the band's orders. Sneak-blow at one to send it back. Each one slain costs the regiment its share. Out of reach, in another realm or sent back, they return to the model. Levies are never saved and never count against the band's size. A writ "army" / "levy 200" raises the regiment (law.js). Fixed: a regiment that stood in as real soldiers when the game was saved stayed frozen after the load (`world.js` loadWorld puts it back: yours garrison, a host marches on). Also fixed: changing dimension with a sworn band threw an error (`followers.js travelled`).
- **Ambassadors.** A writ with "found / settle / colony / outpost / ambassador" (a scroll sends copies to every settlement it reaches) posts a job. When it is done, settlers leave for a new hamlet 240-520 blocks out, the way the order points (law.js `foundColony`), clear of every other settlement, with a road home and its mother's laws. "Farm" in the words makes it a farmstead (more fields, farms harder). The colony is pledged to you for good. When its place is loaded and you are 112-420 blocks away (out of sight) and nothing you built is within 28 blocks (the villagers' claims), it becomes a real hamlet through the villagers' own founding (`colonies.js`): settlers, then the bell, the well, the pot on the fire, fields, roads and houses from the structure generator, a step at a time, never on a voxel you placed. Its people are of your realm.
- **The empires obey the gate.** The separate empire raids (`src/empires`) used the world arc's own milestones only, so they could raid the villages around you before your 50 villagers. Now, while the world simulation is latent (`SERVICES.warGate`), no empire picks a target within 2,400 blocks of you or your base, and a raid already set on one (not yet fought) is called off. Patrols, camps far off and the classic bad-omen raids are unchanged. Without the realm (a bare server) nothing changes.
- **Roads and marches.** Caravans near you and messengers to you walk the generator's own roads (`villagers/routes.js requestRoute`, answered off the frame by a worldgen worker). With no road within 48 blocks they walk straight, as before. A dark host marching 110-520 blocks from you, out of sight, leaves a cold campfire and a sable banner on open ground by the way: at most 6 a day, one per host per 6 h, never within 16 blocks of a build of yours. Those, and the colonies, are the only blocks this system places.
- **Tests.** `test/realm-orders.test.mjs` (12): reading orders; cook cycles (fire, bowls, nothing wasted), feast, move with a filter, trade against the market's purse; away pace and bounds; a live kitchen (pantry -> pot -> stew in the chest, the fire out, away and back), a live farm (reaped, replanted, sown), a live chest line and an order by hand, the order ending with its block; an oath by order (no lumen), levies outside the band count, called by the horn, never saved; your regiment as levies (capped, a death costs its share, back to the model, no frozen regiment after a load); a colony from a writ (settlers, the way, the road, saved), pledged for good, made real clear of your builds; the empires' gate; march marks never near your builds. Cost: one pass over the orders every 20 ticks (a few block reads each); chest lists and station strength in idle time; levies and marks in the signs pass every 20 ticks and once an hour.

*Slices (status).* (1) living settlements and caravans: done (model, civ, caravans as horses near you). (2) standing, talking, followers: done (talk, gifts, spoken orders, pledges, pleas, letters; followers through the war horn). (3) writs, sigils, laws, work queue, messengers: done (sigil and sealing, lectern, carried posts, jobs). (4) warlords and armies: done in the model and near you (soldiers, sieges, the warlord in person). (5) scouts and maps: done (a spoken order with a blank chart or a writ "scout north" sends a scout; home again, a messenger brings you a drawn chart of their road, its land sketched by the generator, marked white for settlements, purple for held ones, black for a warlord's seat, red for hosts, an X for an old beacon place). (6) the wizard army and beacons: done (wizards raised in lit schools under school and light laws, levied or mustered by writ into regiments of your realm; a vanilla beacon on a full 3x3 frame at a site lights its ward, breaking it douses it; the sites call with the sacred choir; ten lit and a million wizards end the dark). A risen warlord takes a real castle of the generator near his seat (occupied or fallen first) as his stronghold. Light fights the dark: monsters spawn less near a settlement in proportion to its lamps, much less under a ward, hardly at all after the dawn. Tests: `test/realm.test.mjs` (model, civ, famine, war, escalation, a million soldiers, law, the work queue, beacons and the dawn, save/load, the Deep's registration, standing, the sigil, scale), `test/realm-live.test.mjs` (the system, linking, save/load, talk, gifts, spoken orders, sealing, a lectern, a beacon lit and doused, a scout's chart, a place's alarm, a host materialized and a soldier's death costing its regiment).

**Paused 2026-11-29 15:xx (Leif: "stop all foliage and fixing and everything... figure out the huge issues first... put everything on the backlog")**: only bugs, chunk loading/rendering, water visibility and performance are being worked on. Paused, to resume later in this order unless Leif reorders:
- Foliage: every plant/flower/crop/cane/fern/bush/mushroom as flat pixel sprites in the grass style (no 3D models); grass on all dirt types (sparse and short on paths, never bare); grass density back to the earlier dense carpet; ground cover (clover, weeds, pebbles, fallen leaves).
- Distant Horizons-style voxel LOD rebuild (keep only the bug fix part active: make the far view actually arrive on Leif's Mac, seamless transitions). Started and parked 2026-11-29 (shipped briefly in v0.53.53, rolled back to the tile system): `src/lod/secgen.js` (64 x 64 column sections of 2^L-block cells as DH-style vertical spans from the real generator, surface-only, downsampled level by level; real trees as voxels near, forest canopy far; atlas tile means x the chunk tints) and `src/lod/secmesh.js` (voxel faces, hidden-face removal, greedy merge within a chunk, 16-byte vertices, one shared index), shaders `SEC_*` in `src/lod/shaders.js`; not wired in. First render worked (horizon in 2 s from cache) but a section costs ~0.4-0.9 s to generate and 15-30 k quads (1.6 M triangles at the default level split), and the near canopy needs the real-tree pass; the wiring (lod.js, lodworker.js, tests, README text) is parked in `agent/dh-lod/`.
- GPU bird simulation (tens of thousands of birds, zero CPU round trips); natural flocks are done.
- Magical architecture (art reference 07): resumed and built 2026-11-29, see "Magical architecture" under Structures; open: lit windows in the sky castle keep, more slab-bridge shapes.
- Unique loot: built (resumed 2026-11-29), see "Unique loot" under Power; open: archaeology finds once brushing exists.
- Night look: simple pale moon with dark spots in an invented layout; night/day grade curves (deep colour, never lowered).
- Dark fantasy lore/landscape follow-ups: dark pine look for ordinary forests, mist in chasms, Thorn Circlet worn model.
- Gothic castles follow-ups: lit windows in curtain towers, share pine/dead-tree code with relics.
- Golem hitbox to 3.1 blocks; forest predators art done; cubic chunks done.
- Wood/textures follow-ups: doors, trapdoors, barrels, wool painters; 16 variants per block.
- Log rings at limb tips: an all-bark wood block per tree type.
- Ice rendering is glitchy (Leif 2026-11-29): check clear/packed ice shading, transparency sorting and the new ice sheen; fix after the rendering owner's current round.
- Tree branches sometimes broken (twig strips at chunk borders; rings at limb tips).

**Feature descriptions as given to the builders, 2026-11-29 (lead's words, kept verbatim)**

*Audio engine and city sound*
- A master compressor and limiter: glue without pumping.
- Your own sounds a little quieter: about 3 dB, especially steps on gravel. Enemies and the environment get more present.
- Less wet: a hybrid reverb built from early reflections, traced from the actual room geometry, plus a short tail. Long echoes only in real caves and cathedrals.
- A more powerful ray-traced engine: walls muffle sound, sound leaks through doors and windows, and distance and air soften faraway sounds.
- Villagers: far fewer "hm" sounds, only when greeting or interacting. Instead, each person makes soft sounds that fit their job and what they're doing: footsteps and chairs, cutlery and plates while eating, a murmur of chatter, hammers, saws, anvils and looms, quills on paper, turning pages, closing books, creaking ropes and cart wheels, rolling barrels and hooves.
- Living cities: market chatter, distant hammering, bells, animals in pens, wells and wagons. It all scales with how many people are around and what they're doing, coming from where it actually happens. Workstations and furniture make their own sounds too, like lecterns, bookshelves and looms.
- Emotional voices for everyone: people hum contentedly, laugh, sigh, sob, gasp and scream in raids; cats purr when content or petted, meow and hiss when afraid; dogs and wolves pant happily, yip, whine when hurt or left, growl at threats and howl at night; farm animals sound content or distressed. Driven by their real state, rate-limited and positioned, so a village sounds alive but not noisy.
- Checked by test: a city scene where the crowd and activity are clearly audible under your steps, and enemies are heard over everything.

*Echoes, the far field and the blast* (Leif 2026-11-29: "add a lot of reverb and make the creeper explosion louder; explosions and loud sounds need more reverb, like standard convolution laws"; "we need echo against mountains and realistic sounds and reverb in environments where that is suiting")
- `src/audio/echoes.js`: 32 far rays (16 directions x 2 elevations) out to 300 blocks over the loaded world and past it the generator's heightmap, a quarter every room probe (the whole land every 2 s). A big face (mountain, cliff, castle wall, valley side: tall, wide, square to you) returns one echo 2d/343 s later, softer and darker the farther, panned to its side; two facing walls flutter (repeats every 2W/343 s). With a tail that suits the place (open land a long low rumble, forest short and diffuse, valleys and mountains a darker roll, caves a huge dark tail to ~6.5 s, halls long and bright, under water muffled) it is one convolution impulse, rebuilt only when the echoes change enough to hear, crossfaded as you move (`audio.farState`).
- Every world sound sends by its size: footsteps by the ear 0.025, other world sounds 0.08 from their bus; explosions and lightning 1, thunder 0.9, bells 0.65, roars 0.55, a golem 0.45 (`BIG`, voice `o.big`). Everyday sounds stay dry, loud ones bloom.
- `blast()` (sfx.js), every creeper, TNT and fireball explosion: a crack (near), a sub boom, the body, debris rattle, a ringing roll, the recordings under it; +5.5 dB over before, heard to 256 blocks (later at 343 m/s, darker with distance), the beds and music dip ~10 dB for a moment. An ear ring after a blast right by you is optional (`audio.earRing`, off).
- Steps by speed (`audio/gait.js cadenceOf`): walking ~2.1 steps/s, sprinting 3.6, the left and right foot differ, sprint steps land heavier with a scuff, a long sprint brings the breath in; the camera bob dips on each step. Tests: `test/audio.test.mjs` echoes (delay vs cliff distance, flutter, plains silent, tails), `test/mix.test.mjs` the blast (+14 dB over a step, beds -12 dB, open tail 2.6 s, cave 6.1 s) and the step rates.

*Wind and mix*
- Howling only in storms, on high exposed ground in a gale and at narrow gaps in strong wind. Calm days get soft gusty air; in forests the rustling leaves carry most of it. Caves get a faint draught near the entrance that fades to nothing.
- Player action sounds and nearby creatures always sit clearly on top; wind, rain and ambience duck under them. Recorded sounds are loudness-evened so nothing jumps.

*Long-range water* (Leif 2026-11-29: "in real life rivers can be heard from hundreds of meters away, and water from a long distance, so it should be the same here to create the ambience")
- `src/audio/waterscape.js`: the world plan's water on a 16-block grid out to 480 blocks (nearest first, ~24 generator columns or 2 ms a tick, kept as you move); river channels found from the river field's gradient (centre, width, flow direction, speed), lakes and sea by their shores (the sea's exposure from the open water behind), waterfalls from the plan's springs by drop. Every half second: a river is a line source of three emitters along the real course (spread wider the further you are) that slides with you, a second river, the two loudest falls, the nearest lake shore, the surf at the nearest shore and one along the coast (raised by wind and storms). Line law 3 dB per doubling (rivers, surf), point law for falls and lakes, a smooth reach fade; the air takes the highs (4 kHz at 50 blocks, 2 kHz at 150, 1.2 kHz at 300) and the far take plays a little slower, with a synth brown-noise body under far big water; hills between hide and darken it (a heightfield ray over the grid), walls when near (propagation.js), rooms and caves by their openings. The water beds together stay under -31 dBFS, a soft bed 8+ dB under a footstep; near the water splashes join. `test/water.test.mjs` (river at 50/150/300 blocks: -35/-40/-43 dBFS; behind a hill -17 dB and dark); `audio.report().water` shows the sources.

*Underwater*
- Real recordings (hydrophones, whales, bubbles, currents) reworked through our own Rust synth chain. Sunlit shallows: fizz, clicks, waves lapping above. Open ocean: vast drones and distant calls. The deep: rumbles, metallic groans, eerie swells, tied into fear. Caves: close drips. Kelp rustle, vents hiss near lava. Bubbles in bursts as air runs low, trails when swimming fast, from mobs, pops at the surface. A muffled heartbeat when deep, swimming strokes, a breath out on surfacing. Underwater music moods: calm shallows, vast ocean, deep dread.

*Chunk rendering*
- Hard tests on debian: long flights and circles, teleports far away and back, digging and building bursts, caves, day and night, settings changes, re-entering the world, returning after the tab was hidden.
- Every glitch captured with screenshots: holes, black sections, stale meshes after edits, flicker, seams, wrong light, memory growth and frame spikes.
- Fixes at the root, in the chunk lifecycle where generation, lighting, meshing, edits and unloading race each other; each bug gets a test.
- No visible change while a chunk rebuilds: the old one stays until the new one is ready.
- In place (2026-11-29, src/world.js): solid blocks draw with a shader that never discards (tile GPUs like the M1 skip hidden pixels again), a column fading in uses a separate dither material until its fade ends; sections no line of sight reaches through air (sealed caves under you, the surface over your cave) are not drawn (`cull`, `?cull=0` off); a group's new light volumes go up over frames before its mesh swaps in (`?stage=0` off); columns beyond render distance + 3 are dropped with their light slots, instant-edit meshes and the workers' cached meshes, and a column stuck with blocks but no mesh is asked again. Tests: test/cull, test/evict, test/lifecycle. `game.world.perfSample().held` / `.ready`: what is held and section-ready latency.

*Generation speed and reliability*
- Plan each region once and share it across workers; the hot loops (noise, terrain, caves, section fill) in Rust, one call per section; skip empty sections early. Target 10x faster in new areas.
- The generated world stays exactly the same, proven block by block, so the shared world never gets seams. New generator paths stay off until proven.
- Never stuck waiting: stalled jobs retried, crashed workers restarted, your own chunk first, more workers on the Mac, generated chunks saved in the browser, and if the ground isn't ready you're held in place behind the loading screen.

*Far view*
- Terrain to the horizon with true mountain silhouettes and beautiful colouring: snow caps, rock faces, forests. Several detail levels, each tile one merged mesh.
- Castles, villages and settlements far away, built at lower resolution so their real shapes show 1 to 3 km out, with walls, towers, paths and bridges.
- Far lights at night: windows, lamps, braziers and torches glow across kilometres.
- No flicker or stutter: a tile never disappears; the old one stays until the replacement is ready, then swaps in one frame.
- Acceptance shots: a castle and settlement 1-3 km away by day and at night, mountains to the horizon, a flight with no flicker.
- Gradual, no giant blocks (2026-11-29, Leif: "the LOD terrain in the distance with the huge blocks looks very bad; it has to be more gradual ... with simulated textures. And the trees are huge"): every cell size has its own ring on desktop (2 blocks to ~384, 4 to 768, 8 to 1 km, 16 to 1.5 km, 32 to 2 km, 64 to 4 km ...; `SPLIT` in src/lod.js, `splitOf` in src/lod/shaders.js). Columns stay cubes while they are a few pixels wide; a 4+ block column that would draw wider than ~3 px slides with distance into a smooth surface with blended colours (no pop, no extra triangles). Simulated block textures in the shader (`simTex`): texel grain, per-block variation, 4- and 16-block mottling picked by grass / stone / sand / snow, each scale fading at the pixel footprint. Forests beyond the real tree boxes (cells of 8+) are one canopy layer at height x cover, never giant crown cubes. Degenerate faces no longer give NaN normals (the black specks by day).
- Voxel steps only near, smooth far (Leif: "you shouldn't even notice the pixelation"): LOD columns are cubes right beyond the chunks and blend by distance alone (160 to 320 blocks) into a smooth surface with unfloored heights and per-corner normals; distance-only so a tile and its parent always agree (no swap pops). Texture octaves fade before they shrink under ~3 px (no sparkle while moving). LOD heights equal the voxel heights (lodSample.h = column height within 1 block); tree boxes are crown-area sized.
- Real 1:1 castles and villages far away (Leif: "real 1:1 castles in the distance, not these ugly LOD castles which are blocky"; "preload castles and structures in the distance"; "Why do we need 600k triangles for something miles away? ... I meant 1:1 but still optimize it"), `src/lod/farstruct.js`: the LOD worker preloads every structure within 3 km, landmarks and the view direction first (`structures.js siteSections`: the site's real blocks from plan.emit, interiors no ray from outside reaches filled dark, its own lamps' block light; cached in IndexedDB) and meshes it there with the chunk mesher and atlas (`src/lod/farmesh.js`) at the voxel resolution its distance needs (`lodworker.js SITE_LEVELS`, 10 % hysteresis): the real blocks to 400 m, then 2, 4 and 8 blocks per cell, chained 2x reductions where a cell takes the block most of its sky-facing blocks are and trunks survive as thin runs, so it stays the real castle. The big castle with its town near spawn (seed 7): 296 k quads 1:1, 74 k at 2, 15 k at 4 (30 k triangles beyond 1 km), 2.7 k at 8. Only exposed faces exist; crowns are one shell. The main thread only uploads (a slice per frame, `src/lod/fardraw.js`), draws with the chunk material patched to the LOD pass (`src/lod/farvert.js`, checked by glcheck), hides it per chunk where the real chunk or the surface ring shows it, and cross-fades a level change with a complementary dither (old stays until the new one is on the GPU). Lit by their own lamps, and the night light points are those lamps. Desktop only; `?nofarstruct` turns it off.
- Real-block surface ring (Leif 2026-11-29: "pregenerate and load all trees and mountains and the complete surface layer too as detail ... the trees still look bad, so we should render and pregenerate and render all paths before their chunks are loaded"), `src/lod/farsurf.js` + `src/lod/surfgen.js`: beyond the loaded chunks out to 480 blocks the ground is the real blocks, 64 x 64 patches generated in the LOD worker by the real generator (`genOverworld`: terrain and cliff faces, roads and paths, fences, flowers and plants as cutouts, the real trees with their trunks and leaves, villages; caves are not carved, water is left to the LOD water surface), cut to the surface shell, cached run-length coded in IndexedDB (~30-80 KB a patch), meshed by the chunk mesher at 1 block per cell to chunk radius + 64, 2 to + 192, 4 beyond (a patch: ~25 k, ~5 k, ~1 k quads). Nearest and faced first; it waits while chunk streaming is busy. Hand-overs: a patch dithers in over the LOD terrain, which folds away under it once it is in (the LOD chunk mask is RG now: red chunks, green ring; only the LOD water stays under the ring); a level change cross-fades; a loaded chunk dithers in over the patch and the patch hides there; edge columns carry 3-block skirts so patches of different levels never crack. Beyond the ring the LOD trees (to ~768 blocks) are the real tree shapes at a few blocks' resolution: a trunk, a broadleaf crown as a wide mass under a turned dome (octagonal outline), a conifer as three narrowing tiers with a point, never a blob or a column. Desktop only; `?nofarsurf` turns it off. Generated outside the view (Leif 2026-11-29: "trees and light should generate outside the view"; "the surface 1:1 before real chunks load, just like we did for castles"): the ring has its own LOD worker when there are two (an M1 gets two), every patch all round is asked for in the order it will be needed (distance from where the player will be in 4 s, weighted mildly by how far the camera must turn: in view 1, behind ~1.45), and a pre-generation band 96 blocks beyond the ring (more along the way the player moves) has its shells generated and cached (memory run-length coded, IndexedDB) but not meshed, so a patch entering the ring only needs its mesh. The ring worker takes previews but no exact far tiles; with one LOD worker exact tiles take turns with one ~30 ms background slice; while chunk streaming is busy the ring keeps a quarter duty (30 ms work, 90 ms idle) and the rest of the background waits. Real blocks 1:1 out to chunk radius + 208 (`?surf1=N`; the first 48 blocks with the chunk's own leaf faces), 2-block cells beyond. Real light (`surfgen.js patchLight`): the chunk lighting itself (light.js sky beam + flood, coloured RGB block light, same filters) over the patch and 15 blocks of its neighbours' shells, so lamps, torches, lanterns, campfires, braziers, windows and lava light the far ground exactly as the chunk will, across patch borders; meshed in packed RGB (`editmesh.js meshLocal` 65536 flag) and drawn with the chunk material (its flicker field included). Each patch's emitters (level 6+) join the night light points with their block's flicker kind (`lv + 16 * (kind + 1)`, lod/shaders.js). Where the chunk material is volume-lit, far meshes come in its tile encoding (tile id + tile-local uv, vertex light with shade x AO > 0 so the volume is skipped: per-block variants, turns, tints and leaf tones as on the chunks; `?nofartile` turns it off) and flat-lit coplanar faces are greedy-merged (`farmesh.js mergeQuads`: ~5-15 % fewer quads on forest ground, where AO varies corner to corner). Uploaded geometry drops its JS copy. Measured in `game.lod.surf.stats`: `ready` (ms from a patch first being wanted to shown, p50 / p95; `late`: patches the camera saw before they had anything to show; pre-generation p50 / p95), `work` (worker ms per patch: gen / light / mesh), `lights`, `quads`, `levels`. Node: a patch ~0.2-1.4 s to generate (16 chunks), its light 60-110 ms, its mesh 75-180 ms 1:1, 25-80 ms at 2.

*Sky and clouds*
- Real cloud formations: clusters, cloud streets, gaps, towering clouds, flat decks, high wispy cirrus, storm clouds with anvils when it rains; varied in size, height and density.
- Clouds that evolve: they grow, merge and fade over minutes, shear in high wind, and follow the weather from clear to building, overcast, rain and clearing.
- Lighting: silver linings, dark bases, sunset colours on undersides, moonlit clouds, lightning flashing inside storm clouds.
- The sky: realistic atmospheric colour, a sun with a halo, golden and blue hour; at night twinkling stars, the Milky Way, a bright moon (~7 degrees, real-moon greys, our own seas and craters) with phases and a corona (sky.js MOON); rain and snow darken and drain it.
- Rock-stable frame to frame (no sky flicker). About 1.5 ms on the M1.

*One look*
- The Performance and Looks modes merge into one look: the default, what screenshots and the Mac show. Quality settings change only cost, never style.
- Cinematic HDR even on low settings: a filmic tonemapper that stops clipping and washing out colours, a real range from bright sun to deep readable shadows, a movie colour grade, glow only on highlights.

*Lights*
- Real colour temperatures: lava and magma deep orange (1500-1600 K), campfires warm amber (1800 K), torches amber not red (1900 K), candles soft amber, lanterns warm white-gold (2500 K), glow lamps warm white (2700 K), crystal light neutral warm white (3400 K), soul fire and every soul torch, lantern and campfire soft cool blue, every lit candle 2000 K whatever its wax colour, real red only for truly red lights (glimmer, the spawner cage). Dim light fades toward a soft warm neutral; overlapping lights blend; the overall emitter strength (`torchLight`) is near neutral so it never tints the colours redder.
- Living flames, never a sine wave (Leif 2026-11-29: "revised with more noise and less sine-wave look ... bloom and lights and make it look amazing, efficiently"; `src/flicker.js`): every light flickers on its own layered, band-limited noise (slow drift ~0.4 Hz, flutter ~2 Hz, a faint crackle, now and then a gusty dip), seeded by its block position so neighbours never pulse together; lanterns barely move (the glass shields the flame), candles gentle, torches livelier, campfires strongest, coals and lava a slow churn, crystals and portals only breathe, lamps steady; about +-5-12 %, never a strobe. The same bits run in JS and GLSL, so a flame's own glow, the light it throws (traced lights, the held torch) and its halo pulse together; the flood light grid gets it on an 8-block lattice (one texture fetch), distant LOD lights too. Glow (`src/post.js` Glow): Karis-weighted bright pass (no shimmering sparkles), dual-filter chain, cubic B-spline upsampling (round halos, no square steps); dim emitters (candles, glowing ores, crystals, glow moss) glow only in their bright texels; halos in the night air round the nearest 32 lights (`src/render/vibrant/halos.js`, one draw, voxel-ray occlusion, eased).

*Particles*
- Pixel-art particles that fit the game instead of small colourful round dots: block-break shards in the block's own texture, smoke puffs, flame licks, dust, drifting runes. They take the scene's light, move naturally, come in restrained numbers. Magic is subtle and mysterious, never confetti.
- How (2026-11-29, `src/particles.js`): one instanced, alpha-tested renderer for every particle (one draw call, no sorting, composites right with water and glass, cheap on phones); 8x8 pixel sprites from a procedural atlas (shards, 3-frame smoke, 3-frame flame, dust, sparks, drops, splash rings, bubbles, stars, snowflakes, leaves, petals, 8 runes, wisps, motes, ash, moths, hearts, glints, gloom) or a 4x4-texel window of the block's own texture for break and dig chips. Lit by the light field where they are (dark at night, warm by a torch); emissive ones kept near 1-2x so the bloom stays a soft glow. Motion: gravity, air drag, buoyant smoke, wind flutter, a slow swirl round the source for magic, spin for leaves and runes; chips shrink, sprites dissolve texel by texel. Emitters: `chips`, `puff`, `burst`, `crit`, `sparks`, `knock`, `sweep`, `smoke`, `flame`, `ember`, `runes`, `motes`, `wisp`, `gloom`, `glints`, `hearts`, `spark`, `splash`, `bubble`, `drop`, and `emit(o)` for anything else. Magic (benches, shrines, portals, the unseen) is runes and slow dim motes; evil is dark smoke off the ground and the body, not red confetti. The last round dots are gone (2026-11-29, second pass): a mote is a 2-frame pixel glimmer (a tiny cross twinkling down to one texel); every magic colour goes through `mute()` (pulled toward its own grey, at most 1x); `spark(colour)` turns warm colours into embers and cold ones into glimmers; a saturated `burst` (potions, spawns, magic) is capped at 12 and half of it a slow lit mist; potion clouds, brewing and elixirs breathe `mist`; rain falls as pixel streaks and snow as turning flakes (weather.js); lightning is a column of bright streaks; the totem is a few gold glints. The enchanting table: within 5 blocks, glyphs lift off the bookshelves of its ring and arc down into the table (`glyphFlow`, ambientfx.js `enchanting`).
- Water splashes (2026-11-29, Leif: "Minecraft splashes in water when I jump in, and for items"; `src/splashes.js`, `particles.js` waterSplash / waterPip / waterDrip): whatever enters water from above (the player, mobs, dropped and thrown items, arrows, primed kegs, falling blocks) throws a classic burst of small blue-white pixel drops up and out that fall back into the water, foam flecks and a ring on the surface and, for bodies, a few bubbles under it; size and count scale with the impact speed and the thing's weight (2-20 drops). Nothing splashes when first seen in water or per bob at the surface (0.25 s dry first). Fast swimming at the surface trails drips; rain on open water makes tiny pips (it used to ring the lake bed). Sounds: the 'splash' / 'dive' recipes sized to the impact for mobs, items and blocks (the player's own stay in audio.js and ambientfx.js diving()). Tests: test/splashes.test.mjs.

*Grass and leaves*
- A particle system: hundreds of tiny blades per block, each its own shape (height, width, curve, lean, taper, colour, tip), fixed in the world, never turning with the camera; built on the GPU from position; thinning with distance into the block's colour.
- Every blade sways on its own (own stiffness, rhythm, timing), bending along its length; gusts travel across the meadow in waves; strong in storms, almost still on calm days; blades bend away from you and mobs.
- Flowers, ferns and tall grass in the same system. Leaves: natural colour variation per tree, see-through ragged edges, shading inside the crown.

*Hand, player and mobs*
- The classic first-person hand (src/fphand.js): the blocky skin arm when empty, held items alone, placed and animated by a port of the classic first-person matrix stack (swing arc, eat, bow draw, equip, arm sway); a well-made player skin of our own design; the inventory character's head follows the mouse like early Minecraft.
- Monsters in evil zones: brighter glowing eyes (red overworld, gold Ember Realm, violet Void), up to 15% bigger, a dark corrupted tint, black motes, more groans.
- The creeper-like mob: footsteps, a clear positional fuse hiss, hurt and death sounds.

*UI*
- Medieval theme: carved stone panels with iron studs, plank buttons with brass nails, iron-bound slots, parchment books, gold headings, a wooden hotbar rack. Pixel-art icons for all tools, weapons and armour. Living items: eyes blink, compasses wobble, potions bubble, evil items smoke, enchanted items shimmer. No visible fear meter or stat numbers: meters are pixel icons; the level shows only at the enchanting table.

*Settlements*
- No structure stands alone: every building tells a story with what kept it alive around it (water, food, fuel, paths, neighbours, graves, tools), composed like art with trees, hedges, terrain and views. Furnished rooms with purpose, basements, working stairs, secret tunnels behind paintings, hidden armouries, escape shafts. Settlements around castles and ruins: markets, endless wells, farms, pens, stables, wagons, mines, workshops, parks, statues, graveyards, orchards, lanes, bridges; good, evil, peasant and royal styles.

**Leif's play notes, 2026-11-28 (queued; do in this order of groups)**

*Raids, AI and villagers (biggest pain)*
- Raids: exact classic raid balance; only villages big enough (classic rules, bed/villager counts) get raids; a lone house you shelter in must never get a 30-raider raid that never ends; raids end after their waves; totems of undying drop from evokers like classic (none dropped in a whole raid).
- Iron golems: villages spawn them by classic rules (and a lone villager can still get protection with proper balance).
- Enemy AI, pet AI, villager AI and raid AI are all still very bad: test them in real generated villages full of blocks (fences, doors, slabs, stairs, crops), not empty arenas, and measure real progress. Add a test that NPCs can climb 1-block steps and wedges (they get stuck now).
- Villagers open doors (they jump next to doors now); shorter villagers; less creepy: no spawning right behind the player and staring; faces must not read as black boxes with two eyes at night (lit faces, classic big-nose look).
- Every mob's steps make sounds (per foot), plus ambient animation sounds and action sounds; mobs can't sneak up silently.
- Knockback must act exactly like classic (currently "hilariously bad").
- Poison with levels and kinds and danger levels; it must not always take you to 1 heart (classic: poison never kills, levels set the rate).
- Sleeping: no "not now" tooltip; chat message like classic ("You may not rest now; there are monsters nearby", etc.).
- Home energy: a good house rarely attracts raids or monsters (its good energy fights them off); an evil house makes the monsters your side.

*Names and classic numbers*
- Call enchantments, items and Nether things by their Minecraft names (Sharpness, Smite, Protection...; our own art).
- Experience levels work exactly like classic (XP per level, costs).
- Golden food (golden apples etc.) gives classic effects.
- Ores: iron more common, copper a bit less, lapis and diamond found across a wide depth range (not only deep), diamond still rare with classic per-chunk values.

*Enchanting and crafting magic*
- Enchanting: no stacking limits for special enchants (Fire/Blast/Projectile Protection stack with Protection; Smite/Bane with Sharpness: "it's magic, it shouldn't be limited"); Smite (ex Gravebane) goes on a Sharpness sword.
- Crafting-table effects are a separate system from the enchanting table: a freshly crafted (even crafted-enchanted) item can still be enchanted at the table.
- Power grows with play: the more you have enchanted, the more enchanted gear and books and bookshelves and magical items are placed near, the stronger enchants become; crafting in a powerful home can enchant even a stick, and things crafted from it inherit its enchants; crafting enchanted things costs a few levels; cooking in a high-power home gives meals abilities. Personal power and experience, haunted/evil/good magic, candles and valuables all feed it.
- No numbers anywhere about power (enchanting table, tooltips): only lore and the feeling that it gives power; no "... and more" in the enchanting table: make it mysterious.
- Lore on everything: every item has where it came from and its story, and that decides what it does (a warlord's bone given to your dog makes it stronger; intuitive: a warlord's bone beats a demon's feather); browse units in a stack like books (level, rarity, origin per bone); no nonsense stat labels like "charged bone".
- Stacks in crafting: craft an enchanting table from book stacks (consumes them naturally), same for every stack; smelting an ore stack gives a smelted stack (many ores at once, each unit's properties kept).
- Bookshelves: crafting one from enchanted books keeps those books and their stats; you can take them out and insert new ones; empty when all are removed; right-click opens only with an empty hand or sneak, and placing a bookshelf must work normally (now a menu opens instead of placing).
- Double chests must render joined in the world.

*Cooking (Farmer's Delight scope)*
- Dynamic cooking: invent recipes from ingredients and their abilities (gold in a burger gives stronger effects, balanced), eat many more things; every feature of Farmer's Delight (cutting board, cooking pot, skillet, stove, placeable meals, rich crops, feasts) on top of vanilla and our dynamic system; new textures and sounds for all of it; crops and food remade to look edible and delicious.

*Structures and worlds*
- Procedural buildings: much more thought and decoration; nicer surroundings (flowers, bone-mealed gardens), active farms.
- Stronghold: complete makeover: multi-layer gigantic ancient civilisation (throne rooms, kitchens, libraries, war rooms, halls), fully decorated; new end frame and portal textures and effects; medieval lanterns and lighting (the current lantern looks bad).
- Nether fortress ("nether stronghold") complete makeover too.
- The End: much more polish, every Minecraft End structure (cities, ships, gateways, pillars, the dragon fight) and many more biomes.

*Sound*
- Room transitions remastered with ray tracing: map whole rooms, decide by traced paths how much rain and outside you hear; every block matters.
- Water: many more sounds and much more ambience.

*Look*
- Grass fully covering the ground: the GPU particle grass (`src/grassfield.js`, Options "Grass Field": Full / Some / Off, phones Some): hundreds of tiny world-space PIXEL-ART blades per grass block (256 at your feet, 64 at 6 blocks, 16 to 32 blocks, then shrinking into the block colour): each blade is a column of world texels (1/16 block, never under one screen pixel) rooted on the block's 16-texel grid, a whole number of rows tall, its lean shifting rows by whole texels (a stair-stepped pixel shape) while wind and pushers slide the hard-edged rows smoothly (the meadow sways together in gust waves, no stepping), with four flat colour bands root to tip and hard pixel edges (one quad per blade, the fragment keeps the blade's texels; no smooth triangles); every blade its own shape from a hash (height, width 1-2 texels, lean, curve, brightness, hue, dry tip, stiffness, frequency, phase), generated in the vertex shader from the instance id and a per-column surface map (no per-blade CPU work), biome-tinted with soft warm / cool swathes of value noise, lit once per blade like the terrain (sky, key light x contact shade x cloud deck x Vibrant shadow, torches, fog), short blades darker in the shade of the tall ones, each blade bending in travelling gust waves plus its own flutter (the weather's wind), bending away from you and mobs; tall grass, flowers and herbs are blades of the same system. Three instanced draws (~150k instances Full, ~26k Some), each instance rejected in the vertex shader as early as it can be (ring band, ground type, height band, view frustum) so only the blades on screen cost anything; the old CPU tufts stay for Off. A block edit (break, place, a block set on the grass, water flowing over) rescans that one column the same frame, so blades vanish and return at once. Every swaying cross plant (flowers, tall grass, ferns, saplings, crops, shrubs, reed / cattail / cane stacks up to 4, hanging vines up to 8 under leaves and in caves) within 24 blocks (12 on Some) is drawn by the same field from its own block tile as two crossed pixel quads: a stack bends from its base, a strand swings from its anchor, the same gust waves and pushers, and every texel column of the tile sways on its own phase (hard pixels, smooth motion); the block stays for collision and interaction and the chunk shader skips its cross quads in the columns the field covers (per-column plant texels shared with world.js), the far edge cross-fading by the same dither. Still chunk-drawn: static cross plants (mushrooms, crystals, webs), wall vines, underwater kelp / seagrass. Leaves: every crown its own tone (value noise, warm against cool), chipped block corners for ragged silhouettes near, gaps always see-through near (fast leaves too) and only far gaps dithered shut with a mid leaf tone (never near-black), a little darker low inside the crown. Butterflies and similar particles.
- Tree leaves are ONLY particles (Leif 2026-11-29: "use the new foliage system for the leaves of trees instead of just blocks"; "no block leaves should be rendered ... connecting branches in a nice way"): the GPU leaf field (`src/leaffield.js`, Options "Leaf Field", follows Grass Field; phones Some) draws every leaf block of every loaded chunk column as small pixel-art leaves generated in the vertex shader (full: 14 per block at your feet, 7 at 16 blocks, 3.5 at 32, 1.5 from 64 on, growing with distance so far crowns keep their mass; Some 8/4/2/1; four draws by chunk distance, budget 200k / 50k leaf blocks). Each leaf: hashed place, pushed up to 0.3 past the open faces and pulled in at convex corners (soft round crowns), a pointed lens with a midrib / a round leaf / a 3-needle tuft for conifers, texels from the species tile, biome tint and the per-tree tone; lit once per leaf (sky light, sun through the canopy with a sun side, crown shade, warm rim); crown patches sway with the grass field's gusts, leaves flutter and flip. Branches: ~40% of the leaf blocks 1.8-5 from the tree's nearest log get a bark-textured strip from the log to the leaf mass (tapering, its tip swaying with the crown). The chunk shader never draws leaf faces in the columns the field covers (`leafFR` / `leafCov`, 128 x 128 chunk slots, set exactly while a band draws the column); a column over budget keeps its faces; past the loaded chunks the far ring / LOD canopies. Edits rescan the column the same frame.
- One renderer per foliage spot (Leif 2026-11-29: "there are some duplicates of foliage"): grass.js blades step aside while the plant layer is on (`bladesYield`; they had drawn the same tall grass / ferns / flowers as the plant layer); stacks (cane, reeds) and hanging strands bend as one stalk (no per-column sway, the segments always meet); flower heads sway as one sprite (only the stems sway per column: no more barcode flowers); test/leaffield.test.mjs counts the renderers per leaf / plant spot.
- 3D modelled plants (Leif 2026-11-29: "modelled leaves; grass too needs 3D leaves, and mushrooms need to be 3D ... use our foliage system"; `src/plantmodels.js`): within 16 blocks (Some: 8) every mushroom, flower, fern, bush, dead bush, crop and reed / cane / cattail stack is a small procedural VOXEL model instead of two crossed quads: mushrooms stem + cap + dome (ink-cap cones, chanterelle funnels, flat caps, spotted toadstools; 1-3 per cell; glowing kinds emissive), flowers a 1-texel stem, two tilted leaves and a 3D head (petal disc with a centre, cup / bell, ball, spike of buds, star; clumps of three; tall flowers two blocks), ferns 5-7 fronds of three bent flat segments with a comb of leaflets, bushes leafy voxel clumps on twigs with berries / blossoms, dead bushes branching twigs, crops by growth stage (grain stalks with leaves and ears, leafy root tufts with a crown, cabbage heads, ember-wart nubs), reeds segmented stalks with node rings, leaves and cattail heads. Colours come from the block's own tile (sampled once from the atlas), tinted tiles take the biome tint; per-instance variation from a seed; wind and pushers shear each vertex by height. One instanced draw of the listed plants x 24 boxes x 3 camera-facing faces; detail parts drop at 6 / 12 blocks; the plant layer's crosses take over at the edge by dither; the chunk shader skips the still crosses (mushrooms) it covers.
- Ground cover and grass-block families (`src/groundcover.js`, `GROUND` in `src/grassfield.js`): fallen leaves (many under trees, biome-tinted toward autumn browns), petals near the flower patches, twigs, pebbles, pine needles on podzol, spore dots and button caps on the mycelium-likes (spore / fungal / violet turf), glowing ember flakes and ash on the nylium-likes (ember / glimmer turf), snow clumps on snowy grass, straw on dirt and withered grass: tiny pixel sprites lying flat or propped at an angle, up to 4 per column within 14 blocks (Some 8; ~3k instances, vertex-rejected). Each family has its own blades too: lilac-grey fuzz with glowing spore stalks, wiry crimson / teal wires with ember tips, straw-coloured withered grass, frost-tipped snowy grass, moss sporophytes; grass blades grow in clumps of varied shape (fans, domes, upright tufts).
- Leaves: every leaf block mirrors its texture by its own hash (4 looks per tile, all faces); far canopies keep ~30 % of their gaps (never a solid mass). Still several opaque leaf types in the artwork; rethink tree and leaf artwork so leaves look natural and non-repeating.

**Bugs (fix first)**
- Session decay (Leif: reloading fixes the block ghosting and the chunk delay): something accumulates over a session and slows edits and streaming until a reload. Suspects: worker heaps growing (pinned sections copied into every worker, region caches never trimmed, ~300 MB per worker), the merged re-mesh map / job-id map / out map growing, the 2x2 group re-merge cost growing with uploads, light-volume slot queue, MP section-hash work, audio buffers. Find it for good: record per-minute worker heap, queue/merged/out map sizes, edit-to-visible latency and section job time in perf samples over a 30-60 min session; add a soak test (long scripted walk + digs) asserting these stay flat; then fix the leak/growth.
- Player-built end portals (Leif): in creative, placing 12 end portal frames in the classic ring (facing inward) and filling them with eyes must open the portal, exactly like classic; frames must be placeable with the right facing, and an eye inserted into any complete ring lights it.
- Stronghold portal room missing (Leif): a stronghold generated entirely underwater and its end portal never spawned. The portal room must always generate and always remain: strongholds placed underground below the sea floor (never flooded), the portal room guaranteed in every stronghold (placed first, other rooms fit around it), water and caves never carve or flood it (pinned like player builds), and a test that every stronghold on several seeds has an intact portal frame with 12 frame blocks.
- Ember Realm mob balance (Leif: "the worst balanced mob"): the flying demon mobs come in hundreds, are stronger than a ghast and can't be hit with a bow. Bring them to exact classic balance: ghast-equivalent health, damage, fireball speed and hitbox; classic Nether spawn caps and rates (ghasts are rare in open areas: about 1 per large open space, not swarms); hittable with arrows (hitbox, flight height, no dodging that breaks bows); other Ember mobs checked against their classic counterparts too.
- Ember Realm exact Nether balance (Leif): the same spawns, mob caps, difficulty scaling and piglin bartering/trading tables as the classic Nether, and all five classic Nether biomes (Nether wastes, crimson forest, warped forest, soul sand valley, basalt deltas) with their own mobs, plants, fog and sounds (our own art and names). One deliberate exception: finding ender eyes and strongholds is easier than classic (that grind is boring): e.g. more endermen/eye ingredients, more or closer strongholds, clearer eye guidance.
- Ember Realm = classic Nether parity (Leif): every Nether mob with exactly the classic behaviour, stats, spawn rules and drops (ghast, blaze + blaze spawner in fortresses, wither skeleton, piglin, piglin brute, hoglin, zoglin, zombified piglin, magma cube, strider, enderman), and every Nether structure (fortress, bastion remnant in its variants, ruined portals, fossils) with classic layout logic and loot tables; our own names, models, textures and sounds (no copied Minecraft assets), mechanics and balance identical.
- Eye of Ender equivalent (Leif): the eye must lead to the stronghold's portal room itself (target the end portal frame position, not just the stronghold's centre or nearest corner); the thrown eye doesn't render in mid air; it must fly up and toward the stronghold like classic (visible item with particles trail, hover, then drop or shatter) with classic sounds (throw, flight hum, shatter/drop), and end portal frames filling with the eye sound.
- The Ember Realm must feel horrifying (Leif): sound effects everywhere (distant wails, screams, lava roar, ghast-like cries, crackling, low drones), death and evil all around (bones, ruins of the dead, dark shrines, embers and ash), heavy and oppressive, while staying classic in difficulty.
- Dark chunks sometimes, and they can't be entered (invisible wall): likely a column drawn from a mesh whose block data and light never landed on the main thread (world.get -1 = solid), the same family as the old column-border bug; the job-id/merge changes in v0.50-v0.52 are suspects. Top priority.
- Chunk reloading must be instant (Leif): any re-mesh of a chunk (edits, light, water, neighbours, returning to an area) swaps in without a visible gap, delay or flash; edited sections update the same frame (cheap single-section instant path without stutter, previous geometry kept until the new one is in).
- Buckets through water (Leif): with a bucket you can't pick up a water source when other water blocks (flowing water) are in front of it; like classic, the bucket ray must pass through flowing water and stop at the first source block (and place against the block behind flowing water).
- Ember Realm portals (Leif): (1) the portal frame and its surface must look much better (animated swirling portal texture, glow, particles); (2) the travel animation and sounds (approach hum, entering swirl, arrival) need a lot of polish; (3) the linked portal built on the other side may use no more obsidian than the player's own frame (no free obsidian platform around it; classic only adds a small platform when needed, and if one is needed it must not be obsidian you can mine for free, or it uses the same block count).
- Some houses have no door (structgen: doorway blocked or the door never placed).
- Nature first (general rule, Leif): terrain, rivers, lakes, coasts and cliffs are laid down first and are never overridden; every structure (farms, houses, towns, roads, castles) is placed afterwards around them and adapts to them (no farm on top of a river blocking it: skip, shift or bridge it; follow banks, terraces and slopes). Add a test that no structure footprint covers river or lake water cells except bridges and docks.
- Chunk jobs fail in the worker: `Cannot read properties of undefined (reading 'maxTop') at _slice` (column cache outlives its surface record after 512 columns). Fixed in the working tree, not yet published: worker regenerates such columns and retries failed jobs (`test/jobretry.test.mjs`). Proper fix still open in `src/worldgen.js` `_surfOf` (lead.emberwild's file): drop the `_cols` entry when the record is missing.
- "World not playable after 60 s" loading stalls: fixed in the working tree, not yet published (every worker job answers; unanswered columns are re-requested after 20 s). Needs smoke + full suite before publishing.
- "Countless rendering bugs": collect specifics (water edges, seams, flicker); the white flash on chunk reload and water flow glitches had fixes in v0.46.x that are unverified in play.
- Stutter while exploring and in caves: render submission (~11 ms CPU/frame), worker message handling and GC still open; the named spike tracker in perf samples shows what is left.
- World "shifting" when removing a block (instant edits are now opt-in, `?instant=1`).

**Saves**
- Backup list in Options and on the title screen (the server register and `/restore world [minutes]` already work).
- A section not yet loaded when you build next to it is pinned later, from whatever the generator makes then.

**Sound**
- Breaking and placing (Leif): the moment a block is successfully broken or placed needs a louder, bassy thud (separate from the mining hits), by material.
- Wind refined: better sounding, and quieter and duller where trees, walls and terrain cover you (sheltered by foliage, in valleys, behind buildings).
- Wind is heard through walls inside rooms sealed in rock (Leif): outdoor beds (wind, rain, birds) must reach the listener only through real openings: an acoustic simulation that traces rays through the voxel grid and finds the paths from the outside air to the listener (portals: doors, windows, cave mouths), with gain and filtering by path length and opening size; a sealed room hears no wind, a cracked door lets a thin draught through.
- Rust/WASM mixer in an AudioWorklet: at least 10x the voice budget (640-1000+ voices), no content cut for performance (Leif's rule). Prototype in `core/wip/mixer` (not built into the core): 1000 voices mixed cleanly at ~3.0 ms per 128-frame block on loaded ops-1 (target 1.5 ms), not wired into the engine yet.
- Far-calls crash (`this.far.tick is not a function`) fixed in the working tree (renamed to `farCalls`), not yet published.
- Arrow chain (draw, release, Doppler flight, per-material impacts, skeletons).
- Real rain recordings with roof, leaf and puddle layers; doorway-distance filter opening.
- Sword swing sounds; hurt sounds by damage cause (fall, fire, hit, explosion); darker, lower ambience beds.
- Check the +4.4 dBFS peaks in the offline reel against the browser.
- Spatial sound everywhere (Leif, 2026-11-27, for when usage resets): every sound has a location and moves; ambience is built from many positioned sources spawned around the player in 3D (wind gusts that shift strength, direction and character like real wind, water drops at real drip points, birds, leaves), changing as the player moves; reverb and convolution update instantly (same frame) when entering or leaving a structure, traced through the voxels like light (per-source and per-listener acoustic rays: occlusion, early reflections, room size), never a slow fade.

**Look and performance**
- Textures (Leif): bricks and cobblestone need much better textures (classic-readable, balanced contrast, cartoony-crisp; check the whole stone/brick family: stone bricks, mossy and cracked variants, deepslate/darkstone bricks, nether bricks).
- Generation statistics in game (Leif: "we need statistics back for development"): an F3/dev overlay (and in perf samples) with per worker: jobs queued/in flight, ms per section split into terrain / caves / flora / structures / region planning (plan tiles, towns, roads, plan3d), cache hits (region plans reused), first-visit vs revisit, time to fill the view; so slow starts near towns are visible and measurable.
- Generation cache (Leif, later): cache generated sections and region plans in IndexedDB (seed + GEN key, LRU cap) so revisits and reloads never regenerate.
- Classic Performance mode is the reference look. Vibrant, voxel shadows, traced lights and voxel GI are behind the Looks switch, paused.
- Per-section texture-variant precompute; distant rain curtains; GPU terrain generation for far terrain.
- README screenshots: render on debian with `tools/readme-shots.mjs` (ops-1 headless crashes).

**Gameplay**
- Remains of the great wars (Leif, later): huge bones and full skeletons of giant creatures, plus artifacts, buried underground and sometimes exposed on the surface (ribs arching over valleys, skulls half in cliffs). They are the summoned beasts of the warlords' magic in the large-scale wars (ties into lore and the empires); their bones carry strong origins and properties ("from a summoned war-beast"), and nearby ground can be haunted.
- Exact classic stats and RNG (Leif): enchanting (enchantability per material, level cost formula from bookshelves, the modified-level randomisation, enchantment weights and compatibility, multi-enchant chance), anvil costs and prior-work penalty, grindstone, loot tables, drop chances and looting bonuses, fortune multipliers, mob equipment chances, breeding, trading prices and restock, all matching the classic Java formulas exactly; our extras (souls, haunted luck, materials, books in shelves) stay as small additions on top. Table-driven tests against the classic formulas.
- Environment shapes everything (Leif): every item, material and creature gets detailed properties and effects from where it comes from (depth, biome, realm, heat, cold, water, darkness, magic or evil nearby, how hard it was to obtain), and those origins must mean something in play: "from the depths" has to cause things (stronger, heavier, colder, cursed, hungry, glowing...), not just be a label. Ores and coal getting better with depth is one example.
- Essential progression structures common again (ruined gates now at the classic ~600-block spacing; check other progression sites: strongholds, villages with blacksmiths, mineshafts).
- HUD layout (Leif, later): overlays collide (effect tiles cover the achievement/advancement toasts); one layout system that stacks top-right items (effects, toasts, recipe unlocks, pickup text) without overlap, adapting to screen size.
- Pickup text (Leif, for when usage resets): a short message when you pick something up, e.g. "1x Iron Ore" (stacked/merged when several).
- Mobs (Leif, 2026-11-27, for when usage resets): zombie arms point the wrong way (classic: arms stretched forward); zombies are silent while approaching (need idle groans and footsteps as they come); monster faces look friendly and cute (smiles): make hostile mobs menacing (no smiles, dark eyes, scowls); villagers and pillagers need classic-style textures with big noses.
- Villagers use cooking pots, chests and other inventories, interact with each other and craft things.
- The raid system needs a lot of polish.
- Recipe book can't take ingredients out of bundles properly (Leif): 'can make now' counts items inside bundles/pouches/baskets, but clicking a recipe must actually pull them out of those containers into the grid/pot/kiln (respecting take-out order and units), and put leftovers back.
- Recipe unlocks exactly like Minecraft (toast, new-recipe markers, fresh worlds start with the basics) (Leif: later, small).
- Recipe book on the blast kiln, smoke oven, campfire and brewing stand.
- Enchanting luck from better books is shown but not yet used in the rolls; shelves in libraries and castles should be richer.
- Bone-handle look on items; tooltip lines for make and remains words; remaining rune labels in pet, follower, mob-trait, import and stats panels.
- Evil-held places appear only beyond ~2,500 blocks.

**World generation (lead.emberwild lane, paused)**
- Worldgen speed: first column ~1 s, far columns, streaming; async road planning.
- LOD hooks: cheaper `lodSample`, canopy cover, stable column-view export.

**Multiplayer**
- Many worlds on one server later (world id in the join); one shared world now. Public URL via Tailscale Funnel on :10000 (needs Funnel enabled in the tailnet admin).
- A 1,000-player test needs a dedicated host (money: Leif's call); 10k needs cross-host region servers and multiple gateways.

## Art reference (the look we build toward)

Leif, 2026-11-29: "these images are perfect inspiration... make the game look like these: sharp spire roofs and dark catholic vibe. This is the art style of the environment and look we're going for." The reference images live in `docs/art/reference/`:

| | | |
|---|---|---|
| ![Black spired fortress under a blood-red moon](docs/art/reference/01-red-moon-spires.jpg) | ![A knight on a crag facing a lone tower and red moon](docs/art/reference/02-knight-red-moon.jpg) | ![Spired castle on a cliff above a misty chasm](docs/art/reference/03-misty-chasm-castle.jpg) |
| ![Tower on a mossy crag under a violet starry sky](docs/art/reference/04-violet-night-tower.jpg) | ![Spired castle beyond a dark pine forest at night](docs/art/reference/05-forest-spires-night.jpg) | ![Gothic spires, dead trees, bats and a violet sky over a haunted valley](docs/art/reference/06-gothic-spires.jpg) |
| ![A balustraded stone stair and bridge toward a gothic gate wall under a blue moon](docs/art/reference/07-fences-bridges-flying.jpg) | | |

What to take from them (our own world and art, never copies):
- **Architecture:** gothic, cathedral-like castles: clusters of needle-sharp spires and pinnacles, steep pointed roofs, tall pointed windows with warm light, buttresses; black silhouettes crowning sheer crags and cliff edges, reached by narrow bridges and roads.
- **Landscape:** sheer rock faces, chasms filled with mist, lonely cliff-top vantage points, dark green pine forests, gnarled dead trees around cursed places, bone-strewn valleys.
- **Sky:** a large moon (blood-red or amber on evil nights, pale otherwise), violet and deep-blue starry skies, glowing mist near the horizon, bats against the moon.
- **Colour:** deep and saturated: dark greens, blacks and slate, violet and crimson skies, warm ember and window light as the only warm accents; never grey or washed out.
- **Fences, walls, bridges (ref 07):** stone balustrades with turned balusters and square posts along paths and bridges, worn flagstone stairs, long gothic curtain walls with pointed arch gates, spikes and a crowned finial; flying castles and floating magical structures.
- **Mood:** solemn, sacred-and-cursed ("dark catholic"), vast scale with a small lone figure, mystery over explanation.

## Play

Click to capture the mouse. WASD moves, Space jumps, Shift sneaks (it keeps you from walking off edges), and Ctrl or double-tapping W sprints. Left mouse mines or attacks, right mouse places or uses, and middle mouse picks a block. 1-9 or the mouse wheel selects a hotbar slot. E opens the inventory, F swaps the held item with the offhand, Q drops an item (Ctrl+Q drops the stack), T opens chat, / starts a command, L opens the advancements, F3 shows debug info, F1 hides the HUD and Esc opens the menu. In creative mode, double-tap Space to fly.

Inventory screens work like the classic ones: click outside the panel to throw the carried stack (right click: one), drag to split (left: evenly, right: one each), shift-click to quick-move (armour to its slot, hotbar and main inventory swap when no container is open, the crafting result crafts as many as fit), double-click to gather, the wheel over a slot moves one item, and over a slot 1-9 swaps with that hotbar slot, F with the offhand and Q (Ctrl+Q) drops. Bundles merge: drop one bundle on another (right click: one stack), shift-click a bundle into another, double-click gathers all bundles, and shift-click stows small things in a bundle with room (option). Middle click on a block selects or swaps it in from the inventory. In creative, E opens icon tabs with search; the chest tab leads to armour and crafting. Options add Hotbar Refill (off, as classic) and an Auto GUI scale. The item watchdog (ui.js watch) guards every slot action; test/ui-slots.test.mjs runs 10k random actions against it.

There is no quest list. Milestones appear on the advancement screen (L) once you earn them, and the story is in the world: tablets, reading stands, ruins and loot.

URL options: `?autoplay` starts a fresh world straight away. Add `&seed=123`, `&mode=creative`, or `&world=<name>` to load a saved world, and `&debug` to open with the debug overlay.

Build and publish: `npm run build` bundles into `dist/`. `V=v4 npm run publish` runs the smoke and the changed tests, builds straight into `_iter/v4/`, checks the built chunks, then points `emberwild/` at it; if any step fails the live link stays where it was. Open clients notice the new `version.txt`, save, and reload onto it. See [Development](#development) for the fast loop.

## Features (status)

Snapshot of 2026-11-26 22:40. The checklist is the full feature set of the genre: what things do, how they combine, drop odds and progression. Our names are always our own. Evidence is `file:line` or `file:function (line)`. Line numbers drift while builders edit, so the function name is the stable part.

Status values: **have** means it works in game. **partial** means data, a block or a UI exists but the mechanic is incomplete or not wired. **missing** means nothing exists yet.

Counts: **have 323 / partial 6 / missing 0** (329 rows).

### Movement and physics

| feature | status | evidence | our name |
|---|---|---|---|
| Walk, sprint, sneak, jump, sprint-jump, 20 TPS fixed step | have | player.js tick (98-206), main.js frame (290) | |
| Sneak edge guard | have | player.js:169-175 | |
| Step-up onto slabs and stairs | have | player.js:177 `move(...,0.6)`, physics.js move | |
| Swimming, surfacing, water and lava drag | have | player.js:138-149 | |
| Climbing ladders and vines | have | player.js:111,163-167; blocks.js:77,146 | ladder, hanging vines |
| Creative flight (double-tap Space) | have | main.js bindInput (266), player.js:124-135 | |
| Fall damage | have | player.js:185-193 | |
| Knockback and hurt invulnerability frames | have | player.js:81-82, entities.js damage (163) | |
| Slippery and slowing blocks | have | blocks.js slip/slow (ice, packed ice, mud, ashsoil, silk web); player.js:151-157 | |
| Bouncy and sticky blocks | have | gel block bounces you back with the speed you hit it (not when sneaking) and takes the fall; honey block slows (player.js under.slow) and lets you slide down its side without fall damage (systems/parity/blocks.js poseHook) | gel block, honey block |
| Crawl and swim pose (one-block gaps) | have | systems/parity/blocks.js poseHook: a 0.6-high box and low eye (player.js eye) when there is no room to stand or when sprinting with the head under water (swim strokes follow the look); stands again when there is room |  |
| Water currents and bubble columns that push | have | fluids.js applyCurrent, Fluids.tick; bubble columns over ashsoil (rise) and magma rock (sink) | bubble rise, bubble sink |
| Hunger gating sprint (food > 6) | have | player.js:119 | |

### Blocks and materials

| feature | status | evidence | our name |
|---|---|---|---|
| Block registry with shapes (cube, cross, boxes, liquid, portal) | have | blocks.js registerBlock (21-37) | |
| Stone, soil, sand, clay and deep-layer families | have | blocks.js:52-245 (duskstone, gloomrock, umbral, abyssal basalt, primeval) | duskstone, gloomrock |
| Wood families (logs, leaves, planks) | have | blocks.js:90-95,137-185; flora.js (procedural families, ids 400-599) | amberwood, duskwood, canopy, gloam, elder, veil |
| Plank recipes for every wood | have | building.js addRecipes: log -> 4 planks for all 28 families with planks (built-in + flora); every planks counts in the shared planks recipes and as fuel; gloam, elder and veil logs have no planks block | |
| Stairs and slabs for every material | have | content/imported.js FAMILY: stairs (8 ids: 4 facings x upright / upside down) and slabs (bottom / top) for every wood and stone family; systems/parity/build.js useStairs / useSlab: stairs face away from you and turn upside down from a ceiling or the upper half of a side, slabs take the clicked half and double into the full block; core oak/cobble/brick stairs keep main.js placement |  |
| Walls and fence gates | have | building.js PLAN walls (cobblestone, stone brick) and gate (id = base + axis*2 + open); decor.js attachBehaviours places by facing and toggles | oak fence gate |
| Trapdoors | have | building.js PLAN trapdoor (closed + 4 open facings, climbable when open), decor.js toggle; oak only | oak trapdoor |
| Doors | have | every family (oak, 10 woods, cane, copper, iron; content/imported.js door()) places two high and toggles inside its own ids (main.js use / toggleDoor: base = id - axis*4 - open*2 - up); iron doors are powerOnly (systems/parity/blocks.js); test/parity.test.mjs |  |
| Glass, panes, stained glass | have | blocks.js glass and pane; 16 translucent stained glass colours (building.js PLAN stained_glass), 8 glass + dye | |
| Directional placement (logs by axis, furnace facing) | have | orient.js: fronted blocks and workstations face the player (4/6-way), pillars (every log, hewn log, quartz/violet pillar, basalt, bone, bales) lie along the axis of the face clicked (isPillar, pillarDir; main.js use); old ids stay upright; pick-block picks the base; test/parity.test.mjs |  |
| Hardness, correct tool and tier harvest | have | main.js breakInfo (512) | |
| Support-dependent blocks pop off (plants, torches, cactus stacks) | have | main.js breakBlock (~539-547) | |
| Gravity blocks (sand, gravel, red sand) | have | systems/parity/blocks.js tickFalling: a falling entity with classic drag (0.04, 0.98), falls through air/liquid/replaceables, breaks into its item on a torch/slab/plant, anvils hurt 2 per block (max 40), saved mid-fall; test/parity.test.mjs |  |
| Silk-touch harvesting | have | main.js breakBlock: Gentlehand makes a block with another drop (ore, glass, leaves, stone) drop itself, no XP | Gentlehand |
| Fortune-style extra drops | have | main.js breakBlock (~557) | Bounty |
| Ore blocks of all tiers | have | blocks.js:14-18,121-126,220-225 | azurite (lapis), skycrystal (diamond), heartstone |
| Copper-like metal | have | copper_ore placed by worldgen.js (ore table), terrain/caves.js, structgen/mine.js; ingot, block, oxidation stages (building.js oxidizeStep); copper door/trapdoor (content/imported.js) | copper |
| Concrete-like and powder-to-solid blocks | have | 16 plaster powders (content/imported.js, fall like sand) set into plaster beside water (systems/parity/build.js setsTo, on any neighbour update or landing); recipe 4 sand + 4 gravel + dye -> 8 (classic) | plaster, plaster powder |
| Terracotta-like coloured clay | have | blocks.js:128-132 | fired, rust, cream, umber, rose clay |

### Tools, weapons, armour

| feature | status | evidence | our name |
|---|---|---|---|
| Tool kinds (pickaxe, axe, shovel, sword, hoe) | have | blocks.js TOOL_KINDS (~293) | |
| Tool tiers | have | wood, stone, iron, golden (content/parity.js 1680-1684, classic speed 12 / 32 uses / harvest 0), skycrystal, embersteel (content/alchemy.js); numbers balance.js TOOL_TIERS; recipes systems/parity/combat.js |  |
| Durability, wear and break | have | player.js damageHeld (59-68) | |
| Armour slots and armour points | have | player.js:69,75-78; ui.js:343 | |
| Armour tiers | have | leather, chain (gameplay_blocks.js), iron, golden (content/parity.js 1685-1688), skycrystal, embersteel with toughness and knockback resistance (balance.js ARMOR, player.js armorToughness) |  |
| Melee critical hits (falling) | have | main.js attackOrMine (~489) | |
| Attack cooldown and sweep attack | have | main.js attackOrMine: BAL.attackCharge / chargedDamage per attack speed, crit rules, canSweep (grounded walking charged sword), swinging at air resets the charge; cooldown glyph |  |
| Bow with charge | have | main.js releaseBow (706), entities.js shoot (151) | |
| Crossbow | have | systems/parity/combat.js: hold to load (25 ticks, Quickdraw -5/level), takes tipped then plain arrows or a sky rocket from the off hand, click to fire 9 damage at 3.15 b/t; Triad Shot fires three (one arrow), Skewer pierces (entities.js HOOKS.projectileHit); recipe with snare hook |  |
| Thrown spear-like weapon | have | systems/parity/combat.js releaseSpear + thrown.js: tide spear / tide fork thrown after 10 ticks, 8 damage, Harpoon +2.5/level on water mobs, Homing flies back, Undertow launches you in water or rain, Stormcall calls lightning in a storm; the stack lands as itself or comes home, never lost (saved mid-flight) |  |
| Shield blocking | have | systems/parity/combat.js: raise with use (either hand) after 5 ticks, blocks melee, projectiles and blasts from the front half (HOOKS.playerHurt in player.js hurt), wears 1 + floor(dmg) from 3 damage, pushes the attacker back, axes disable it 5 s; recipe |  |
| Shears | have | content/farming.js shears (238 uses); sheep shearing (animals.js), leaves, vines and plants drop themselves (main.js breakBlock shearDrop, flora/drops.js), hive harvest (decor.js) |  |
| Fire starter | have | blocks.js:251, main.js use (~624) | Flint Striker |
| Spyglass | have | systems/parity/combat.js: hold use to look through it (main.js render zoomMul, 10x); recipe copper ingots + crystal shard |  |
| Totem-like death save | have | player.js useKnot (from hurt): an undying knot in either hand is used up, 1 hp, effects cleared, mend II 45 s, absorption II 5 s, fire ward 40 s; content/mobs.js undying_knot (hexwright drop) | Undying Knot |
| Heavy smash weapon (fall-damage mace analog) | have | content/parity.js mace (6 damage, 0.6 speed, 500 uses); combat.js maceHit: +4/block for the first 3 blocks fallen past 1.5, +2 for the next 5, +1 after (balance.js maceBonus), spends the fall, knocks nearby mobs away; recipe with gust core |  |

### Crafting and processing stations

| feature | status | evidence | our name |
|---|---|---|---|
| 2x2 and 3x3 shaped and shapeless crafting with mirroring | have | recipes.js matchRecipe (97), ui.js craftingScreen (290), 95 recipes | |
| Recipe book and unlocks | have | ui.js recipe book (lays a known recipe out on click); systems/parity/build.js unlockFrom: a recipe unlocks when you first hold or pick up any of its ingredients (classic), as well as by crafting |  |
| Smelting with fuel | have | main.js tickBlockEntities (759), recipes.js SMELT/FUEL (86-92) | Kiln |
| Stored smelting XP | have | cooking.js kilnTick/takeXp (Ore Kiln, Smoke Oven); main.js tickBlockEntities stores classic per-item XP on the Kiln (enchant.js smeltXp), ui.js kilnScreen pays it as the output is taken, breaking the Kiln releases it as orbs |  |
| Fast ore furnace (blast furnace analog) | have | cooking.js recipeFor('blast')/kilnTick (100 ticks, ores and scrap only), content/alchemy.js blast_kiln 825/826, UI_SCREENS.blast_kiln | Ore Kiln |
| Fast food oven (smoker analog) | have | cooking.js recipeFor('oven') (food only, 100 ticks), content/alchemy.js smoke_oven 827/828 | Smoke Oven |
| Campfire cooking | have | cooking.js campfireAdd/campfireTick (4 slots, 600 ticks, no fuel), content/alchemy.js campfire 829/830: food on by hand, shovel puts out, striker relights, smoke column taller over a straw bale, burns who stands on it | Campfire |
| Stonecutter | have | stonecut.js cuts (families from the registry by name, so WP7 families join without edits; slabs 2), content/alchemy.js stonecutter 831, UI_SCREENS.stonecutter | |
| Smithing upgrade (top tier) | have | smithing.js smith (keeps enchantments, damage, name, work), UI_SCREENS.smithing, embersteel tools/armour 1590-1598, buried_slag 833 smelts to scrap, 4 scrap + 4 gold = ingot. Ore placement in the Ember Realm and template loot wait on worldgen (asked); until then magma rock there drops scrap at 1.5% | Embersteel, Emberforge Template |
| Armour trims (pattern + material) | partial | smithing.js TRIM_PATTERNS (6) / TRIM_MATERIALS (9), `stack.trim`, kept through drops (main.js dropStack/dropHeld carry every stack field); no tint on the icon or model yet | tide, ember, hush, keeper, dusk, vault |
| Loom | have | decor.js UI_SCREENS.loom (banner + dye, 10 glyph patterns, up to 6 layers); the loom block gets `ui: loom` at load | |
| Cartography table | have | systems/parity/navigate.js UI_SCREENS.cartography (own screen, watchdog ledger): chart + paper zooms out (scale up to 4), + blank chart copies, + glass pane locks |  |
| Fletching table | have | gameplay_blocks.js fletching_table: the fletcher's workstation (villager job); classic has no screen either |  |

### Enchanting, anvil, grindstone

| feature | status | evidence | our name |
|---|---|---|---|
| Enchanting table: 3 offers, bookshelf power, level cost | have | enchant.js rollEnchants and countBookshelves (classic ring, two high, open space between), main.js openBlockUI, ui.js enchantScreen | Arcane Table |
| Enchantment set | have | enchant.js ENCHANTS (38, groups, treasure, curses, migrateStack on load); every key is read now: crossbow Triad Shot / Skewer / Quickdraw and spear Homing / Undertow / Stormcall / Harpoon in systems/parity/combat.js | Swiftdig, Bounty, Endurance, Keen Edge, Flamebrand, Thrust, Spoils, Power, Flame, Warding, Featherstep, Gills, Gentlehand, Rekindle, Boundless, Recoil, Gravebane, Chitinbane, Bramblehide, Tidehand, Tidestride, Rimewalk, Wide Arc, Deepluck, Lurecall, Homing, Undertow, Triad Shot, Curse of Clinging, Curse of Fading |
| Enchanted books | have | gameplay_blocks.js I(1401), enchant.js anvilCombine | |
| Anvil: repair, combine, rename, prior-work penalty | have | enchant.js anvilCombine (conflicting enchantments are skipped), ui.js anvilScreen (427), main.js openBlockUI (755) | |
| Anvil wear and falling anvil | have | chipped_anvil / damaged_anvil (content/parity.js 300-301, keep facing); 12% wear per use and 5% + 5%/block on landing, then it breaks (systems/parity/blocks.js wornAnvil); falls as an entity and hurts 2/block up to 40; anvilCombine repair/rename/prior work (enchant.js) |  |
| Grindstone: disenchant with XP return | have | enchant.js grind (curses stay), ui.js grindstoneScreen (461), main.js:756 | |
| Name tags on mobs | have | animals.js renamed-stack tag (persists, saved); a name plate sprite floats over every tagged mob within 24 blocks (systems/parity/navigate.js plates, HOOKS.render) |  |
| Hidden item magic and aura | have | magic.js magicOf/attune; the home aura below reads it through the materials (no UI, no text) | |
| Home aura: every block radiates into its area | have | magic/emanation.js (rules from materials.js aspects, warmth, conductivity, rarity, polarity + light; SPECIAL table: books lore, fire/candles warmth, beds/wool comfort, flowers/pots life, crystal/lumen light, bones/skulls/cages dark, gold luck, iron ward; terrain silent; def.emits for mods); magic/field.js area field (4^3 emitter cells, R 8, soft-clamped, harmony pairs, light/dark discord, enclosure only boosts up to x1.5, open gardens and shrines work), game.aura.at(x,y,z) for every system; magic/aura.js system 'aura' | |
| Collected wealth deepens enchanting | have | WEALTH power per block (embersteel 1.0, skycrystal 0.9, gold 0.6 ... candles 0.05); enchant.js placeBias/rollEnchants(…, field): aspect-matched weights (x2.5 max), +6 modified levels and evened rarity at full power, curses ride along in dark places, rare twinned offers (light and dark together: +1 level and a treasure enchantment); neutral place = exactly classic (test/aura.test.mjs); bookshelves keep their classic role | |
| Things carry the place | have | stack.aura whisper (magic/whisper.js, <= 0.03 per aspect, <= 0.06 total): made (HOOKS.craft), kept in block entities or held in a strong place; statDef within -2..+4% durability/speed/damage/enchantability; matching effects last up to +12% (HOOKS.effectAdd); cozy beds give a faint rested mend; good fields lower monster spawns past the light, dark ones raise them and embolden hostiles (HOOKS.spawnMul, e.bold); rare motes of the dominant aspect and a soft room tone | |
| Life attracts life | have | magic/life.js: where the field's life is high plants appear on natural soil nearby (healthy flowers, herbs, berry bushes in warm lit places; ashen, withered, thorny, poisonous kinds in dark ones; glowing hybrids where both meet; moss on shaded stone, vines under canopy); saturates (5x3x5 density, 24 per 16x16 area recovering 1 per 12000 ticks), never indoors, on floors or walked paths | |
| Athanor and elixirs | have | content/athanor.js (block 880, set-down flasks 881-888, elixirs 2020-2027), magic/elixirs.js, magic/aura.js athanorStep: glass flasks slowly fill with the area's excess strength (above 0.35, about one per 5-7 min in a rich hall, a recovering drain slows the next), kind by composition (Life, Death, Splendour, Lore, Embers, Dawn, Iron, Rest); drink for a short effect, sneak-place as a radiating flask, or work into gear at the anvil (bounded whisper, 3 levels); recipe flask / gold-kiln-gold / copper x3 | Athanor |
| Essence: every stack and block an individual | have | magic/essence.js: one record per stack (`stack.ess = { v, o, t, a, q }`; old `stack.aura` migrates in, `stack.m` copied to q and kept as a mirror) and per placed block (sparse EssenceMap by section, palette-compressed, saved by the 'aura' system; ~7 bytes per block); natural blocks get theirs at mine time from where they lie (realm, story site: sanctum holy, ruins lore, plague pits haunted, deep city; crystal networks, colossal caverns, depth, darkness; cached per 16^3 region, ~5 us per mined block; plain stone/cobble/dirt only from truly special places), placed blocks give back their item's, regions in strong fields charge over ~3 days and what is mined or kept there takes it; quantized by origin and tier so same-origin drops stack and distinct ones never (player.js give, entities.js drop merging, ui.js sameExtra); essence travels through the kiln and crafting (gear averages, stackables keep a shared one) and radiates from placed blocks into the field (HOOKS.blockDrop, HOOKS.place) | |
| Your base sets the baseline: power through the whole process | have | magic/base.js: every block has a base value (emanation, wealth, installation weight: smelters 15, altars 25, cages 40, shelves 3 ...), summed per 16^3 region (scanned once, budgeted, then exact +new -old per block change) within ~56 blocks, plus a decaying activity rate (kills, sacrifices in dark places x2, harvests, burning furnaces); starter hut 0.015, mega base 0.80 (test/power.test.mjs). magic/power.js: process score = base (weight 0.5, dominant) + personal pot (player.pot, saved per player, log curve, weight 0.1) + field + what stands around the station (fire, lava, anvil, a smith folk, shelves, flasks) + inputs' power + station history; stored as ess.p (0.05 steps) through kiln, ore kiln, smoke oven and crafting (ore -> ingots -> tools); crafted gear rolls seeded bonus stats (<= +25%, never below classic), rare deeds (forged in flame, smith-blessed, hearth-made, shadow-tempered, lore-bound, raid-tested) and rare abilities (ember edge, nightbite, warding, mending touch, keen sight); the table reads the base too (enchantFieldAt); power 0 = classic | |
| Every block does something | have | magic/emanation.js: 100% of blocks carry a profile; silent terrain keeps a 2e-4 trace of its material aspects (skipped by the field, a tenth in a base); strengths dirt 0.0002 < planks 0.01 < iron block 0.63 < gold 1.67 < skycrystal 2.16 < embersteel 2.55; black banners and soul anchors (deeper with each charge) radiate dark for empire seats | |
| Knowledge books | have | magic/books.js + content/books.js (items 2028-2035, maxStack 1): enchantment tomes by family (blades, tools, bows, armour, waters, old), lore, craft, charts, bestiary, herbal, alchemy, aspects; rarity common / uncommon / rare / legendary and quality worn / fair / fine / masterwork from process power (plain table: no legendary; pages 2-24); the table writes the categories its place knows (shelves, field, base power: magic/aura.js bookOffersAt; cost 1-5 levels, 1-2 lapis); reading teaches (bestiary -> creature numbers, herbal -> a plant's effects, tomes -> enchantment names, craft -> recipes; player.knowledge saved); a third of generated chests hold one, rarer deep and in strange places (HOOKS.loot); librarians sell them (enchant.js tradeBook, 30%); classic enchanted books unchanged. **For builders** (structures: royal rooms, great libraries): `import { bookFor, libraryBooks } from 'src/magic/books.js'`; `bookFor({ cat, rarity, quality, seed, fam })` gives one real book item (`{ id, n: 1, book }`; rarity common/uncommon/rare/legendary, quality worn/fair/fine/masterwork, by name or 0-3; omitted = rolled), `libraryBooks({ n, seed, minRarity, maxRarity, cats })` a deterministic shelf or room's worth; put them straight into chest / shelf / pile `items` (books are maxStack 1) | |
| Food freshness | have | magic/freshness.js: every food item keeps its making time in its stack's run list (fr, to the in-game hour; read lazily, no per-tick cost); shelf life by kind, gentle and tunable in balance.js FRESHNESS (in-game days fresh: raw meat and fish 10, stews 12, bread and fruit 15, cooked meat 20, roots 40; smoked, dried, salted x4; honey, dried kelp, golden food and elixirs forever; stale and spoiled each last as long again) -> fresh / stale / spoiled / rotten (hunger and saturation x1 / 0.9 / 0.7 / 0.4; effects only when spoiled or rotten); kept food is credited the time a cold place kept it, for all the time since the last visit (ice or snow near x0.35-0.6, cellars x0.6, cold biomes and barrels x0.7); smoke oven output smoked, campfire dried, salt (2 dried kelp) + raw meat or fish salted; a whole rotten stack becomes rotten food (content/larder.js, items 2036-2037); stacks keep every item's age and the oldest is eaten first (setting eatOldest); pots taste stale ingredients (kitchen fz); a stage glyph in the tooltip once the food is known | |

### Brewing and status effects

| feature | status | evidence | our name |
|---|---|---|---|
| Status effect engine (timed, levelled, HUD glyphs) | have | effects.js Effects (one class for player and mobs, instant kinds, absorption pool, save/load); used by player.js:73,155,160 and main.js:488,519 | glyph runes only |
| Effect set | have | effects.js EFFECTS: 27 kinds, all tick or act. Readers: night sight and blindness/gloom (main.js render brightness and fog), invisibility (entities.js targeting), fire ward and absorption (player.js hurt), weakness and might (attackOrMine, mob melee), luck (fishing.js) | swift, slow, haste, weary, might, ward, leap, mend, decay, glow, night_sight, water_breath, fire_ward, invis, poison, weakness, slow_fall, levitation, hunger, blindness, gloom, absorption, luck, omen, heal, harm, saturation |
| Effects on mobs | have | entities.js tick ticks every `e.fx` once (damage over time, instant, levitation, cure); mob speed (speedMul) and melee (damageAdd) read them; lava skips fire ward |  |
| Effect sources (beacon, mob hits) | have | main.js tickBeacons (921), entities.js:104 `onHit: { decay }`, golden apple gives absorption (content/alchemy.js init, `eat` event), potions | |
| Brewing stand, fuel, base and modifier ingredients | have | brewing.js transform/brewStack/standTick (400 ticks, 20 brews per ember dust), content/alchemy.js brewing_stand 820, UI_SCREENS.brewing; base ember wart (821-824, grows on ashsoil, 6% from mined ashsoil), extend azurite or glimmer dust, amplify sunstone dust, corrupt soured cap; 44 codes reachable | Brewing Stand, Ember Wart, Ember Dust, Soured Cap |
| Drinkable potions | have | content/alchemy.js potion 1571 onUse + tickDrink (32 held ticks, flask returned), glass flask fills at water; code in `stack.dmg` | Flask |
| Splash potions | have | brewing.js splashScale (8 x 4.25 x 8 box, 1 - d/4, direct hit 1), content/alchemy.js throwFlask/tickFlights/splashAt (player and mobs) | Splash Flask |
| Lingering potions and clouds | have | brewing.js makeCloud/cloudStep (r 3, 30 s, 1/4 dose, every 20 ticks per target, shrinks per dose), rift breath bottled from void crystals in the Void Isles; clouds saved | Lingering Flask, Rift Breath |
| Tipped arrows | have | sneak-use a lingering flask tips 8 arrows (1574); main.js releaseBow shoots a tipped arrow first and keeps its kind on the projectile, entities.js tickProjectiles calls content/alchemy.js arrowHit | Tipped Arrow |
| Milk-like cure-all | have | brewing kind `cure` (water flask + bone), drink or splash; Effects.cure() for WP3's milk | Clearing Draught |
| Suspicious-stew-like effect food | have | content/parity.js 1704-1712 + systems/parity/wonders.js stewFor: bowl + red and brown mushroom + a flower gives a mystery stew whose effect follows the flower (classic table by flower colour: night vision 5 s, saturation, fire ward 4 s, weakness 9 s, regeneration 8 s, jump 6 s, poison 12 s, wither 8 s, blindness 8 s); bowl comes back | mystery stew |

### Food and hunger

| feature | status | evidence | our name |
|---|---|---|---|
| Hunger, saturation, exhaustion, regen, starvation | have | player.js survival (208-228), SATURATION (9) | |
| Eat-and-hold animation and sound | have | main.js tickEating (691) | |
| Food items | have | content/farming.js items 1500-1544: carrot, potato (baked, poisonous), beetroot and soup, melon slice, pumpkin pie, berries, cookie, mushroom and rabbit stew (bowls return, farming.js onEat), dried kelp, golden carrot, beef/steak, rabbit, four fish; per-item saturation `sat` (onEat corrects main.js's 0.6 default); honey bottle is WP7's 1753 | Bramble Berries |
| Golden apple regeneration | have | main.js tickEating, `regen` | |
| Food poisoning (raw or rotten food) | have | farming.js onEat, item `poison`: poisonous potato 60%, raw chicken 30% hunger, pufferfish poison II + hunger III; honey cures. Uses WP4's `poison`/`hunger` effects when present, else `decay` / `queasy` (exhaustion, farming.js tick) | Queasy (hunger) |
| Cake-like placeable food | have | content/farming.js cake 804-810 (7 bites), farming.js eatCake | |

#### Cooking: the pantry and the menu (src/kitchen, 2026-11-29)

Leif (2026-11-29): "all food like in Farmer's Delight. More food and more food effects, and evil and good. Powerful." Our own dishes, names and art in that genre: about 125 dishes and foods from a fried egg to a lord's banquet, strong named effects, and food that is good, holy or evil.

**How to cook.** A *Cooking Pot* (iron) on a heat source (campfire, fire, lit stove, kiln, lava) with water from a bucket: put the ingredients in, stir with a stick or spoon, and when it is done use a bowl on it (drinks: a glass flask; plates: empty hand). Any ingredients go in and change the result; a matching recipe makes the named dish. Without water the pot assembles plates (ploughman's lunch, stuffed peppers, skewers, toasts). A *Cutting Board* and a knife (flint, iron, gold, diamond) cuts meat, fish, vegetables, grain and dough; the *Skillet* (held over heat, the food in the off hand) fries; the oven and campfire bake the new raw foods. The *Drying Rack* (sticks and straw) dries meat, fish, fruit, herbs and mushrooms in the sun, and smokes them over a fire one or two blocks below. The *Crock* (bricks) pickles with salt (pickles, sauerkraut, pickled onions, beets, peppers, turnips), ages milk and salt into cheese, and ferments grapes, apples, honey and barley into wine, cider, mead and ale; take drinks out with a glass flask. Feasts are crafted (shapeless, their ingredient list) and placed: each serves four portions.

| part | what | where |
|---|---|---|
| Crops (29) | barley, oats, rye, corn, garlic, leeks, turnips, peppers, beans, cucumbers; thyme, sage, mint, dill; mustard, saffron, ginger; chanterelles, morels, deathcaps (dark ground, low light); blackcurrant, gooseberry and nightshade bushes, grapevines, dwarf pear, plum and cherry trees (picked by hand, they grow back); angelica (full light, twice as fast in holy places); mandrakes (darkness only) | pantry.js CROPS, install.js menuCropTick / pickCrop; blocks 36000-36115 |
| Where seeds come from | tall grass and ferns (5%, by biome; evil places give the dark seeds, holy places angelica), farmers' trades, the cutting board and crafting from the produce, chests in evil or holy places | worldfood.js |
| Dishes | 53 new pot dishes (soups, stews, drinks, plates), skillet and oven foods, breads, preserves, drinks; 9 new feasts (harvest feast, lord's banquet, fisherman's platter, hunter's spread, honey cake, cherry pie, cheese wheel, feast of lights, black banquet) | menu.js, pantry.js ITEMS_LIST; items 36400-36839 |
| Good food | Well Fed (hunger drains slower), Comfort (warmth: cold and slowness gone), Nourishment (no drain), and named effects at full chance: mending, might, ward, night sight, swiftness, haste, luck, fire ward, water breathing, absorption; rare ingredients (saffron, gold) give the higher tiers | powers.js, menu.js |
| Evil food | dark ingredients from The Deep and cursed places (grave salt, deep truffle, mandrake, deathcap, nightshade, pale husk): more power at a price. Your shadow grows (the pull toward evil), dread comes, Craving starts (hunger drains faster, whispers, monsters drawn) and ends in withdrawal (weakness, slowness, hunger) unless fed another dark meal; the more shadow you carry the stronger dark food works | powers.js applySoul, tickPowers |
| Holy food | angelica, blessed salt, blessed bread, sacred loaf, pilgrim's broth, vigil soup, saint's supper, feast of lights: shadow and dread lift, Blessed (the undead and the wicked hit softer, fewer spawns near you, wounds close at shrines and holy places, at level II the undead near you burn) | powers.js |
| Where you cook | a pot at a holy place blesses what it makes, at an evil place taints it | pot.js currentProfile, powers.js sanctify |
| Feasts share | a group feast served at the table gives its good to the tamed animals, followers and folk around it (folk eat their fill) | powers.js shareFeast |
| Towns | tavern and inn cooks make meals from meat and grain; folk eat meals first; festival days are feasts (meals for all, the town's joy); tavern cooks sell sausages, cheese, mead and their *cook's notes* (teach dishes, the secret ones first); clerics sell blessed bread and angelica | villagers/economy.js (meal, cook, festivalFeast), worldfood.js trades |
| Brewing | angelica (mending), nightshade (poison), mandrake (night sight), saffron (luck), mint (swiftness) on the brewing stand | worldfood.js |
| For others | `SERVICES.food`: applySoul, sanctify, shareFeast, blessed(p), craving(p) (the kingdom builder, beacons) | powers.js |
| Tests | test/menu.test.mjs (ids, every recipe reachable, effects, evil price, holy cleansing, place blessing, flasks, feast portions and sharing, rack and crock, crop light, world, towns, save round trip), test/kitchen.test.mjs | |

### Farming

| feature | status | evidence | our name |
|---|---|---|---|
| Hoe makes farmland | have | main.js use (~631) | |
| Farmland hydration and trampling | have | farming.js farmlandTick (water within 4, rain via `game.weather`), wet farmland 795, landCheck/trample (fall > 0.5, odds fall - 0.5, volume > 0.512) | |
| Wheat in growth stages | have | blocks.js:101; growth now farming.js cropTick (genre odds) via the randomTick system | |
| Other crops (carrot, potato, beetroot, melon and pumpkin stems, cocoa, berries, ember-realm crop) | have | content/farming.js 760-791, farming.js cropTick (stems set melon/pumpkin), plantOn, pickBerries | Bramble Bush, Cinder Bulbs (ember realm, on ashsoil) |
| Sugar cane and cactus growth | have | main.js randomTicks (808) | Reeds (Sugar Cane) |
| Growth needs light and water | have | farming.js lightAt (>= 9; open sky 15, else emitter minus distance until the World exposes `lightAt`), growthPoints/growChance (wet 3, dry 1, row penalty) | |
| Bone meal fertiliser | have | farming.js applyBoneMeal, boneMealStage (8-age crops +2..5 ages, beetroot 3/4, saplings 45%, grass scatter); bone -> 3 bone meal | |
| Composter | have | farming.js useComposter via UI_SCREENS.composter, levels 796-803, five odds tiers (30/50/65/85/100%), ready 20 ticks after level 7 | |
| Saplings grow into trees | have | farming.js growSapling: 8 core-wood saplings 811-818 and every flora family (items 1548-1569 plant the seedling 819, family in a block entity) grow the world's own species (flora speciesFor + growTree) | Seedling |
| Grass spread and dying under blocks | have | main.js randomTicks | |
| Leaf decay | have | farming.js onNeighbor/onScheduled 'leafcheck': no log within 6 through leaves, unloaded counts as support | |
| Plant interactions (right-click harvest, shears, bone meal, regrowth) | have | flora/interact.js, one rule table per block id built from the flora data: classic sweet berry bush (ages 0-3, ripe 2-3 give 1-2 / 2-3 berries, back to age 1, prickly: 1 damage and slowed while moving), wild berry bushes, glowberry vines (glow berries item 30760, bare vine goes dark, regrows / bone meal), apples and cherries on fruiting leaves (oak, beech, cherry; trees grow with some), flower petals -> dye (grass stays), herbs, mushrooms picked, cactus flowers / prickly pears; shears drop grass, ferns, leaves, vines, seagrass whole, cut bushes to a stump that regrows, carve pumpkins (4 seeds); bone meal on flowers (copy), tufts (grow a size, then two-block tall grass), ferns, vines, bushes, leaves (fruit), mushrooms (giant, 40%), moss (spreads); resin clumps tapped by hand from pine, fir, larch, juniper and amberwood logs (refills after 5 min). Ids 30740-30760. test/plants.test.mjs | |
| Sapling and apple drops from leaves | have | main.js breakBlock (~559) for mined leaves (oak sapling until the `def.saplingDrop` hook); decayed leaves drop their own species (farming.js decayLeaf) | |
| Mushroom spread, bamboo, kelp, vines growth | have | farming.js mushroomTick, bambooTick (792-793), kelpTick (794), vineTick | |

### Animals

| feature | status | evidence | our name |
|---|---|---|---|
| Passive farm animals | have | entities.js MOBS:73-81 | Woolback (sheep), Snoutling (pig), Cluckling (chicken) |
| Cow, horse, wolf, cat, rabbit, goat, fox and other passive or neutral animals | have | mobs/animals.js defs + models (imported by main.js), animals.js AI (grazer, pet, fox, bee), spawn rows in spawns.js | Lowhorn (cow), Dunrunner (horse), Greymaw (wolf), Hearthcat (cat), Burrowkit (rabbit), Craghorn (goat), Duskfox (fox), Bloomwing (bee) |
| Follow the player holding food | have | entities.js:241 (wheat), animals.js tickAnimal/tempted (every breeding food) | |
| Breeding (love mode, babies, cooldown) | have | animals.js feed/breed: per-species foods, love 30 s, cooldown 5 min, baby + 1-7 XP as orbs at the pair (enchant.js breedXp, xporbs spawnXp) |  |
| Babies growing up | have | animals.js makeBaby/growUp: half size, 20 min, feeding takes 10% off | |
| Taming and pets (sit, follow, defend) | have | animals.js feed/tame: bone 1/3 (wolf 8 -> 20 health), cod or salmon 1/3 (balance.js TAMING); AI.pet classic follow (start past 10, stop at 2, teleport past 12), sit, petFoe (the owner's attacker and last target, skeletons; never creepers or the owner's own); wild wolves hunt sheep, rabbits, foxes; collar dye; meat heals and breeds; persisted by animals.js KEEP (stats, bond, collar, packs) |  |
| Cats keep creepers off, morning gifts | have | pets/index.js scareCreepers (6 blocks, fuse reset) and catGift (70% of nights, classic gift table; dusk membrane for the phantom's) |  |
| Horse stats and breeding, donkeys and mules | have | balance.js HORSE + pets/genome.js: health 15-30, speed 0.1125-0.3375, jump 0.4-1.0 rolled per horse, foals (a + b + fresh) / 3; feeding heals/raises temper/grows foals by the classic table (hay bale, or the straw bale, heals 20); tamed only by riding (1 in 50 ticks, rand(100) < temper, else +5 and a buck); longear (donkey, fixed speed 0.175, jump 0.5) and muleling (mule, sterile, horse + donkey); a chest on a donkey or mule: 15 slots (sneak + use opens), spilled on death; vehicles.js steer reads e.hs | donkey, mule |
| Llamas: riding, packs, caravans | have | animals.js SPECIES.packhorn + pets: tamed by riding (temper out of 30; wheat +3, hay or straw bale +6), packs of 3 x strength (1-3, 4-5 rarely; foals 1 + rand(max parent), 3% one more), a led llama draws llamas within 9 blocks into a line of up to 10 (pets/index.js caravans); not steered | carpets on llamas |
| Individual animals: stats, quirks, lineage, lifespan (ours) | have | pets/genome.js: five genes (strength, speed, vitality, loyalty, temperament), heritable quirks ("bugs": limp, water-shy, skittish, frail, short-lived; gifts: stout, keen, bold, homebody, lucky, long-lived, starborn), inheritance (a + b + fresh)/3 plus a small drift, lineage (generation, parents); bred farm animals persist and carry a small yield bonus (<= 10% wool, eggs); a long natural life (game rule petAgeing), a quiet end that drops everything it carried | |
| Every mob an individual (ours) | have | mobs/individual.js: each mob (not bosses or folk) gets e.ind on first sight: a body size per kind (spiders 0.6-1.8x, wolves 0.85-1.2x, most 0.9-1.1x, splitting cubes fixed; bigger: health x size, damage x size^0.5, pace x size^-0.25; hitbox follows, babies half of their own size), health, damage, speed, defence, perception around its classic numbers (0.9-1.1 roll, traits strong/swift/keen-eyed/tough hide/hardy/frenzied/cowardly, defects limp/half-blind/frail/old/torn hide; each stat divided by its exact expectation, so every species averages its classic value), scars for the art (missing_armor, torn_wing, broken_horn, scarred_eye, torn_ear, scarred), rare abilities (fire arrows, door breaker, webber, wolf alpha, regenerating); applied as hits taken, damage to the player (dmgMul), pace and sight (entities.js); a tamed animal's genome grows from it; known by kills (1: build, 5: traits) or a bestiary page (all), sneak + empty hand inspects | door breaker and webber need the parity AI |
| Bond, home field and modest fighting (ours) | have | pets/bond.js: bond 0..1 from time together (12 h) and deeds (capped per day) lifts bite and health at most +15%, pace +4%; a fresh animal's own build stays 0.9-1.1x classic (tamed wolf 18-22, averaging 20) and horses keep their exact classic stats (only the bond adds health); pets living at the owner's home add ward/comfort/life/pace/nourish to its field (HOOKS.fieldAt in magic/field.js, capped 0.2 per aspect), a good field cheers them (mood: mends, bonds faster, ages slower); sneak + empty hand opens a glyph panel that shows more as the bond grows (pets/panel.js) | |
| Pets through portals | have | pets/index.js travelled/bringFollowers: pets that were following come along, the rest wait in their realm (animals.js queueRestore; before this, a portal dropped pets left behind) | |
| Followers and armies (ours) | have | army/followers.js: the war horn (28700, bone + iron + leather) on a grown-up of a woken settlement in your realm recruits that very person (6 lumen shards; it leaves the settlement with its record, name and trade memory via mobs/folk.js leaveSettlement, and walks home as folk again when sent home, rejoinSettlement; band cap 2 + 2 per realm settlement, max 12); issued gear by prosperity (villagers/realm.js), better dropped gear taken up and always given back; horn orders follow/hold/guard, sneak: fall back, at a creature: attack, at one of yours: post or (sneak) send home; morale; teleport to you past 12 and through portals; saved per realm; per player (another player's horn or hand does nothing to your band or pets, test/companions.test.mjs multiplayer). army/squad.js is the shared squad (formation, targets, leash, morale, skirmish) for friendly and raid bands | raid bands still use their own AI (squad.js ready to adopt) |
| Riding and saddles | have | systems/parity/vehicles.js + animals.js interact: an empty hand mounts any adult horse, donkey, mule or llama; untamed it throws you (pets ride-taming), tamed and unsaddled you sit but cannot steer; a saddle on a tamed horse (or any adult pig, an ash strider) equips it; sneak + use or the inventory key while riding opens the horse screen (pets/panel.js horseScreen: saddle slot, armour slot for horses, packs); riding HUD: the mount's hearts over the food bar, the jump bar over the XP bar (pets/panel.js rideHud); WASD with the camera, hold jump to charge, sneak gets off; pigs steered with a carrot on a stick (boost costs 7); mounts persist |  |
| Leads and fence tying | have | animals.js useOnAnimal/tickLeash (pull past 4, break past 10), lead on a fence ties | |
| Shearing with wool regrowth | have | animals.js shear (1-3 wool of its colour), graze (eats grass, regrows) | |
| Dyeing sheep | have | animals.js dye: any item with `dye: <colour>` (WP7's 16 dyes) | |
| Milking | have | animals.js: bucket on lowhorn/craghorn -> milk bucket (main.js use asks onUseEntity first), drinking clears effects |  |
| Egg laying and throwing | have | animals.js: cluckling egg every 5-10 min, thrown egg hatches 1/8 (1/32 of those four) | |
| Fleeing when hurt | have | entities.js:170,237 | |
| Bird flocks: boids, hundreds to thousands of birds (ours, Leif 2026-11-29) | have | **On the GPU** (gpuflock.js, Leif 2026-11-29: "do the bird simulation on the GPU instead ... tens of thousands of birds"; "keep everything only on the GPU and not copy back and forth"): the same boids as WebGL2 passes on float textures (4 RGBA32F state textures ping-ponged by MRT; a sort-free spatial hash built by 4 point-scatter passes with random per-step keys and the depth test, each cell holding up to 4 birds' positions; K-nearest topological neighbours from the up-to-108 a bird sees; per-flock centre / radius reduced on the GPU and read by the next step; terrain from a 128 x 128 toroidal height texture refilled row by row as you travel; spawn, split, merge and the lead-goose rotation as one-step uniforms; perching and take-off decided per bird on the GPU), drawn straight from the state textures (birds.js V with texelFetch instead of attributes). Nothing is read back; the CPU uploads 4 KB of flock parameters a step. Murmurations of 800-4000, at dusk now and then 5,000-20,000, spawned 35-90 blocks off; up to 51,200 birds (phones 8,192). ?birds=worker or no float render targets: the worker below. test/gpuflock.test.mjs (geese ranks and rotation mirrored with the GPU, the texel allocator, the shared tables, the controller); gpu.bench(n) in a page for GPU ms per pass (EXT_disjoint_timer_query_webgl2). Before: flocksim.js (boids in a Blob worker: spatial hash, typed arrays; topological neighbours (each bird follows its 7 nearest, like real starlings), separation, alignment, edge-weighted cohesion for sharp edges, own cruise speed per bird, goals, terrain grid, player and hawk scatter, perching with a landing flare, take-off hops, rain to cover, splits and merges). Murmurations (Leif 2026-11-29: "the bird formations don't look as natural as I imagine"): circle a roost, turns start on one side and run through the flock by alignment alone (it folds, stretches into ribbons, balls up), agitation waves (an excitable medium, ~30 ms per neighbour, then refractory) roll through as dark bands with speed and density waves, the flock breathes, a hawk sets off waves, and at the end it funnels down into the roost. Geese: a two-armed V (often a J) with wingtip-upwash offsets, drifting, rippling slots, wingbeats phase-locked down each arm, the lead goose dropping back and the next taking over. Gaits per species: starling flap-flap-glide, crow rowing with short glides, songbird bounding with wings shut, swift flicker-and-glide, gull / raven / hawk soaring; wingbeat rate by species, own speed and effort; every bird banks into its turns. birds.js (ecology by biome / time / weather; one instanced draw; the vertex shader takes the sim's wing phase, gait, bank and effort: four voxel wing poses, glides held, wings shut, roll, flare pitch; phone a fifth of the birds), audio/flocks.js (murmuration whoosh and a sweep on its turns and waves, geese honking on the wingbeat and trading calls at a lead change, caws, gulls, swifts, songbirds; positional, rate-limited); test/flocks.test.mjs (shape change, waves, banking, glides, lead changes, roosting) | starlings (dusk murmurations 300-3000), geese (V), crows, songbirds, gulls, swifts, bats, ravens (evil places), hawks |
| The living forest: wildlife and menace (ours, Leif 2026-11-29: "alive and breathing, with wildlife, and dangerous") | have | forestlife.js (cosmetic, no entities; one instanced draw of 1/16-block voxel boxes, LOD by distance, test/forestlife.test.mjs): squirrels on trunks (freeze, then scurry up), rabbits (dart off in zigzags), deer herds at forest edges at dawn/dusk (graze, watch, bolt together), foxes at dusk (sit and watch, slink off), owls on crowns at night (glowing eyes, head follows you, hoots, fly off), frogs on shores (croak, plop in); in dark woods at night eyes between the trees that go out when you stare or come close, a dark shape crossing at the edge of vision, footsteps in the leaves behind you that stop when you stop (then a twig), far howls; motes in canopy-gap sun shafts; drifting canopy dapples on the floor (world.js, non-Vibrant path). Rarer near spawn (spawns.js dangerAt), redder and more far out. Real predators: mobs/forest.js gloomwolf packs (forests, night, minDanger 0.15) and the hollowstag (old and dark woods, minDanger 0.6), the stalker AI (hold still when watched, close in from behind, pounce) | |

### Fishing

Classic Java fishing (Leif 2026-11-29: "make fishing the same as in Minecraft"); numbers in fishing.js FISH, tests in test/fishing.test.mjs.

| feature | status | evidence | our name |
|---|---|---|---|
| Fishing rod, bobber, line | have | fishing.js throwFrom (from the eye, 0.3 ahead, speed 0.6/len + 0.5 along the look), Bobber (gravity 0.03 out of water, drag 0.92, block collision); the bobber floats at 8/9 of the water cell and bobs by itself (random spring); the line sags from the rod tip ((f^2 + f) / 2), drawn per frame between ticks (HOOKS.render) | |
| Bite timing | have | lured 100-600 ticks (-100 per Lure level), then the fish approaches 20-80 ticks, then bites for 20-40 ticks (the reel window); each tick counts +1 more 25% of the time in rain, 1 less 50% of the time with no open sky (roof, cave): ~6-34 s at base, ~20% faster in rain, ~2x under a roof; any water (source or flowing) | Lure = Lurecall |
| The fish coming | have | lure-phase splashes 2.5-6 blocks out; the wake: two small white particles a tick in a V, running from 2-8 blocks into the bobber, bubbles under it; the bite: a splash sound, bubbles and spray, the bobber pulled under | |
| Loot tables | have | fishing.js CATEGORY, LOOT, categoryWeights, rollCatch: fish 85 / junk 10 / treasure 5, weight + quality x luck (quality -1 / -2 / +2; luck = Luck of the Sea + the Luck effect; LotS III 84.5 / 4.1 / 11.3%). Fish: Silverfin 60, Rosefin 25, Glassfish 2, Spinepuff 13. Junk: Lily Pad 17, Leather Boots 10 (0-90% durability), Leather 10, Bone 10, Flask of water 10, String 5, Fishing Rod 2 (0-90%), Bowl 10, Stick 5, Ink Sac x10 1, Snare Hook 10, Rotten Food 10, Bamboo 10 (rainforest and bamboo biomes only). Treasure: Bow and Fishing Rod (0-25% durability) and Enchanted Book, all enchanted at level 30 with treasure kinds; Name Tag, Spiral Shell, Saddle; one-of-a-kind (magic/identity.js) | Luck of the Sea = Deepluck; Spiral Shell (nautilus shell), Snare Hook (tripwire hook), Rotten Food (rotten flesh) |
| Open water | have | fishing.js openWaterAt (classic calculateOpenWater): the 5x5 round the hook, from the layer below up 3 layers, water sources below, air or lily pads above; checked through the approach and bite; otherwise no treasure (fish 89.5 / junk 10.5%) | |
| Reel in, XP, durability | have | a bite: the catch flies to you, 1-6 XP as orbs, rod -1; a mob hooked: pulled by 0.1 x the gap, rod -5; an item hooked: rod -3; the hook lying on a block: rod -2; nothing: free (Unbreaking through damageHeld); main or off hand | |
| The line breaks | have | beyond 32 blocks, rod out of both hands, another world (free); a hook lying on a block is gone after 1200 ticks; a hook in lava burns | |
| Fish mobs and buckets of fish | have | mobs/animals.js fish + AI.fish, buckets 1537-1540 (fishing.js, animals.js) | Silverfin (cod), Rosefin (salmon), Glassfish (tropical), Spinepuff (puffer) |

### Villagers (the settlement folk)

| feature | status | evidence | our name |
|---|---|---|---|
| Settlements in the world | have | structures.js _site_settlement (SETTLE_BIOMES); structgen/village.js: plaza, winding lanes, plots facing the street, chapel, smithy, tavern, granary, stalls, fields, barn, palisade. Most are dead (`village_ruin`: burned, plague-nailed, besieged, withered); living hamlets (`settlement`, LIVING.settlement 22%) get the hearth bell, beds and one trade station per house | settlements, hearth bell |
| Villager mob | have | mobs/folk.js def hearthfolk, AI.folk; spawned per bed around each hearth bell, records persist in the `folk` system; `entities.villagerLevel` set at runtime | Hearthfolk |
| Professions from workstations | have | mobs/folk.js claim/setProfession: nearest free station sets the trade, lost when the station breaks before any trade | smith, fletcher, weaver, farmer, cartographer, scribe, fisher |
| Trade offers, 5 tiers, XP unlocks | have | mobs/folk.js villagerLevel (TIER_XP), enchantRoll for gear offers and enchant.js tradeBook for librarian books (classic price); ui.js tradeScreen hands over every field of the offered stack |  |
| Demand pricing and restock twice a day | have | mobs/folk.js restockDue (2500, 6500) calls trades.js restock at the workstation | |
| Reputation and gossip | have | mobs/folk.js Gossip (major/minor positive and negative, trading; caps and daily decay), shared per settlement; hero bonus | |
| Currency | have | gameplay_blocks.js I(1400), names.js:15 | Lumen Shard (shown as Emerald) |
| Folk schedules, beds, workstation claiming, bell gathering | have | mobs/folk.js folkPhase (wake, work, gather, wander, sleep), bed and station scan, bell ring sends folk home | |
| Folk breeding | have | mobs/folk.js tickSettlement: free bed + 12 food, babies grow in 20 min; farmers and bread add food | |
| Cure a turned villager | have | mobs/folk.js hollowed_folk: undead kills turn folk (normal 50%, hard 100%); weakness + golden apple cures in 3-5 min; weakness splash from WP4 | Hollowed Folk |
| Settlement guardian golem | have | mobs/folk.js bellward, AI.golem, golemShape (iron T + pumpkin head), one per settlement of 5+ | Bellward |
| Wandering trader | have | mobs/folk.js wayfarer, wayfarerRoll 2.5-7.5% a day, wayfarerOffers, leaves after 40 min | Wayfarer |
| Villager needs and a utility scheduler | have | villagers/needs.js: food, rest, safety, comfort (the place's field), work, company drift by what a folk does; scoreActions/chooseAction weigh them against the hour, the trade's leanings and what the settlement lacks, with stickiness (no dithering) | |
| Folk chores in the world | have | villagers/work.js + index.js doAct: fields (till around a water cell, plant, harvest and replant), felling (replants a sapling), quarrying surface stone or a pit, hauling to the store, cooking raw crops at a hearth, mending their houses, torches at dusk, guards (weaponsmith, armorer) fight what comes, swaps between folk at the bell, gifts to a well-liked player. Only unedited voxels or their own are touched | |
| Survivors who settle | have | villagers/settle.js + index.js: rare lone survivors (survivorChance, more far out and near old places; the cured with no home too) rank the player's home and settlements by the home field (game.aura.at), free beds, light, safety, food and people; a free bed in your house is claimed (your own bed is reserved), else they settle near; three found a hamlet beside your home (hearth bell, well, fields) | survivors |
| Folk build their own houses | have | villagers/build.js: structgen houseSpec/placeHouse in the biome's palette, rasterised a column at a time inside the tick budget, built step by step from gathered wood and stone (clearing, walls bottom up, roof, then doors, lamps, a bed), scaffold posts while it climbs, a path to the plaza when done; sites refuse player builds (claims.js: world.modified minus the folk's own voxels, a radius kept free unless you set down a hearth bell) and a player voxel is never replaced | |
| Prosperity, prices, the home field | have | villagers/trade.js: classic trade numbers are the baseline; only a thriving settlement (prosperity > 0.6) adds up to 3 reputation to prices (FOLK_HOOKS.rep in mobs/folk.js) and one extra use at restock (> 0.8); folk who live in a warm home hum (a warm glyph), in a cold one they move out and the hamlet builds for them | |
| Store chests, pot cooking, camps, roads | have | villagers/store.js: real stacks in the folk's store chests synced both ways with their ledger (never a player chest outside their houses); kitchen pot recipes filled, watered, stirred and served by cooks; survivor camps (campfire, store chest, bedrolls) before a hamlet; roads to your home and between settlements | |
| Dormant villages woken by players | have | villagers/revive.js + index.js, one wake rule with the world arc (src/world/arc.js REVIVE, villageNeeds, lacks: a hearth bell, a bed, 3 lights, 4 crops or tilled plots (food thrown down by the well counts), no blight near the centre; a ruin that fell to siege or battle also wants its monsters cleared). Every village ruin (and every unliving settlement site) is a dormant settlement with 0-3 hidden survivors; the arc's scan runs a layer at a time. It wakes a stage at a time, past stirring only once the arc's wake gate is open: still, stirring (out of hiding, wary, no trade), trading, rebuilding (the ruined houses restored block by block from the village's own structgen plan, `site.restore` in structgen/village.js), alive | |
| Trade kicks life, the realm spreads | have | villagers/index.js FOLK_HOOKS.trade + realm.js: each trade adds to prosperity (bounded +0.25), joins the place to the trader's realm and is light for the world arc; prosperity tiers set gear (none, leather, chain, iron, skycrystal; shown on the model by villagers/gear.js: a tool in every worker's hands, helmet, breastplate and blade on guards in the armour's colour, more health), guards (more, harder hitting), house size and stone, room for more trades and the tier newcomers start at (journeyman at most); thriving places found daughter hamlets 60-110 blocks out and join them by road; realm strength feeds the arc and resists raids. Classic prices and XP unchanged | realm |
| Shadow and neglect | have | villagers/arc.js shadowAt + revive.js declineHour: under the arc's shadow an undefended place is raided when a player is near (raids.js g.raids.start) and otherwise declines (food, stores, folk leave) until it falls still again | |
| Multiplayer: shared settlements, reputation per player | have | mobs/folk.js gossipV/gossipOf/tradeRep take a player key (pidOf: the session key; single player keeps the one record); villagers run once a game tick however many players tick it, and count every player for nearness | |
| Town and city economies | have | villagers/economy.js + towns.js: a living or rebuilding town (structgen/town.js: settlement or village_ruin sites with site.size town or city and site.town { state, buildings [{ role, box [x0,y0,z0,x1,y1,z1], door [dir] }], centre }; a living town shares the folk system's 'set:' record) runs by the hour: jobs per building (farmers in fields, herders in barns, the baker at the mill or oven, smelter and smith in the smithy, woodcutters, carpenters at the sawmill, miners, weavers, tanners, scribes, merchants at stalls, clerics, guards), goods raw to processed to sold (grain to bread, logs to planks, ore and coal to iron to tools, wool to cloth, hides to leather), people eat and wear things out, the market sells above two days' need and buys what is short, prices 0.5-2x by need against stock; shortages raise only the classic `demand` field of offers (at most 6, never lowered); towns grow into their houses when fed and prosperous and shrink to fallen when not; rebuilding towns raise one fallen building at a time (in blocks too when a player is near: that one plot planned alone from the town's own layout and parameters through structgen/buildings.js buildType, pristine, the town planner's per-plot random stream, in the worldgen worker that planned the town, src/villagers/townpiece.js, { t: 'townpiece' }); on the main thread a town is read from the worker's compact record (structures.js townRecordOf); fields hold one more worker per 30 blocks of ground; caravans carry the widest-gap good between towns within 700 blocks: they wait at the gate for their way along the graded roads (gen.roadRoute, asked of a worldgen worker by a { t: 'route' } message, src/villagers/routes.js; between ticks on the server), then walk it block by block (straight across only where no road joins the towns; the way is asked again after a load); workers per building (up to 24) walk and trade in their classic trade near players; a caravan near a player is a wayfarer walking the road. A city hour costs well under 0.5 ms | towns |
| Town life near players | have | villagers/townlife.js + index.js: every lived-in settlement with a town record (villages too, at their scale) puts its people out by the hour: up to 80 in a city, 48 in a town, 24 in a village (a share of its population; fewer at night, half in a famine): workers at their buildings, a market crowd at midday (more on market days, every third day, with haggling), children on the squares, guards walking the walls and gates, merchants between store and stalls, revellers at inns and fires in the evening, a festival now and then in a thriving town; residents at home (cooking at the lit oven or fire in the morning, eating at the table in the evening, asleep in bed at night: each house's bed, hearth and table found once); animals in pens, horses at stables and inns, hens in yards, dogs and cats in the streets (pet markers from the structures builder spawn through parity/populate.js with our cat and dog). Far from every player a folk decides only now and then (LOD); a grid replaces scans of every entity | |
| Food at the heart | have | villagers/economy.js: field to mill (miller grinds wheat to flour at the windmill or watermill) to bakery (flour to bread; a town without a mill grinds its own, slowly) to market; the market stalls show the town's actual stock on their counters (bread and grain, cloth, tools, timber, stone, books, by the stall's role) and go bare in a famine (hungry folk, fewer out, the town shrinking); g.villagers.mills(x, z) gives each windmill's hub, face and whether it is grinding (a 'folk','mill' event when that changes) for turning sails on the art side | |
| Towns below | have | villagers/index.js underTowns + economy.js UNDER: the underworld's living sites (src/plan3d sitesNear / siteRecord: fungus villages, holds, lake docks, forges, with a town record in the same format) run as towns below ('under:' records): lichen beds and fungus farms feed ovens baking lichen bread, cave fish from the docks, glow lichen grown for light; torches, wool and iron wear out in the dark and are bought or carried down; surface towns make torches (chandler: coal and planks); caravans between a town below and a surface town climb the column's stair shaft to its well-head (plan3d topNode / edgesOf surface link) and go on along the surface roads; town life (residents, crowds at the market, guards) the same as above ground | |
| Far settlements grow | have | villagers/sim.js: unwatched settlements run coarse hours (gather, eat, builders pay for steps that are placed on the next visit), also for the real time the game was closed (saved timestamp), at most 72 hours caught up; everything persists in the folk and villagers systems | |

### Raids and raider threats

| feature | status | evidence | our name |
|---|---|---|---|
| Raider camp structure (outpost analog) | have | structures.js SPECS raider_camp (~735), LOOT | raider_camp |
| Raider mobs (archer, axe, caster, summoned spirits, siege beast) | have | mobs/raiders.js reaver, reaver_captain, cleaver, hexwright, rift_wisp, ironhorn; bog_crone in mobs/hostile.js | Reaver, Cleaver, Hexwright, Rift Wisp, Ironhorn |
| Omen and raid waves on settlements | have | raids.js waveComposition, waveCount (easy 3, normal 5, hard 7, +1 strong omen), Raid state machine; omen from a captain kill; hero after a win | the omen, hero |
| Settlements round every structure (Leif 2026-11-28: "no alone structure") | have | structgen/settlement.js settleAround, called by castle.js (also round estates), manor.js, ruins.js (towers and halls), empire.js (outposts), village.js (the edge), sites.js (homestead pens and wagons): in the ring between the core and the site footprint (FOOT: manor 72, tower/hall 40, empire_outpost 48, village 80/56) farms with an irrigation channel and crops, pens with livestock, a hen coop, a stable with horses, hitching posts and a wagon (content/settlement.js wagon wheels), workshops of the trades (buildings.js types), a market with an infinite well (2x2 pool: the two-source rule), a mine mouth with rails and a cart marker, a park with block statues (knight, king, horse, beast, gargoyle, obelisk, bust, monolith), fountains, flower beds, hedgerows, lamp posts, benches, a gazebo, a graveyard, orchards, lanes that step one block and bridges over streams, an enclosure with gates by class; four styles (style.js: good, evil, peasant, royal); evil darkens the ground (evil_decor.js evilGround: blighted soil, bones, skulls, soul fire, dead trees; evilWither after everything), cages, stakes, gallows, black banners; spawn markers (livestock, horses, the village bellward) are read by systems/parity/populate.js; plan.settlement records places, reach, ops, ms; test/settlements.test.mjs | settlement |
| Working staircases, thresholds, paintings, secret ways | have | houses.js: floors joined by a straight stair run along a wall (the last step set in the upper floor, the floor opened over the run, three clear above each step; a ladder only where the room is too small), the door's threshold step and the worn path capped at the sill (buildings.js weather); interior.js hangs framed paintings (content/settlement.js: vale, king, ship, hunt; thin, not solid) in lived-in rooms and keeps stair cells free (room.keep); secret.js joins cellars by hidden tunnels behind paintings in the cellar wall (walk through the picture), a hidden armoury or hoard midway (chests table armoury / treasury, weapon racks, a bellward on guard), an escape tunnel to a ladder shaft under a trapdoor in the brush (plan.under 'secret_way'); test/settlements.test.mjs walks every upper bed from the door and every secret way | staircase, secret |
| Manor (mansion analog) with residents | have | structures.js SPECS manor, structgen/manor.js (L/U/T/H/block plans, portico, hedged forecourt and fountain, stable, cellar or ritual chamber; its estate round it: settlement.js); mobs/raiders.js places cleavers and a hexwright once per manor | manor |
| Patrols | have | raids.js patrolCheck + balance.js PATROL (classic PatrolSpawner: first check at 12000 ticks, then every 12000 + rand(1200); from day 5, by day, 1 in 5; not in a village; 24-48 blocks out; block light <= 8; size ceil(local difficulty) + 1, at most 5, led by the banner captain); ours: never in the safe ring round spawn (dangerAt 0) | |
| Empire seats (woodland-mansion analog, huge, living) | have | structgen/empire.js planEmpireSeat + empire_rooms.js; structures.js STORY_SITES empire_seat (cell 9000, minDist 2500, FOOT 84); mansion / citadel / cathedral archetypes; throne room, war room, great hall, armoury, barracks, forbidden library, alchemy, ossuary, summoning circle (the heart), cells below, withered garden, skull-pillar wall and gatehouse or curtain walls; dark field at the heart 0.69-0.72, throne 0.61-0.63, rooms mean 0.57-0.59 (a manor 0.007) | empire seat |
| Pillager outposts and forward camps | have | empire_outpost (static, cell 3600, minDist 1200: tower with war standard, palisade, cages) and war_camp (raised by the empire toward its target, built in the world when a player first comes near) | outpost, war camp |
| Active empires (armies, outposts, patrols, raids on homes and hamlets) | have | src/empires/sim.js (hourly strategic tick: gather, recruit, notice targets by worth and nearness, camps, patrols, march, omen, raid or spoil, setbacks, fall), src/empires/index.js live glue; four powers in src/empires/lore.js | the Hexwright Conclave, the Silt Throne, the Unbelled Host, the Shuttered Court |
| Realm seats: the Gilded Hoard (Ember), the Ash Vale ossuary, the Shuttered Court of the Isles (Void) | have | structgen/empire.js planRealmSeat + realmSeatsNear (structures.js near dims 1 and 2): Hoard seats on soot-stone plinths cut into the realm (cell 1800, clear of bastions, fortresses and halls), the Silt Throne's ossuary in an Ash Vale (an outpost of the overworld Silt Throne when known), the Court's seats on outer isles round the Pale City (one isle in an 8 x 8 block, within 4 km, never the city); realm troops from lore REALM_FACTIONS (cinder thanes rule the Hoard with lampwraith mages, ember hagglers and cinder boars; greyed hagglers and cinder skeletons the vale; pale shells, voidlings and gloom magi the isles); the Hoard reaches the overworld at 1:8 and raids only in a campaign, coming up through a ruined gate near the target; the isles never raid. Seed 1234: 25 Hoard seats and 25 isle seats within 6 km | Gilded Hoard, Shuttered Court of the Isles |
| Raiders in houses; raid squads; followers count | have | army/squad.js steer: one path service for both sides (SERVICES.nav from the parity package: A* over the shared section block cache, doors by profile 'open' / 'break', stairs, falls, hazards; mobSteer hooks or villagers/path.js A* when it is absent); followers and raiders use it; mobs/empire.js raidSteer: prey out of sight -> a path through rooms, doors and stairs; live raid bands are src/army/squad.js squads (order attack, anchored on the target, the captain leads, morale breaks under losses); powerOf counts sworn followers (+0.12 each) and tamed pets (+0.06) within 48 blocks | |
| Illusioner analogue | have | mobs/empire.js mirror_magus (classic: 32 hp, a bow, blindness 400 ticks every 340, four mirror images lasting 60 ticks while it turns unseen); a mage of the Shuttered Court (overworld and isles), not in raids (as classic) | mirror magus |
| Gleaner music and splitting | have | a note block within 16 blocks calls it for 600 ticks and it delivers there; dancing to a playing jukebox within 10, a cave crystal shard splits it in two (6000 ticks apart), as the classic allay | |
| Occupied castles as holdings | have | empires/index.js holding(): castles in state 'occupied' (structures builder, land.js + evil.js plan.occupied) found round players become outpost-like holdings of the nearest power (within 9 km, else their own band); garrison from the plan's post markers (8-12 by danger), the lieutenant on the throne post; slaying it frees the castle: the empire loses the holding, the front is beaten back, `game.empires.freed` records it and `events.emit('empire', 'freed', { id, x, z, kind: 'castle', by })` lets the villagers' realm take it as held | |
| Composed valley slots | have | structgen/empire.js EMPIRE_SCENE (pillager_outpost, war_camp) renders through sceneRenderer; slotAllowed(kind, x, z, allowNearSpawn); empires/index.js adoptSite keeps a near-spawn composed site to at most 2 reavers or cleavers | |
| Pillager crossbow, doors in raids, the gleaner (allay analogue) | have | raiders.js crossbowStep (classic: charge 25 ticks, hold 20-40, loose within 8 blocks at 1.6 b/t for 3.5-5; a bolt shows on the bow while loaded); mobs/empire.js doorTick (raiders in a raid open wooden doors; a cleaver breaks one on Hard in 240 ticks, mobGriefing on; iron doors hold); gleaner: freed from an outpost cage, given an item it gathers the like within 32 blocks and brings it to you, an empty hand takes it back | gleaner |
| Classic illager numbers, hero gifts, raid bar | have | balance.js ILLAGERS (pillager/reaver 24 hp and its crossbow 8.5%, vindicator/cleaver, evoker/hexwright with fangs, vexes and the totem, vex/rift wisp, ravager/ironhorn, witch/bog crone), OMEN, RAID, HERO; hero discount in trades.js price; folk within 5 blocks toss the hero a gift every 600 + rand(6000) ticks (empires/index.js heroGifts); a thin glyph bar (ᛝ, remaining raiders, dots for waves to come) at the top while a raid is on near you; outposts hold a caged bellward (the caged golem); seat mage posts are hexwrights (evokers) or gloom magi | |
| Empire raids (bad omen, waves, captains, evoker/witch/ravager mix) | have | sim.js raidPlan: classic raids.js waves (easy 3, normal 5, hard 7, +1 at omen > 1) plus a gloom magus from wave 3, a warlord on the last wave; omen signs: horns, a darkened sky, black banners; hero (omen level, 40 min) + Elixirs of Dawn and Life on a win | warlord, gloom magus |
| World arc (stir, light, shadow; gates; revival) | have | src/world/arc.js; see "World arc and empires" | |

### Hostile and neutral mobs by realm

| feature | status | evidence | our name |
|---|---|---|---|
| Undead melee that burns by day | have | entities.js:82, :234 | Mirewalker |
| Skeleton archer | have | entities.js:85, AI :248 | Bone Archer |
| Wall-climbing spider | have | entities.js:88 | Crawler |
| Neutral-by-day behaviour | have | mobs/hostile.js AI.climber: the crawler is calm in sunlight until hurt | |
| Fuse exploder | have | entities.js:91, AI :259 | Bloomer |
| Teleporting tall mob | have | entities.js:100, teleport (184) | Voidling |
| Splitting slime | have | mobs/hostile.js gel_cube_l/m/s split 2-4 on death; spawns.js swamp by moon fullness, slime chunks below sea-80 | Gel Cube |
| Hot-realm hopper | have | entities.js:97 | Magma Blob |
| Hot-realm fireball flyer | have | entities.js:94, AI flyer | Cinder Imp |
| Hot-realm armoured skeleton with decay hit | have | entities.js:103-104 | Charred Skeleton |
| Hot-realm neutral traders and beasts (piglin, hoglin, strider analogs) | have | mobs/realm.js + mobs/realm_folk.js (classic numbers in balance.js REALM): hagglers hostile unless you wear gold, barter a gold ingot for 6 s on the classic 459-weight table, the band within 16 angers 30 s when gold is mined or a chest opened, grey after 15 s out of the realm; cinder boars 40 hp, 3-8 and a toss, breed on ember fungus, shun glimmer fungus / gates / soul anchors within 7, grey after 15 s; ash strider on lava | Ember Haggler, Cinder Boar, Ash Strider |
| Haggler details: picks up thrown gold, young, crossbows, soul fire | have | mobs/realm_folk.js, on the shared navigation (SERVICES.nav paths, fly3D for wraiths, line of sight from parity/ai): hagglers and thanes call their band within 16 when one sees you, keep with their band when calm, and back away from the greyed (6) and from boars that outnumber them (8); boars keep in herds (8), one hurt brings the adults within 16, the young panic; lampwraiths hover on 3D paths 6-12 off and 3 above, flare 3 s and fire 3 bolts 6 ticks apart when they see you; a dropped gold ingot is walked to and bartered; other golden things are kept and dropped on death; 20% are young (never grow, never fight or trade); half carry crossbows (keep 4-8 off, a bolt every 40 ticks); the held weapon drops 8.5% (+1% per looting level); they flee soul lanterns, torches, campfires and fire within 8; cinder boars back off when hagglers outnumber them within 8 | |
| Piglin brute, zombified piglin, zoglin analogs | have | mobs/realm_folk.js cinder_thane (50 hp, golden axe 13, always hostile, bastion residents), greyed_haggler (neutral, band anger within 20), greyed_boar (hunts everything) | Cinder Thane, Greyed Haggler, Greyed Boar |
| Blaze analog (fortress spawners, 3-bolt volleys, rod drop) | have | mobs/realm_folk.js lampwraith: hovering flyer, volleys of 3 fire bolts (5), melee 6, drops 0-1 ember core (the rod role); fortress cages hold it (cageMob); fortress-bounds spawns at classic weights. Cinder imp is now the ghast role (10 hp, wail tear, blast powder). Its fire bolt bursts at power 1 on impact; a blow in reach sends it back where you look, and a returned bolt kills an imp outright. Pale shell husk: 50% + 6.25% per looting level | Lampwraith |
| Biome variants (desert, frozen, drowned, swamp) | have | mobs/hostile.js dune_walker, frost_archer, tidewalker (fork 6%), bog_archer; spawns.js swaps by biome | Dune Walker, Frost Archer, Tide Walker, Bog Archer |
| Witch-like potion thrower | have | mobs/hostile.js bog_crone (swamp, rare; raids wave 4+), throws slow/poison/weakness/harm, drinks to heal | Bog Crone |
| Night flyer for sleepless players | have | mobs/hostile.js hushwing, flyerOdds after 3 days awake, swooping AI | Hushwing |
| Stone-hiding pest and cave spider | have | worldgen.js places hollow_stone / hollow_duskstone; mobs/hostile.js stone_mite wakes its kin; vein_crawler spawns in mines (spawns.js) | Stone Mite, Vein Crawler |
| Ocean guardians at the drowned citadel | have | mobs/realm.js tide_sentinel (beam, spines), three elder_sentinel per citadel with mining weariness | Tide Sentinel, Elder Sentinel |
| Void-city turret mob (shulker analog) | have | mobs/realm.js pale_shell, homing bolts with levitation, four per void city | Pale Shell |
| Deep-dark blind hunter | have | mobs/realm.js listener: rises after 4 sounds in the deep city (mining, steps, `sound` events), tracks noise, pulse through armour | The Listener |
| Wind-caster for challenge vaults | have | mobs/realm.js gale_wisp (wind bolts knock back), spawns.js vault rows | Gale Wisp |
| Neutral animals (wolf, bee, bear, goat, golem, dolphin, llama) | have | wolf (greymaw), bee (bloomwing, stings), goat (craghorn), golem (bellward); systems/parity/fauna.js: bear (frostbear, snowy lands, bites back), llama (packhorn, spits), dolphin (tidesong, oceans, Dolphin's Grace to swimmers alongside) | greymaw, bloomwing, craghorn, bellward, frostbear, packhorn, tidesong |
| Water mobs (fish, squid, turtle, axolotl, frog) | have | cod, salmon, tropical fish, pufferfish (mobs/animals.js); systems/parity/fauna.js: squid (inkling, ink sacs, ink cloud), turtle (shellback, beaches, scutes -> turtle shell helmet: water breathing 10 s), axolotl (mireling, hunts fish and drowned, plays dead and mends), frog (croaker, swamps, hops and swims) | silverfin, rosefin, glassfish, spinepuff, inkling, shellback, mireling, croaker |
| Spawn rules: light, caps, cave or surface | have | spawns.js SPAWNS per realm and biome (weights, groups, moon, slime chunks, structures, caps), pickSpawn, spawnTick, addSpawn; entities.js spawning() delegates to spawnTick and honours doMobSpawning |  |
| Spawner cages in dungeons | have | main.js tickCages (870); structgen plans mark cages and spawn hooks (`plan.markers`, t: 'cage' / 'spawn') | spawner_cage |
| Mob pathfinding | have | systems/parity/mobworld.js findPath/steerMob: chasing melee mobs walk an A* path (binary heap, 600 expansions, steps up 1 and down 3, no lava) refreshed every second or when the target moves (entities.js HOOKS.mobSteer); folk keep their own planner (mobs/folk.js) |  |
| Mob equipment and rare drops | have | systems/parity/mobworld.js: undead spawn with armour (15%, classic tier odds leather/gold/chain/iron/skycrystal, piece by piece) and 5% a weapon, armour soaks their hurt, weapons hit harder; 55% pick up better gear from the ground (then always drop it, persistent); drop chance 8.5% + 1% per Spoils, worn; WP5 rare drops (tide fork, pennant, undying knot, gust core, dusk membrane) |  |
| Despawning by distance | have | entities.js:225 | |
| Burning, fireproof, lava damage | have | entities.js:234-235,305 | |

### Bosses

| feature | status | evidence | our name |
|---|---|---|---|
| End-realm boss with healing crystals, dives, bolts | have | entities.js bossAI (~312), main.js checkBoss (1063), onBossDead (1072) | The Hollow Warden |
| Boss health bar | have | ui.js:110,157 | |
| Summoned three-headed boss (skull pattern on ashsoil) | have | main.js trySummon (898), entities.js:106, triadAI (351) | Ashen Triad |
| Boss rematch and exit gateways to outer isles | have | systems/parity/realm.js: four void crystals on the exit portal's rim close it, restore the spire crystals and call the Warden again (void crystal recipe); every kill opens one rift gateway on a 96-block ring (max 20) to a far isle ~1000 out (gen.voidIslesNear) with a gateway back; the egg on the first kill | rift gateway |
| Deep-dark guardian and ocean elder guardian mini-bosses | have | mobs/realm.js listener (deep city) and elder_sentinel (three per citadel), `def.mini` shows the boss bar within 48 (ui.js hudTick) without the end-boss ending |  |

### Day, night, weather, sleeping

| feature | status | evidence | our name |
|---|---|---|---|
| Day/night cycle (24000 ticks), sun, moon, stars | have | main.js tick (~318), sky.js | |
| Raymarched clouds with overcast fronts | have | sky.js:20,39-60 | |
| ONE LOOK sky and weather (v0.55, Leif 2026-11-29 "one looks mode ... the volumetric ones were better: optimize them"; "the sky flickers so much"; "these clouds don't look natural, no variety, no natural formations"): the baked HDR sky (Rayleigh + Mie single scattering, golden hour, blue hour, moon halo by phase, Milky Way, weather-field cirrus, an altocumulus mid layer that comes and goes) and VOLUMETRIC CLOUDS from a live weather field baked on the GPU every 4th frame (WX_F: regional coverage, worley clusters, ~110-block cumulus cells that each grow, mature and dissolve in place over 4-9 min, a type/height channel, cirrus) tiling over 3 km, advected by the wind; shapes by Schneider's Nubis model (height gradient with flat bases and rounded shoulders, perlin-worley billows thresholded by coverage, fine erosion wispy at the base and cauliflower above) so a sky holds flat stratocumulus, fair cumulus fields with gaps, towering congestus, and under storm fronts separate cumulonimbus towers with anvils over a lower dark deck; one 32^3 3D noise texture (one read a sample); third-res raymarch (32 jittered steps on high, 22 / 16 lower, 14 phones) with temporal reprojection (95 % history by cloud world point, misses keep their history too) and a tent upsample in the dome: still frames match; light = 3-tap optical depth, three multiple-scattering octaves, HG silver lining, Beer-Powder edges, dark bases; the sun's colour on the clouds comes from its air mass (white, gold, orange, red, then the moon takes over once both are dark: no jump); sun, moon and stars hide behind clouds; THE MOON (Leif: "a huge-looking dark fantasy moon", "like our moon but pixelated, with the classic spots"): ~15 degrees across (MOON constants: size, dist, halo, horizonScale, offset for the vista builders), 48-px pixel art of our Moon's near side (maria in their real layout, Tycho and Copernicus with rays, Aristarchus, Plato, Grimaldi), lit by phase with a crisp terminator, silver-blue high and amber and 1.35x larger near the horizon, a blooming cold corona with a 22-degree ring under ice cloud and an aureole when thin cloud passes, silver-blue moonlight on the land; composited behind the terrain by the dome; soft cloud shadows from the same field (world.js / grassfield.js cloudCover). Lightning inside the clouds, rain streaks, puddles and fog thickening as before | have | sky.js CLOUD_FIELD, WX_F, NOISE_F, VOL_F, SKY_F, renderVolume; world.js cloudCover | |
| Moon phases | have | weather.js moonPhase/moonBrightness (8 phases, drawn on the moon), slimeOdds/spawnOdds for WP5 | |
| Rain and snowfall by biome | have | weather.js WeatherClock (seeded), precipAt (biome temperature, dry deserts), precipFx; sky.js setWeather/shadeWeather darkens and closes the sky |  |
| Thunderstorms and lightning (fire, mob conversion) | have | weather.js strike: flash, fire, damage, CONVERT table (Bloomer gets `charged`, entities.js bloomer blast radius 6); lightning fire by difficulty level |  |
| Snow layer build-up and water freezing | have | weather.js surfaceRandomTick, content/fluids.js snow_layer_1..7, snowball | snow layer |
| Sleeping skips the night, sets spawn, blocked near monsters | have | main.js sleep (839) | |
| Beds explode in other realms | have | main.js sleep (839) | |
| Realm respawn anchor | have | systems/parity/realm.js: soul anchor charges 0-4 with sunshard (ids 302-305, light 3/7/11/15), sets the spawn in the Ember Realm, each respawn spends a charge (main.js respawn/respawnPoint), bursts (power 5) anywhere else; recipe | soul anchor |
| House detection (enclosed and roofed) | have | main.js isHouse (849) | |

### Fluids, fire, explosions

| feature | status | evidence | our name |
|---|---|---|---|
| Water and lava sources, buckets | have | main.js use (~609), blocks.js:64-65 | |
| Flow levels and spreading | have | fluids.js tickFluid: water 7, lava 3 (7 in the Ember Realm), falling columns, slope finding, drain, currents (flowVector/applyCurrent), resumes at unloaded edges |  |
| Infinite water source rule | have | fluids.js tickFluid (2 side sources over solid or source) | |
| Lava + water: obsidian, cobblestone, stone, basalt | have | fluids.js lavaContact (on every neighbour change) and the falling rule (stone); basalt over ashsoil beside packed ice | abyssal basalt |
| Waterlogged blocks | have | fluids.js setWaterlogged side table (acts as a source, saved, bucket fills/empties); rendered (worker.js); synced in multiplayer (net/client.js, server-mp) |  |
| Water evaporates in the hot realm | have | main.js use (~658) | |
| Underwater fog, drowning, air bar | have | main.js render (~366), player.js:218 | |
| Fire block, spread, burnable blocks, rain putting it out | have | fire.js tickFire (MC odds per flammability, 4 ages, burnout, rain, `rules.doFireTick`), lavaIgnite, flint striker onUse, bodies burn; pale flame burns forever on ashsoil | fire, pale flame |
| Explosions with block destruction, drops and chain reactions | have | entities.js explode (196) | Blastkeg (Powder Keg) |
| Blast resistance per block | have | systems/parity/mobworld.js: classic blasts (1352 surface rays, power * 0.7-1.3, -0.3 * (resistance + 0.3) per 0.3 step), resistance per block (balance.js BLAST; pick blocks from hardness 1.5 resist 6, 50+ 1200, liquids 100, bedrock 3.6M), drops 1/power, containers spill, exposure damage (impact^2 + impact) / 2 * 7 * 2r + 1; replaces entities.explode |  |
| Pressure-plate traps | have | main.js tickTraps (890) | pressure_tile |

### Logic circuits

| feature | status | evidence | our name |
|---|---|---|---|
| Power dust and wires with signal strength 0-15 | have | systems/parity/glimmer.js updateNetwork: glimmer dust lays glimmer trace; a whole network is recomputed at once (largest first, -1 per block, 15 max), climbs and drops a block, powers the block under it and beside it, lit state glimmer_trace_on (content/parity.js 307); test/parity.test.mjs | glimmer dust / glimmer trace |
| Power source block and power ore | have | glimmer block gives 15 to every neighbour (9 dust, back to 9); glimmer ore and dusk glimmer ore drop the dust (content/imported.js); systems/parity/glimmer.js emits | glimmer block / glimmer ore |
| Inverter torch | have | systems/parity/glimmer.js: the glimmer torch is lit unless the block it stands on is powered (2-tick delay), strongly powers the block above, burns out after 8 flips in 60 ticks and rests 160 (glimmer_torch_off, content/parity.js 308) | glimmer torch |
| Repeater (delay, lock) | have | systems/parity/glimmer.js: the glimmer relay faces the player, takes the signal from that side and puts out 15 after 1-4 redstone ticks (use cycles it), locked by a powered relay or gauge pointing into its side | glimmer relay |
| Comparator (compare, subtract, read containers) | have | systems/parity/glimmer.js: the glimmer gauge compares or subtracts (use toggles) its rear signal against the strongest side, reads a container behind it or behind a block (floor(1 + fill * 14)), 2-tick delay | glimmer gauge |
| Pistons and sticky pistons (push limit 12) | have | systems/parity/glimmer.js extendRam/retractRam/pushSet: rams face the player, push up to 12 blocks (13 fails), not obsidian, bedrock, containers or extended rams, break replaceables into items; sticky rams pull one back; gel and honey drag what touches them; ram heads 310-311 | ram / sticky ram |
| Observer | have | systems/parity/glimmer.js: the watcher sees any change of the block its face looks at and sends a 2-tick pulse out of its back after 2 ticks | watcher |
| Hopper | have | systems/parity/glimmer.js tickFunnels: every 8 ticks the funnel pushes one item into the container under it (else beside it), then pulls one from the container above or a dropped item over it; kilns fill input from the top, fuel from the side, give output from below; locked by a signal | funnel |
| Dropper and dispenser | have | systems/parity/glimmer.js act: on a rising signal (4-tick delay) the spout (content/parity.js 312) drops one item or feeds the container in front; the thrower shoots arrows (tipped too), places and fills buckets, uses bone meal, lights with a flint striker, primes blastkegs, puts armour on you, else drops | spout, thrower |
| Levers | have | systems/parity/glimmer.js useLever: stone lever / stone_lever_on (content/parity.js 309), 15 to its neighbours, strongly powers the block under it; recipe stick over cobblestone |  |
| Buttons | have | systems/parity/glimmer.js useButton: wooden 30 ticks, stone 20 ticks of 15, strongly powering the block under it |  |
| Pressure plates (powering) | have | systems/parity/glimmer.js tickPlates: wooden (anything, items too), stone (players and mobs), light weighted (1 per entity, max 15), heavy weighted (1 per 10); released 20 (weighted 10) ticks after the last one leaves |  |
| Tripwire hooks | have | systems/parity/glimmer.js tickSnares: string lays a snare line; walking into a line strung between two facing snare hooks (up to 40 apart) powers both for 10 ticks; sneaking passes; hook recipe | snare hook, snare wire |
| Powered doors, trapdoors, gates | have | systems/parity/glimmer.js evaluate: doors (either half), trapdoors and fence gates open on a rising signal and close on a falling one; iron doors and trapdoors only so (main.js toggleDoor powerOnly) |  |
| Lamps | have | systems/parity/glimmer.js: glimmer lamp lights (glimmer_lamp_lit, light 15) while powered, directly or through a block; recipe dust around sunshard | glimmer lamp |
| Note block | have | systems/parity/glimmer.js useChime/playChime: 25 pitches (use steps), the instrument from the block under it (16 classic instruments, audio note event), plays on a rising signal, muffled by a block on top | chime block |
| Daylight sensor | have | systems/parity/glimmer.js sunLevel: the sun gauge gives 0-15 by daylight under open sky, every second; use inverts it | sun gauge |
| Target block | have | systems/parity/glimmer.js hitTarget: an arrow in the bullseye gives 1-15 by how near the middle it struck, for 20 ticks (8 for other things) | bullseye (target block) |
| Auto-crafter | have | systems/parity/glimmer.js: the crafting press (content/parity.js 313) holds a 3x3 grid (own screen, watchdog-tracked slots) and crafts one result on a rising signal into the container in front, else out of its face | crafting press |
| Sound sensor and calibrated sensor | have | systems/parity/glimmer.js noise: the hush sensor (314) hears steps (not sneaking), block changes and chimes within 8 blocks, 15 nearer to 1 farther, for 40 ticks; the tuned hush sensor (315) only hears the frequency its front input names | hush sensor, tuned hush sensor |

### Transport

| feature | status | evidence | our name |
|---|---|---|---|
| Rails (plain, powered, detector, activator) | have | content/parity.js 316-323 + systems/parity/vehicles.js shapeTrack: mine track lies along x or z, curves (plain only) and slopes up to a track one higher, shaping itself to its neighbours; gilded track boosts 0.06/tick when powered and brakes when not; pressure track gives 15 while a cart is on it; trigger track throws riders off, primes blastkeg carts; recipes | mine track, gilded track, pressure track, trigger track |
| Minecarts (plain, chest, hopper, explosive) | have | systems/parity/vehicles.js tickCart: carts follow the track cell to cell (slopes 1/128 per tick, max 0.4 b/t, drag 0.997 ridden / 0.96 empty), roll off ends, ride (sneak leaves), push when walked into; chest cart (27 slots), funnel cart (picks up items, locked by a trigger track), blastkeg cart (bursts on a hard stop, a trigger track or a striker); two hits break into the item and its contents; saved | mine cart |
| Boats and chest boats | have | systems/parity/vehicles.js tickBoat: placed on water, float at the surface, forward / back thrust and A/D turning, water drag 0.9, fast on ice, slow on land; the chest boat holds 27 (sneak + use); break into the item and contents; saved |  |
| Rideable horse-like mounts with armour | have | systems/parity/vehicles.js steer: a saddled dunrunner follows the keys at its mount speed, hold jump to charge a leap (0.4-1.0); barding (leather 3, iron 5, golden 7, skycrystal 11 points) takes 4% of each hit per point (entities.damage wrapper) | dunrunner, barding |
| Lava-walking mount | have | mobs/realm.js ash strider walks the lava sea (AI.strider); saddled, it carries you where you look while you hold a fungus on a stick (systems/parity/vehicles.js steer), use boosts it 2x for 2 s at 7 wear; recipe rod + ember wart | ash strider |
| Spectral arrow and fire charge | have | content/realm.js + mobs/realm_folk.js: glimmer arrow: shot first after tipped arrows (bow, crossbow, thrower); what it hits glows 10 s and shows through walls; ember charge: lights fire, gates and kegs by hand; a thrower fires it as a fire bolt; recipes are classic: 4 sunshard dust + arrow -> 2; blast powder + ember dust + coal -> 3 | Glimmer Arrow, Ember Charge |
| Gliding wings and rocket boost | have | wings mend with dusk / night membrane (classic phantom membrane, enchant.js repair item); systems/parity/vehicles.js glideHook: drift wings worn in the chest slot; jump in mid-air to glide with the classic lift and dive formula, a low box, wall hits hurt, 1 wear per second; a sky rocket used in flight boosts (classic 0.1 + pull toward 1.5 b/t for 22 ticks); rockets also load a crossbow; recipe paper + blast powder | drift wings, sky rocket |
| Hot-realm portal with 8:1 coordinates, link-or-build | have | main.js tryPortal (960), travel (1000), onArrive (1016) | Ember Gate |
| End-realm gate from eyed frames | have | main.js setEye (947), blocks.js:241-242 | Void Gate, rift frames |
| Thrown teleport item | have | systems/parity/combat.js throwPearl: rift pearl thrown (1.5 b/t, gravity 0.03), teleports you where it lands with 5 fall damage, 1 s cooldown | rift pearl |

### Navigation and information

| feature | status | evidence | our name |
|---|---|---|---|
| Coordinates and debug overlay | have | ui.js setDebug, F3 | |
| Maps (explore, zoom, copy, lock, markers) | have | systems/parity/navigate.js: a blank chart (8 paper + compass) becomes a 128x128 chart aligned to its scale grid, explored around you as you hold it (block top colours from the atlas, height shading, water depth), drawn beside the hotbar with your arrow; banner marks; copy/zoom/lock at the cartography table; saved per world | chart |
| Compass | have | systems/parity/navigate.js: held in either hand, a needle beside the hotbar points at the world spawn; spins in the other realms; recipe 4 iron + glimmer dust |  |
| Lodestone-linked compass | have | systems/parity/navigate.js bindLodestone: use a compass on a lodestone (one splits off a stack); it points there in that realm and spins once the lodestone is gone; lodestone recipe |  |
| Death-point compass | have | systems/parity/navigate.js: the echo compass points at your last death in that realm (recorded on death, saved); recipe hush shards + compass | echo compass |
| Clock | have | systems/parity/navigate.js: the sun dial's disc turns with the time of day (sun and moon halves), spins outside the overworld; recipe 4 gold + glimmer dust | sun dial |
| Explorer maps from traders | have | trades.js cartographer sells tide/wild charts; systems/parity/navigate.js openExplorer finds the nearest citadel / manor (structures.js cells), centres a scale-1 chart on it with an X and sketches land and sea from the generator |  |
| Readable lore (tablets, stands, letters) | have | main.js openBlockUI lore (749), structures.js loreAt (682), ui.js loreScreen | |

### Storage and inventory

| feature | status | evidence | our name |
|---|---|---|---|
| Player inventory, hotbar, offhand, armour slots | have | player.js:23, ui.js:327-343, main.js:270 | |
| Drop, pick-block, creative item picker | have | main.js dropHeld (576), pickBlock (585), ui.js creativeScreen | |
| Item entities: physics, magnet pickup, 5-minute despawn | have | entities.js tickDrops (~382) | |
| Chest (27 slots), with world loot | have | main.js blockEntity (720), structures.js lootAt (704) | |
| Double chest | have | chests.js pairCandidates/linkChest: two chests side by side open as 54 slots; breaking one keeps the other single with its things (main.js breakBlock) |  |
| Barrel | have | gameplay_blocks.js:47 `ui:'chest'` | |
| Portable box that keeps its contents | have | systems/parity/build.js: the 17 travel chests (27 slots) break into an item that carries its contents (stack.items) and place back full; they never go into a bundle; tide shards + chest recipe, dyed by shapeless dye | travel chest |
| Linked private storage across the world | have | content/parity.js 324 rift chest (light 7, 22.5 hardness, 8 obsidian unless Gentlehand) + systems/parity/build.js: every rift chest opens the same private 27 slots (saved); recipe 8 obsidian + void eye | rift chest |
| Bundles | have | gathered bundle (gameplay_blocks.js) + systems/parity/build.js bundlePut/bundleable on the UI: any item by classic weight (64 / stack size, 64 in all), a bundle inside weighs 4 + its contents, stacks keep every field; travel chests stay out |  |
| Contents drop when a container breaks | have | main.js breakBlock (~549) | |

### Decoration and building

| feature | status | evidence | our name |
|---|---|---|---|
| Signs with text | have | decor.js: sign on walls or the floor, 4 lines of 15 characters on a canvas texture, use to edit | sign |
| Banners and patterns | have | decor.js banner on a wall or the floor, bannerPixels and applyLayer, loom screen | banner |
| Item frames | have | decor.js frame: holds any item, use turns it 8 ways, breaking drops both | item frame |
| Paintings | have | decor.js painting: a seeded ruin-and-sky picture per position (paintingCanvas); blocks.js:245 canvas block too | painting |
| Armour stands | have | decor.js stand: use with armour swaps that slot, an empty hand takes all of it back | armour stand |
| Flower pots | have | decor.js potUse: any cross plant or sapling | flower pot |
| Carpets | have | 16 carpets (building.js PLAN carpets), 2 wool -> 3 | carpet |
| Glazed and patterned tiles | have | 16 glazed tiles (content/imported.js) fired from the 16 dyed fired clays in the kiln (systems/parity/build.js SMELT); facing on placement (orient.js); painted tile (blocks.js) | glazed tiles |
| Dyes (16 colours) for wool, glass, beds, clay, concrete, banners | have | 16 dyes (building.js DYE_SOURCES) dye wool, stained glass and banners; beds (any bed + dye, systems/parity/build.js), fired clay (8 + dye), plaster powder (4 sand + 4 gravel + dye), travel chests (+ dye) |  |
| Coloured beds | have | content/parity.js 332-361: 15 colours beside the red bed (foot and head bases, orient.js facings with the bed's own top turns, tiles recoloured from the bed painters); systems/parity/place.js places foot + head along your look and marks every facing's part and way (sleep, respawn, breaking both halves work as for the red bed); 3 wool + 3 planks, or any bed + a dye |  |
| Candles | have | plain candle states 374-380 and 16 dyed candles x 1-4 x unlit/lit in 29700-29827 (content/parity.js); systems/parity/wonders.js: placed unlit, stack to four of one colour, a flint striker lights them (light 3 per candle), a bare hand puts them out, candle + dye recipe, drop as many as stood | candle |
| Heads and skulls | have | content/parity.js 370-373 mirewalker head, bone archer skull, bloomer head, crawler head (+ ash skull): dropped when a charged bloomer's blast kills that mob (systems/parity/wonders.js), placed by clicking a block, worn in the helmet slot | Ash Skull, heads |
| Lanterns and lamps | have | blocks.js:99,155,164,192 | glow lamp, old lantern, ember lantern, tide lantern |
| Bells | have | gameplay_blocks.js:48 hearth_bell; mobs/folk.js UI_SCREENS.bell rings it: folk go home, raiders within 48 are marked | Hearth Bell |
| Decorated pots from sherds | have | systems/parity/wonders.js: four potsherds or bricks in a diamond make a painted urn; use an item on an urn to put one stack in it (BE, spills when broken) | Painted Urn |

### Light, beacons, music

| feature | status | evidence | our name |
|---|---|---|---|
| Block light and sky light flood fill, smooth light, AO | have | light.js, worker.js | |
| ONE LOOK lighting and grade (v0.55, Leif 2026-11-29 "remove the current Performance mode and just switch to Looks ... stop clamping the colors ... like a movie"): one renderer path (the HDR composer: scene -> glow -> grade, MSAA kept); AgX filmic tonemap (hue-preserving highlights, no per-channel clip, no blanket desaturation) shared by the grade pass and the inline phone path; film grade = subtle warm/teal split tone, contrast about middle grey, plain saturation, lift, vignette; scene-referred light (sun 2.2, sky 2.1, ambient 1.0); eye adaptation; glow on highlights only; texel-smooth sky+block light, 4/8-step contact shadows, evil field, snow wrap light / blue shade / sparkle. Graphics tiers (low/medium/high/ultra, settings_baseline v8) scale cost only; the adaptive ladder never changes resolution or render distance (clouds -> effects -> glow) | have | post.js, sky.js TONE_GLSL, world.js, perf.js LEVELS, settings_baseline.js v8 | |
| Held light (torch in either hand) | have | main.js render (~375) | |
| Light sources set | have | torch, glow lamp, jack lantern, sunshard, crystals, glowcap (blocks.js) | |
| Beacon: pyramid tiers, two powers, sky check | have | main.js beaconLevels (912), tickBeacons (921), ui.js beaconScreen (516), recipes.js:85 | Beacon (Triad Star core) |
| Underwater power shrine (conduit analog) | have | content/parity.js 366 conduit (8 spiral conches around a heart of the tide) + systems/parity/wonders.js conduitFrame/conduitTick: in water with the 3x3x3 around it water, the three 5x5 tidestone rings count (16 to wake); every 2 s, swimmers within floor(frame / 7) x 16 get water breathing, night sight and haste for 13 s; a full frame (42) strikes a hostile in water 4 per 2 s | conduit |
| Jukebox and music discs | have | decor.js jukeboxUse + discTune: 4 discs with our own seeded modal tunes and distance falloff; discs are crafted from coal around a relic | Disc of the Hush, of Old Coin, of Embers, of the Tide |
| Generative soundtrack by mood | partial | off by default (Leif); the Aetherplant symphonies (audio/music.js, core/src/synth.rs) play when settings.musicOn is set (audio.js tickSystem); the Options checkbox for it is still to be added in ui.js | |

### Late-genre systems

| feature | status | evidence | our name |
|---|---|---|---|
| Archaeology: brush, suspicious blocks, sherd loot | have | decor.js brushUse: 4 strokes on loose gravel or sand, brushLoot (potsherd 40%, coins, tokens, letters, lens shards, key, discs) | brush |
| Bees, hives, honey, pollination | have | bloomwing bees pollinate flowers and grow crops (animals.js AI.bee); systems/parity/wonders.js: generated hives hold 3 bees (settle pass), bees leave by day in clear weather every 20 s, come home with nectar (or at night / in rain) and each brings a honey level (max 5); honey only from bees now (classic); harvest with shears / bottles (decor.js) | bloomwing, hive |
| Oxidising metal with waxing and scraping | have | 4 copper stages on random ticks (building.js oxidizeStep), honeycomb wax and axe scrape (decor.js), waxed set saved with the world | copper, tarnished, weathered, verdigris copper |
| Sound-sensing blocks, shriekers, catalysts | have | hush sensors (glimmer.js); content/parity.js 367-368 + systems/parity/wonders.js: a hush catalyst spreads hush veins from any death within 8 by its xp (10% a sensor, 1% a tame shrieker); a shrieker set off by a sensor within 8 or a step darkens (gloom 13 s) players within 40, cooldown 10 s, each shriek one warning (decays over 10 min), the fourth calls the Listener; tame ones only darken | hush sensor, hush shrieker, hush catalyst |
| Challenge vaults with key-locked rewards and waves | have | systems/parity/wonders.js: a tarnished key opens a vault seal once per world and it gives 3-5 rewards one a second (classic-style table); the trial cage (369) wakes when you come within 14, sends 6 mobs two at a time every 2 s, then gives a tarnished key and a little more and rests 30 min. Structures should place trial cages by vault seals (owner: structgen) | vault seal, trial cage, tarnished key |
| Amethyst-like crystal growth | have | content/parity.js 362-365 budding crystal and small / medium / large buds; systems/parity/wonders.js growBud: each random tick 1 in 5 a random face grows a bud (in air or a water source) or the next stage, then a cluster (4 shards); 8.3% of untouched geode crystal becomes budding as its section arrives (support.js SETTLE); budding never drops | budding crystal, crystal buds, crystal cluster |

### Progression, rules, meta

| feature | status | evidence | our name |
|---|---|---|---|
| Advancements tree, discovered by playing | have | advancements.js ADV (7-34), ui.js advancementsScreen (200), key L | |
| Statistics screen | have | stats.js: counters from events and movement, glyph screen on J or /stats | |
| XP from mining, smelting, kills; level curve | have | player.js addXp/xpNeed (88-94) | |
| XP orbs as entities | have | xporbs.js: genre orb sizes, merging, drift within 8 blocks, one pickup per 2 ticks, 5-minute life, PICKUP_HOOKS for mending; block and kill XP become orbs through a rules.js wrapper | |
| Game modes: survival and creative | have | main.js command gamemode (1137), ui.js creativeScreen | |
| Adventure and spectator modes | have | rules.js setMode and wrappers: adventure cannot break or place; spectator flies through blocks (player.js), mobs ignore it (entities.js), it cannot be hurt or interact |  |
| Hardcore | partial | rules.js: `?hardcore` on a new world locks difficulty to hard, death ends in spectator; no title-screen toggle yet | |
| Difficulty levels and peaceful | have | rules.js scaleMobDamage (easy d/2+1, hard 1.5x), starvation floor, peaceful removes hostiles and refills health and hunger; read as game.rules.difficulty and difficultyLevel | |
| Game rules (keep inventory, fire spread, mob griefing) | have | rules.js Rules: keepInventory (on), doFireTick, mobGriefing, daylightCycle, doWeatherCycle, doMobSpawning, naturalRegeneration; read as game.rules.<name> | |
| Death screen, respawn at bed or world spawn | have | main.js onDeath (1099), respawn (1108), ui.js death | |
| Death drops items and XP | have | rules.js deathOutcome and applyDeath: with keepInventory off every stack drops and min(7 x level, 100) XP drops as orbs | |
| Commands | have | main.js command plus rules.js COMMANDS: gamemode (4 modes), difficulty, gamerule, effect, enchant, weather, setblock, fill (32768 cap, replace, keep, hollow, outline), locate, clear, summon at x y z (~ relative), stats, options | |
| Saves: IndexedDB of edits only, autosave, server snapshot of the player | have | save.js, main.js saveWorld (~214), snapshot (1085) | |
| Worldgen-version reset that keeps the player | have | main.js startWorld (~190) | |
| Mods with hot reload | have | mods.js, modgen.js, docs/MODDING.md | API v1.0.0: metadata, deps and load order, isolation (25 errors: switched off), local .js/.zip/folder mods, worldgen in workers and on the MP server, example `mods/examples/hearthstone` |
| In-game editor | have | src/editor | B (creative + Allow Cheats): selection with drag handles, fill/replace/hollow/walls, copy/cut/paste with rotate/mirror and ghost, 64-step undo, brushes, line clone, library with .json/.nbt/.schem |
| Devtools | have | src/devtools | F4 inspector + perf HUD, Shift+F4 overlays/creatures/worldgen switches/regenerate/teleport/time/weather, ` console (dev) |
| Content packs | have | src/packs | Java resource packs (196/196 common block names map to our tiles, any resolution, coverage report) and our pack format; ▧ on pause or drag and drop; MP server lists and serves packs |
| Allow Cheats | have | src/cheats.js | per world (⚑ on the title / pause), gates cheat commands, editor and devtools; older worlds migrate to on; MP: operators |
| Multiplayer | have | server-mp/ (headless authoritative server, ws, persistence, ops) + src/net/client.js (connect glyph on the title, avatars, block and waterlog sync). Scale mode `node server-mp/main.js --workers N`: gateway (sockets, logins, player-to-player visibility, edit routing, chat/time pub-sub) + N region servers in worker threads owning hashed 256-block cells (hand-off at borders) + a terrain generation thread each; binary batched EDITS, delta SNAP, deflated big JSON; per-region append-only edit logs + snapshots. Load test: server-mp/load/run.mjs (swarm.mjs bots, avatars-bench.mjs client cost) | mobs/drops near a region border are seen only from the viewer's own region server |

### World generation, realms

| feature | status | evidence | our name |
|---|---|---|---|
| Every classic overworld biome (50 classic roles + our 8: three magical forests, river woods, oases, ash fields, blighted woods, the shadow vale) | have | terrain/biomes.js (v9): NEW_BIOMES + classic climate tables (5 temperature x 5 humidity levels; middle / plateau / shattered tables and weirdness variants; oceans by temperature and depth), shaping (windswept hills, jagged peaks, eroded hoodoos, ocean trenches and ravines), surface/filler rules, decoration (reefs, kelp, seagrass, icebergs, frost spires, sunflowers, bamboo, petals, mossy boulders, snow cover, sugar cane), flora profiles, spawn rows; bench/biomemap.mjs renders the map and shares; test/biomes.test.mjs (fast) + biomes.slow.mjs (24 km sweep) | mushroom isles, frost spires (ice spikes), rainforest (jungle), bamboo thicket, fir grove (grove), gloamwood, elderwood, veilwood |
| Rivers, lakes, oceans, mountains, caves | have | worldgen.js header (1-11), _base | |
| Ores by height band | have | worldgen.js _ores (476-499) | |
| Deep layers below the old floor, no bedrock | have | worldgen.js:344, blocks.js:209-225 | |
| Procedural trees and flowers per biome and seed | have | flora.js, flora/*.js. Trees (2026-11-27): flora/arbor.js turtle growth per crown archetype (broadleaf decurrent/excurrent, conifer whorls with needle pads, columnar, weeping curtains, umbrella plates, tiered, baobab, snag, twisted, palm, bush; family character: heavy oak limbs, emergent kapok/mahogany, mangrove prop roots), lying logs use pillar axis variants (settled on the finished wood: each log voxel takes the axis with the most wood around it, so ring tiles show only at real ends, test/logaxis.test.mjs), leaf clusters with falloff and a ragged rim in 2x2x2 lumps (coherent masses, few holes). Anatomy (Leif 2026-11-29 reports 214139/214211 "make it look like an actual tree ... why is every tree messed up", GEN_VERSION 18): wood is voxelised as fixed cross-sections (1, plus, round 3x3/5, even 2x2/4x4 boles between voxels) on whole-voxel centres, so trunks only step by whole blocks and limbs never grow lumps (the old sphere sweep around a drifting real-valued centre made bulging trunks and solid wood sponges in big crowns); an even bole tapers to a single log near a spire's top; broadleaves grow a clear bole then 3-6 scaffold limbs (or 2-5 decurrent leaders) that rise to the crown edge with at most 2-3 side branches each and no deeper twig wood, leaf masses on the branch ends: distinct clumps with sky between them and the limbs visible; gnarled variant (always for emberheart, 45% of old/giant broadleaves in dark forests, 20% elsewhere): squat flared bole, crooked level heavy limbs, sparse ragged leaves, deadwood; dead trees are tall crooked claws (3-5 forking bare limbs and a crooked leader, one in four a broken snag); one leaf colour per tree (prism picks one of its jewel tones per tree, colour alts keep their own underside; the per-height patchwork is gone); spruce/fir mostly in distinct tiers; log axes are settled again after roots/hollows. Magical palettes toned down (2026-11-29, neon patches next to the deep greens): glimmerwood deep dark teal-green, crystalbark dusky violet, prism dark plum / slate / deep green / bronze, moonpetal dark blue-green with pale silver blossom, leaf glow light 2-4; magical forests are carried by natural oaks / beeches / firs / pines with the magical woods as accents; gloamwood / veilwood ground and canopy tints darkened (worldgen.js). Look (Leif 2026-11-29, GEN_VERSION 15: "a lot of pine trees ... a lot deeper greens ... even when it's oak we can do a sharper and taller shape"): conifers lead forest, dark forest, taiga, birch, plains, meadow, riparian and windswept profiles (variant 0 of a biome is always its dominant template), spires 10-27 tall (giants 30-42) and narrow (crown radius ~0.2 x height), a few old Scots pines on long boles; oaks / beeches / maples / lindens on a central leader with a tall ovoid crown that narrows to a point; leaves deep greens (no red maples, no yellow aspens or larches; emberheart a muted amber); giants 2x2/3x3 with buttresses 25-45 tall (crowns to 15 out); ages sapling/young/mature/old/ancient by stand age (old-growth biomes old, war/blight land regrowth); layers giants / trees / understory (saplings, young, bushes) by hash-priority Poisson disc, sunlit lanes; settle pass (no floating wood, leaves within the decay reach); deadwood, hollows, moss, vines, root mushrooms; fallen logs along their axis with root plates, wide stumps, big mossy boulders; strewn leaves/petals carpets (ids 30700-30704), needle carpets under conifers (30705-30709) and darker underside leaves on every crown's lowest layer (30710-30734, flora/litter.js); lodCanopy(biome) for far forests. Speed: models in a shared scratch grid, one model family per species (no climate bucket), 4 shape variants for canopy trees and 1-2 for the understory, per-chunk ground patterns, per-column anchor lists; worker.js idleWarm builds the spawn biomes' models in 6 ms slices after boot (prewarmFlora). Flora ~3 ms per chunk column steady, max ~12 ms. test/flora-trees.test.mjs + .slow.mjs | |
| Structures: castles, villages, homesteads, manors, mines, dungeons, ruins, story sites (battlefield, siege camp, plague pit, burned farmstead), tomb, jungle shrine, hut, snow dome, shipwreck, citadel, raider camp, sanctum, deep city, trail ruin, ruined gate, vaults, watchtower | have | structures.js SPECS/STORY_SITES, LOOT; src/structgen/* (see [Structures](#structures-structgen)) | |
| Hot-realm structures (hall, bastion) | have | structures.js:226, LOOT ember_hall, bastion | Ember Hall, bastion |
| Bastion remnants, four classic kinds, and the nether fortress | have | structgen/realm_bastion.js (housing, stables, treasure, bridge; classic bastion_other / hoglin_stable / treasure / bridge tables; magma spawners in the hoard; residents), structgen/realm_fortress.js (hall, covered bridges, lampwraith balcony, wart garden, nether_bridge chests); 27-chunk complexes, fortress 2 : bastion 3 (structures.js near dim 1) | Bastion (Warrens, Boar Pens, Hoard, Gilded Span), Ember Fortress |
| Nether fossils | have | structgen/realm_fortress.js planEmberFossil: ancient bone spine, ribs and skull buried in the Ash Vale | ember fossil |
| Ember biomes (crimson / warped forests, soul sand valley, basalt deltas, nether wastes) | have | terrain/biomes.js emberBiome/decorateEmber: Emberwood (ember turf, roots, fungi, huge fungi of ember stalks with wart caps and emberlight (planned from the realm's density field, so caps cross chunk borders), hanging ember tendrils), Glimmerwood (glimmer turf, roots, sprouts, rising glimmer tendrils, glimmer huge fungi), Ash Vale (ashsoil + soul silt, pale flame, bone spines), Basalt Scar (basalt, soot, magma, basalt columns), Cinder Wastes, Soot Heights; per-biome spawns (spawns.js EMBER rows); gen.biomeAt(1, x, z) | Emberwood, Glimmerwood, Ash Vale, Basalt Scar, Cinder Wastes, Soot Heights |
| Void Isles biomes (the end, highlands, midlands, small islands, barrens) | have | terrain/biomes.js voidBiome/decorateVoid: pale stalks and blooms (the chorus role) on the outer isles' highlands and midlands | Void Heart, Void Highlands / Midlands / Barrens / Shards |
| Ocean and river detail | have | terrain/biomes.js: floors by temperature (sand / gravel / clay patches), trenches and ravines, kelp forests, seagrass meadows (short and tall), reefs of the five reef kinds with fans, sprigs, sea pickles and dead patches, magma vents with bubble columns (block 31226, `bubbles: 'down'`; the push is still to come), icebergs up to ~34 above the sea with blue-ice hearts and patchy sea ice, mangrove roots, sugar cane on banks; aquatic plants render waterlogged (worker.js AQ); classic water colours per biome in BIOMES[].waterCol (renderer still draws one water colour) | reef (coral) |
| End-realm structures (void city, void ship) | have | structgen/realm_void.js: base house, a main tower of 3-6 segments with balcony rings and a crown room; one to three bridges to side towers with crown rooms; about 60% have a drift ship moored off the highest tower; pale shells set into the walls (placed once); legacy builder kept as fallback; chests use the classic end_city_treasure table (structgen/realm_index.js); every drift ship's chest holds its one pair of drift wings | Pale City, drift ship |
| Geodes, dripstone caves, lush caves, deep dark | have | terrain/caves.js caveBiomeAt: lush, dripstone, hush (the deep dark: hush vein / hush bloom); cave_crystal and fungal_turf/giant fungus (blocks.js:214-219) | the Hush |
| Underground civilisations, huge structures and mazes linked by a route network, deeper forever | have | src/plan3d (2026-11-27): depth bands shallow/deep/abyss + an endless rotation every 500 blocks; 19 site kinds (holds, villages, lake docks, forges, mines, quarries, catacombs, labyrinths, lost cities, pillared halls, chasm bridges, Hunger temples, prisons, dark fortresses, lich tombs, the Hush deep, nests, broods, Ember roots); tunnels, roads, rails, flooded passages, spiral shafts, stairways, well-heads, links to caves and mines; test/underworld.test.mjs + .slow.mjs | Aurwright holds, the Hush deep, temples to the Hunger |
| Far LOD terrain to 16 km | have | lod.js:13, lodworker.js: every tile first as a 17x17 preview (1/16 of the samples, drawn smooth, the exact tile cross-fades over it), finished tiles and structure summaries cached in IndexedDB `ew-lod` (seed + GEN_VERSION), terrain tiles never pause for chunk streaming, colours geomorph with heights between levels, phones draw far rings at half column count (FAR_STRIDE_CELL 16); a range change (options, perf.js adaptive level) never drops a tile: the range eases over ~1 s and only the changed ring is re-planned (changes under 15 % ignored), tile uploads are budgeted (4 layers a frame), the structure buffer refills at most 5x/s; every uniform the LOD shaders declare (incl. sky.js TONE_GLSL / EVIL_GLSL) is bound automatically from world.uniforms / sky.u; far entities (lod/farents.js: empire patrols, camp garrisons, seat musters as soldier boxes + banners, `registerFarProvider` for other systems); far structures in two passes (lod/structures.js): a coarse pass straight from the plan (its pieces: towers, keep, gatehouse, houses; curtain walls from the thin tall ops; a window light or two per building) shows a castle's real layout 1-3 km out within a second of its plan, the exact block emission (seconds per castle) replaces it only within ~2 km, the replaced box set dithers out while the new one dithers in (no pop), coarse summaries are cached too (`m` flag) so a revisit shows them at once; horizon rings (cells of 128+ blocks) take 4 extra samples per cell and rise toward the highest (true ridge silhouettes, snow caps on the ridge), forests stop at the tree line and carry a per-cell canopy texture; far lights keep a 2.5-4 px soft disc with more energy past 400 m (a village at 2-3 km is a warm cluster at night); tile and structure jobs are ordered by distance x view direction (behind the camera counts ~2.6x as far) | |
| Three realms with own resources | have | worldgen.js DIMS, :683 (ember quartz, magma rock); void crystals, palestone | Overworld, Ember Realm, Void Isles |
| Unbounded height (16^3 sections by dim,cx,cy,cz) | have | Cubic chunks (Leif 2026-11-29: "3D chunks instead of 2D extremely heavy chunks"): every section its own unit - asked with its own priority (the path the player covers in the next 2-4 s first, then the ring in view, then sides/behind; vertically nearest first, sealed caves last via the cull flood), worker replies per section in batches as they finish (worker.js postBatch), drawn from its own range in pooled region buffers of 4x4x4 sections (secpool.js; one draw call per material per region, `?reg=XxY`), held back only for the surface band until the far view hands over, evicted on its own. Bench (bench/cubicbench.mjs, rd 6, 3 workers, vs 2x2 column groups): draw calls -45 %, geometry worker->main -93 %, GPU upload on a 112-block descent -90 %, ring fill -20-30 %; walkbench elytra 35 b/s nothing-ready-ahead 52 % -> 31 %. chunkstore.js sections; WORLD_H = 384 only for slicing legacy column generators | |

### Feedback, audio, options

| feature | status | evidence | our name |
|---|---|---|---|
| Particles for breaking, crits, portals, sparks | have | sky.js Particles, main.js breakBlock (~531) | |
| Particles for weather, potions, crops and animals | have | rain and snow (weather.js), crop growth and bone meal (farming.js), hearts (animals.js), burning (entities.js), splash and lingering flasks (alchemy), effect swirls in each effect's colour on mobs (systems/parity/wonders.js swirls), conduit, trial and vault bursts |  |
| Sounds for every action | have | recorded CC0 samples (assets/sfx, 99 sets, 337 Opus files, 2.7 MB, lazy-loaded by category from /assets/sfx/, licences with proof in assets/sfx/LICENSES.md) and the Aetherplant synth (enchant, portal, beacon, gates) with soft synthesis as the fallback. Coverage test (test/audio.test.mjs) walks the registries: 2301/2301 blocks (28 material families, step/dig/break/place/land), 517/517 items (pickup and use by class), 32/32 events, 44/44 played names, 26/26 UI screens (open/close), 49/49 systems. Footsteps per foot (left/right in stereo, a scuff on stopping, both feet on landing); variation per play (another file, +-4 % pitch, +-2 dB); minecarts clack on rails by speed; master compressor and limiter; reels: `node src/audio/reel.mjs [--town|--world]` -> dist/audio-reel*.wav | |
| Mob voices and footfalls | have | all 81 mobs voiced (audio/voices.js, 47 archetypes on vowel formants and breath); recorded CC0 calls for 11 (sheep, cow, hen, pig, horse, donkey, mule, wolf, owl, songbird, boar); footfalls per leg from the walk cycle (biped, four-beat walk, trot, gallop, spider patter: audio/gait.js) or the mob art's 'footfall' events, on the material under each foot, weighted by size (e.ind); distant walkers share one coarse step | |
| Ambience everywhere, towns, room acoustics | have | never silent: an always-on base layer for every place (wind by exposure, height and weather outdoors, room tone by room size indoors, cave air, the water's hum, each realm's air), drifting over time, with noise stand-ins until the recordings load (audio/layers.js baseBed; test walks 13 places). Layers by biome and time (forest birds and the dawn chorus, swamp frogs and bubbles, desert wind, taiga cold wind, jungle, high winds, owls and wolves at night), weather (rain on leaves, on open ground or on the roof, snow hush, thunder by distance, wind gusts synced with the grass shader), flight (rush by speed, whooshes past terrain), underground sites from g.underAmbience (hold-town murmur, forges, catacomb drips, chants, drums, the Hush's pulses, nests), the Ember Realm and the Void. Towns (audio/town.js) sound their size and state: a murmur by population heard from outside the walls, working buildings (smithy, saws, mills, looms, market, tavern at night, livestock, dogs, carts, the well, guards' steps), the bell at dawn, noon and dusk, panic in raids, crows in fallen towns. Reverb on world sounds from a 24-ray acoustic probe (audio/acoustics.js) with Aetherplant impulse responses (Heavenly Shimmer for great halls); combat ducks the ambience | |
| Callers: sacred places sing | have | audio/callers.js + audio/choir.js (Leif 2026-11-29: "certain structures should call to you, with a heavenly harmony"). Shrines and temples (tomb, jungle_shrine, sanctum, hollow_god_shrine, lone_belfry, pilgrim_graves), places of light (candle_ossuary), relic sites (god_bones, fallen_colossus) and the magical architecture (sky_castle, levitating_rings, arcane_obelisk, arcane_portal, gothic_gate, crag_stair) each sing their own synthesized choir loop, seeded by the site: a mode by family (lydian for the arcane, mixolydian/dorian/ionian for shrines, aeolian/dorian for relics), a modal 4-chord progression (no V-I, no diminished chords), voice-led bass/tenor/alto/soprano on formant wavetables (ah/oh/oo, three detuned singers a part) over a root pedal, a twinkling shimmer three octaves up and a built-in hall; 16 kHz stereo, ~28-42 s seamless loop, rendered in idle steps (~300 ms of CPU per place, ~1-3 ms a step), 3 cached. Heard from 520 blocks as a faint whisper from its direction, low-passed and quieter through terrain (a ray through the loaded blocks), clearer as you come near (at most 0.7), fully open on arrival (45 s bloom), then faint for good (-10 dB; remembered in the world's meta.callersVisited). At most 2 sing at once (the nearest, with hysteresis); on the ambience bus (bed duck, tape, master); ducked to ~12 % in combat, by hostiles near, a boss and fear; the music dips a little while a place sings close; far.js no longer also calls with a recording from a place that sings. No marker or text. Registry for other systems (the kingdom's beacon sites): `import { callers } from './audio/callers.js'; callers.add({ id, x, y, z, kind: 'beacon', r })`, `callers.remove(id)`. Dev: `/caller [far\|near\|here\|next\|list]` (cheats on) jumps 360 / r+60 / 0 blocks from the nearest caller, facing it; `__emberwildAudio.callerSys` in the console. Tests: test/callers.test.mjs (registry, gain curve, occlusion, 2 voices, visited fade, combat duck, harmony, seamless loop, engine and budget). | |
| Master chain and tape character | have | audio.js + audio/tape.js (Leif 2026-11-29: close and personal, "every sound is loud", a whisper of old VHS tape; "discreet, composed well"): buses -> muffle -> close leveler (2:1 over a 16 dB knee from -32 dBFS, 1 s attack and release: rides the scene, not the steps) -> glue (1.5:1 from -16 dBFS) -> tape colour (+1.2 dB warmth at 120 Hz, +1 dB presence at 2.5 kHz, 0.07 % wow + flutter, a 4x-oversampled saturator with a touch of 2nd harmonic, a soft 12.5 kHz low-pass, hiss at -72 dBFS, dropouts only above amount 0.6) -> -1 dBFS limiter -> soft clip; UI skips the tape. 13 static native nodes, the same on the WASM mixer and the node fallback, outside the voice budget. Options: Tape Character on/off (on by default) and Tape Amount (0.5 default); every change glides. Measured in Chrome (offline render): a -29.5 dBFS bed comes up 7.8 dB (2.2 dB with the tape off: the glue's make-up), steps every 0.45 s move it 0.25 dB at most, no aliasing above -114 dB at full amount, the toggle glides at under 0.5 dB per 25 ms. Scene targets (test/mix.test.mjs, nominal RMS before the master volume): the leveler lifts a calm day +7.2 dB, home at night +5.8, a storm or a cave +4.6..4.8; the foreground lands at -20..-16 dBFS, the beds under it by the same margin as before. | |
| Interface and moment sounds | have | audio/moments.js (Leif 2026-11-29: "the way stones and effects like achievements need to sound retro and better, with more reverb, and swell up and sound like heaven and hell mixed"). Our own synthesis, no recordings, one family in D. Small moments stay short and stony: menu clicks and hovers (struck stone and iron plates: inharmonic plate modes over a grit burst), toggles, slot pick/place (pitched by what the thing is made of), panels opening and closing (a slab drawn and set down), page turns, toasts, all in a short stone room with a hint of the hall. Medium: level-ups (three bells rising; every 5th a small bloom), a book or note opened (leather creak, page flutter, a faint bell), a letter (wax seal, parchment, a low note). Big moments swell for 2-4 s into a long dark cathedral tail, heaven above (formant choir, church-bell partials, shimmer pings, air) and hell below (sub rumble, a growling saw drone, a dissonant undertone a semitone or tritone off that glides into the fifth and resolves): advancements (adv_task / adv_goal / adv_challenge, each bigger), a station's new name in the Book of Works (tier, fuller per tier), a pledge, an unpledge (unresolved, falling), a kingdom, the first warlord omen (hell-leaning), story chapters. Retro: rendered at 24 kHz, the hall tail tape-warped (wow + flutter) and lightly bit-crushed (10 bit, sample-and-hold, mixed under, dark), a soft saturator. The reverb is our own 8-line feedback delay network baked into each rendered buffer (rendered in the synth worker, small ones first; 2 nodes per play, none in the WASM mixer). They play on the UI bus (no tape, no world muffle) under the master volume and the -1 dBFS limiter; blooms peak -8.5..-11.5 dBFS with RMS under -24 (under the -14 foreground), clicks peak -16..-27; while a fight is on (or fear is high) a bloom comes in at half level. Title screen: a 24 s seamless loop (a drone in D with its fifth and sub, wind, a dark and a light choir swell, two far bells, frost pings) that fades in after the first click and out when the game starts. Hooks: ui.js clickSfx names, button hovers (a document listener, mouse only), ui.toast (wrapped), advancements.js, works announce, the standing events, the first realm omen, loreScreen pages and opening. Tests: test/moments.test.mjs (clean renders, short vs swelling, levels, the UI names, 2 nodes, half level in a fight, seamless title, hooks). Reel: node src/audio/reel.mjs --ui (dist/audio-reel-ui.wav; listen: /shots/ui-sounds.mp3) | moments |
| Subtitles for sounds | have | rules.js: glyph captions for sounds and mob voices (an option) | |
| Options: render distance, FOV, sensitivity, volumes, vibrance, look (Classic/Warm/Cold), bloom, GUI scale, bobbing, clouds | have | ui.js settings (586-607) | |
| Key rebinding, invert mouse, brightness, colour-blind aids, reduced motion | partial | rules.js optionsScreen (/options, and the ⌨ button in the Options menu, ui.js settings): rebinding of 13 actions, invert mouse, brightness, subtitles, reduced motion; no colour-blind aids |  |
| Touch and gamepad controls | have | touch.js / touchmath.js / mobile.js (joystick, gestures, touch on slot screens); systems/parity/gamepad.js: standard-mapping gamepad (sticks move / look, A jump, B sneak, stick press sprint, RT attack, LT use, LB/RB hotbar, X drop, Y inventory, Start pause, up swaps hands), merged in main.js input() and counted as pointer lock |  |

## Roadmap (v0.3)

The goal, in Leif's words: "all the features of minecraft must be in. all of the same mechanics". The boundary: same mechanics, odds and progression, but our own names, art, mobs, story and structures. Never use the genre leader's invented names (Creeper, Nether, Redstone, Netherite, Elytra, Ender, ...), textures or sounds. Real-world nouns (wheat, piston, hopper, iron) are fine. Housekeeping found while mapping: main.js command `dim` (1138) still accepts the alias `nether`. Remove it in WP7.

### Rules for every package

1. **No fixed world height.** The engine is moving to 16^3 sections keyed (dim, cx, cy, cz). Never use `WORLD_H`, `world.H` or loops like `y < 127`. main.js onArrive (~1030) has one: the portal search runs `for (y = 1; y < 127; ...)` and must become a window around the player's y. Search windows are relative to an entity's y. `world.get` returns -1 for an unloaded voxel, and every flood (fluids, power, fire) stops there and resumes when the section loads.
2. **New files, small hooks.** Each package owns new files. The edits it needs in main.js, entities.js, ui.js or world.js are the hooks listed in its row. The lead session lands those hooks once, in Phase 0. A package that needs another hook asks for it and never patches a shared file itself.
3. **Ids:** blocks stay below 1000 and items at 1000 or above. Never renumber. Each package registers its own content in its own `src/content/<pkg>.js` (the gameplay_blocks.js pattern: `registerBlock`/`registerItem` plus `addPainter`). The worker must import it too. Ranges:

| package | block ids | item ids |; |---|---|---|
| WP1 fluids/fire/weather | 650-679 | 1450-1469 |; | WP2 circuits/rails | 2000-2079 (680-759 went to flora compound cells; the engine's per-id tables must grow past 1024 first) | 1470-1499 |
| WP3 farming/animals/fishing | 760-819 | 1500-1569 |; | WP4 alchemy/stations | 820-859 | 1570-1639 |
| WP5 folk/raids/mobs | 860-879 | 1640-1679 |; | WP6 travel/storage | 880-919 | 1680-1729 |
| WP7 building/decor/rules | 920-999 | 1730-1799 |; 4. **Block state** is encoded in ids, as doors and stairs already are (`id = base + state`). Liquids get one id per flow level. Waterlogging is a sparse side table in fluids.js, not an id per block.; 5. **Tests first, in node.** Logic modules must import without `document` or three.js, as recipes.js, enchant.js, trades.js and effects.js already do. Each package adds `test/<pkg>.test.mjs` (run with `npm test`, see [Development](#development)) against `test/fakeworld.mjs`, a Map-backed `get/set/setMany/top` with unbounded y that WP1 writes in Phase 0. The box is heavily loaded, so the browser is used for one proof screenshot per package only: harness `node steps.mjs <url> <steps.json> <outdir>`, steps `[{name, wait, js, after, shot}]`, URL `?autoplay&mode=creative`, global `game`.; ### Phase 0 hooks (lead session, before the packages start); | hook | where | shape |
|---|---|---|
| Scheduled block ticks | main.js tick | `game.schedule(x, y, z, delayTicks, kind)` with a per-dim min-heap, drained each tick, max N per tick, persisted in `meta.sched` |; | Neighbour updates | main.js onBlockChanged (790) | `game.events.emit('neighbor', x, y, z, old, b)` for the changed voxel and its 6 neighbours |
| System registry | main.js constructor and tick | `game.systems = []`, where each item is `{ tick(game), randomTick?(x, y, z, id), save?(), load?(o) }`; packages push themselves |; | Block entity factory | main.js blockEntity (720) | `BE_TYPES[type] = () => ({...})`, plus `tickBlockEntities` dispatch by type |
| UI routing | main.js openBlockUI (738) | `default: UI_SCREENS[def.ui]?.(game, be, x, y, z)` |; | Mob AI registry | entities.js tick (~298) | `AI[def.ai]?.(e, ctx)` when no built-in branch matches; `MOBS` stays the def table |
| Entity kinds | entities.js | `entities.vehicles[]` (boats, carts, mounts) ticked after mobs; `rider` and `mount` fields on player and entity |; | Item use and hit | main.js use (596), attackOrMine (478) | items already have `onUse`; add `onUseEntity(ent)` and `onHitEntity(ent)` |
| Content import | new src/content/index.js | imported by gameplay_blocks.js (so worker and main both see it) |; | Per-mob effects | entities.js | `e.fx = new Effects(e)` with the effects.js API reused |

### Work packages (parallel)

**WP1 Fluids, fire, weather and sky.** Owns: src/fluids.js, src/fire.js, src/weather.js, src/content/fluids.js, test/fakeworld.mjs, test/fluids.test.mjs.
- Water flows 7 levels, lava 3 levels (7 in the hot realm). Two adjacent sources over solid ground make a new source. Lava meeting water makes obsidian, cobblestone, stone or basalt. Waterlogging side table. Currents push the player, mobs and drops. Bubble columns.
- Fire: block, spread odds per flammability, burnout, rain extinguish, a game rule (WP7) to turn spread off.
- Weather: rain, snow by biome temperature, thunder, lightning that ignites and converts mobs, snow layers, freezing water, moon phases (8) that set slime and spawn odds.
- Hooks: schedule, neighbour, systems. `game.sky.setWeather(state)` is a small sky.js uniform edit. Flowing-liquid heights in worker.js meshing (ask the engine owner).
- Acceptance: unit tests (a source on flat ground spreads 7, 2-source infinite rule, lava/water products, fire never spreads into stone, weather state machine deterministic by seed). Browser shot of a waterfall and of rain.

**WP2 Glimmer circuits and rails.** Owns: src/circuits.js, src/rails.js, src/content/circuits.js, test/circuits.test.mjs.
- Glimmer dust with strength 0-15 and decay. Sources: glimmer block, torch inverter with burnout, lever, button (wood and stone timings), pressure plates (weighted ones too), tripwire, daylight sun plate, bullseye target.
- Components: relay (1-4 tick delay, lock), balance (compare and subtract, reads containers), pistons and sticky pistons (push limit 12, immovable list), watcher, hopper (5 slots, 8-tick transfer, lockable), spout and launcher (dispense behaviours table), lamps, chime block (instrument by the block below, 25 pitches), powered doors, trapdoors and gates, auto-crafter.
- Rails: plain, powered, detector and activator, slopes, curves. Carts (plain, chest, hopper, keg) are vehicles from the Phase 0 entity kind.
- Hooks: schedule, neighbour, systems, vehicles. Hush sensor block logic sits behind an `emitSound(x, y, z, kind)` event that WP5 also uses.
- Acceptance: unit tests (wire decay over 15 blocks, torch NOT gate, relay delay, a piston pushing 12 and refusing 13, hopper chain moving 64 items in the expected ticks, cart speed on powered rail). Shot of a piston door.

**WP3 Farming, food, animals, fishing.** Owns: src/farming.js, src/animals.js, src/fishing.js, src/mobs/animals.js, src/content/farming.js, test/farming.test.mjs.
- Crops: carrot, potato, beetroot, melon and pumpkin stems, berries, cocoa, a hot-realm crop, bamboo, kelp. Growth needs light 9+ and hydrated farmland (4 blocks from water). Trampling. Bone meal (from bones) with per-crop odds. Composter levels with per-item chances. Saplings of every flora species. Leaf decay.
- Foods with hunger and saturation: stews, cake, pie, cookie, honey (shared with bees). Food poisoning.
- Animals: cow-, horse-, wolf-, cat-, rabbit-, goat-, fox- and bee-like roles under our own names. Love mode with a 5-minute cooldown, babies that grow up in 20 minutes, breeding foods per species. Taming (wolf-, cat- and horse-like). Shearing with regrowth from grazing. Sheep dyeing. Milking. Egg laying every 5-10 minutes and egg throwing with 1/8 hatch odds. Leads. Name tags.
- Fishing: rod, bobber, bite timing 5-30 s, loot tables (fish 85%, junk 10%, treasure 5%, shifted by the luck enchant WP4 adds), fish mobs, fish buckets.
- Hooks: systems (randomTick), AI registry, item use on an entity, vehicles (horse riding comes from WP6's mount framework, so WP3 ships the mob and WP6 the ride).
- Acceptance: unit tests (growth odds by light and water, bone meal stages, composter fill odds, breeding cooldown, fishing loot distribution over 10k rolls within tolerance). Shot of a farm.

**WP4 Alchemy and stations.** Owns: src/brewing.js, src/cooking.js, src/smithing.js, src/stonecut.js, additions to effects.js and enchant.js (WP4 becomes their owner), src/content/alchemy.js, test/alchemy.test.mjs.
- Brewing stand with fuel, an awkward-style base, modifiers (extend, amplify, corrupt), splash, lingering clouds, tipped arrows, a milk-like cure-all. The effect set grows to the full list (night sight, water breath, fire ward, invisibility, poison, weakness, slow fall, levitation, hunger, blindness, absorption, instant heal and harm, luck). Effects work on mobs through Phase 0 `e.fx`.
- Stations: fast ore furnace and fast food oven (2x speed, own recipe sets), campfire (4 slots, no fuel, smoke signal), stonecutter (single-step recipes for every stone family from WP7), smithing upgrade to a new top tier (our own name, mined in the hot realm), armour trims (templates from structures, materials tint), stored furnace XP.
- Enchantments to the full mechanic set under our names: silk touch, mending (needs WP7 XP orbs), infinity, punch, smite and bane, thorns, aqua affinity, depth stride, frost walk, sweeping, luck of the sea, lure, two curses, loyalty, riptide, multishot. Treasure-only flags and conflicts.
- Hooks: block entity factory, UI routing, the `onUse` for potions.
- Acceptance: unit tests (every brewing chain resolves, splash radius falloff, enchant conflicts rejected, smithing keeps enchantments, stonecutter yields). Shot of the brewing UI.

**WP5 Folk, raids, hostile roster, mini-bosses.** Owns: src/mobs/folk.js, src/mobs/raiders.js, src/mobs/hostile.js, src/mobs/realm.js, src/raids.js, src/spawns.js, src/content/mobs.js, test/mobs.test.mjs.
- Hearthfolk mob: claims workstations and beds, day schedule, gathers at the hearth bell, breeds when there are beds and food, levels up through trades.js (`entities.villagerLevel` is what ui.js:497 already expects), calls restock, tracks reputation and gossip per player. Turned folk can be cured with a weakness splash plus a golden apple (needs WP4). A settlement guardian golem. A wandering trader.
- Raiders (our names): archer, axe brute, caster that summons spirits, siege beast. Patrols. The omen from killing a captain. Raid waves scale with difficulty (WP7).
- Hostile roster: splitting slime (moon phase odds from WP1), biome variants (desert, frozen, drowned with trident analog, swamp), potion thrower, night flyer for players who have not slept in 3 days, stone pest, cave spider, citadel guardians plus the elder mini-boss (mining weariness), void turret mob (levitation), deep-dark blind hunter that tracks sound events, vault wind-caster, hot-realm neutral traders and beasts, lava-walking mount mob.
- Per-biome spawn tables with weights and group sizes in spawns.js. entities.js spawning delegates to spawns.js.
- Hooks: AI registry, per-mob effects, `emitSound` event, UI routing for trade.
- Acceptance: unit tests (spawn table selection by biome, light and moon; raid wave composition; reputation price shifts; folk schedule by time). Shot of a settlement with folk.

**WP6 Travel, wayfinding, storage.** Owns: src/transport.js, src/navigation.js, src/storage.js, src/content/travel.js, test/travel.test.mjs.
- Boats and chest boats (ice speed), the mount framework (saddle, horse armour, jump charge), glide physics for Drift Wings with a firework-like boost and durability drain, a thrown teleport item (our name; the void eye already exists as a gate key).
- Maps (explore at 4 zoom levels, copy, lock, markers, wall display needs item frames from WP7), compass, lodestone link, death-point compass, clock, spyglass zoom, explorer maps for the cartographer trades.
- Storage: double chests, a portable box that keeps its contents (our own name), linked private storage (same contents everywhere), bundles.
- Hooks: vehicles, rider fields, UI routing, item use.
- Acceptance: unit tests (glide sink rate, boat buoyancy, map pixel colours from `gen.lodSample`, portable box serialisation round trip, linked storage shared across two positions). Shot of gliding.

**WP7 Building, decoration, rules, meta.** Owns: src/building.js, src/decor.js, src/rules.js, src/stats.js, src/xporbs.js, src/content/building.js, test/rules.test.mjs.
- Block families for every material: planks recipes for all wood families, stairs, slabs, walls, fences, gates, trapdoors, doors, buttons and pressure plates (shared with WP2: WP7 makes the blocks, WP2 the logic).
- 16 dyes from flowers and minerals, then stained glass, coloured beds, concrete with powder setting in water, glazed tiles.
- Decoration: signs (with text, rendered as a canvas sprite), banners and loom patterns, item frames, paintings on canvas, armour stands, flower pots, carpets, candles, heads, jukebox and discs (our own synthesized tunes), decorated urns from sherds, a brush with archaeology loot, oxidising metal (needs a copper-like ore from worldgen) with wax and scrape, bees and hives (honey and comb).
- Rules: difficulty (peaceful, easy, normal, hard), hardcore, adventure and spectator modes, game rules (keepInventory default on, doFireTick, mobGriefing, daylightCycle). Death drops and XP when keepInventory is off. XP orbs as entities. A statistics screen. Commands: effect, enchant, weather, gamerule, difficulty, setblock, fill, locate, clear, summon at coordinates. Remove the `nether` alias.
- Options: key rebinding, invert mouse, brightness, subtitles, reduced motion.
- Hooks: UI routing, system registry, command registry (main.js command `default:` goes to `COMMANDS[cmd]`).
- Acceptance: unit tests (every block family has a recipe, the dye matrix, game rule effects on death, XP orb merge and pickup). Shot of a decorated room.

### Order

1. **Phase 0** (lead, about half a day): the hooks table above plus test/fakeworld.mjs. After this, no package touches main.js, entities.js or ui.js directly.
2. **Phase 1** (in parallel): WP1, WP3, WP4, WP5, WP7. They do not depend on each other except through small contracts: WP7 block families before the WP4 stonecutter recipes, WP4 weakness splash before WP5 folk curing, WP1 moon phase before WP5 slime odds. Each side stubs the other.
3. **Phase 2:** WP2 (needs the WP7 buttons, plates and doors as blocks and the WP1 scheduler patterns), then WP6 (carts need the WP2 rails, horses need the WP3 mob).
4. **Release v0.3:** all package tests green under `npm test`, one browser proof per package, the README status table updated in place, then `V=v0.3 npm run publish`.

## Power: good, evil and souls

Leif: "let Fable design the evil and good system and power system and how it plays together, and how you build your house to be as powerful as possible ... everything contributes to souls and the mystery and power you're building. You feel this through visuals and effects and sound and ambience and the tools and better items you craft." Rules: no power number is ever shown (only words, light, sound and what comes out of the bench); everything has an origin and the origin decides its effect; classic play is the base and power only adds; nothing is forced.

**One model, two poles.** Everything mystical reads one record of a place and one of a thing (`src/magic/polarity.js`, `SERVICES.power`):
- *A place* is light or dark (the area field of what is built there, `src/magic/field.js`), holy or evil (the field, plus the land: a ruin a host holds, the Ember Realm everywhere, the Void, blighted and war-torn ground, a sanctum), rich (wealth in blocks), busy and capable (the base around, `src/magic/base.js`) and, for you, your souls, your deeds (the pot) and your shadow (below).
- *A thing* carries its origin in its essence (`stack.ess`: where it was mined, who it was cut from, where it was kept, made, found) with a polarity, a tier, a soul weight and a make. A warlord's bone outranks a demon's feather; a feather from the light feeds life, a bone from the dark feeds strength. The same record is read by crafting, cooking, enchanting, pets, loot and the tooltip (words only: *haunted, cursed, blessed, from the deep, heavy with souls*).

**Sources of power.** Deeds (kills, bosses, raids won, trades, discoveries, every block placed, experience) fill your pot. Souls (hostile kills; twice as heavy in an evil place) raise luck for loot and making. Your home's blocks make its field and its base: light side: beacons, skycrystal (diamond), gold, verdant (emerald), copper and iron blocks, bookshelves and lecterns, candles, lanterns and fire, beds and wool, flowers, farmland and crops, shrines (altar stone, arcane table, Athanor), smelters and anvils; dark side: monster cages, skulls and heads, bone piles and bone blocks, soul fire, soul anchors, the hunger altar, black banners, cursed and haunted loot kept in chests. What lives and works there counts too: a barn of animals, pets, folk at their chores keep the base busy (it fades when the barn empties); enchanted gear, things of power, books and remains kept in chests lift it. Shrines, wealth and books deepen the enchanting table beyond the shelves' classic reach.

**Evil places.** A ruin held by a host, a bone shrine, blighted land and the Ember Realm all read as evil. In them *dread* rises (a minute to fill at a fully evil place; it clears in the light, fast at a good home): the world dims and goes violet-grey, the eye will not adapt, the screen edge darkens, wounds close at half pace (the classic food gates and timers, only slower), whispers and dark motes come, and the earth's hands, wisps and shadow figures (ambientfx) follow the same evil. In holy places *grace* is felt instead. Kills there free heavier souls and leave their *shadow* on you (saved in your pot; it grows while dread is high, fades over days). Chests first opened in an evil place carry it: arms, books and remains come out *haunted* (rarely *cursed*) with dark aspects and power; a sanctum's come out *blessed*. Evil structures want bone piles, skulls and more detail (structures builder) and their own creepy sound set (ambience builder).

**Bringing it home.** The shadow you carry and the haunted things in your pack make the bench luckier and stranger (haunted making, `src/systems/parity/haunt.js`: more enchants and special effects, higher levels, a small curse risk) and tilt what you make toward the dark; the process at a strong home (base, fire, lava, smith, shelves, flasks, the inputs' own power) rolls bounded bonuses (at most +25% on a stat, rare marks and abilities, `src/magic/power.js`), a powerful home enchants even plain things (`src/enchant.js craftEnchant`), the kiln and the kitchen pass essence down the line, and feeding remains to an animal moves its genes (a dark heavy-souled bone: strength; a light one: vitality and speed; at most +0.25 per gene over a lifetime, `src/systems/parity/remains.js`). A good home keeps monsters and raids off, an evil one makes them your side (`src/systems/parity/ai/home.js`, `src/raids.js`).

**Provenance: the environment shapes every unit** (`src/magic/provenance.js`, system `provenance`). At mine time every block, and at death every drop, takes the place it was won in on top of its natural origin: depth (binding, might; cold far down), heat (lava, fire, the Ember Realm: warmth), cold (climate, ice: chill), water and the sea (breath), the magic climate (light, sight), evil nearby (dark, decay), the unlit, and how hard it was to win (hardness, tool tier, hostiles about: might). Ores and coal gain a make with depth and danger (`ess.q`, one level per 80 blocks down, to +2: deeper iron makes sturdier tools, deep coal burns longer). Origins cause real, bounded effects: *from the deep* heavier and stronger (damage, durability); *born in fire* burns longer as fuel and a warm weapon sets its mark alight a moment; *from the cold* a weapon slows what it strikes; *from the sea* on worn or held things you drown slower; warm things worn end the cold; *cursed* or *haunted* things carried make hunger drain faster; everything also moves effect lengths and the whisper factors a few percent. Words only: *born in fire, from the cold, from the sea, from the deep, from a wolf in the taiga*.

**How you feel it.** Motes in the room's colour; a low or warm room tone; sparks at the bench when the process is strong and a soft chime only when a thing came out better than classic; the dimming, the vignette, the whispers of dread; the Dread and Grace words on the effects list; glyphs and words in tooltips after you have used a thing. Never a number.

**Bounds.** A new player at a bare bench in the open is exactly classic (every term 0). Whispers are at most a few percent; process bonuses at most +25% at the far end; abilities rare; dread never stops healing or spawns, and its dimming is shading only (mob light levels untouched); souls and the pot grow forever but on a log curve; a home's power saturates (a mega base ~0.6-0.8, never 1); cursed loot is rare and only from the most evil places.

**Unique loot** (Leif 2026-11-29: "all things in the world should have special effects and a story and an RNG associated with them; all things you loot and all chests must be different"). Every generated thing carries a seeded identity on its essence (`ess.i`, `src/magic/identity.js`; saved with the item): maker, age, make (brittle .. masterwork, a bell centred on plain), wear, the place's aspect, a rare trait (~7%, ~1% strong; evil and holy places lean to their own), and one line of story in the world's voice. Effects are real and bounded (factors held to 0.88 .. 1.15, read by `src/matstats.js`), shown in words in the tooltip. Sources: chests (`src/magic/chestlore.js`: each chest gets a character from its room, site and story, such as a soldier's footlocker, scholar's trunk, cult cache, farmer's larder, noble's strongbox, pilgrim's satchel, plus keepsakes, varied counts and sometimes a note; seeded by world, position and story), unique mob and champion drops, dropped mob gear, fishing treasure, and gear bought from the folk (the villager's own hand, new, one of a kind per sale). Unique gear never stacks; a chest gives each common stack one identity (its bucket), which joins other stacks as a run. Altars, graves, bells, books, statues and wells (`src/magic/objectlore.js`) tell a seeded story and answer a prayer, offering, reading, ringing, touch or wish with a small classic effect, once a day each and once a minute per kind. Tests: `test/identity.test.mjs`.

## Powered builds and machinery (2026-11-29)

Leif: "the furnace should actually work. Having lava and huge structures around furnaces makes them a lot stronger, and you can build bigger furnaces by surrounding furnaces with lava and power, making them better and giving ability to the smelted ore: legendary powerful evil and/or good ore." Then: "and also crafting items in a crafting table makes them special here. Faster boats. Powerful netherite, and the abilities stack. Powerful ore becomes even more powerful metal, becoming extremely powerful tools in a powerful place like this, and then when you enchant the tool, that's how you get the best of the best item in the game." And: "keep them as ideas, not as law. We must feel what is balanced and fun. And keep the core Minecraft normal." Then (2026-11-29): "it's dynamic. A shell is what exactly? It will be difficult for users to discover this. Make it dynamic. I like this system. It needs to be connected to the power system. A shell but also shelves. The more shelves the more powerful it becomes too around it, connected to the same enchanting system. Fuck, I like this a lot actually, if there's instructions for it like a recipe book for these larger recipes and builds. Make more systems like this and more concepts. Machinery."

**One model for every station** (`src/works/surround.js`). No shells, no exact patterns, no tier thresholds. Around a station (a 9x7x9 box, the run of masonry straight up, the open sky above, 17 short rays out and up; ~700 reads, cached per station, rescanned only when a block near it changes) every block has a role by its name: heat (lava, magma, soul fire, fire), walls and roof (anything solid and full from the station's floor up: masonry counts 1, obsidian and basalt 1.3, forge bricks 2, wood 0.5, glass 0.3, any other full block a little; the ground under it never), shelves (bookshelves, potion shelves, relic shelves, crystal shelves, tool racks), anvils and grindstones, other kilns, bellows, cauldrons, running water, sails (wool), holy and dark things, bells. Nearer counts more. A machine's profile (`src/works/machines.js`) turns that and the place's power (`polarity.js placeAt`: the field, the home, evil or holy ground) into one strength S 0..1: every term saturates (more of a thing counts less each time), the terms add, the sum saturates again. The place amplifies what is built (its full weight only once the build is real: evil ground does not make a forge of one lava block). Names are only labels on S, the top name takes the place's lean.

**Power from what you build** (`src/works/place.js`, `placePower(g, x, y, z, r)`, also `SERVICES.placePower`; Leif's words in "Idea pool addition: power from what you build", and: "All paintings attract philosophers and writers and villagers. You don't have to place any specific combinations; just all combined they help." and "experience is power too"). ONE reading for the whole game: what is built round a spot and how it looks, never a named pattern. It returns `{ power, polarity, wealth, art, comfort, craft, light, heat, shelves, food, dark, holy, plants, variety, symmetry, encl, height, xp }`: the value of the blocks (gold, skycrystal, verdant, embersteel and iron blocks, marble, quartz, obsidian, polished and chiseled stone), art and decoration (every painting, banner, frame, carpet, statue, stained glass, flower pot, chandelier and plant adds; more of the same kind counts less each time, many kinds together count more), comfort (beds, wool, carpets, benches), craftsmanship (how many different built blocks, mirror symmetry, how closed in, how high), heat and fire, shelves, food stores (pantries, barrels, hay and the food in the chests), wealth in the chests (skycrystal, gold, verdant, lumen), and the dark path (spawner cages, skulls, bones, chains, monsters kept alive near: a dungeon). The ground and wild nature never count; a bare spot is 0. The player's lifetime experience amplifies a real build (`xp`, log curve: 1000 points ~0.5) and never builds by itself. Polarity: holy things and the field's light against skulls, cages, kept monsters and the field's dark. Every machine reads its power as a term (*Decoration & wealth* in the book), so Leif's chimney round the fireplace with two furnaces beside it makes those furnaces stronger (the chimney may stand over the kiln or anywhere within two of it, the fire beside it counts as heat), a marble library wakes the enchanting hall, and a decorated still room brews better. **The bed:** each night the room you sleep in gives a boon by its power (nothing in a bare room; *Rested*: absorption and a little mending; *Well rested* adds luck; *Restored like a lord* adds resistance, or strength on the dark path; all level 1, minutes long), and the richest bed you have slept in is your main base (`homeBase(g)`, also `SERVICES.homeBase`, saved on the player's pot: `{ dim, x, y, z, worth, power, wealth, polarity }`, for the kingdom builder). An undecorated furnace, table, stand or bed is exactly classic.

**The machines.** Each is quiet until built for, and exactly classic bare:
- *Forge* (every kiln, fast ore kiln, food oven; `src/magic/forge.js`, `forgesys.js`). Wakes when something burns by it. Fire beside it, heat around it, walls and roof, a closed room, a chimney, bellows, anvils, a second kiln, shelves and racks (a library-forge) and the place: *Hot kiln*, *Forge* (S 0.25), *Great furnace* (0.48), *Legend forge* (0.7; *Hellforge* on evil ground, *Sunforge* on holy). Smelting time `base / (1 + 2S)` (never under a fifth), items per fuel `1 + S` (at most 2x), experience `1 + S`, an extra ingot from ore `0.35 S^1.5` from a Forge up, forge-only melts (raw metal blocks to nine ingots, magma to obsidian; slag to embersteel at a Great furnace), and empowered metal (grade odds `0.15 + 0.2 S`, plus deep, cursed or holy ore), the chain below.
- *Enchanting hall* (the table). The classic ring stays classic (15 shelves = level 30, offers unchanged). The hall wakes with shelves beyond the ring, any crystal, relic or potion shelf, or candles and skulls; then more shelves, special shelves (crystal 1.2, relic 1, potion 0.6), candles, the room, enchanted things kept near and the place deepen the table's field (`machines.js hallField`: higher modified levels, flatter rarities, the hall's lean toward kindly or dark enchantments): *Study*, *Library* (0.3), *Great library* (0.46), *Arcane hall* (0.75; *Holy hall*, *Black library*).
- *Brewing hall* (the stand). Wakes with a cauldron or a potion shelf near. Cauldrons, potion shelves, books, water, a fire under, the room, candles and the place: brews take `400 / (1 + 1.5 S)` ticks, the fuel sometimes lasts (`0.4 S`), and potions brewed at a Brewery or better carry a mark (`stack.bh` 1..3) that makes them last 15% longer each when drunk: *Still room*, *Brewery* (0.28), *Brewing hall* (0.42), *Alchemist's hall* (0.72).
- *Mill* (the millstone, new: stone over iron over planks). Turns only on running water beside it or on wind (open sky over it and height above the sea, more with wool sails); a millstone in a cellar does nothing. Grinds wheat, rye, barley and oats to flour, cobble to gravel to sand, stone to cobble, bone to four bone meal, wool to string, and (from a Mill, S 0.3) ore blocks to two raw ores (copper three, azurite six): *Quern*, *Mill* (0.3), *Great mill* (0.55; water and wind together). Speed `2.5 S` per tick against 200.

**Classic first.** Every kiln (kiln, fast ore kiln, food oven) runs one tick (`src/cooking.js kilnTick`, registered as `BE_TICK` by `src/magic/forgesys.js`): 200 ticks an item (100 at the fast stations), coal 8 items, a lava bucket 100 and you keep the bucket, fuel lights only when the input smelts and the output has room, progress falls back 2 a tick when unlit and drops to 0 in a lit kiln with nothing to do, experience is stored and paid as you take the output (dropped when the kiln breaks), bundles smelt their top ore. Funnels (hoppers) above a kiln fill the input, beside it the fuel (fuel only), below it take the output. A bare kiln, a bare table with the classic ring, a bare stand and a millstone with nothing to turn it are exactly classic. **Empowered metal:** ore smelted at a Forge or above sometimes comes out with a forge grade (`ess.fg` 1..4, the forge's label index) and a polarity (`ess.pol`): lava, soul fire, skulls and evil ground pull it dark, beacons, gold, altars, candles, crystal shelves and holy ground pull it bright. Most forge metal stays plain; ingots glow in their rarity's colour and carry a short line per step.

**New blocks** (`src/content/works.js`, 34210-34229): *millstone*, *bellows* (planks, leather, iron: a forge beside it burns hotter), *potion shelf* (planks, glass flasks), *relic shelf* (planks, bones, a gold nugget; a little dark), *crystal shelf* (planks, crystal shards; a little bright), the *Book of Works*. Tool racks are the old weapon rack.

**Discovering it: the Book of Works** (`src/works/book.js`, `src/works/ui.js`). A brown book with a gold anvil and flame. Crafted from a book and a brick (the recipe book shows it once you hold a book), sold by toolsmiths, armorers, weaponsmiths and the old smith (3 shards) and by librarians and masons (4), and found in about a third of the generated chests that stand by shelves, anvils, kilns or lecterns (libraries, smithies, ruins). Use it to read; use it on a station to read that station. One page per work: the station, its best name you have reached with a meter to the next, what makes it stronger (each term as its block with a bar by its weight, filled by this station's share when read on one), and example builds drawn layer by layer from above with block counts. Pages open as you go: a work's page the first time you stand by or use its station, its middle builds as you reach its names, its great build once you are past the middle; works you have never met show only their station's shadow. Progress is saved on the player's pot (`player.pot.works`, so each MP player has their own).

**Feedback in the world.** A station's screen wears its name in its lean's colour, a thin meter to the next name and the block that would help most next (the kiln's follows as you build round it); a station reaching a new name gives the level chime and a short toast. Strong stations near you show it: sparks over a hot forge (violet for a hellforge, gold for a sunforge), motes round an enchanting hall, vapour over a brewing hall, dust over a turning mill.

**The chain stacks** (`ess.ch`: mined, smelted, made, enchanted, each with its grade, lean and place). Crafting forge metal at a bench in a place of power adds a step; enchanting it at a table in such a place adds the last one and may lift one enchantment a level (past its classic top only at the very top). The steps stack under a diminishing cap, `L = 1 - prod(1 - w x step)` (weights mined 0.3, smelted 0.6, made 0.5, enchanted 0.4), and gear plays `1 + 0.6 L` on durability and damage (speed `1 + 0.36 L`, armour toughness up to +3) on top of the bench's own +25%. One forge step is +5..15%; every step at its strongest is about +55% and a second stacked ability (`ess.k2`). Strong gear takes a name (*Greatforged*, *Dawnforged* / *Sunforged*, *Shadowforged* / *Hellforged*, *Legendary*). Boats and carts made from it run faster. Dark forged things gnaw your hunger while carried.

**Example builds** (`SERVICES.works.plan(kind, i)`, drawn in the book; any sensible build counts, these are only examples). A great furnace: a kiln on a stone block in a 3x3 ring of lava one down, stone-brick walls two high round a 5x5 with the front open, forge bricks on top, a roof, a chimney of five bricks over the back, bellows beside, an anvil by the door (S ~0.6). A legend forge adds a lava moat one further out, a second kiln, more bellows, a smithing table, tool racks, and is built where the land has power. A library: the classic ring plus a ring of shelves three out, two high, candles. A brewing hall: the stand over a campfire between cauldrons, potion shelves behind, a stone room with water and books. A water mill: a millstone beside a running channel in a plank mill house. A windmill: a millstone on a high place with wool sails over it.

**Hooks.** `SERVICES.placePower(g, x, y, z, r)`, `SERVICES.homeBase(g)`. `SERVICES.works`: `at(game, kind, x, y, z)` the strength record (`{ S, tier, label, lean, power, parts, next, meter }`), `hall(game, x, y, z, ep)`, `plan(kind, i)`, `serviceOf(kind, S)` (`{ speed, quality, grade }`, 1 at a bare station, at most 1.6: for the kingdom's smiths, warlord forge-keeps, town halls; the sim keeps its own economy), `strength(kind, scan, place)`, `note` / `pages` / `progress` for the book. `SERVICES.forge` as before (`at`, `smithValue`, `rarity`, `plan(tier)`, `craftStep`, `enchantStep`). Tests: `test/works.test.mjs` (the model, the curves, the hall staying classic on a ring, brewing time and marks, the mill on water, wind and in a cellar, the book's unlocks, loot, trades and recipes, save round trips, the services, placePower by material, art without combinations, chest wealth, kept monsters, experience, the nightly boon, the home base, a chimney round the fire beside a kiln) and `test/forge.test.mjs` (classic kiln, dynamic strength by block, cache, heat, empowerment, chain, crafting and enchanting steps, funnels).

**Open.** The kingdom's sim does not yet read `serviceOf` (no settlement records its smithy or mill strength); warlord forge-keeps do not yet build from `plan`; splash and lingering potions ignore the hall mark; the hall mark has no tooltip word yet; the enchanting table enters the station cache only once opened (so its motes show after first use); bows read the chain only through durability.

## Idea pool (2026-11-29): ideas, not law

Leif: "I like all of them basically. Keep them as ideas, not as law. We must feel what is balanced and fun. And keep the core Minecraft normal." Builders draw from this pool when it fits and feels fun; nothing here is required, and the classic Minecraft core (survival, crafting, mining, farming, mobs, vanilla items and recipes) stays as it is. New systems layer on top and stay quiet until the player goes looking.

*Dark-fantasy structures:* the Hanging Cathedral (upside-down under a floating rock, chained to the ground); a colossus graveyard with villages in the skulls; the Weeping Spire (a black needle with dark water freezing halfway down); the broken Keeper bridge with a town on each half; Lamp sockets (craters ringed by 9 tilted pillars; beacon sites); a floating archipelago castle split by the Sundering; the ossuary mountain of candle-lit skulls; warlord fortress-furnaces over lava; the Thorn Citadel swallowed by black vines; the gallows road to a black throne; a hollow king's barrow with a sleeping army; the mirror-lake keep that exists only in reflection; a sealed plague town; a blood-moon altar on a peak; the marble sanctum of the Lampward; an ice basilica with frozen saints under the aurora; the last lighthouse; a cloud monastery on a crag needle; the great open-pit mine leading into the Deep; a quarry city carved into a cliff; a Sundering battlefield of giant rusted weapons with ghost scenes; the pilgrim way of shrines and inns; an abandoned siege camp; a harbour of sunken ships; a clockwork tomb with rotating rooms; the library of ash with ghost pages; the stair to nowhere; a petrified forest court; witch spires on stilts in a swamp; the Eye, a pit whose orb turns to watch you.

*Power-chain structures:* the Ninefold Forge (nine anvils of nine metals); warlord foundry-keeps with enslaved smiths; a holy sanctum smithy forging at noon in a sunbeam; a star-fall crater of contested star metal; a shipwright's cove on a ley line (faster boats, flying skiffs); a library vault with seven locked floors; an enchanter's spire ringed by floating bookshelves; the mine of whispers into the Deep; the abandoned Lampward armoury with ghost-knight guardians; the black market of the Deep.

*Systems:* place power and polarity on every block (shown by a map once you can see it); item lineage (mined, smelted, crafted, enchanted at; named after deeds); master smiths to recruit or free; apprenticeships that teach techniques (folding steel, soul quench); forge heat as engineering (lava channels, ley taps); ley lines felt by sound and particles; wards (barriers, alarm runes, cursed doors); night heists with consequences (hunters); book tiers (enchanted, deep, Keeper books that teach abilities); abilities learned at places of power, no skill menu.

*Story:* the Keepers were smiths and forged the Lamps; warlords' strength is stolen craft from enslaved Keeper descendants; the Hollow Warden's anvil in the Void; the forbidden art of soul-quenching that draws the Hunger; two rival smith orders (Lampward Smiths, Cinder Thanes).

*Machinery and powered builds (on the one surroundings model, src/works; each optional and quiet until sought):* a bellows-driven bloomery (bellows worked by a water wheel, iron blooms from bog ore); a kiln hall for glass and pottery (glass in bulk, glazed tiles, coloured glass by the kiln's lean); a smithing hall (anvils, racks and a quench trough lower repair costs and add a make to tools); a loom hall (looms, wool and banners round it weave more cloth and rarer patterns); an alchemy circle (candles, crystal and relic shelves in a ring on the floor deepen an Athanor or a cauldron); a bell tower that calls followers (height, bells and open sky; a pledged town's folk come at its ring); a ley-line tap (a crystal shelf on a ley line feeds every station within reach a little place power); beacons as the top of the same chain (a beacon lit over a great hall lifts the hall's power, and a great hall lifts the beacon's reach); a granary and bakehouse fed by the mill; a sawmill on a water wheel (more planks per log); a forge's quench barrel (water or oil changes a forged blade's lean); a printing press that copies books from a library's shelves; a watchtower whose height and braziers keep raids off a town (the kingdom's walls); a shipwright's slip by the sea (boats from a strong slip run faster, the chain's speed).

*Gameplay loops:* the ascent of an item as a journey (Deep ore smuggled out, great furnace, conquered forge, your spire); sieges for forges and counter-sieges; warlord champions hunting you as your gear grows, dropping their own legendary items; empowered gifts as diplomacy (a sword from their own forge); mass production for the wizard army through great furnaces, master smiths and a law of the forge.

## Idea pool addition: power from what you build (2026-11-29)

Leif (2026-11-29, verbatim, spelling corrected): "The warlords should start once I have my first 50 villagers in my own village I control / 50 workers. Not before, because you need to be able to be unbothered and play the game of Minecraft normally first. And I don't know if I love these hardcoded recipes like the furnace. It needs to be dynamic and fun, and have tons of recipes like that. My idea with the power system is that there are no hardcoded structures like this, because Minecraft: you can build whatever you want. And since you're the wizard and you're the genius in this world, whatever you build is what you need to build to create magic and power. You build a chimney, and the more powerful blocks you place, that decides it. The more you decorate with art to attract philosophers, and the more food you have, the more people you attract to your kingdom and the more powerful furnaces and systems you have. In my base I built a chimney around my fireplace and two furnaces in the floor next to it. It would be awesome if the furnace became more powerful because of this. Your decoration, and the more powerful something looks, the more powerful it is. There's a reason to decorate, and trap monsters in your dungeon to get more power. There's a reason to build a marble basement and library with your enchantment table and most powerful librarians. If you lock up your villagers you're considered evil, but they still work for you and farm and breed and produce work for you, and that's the evil path. The good path is to let them be free and do work and walk outside and trade and come and go as they wish, and then you attract so many more to your craft and attract the best talent and philosophers to your library and art exhibitions. Your entire kingdom of power. You can create a double bed, and the more decorated the room is that you sleep in, the better stats you have every night. Golden blocks around your bed and piles of diamonds in the chests give you a boost and make you feel better and more powerful, and it attracts more and more talent and power. The place you sleep helps the game decide your power and the location of your kingdom. The place with the most wealth where you sleep is considered your main base, and no one else touches your bed when they respect your power. In the beginning, when you steal other villagers' beds, they don't care or know who you are yet; they just think you're weird and wake you up."

Leif adds (2026-11-29, verbatim, spelling corrected): "All paintings attract philosophers and writers and villagers. You don't have to place any specific combinations; just all combined they help to attract. You always attract by your deeds and rumours and experience. The more experience points you gain, the more people know about you, essentially. And this is what you spend in books and laws to upgrade your armour and give orders too. And it links to power. Experience is power too."

Leif adds (2026-11-29, verbatim, spelling corrected): "Yes, I like that you can order and have feasts and place meals you have made or ordered your workers to make. You can create kitchens with lots of pots and chests and have orders for food staff to cook and farm for you in your farm, using order books and papers using your sigil. One sigil is one book telling someone to do something for you and helping you with farming, crafting in the kitchen, preparing feasts, moving items, trading, joining your army and fighting by your side, and a lot more. And it's very efficiently calculated with averages and available resources when you leave, so you can have basically as many bases as you wish. Millions of workers and a huge kingdom. Ambassadors spreading your orders and setting up settlements and farms for you and building buildings for you."

Leif adds (2026-11-29, verbatim, spelling corrected): "The point is that you automate and become irrelevant and fight the bigger kingdom. You need to have millions of workers to feed your armies and have wealth to defeat evil. It is a part of the progression to feel like you don't need to grind carrots all day. People in Minecraft already create insane farms, and here they are extremely valuable to grow your kingdom. I don't know if I love all of your ideas, but potentially. Keep them as AI-generated by Opus 5.5. Keep my ideas in the spotlight."

<details><summary>AI-generated ideas (Opus 5.5, 2026-11-29), not Leif's: optional, below his ideas</summary>

Steward (a trusted follower runs your bases while away); daily ledger books; shortages arrive as messenger requests; sealed orders slowly fade with sigil strength; ambassadors with personalities; feasts as political lever; ambassador-founded settlements built in your home style; evil-path kingdoms productive but fragile; sleeping at a base boosts its next day; school + kitchen + library raise better wizards; the averaged world leaves visible traces when you return (new furrows, chimney smoke, half-built walls, a letter on the lectern).
</details>

## Gameplay: things to do (design, 2026-11-29)

Leif (2026-11-29, verbatim): "come up with 100s of tasks and things to do in cities and with villagers and how it all connects in the system. Come up with new gameplay in our version. New things to do. Make fishing the same as in Minecraft. Come up with tons of new gameplay and things to do. When you explore these buildings, why would you want to explore them? For the loot? Or for something else? We need more reasons and gameplay and fun things to explore for."

Design rules for everything below (from Leif's earlier words in "Endgame and story", "Power" and "Lore canon"): it starts as classic Minecraft with vanilla mechanics and real item names. The world is old, dark and quiet. There are no tutorials, no quest log and no task text on screen. A task comes from a person, a place or the world simulation, and you understand it through a gesture (a folk holds up an item, points, beckons, shakes its head, turns away), an object (an item frame on a want wall, a nailed door, a cold forge, a black banner), a letter or book (a written book you are handed or find on a lectern), a map (a filled map with a mark), a sound (a bell rhythm, drums, the harmony) or a sign in the land (smoke, unlit windows, withered grass). What a task gives always goes back into systems that already exist: gossip/reputation (`mobs/folk.js`), prosperity and the realm (`villagers/realm.js`), the world arc's light (`world/arc.js`), the pot, souls and the home field (`magic/`), essence and identity of things (`magic/identity.js`, `provenance.js`), and the empires' notice (`empires/sim.js`). No number is ever shown.

### 1. The core loop: how everything connects

```
                 THE CALL  (heavenly harmony, bell over the hills, smoke, a map mark, a rumour, a letter)
                     |
                     v
   EXPLORE ----> FIND ----------> BRING BACK ---------> PEOPLE ----------> STANDING --------> POWER
   ruins, towns,  lore pages,      to a hearth bell,     folk settle, wake,  gossip, gifts,     the pot (deeds),
   castles, the   relics, lost     a lectern, a temple,  trade, marry, learn titles, folk who   souls, the home
   Deep, realms   folk, keys,      a smith, a mayor      a trade, build      bow, kneel, follow field, XP levels
                  seeds, maps,                                                                   |
                  beacon shards                                                                  v
                                                                         SIGIL (diamond + gold, empowered at
                                                                         the enchanting table with power + XP)
                                                                                                  |
                                                                                                  v
   BEACONS (10) <------- ARMY <------------ KINGDOM <------------------ LAWS and ORDERS (book + sigil,
   the nine Lamps        levies, wizards     woken towns joined by       crafted, carried by scouts and
   relit + the Heart's   trained at towers,  roads and caravans; their   mailmen, "enchant" a town or region)
   own; each banishes    scouts, mailmen,    economies feed the war and  authority = sigil power; obedience
   evil from a region    a million at scale  the beacons (blocks, food)  feeds power back (the loop)
        |
        v
   LIGHT in the world arc --> more survivors, ruins repopulate, roads safer, deeper sites open, new calls

   THE HUNGER PUSHES BACK (every step above is noticed):
   your light -> empires' notice -> omens (black banners, crows, dead wells) -> raids -> campaigns -> warlords
   hoarding -> haunted things, shadow on you      weak sigil -> laws ignored, tax riots, desertion
   the Deep rises under strong light (sinkholes, stolen children, tunnels into cellars)
   neglect -> blight, decline, plague doors, towns that fall still again
```

Three rules make it one system rather than a pile of quests:
- **Everything is a delivery.** Almost every task ends with an item (or a person) being brought somewhere and handed over or placed. That one act (`give`/`place`) is what the systems read, so the same handler serves 300 tasks.
- **Standing is local, power is yours.** A town remembers you (gossip). Your power (pot, souls, home field) goes wherever you go. Laws need both: the sigil carries your power, and a town's standing decides whether it obeys.
- **Evil answers light.** Every big gain in light (a woken town, a beacon, a law) raises the empires' notice and wakes something below. Your success is what makes the world more dangerous, so it never goes flat.

### 2. Why explore: reasons beyond loot

Loot stays (and every chest is unique, see "Unique loot"), but it is the smallest reason. Each reason below names what you find, how you notice it without text, and what it feeds.

1. **Lore fragments that complete histories.** Pages, tablets and murals are pieces of one story per place (`lore/fragments.js SECRETS`). When you set a full set on a lectern at home, the history "closes": the place's ghosts quiet, its ruin can be woken, and a library you build gains a book that gives villagers' librarians a new trade. Feeds: home field (bookshelves with completed histories count double), new trades, arc light.
2. **Lost people to rescue.** Survivors hiding in cellars (0-3 per dormant village, `revive.js`), prisoners in raider camps and Deep pens, a cartographer's missing daughter. You hear knocking, weeping or a bell rung from inside. Feeds: survivors settle (population), the gossip of the family's town, sometimes a rare profession.
3. **Maps to forgotten places.** Torn map quarters in chests: put four on a cartography table to get a full filled map with an X. They lead to sealed vaults, buried treasure, a Lamp site. Feeds: chains exploration, and cartographers pay well for copies.
4. **Recipes and techniques only ruins teach.** A cold kiln with ore beside it, a loom with a half-woven banner, a brewing stand with its last potion (`teach.js` still lifes). Copying the scene (same blocks, same items) at home unlocks the recipe in the recipe book. Advanced ones: Keeper glass, embersteel, lens-grinding, Aurwright gilding. Feeds: crafting depth, rare trades you can teach villagers.
5. **Relics that unlock magic.** Pilgrim's Ash, Thorn Circlet, Mourning Bell, Eclipse Lens, Saint's Knucklebone and new ones (`parity/relics.js`). Each holy relic, once placed in a temple you built, adds a rite the cleric can perform. Feeds: home field, rituals, sigil strength.
6. **Beacon shards.** The nine Lamps of the Keepers broke in the Sundering. Their shards (Lamp shards) lie in sanctums, colossi, god bones and the Deep. Nine shards of one Lamp plus a beacon core relight it. Feeds: the endgame directly.
7. **The calling harmonies.** Sacred places sing: a spatial choir heard from far off, louder as you face it (`audio/far.js`). Following it finds Lamp sites, holy springs and saints' graves. Each answered call leaves your next sigil a little stronger. Feeds: beacon sites, grace, sigil power.
8. **Sealed doors that need keys from elsewhere.** A vault door marked with a sigil-of-house opens only with the key from that house's crypt 2 km away (`CONNECTIONS` in saga.js). Feeds: cross-map journeys, the best rooms in the game.
9. **Allies and rare folk.** A hermit alchemist, a Bog-Wife who brews what no one else brews, an Aerie wing-mender, a Tide Court pearl diver, a last Hexwright who repents. Found only in remote places. Bring them to your town and they open a new trade line or building. Feeds: town capability, new crafts.
10. **Living Deep civilizations.** Cities below bedrock that trade, scheme and raid. You can trade with them (gold, soul silt, lichen bread), spy on them (overhear plans in their taverns: a raid is coming), or subvert them (free slaves, poison their wells, crown a rival). Feeds: early warning on raids, rare goods, fewer Deep attacks.
11. **Heirlooms for living families.** A ring, sword or portrait found in a ruin carries the name of a family (`ess.i` maker and owner). The descendant in a living town recognises it, weeps and gives you a family gift and their loyalty. Feeds: standing, sometimes a marriage alliance between towns.
12. **Seeds and breeds that are gone.** Ancient wheat, a black rose, a lost apple tree, the old horse of the Bell-Thrones. Found in sealed granaries, monastery gardens, the stables of fallen castles. Plant or breed them and the town's food or horses improve. Feeds: farming, prosperity, cavalry.
13. **Thrones and seats of law.** A fallen king's throne room still holds the old law books. Reading them on your lectern teaches law forms (tax, levy, sanctuary). Retaking a held throne gives you its region's claim. Feeds: which laws you can write, the kingdom.
14. **The bones of gods and colossi.** Mining a god-bone gives bone meal that cleanses blight at long range. Climbing a colossus to its head finds what the king was looking at (a carved line points to a place). Feeds: cleansing, navigation.
15. **Old roads and waystones.** Keeper waystones, repaired with stone bricks and lit, become fast-travel stops for your caravans (not for you, which stays classic) and safe night shelters. Feeds: the trade network.
16. **Mines that still hold seams.** Abandoned but rich (`orePotential`). Clear them and folk move in to work them. Feeds: the kingdom's iron, coal and gold supply.
17. **Shrines that bless.** Pray at a kept shrine (place an offering in its bowl) for a day's blessing. Bless enough and it becomes a pilgrim stop. Feeds: grace, pilgrims who trade.
18. **Evil to unmake.** Summoning circles, soul cages, black spires. Breaking an empire's heart sets it back (`empires`); freeing caged souls fills your pot. Feeds: power, arc light, fewer raids.
19. **Witnesses of the Sundering.** Ghosts in the oldest places act out one moment of the war at dusk. Watching the scene to the end reveals where something was hidden. Feeds: lore and treasure chains.
20. **Instruments and songs.** Bell sets, horns, note-block tunes carved on walls. Playing a carved tune on note blocks at the right place opens a door or calms the dead. Your town's bell rhythms become your signals. Feeds: mysteries, kingdom signals.
21. **Mounts and beasts.** Lairs of rare animals: snow-cat cubs, a griffin-like hushwing, a war boar of Orlhame. Tame or raise them. Feeds: pets (`src/pets` genome and bond), cavalry, scouts.
22. **Ancient knowledge for the school.** Primers, star charts and Keeper geometry. Given to your town's school, they make the children grow into better crafters (higher starting trade tier). Feeds: long-term town quality.
23. **Marks of those who came before you.** Another Rekindler failed here: their camp, journal and half-built beacon. Finishing what they began gives their gear and their notes. Feeds: lore, a beacon start.
24. **Places to claim.** Castles, towers and manors that, once cleared and lit, become your seats: a tower becomes a wizard school, a castle a regional capital. Feeds: the kingdom's map, the army's barracks.
25. **Trophies that move people.** A warlord's banner taken and hung in a town square makes its folk braver (they stay and fight in raids). Feeds: defence, standing.
26. **Cures and remedies.** Plague towns hold the notes of the doctor who almost found the cure. Finish the recipe and a sick town lives again. Feeds: population, a doctor trade.
27. **Wonders.** Waterfalls of light, singing caves, the frozen whale, a tree older than the Sundering (`parity/wonders.js`). Seeing them gives nothing at once, but a painting of each (made with a map and loom) hung in your hall raises the home field. Feeds: exploration for its own sake, the home.
28. **The world's mood.** Some places change the nights: break a moon-chain in a tower and the moon stops creeping closer for a while (the bad ending in the lore backlog). Feeds: holding back the end.

**Every place has a reason (by structure kind):**

| place | besides loot, you go there for |
|---|---|
| castle (held) | the lord's favour, the court, laws, levies, the tournament, the dungeon's prisoners |
| castle (fallen/occupied) | the throne's law books, the family crypt key, retaking it as your seat |
| town / city | the want wall, guilds, school, temple, market days, marriages, rumours, the mail |
| manor | heirlooms, the family's secret (a hidden room), the raiders' plans |
| Keeper tower / hall / sanctum | Lamp shards, lens recipes, void eyes, star charts, the ninth-step puzzles |
| mine | seams to reopen, trapped miners, the dig-through to the Deep |
| dungeon / catacomb / crypt | keys, the dead who want burying, relics |
| tomb / jungle shrine | traps that teach redstone, a saint's bones, the calling |
| hermit hut / snow dome | a rare ally, a brew recipe, the basement's prisoner |
| drowned citadel / shipwreck / ocean ruin | sea charts, the Tide Court's pearls, drowned sailors' letters for living kin |
| deep city / the Deep | trade, spies, sabotage, prisoners, the way down |
| vault | trial keys, sealed doors, the best smith-marked arms |
| trail ruin / fossil | sherds that piece together murals, ancient seeds, Unlit bones |
| raider camp / empire seat | rescue, the heart to break, the warlord's lieutenants |
| belfry / ossuary / pilgrim grave | grace, the harmony, rites for the dead |
| colossus / god bones / black spire / thorn crown | Lamp shards, cleansing bone, unmaking evil |
| ruined gate / bastion / ember hall | the way to the Ember, gold barter, Orlhame's history |
| void city / ship | drift wings, the Quiet One's letters, the Eclipse's side of the story |

### 3. Things to do (430 tasks)

Format: **task**: how it arises (who or what signals it, no UI) -> what it gives the system. "Standing" means that settlement's gossip; "light" means the world arc's light; "power" means the pot and the home field.

#### 3.1 Any village or hamlet
1. **Wake a dormant village**: cold hearth, no bell, shutters closed, a face at a cellar grate -> settlement, light, realm.
2. **Ring the hearth bell at dusk**: folk look at the bell and then at the sky -> folk come home safe; standing.
3. **Light the lanes**: folk stand in the dark lanes rubbing their arms -> safety need, fewer night spawns, standing.
4. **Fill the well**: a dry well with a bucket left on its rim -> water for fields, prosperity.
5. **Plant the empty plots**: tilled plots with nothing in them, a hoe left there -> food, growth.
6. **Mend a roof**: a folk stands in the rain inside its house and points up -> comfort, standing.
7. **Bring a bed for a newcomer**: a survivor sleeps on a bedroll by the fire -> population.
8. **Clear the blight at the edge**: withered grass creeping toward the fields -> cleansing, the village stops declining.
9. **Kill the thing in the cellar**: folk keep away from a house whose door rattles at night -> standing, a cellar for storage.
10. **Bury the dead from the last raid**: bodies (bone piles) on the green, folk kneeling -> grace, morale.
11. **Rebuild the palisade**: gaps in the fence after a raid, folk carrying logs -> defence.
12. **Replace the stolen bell**: an empty bell post, the folk silent -> the village gathers again; standing.
13. **Bring a cat for the granary**: rats (silverfish-like) in the grain, the farmer chases them -> food stores.
14. **Find the missing goats**: an empty pen, a shepherd looking at the hills -> herd, standing.
15. **Break up a bandit toll on the road**: travellers come back robbed (no goods in their hands) -> caravans flow.
16. **Carry the first harvest to the chapel**: the farmer piles wheat by the chapel door -> festival, grace.
17. **Name the village**: a blank sign on the post at the entrance; write it -> the place joins your maps and realm by that name.
18. **Fix the broken bridge**: folk wade the river, a cart stuck -> roads, trade.
19. **Clear wolves from the pasture**: sheep carcasses, howls at night -> herd, safety.
20. **Bring a priest to the empty chapel**: candles cold, folk praying outside -> cleric settles, grace.
21. **Settle a daughter hamlet**: an overcrowded village (folk sleep on floors) -> new settlement, realm.

#### 3.2 Professions (each works its station and asks for what it lacks)
22. **Farmer: bring bone meal in a dry year**: wilted crops, farmer kneels and rubs soil -> harvest, food.
23. **Farmer: build a scarecrow**: crows on the field (birds system) -> yield.
24. **Farmer: teach crop rotation**: tired grey farmland that grows thin wheat; you saw beetroot after wheat in a monastery garden -> plant it so; fields yield more.
25. **Farmer: rescue a lost harvest from the flood**: water over the fields -> drain it, food.
26. **Shepherd: shear for the weaver's order**: the weaver holds up a coloured wool -> cloth, both standings.
27. **Shepherd: find the black ram** (rare colour breed) -> new dye line.
28. **Fisher: catch a pufferfish for the apothecary**: apothecary at the dock, pointing at the water -> potions.
29. **Fisher: mend the nets**: torn net (cobweb-like) on the drying rack, string in demand -> fish supply.
30. **Fisher: find the drowned boat**: a fisher's widow at the pier looking out -> letter for kin, shipwreck map.
31. **Smith (weaponsmith): bring iron for the guard's blades** -> guards armed (gear tier).
32. **Smith: relight the cold forge** (coal, a lit blast furnace) -> tools for the town, prosperity.
33. **Smith: find the master's hammer** in the ruined forge of the old town -> smith reaches master tier sooner.
34. **Smith: deliver a horseshoe order to the castle stable** -> the castle's standing.
35. **Armorer: bring a diamond for the lord's helm** -> the lord's favour.
36. **Armorer: test the new mail** (let a guard hit you in it while the armorer watches) -> better guards' armour.
37. **Toolsmith: bring flint and a ruined pick** (teaching scene) -> trade unlocked.
38. **Fletcher: bring feathers after the chickens died** -> arrows for the watch.
39. **Fletcher: bring yew from the old grove** (a rare log in a far forest) -> longbows for levies.
40. **Fletcher: practise at the butts** (targets in the yard): hit centre three times -> archer apprenticeship opens.
41. **Weaver: find the pattern** (a banner in a ruined hall) -> new banner designs, heraldry.
42. **Weaver: deliver the wedding cloth** to the bride's house -> a marriage happens.
43. **Cartographer: map the unknown** (blank region on their wall map in an item frame) -> they sell explorer maps of it; your realm map grows.
44. **Cartographer: bring back a map from a shipwreck** -> sea charts trade.
45. **Cartographer: carry survey stakes** (place fences at marked points) for a new road -> road built by folk.
46. **Scribe / librarian: return the overdue book** (a borrowed book found in a ruin with the library's mark) -> standing, a rare book trade.
47. **Librarian: fill the empty shelves** (bring any 10 books) -> enchanting books get better.
48. **Librarian: translate a tablet** (bring one with its twin from another place) -> a secret.
49. **Cleric: bring holy water** from a blessed spring -> splash potions of healing in the town.
50. **Cleric: consecrate the graveyard** (candles on every grave at night) -> no undead rise there.
51. **Cleric: bring rotten flesh for the sick** (they study it) -> undead cure trade.
52. **Butcher: build the smokehouse** (a smoker room) -> preserved food for winter.
53. **Butcher: bring a boar from the Ember** -> exotic meat, the feast.
54. **Leatherworker: bring rabbit hides** -> bundles, saddles.
55. **Leatherworker: make a saddle for the courier's horse** -> the mail runs.
56. **Mason: quarry stone for the new tower** (folk stacking stone, a half-built wall) -> the tower goes up.
57. **Mason: bring a carved stone from the colossus** -> statues for the square.
58. **Baker: fix the mill** (stopped sails, cloth missing) -> flour, bread, prosperity.
59. **Baker: bring sugar and eggs for the festival cake** -> the festival.
60. **Miller: clear the mill race** (blocked by a fallen tree) -> watermill turns.
61. **Brewer: bring hops** (a vine from a far valley) -> ale, tavern trade.
62. **Brewer: taste-test** (drink 3 brews and give back the best: the one with a good word on it) -> brewer improves.
63. **Herbalist: forage the moon flowers** that only bloom at night -> potions.
64. **Herbalist: plant a herb garden** like the one in the hermit's hut -> remedies.
65. **Apothecary: find the plague doctor's notes** -> cure for the grey cough.
66. **Glassblower: bring sand from the black beach** -> dark glass for the cathedral.
67. **Jeweller: cut a gem for a betrothal** -> marriage.
68. **Jeweller: identify a ring** you found (they hand it back with a nod at a house) -> heirloom chain.
69. **Potter: bring sherds** to rebuild an old pot -> decorated pots, a mural.
70. **Cooper: bring oak for barrels before the harvest** -> storage, brewing.
71. **Carpenter: build the new market stalls** -> market grows.
72. **Dyer: bring rare dyes** (lapis, cocoa, squid ink) -> heraldry, banners for your army.
73. **Tanner: drive off the smell complaint** (move the tannery downwind: neighbours hold their noses) -> peace between neighbours.
74. **Alchemist: bring a ghast tear** (an Ember wraith's tear) -> regeneration potions.
75. **Stablemaster: break a wild horse** -> horses for couriers and cavalry.
76. **Beekeeper: move a wild hive into the orchard** (campfire under it) -> honey, pollination.
77. **Woodcutter: replant the cut forest** (stumps everywhere, woodcutter sad) -> wood keeps flowing.
78. **Miner: rescue miners after a cave-in** (knocking under the headframe) -> miners, ore supply.
79. **Gravedigger: dig for the lost family plot** -> an heirloom.
80. **Night watchman: carry his lantern route** when he is sick -> safety, his gratitude.
81. **Courier: carry the letter** a folk holds out with a nod to the road -> standing in both towns, the mail network.

#### 3.3 The market
82. **Sell on market day** (every third day the square fills) -> emeralds, prosperity.
83. **Corner a good**: buy all the bread before a famine; folk notice -> profit, but standing falls.
84. **Supply a bare stall** (counter shows the stock: empty) -> prices fall, standing.
85. **Catch the pickpocket** (your emeralds go missing in the crowd; a running child) -> standing, the thief's apprenticeship.
86. **Weigh-house cheat**: the scale reads wrong (a merchant pays less) -> expose with a written book of the true weights -> fair prices.
87. **Bring exotic goods** (Ember gold, cave fish, void fruit) -> new stall type.
88. **Haggle**: refuse an offer twice and the price drops (or the trader turns away) -> cheaper trades.
89. **Buy a stall yourself** (pay emeralds to a stall owner; place your own chest on it) -> your goods sold while you are away.
90. **Hire a merchant** to carry your goods to the next town -> caravans in your name.
91. **Break the price ring** (three merchants meet at night in the tavern back room) -> fair prices, guild anger.
92. **Bring a new coin**: mint emerald-and-gold coins once you have a mint law -> trade grows across the realm.
93. **Stop the fake relic seller** (sells "Pilgrim's Ash" that does nothing) -> grace, standing.
94. **Feed the beggars at the market's edge** -> grace, some become workers.

#### 3.4 School and children
95. **Build the schoolhouse** (children wander idle, chasing chickens) -> children learn, adult trades start higher.
96. **Bring books to the teacher** -> better school.
97. **Find the lost child** (a mother calls at the edge of the forest at dusk) -> standing, the child's gift.
98. **Teach a child** a trade by working beside them at a station -> a new crafter later.
99. **Stop the bullies** (children push one child into the mud) -> the bullied one becomes loyal (a future scout).
100. **Play hide and seek** (children hide; find them all) -> joy, the town's happiness.
101. **Carve the toy** (a wooden sword for a child who watches the guards) -> a future guard.
102. **Take children to see the beacon** (they follow you) -> they grow up as light-folk (more loyal to your laws).
103. **Find the orphan a home** (a child sleeping alone in the barn) -> a family adopts; population.
104. **Bring the teacher a globe** (a cartography item) -> children become explorers and scouts.

#### 3.5 Temple, chapel, cathedral
105. **Relight the altar** (candles out, the cleric kneeling) -> grace.
106. **Bring a relic for the reliquary** -> the temple's rite.
107. **Ring the bells for the dead** after a battle -> the dead stay down, morale.
108. **Restore the rose window** (stained glass by the old pattern) -> the cathedral sings (harmony starts from it).
109. **Protect the pilgrims** on the road to the shrine -> pilgrims, grace.
110. **Expose the false priest** (who serves the Hunger: skulls in his cellar) -> the temple cleansed.
111. **Hold a funeral** (a coffin in the chapel; you carry it with others to the grave) -> grace.
112. **Hold a wedding** (two folk at the altar waiting for a witness) -> family, population.
113. **Consecrate a new temple** you built (relic + bell + candles + book) -> a holy place for the field.
114. **Bring a saint's bones home** from a far ossuary -> pilgrimages, temple power.
115. **Confess** (place a cursed item on the altar; it is purified) -> shadow off you.
116. **Light the vigil** all night during a blood moon -> the town is not attacked.

#### 3.6 Smithy and forge (beyond the professions)
117. **Forge your sigil ring** at the smithing table (diamond + gold) -> the sigil (see 4.2).
118. **Commission a named blade** (the smith marks it with your sigil) -> unique weapon with your name.
119. **Melt cursed iron** (lava + a holy smith) -> cleansed iron.
120. **Arm the levy** (100 iron swords for the muster) -> army.
121. **Hold the forge-off** (two smiths compete; you judge by trying both blades) -> the winner becomes master.
122. **Recover embersteel** from Orlhame's forges -> the best tier.
123. **Mend the town gate's hinges** -> defence.
124. **Make horseshoes for the cavalry** -> horses move faster on roads.

#### 3.7 Harbour and docks
125. **Repair the pier** -> boats return, fish.
126. **Build a boat for the fisher's son** -> new fisher.
127. **Light the lighthouse** -> ships come, trade by sea.
128. **Drive off sea raiders** (sails on the horizon at dawn) -> safety.
129. **Dive for the cargo** of a sunk barge -> goods.
130. **Escort the merchant ship** along the coast -> sea route opens.
131. **Find the drowned bell** (rings under the water at night) -> the harbour's luck.
132. **Trade with the Tide Court divers** (pearls for bread) -> pearls for jewellers.
133. **Clear the drowned from the harbour** -> safe at night.
134. **Map the reef** (the cartographer points at a blank sea) -> safer sea routes.
135. **Bring back the lost fishing fleet** (boats tied empty at a far island) -> fishers return.
136. **Catch the great fish** (fishers tell of it with arms wide; rare catch at the harbour at night) -> the feast, fame.

#### 3.8 Tavern and inn
137. **Listen**: folk murmur and lean together at a table, glancing at the door -> stand near a while; a rumour becomes a mark on your map.
138. **Buy a round** (put ale on the table) -> folk tell you more; standing.
139. **Arm-wrestle** (hold use on a folk at the table) -> a strength reputation.
140. **Win at dice** (a mini-game with a seeded roll and your luck from souls) -> emeralds, a map stake.
141. **Throw out the drunk raider** -> standing, an omen avoided.
142. **Hire mercenaries** (sellswords in the corner, swords on the table) -> army.
143. **Take a room** (sleep and wake with full rest bonus) -> no phantoms, gossip.
144. **Hear the bard's song** (a note-block tune) -> learn a carved-tune key.
145. **Meet the stranger in the hood** (always at the last table) -> a secret mission letter.
146. **Supply the kitchen** (empty pot hanging) -> food in the inn, travellers stay.
147. **Stop the brawl** -> the innkeeper's thanks, free rooms.
148. **Fund a new inn on the road** -> caravans rest; trade faster.

#### 3.9 Guard, watch and walls
149. **Stand a night watch** on the wall -> the town's safety need filled, guard standing.
150. **Train the militia** (spar with guards at the yard) -> better guards.
151. **Hunt the night prowler** (footprints in snow, a missing sheep) -> safety.
152. **Catch the thief** who broke into the store chest -> justice, stock returned.
153. **Lead a patrol** (guards follow your horn) -> roads safer.
154. **Repair the watchtower beacon** (a fire on the tower top) -> warning chain to the next town.
155. **Build a gatehouse** -> defence.
156. **Bring a bellward golem** (iron + pumpkin) to a town without one -> defence.
157. **Find the traitor guard** who opens the gate at night -> raid prevented.
158. **Clear the bandit cave** that the guards point to -> roads, loot.
159. **Escort prisoners** to the castle dungeon -> law and order.
160. **Train a guard dog** (tame wolf given to a guard) -> better watch.

#### 3.10 Mayor, town hall, lord and court
161. **Present yourself** at the town hall (the mayor looks you up and down) -> a first standing.
162. **Bring the mayor's seal back** from the bandits -> the mayor's trust.
163. **Settle a land dispute** (two folk at the fence; you place the fence where you judge) -> one gains, one sulks; standing.
164. **Collect the overdue tax** (the mayor hands you an empty bag) -> the town treasury, a choice to be lenient.
165. **Petition the lord** for the town (carry its letter to the castle) -> the lord's aid.
166. **Win a tournament** at the castle (mounted lance on a fence ring) -> fame, title.
167. **Become the town's champion** (take the duel for them) -> standing, defence.
168. **Be granted a title** (a banner given to you: knight, then lord) -> laws carry more weight there.
169. **Expose the corrupt mayor** (his chest full of the town's emeralds) -> a new mayor, loyalty to you.
170. **Hold court** yourself once you rule (folk come in a line) -> judgments as written books.
171. **Plan the town's growth** (place plot stakes; folk build there) -> directed growth.
172. **Appoint a reeve** (give a folk your banner) -> the town runs your orders while away.
173. **Host the envoy** from another kingdom (seat them at a table with food) -> alliance.
174. **Marry into the lord's house** -> two realms joined.

#### 3.11 Villagers: requests, favours, families, feuds
175. **The held-up item**: a folk holds an item up to you -> bring more of it; standing.
176. **The shake of the head**: a folk refuses to trade (you have hurt someone) -> make amends with a gift.
177. **The beckon**: a folk walks a few steps, looks back, waits -> follow to something (a body, a hole, a gift).
178. **The pointing**: a folk points at the horizon -> something coming; prepare.
179. **Return a lost pet** (cat with a collar colour matching a house banner) -> standing.
180. **Find a lost ring** at the well -> standing.
181. **Fetch medicine** for a sick child (folk lying in bed in the day) -> life, standing.
182. **Carry a love letter** (blushing folk hands a book, nods at another house) -> marriage.
183. **Answer the love letter** (the other reads, hands one back) -> wedding.
184. **Build a house for newlyweds** (two folk without a bed together) -> family, babies.
185. **Bring a cradle** (a bed for the baby) -> population.
186. **Name a baby** (a sign by the cradle) -> the child bears that name forever; standing.
187. **Godparent**: the child follows you now and then and gives you gifts as it grows -> a loyal adult.
188. **Train an apprentice** (a young folk shadows you at a station) -> a new crafter.
189. **Take an apprenticeship yourself** (work 3 days at a master's station) -> learn a master trade (unique crafts).
190. **End a feud**: two families who will not stand near each other (they turn away) -> bring both to the tavern with ale.
191. **Take a side** in a feud -> one family loyal, the other leaves the town.
192. **Stop the duel** at dawn on the green -> lives saved.
193. **Find the runaway** (an empty bed, a note on the pillow) -> the youth found in the next town; maybe bring them home, maybe not.
194. **Keep a secret** (you saw a folk burying something) -> later they repay you.
195. **Tell a secret** (give the buried thing to the mayor) -> justice, the folk hates you.
196. **Deliver a parcel** (bundle handed with a pointed direction) -> both towns' standing.
197. **Escort the old woman** to her sister in the next village -> roads used, family reunited.
198. **Escort the trader** through the dark forest -> trade route opens.
199. **Bring a widow her husband's tag** found in a battlefield -> grace, standing.
200. **Grant a dying wish** (an old folk in bed holding a map) -> a treasure.
201. **Return the family portrait** (a painting from a ruined manor) -> heirloom chain.
202. **Hire a folk** as your personal helper (pay emeralds; they follow) -> farmhand, hauler.
203. **Hire a cook** for your home -> food made while away.
204. **Hire a builder** to build your planned house from a structure plan (book of blocks) -> builds while you explore.
205. **Settle a debt** (a folk owes another; both stare at a chest) -> pay it, gain both.
206. **Find the murderer** (a body, three suspects, clues in their chests) -> justice, standing.
207. **Witness a crime** (you see a theft; the thief sees you) -> report or blackmail.
208. **Catch the arsonist** (burned barn, ash footprints) -> justice.
209. **Free a wrongly jailed folk** (prisoner shaking bars, his family outside) -> loyalty.
210. **Rumour: the haunted mill** (folk avoid it at night) -> clear the ghost, mill runs.
211. **Rumour: gold in the hills** -> a real seam or a trap.
212. **Rumour: the lord is dying** -> succession crisis; you can choose the heir.
213. **Rumour: a dragon was seen** -> a real raid or a distant boss call.
214. **Rumour: a child with the light** (a folk born glowing) -> a future wizard.
215. **Give a gift on a folk's day** (each folk has a day; they wear a flower) -> standing.
216. **Dance at the wedding** (jump with the folk in rhythm) -> joy.
217. **Bring flowers to a grave** a folk visits every evening -> standing, the folk opens up.
218. **Comfort the mourner** (stand by them at the grave a while) -> their work resumes.
219. **Help the old folk move** (their house too far from the well) -> carry their chest.
220. **Find a husband / wife for the lonely smith** (bring a folk from another town) -> marriage, population.

#### 3.12 Festivals and the calendar of a town
221. **Harvest festival**: the square full of hay bales -> bring the biggest pumpkin; prize, standing.
222. **Midwinter fires**: bonfires on hills at the longest night -> light all of them; grace, no raids that night.
223. **Spring sowing**: the first seed planted by the most honoured person (you, if they wait for you) -> yield.
224. **Feast of the founding** (the town's age: a cake on the hall table) -> food, joy.
225. **Bell day**: every bell in the realm rung at noon -> a test of your realm's reach; standing everywhere.
226. **Lamp night**: lanterns floated on the river (lit lanterns on boats) -> grace, harmony grows.
227. **Market fair** (a large fair, every 7 days in cities) -> traders from far, rare goods.
228. **Tournament week** at the castle -> jousts, archery, swordplay prizes.
229. **The dead's night**: candles on graves, no lights in windows -> the dead walk but peaceful if graves lit.
230. **Remembrance of the Sundering**: folk stand silent at the old ruin -> lore, grace.

#### 3.13 The kingdom
231. **Found your realm**: the first woken town's bell answers yours across the valley -> realm, arc light.
232. **Send your first order**: a town's builder stands idle by a stack of stone and looks at you. Write "wall" in a book and quill and hand it over -> the town builds it.
233. **Write your first law**: a mayor sets a blank book on the hall lectern and steps back. Bind a book to your empowered sigil -> the law enchants the town.
234. **Deliver a law in person**: the lectern is empty and folk gather at the hall when you arrive -> obedience, power back.
235. **Send a law by mailman**: a far town's letter asks for order (a book sealed with its banner colour) -> the law arrives days later, weaker if your power is low.
236. **Revoke a law**: folk grumble at the lectern and leave work early (the law is resented) -> take the book back; standing recovers.
237. **Hold a census**: the scribe holds out a blank book at the hall -> walk the town; the scribe writes a book of names (a list of your people).
238. **Build a road**: a trodden path between two of your towns fades into mud and carts stick -> gravel or stone road; caravans flow.
239. **Build a caravan station**: horses tied at a crossroads with nowhere to stable -> stables + chests; caravans run.
240. **Guard a caravan**: a merchant waits at the town gate and will not leave alone -> escort; trade grows.
241. **Set a caravan route**: caravans take the long road round a ridge -> place banners on a new line; they follow it.
242. **Open a mail route**: letters pile in the scribe's chest -> a mailbox (barrel with your banner) at each hall; letters flow.
243. **Hire a scout**: a restless youth by the gate watches the hills -> give a map and compass; he returns with a filled map.
244. **Read a scout's report**: the scout hands you a map with dark marks -> raider camps on your war table.
245. **Raise a levy**: the guard captain beats a drum in the square -> your written order + a horn; folk come with spears.
246. **Set taxes**: your treasury chest is empty while towns grow fat -> law: one in ten of each harvest to your chest.
247. **Lower taxes**: a town's market goes bare and folk leave on the road -> a lighter law; it grows again.
248. **Build realm granaries**: last winter's famine graves by the chapel -> granaries; famine protection.
249. **Answer a famine**: a letter with an empty bowl drawn in it -> food carried; loyalty.
250. **Answer a plague**: doors nailed, grey rings painted -> cure and a quarantine law.
251. **Build a border fort**: raids keep coming from one valley -> fort; the edge holds.
252. **Place boundary stones**: neighbours' banners creep onto your land -> stone posts with your banner; claimed land on the map.
253. **Judge two towns' quarrel**: both mayors send letters about the same meadow -> one law for both.
254. **Grant a charter**: a village with a full market but no fair -> a charter law; market rights, prosperity.
255. **Make a capital**: your largest city's folk set a chair in the hall facing the door -> your throne; laws reach further.
256. **Appoint a governor**: a far town obeys slowly -> give a folk your banner; orders run while you are away.
257. **Build an embassy**: a foreign kingdom's envoy waits at your gate every market day -> a house in their city; alliance, news.
258. **Receive tribute**: emeralds and gifts left at your gate overnight with a banner -> treasury, and a kingdom that looks to you.
259. **Answer a plea**: a wax-sealed letter from a far kingdom with a black banner drawn in it -> war or aid.
260. **Hold a council**: governors arrive when you ring the capital's bell three times -> the state of the realm on the war table.
261. **Build a war table**: scout maps pile up unread -> a map on a table with banners; see and order armies.
262. **Plan a new city**: crowded towns send their young out with bundles -> stakes on a plain and a charter; folk come and build.
263. **Mint coins**: traders weigh gold on scales and argue -> mint law + gold + mint building; trade speeds up.
264. **Dig a canal**: inland towns rot their fish before market -> a canal; boats carry goods inland.
265. **Pardon a criminal**: a family kneels outside the jail -> standing with them, risk of reoffence.

#### 3.14 War
266. **Read the omen**: a black banner on a hill, crows over the fields, a dead well -> a raid is coming; prepare.
267. **Scout a raider camp**: smoke on the horizon at dawn -> crouch close and count; a map mark.
268. **Steal their banner**: the banner on the captain's tent -> raid called off, omen lifted (classic).
269. **Break an empire's heart**: violet light pulsing from a seat's inner court -> empire set back.
270. **Defend a town in a raid**: the bell rings without stop, folk run inside -> standing, loot.
271. **Lift a siege**: a castle ringed by siege camps, fire arrows at night -> the castle joins you.
272. **Retake an occupied castle**: dark banners on a castle of your realm's old line -> a seat, the region.
273. **Build siege engines**: an enemy wall your army cannot climb -> TNT carts, a ram of logs on a minecart.
274. **Rescue prisoners**: cages in a raider camp with folk in them, a mother at your gate -> survivors, loyalty.
275. **Kill a warlord's lieutenant**: a captain with a named banner leads every raid on one road -> the warlord weaker.
276. **Duel the warlord**: he plants his blade at the stone between the armies -> his army breaks.
277. **Turn a lieutenant**: a captain at low health drops his weapon -> spare him and give gold; a spy in their camp.
278. **Burn a supply depot**: carts of grain roll toward an enemy camp -> their army starves.
279. **Poison their wells**: the enemy drinks from one spring -> they weaken; you darken (shadow).
280. **Ambush a column**: banners pass at the same hour each day on one road -> loot, fewer raiders.
281. **Rally the fleeing**: your soldiers run past you -> blow your horn; they turn back.
282. **Build a fortified line**: the enemy crosses one river at three fords -> walls and towers; the front holds.
283. **Train cavalry**: raiders outrun your foot soldiers -> horses + horse armour + stables.
284. **Train archers**: raiders hit from the hills -> butts and bows; ranged troops.
285. **Train wizards**: an evil host your steel cannot touch (wraiths) -> wizard towers (4.13).
286. **Carry the wounded**: soldiers lying in the field after a battle -> to the chapel; they recover.
287. **Bury your dead**: your fallen in rows -> morale, no risen dead.
288. **Negotiate a truce**: a white banner at the stone -> time to grow.
289. **Break a truce**: the enemy camp sleeps -> fast gains, shadow.
290. **Hold a captured outpost until dawn**: the enemy counterattacks at night -> it becomes your fort.

#### 3.15 Magic: rituals, light, beacons, sigils
291. **Make your sigil**: the first law book waits and the mayor looks at your empty hand -> diamonds + gold at the crafting table.
292. **Empower your sigil**: the sigil sits dull; the enchanting table's runes reach for it -> XP and power; authority.
293. **Bind a sigil to a law**: a law book and a sigil in the crafting grid -> one law.
294. **Renew a fading law**: the book's glint fades and folk drift from it -> rebind a fresh sigil.
295. **Find a Lamp site**: a choir in the far distance, louder as you face it -> a beacon place.
296. **Gather a Lamp's nine shards**: a shard hums when another of its Lamp is near -> relight it.
297. **Build the beacon pyramid**: a cracked pyramid of the old Lamp under moss -> gold, emerald, diamond, netherite blocks.
298. **Hold the beacon while it wakes**: the sky darkens and the dead come for a night -> lit; evil banished from its region.
299. **Light the tenth beacon**: all nine Lamps lit; a beam rises where the Dawn Heart hung -> the win.
300. **Perform the Rite of Dawn**: withered land around a shrine, its bowl empty -> candles in a ring + golden apple at sunrise; blight cleansed in a wide ring.
301. **Bless a well**: folk sicken at one well -> holy water poured in; health.
302. **Ward a house**: a family's door scratched every night -> a relic over the door.
303. **Consecrate weapons**: your blades go dull on the risen -> on the altar at night; more against undead.
304. **Free caged souls**: wails from a cage at an evil shrine -> power, grace.
305. **Read the stars**: a broken telescope on a Keeper tower -> glass and gold; it shows the next Lamp site.
306. **Call the light down**: a lens mount on a tower top, aimed at an evil camp -> burns evil near at noon.
307. **Learn a spell**: a Keeper tablet glows faintly in your hand -> a wizard's spell for your army.
308. **Teach a wizard**: a child with the light watches you enchant -> work beside them at the table; a wizard.
309. **Brew the Elixir of Dawn**: blight your bone meal cannot heal -> cleansing.
310. **Bind the Twin**: gold that sweats light in the Ember -> embersteel, the Triad Star.
311. **Silence a black spire**: its bell tolls at night and folk sleep badly -> a holy bell in its throat; evil wanes.
312. **Make a holy map**: a map dipped in holy water -> evil places drawn dark.
313. **Hear the beacon's harmony**: a beacon you lit sings at night -> stand in it; power grows.
314. **Resist the whisper**: a cursed thing in your pack hums and offers -> drop it for grace, keep it for strength and shadow.
315. **Build a sanctum at home**: your power stalls, the motes in your hall are few -> bookshelves, enchanting table, relics, beacon; the home field peaks.

#### 3.16 The Deep
316. **Find the way down**: a church crypt whose stairs go on, cold air from below -> the Deep opens.
317. **Make the first descent**: torches gutter in a wind from below -> rope ladders, torches, food; the first Deep city.
318. **Mark your way**: you came back up by a different shaft -> torches on the right wall, signs; safe return.
319. **Trade with a Deep city**: lights below, a market's murmur -> gold for soul silt, lichen bread, black iron.
320. **Learn their tongue**: glyph charts on their library walls -> better trades, you understand their talk.
321. **Spy in a Deep tavern**: their soldiers drinking before a march -> warning for the surface towns.
322. **Sabotage a Deep forge**: the forge glows all night making blades -> break the bellows; fewer weapons.
323. **Free the slaves**: surface folk in pens, a surface child's toy on the floor -> survivors, the city's anger.
324. **Crown a rival**: a prince in chains in the palace cells -> kill the ruler, free the prince; a friendly city.
325. **Blight their fungus farms**: a city's beds feed an army -> it starves.
326. **Buy the next level's map**: a Deep cartographer's stall -> deeper.
327. **Find the Pale City**: the dead walk in lines downward -> lore, Lamp shards.
328. **Close a tunnel**: a cellar in a surface town opens into the Deep -> rubble + a holy stone; the town safe.
329. **Hold a Deep checkpoint**: a gate between levels where hosts pass -> you control what rises.
330. **Rescue a lost explorer**: their signs and torches end at a shaft -> a survivor, their maps.
331. **Find the Deep's market day**: drums from many levels at once -> rare goods.
332. **Steal the Deep's ledger**: a guarded book on a lectern in their counting house -> learn their spies in your towns.
333. **Keep a Deep stall**: a free counter in their market -> profit, shadow.
334. **Bring a shard up**: a Lamp shard hums below the third level -> the Lamp.
335. **Survive the Deep's night**: their bells ring all together and the streets empty -> hide or fight.
336. **Follow the black river**: a dark stream flows through a wall -> a hidden city.
337. **Map a maze level**: your soldiers get lost below -> safe paths for your armies.
338. **Seal a descent**: evil keeps rising from one shaft -> a beacon at its top.
339. **Turn a Deep guard**: a guard who will not look at you takes gold -> doors open.
340. **Steal a brood sac**: a pulsing sac in a nest -> a tamed Deep creature.

#### 3.17 Nature: taming, breeding, farming, fishing, hunting, foraging
341. **Tame a wolf**: a wolf follows you at a distance after you kill a skeleton -> bones; a pet, a guard dog.
342. **Breed fast horses**: the courier's horse is slow and the mail late -> golden carrots; couriers and cavalry.
343. **Breed every wool colour**: the weaver's want wall shows a colour no sheep has -> dyes, banners.
344. **Breed a rare pet trait**: a pet's offspring shows a new marking -> unique companion (`pets/genome.js`).
345. **Raise a hawk**: a nest on a cliff, a fledgling's cry -> a scout bird that circles over mobs.
346. **Tame a snow-cat**: paw prints round your camp at night -> a night companion.
347. **Plant an orchard**: the baker has no fruit for pies -> fruit, bees.
348. **Grow giant pumpkins**: the harvest festival's empty prize table -> prize.
349. **Sow the ancient wheat**: seeds from a sealed granary -> better bread.
350. **Fish at dawn in open water**: mist on the lake, fish rising -> treasure, XP.
351. **Fish in the rain**: rain on the river -> bites twice as fast.
352. **Fill the fisher's wall**: item frames on the fisher's wall, some empty -> the fisher's master trade.
353. **Fish up a bottle**: a bottle with paper in it -> a map, a lost person.
354. **Hunt the white stag**: seen at the forest edge at dusk, gone when you near -> its antler for a relic.
355. **Hunt the old boar**: torn fences, rooted fields -> a feast.
356. **Track a wounded beast**: blood drops on snow -> herds safe.
357. **Forage night mushrooms**: glowing caps at the forest edge after dark -> stews, potions.
358. **Pick summer berries**: bushes heavy with fruit, birds at them -> jam, pies.
359. **Smoke a hive**: a wild hive buzzing in an oak -> campfire below; honey.
360. **Plant a town forest**: stumps all round a town -> wood.
361. **Breed bees**: crops flower but bear little -> more honey, better crops.
362. **Bring a lost herd home**: bells heard in the hills -> herds.
363. **Save a stranded whale**: a whale in the shallows, gulls over it -> the Tide Court's favour.
364. **Feed birds in winter**: birds on bare branches by your home -> flocks return in spring.
365. **Guard turtle nests**: eggs on the beach, zombies near at night -> scutes, turtle helmets.
366. **Ride a tamed boar**: a boar sniffing at your ember fungus -> an Ember mount.
367. **Grow kelp farms**: the coastal town eats only fish -> dried kelp.
368. **Stock a fishpond**: the river fished empty -> buckets of fish; fish supply.
369. **Hunt glow crawlers**: the Deep town's lamps are failing -> glow sacs, light.
370. **Cure a sick cow**: a farmer sits by a cow lying down -> milk or a potion; standing.

#### 3.18 Crafting and building
371. **House a homeless family**: a family sleeping under a cart -> population.
372. **Build a bridge**: folk wade a river with goods on their heads -> roads.
373. **Build a monument**: an empty plinth in the square -> standing, pride.
374. **Commission a statue**: the mason shows you a small carving -> monument.
375. **Build a lighthouse**: a wreck on the rocks below a town -> sea trade.
376. **Build a windmill**: the baker grinds by hand -> flour.
377. **Raise a cathedral**: the chapel overflows on feast days -> grace, harmony.
378. **Build a wizard tower**: a child with the light has nowhere to learn -> wizards.
379. **Build your castle**: envoys have nowhere to wait -> your seat.
380. **Wall a city**: raids come every week -> defence.
381. **Build a library**: books stacked on the floor of the scribe's house -> better enchanting books.
382. **Build a school**: children idle in the square -> better trades later.
383. **Build a hospital**: sick folk in every house in a plague -> healing.
384. **Build barracks**: soldiers sleep in barns -> army capacity.
385. **Build a market hall**: stalls flooded in the rain -> trade.
386. **Build a mint**: a mint law with no mint -> coins.
387. **Restore a ruin to its old plan**: at dusk a pale outline of the old walls shows -> the ruin lives again.
388. **Make a masterwork**: sparks and a chime at your strong home bench -> a unique thing with your mark.
389. **Fill a craft order**: 20 lanterns in frames on the want wall -> emeralds, standing.
390. **Craft an envoy's gift**: an envoy at your gate looks at your empty hands -> alliance.

#### 3.19 Mysteries
391. **The tower with no door**: a tall tower, no way in -> enter from a cave below; treasure, lore.
392. **The acrostic book**: a book whose first letters spell a place -> treasure.
393. **The note-block lock**: a tune carved in a wall above a sealed door -> play it on note blocks; it opens.
394. **The mirror room**: a dark room with a reflection of lights in a pool -> place lights where the reflection shows them; vault opens.
395. **The bell order**: graves with numbers by a belfry -> ring the bells in that order; the crypt opens.
396. **The star door**: a carving of stars on a door -> opens on the night the sky matches.
397. **The drowned library**: books under water in a sunk hall -> drain it with sponges; books, a secret.
398. **The painting that moves**: a painting that sways in no wind -> break it; a passage.
399. **The weeping statue**: weeping stone with a dark tear -> give it a flower; its gift.
400. **The keyless chest**: locked, no key near; fish swim round it -> a key in a fish caught nearby.
401. **The silent village**: meals on tables, no one there -> tracks to a cave.
402. **The ghost at midnight**: a pale folk points at a grave -> bury the bones; its treasure.
403. **The two halves**: half a tablet here, half in a city 3 km off -> secret.
404. **The empty sea chart**: a chart to an island where there is sea -> sail out; the island is there.
405. **The clock tower**: hands stopped; an hour carved below -> set them (redstone); a vault.
406. **The maze garden**: a manor's hedge maze -> a chest at its heart.
407. **The banner floor**: a floor of coloured stone and pressure plates -> step only on the house's banner colours.
408. **The noon shadow**: a lone pillar in a field -> at noon its shadow points to a buried chest.
409. **The empty frame**: an item frame over a sealed door, a faint outline of a sword -> place a sword; it opens.
410. **The book of names**: a list of the dead, one name not crossed out -> find them alive.

#### 3.20 Seasons and nights
411. **Blood moon**: a red moon rises -> defend; rarer drops.
412. **Hush night**: all sound stops -> things move silently; stay in or hunt.
413. **Star fall**: streaks in the sky, a glow on a far hill -> star iron.
414. **First snow**: animals shiver in the fields -> barns and hay; winter food.
415. **Thaw**: rivers rise -> save the low fields.
416. **Harvest moon**: a huge orange moon -> crops grow faster.
417. **The grey fog**: grey mist rolls in from the old battlefield -> light the town or it declines.
418. **Midsummer**: the harmony is loudest -> find Lamp sites.
419. **Storm night**: lightning on copper rods -> charged copper, fire risk.
420. **Eclipse**: the sun covered at noon -> the Shuttered Court's envoys come; trade or war.
421. **The long night**: the moon hangs closer -> the evil pushes; hold the towns.
422. **The dead walk**: graves broken open at dawn -> consecrate or fight.
423. **Spring birth**: lambs and foals everywhere -> herds grow.
424. **Autumn migration**: birds stream south -> they point to warm lands.
425. **Aurora**: lights in the north sky -> a holy place lies there.

#### 3.21 The other realms
426. **Barter with the hagglers**: they stare at your gold -> Ember goods.
427. **Free a Wailing child**: a cinder imp cries in a fortress cage -> give it gold; it becomes a haggler ally.
428. **Find Orlhame's forges**: hammering heard in a basalt cliff -> embersteel.
429. **Cross the Void**: drift wings on a void ship's prow -> void cities.
430. **Read the Quiet One's letters**: letters in a void city's study -> the other side of the story; a choice.

### 4. New gameplay systems (unique to our version)

1. **The want wall.** Every living town keeps a wall of item frames by its hall or well. Each frame shows something the town lacks, read straight from the economy's shortages (`villagers/economy.js`: bread, iron, wool, glass, torches), and a frame below it holds the emeralds it pays. Put the item in the frame and the emeralds drop. When the town has enough, the frame empties. Uses item frames, emeralds and a stone wall. Feeds prosperity, standing and growth, and turns the existing economy into hundreds of tasks without one line of text.
2. **Gestures.** Folk talk with their bodies: holding an item up (want), pointing (look there), beckoning a few steps then waiting (follow), shaking the head (no), kneeling (thanks or mourning), turning away (you wronged them), bowing (respect, rank). Uses the existing gaze and calm-body code (`villagers/gaze.js`, `entities.js TURN`). Every task in section 3 starts with one of these, an object or a sound.
3. **Letters and the mail.** Paper and written books are the game's quest log, but in the world: folk hand you letters, mailmen (villagers with a satchel and a horse) carry them between mailboxes (a barrel under your banner at each hall), and your replies carry orders. A letter is a book with a few words and maybe a drawn map; it sits in your chest, not a menu. Feeds the kingdom loop, and lets far towns ask you for help.
4. **The sigil.** Diamonds + gold in a crafting table make a sigil. At the enchanting table you pour XP and power into it (the table's rune lines show how much it holds; no number). In the crafting grid, sigil + written book = a law. The law's authority is the sigil's power, and a town obeys if its standing for you is high enough. Leif's design, exactly as he gave it.
5. **Laws as town enchantments.** A law book on a town hall lectern acts on the town like an enchantment on a sword: curfew (folk home at dusk, fewer night losses), levy (men drill at the barracks), market day (prices fall weekly), tithe (temple grace), sanctuary (no fighting inside), roads (folk build toward your banners), quarantine, mint, tax. The town map shows a faint glint. Laws fade with time and resistance; renew them with a fresh sigil. Obedience gives power back.
6. **Standing you can see.** No reputation bar: folk bow, smile, give gifts, step aside, offer bread; or turn away and lock doors. Titles come as banners hung over your door (knight, lord, protector). Uses the existing gossip.
7. **The harmony.** Holy places sing a far, spatial choir that swells when you face them and fades when you turn away (`audio/far.js`). Lamp sites sing loudest. Evil places have a counter-tone, a low drone. The harmony is the compass to the endgame.
8. **Lamp shards and the ten beacons.** The Keepers' nine Lamps broke in the Sundering. Their shards lie in sanctums, colossi, god bones, drowned citadels and the Deep. A shard hums when another of its Lamp is near. Nine shards + a beacon core on a beacon pyramid relight a Lamp: a night-long siege as evil comes, then its region is cleansed for good (no blight, no raids born there). When all nine are lit, the tenth beacon rises where the Dawn Heart hung. Uses beacons, gold/emerald/diamond/netherite blocks.
9. **The war table.** A cartography table with a map on it, and banners you place on the map, is the kingdom's control: it shows towns, roads, caravans, armies and threats your scouts saw; a banner placed on a spot is an order (march here, build here, guard here). Leif's "own scouts and maps and Minecraft-vanilla-like features to control huge kingdoms".
10. **Caravans.** Horses or mules with chests, led by a folk, walk the roads between towns carrying what the economy moves. Raiders attack them; you can ride with them, or set their routes with banners. Uses horses, chests, roads.
11. **Scouts.** Give a folk an empty map and a compass and it goes out; days later it returns with a filled map marked with what it saw (camps, ruins, Lamp sites). Sometimes a scout does not return, and its map turns up in a raider camp.
12. **The army at scale.** Levies from towns, soldiers trained at barracks, archers at the butts, cavalry at stables and wizards at towers. Near you they are individuals; far away they are simulated as aggregated units in workers, so the million-wizard army is real numbers. Orders come by horn (rally), banner (go there) and war table.
13. **Wizard towers.** Built by you; a child with the light, or an apprentice, works beside you at an enchanting table until it can enchant alone, then learns spells from Keeper tablets you bring (ward, light, heal, banish). Each tower trains a few at a time; a realm of towers trains many.
14. **Families and generations.** Folk court, marry (a wedding at the chapel), have children, raise them at home and at school; children grow into trades with traits from parents and teachers. A town you invest in for generations grows better folk.
15. **Apprenticeship.** Work at a master's station beside them over three days and you learn a master trade: unique recipes (Keeper glass, gilding, embersteel, lens-grinding).
16. **Crime and justice.** Thefts from store chests, arson, murder, a traitor at the gate. Clues are real things: footprints in snow, a dropped item, a chest with stolen goods. A judgment is a written book on the hall lectern. Justice raises standing; corruption lowers it.
17. **Festivals.** Each town keeps a calendar (harvest, midwinter fires, founding day, lamp night, the dead's night). Festivals bring crowds, shared tasks and gifts, and some protect the town (no raid on midwinter fires if all are lit).
18. **The Deep's living cities.** Below bedrock, evil cities trade, scheme and raid up. You can trade, learn their tongue, spy in taverns, sabotage forges, free slaves, crown rivals, keep a stall. They answer your light by digging up into your towns.
19. **Rumours.** Tavern murmurs and market talk become marks on your map (a skull over a hill, a coin over a cave) when you stand and listen. Some are true, some are traps.
20. **Ghost scenes.** At dusk in the oldest places, pale figures act out a moment of the Sundering: a Keeper hides a shard, a king flees, a gate closes. Watch it to the end to see where something went.
21. **Restoration.** Ruins show their old outline in pale light at dusk; rebuilding to that outline (the same blocks) brings the place back to life and lets folk move in.
22. **Fishing as in Minecraft.** See below.

**Fishing, made the same as Minecraft (Java)** (`src/fishing.js`):
- Wait 5-30 s before a bite, minus 5 s per Lure level. Already in place.
- Rain at open sky makes bites twice as fast, and a bobber with no sky view waits twice as long. To add.
- Before the bite, a fish wake (bubbles and splash particles) runs toward the bobber from a random angle for 1-4 s. To add.
- At the bite the bobber dips with a splash, and you have a 1-2 s window to reel in. Already in place.
- Open water: treasure can only come from a 5x4x5 area of open water. Otherwise a treasure roll becomes fish or junk. To add.
- Fish are 85% of catches: cod 60, salmon 25, pufferfish 13, tropical fish 2. Already in place under our names.
- Junk is 10% and should use the vanilla list: lily pad, damaged leather boots, leather, bone, water bottle, string, damaged fishing rod, bowl, stick, ink sac, tripwire hook, rotten flesh, and bamboo in jungles. To change.
- Treasure is 5%: bow, enchanted book, fishing rod, name tag, nautilus shell, saddle. The saddle is missing. Our tide scale can stay as an extra.
- Each catch gives 1-6 XP. Already in place.
- The rod can hook mobs and items and pull them in. Durability cost is 5 for a mob, 2 for ground and 1 for a catch. To add mobs and items.
- Reeling in too early catches nothing. Already in place.

### 5. Build order (most fun, cheapest, most connected first)

1. **Fishing like Minecraft**: rain and sky timing, the approach wake, the open-water check, vanilla junk and treasure tables, hooking mobs. Small, self-contained, and Leif asked for it directly.
2. **The want wall**: item frames, economy shortages and an emerald payout. It turns the existing economy into hundreds of tasks.
3. **Gestures**: hold up, point, beckon, shake head, kneel, bow. These carry most tasks without text.
4. **Heirlooms for living families**: identity already records maker and owner. Cheap and emotional, and it links ruins to towns.
5. **Lost people in ruins**: knocking, and the cellar survivors that already exist. This links exploration to population.
6. **Torn map quarters** joined at the cartography table: a chain of exploration.
7. **The sigil and the first law**: diamond + gold, empower, bind, place on a lectern. The core of the endgame.
8. **Letters and mailmen**: written books carried on the roads. They carry orders and requests.
9. **The harmony** (`audio/far.js`): it guides you to holy places and beacon sites.
10. **Lamp shards**: nine per Lamp, placed in existing sanctums, colossi and god bones. The long goal.
11. **Tavern rumours that become map marks**: cheap, and it ties towns to places.
12. **Festivals**: a calendar and one shared task each. They bring life to towns.
13. **Teaching scenes that unlock recipes** (copy the still life): turns `teach.js` into a reason to explore.
14. **Caravans with chests on the roads** (the roads already exist): the kingdom's economy made visible.
15. **The Deep's first trading city** (plan3d living sites and their offers): the first window into The Deep.

## World (lore)

A broken world whose story already happened. Between the Hush (the Void) above and the Ember below hung the Dawn Heart; every living thing carries a wick of its light that rises at death (the Round). The Keepers of Lumen drew the Heart down through lenses until it reddened; the Sundering (the Lens War, Keeper against Keeper, with the Bell-Thrones, Sun-Kept and Tide Court) ended when the Quiet One carried the Heart into the Void and became the Hollow Warden. Embers fell and kindled the Ember Realm, the sea rose, and the Greying followed: wicks with nowhere to rise sink as Soul Silt and drain the living (blight, plague pits, burned hamlets, the walking dead). The last Keeper host went below and burned; three of them became the Ashen Triad. Most places are ruins; a hamlet with a ringing bell or a manned castle is rare.

The game never explains any of this. It shows up only in places, objects and short worn inscriptions. All the data lives in `src/lore/` (pure data, no DOM; `test/lore.test.mjs`):

| file | holds |; |---|---|
| `world.js` | cosmology, 9 eras with what remains of each, peoples and factions, relations, catastrophes, Greying signs, places by biome and realm, deep strata as history, survival reasons, `ARC` |; | `magic.js` | light and dark polarity, souls and silt, what the hidden numbers of `src/magic.js` mean (`auraWord`), every UI rune glyph (`RUNES`, `readRunes`), enchantment and brewing origins, forbidden rites, how magic changes places |
| `bosses.js` | Hollow Warden, Ashen Triad, Listener, Elder Sentinels (origin, guards, signs, props, last words), lesser threats, the arc to the Heart, a one-line bestiary |; | `stories.js` | 251 templates over 30 structure kinds (`SIGNS` builder vocabulary, `KINDS` with aliases for structures.js names), `storyFor(kind, rng, ctx)` |
| `fragments.js` | about 540 inscriptions by place, era, people and topic, secret chains (`SECRETS`), name, place and title generators for 11 cultures, `fragmentFor`, `secretFor`, `wear` |; | `saga.js` | Lore v2 (below): the two powers, the nine ages as song, the war, the plague, the fallen kingdoms, the realms as wounds, what the bosses truly are, the Gilded Deep, the Descent, the Pale City, the empires now, the player's role, every system's tie (`SYSTEMS`), per-place lines, letters and murals (`PLACE_LORE`, `MURALS`), the web between places (`CONNECTIONS`), the Gilded Deep secret chain |

### Lore v2: the Saga of the Rekindling (`src/lore/saga.js`)

Shown only as places, murals, worn lines and the way creatures behave. It never contradicts the first layer above; it deepens it.

- **The two powers.** One fire faces two ways. The *Kindle* (good magic, the light of hearth and growth) gathers wherever something is tended and given away. The *Hunger* (evil magic) gathers wherever something is held back from its end: cages, skulls, kept gold, the walking dead. The strongest works bind both (*the Twin Binding*): gold that holds light, embersteel, the Athanor's elixirs, the Triad Star, a true kingdom. The home aura, essence, elixirs and enchanting all measure these two.
- **The ages.** Before Light, when the Unlit beasts lived (their fossils lie in the Ash Vale), then the First Dawn, then the Lamp Age. In the Lamp Age the Aurwrights of *Orlhame, the Gilded Deep*, nearest the sealed Ember, set every Keeper lens in gold. Then came the Long Noon of seven kingdoms, the Reddening, the Sundering (Orlhame forged the obsidian war-gates: the ruined gates), the Taking, the Greying, the Long Dusk, and the Rekindling, which is now.
- **The Ember Realm is a wound.** It is where the floor of the world broke at the Taking. Orlhame fell into it with the burning embers. The regions are lore: the Emberwood (fallen embers grown into warm red fungus), the Glimmerwood (cold teal where the Hush seeps down), the Ash Vale (the sunk dead of the whole world as soul silt), the soot heights of fallen Orlhame stone, and the Basalt Scar.
- **The fallen people (piglin, hoglin and bastion roles).** Gold holds the hagglers' wicks the way it once held the light. Everything else burns their hands, so they give it away for gold (the barter). Gold on you means kin; mining their gold or opening their hoards wakes the memory of the fall as rage. The cinder thanes are the Gold-Thanes' line and only keep. The cinder boars are Orlhame's forge-boars: they love the warm ember fungus and flee the Hush in glimmer fungus, gates and soul anchors. Out of the Ember the silt reaches them and they grey. Bastions are the ruined halls: the Warrens, the Boar Pens (old bellows-yards), the Hoard (a Gold-Thane's throne round a cold forge-heart) and the Gilded Span (built to climb back to the light; its lodestone points home).
- **The Descent (fortress roles).** The last Keeper host built the ember fortresses to gather the fallen cores and make a new sun. Lampwraiths are its lamp-bearers, eaten by their own lamps; the ember core they leave is the heart of every void eye and brewing stand. Charred skeletons are the host itself. Ember wart is the host's silt gardens. Cinder imps are the Wailing: Orlhame's children who fell without gold.
- **The Void Isles are the other wound.** Nothing draws there and nothing dims. Pale shells are Eclipse sentinels kept as shells; a husk is a room folded round nothing, which is why it makes a travel chest. Their bolt lifts you because it lends you a wick that wants to rise. Drift ships carried one pair of the Aerie's drift wings each. The wings are mended with hushwing membrane, the same night they were made to cross. Riftbloom grows toward where the Heart was. Rift gateways are the Eclipse's wayposts.
- **The bosses.** The Hollow Warden is the Hunger in its most innocent form: love that will not let go. The Ashen Triad is the Kindle forced out of the Hunger's matter, still failing; the Triad Star proves giving can be won back. The Rekindler (you) neither sinks nor keeps. Whatever you tend grows; whatever you hoard grows hungry. The hearthfolk come to that light, and the empires (four of the Hunger, plus the Gilded Hoard in the Ember and the Shuttered Court of the Isles: `src/empires/lore.js` `REALM_FACTIONS`) rise against it.
- **For the biomes builder (Emberwood / Glimmerwood layout).** Blocks to use:
  - ground: `ember_turf` (2233, crimson-nylium role), `glimmer_turf` (2234, warped-nylium role);
  - fungi: `ember_fungus` (29200, which boars breed on), `glimmer_fungus` (29201, which boars flee);
  - huge-fungus parts: `giant_fungus_stem` / `giant_fungus_cap`;
  - wart blocks: `ember_wart_block` (2235), `glimmer_wart_block` (2236);
  - hanging growth: `hanging_vines`, `glowberry_vine`;
  - light: `glow_fungus`, `sunshard`.

  The Emberwood is warm red: boars, hagglers, greyed hagglers. The Glimmerwood is cold teal: voidlings only, no boars. The Ash Vale is `ashsoil` with fossils (structures.js). Bastions are not placed in the Basalt Scar in the classic game; the structures do not check biome yet.
- **In the structures.** Every realm plan leads its story lines with the saga's lines for that place, sets a 5 x 5 gilded mural on a wall and places tablets (altar tablets can carry secrets such as the *Gilded Deep* chain, which runs through village, castle, tower, ruined gate and bastion). `CONNECTIONS` links places by clue: castle gold went down to Orlhame, the gates lead to the bridge bastion, fortress cores open the sanctum, the ships came from the Pale City.

### Lore canon: how the dark fantasy holds together (2026-11-29)

Leif: "take inspiration from dark fantasy lore and art out there and implement it in the game" ... "the dark fantasy is more about the art and the feel and ambience and the landscape and visuals too". What we took from the genre and from older art (our own world, never copied names, places or text): the Romantic sublime of a lone figure before vast ruins and crags (Friedrich), cathedrals built for a god no longer present and endless dead horizons (Beksinski), the engraved drama of light against darkness (Dore), the margins of medieval manuscripts, northern barrows whose dead guard what they would not let go, and the genre's way of telling: the story already happened; the world shows it in places, ruins and objects; every text is a fragment written by someone inside the world, ends on an image, and raises more questions than it answers. No exposition, no narrator.

- **The ages.** Before Light, First Dawn, Lamp Age, Long Noon, Reddening, Sundering, Taking, Greying, Long Dusk, and now the Rekindling (`src/lore/world.js`, `saga.js`; `voice.js CANON`).
- **The fall.** The Keepers drew the Dawn Heart down through lenses; the Lens War broke the kingdoms; the Quiet One carried the Heart into the Hush; the floor of the world broke into the Ember; the Greying followed.
- **The powers.** One fire faces two ways: the *Kindle* (good: what is tended and given away) and the *Hunger* (evil: what is held back from its end). The cost of power is always shown, never told: the Thorn Circlet frees more souls and pricks you with hunger; the Eclipse Lens gives night sight and lays shadow on you.
- **The souls.** Every living thing carries a wick of the Heart's light; at death it rises (the Round). Held back, it sinks as soul silt and drains the living. Souls are the luck of loot and making; shadow is what evil places leave on you (README "Power").
- **The factions.** The fallen Keepers and their sanctums, the seven kingdoms of the Long Noon (their castles and colossi), the Gold-Thanes of Orlhame in the Ember, the empires of the Hunger and the Shuttered Court of the Isles, the hearthfolk who come to your light (`src/empires/lore.js`, `src/villagers`).
- **The good and the evil in places.** Belfries, ossuaries, pilgrim graves, shrines and sanctums are kept holy (grace); the black spires, the thorn crown, the shrine of the hollow god and the bones of the fallen god are places of the Hunger (dread rises there, kills free heavier souls, chests come out haunted).
- **The places (relic set pieces, `src/structgen/relics.js`).** Seen from far off, read up close: the **fallen colossus** (a king's statue broken at the chest, chained, its crowned head at its feet), the **god bones** (ribs and skull of something that fell from the sky, half sunk in a hill), the **black spire** (a twisted needle with a bell in its throat), the **lone belfry** (a needle-roofed bell tower with its cemetery of leaning stones), the **candle ossuary** (a half-sunk chapel of skulls and burning candles), the **pilgrim graves** (a road of graves with staffs, offerings and wick-posts), the **hollow god's shrine** (standing stones round an eclipse floor and a faceless chained idol), the **thorn crown** (thorn-trunks curling over a throne with a crowned skeleton), the **crag needles** (sheer stone needles with dark spire-pines on their ledges and a cairn on the tallest: the lonely vantage) and the **chasm bridge** (a rift through the land, its arched bridge broken in the middle). Dead gnarled groves, ash and thorns gather round the cursed ones; dark spire-pines round the crags and chasms. Sited by `structures.js RELIC_SITES` (rare, outside the spawn's clear ground, they win spacing over homesteads and wayside places); about 90 in a 6 x 6 km world.
- **The motifs (blocks 33200-33212, `src/content/relics.js`).** Colossus stone, weeping stone (a carved closed eye with a dark tear), spire stone (black glass, violet seams), ossuary wall (skulls in niches), eclipse stone, dead wood, black thorns, skull candles, offering bowls, pilgrim's staffs, funeral bells (touch one: it tolls and the dead nearby slow and glow), crown stone, chained stone. Every texture follows "Look": clustered tones lit from the top-left.
- **The relics (items 33300-33304, effects `src/systems/parity/relics.js`).** Pilgrim's Ash (dread gone, a ward), Thorn Circlet (more souls, a hunger prick per kill), Mourning Bell (the undead slow, weaken and glow), Eclipse Lens (night sight, a little shadow), Saint's Knucklebone (luck while carried). Found in relic caches (`loot.js relic`: ossuaries, the hollow god's shrine, the thorn crown).
- **The voice (`src/lore/voice.js`).** One or two worn lines on weapons, armour, tools, relics and remains (tooltips, stable per item), epitaphs on graves, inscriptions on the relic places' tablets, and whispers that come now and then near a relic place. Sound does the rest: the belfry's bell carries kilometres (`audio/far.js`), ossuaries and belfries sound like shrines, the spires and the thorn crown like evil places (`audio/mood.js structurePlace`).

## Structures (structgen)

Leif: "create a structure generator and dungeon generator system and use it for mine ruins and structures and villages and houses and mansions and castles ... a medieval theme on all of this", "this is a broken world ... most is ruins", "very rare to meet something again ... everything you see should have a purpose. a story."

- **System** (`src/structgen/`): each instance is planned once (seeded by its id and the world seed) into a `Plan`: ordered, layered paint ops with world boxes, indexed by chunk. `plan.emit(sink, box)` runs only the ops touching a query box and clips every write to that box and to the op's own box, so a 16^3 section, a column and a whole build give identical blocks. Ops read only the voxel they write. Layers: 0 terrain (levelling, paths), 1 buildings, 2 overlays (vines, rubble, flooding).
- **Pieces**: `jigsaw.js` piece grammar (connectors, rotation and mirroring, occupancy collision, size/depth/count limits, caps); `dungeon.js` BSP rooms + tree corridors + loop edges, roles by graph distance; `arch.js` levelling with blended margins (terracing), foundations to the ground, gable/steep/hip/flat roofs with rafters on ruins, round/square/octagonal towers with spiral stairs, machicolations, cones and pyramids, curtain walls with walk, parapets, battered plinth, buttresses, string course, slits; `houses.js` one parametric house (storeys, jetty, wall style, roof, chimney, porch, rooms) and role generators; `interior.js` furniture sets per room type; `palette.js` biome x age materials and `Decay`.
- **Kinds**: castle (gothic on a crag by default, see below; single or concentric wards, gatehouse with portcullis and drawbridge over a moat or ditch, keep with bartizans, great hall, throne room, library, chapel, bailey buildings, dungeon cells), settlement / village_ruin, homestead, burned_farmstead, manor, mine (headframe, timbered galleries, shafts, inclines, caverns, cave-ins), dungeon, Keeper tower / hall (and gutted keep, roofless chapel), battlefield, siege_camp, plague_pit.
- **Story**: `story.js` draws each instance's story from `src/lore` (`storyFor`), maps its physical signs to builder flags (breach, burn, plague door nails and grey rings, graves, overgrowth, flood, cave-in, altar) and uses its inscriptions and loot hints; `loreAt`/`lootAt` answer per piece (chest markers carry a room table, `LOOT_ROOM`). Living variants are rare (`LIVING`).
- **Scene elements**: `ELEMENTS` declares footprint, terrain needs, relations and joins per kind; `placeFromScene(element, {terrain, seed})` places a kind chosen by a region planner.
- **Gothic castles** (`gothic.js`, `castle.js`; Leif 2026-11-29: "dark fantasy landscape and castles, sharp towers, green leaves, ... deep colours, dark green", "sharp spire roofs and dark catholic vibe"; art reference above): every dark or occupied castle and ~85% of the rest (not desert or savanna; `site.gothic` forces it) are built gothic. The wards crown a **crag** raised 10-36 over the land round them (sheer striated rock of stone, andesite, gloomrock and tuff, mossy ledges, a talus flare; the ward fill and the wall and tower footings are the same rock), no moat; a narrow **ramp** on pointed arches leaves the outer gate and winds down round the crag face, one block per two, parapets and lanterns, till it meets the ground (`plan.ramp`). Towers take **needle roofs** 4-5x their radius in slate (`roofH`), corner towers rise 9-18 higher with a slim **stair turret** spire on the outer flank, and every roofed tower has four **pinnacles** at its parapet diagonals; the curtain carries a pinnacle every 5 along its outer parapet. The keep gets a steep slate roof, needle bartizans, **flying buttresses** down its long sides (free piers with pinnacles, stepped arms to the wall), a **rose window** high on the gate face and the **great spire** (5 wide, tall pointed windows lit by lanterns, 20-high needle, iron spike and banner) whose tip stands 48-86 over the ward. Out round the crag: 1-3 **watch spires** on lone rock needles and a dark **pine wood** (up to 120 tall spruces in clumps with glades; dead gnarled duskwood and bones round a dark castle). The estate's buildings take slate roofs, its chapel always has its belfry, with a needle; the settlement ring nearly always keeps a graveyard. Palette: dusk stone (70%) or grey, slate, warm yellow/orange glass where it is lived in (black glass in ruins). Ruined ones lose needle tips (`broken`). Tests: `test/structgen-gothic.test.mjs`. Mist in the valleys below comes from the global height fog (sky.js `hfog`, morning mist in low ground); there is no local fog volume per site yet.
- **Magical architecture** (`arcane.js`, blocks 33400-33416 in `src/content/arcane.js`; Leif 2026-11-29: "fences and walls and bridges like this; flying castles; magical structures", art reference 07). Blocks: stone balustrade (connects like a wall: turned balusters on a run, a capped post at ends, corners and tees), balustrade post (ball finial), flagstone, flagstone path, slab and stairs, spiked merlon, crowned finial, rune stone (light 9), soul brazier (light 15), hanging roots, aether stone, falling mist, gothic tracery. Places: **sky_castle** (a floating island, an inverted rock cone with hanging roots, runes under it and a waterfall into mist, carrying a spired castle or chapel on a balustraded flagstone terrace; satellite islands on bridges of levitating slabs; a spiral of levitating slabs down to the land; ~3 in 12 x 12 km), **crag_stair** (the pilgrim stair: a broad flagstone stair between balustrades up a sheer crag, landings with soul braziers, a balustraded brink, a gothic curtain wall with a pointed-arch gate under a crowned finial, a chapel spire), **gothic_gate** (a long march wall with spiked merlons, buttress pinnacles and an arched gate on a balustraded road), **levitating_rings**, **arcane_obelisk** (orbiting stones), **arcane_portal** (a ruined pointed arch with floating shards). The older builders use the stone too: gothic castle ramps are flagstone between balustrades with crowned finials on the piers, gothic gatehouses have a pointed-arch passage, spikes and a crowned finial, royal and stone bridges have flag decks and balustrades, royal parks are flagstone walks inside a balustrade, the relic chasm bridge is balustraded. All of it reaches the far 1:1 structure path (`src/lod/structures.js siteSections`, checked per kind). Tests: `test/arcane.test.mjs`.
- **Spacing**: surface sites keep `foot1 + foot2 + SPACING` (40) apart, earlier kinds in `SURFACE` order win, comparing raw candidates only (deterministic, no scene queries); underground kinds are free. `FOOT` holds each kind's true footprint (tested: no build writes beyond it). 16 x 16 km, seed 1234: 2 castles, 9 villages (2 living), 41 homesteads, 1 manor, 31 mines, 69 dungeons; nearest surface finds at least 83 m apart, median ~620 m.
- **Underground** (`below.js`): cellars under houses (trapdoor and ladder), crypts under chapels, catacombs, cisterns under wells, refuges dug in the war, manor crypts, Keeper tower vaults, castle dungeon levels and sally ports. Multi-level complexes reuse the dungeon generator per level, joined by spiral stairwells; tunnels break into natural caves when the terrain offers `chamberNear`. Every way down is flood-tested from its surface entrance (`plan.under`).
- **Loot** (`loot.js`): classic-style tables, several pools each with roll ranges, weights, empty rolls, count ranges and conditions (biome group, depth, distance, story). There are about 45 tables. Rooms: house (per biome), bedroom, kitchen, store, cellar, smithy, armoury, barracks, library, cell, crypt, treasury. Places: mine, dungeon, tomb, jungle shrine, shipwreck, ruined gate, bastion, end-city analogues and every legacy kind, with story loot hints as an extra pool. `resolveLoot` picks the chest's room marker, else its kind, else a composition scene element (structgen- or worldgen-built), never a silent generic pool. Measured over 658 chests in 4 worlds: 24 tables in use, 126 distinct items, item entropy 5.7 bits, iron in 19% of chests (it was in nearly all), golden apple 5%, enchanted book 4%, 14% near-empty.
- **Story-first contents** (`contents.js`): about 70-80% of a chest comes from its room's role (smithy, armoury, barracks, kitchen, store, cellar, library, bedroom, house, crypt, cell, treasury, mine, ship, camp, herbalist, traveller, gate) in the site's own terms. The site identity sets the family colour from the heraldry, the metal (by wealth and distance), the wood, the diet (by biome) and the lore names. The story state (intact, abandoned, looted, burned, flooded, haunted) sets condition and quantity: looters take valuables and leave potsherds and paper, fire turns books and food to charcoal, water takes the paper, perishables spoil. Links tie rooms together: one other chest holds the key to the treasury, and a letter names what lies below (crypt, catacombs, refuge, sally port). Written items carry `text`/`title` from the site's lore (minimal, worn). The other 20-30% is classic-table luck with classic weights. Classic analogues (mine, dungeon, tomb, jungle shrine, shipwreck, ruined gate, bastion, void city and ship, citadel) roll their classic tables exactly (`CLASSIC_KINDS`; mine and dungeon from `balance.js` `CLASSIC.loot`).
- **Classic progression** (`classic.js`, `eye.js`, structures.js): every structure from the classic loop has an analogue that teaches the same step:

| classic | ours | teaches | spacing | measured per 100 km² (3 worlds, 8x8 km) |
|---|---|---|---|---|
| ruined portal | ruined gate (standing, leaning, fallen, buried, sunken, overgrown, ledge, giant; Ember Realm on bridges) | the rift gate frame, flint striker, gold | 640 (classic) | 183 (Ember Realm 207) |
| stronghold | Keeper sanctum (library, cells, fountain hub, twelve-frame room with some eyes set) | void eyes, the gate to the Void Isles | classic rings 3/6/10/15/21/28/36/9 at 1280-2816 + 3072 n | 128 per world; thrown eyes lead to the nearest |
| nether fortress / bastion | ember hall and bridge network / bastion | Ember Realm fortress, gold bartering | 256 grid / 432 regions, 60% bastion | 846 / 325 |
| end city | void city, void ship (drift wings) | gliding | isle based | |
| desert / jungle temple | tomb / jungle shrine | traps, temple loot | 512 | 21 / 7 |
| swamp hut / igloo | hermit hut / snow dome | brewing hint / hidden basement | 512 | 26 / 20 |
| ocean monument | drowned citadel | sea guardians, tide gear | 512, deep ocean | 90 |
| woodland mansion | manor (dark forest) | raiders, the manor's mobs | 1280 | 4 |
| ancient city | deep city (under mountains) | hush, quiet movement | 384 | 125 |
| trial chamber | vault | keys, challenge rewards | 544 | 240 |
| trail ruins | trail ruin | brush, suspicious gravel | 544 | 99 |
| pillager outpost | raider camp | raids, the omen | 512 x 20% | 30 |
| shipwreck | shipwreck | sea charts, treasure | 384 | 204 |
| village | settlement / village ruin | trading (living hamlets) | 3800 (not classic, see below) | 1.6 |
| mineshaft | mine | rails, mining | 2400 (not classic) | 9 |
| dungeon | dungeon | spawners | 1500 (not classic) | 33 |

  The complete classic overworld list (nether and end structures are the lore and realms builder's `realm_*.js`):

| classic | ours | status | classic frequency | ours, per 100 km² |
|---|---|---|---|---|
| village (plains, desert, savanna, taiga, snowy) | settlement / village ruin, biome palettes | have (rarer, see below) | 34-chunk spacing | 1.6 |
| pillager outpost | raider camp (empires builder adds outposts) | have | 32 chunks, 20% | 30 |
| woodland mansion | manor (empires builder extends) | have | 80 chunks, dark forest | 4 |
| desert pyramid / jungle temple | tomb / jungle shrine | have | 32 chunks | 21 / 7 |
| swamp hut / igloo | hermit hut / snow dome | have | 32 chunks | 26 / 20 |
| ocean monument | drowned citadel | have | 32 chunks, deep ocean | 90 |
| ocean ruins (cold, warm; big, small) | ocean ruin (`classic.js`) | have (new) | 20 chunks | 289 |
| shipwreck | shipwreck | have | 24 chunks | 187 |
| buried treasure (with maps) | buried treasure; tide charts in wrecks and ruins point to it | have (new) | ~1% of beach chunks | 29 |
| ruined portal | ruined gate (+ Ember Realm bridges) | have (new) | 40 chunks | 185 |
| stronghold | Keeper sanctum on the classic rings, thrown void eyes | have | 128 on 8 rings | 128 per world |
| mineshaft (+ badlands) | mine (headframe or adit; badlands: shallow, dark timber) | have (rarer) | ~0.4% of chunks | 9 |
| dungeon | dungeon | have (rarer) | several per chunk area | 33 |
| ancient city | deep city (under mountains) | have | 24 chunks, deep dark | 125 |
| trial chambers | vault | partial (surface-marked buried vault, no trial spawners) | 34 chunks | 240 |
| trail ruins | trail ruin | have | 34 chunks | 99 |
| desert well | desert well | have (new) | ~1 in 1000 desert chunks | 8 |
| fossils | fossil (bone skeleton, coal) | have (new) | 1 in 64 chunks, desert/swamp | 127 |
| amethyst geodes | crystal caves (worldgen) | worldgen's | | |

  Villages, mines and dungeons keep the rarer spacing of the broken-world premise (classic would be villages every ~544 blocks and dungeons several per square chunk area); this is a decision for the lead.
- **Density layers** (`land.js`, Leif: "castles. huge castles", towns, homes, places to eat on the road): a landmark cell every 640 blocks (90%) and a wayside cell every 112 (95%); spacing between sites is overlap prevention only (`SPACING` 6). Landmarks: castles small / medium / large / huge (huge: concentric, 150-250 across, a keep 8-12 storeys) in fallen, besieged, rebuilding (scaffolds) and held states; settlements hamlet / village / town / city (towns and cities walled, with gatehouses where roads leave, side streets); manors. Wayside: homesteads (30% vacant homes, whole and furnished: bed, hearth, chest, bench, garden; `plan.home`), inns by roads (common room, kitchen, rooms upstairs, stable, sign), waystations (fire ring with a cooking pot, bedroll, lean-to or tent, food chest), wayside shrines (post, niche, cairn or arch; some still tended, a little food), fishing huts on stilts with a jetty, lighthouses on the coast, ruined towers and halls, small keeps, burned farms, plague pits, battlefields, siege camps, desert wells. Measured (seed 5, 4 x 4 km): 788 sites, 49 per km² (the older layers alone about 11 per km²); top-down map in the structures proof renders.
- **Siting for the view** (`land.js`, scene director 2026-11-29; Leif: "castles on commanding heights ... villages in valleys by rivers"): a landmark cell scores all its candidates; a castle takes the most commanding one (prominence over a 50-block ring, water below counts), a town the most sheltered spot near a river; the land tilts the castle/town odds (55/33 on high ground, 30/58 on low) instead of deciding them. Wayside cells on a ridge or knoll (> 7 blocks over a 24-block ring) draw watchtowers, small keeps and shrines. A town within 260 blocks of the origin is a hamlet (it fits outside the spawn's clear ground: the first lights seen from the waystone). Signposts name the nearest place each road points to when a trail leg ends at the next junction (`terrain/compose/roads.js signpostNames`).
- **Town record** (for the villagers' economy): `site.town` = `{ size: hamlet | village | town | city, state: fallen | rebuilding | thriving, buildings: [{ role, box: [x0, y0, z0, x1, y1, z1], door, type?, ward? }], centre, name?, ruler?, culture?, wealth?, population?, hooks? }`; roles are each building type's `role` (params.js `TYPES`), written to match the economy's job patterns: house kinds (cottage, townhouse, longhouse, hut, manor, dwelling), smithy, armoury smithy, temple, chapel, inn, tavern, bakery, butchery, mill, granary, barn, stable, market stall, market hall, shop, weaver, dyer cloth, tannery, carpenter workshop, mason quarry, library scriptorium, guild hall exchange, town hall keep, barracks, watch tower, dock, fish shop, store warehouse, orchard, garden croft, field. Planner flag `site.restore` rebuilds the same town (same buildings in the same places) lived in.
- **The sea** (`sea.js`): the drowned citadel (classic monument layout: legs, flooded ring halls, two elder wings, the penthouse, the core with eight gold blocks, 1-3 sponge rooms of wet tide sponges; elders spawn at `plan.elders`, mobs/realm.js); shipwrecks in every classic variant (upright, on its side, upside down, bow half, stern half, masted or not) with the classic supply, map (a tide chart to buried treasure) and treasure chests. Tide sponge blocks 31700 (dry) / 31701 (wet), `content/medieval.js`: a dry sponge drinks water within taxicab 7 (up to 65 blocks) and turns wet; a wet one dries in a kiln or at once in the Ember Realm.
- **Towns and cities: a 2D plan, then blocks** (`layout2d.js`, `town.js`; Leif: "no straight streets. growing generated, looking like huge villages with central castles", "create a layout system in 2D top down and make every building parametric"). Towns and cities are planned top-down first, as data, then built:
  1. the castle is planned first on the highest ground near the centre; its footprint (a square by size) goes into the plan;
  2. **wards**: warped Voronoi cells round the castle (relaxed seeds, boundaries bent by noise), typed by distance, height and water: castle, market, merchant, patriciate, administration, temple (the highest rise), craftsmen, residential, military, dock, slum (at the rim, outside the wall), farm, park; each ward has a building mix, a density and a wealth (`params.js` `WARDS`);
  3. **main roads**: walkers from the market square before the castle gate out to the entry roads (the burg's route crossings), following the contours and swaying (a lane never runs ruler-straight for more than ~12-16 blocks; a test measures it); **streets** follow the ward boundaries; **alleys** grow round by round into the land left behind the frontage, ending blind or joining another lane;
  4. **squares**: the market before the gate, small squares (well or fountain) where three wards meet; **walls**: the old core's ring along the inner wards, an outer ring round the rest (chance by wealth), gates where the main roads cross, towers along the line, gatehouse towers;
  5. **plots** along every lane, filled from the castle outward (the old town first), civic buildings first in the ward that suits them (cathedral on the temple rise, town hall and market hall on the square, barracks in the garrison, mills on water and fields), then the ward's mix; the building at the front, its yard behind; fields round the rim;
  6. **story hooks** (who rules, a rumour or secret) tied to plots the 3D pass shows: a sealed vault, a cellar into old tunnels, a nailed-shut house, a nameless grave.
  Cities have 90-140 buildings of 40-55 kinds; towns 45-80. `plan.layout` keeps the plan (wards, lanes, walls, plots with type and parameters, fields, hooks, the name and ruler from the culture); `bench/structgen-layout.mjs --cls city --seeds 3,4,5 --voxel` draws the 2D plan and a top-down map of the built town for every settlement. Hamlets and villages keep their own winding-lane growth but build the same parametric types.
- **Parametric buildings** (`params.js`, `buildings.js`): 58 types (hut, cottage, jettied cottage, longhouse, townhouse, merchant house, manor house, workshop house, inn, tavern, bakery, butcher, smithy, armourer, fletcher, tannery, dyer, weaver, carpenter, mason's yard, cooper, potter, brewery, glassblower, jeweller, apothecary, alchemist, herbalist, bathhouse, market hall, guildhall, town hall, chapel, temple, cathedral, monastery, almshouse, library, watchtower, bell tower, barracks, prison, stable, barn, granary, farmhouse, watermill, windmill, warehouse, dock shed, fishmonger, cartographer, well, fountain, graveyard, garden, orchard, ruin). No blueprints: each type is ranges in one table (`TYPES`: frontage, depth, storeys, storey height, roof shapes, wall styles, rooms per storey, workshop items, stations, yard features, tower chance, detail chances, uniqueness, smallest settlement class) and `derive(type, ctx, rng)` maps the settlement's wealth, the ward's wealth, the old core, the biome and the distance from the centre to one parameter set: footprint scale, storeys (rich towns build higher), walls (plank and wattle, timber framing, stone below timber, stone), roof covering (thatch, shingle, slate or tile, flat in the desert), glazing or open shutters, window rhythm, chimneys (one or both gables), jetty, porch, balcony, dormers, sign and awning in the trade's colour, door canopy or lantern, cellar, a corner tower, garden, colour. The grammar builds massing (block, L with a wing, court of four wings round a cloister, arcaded hall, nave with aisles, transept and west towers, tower, windmill with sails, open ground), the details, the interior (rooms per storey, `workshop` and `bath` rooms in `interior.js`) and the yard (forge under a lean-to, tanning vats, dye pools lined in dyed clay, drying racks, timber, stone and barrel stacks, a brick kiln, archery target, pens, kitchen and herb gardens, graves, a pier to the water, a mill wheel). **Tuning**: `TUNE` (wealth thresholds for storeys, stone, slate, glass, chimneys, dormers, balconies, signs, gardens) and `CLASS` (radius, population, wards, lane widths, alleys, squares, walls, castle, buildings per class) are plain tables (`setTune`); `bench/structgen-gallery.mjs` renders every type, a wealth sweep (`--wealth 0,0.5,1`) or a knob sweep (`--tune stoneAt=0.4,0.6,0.8`) as one labelled contact sheet.
- **Wear and imperfection** (Leif: "lots of things look a little too perfect"): every palette patches walls with coherent repairs of another stone or wood (more on older walls, `AGES.patch`); every parametric building gets weeds at its foundations, a path worn to its door, clutter by its walls (barrels, firewood, a chopping block, crates, tools, a laundry line where people live), gaps in its fences, missing roof tiles on poor houses; town walls step and sag along their tops; field rows have bare patches and weeds. All from `TUNE.wearBase/wearPoor/wearRuin` x wealth x fate, deterministic.
- **Walkable towns**: street surfaces are the land lowered where needed so neighbouring street cells differ by at most one block (cut or banked, 3 blocks of headroom; `plan.laneSurface(x, z)`); paths from doors step at most one block at a time down to the street (2 blocks of headroom). Everything a town builds stays inside its site footprint (`maxR`), so no chunk cuts it off.
- **Main thread**: the chunk workers plan towns as they generate them and post the compact `site.town` record once (`town.js onTownPlan` -> worker.js `{ t: 'town' }` -> world.js -> `structures.js acceptTownRecord`); `Structures.find` attaches it to the site, so the villagers' economy reads `st.town` without planning a town on the main thread. Land is sampled every 4 blocks in the 2D planner (town plans ~70-350 ms in a worker).
- **Realm roads** are no longer drawn by structgen: the plan's trunk layer (plan2d/routes.js `buildTrunk`) holds each realm's capital->member links, and `roadNet` adds where each trunk line crosses a 512 tile (both tiles find the same edge point) as forced edges, so the one road system routes, grades and draws them. The `realm_roads` planner stays (documented, unused by the world).
- **Imported worlds**: no site within `IMPORT_BAND` (48) of an imported map (`gen.importDist`), so nothing lands on the seam.
- **What became of a ruin** (`evil.js`; Leif: "ruins should already be looted ... or an evil overlord or monster has taken it over"): castle states are now held 27 / rebuilding 20 / besieged 15 / occupied 16 / fallen 22 (small castles held 35 / rebuilding 26 / occupied 14 / fallen 25; a fallen realm's castles are often occupied). Every fallen castle, manor, village ruin, tower, hall and trail ruin gets `story.ruin`: **looted** (the only fate within ~900 of spawn; smashed chests with the `plundered` table, junk and ash, and every chest of the place keeps ~30% of its contents, worn and rotten) or **evil** (likelier with distance, up to 60%; occupied castles always): black stone in coherent patches, sable banners, spawner cages through its halls (2 near spawn up to 10 far out), the lieutenant's spawn marker in the keep (`{ t: 'spawn', boss: true, mob: reaver_captain | warlord }`), the `evil_hoard` chests (dark arms and armour with a dark, shadow-tempered essence and a little more bite, elixirs of death, gold; stronger far out). `plan.occupied = { faction, posts, throne, heart, danger }` has the empire plan's shape so the empires' garrisons can man it.
- **Castle estates** (`estate.js`; Leif: "a random castle in the middle of the woods"): every landmark castle is planned with its estate (foot grows by `ESTATE_R`): a glacis cleared of trees (the flora pass reads `Structures.clearDiscs`), the village or town at its foot growing toward the gate (town.js with `castleGiven`), a watermill on the nearest water or a windmill on a rise, the chapel and graveyard, watchtowers and beacon posts on the high points, a training field, the gallows on a knoll, a fishpond, the quarry its stone came from, the woodcutters' camp, a hunting lodge, orchards and gardens, wells, boundary stones, and graded paths from each to the village lanes or the gate. Fallen and occupied castles keep the layout, decayed. Renders: `bench/structgen-layout.mjs --kind castle --size medium --state held --voxel`.
- **Old, not falling** (Leif: "just make it look old"): walls under a roof keep their tops (roofs never float), loose blocks go only from the top band, the top weathers back in coherent steps, collapse happens as holes (breaches) not scatter; weathered places lose at most ~15% of their solid blocks, ruined ~25%; a support validator (tests) keeps unsupported blocks under 1.5%. Contents age with the place (`structures.js aged`): food never spoils (Leif), an old place simply keeps less of it; tools and arms worn, beds rotted to frames or straw, dead plants in pots; lived-in places keep full larders.
- **Mines everywhere the ore is** (`structures.js orePotential`, `mine.js`): a mine cell every 192 blocks (85%) where the ore field is rich (about classic mineshaft frequency); 30-50% working (lit, kept, a smelter where the carts tip). Rails (`mine_track`) along the galleries with carts left on them (`{ t: 'cart', cart: 'mine_cart' | 'chest_cart', ore }` markers for the vehicles system), surface works: open pits with ore in their benches, spoil heaps, tool sheds, lantern posts. `orePotential` is a stand-in until worldgen exposes ore density.
- **Farmland**: towns and cities ring themselves with 1.5x more fields (wheat, carrots, potatoes, beets, pumpkins) and fenced pastures (a haystack, livestock spawn markers `{ t: 'spawn', mob: sheep | cow, passive }`), fallen ones gone to grass with broken fences; villages build windmills, barns, granaries and orchards.
- **Lived in** (Leif: "most things should be high quality ... complete, decorated, cozy"): about 70% of settlements, castles, manors and wayside homes are held or thriving, ~15% rebuilding, ~10% fallen, a few occupied by evil (far out). Every room of a lived-in building gets a patterned rug, a lit oven with food cooking in it (`{ t: 'state', type: 'kiln', slots }`), a pot on the table, the house's hangings, and sometimes a pet (`{ t: 'spawn', mob: cat | dog, pet: true }`); chests hold fresh household goods. Ruins keep the aged contents.
- **Markets, mills, food** (Leif: "food and windmills and markets are a very important part of civilizations"): every village and town has a market of stalls by trade (`buildings.js STALL_GOODS`: produce, bread, meat, fish, cloth, tools, pottery, spices, potions, honey; roles `market stall <goods>` for the economy), more with size, a weigh-house in towns, the market hall in cities; every farming settlement builds a windmill, a bakery and a granary (watermills on water); smokehouses, apiaries, kitchen gardens behind most houses, fields, pastures, cane fields by the water (the paper makers' stock: cane -> `paper_maker` -> library), grain and cane carts.
- **Copper**: rich town buildings roof in copper (bright and waxed where kept, tarnished, weathered, verdigris with age), storm rods on their ridges, copper lamps.
- **Bridges**: main roads cross streams and rivers on bridges (deck a block over the water, piers every 4 blocks, railings; stone in rich towns) with ramps that step one block at a time.
- **Homes in detail**: lived-in beds in the house's colour (the coloured beds of content/parity.js, oriented as the placer does), meals laid on tables (pies, pots, melons, honey), kitchens with herbs drying from the beams and a slab counter; fish weirs (a V of stakes with a basket trap) in the shallows and drying racks on the bank wherever a town meets water; bridges for every lane that crosses a short stretch of water (streets and alleys too, not lakes). A town takes the plan's castle placement (`plan.burgContract`, set by worldgen) when the plan puts a castle in it. The layout sub-layer refuses to run on a page's main thread (workers and tools only; a tool can set `plan.layoutOnMain`).
- **Loot by importance** (Leif: "the huge castle's king's room ... some cobweb in its main chest"): lived-in rooms hold no junk (`structures.js JUNK`); the place's rank (huge/large castle, city) x the room (treasury, throne, royal chambers, library, great hall) adds gold, coin, gems, rare and legendary books (`magic/books.js libraryBooks`), golden apples, keeper tokens and smith-marked fine arms (`grand`); rich rooms get painted urns with valuables in them (`{ t: 'state', type: 'urn', slots }`).
- **Provisions** (the food family, src/stacking.js; Basket 32408, Provision Crate 32409): a kitchen's, a market's or a farm's loose food goes into a basket; cellars, stores and granaries keep provision crates of baskets; the **pantry shelf** (31702, content/medieval.js; opens as a chest, `accepts: 'food'`) stands in kitchens, cellars and stores with the house's provisions (`structures.js pantryLoot`: more and a crate in great houses). Food in baskets and crates never spoils; ruins hold less of it.
- **Alive, not ruined** (Leif: "more alive villages ... so many ruins everywhere"): villages every 448 blocks in most land biomes (90% lived in), story homesteads every 520 (94% lived in, few vacant), wayside homes, inns, towers and halls 95% lived in; ruined gates (1500), trail ruins, ocean ruins, shipwrecks, vaults, the ruin layer and the sad story sites (burned farmsteads, battlefields, siege camps, plague pits) much rarer. Within 3 km of spawn (seeds 7, 21, 4) the surface sites are now 82-86% lived in or complete, 10-14% ruins (about half of them wrecks and ruins at sea), and no land point lies more than ~500 blocks from a lived-in place (worst 346-498, mean 127-148).
- **Luck** (`structures.js setLootLuck`, `luckLayer`): when a chest is first opened, the game's lootLuck({ depth, underground, place, evil, haunted }) (the feature builder's: depth, the underworld, the player's souls, the home's aura) adds on top of the tables: arms and armour gain an essence (power, durability, bite, a deed now and then; less wear), books grow rarer and finer, and a lucky chest gains a rare book. No luck, no change.
- **Castles use their space** (Leif: "all space must be used"): raised wards stand on vaulted undercrofts (pillars every 4, storerooms, ladders down), the dungeon entry under the keep is kept open; a test keeps solid masses under 10% and sealed air under 2% (every room reachable from outside).
- `REALM` lives in a leaf module (`structgen/realm_grid.js`) so the 2D plan and structgen import it without a cycle.
- **The plan's layout sub-layer**: `gen.plan.sub('layout', burg)` returns this layout for a plan burg (`town.js layoutSublayer` over `plan2d burgContract`), registered when the world is made. **Mines** are placed by `gen.oreRichness` (copper, iron, coal: no mine on a seam below 1.05x typical; the workings sit at the seam's best depth).
- **Where the ideas came from** (public write-ups, no code taken): Watabou's Medieval Fantasy City Generator (the city as Voronoi wards round a citadel, ward types deciding density and kind of building, the plaza, walls with gates where roads leave, slums and farms outside the walls); Watabou's village generator (lanes that follow the land, buildings along them); Azgaar's Fantasy Map Generator (burgs with a population that decides their size, cultures that name places and people, routes linking burgs that become a town's entry roads); donjon's generators (tables of rulers, rumours and secrets as story hooks per settlement that the place itself shows).
- **The world plan's interface** (for the worldgen builder's 2D world plan of regions, burgs and routes): a burg hands the settlement layer `{ id, seed, x, z, cls: hamlet | village | town | city, r?, population?, wealth? (0-1), age?, culture?, group? (biome group), entries?: [angle | {x, z}] (route crossings at the rim), river?: [[x, z], [x, z]], castle?: { x, z, r, half?, gate: [x, z] }, walls?: { core, outer } }` plus `{ height(x, z), water(x, z) }`; `layout2d(burg, env)` returns wards, lanes, squares, walls with gates, plots (`{ x0, z0, x1, z1, b: building rect, door, type, role, params, ward, hook? }`), fields and hooks; the 3D emitters (`town.js`, `buildings.js`) consume it. Until the world plan exists, `burgFromSite` builds the burg from a structure site (`site.population`, `site.wealth`, `site.entries`, `site.culture` are read when present).
- **Composition slots** (`index.js` `fillSlot`, `valley.js`): region compositions from worldgen hand structgen slots `{ kind, x, z, y?, id?, facing, span?, approach?, river?, dark? }`; the compose renderer passes `el.slot` through. First composition, the guarded valley: `dark_castle` on the overlook (dark stone, sable banners, taller towers and keep, a switchback approach down the shoulder), `valley_gate` across the mouth (curtain wall slope to slope, gatehouse towers, a breach with its rubble fan, broken portcullis, the last watch, a water gate where the river passes), `village_ruin` with its main lane along the river bank (plank bridges where lanes cross water), `mine_mouth` (a timbered adit in the slope, terrace, spoil down the hill, a level drift to workings that stay under rock). Houses on steep or wet plots stand on stilts with steps down; castles that fell to a siege keep a last stand barricade at the hall door and a collapsed wing on the breached side; some dead villages keep a shrine someone still tends.
- **Old chests** (ids 112-114): `old_chest`, `rotten_chest`, `broken_chest` open like chests; rotten and broken ones fall apart into planks and spill their loot. Ruins place them far more often than whole chests (`chestFor`); they roll their place's table and then weather it (`weather`): stacks lost, food spoiled, tools nearly broken via `stack.dmg`, counts reduced, at most 5 stacks.
- **Discovery curve** (`teach.js`): places teach by showing, no text. Every station a structure places goes through `station()`, which uses the distance from spawn plus a depth bonus (below y 48) to pick it or a humbler substitute. Teaching scenes are small still lifes of a mechanic in use, each with a story reason: a cold kiln with 1-3 ore and coal (state via `stateAt`), a workbench with sticks and planks by a broken pick, a tilled plot with seeds and an old hoe, a kitchen pot, a smoke room, a fletcher's bench, a mason's corner, a loom, a brewing corner, a forge, an arcane table ringed by shelves, a beacon on an old plinth. Four starter farmsteads 150-650 blocks from spawn always show the basics. Scene chests stay small (`SCENE_LOOT`); stations drop themselves when broken.

| station | first appears (blocks) | full odds at | max odds per spot | otherwise |
|---|---|---|---|---|
| crafting table, kiln, composter, barrel, bed | 0 | 0 | 1 | |
| cooking pot / smoke oven / loom | 300 / 400 / 400 | 800 / 900 / 900 | 1 | kiln |
| fletching table, stonecutter, lectern | 500 | 1000 | 1 | crafting table / bookshelf |
| cauldron, grindstone, cartography table | 600 | 1200 | 1 | |
| brewing stand | 900 | 1800 | 0.8 | cauldron |
| blast kiln | 1000 | 2000 | 0.8 | kiln |
| smithing table | 1200 | 2500 | 0.7 | crafting table |
| anvil | 1500 | 3500 | 0.5 (x host bonus, at most 0.75) | grindstone |
| arcane (enchanting) table | 1800 | 4000 | 0.35 (same cap) | lectern |
| beacon | 5000 | 10000 | 0.15 | |

  Sampled over 6 worlds (test): first crafting table and kiln 182-248 blocks from spawn, first enchanting table 1874-3178, first anvil 1912-4748 (none within 6 km in one world).
- **Realms** (`realm_index.js`, `realm_bastion.js`, `realm_fortress.js`): Ember Realm plans registered into `PLANNERS`. The four bastion kinds, the ember fortress and fossils are built by the same section-exact plan system; structures.js emits structgen plans in dim 1 for these kinds and reads their chest, lore and cage markers. Chests roll the classic tables exactly (marker tables win over the legacy kind table). Residents (bands, boars, thanes, the fortress watch) are set down once when you first come near (mobs/realm_folk.js). Tested in `test/saga.test.mjs`.
- **Blocks** (`content/medieval.js`, ids 227-252, tentative): iron bars, chain, chandelier, four banners (x/z), slate and clay roof tiles with stairs, wattle and daub, weapon rack, charred planks, bone pile, altar stone.

## Villagers (src/villagers)

Leif: "villagers can come to move into your house / town and build their own houses and trade with you. The villager system needs to be upgraded. Villagers in our version are a lot more autonomous than in normal Minecraft."

The classic folk (trades from stations, five tiers, restock, gossip, beds and breeding, the bellward, the cure, the wayfarer) stay in `src/mobs/folk.js`. `src/villagers/` wraps `AI.folk` with an autonomous layer and adds one system, `villagers` (DOM-free; the multiplayer server runs it):
- **Needs and schedule** (`needs.js`): six needs drift with what a folk does; every 20 ticks it scores sleep, shelter, eat, work at its station, farm, chop, mine, build, haul, cook, repair, light, socialise, trade with other folk, flee or (guards) defend, and keeps its current action unless another clearly wins. Children and the simple folk do no chores.
- **Survivors** (`settle.js`): about one roll a game day for the region you stand in; a survivor walks to the best place it knows (your home, a settlement), moves into a free bed in your house (your own is reserved), or settles near. Three settlers raise a hearth bell beside your home (outside the radius kept around your builds), dig a well and lay fields. Nothing is written on screen: a warm burst means it stays, a grey one that it leaves.
- **Building** (`build.js`): a house spec from `structgen/houses.js` in the local biome's palette, a well from `structgen/castle.js`. The plan is rasterised a column at a time inside the tick budget, then built one step at a time from the settlement's stock (wood, stone, and craft for glass, lamps and beds, made from one of each); every house gets a bed, so breeding and newcomers follow. Scaffold posts climb with the walls and come down with the roof. A finished house gets a path to the plaza; the town plans another house when folk sleep without a bed or when it thrives.
- **Never the player's blocks** (`claims.js`): `world.modified` minus the voxels the folk wrote themselves is the player's. Builds skip such a voxel, felling and quarrying take only unedited ones, sites keep 10 blocks from player builds unless you set down a hearth bell (an invitation, radius 32). Breaking or placing a block by hand makes it yours again.
- **Store chests** (`store.js`): what the folk own is real stacks in their store chests (planks, cobblestone, the crops by kind, bread and pot meals), plus a small abstract remainder (a split log, a loaf not yet baked). A sync every 40 ticks folds both ways: what they spent or earned goes into or out of the chests, what you take out or put in shows in their ledger. Store chests are only ones the folk placed or ones inside a house they built; your chests anywhere else are never touched.
- **Cooking** (`store.js` tendPot): at the hamlet's cooking pot (set on the camp fire when the hamlet is founded) or a pot in their houses, a cook fills a `POT_RECIPES` recipe from the store, waters and stirs it, keeps bowls in the bowl slot and carries the served bowls to the store; the pot cooks by the kitchen's own rules (`src/kitchen/pot.js`). Without a pot, three crops make a loaf at a hearth.
- **Camp**: the first survivor who settles near your home lights a campfire, sets a store chest beside it and lays a bedroll (a brown carpet) around the fire; each newcomer gets one. Bedrolls count as homeless for planning and are taken up as soon as a real bed is free.
- **Roads**: a founded hamlet lays a trodden path toward your home (ending three blocks short of your builds) and to every settlement within 240 blocks, a few cells at a time where the land is loaded, only on natural grass or dirt.
- **Trade** (`trade.js`): the classic numbers (`src/balance.js` CLASSIC.trades, trades.js prices and uses) are the baseline; an ordinary settlement adds nothing. Above prosperity 0.6 a thriving place adds up to 3 reputation points (never a dearer price) and one extra use per offer at restock above 0.8. The well-liked get small gifts of what the folk make.
- **Far away and offline** (`sim.js`): a settlement more than 96 blocks off runs coarse hours; builders pay for steps that go in on the next visit (24 a tick). The villagers save stores `savedAt`; on load the real time the game was closed (20 ticks a second) is added as coarse hours for every settlement. Catch-up is capped at 72 hours either way.
- **Walking**: folk walk on the shared mob navigation (`SERVICES.nav.navigate`, src/systems/parity/ai/nav.js: smoothed paths, corner look-ahead, stuck recovery, a shared search budget) with a folk profile that opens doors, and close each door once they are clear of the doorway; `path.js` steers only where that service is absent (bare test worlds).
- **Calm bodies** (Leif 2026-11-29: "NPCs spin around and jump constantly"): every mob's body turns toward the heading its AI sets at a bounded rate (`TURN` in src/entities.js: calm 0.16 rad a tick, fighting 0.45; a change under 2 degrees is ignored), so a flipping heading never spins it; a wall bump jumps only at a real one-block rise with room above (no hopping at fences, walls or a neighbour's push); nav.js jumps only where the next node's floor (`floorTop`: slabs, path blocks, carpets) is more than the 0.6 step-up above the feet, plans from the right node on a slab, waits at a door instead of counting it as stuck, and recovers from stuck with one held sidestep then a pause (never a new heading every tick). Strolls end in a rest (brain.js `BRAIN.dwell`), an unreachable spot is cut to the end of the partial path, herd animals stroll inside the herd, and the plain wander stops at a wall. Chores on a block above (build, repair, light, chop, mine, farm) are reached from below within 5; a walk that stays stuck re-thinks. Measured in a generated village (test/npc-motion.mjs, `node test/npc-motion.mjs` prints it): folk 45-90 deg/s with 180-degree snaps and 35-45 jumps a minute before, 9-19 deg/s, 9 degrees at most a tick and about one jump a minute after.
- **The glance** (`gaze.js`, Leif 2026-11-29: "They can discreetly look at me because I'm unusual and weird"): folk keep doing what they do; a passer-by they can see (or hear within 3) gets, after a beat (0.4-1.3 s), a head-only glance within 0.6 rad for 0.7-1.6 s, a second look one time in three, then nothing for 13-28 s; a close first glance comes with a short pause and a half step back, and now and then a hushed murmur to a neighbour (`folk` event `whisper`, audio/folk.js `whisper`). The body turns to the player only to greet someone who stood beside them for 0.6 s, or to trade. Animals glance a quarter of the time instead of staring.
- **Town soundscape**: `g.villagers.activity(x, z, r)` returns, for each town near a point: its phase (morning, work, market or market day, evening, night, festival), counts by role and by building, crowd positions (cells of three or more folk), festival, famine and hunger, mills and animals; events: 'folk' with 'haggle', 'cook', 'eat', 'festival', 'mill', 'caravan', 'caravanIn'.
- **Survivors in an alive world**: the arc's light rests at 0.7 (the world starts alive): survivors are a modest trickle (60% of the old roll) and only light above that resting level adds a few (at most +0.1).
- **Budget**: one meter per tick for the folk's thinking and the settlements' upkeep (`BUDGET_MS` 0.25): over it, folk keep walking on their last decision and chores wait a tick; path searches (heap A*, 200 expansions, one search a tick) stop at 40% of it. Test: 30 folk in a working hamlet, 0.24-0.36 ms a tick mean in node on FakeWorld.

- **Dormant villages and waking** (`revive.js`): see the feature table. Each look (every 200 ticks while a player is near) moves the stage at most one step, so waking is seen to happen; losing a need lets it slip back one. A ruin with nobody hiding stirs at most until a survivor arrives; a stirring ruin draws survivors, a still one does not.
- **Realm** (`realm.js`): a player's realm is their home and every settlement they woke, founded or trade with (`vx.realm[playerKey]`). `tickRealms` sums each realm's strength every minute; it goes to the arc as light once a day and adds to each member's resistance to the shadow.
- **World arc** (`arc.js` adapter over `game.arc`, src/world/arc.js): a village woken to trading, a hamlet founded and a daughter hamlet are `arc.event('revived')` (once each; `arc.revived[siteId]` is set so the empires' own revive loop stands down: `g.villagers.ownsRevival`, and src/empires `wake()` delegates to `g.villagers.wake`); settling and trading the arc counts from the `'folk','settled'` and `'trade'` events, which the villagers emit; the realm's daily strength nudges `arc.light` (at most +0.01 a day). `arc.shadowAt(x, z)` drives decline and raids, `arc.gates().wake` gates waking, and `arc.light` raises the survivor odds (up to +0.25). Other systems bring people in through `spawnSurvivorAt(g, at, { sid, seed, hidden })` (also `g.villagers.spawnSurvivor`) and `wakeVillage(g, site, bell, n)` (`g.villagers.wake`).

Left to do: a first house plan still costs one 2-15 ms tick (houseSpec and palette; the rasterising is spread); far-away hours do not move items in chests until the next visit (the ledger catches them up then); bedrolls are carpets until a bedroll block exists.

## World arc and empires (src/world/arc.js, src/empires, structgen/empire*.js)

Leif: "we're fighting actively building empires who are gathering armies and preparing attacks and using evil forces and insane amounts of evil magic"; "The world progresses with the player/players. In the beginning it's mostly still and dead everywhere. Then forces start rising. You as the player revive colonies and trade and kick them into life. And also evil starts to spread. Works in multiplayer too."

- **The arc** (`src/world/arc.js`, one per world, saved, authoritative on the MP server, every player contributes): `stir` = milestones (home 0.06, iron 0.1, enchanting 0.08, Ember realm 0.18, Void 0.12, great boss 0.25, a woken hamlet 0.04) + 0.01 per day (at most 0.2). Gates: seats wake at 0.15; raids at 0.2 with a home and iron; campaigns after the Ember realm (0.45); full war after the great boss (0.75). Measured playthrough: day 1 0.01 (still), home day 2 0.08, iron day 4 0.2 (raids open), Ember + enchanting day 8 0.5, boss day 14 0.93. Leif (later, leading): "I don't want this many ruins; I want complete, cozy, lived-in structures and sprawling civilizations with life": the world starts alive, `light` at 0.7 (LIGHT_BASE) and drifting back to it, raised by settled survivors, trades, woken villages, cleansed land, raids beaten; dormant or fallen places are a minority (DORMANT_SHARE 0.12, mostly in shadowed and war regions and far out); `shadow` grows while seats stand awake, from raids nobody stopped and corruption, and falls with cleansing, outposts destroyed and seats fallen. `shadow` starts at 0.05 and is regional: each awake seat casts a front (120 blocks, +3/h x (0.4 + shadow), at most 700: the seat's own region, never the heartland) that withers the land round players inside it a little each hour and dims the sky (`shadowAt`); cleansing and beaten outposts push it back. Read it as `game.arc` (light, shadow, gates(), shadowAt(x, z)).
- **Dormant villages wake** (the few there are) when a player brings what they lack: a hearth bell, a bed, 3 lights, 4 crops or farmland, and no blight within 10 of the centre (`villageNeeds`, `lacks`); three folk arrive and the place becomes a settlement (villagers' `newSettlement`).
- **Seats** (`structgen/empire.js`, `empire_rooms.js`): one levelled ground (r 40-58), a main block (great hall + throne room; war room + forbidden library above), two wings and a rear wing round an inner court with the summoning circle (the heart: an altar, a cage, soul fires, skulls, flasks of the Elixir of Death), corner towers with cones and black banners, a spire and rose window for a cathedral, curtain walls and square towers for a citadel; cells below the great hall (ladder, flood-tested); a withered garden (dead duskwood, withered beds, bone urns, banner posts down the drive). Stones per power: gloomrock, bone, basalt, duskstone. Plan median 5 ms, sections 0.22 ms on average; 60-117k blocks. Unique: names, rulers and relics drawn per seat, the four powers on a Latin square of cells (no two neighbouring cells hold the same power). 16 x 16 km worlds hold about six seats, nearest 3.6-7.2 km from spawn; outposts nearest about 3 km.
- **Empires** (`src/empires/sim.js`, once per in-game hour, abstract): income (+ per outpost, x (1 + shadow), x morale), recruits (cap 8 + 4/day, x2 in campaigns), notice (home worth from its place field good and power, hamlets by folk; 5 km reach), camps every 36 h a 420-640 step toward the target (never within 600 of spawn or 140 of a home), patrols every 8 h from each camp, then a raid: march (500 blocks/h), omen 10 h, wait 24 h, then spoil if nobody came (corrupted patch and banners), rest 72 h. Threat = target danger (spawns.js dangerAt) + days awake/30 + players' power/2 + shadow/2; no raid while it is under 0.4 (a weak new player at spawn), omen levels 1-5 from it. Measured: a home at spawn with iron sees the first raid on day 8.8; 8 empires cost 2.5 ms per simulated day.
- **Tick budget** (Leif's M1 showed 12.1 ms per tick from empires): every periodic job has its own tick offset (`SCHEDULE`: observe, strategic, omens, garrisons, patrols, hero gifts, pending spoils, revival, raid bar, slow; at most one per tick), the strategic hour steps one in-game hour per call (a long absence catches up over seconds, at most 72 h), and discovery, seat planning, heart checks and camp building run in idle time (`game.idle`) or, without it (MP server, tests), as one slow job every 20 ticks. Measured (test/empires.slow.mjs, 7 sites, a raid, 12 days tick by tick): mean 0.0024 ms per tick, p99.9 0.10 ms; `EMPIRES.perf` keeps the worst per job.
- **Live, near players only** (`src/empires/index.js`): seats and outposts found from the world plan around players (queued, planned in idle slices, never a burst); garrisons spawn at the rooms' posts while a player is within ~100 (seat up to 14 incl. the ruler warlord and gloom magi; outpost 5 with a reaver captain whose death gives the omen as classic); the heart broken (the court cage, an outpost's standard) sets the empire back; heart and ruler both gone and it falls. Raids spawn their waves 28-44 blocks from the target when a player is there; killing them wins: hero, Elixirs of Dawn and Life, banners down, empire morale and resources cut. Gloom magi curse (weakness, slowness, darkness, blindness), summon wisps or the risen dead, and cast a withering field that corrupts the ground. Peaceful or doMobSpawning off: nothing spawns and no raid starts; mobGriefing off: no banners, no corruption.
- **Cleansing** (`src/empires/corrupt.js`): withered grass, blighted soil, withered shrubs and bone piles are the corruption (the field reads them as decay and dark); bone meal (r 1), an Elixir of Life (r 3) or of Dawn (r 4) used on them turns them back; corruption never touches a voxel a player edited.
- Tests: `test/empires.test.mjs` (17: seat size, rooms, decoration, dark field, uniqueness, perf, cells reachable, outposts, strategy over days, gates, classic raid numbers, setbacks and fall, sim perf and save/load determinism, the arc playthrough, revival, corruption and cleansing, a live raid won with rewards, rules toggles, MP aggregation, garrison and fall); helper `test/empires-world.mjs`; the timing checks (seat plan, sections, sim per day) are in `test/empires.slow.mjs` (npm run test:slow).

Left to do: the Hoard does not yet strip gold (it would touch player builds); the black banner and the soul anchor could carry their own dark emanation (aura builder); villagers could read `game.arc.light` for more survivors and repopulating ruins on their own; an empire's own structures do not grow (only camps are raised); Leif's next words on how much war he wants.

## World plan (src/plan2d): one 2D plan, rendered in 3D

Design (2026-11-27; Leif: "not just for regions but also for cities and details and roads and how everything
connects, and then we map that to the 3D auto generation system later"). Inspired by fantasy-atlas generators
(states, provinces, cultures, religions, burgs by habitability, route networks, markers with legends); ideas
only, no code taken.

- **One plan, deterministic per seed, lazy per tile.** `gen.plan` (a `WorldPlan`) holds layers; each layer
  builds one tile on first use and caches it. Nothing is planned that no one asked for.
- **Elements** are the unit: `{ id, layer, type, geom, bbox, params, story, links }`. geom is a point, circle,
  polyline or polygon in world x/z; params are typed per type; story holds lore refs (culture, era, events);
  links are ids of the elements it belongs to or tells about (a battlefield links the burg that fell).
- **Layers** (bottom up; a layer may read the ones below):
  terrain (the 2D noise of worldgen: height, rivers, lakes), atlas (states = realms, cultures, religions,
  ruling powers, history, legends; tile 2560), burgs (settlements with population, wealth, culture, rank;
  inside each footprint the settlement layout sub-layer of structgen), pois (ruins, shrines, battlefields,
  waystations, mines, camps, scenes, natural landmarks, the guarded valley), routes (roads, trails, bridges,
  fords, sea routes; tile 512), and links between them.
- **3D is a consumer.** Worldgen sections, compose scenes, structgen emitters and the detail layer ask the
  plan what is at (x, z) (`gen.plan.query(layer, box)`, `gen.plan.at(x, z)`, `gen.atlas(x, z)`) and build it.
  The detail layer's roads already come from the plan's routes layer.
- **Sub-layers** plug in per element: `plan.sublayer('layout', fn)` gives every burg its lanes, wards and
  plots (owned by structgen), drawn in the same 2D coordinates.
- **Review:** `node bench/planmap.mjs --x X --z Z --size S` renders any area to a PNG (terrain shading,
  rivers, state borders, routes by type, burgs, POIs, labels).
- **API (v1, 2026-11-27).** `gen.atlas(x, z)` -> `{ sea, province {id, name, rank}, state {id, name, fate, power,
  powerName, ruler, banner, capital}, culture {key, name, lore, style {group, stone, wood, roof}, colour, banner},
  landCulture, faith {name, power, rite}, history [{id, era, kind, text, at, links}], legends [{id, kind, text, x, z,
  links}], fragmentCtx {people, era, topic} }` (fragmentCtx goes straight into src/lore fragmentFor / storyFor;
  style into structgen makePalette). Layers: `atlas` and `burgs` (tile 2560 = one structgen realm), `water`
  (lakes), `pois` and `routes` (tile 512; route params: kind road|trail, segs way|bridge|ford, w, theme),
  `trunk` (realm roads, highways, sea routes), `valley`. `burgContract(plan, burg)` fills structgen's
  layout2d burg contract (class, population, wealth, culture, entries where routes cross the edge).
- **Imported worlds** (src/plan2d/imported.js has the contract): the importer hands `gen.setImported({ has(dim, cx, cz),
  surface(x, z) -> {h, top, water, biome, built}, bounds })`, a synchronous 2D summary of the imported surface.
  A 48-block band blends height, water (flat levels held apart by a sandbar, bank or shore), biome and surface
  block (dithered), sinks the cave roof and closes it, keeps trees out; imported chunks are fixed regions in the
  plan (`imported` layer: areas and edge gates) that routes go round and join at the gates. Structures keep out
  of the band with `gen.importDist(x, z)` (plan burgs / pois carry `importBand`).
- **Still in 3D, to move next:** scene placement (compose/planner), the valley shape, structure sites (structures.js
  cells; the plan reads them, same spacing). Rivers are still the noise network (rendered from the terrain).

## The underworld (src/plan3d)

Leif 2026-11-27: "underground we should have huge structures and cities too ... linked together through underground paths, and it continues with depth and goes insanely deep with huge variety. Food also underground. Evil forces living."

- **Plan** (`plan3d/index.js`): cells of 256 x 128 x 256 blocks, one node per cell: a site, or a small carved junction. Each site stays inside its cell's vertical slab, so sites never overlap. Deterministic from the seed and lazy: nodes, edges and plans are built on first use and cached (LRU).
- **Depth bands** (`plan3d/bands.js`, depth below the local surface): shallow 0-200 (villages of survivors, old mine works, catacombs, monster nests, lake docks, prisons), deep 200-800 (Aurwright holds, lost cities, labyrinths, temples to the Hunger, quarries, lava forges, chasm bridges, dark fortresses, broods, lich tombs), abyss 800-1600 (Orlhame's gilded lost cities, Ember roots, the Hush deep, pillared halls). Below 1600 there is a new stratum every 500 blocks: a rotated pool of 5 kinds, a stone family and a twist (flooded, lava-lit, crystal, roots, bone, gilded, silent, vast). Neighbouring strata never repeat, and sites grow larger with depth. Danger (matching spawns.js dangerAt) and the loot tier rise with depth.
- **Sites** (`plan3d/sites.js`): one parametric planner per kind on a structgen Plan, using `plan3d/kit.js`. Each site sits in a rock mantle that seals it from caves, aquifers and lava. Each has gate passages on four sides that become causeways or bridges over lakes, pits and chasms. Lights appear only where folk live. Chests, cages and tablets are plan markers. Mazes use a seeded recursive backtracker with loops and come in four themes (catacomb, stone, crystal, flooded), with two levels deeper down and a hoard at the heart.
- **Routes** (`plan3d/routes.js`): x/z links between neighbours (bond 0.8), down links (0.5), a well-head stair shaft from the highest node of each column, links into the nearest natural chamber, and a dig-through into a nearby mine's deepest gallery. Route styles are tunnel (timber props in the shallow band), road (paved and lit, between inhabited sites), rail, flooded (a wading channel that only runs where it is level and held), carved, spiral shaft (real stairs) and switchback stairway. Where a route crosses open air it is decked as a bridge, and fluids touching it are sealed.
- **Living** (`plan3d/living.js`): sites with a `plan.town` record (villages, holds, docks, forges) are peopled by the villagers' town life and economy. `belowOffers` gives their trades: food from below (lichen bread, cave fish, glow lichen) for goods from above (torches, iron, wool). Every other site (garrisons, nests, tombs, ruins) gets its residents placed once per world (`meta.underDone`), including the deep creatures (burrower, glow crawler, deep stalker) and named elites (`elite:<kind>`). Cages in underworld sites spawn the mobs their planner marked (`underCageMob`, asked first by main.js tickCages). Evil sites keep garrisons (`plan.garrison`). A dark fortress within 220 blocks below the player sends a raid up at night. Chests (`underLootAt`) and tablets (`underLoreAt`) are answered by structures.js resolveLoot and loreAt.
- **Sound hooks**: each site keeps `plan.sounds` emitters (village, hall, forge, water, drip, echo, chant, chains, drums, tomb, silence, skitter, lava, wind). The system sets `g.underAmbience = { kind, tag, size, depth, lit }` every 2 s, and `ambienceAt(gen, x, y, z)` gives the same answer for any point.
- **Blocks** 32600-32614 and **items** 32700-32703 (`content/underworld.js`): glow lichen (drops lichen tufts; 3 tufts make lichen bread, the bread role), hold stone, bricks, pillar and gilded trim, deep lantern, hunger stone and altar, brood resin and sac, maze stone, bone bricks, ember root, hush bricks, fungus bed, cave fish (smelts to cooked cave fish; cod numbers).
- **Emission**: `underSection(gen, d, base, ox, oy, oz)` runs after the caves in `_slice`, `generateColumn` and `_deepSection`, behind `TP.underworld`. A section asks only for nodes within 200 blocks and the column's surface links, with a quick reject above the highest build. Cost measured at the spawn ring (3x3 columns, 147 sections): 1.4 ms per section on average including first-time plan building. A site plan takes about 7 ms.
- **Proof**: `node bench/underworld.mjs maps|cutaway <kind|all>|voxel <kind>` writes per-layer maps, a vertical depth slice to 3000 below, and iso cutaways of real generated sites. The tests cover determinism, section cuts matching one build, no floating blocks for every kind in rock with a cave through it, walkable routes bridged over caves, reachability from surface entrances, variety per band, and a real-world walk from a well-head down to a site's gate (slow).
- **Placement:** a site that would cut a colossal cavern, a big chamber's heart or an old under-place tries up to five other spots in its cell, a little smaller each time. About 70-83% of deep cells hold a site.
- **Still to do:** the sound builder still needs to read `g.underAmbience`, and the GEN_VERSION bump is held (lead: not for now).
- **Floor:** the underworld ends at the bedrock floor of the world (y -1025, no nodes below cell gy -8); the Deep is below it (see The Deep).

## The Deep (src/deep)

Leif 2026-11-29, verbatim: "I want some structure that goes so far underground from some places. Like a random church or castle leading to an underground city and systems hundreds of levels underground, an infinite maze, and an entire evil city and thriving evil civilization of trade and so many different rooms, and it connects together in underground tunnels to others, and entire networks, and impossible to explore everything. So huge it's incomprehensible. So deep underground it goes below ordinary bedrock, thousands and thousands of blocks underground."

- **The floor of the world**: ordinary bedrock at y -1025 .. -1032 (ragged on top, solid from -1029 down). The underworld above it (plan3d, caves, strata) ends there: plan3d has no nodes below cell gy -8. Below it is the Deep, generated per 16^3 section from the seed (`deepSection`, worker-side, lazy: nothing is stored until visited), with no lower limit: level k is section cy -66 - k (floor at y -1056 - 16 k), forever.
- **Levels** (`deep/plan.js`, `deep/index.js`): an endless maze on every level, 8-block cells joined by bond percolation above the threshold (one infinite web with dead ends and loops), rooms and corridors, in districts of 64 x 64 blocks x 4 levels with a theme each: halls (pillars, carpets), crypts (bone niches, sarcophagi), markets (two stalls a room under wool canopies, cursed lanterns), forges (lava trenches, anvils), temples (hunger altars, soul braziers, obsidian columns), libraries (shelves, reading tables), prisons (iron-barred cells, chains), cisterns (pools between pillars), warrens and barracks. Stair wells (16-block helix) join each level to the next.
- **Cathedral caverns** (256-block cells x 12 levels, 1 in 5): ribbed domes 36-96 high over a checkered floor, twin colonnades with braziers, an altar at the far end. **Abysses** (1024-block cells x 96 levels): wandering chasms 320-960 blocks deep with a lava floor, crossed by railed bridges every 37 blocks on random levels. **Great shafts** (320-block cells x 128 levels): stair shafts 5-11 wide through 30-200 levels, a door on every level.
- **Deep cities** (768-block cells x 32 levels, 55%): a domed cavern (radius 60-120, 56-136 high) with a ring wall and four gates, a grid of towers (floors every 6, lit windows, stepped spires, walkways between towers at every 12th block), lamp posts at the crossings, a market plaza with stalls and soul braziers, and a great shaft in the plaza down to the city below. Names from their own tongue (`cityName`).
- **Networks**: road tunnels (7 wide, paved, stair-stepped, a cursed lantern every 32) join each city to its +x, +z (and sometimes diagonal) neighbours; the great shaft of a city goes down to the city below and a road runs from its foot to that city. With the maze, the stair wells and the great shafts, everything is connected and nothing can be explored to the end.
- **Entrances** (`deep/entrances.js`): rare and unannounced. A ring of worn stone with two posts and a lintel, a few steps from a wayside shrine (12%), outside a castle's walls (40-45%), by a hall, a tower, a manor or a ruin, opens on a narrow spiral stair that winds down through rock, caves and the underworld, through the bedrock, and past every level of the Deep (a door on each) to its foot between y -3200 and -5100. About one per 700 x 700 blocks.
- **Light**: mostly dark. Only the folk below keep light, in their own cursed colours: cursed lanterns (green), blood lanterns, soul braziers, the lava of forges and abysses.
- **The living Deep** (`deep/living.js`, system `deep`): each city is peopled once per world when you first come near (ember hagglers trading in the market, cinder thanes and reavers on guard, cleavers, a hexwright and a gloom magus, the hollowed poor; `e.deep` keeps the hagglers from greying), the halls get folk by district theme (markets trade, barracks guard, temples a cult), and trade caravans (hagglers, a pack ironhorn, guards) walk the road tunnels. Chests below the floor roll the deep tables (`deepLootAt`, tier rising with depth). `g.deepAmbience = { where, level, theme, city }` for the sound builder.
- **In the civilization model** (`src/realm/model.js`): `deepCitySites(gen, box)` gives the cities as settlement rows with `FLAG.evil | FLAG.deep` and their tunnels as road edges; `registerDeepCities(S, R, gen, box)` adds them to a Settlements / Roads pair. The sim owner calls it where the world's model is generated.
- **Blocks** 33500-33506 (`content/deep.js`): dread bricks, dread tiles, dread pillar, cursed lantern, blood lantern, deep rock, gilded dread bricks.
- **Find it in game**: look for the stone ring by shrines and castles. With cheats: `/deep` (to the nearest entrance mouth), `/deep level N` (that stair's door on level N), `/deep city` (the plaza of the nearest city), `/deep info`.
- **Proof**: `node --test test/deep.test.mjs`: determinism and order-independence of sections, floors matching across section borders, the solid bedrock floor, the maze as one web on several levels with stair wells and 8+ themes, an entrance walkable step by step from the ground to below y -3000 with 120+ level doors, cities with towers, lights, roads, shafts and their settlement rows, caverns/abysses/great shafts, far below and far out, and the time per section (about 0.3-1 ms in node). The Deep is JS only (no Rust kernel to keep in step).
- **For the renderer** (rendering owner): the world streams the surface band of every column even when the player is 3000 blocks below it, and far LOD terrain draws the surface overhead; both should switch off below the bedrock floor (player y < -1025).

## Architecture

### Files

| file | role | owner now |; |---|---|---|
| `src/blocks.js` | block and item registry; ids shared with the worker; append only, never renumber | worldgen builder |; | `src/textures.js` | procedural painters, atlas | worldgen builder |
| `src/worldgen.js`, `src/flora.js`, `src/flora/*` | realms, biomes, ores, procedural plants | worldgen builder |; | `src/structures.js`, `src/structgen/*`, `src/content/medieval.js`, `test/structgen.test.mjs` | structure sites, loot and lore; the structure and dungeon generator | structures builder |
| `src/empires/*`, `src/world/arc.js`, `src/structgen/empire*.js`, `src/mobs/empire.js`, `test/empires*.mjs` | empire seats, outposts and camps; the strategic sim, live raids, garrisons, corruption and cleansing; the world arc (stir, light, shadow, gates, revival) | empires builder |; | `src/world.js`, `src/worker.js`, `src/chunkstore.js`, `src/light.js`, `src/physics.js` | chunk streaming, sparse sections, light flood fill, meshing, collision | engine builder |
| `src/save.js` | IndexedDB worlds and edited chunks | engine builder |; | `src/lod.js`, `src/lodworker.js` | far terrain quadtree (one `// LOD hook` in main.js) | lod |
| `src/main.js` | game loop, input, interaction, block entities, portals, beacons, commands, saving | lead session |; | `src/entities.js` | mobs, AI, projectiles, drops, bosses | lead session |
| `src/player.js`, `src/effects.js` | movement, survival stats, inventory, status effects | lead session |; | `src/ui.js`, `style.css` | pixel UI and screens | lead session |
| `src/advancements.js`, `src/story.js` | advancement tree; lore text | lead session |; | `src/recipes.js`, `src/enchant.js`, `src/trades.js`, `src/gameplay_blocks.js`, `src/magic.js`, `src/names.js` | recipes, enchanting, trading, workstations, hidden magic, display names | lead session (enchant.js and effects.js pass to WP4 in v0.3) |
| `src/magic/*`, `src/content/athanor.js`, `test/aura.test.mjs`, `test/aura.slow.mjs`, `test/essence.test.mjs`, `test/power.test.mjs`, `test/polarity.test.mjs`, `test/books.test.mjs`, `test/freshness.test.mjs`, `test/aura-scenes.mjs` | home aura and the power model: emanations, area field, whispers, per-instance essence, base power and the process, life growth, Athanor and elixirs, aspects vocabulary; polarity.js (one record of a place and a thing: light / dark, evil / holy, origin rank, SERVICES.power) and dread.js (evil places: dread, fear, the shadow carried home, haunted and blessed loot, system `dread`) | power system builder |; | `src/villagers/*`, `test/villagers-autonomy.test.mjs` | autonomous villagers: needs and scheduler, chores, survivors settling, hamlets and house building, store chests, dormant villages and waking, realm, shadow, town economies and caravans, claims, far and offline simulation (classic folk stay in src/mobs/folk.js) | villagers builder |
| `src/pets/*`, `src/army/*`, `src/mobs/companions.js`, `src/mobs/individual.js`, `src/content/companions.js`, `test/companions.test.mjs` | pets and bred animals (genomes, bond, home field, horse stats, cats, portals), followers and the shared squad module; items 28700-29199 | animals & followers builder |; | `src/audio.js`, `src/sky.js`, `src/post.js`, `src/mods.js` | synthesized audio, sky and particles, post grade, mod host | lead session |
| `src/audio/*.js`, `assets/sfx/` | sound: material map, sample bank (samples.js), room acoustics (acoustics.js), mob voices, ambience, UI/item sounds, dormant music, an offline renderer and the reel script (offline.js, reel.mjs); the CC0 samples with LICENSES.md and manifest.json (the engine and node budget stay in `src/audio.js`) | sound builder |; | `src/mcimport/*`, `src/mcimport.js`, `src/mcimportworker.js`, `src/content/imported.js`, `test/mcimport.test.mjs`, `test/mcfixture.mjs` | world import: classic saves (1.12-1.21, folder or .zip) into an Emberwild world; NBT/Anvil/zip readers, block-state and item mapping, imported blocks 2100+ and items from 3999 down, full imported sections in IndexedDB `emberwild-imported` | world import builder |
| `server/` | Rust static server (`emberwild-serve`, port 8765) with player snapshots | lead session |; v0.3 packages add their own files (see [Roadmap](#roadmap-v03)). Do not edit a file you do not own. Ask its owner in your report instead.; ### Frozen interface: worldgen (src/worldgen.js); ```js; export const CW = 16;            // chunk width; export const SEA = 120;          // sea level (overworld); export const GEN_VERSION = 3;    // bump whenever generation changes; older saves keep the player, drop terrain; export const DIMS = ['overworld', 'ember', 'void']; export class WorldGen {; constructor(seed); generateColumn(dim, cx, cz)    // being replaced by per-section generation (dim, cx, cy, cz) for unbounded height; lodSample(dim, x, z) -> { h, r, g, b, water }   // cheap, 2D noise only; column(x, z) -> { h, biome, ... }               // debug overlay; spawnPoint(dim) -> [x, y, z]; loreAt(x, y, z, dim), lootAt(x, y, z, dim), structureAt(dim, x, z); }; ```; `WORLD_H = 384` and `idx(x, y, z) = x + (z << 4) + (y << 8)` are the current column layout and are on their way out. New code must not depend on them.; ### Frozen interface: World (src/world.js), used by main.js, entities.js, physics.js, mods.js; `get(x,y,z)` (-1 = unloaded), `def(x,y,z)`, `set(x,y,z,b)`, `setMany(list)`, `top(x,z,from?)`, `skyExposed(x,y,z)`, `lightNear(x,y,z,r)`, `loadedAt(x,z)`, `key(cx,cz)`, `chunks`, `modified` (sparse player edits only, so a worldgen change can drop them cleanly), `remeshAll()`, `setDim(dim)`, `update(px,pz)`, `pump(ms)`, `rd`, `stats`, `blockListeners`, `uniforms`, `setAtlas(tex)`, `randomBlocks(cx,cz,n,fn(x,y,z,id))`. Game code never reads chunk arrays directly. With sections, `randomBlocks` visits the loaded sections of a column, and `top` searches down from a given y instead of a fixed ceiling.; ### Saves; The world meta (player, advancements, block entities `be` keyed `dim:x,y,z`, flags, time) goes into the IndexedDB `worlds` store. Edited chunks go into `chunks`. A `GEN_VERSION` change drops terrain and block entities and keeps the player. v0.3 systems persist through the Phase 0 `save()/load()` on `game.systems`, inside the meta.; ### Colour pipeline and look (look pass 2026-11-26); One rule for every pass: colours are display values (sRGB-encoded, as painted) used raw. Textures are sampled raw,; light is a plain multiplier in that space (classic block-game lighting), the renderer writes raw; (`outputColorSpace` Linear), `THREE.ColorManagement` is off (src/post.js) so hex colours on materials, lights and; particles are raw too, and the grade (src/post.js GRADE) is the only curve.; Exposure: noon sky light is calibrated so a top face in full sun gets exactly 1.0, so a block in the world; matches its inventory icon (measured: CIEDE2000 0.15-0.65 for grass, stone, planks, dirt, crafting table; 1.4 on; snow from the shoulder). Face shades top 1.0, z sides 0.8, x sides 0.62, bottom 0.5 everywhere (chunks, LOD,; icons; mobs, hand and decor through the hemisphere + key light set in main.js), AO 1.0/0.82/0.68/0.56.; Light by hour (src/sky.js MOODS): warm gold morning and evening, neutral noon, cool blue moonlight at a 0.25; floor (readable), a near-black cave ambient; block light warm, a quarter desaturated (no orange neon).; Things three.js lights (mobs, hand, particles) use `litAt` / `openLight` (src/sky.js) on the terrain's scale.; Atmosphere: fog = sky horizon colour (the sky is exactly the horizon colour at and below 0), plus the sun's warm; haze toward the sun and one aerial haze shared by chunks and LOD (`1 - exp(-d / 1400)`, 0.45 max, thinner high; up). Underwater fog murky blue-green and darker at night; Ember Realm warm dark haze; Void cold purple.; Grade: neutral split tone with a tiny warmth (Options: Look Classic / Warm / Cold), a hue-keeping shoulder from; 0.93 to 1.0 (no clipped snow or sand), a light vignette. Glow adds only light above 1.0 (soft knee), so lit; snow, sand and clouds never lay a grey veil; emissive blocks, lava and the sun glow. No new full-screen pass.; Vibrance defaults to 100% (the old 115% boost is migrated once to 100%, settings.lookV).; Clouds (src/sky.js CLOUD_V/F): the classic flat layer of boxes at y 330, cells 12 x 4 x 12 from a 256 x 256; tileable mask (40 % cover, rain closes it), drifting east. One instanced draw of a 64 x 64 grid around the camera; empty cells and inner side faces are dropped in the vertex shader (no CPU rebuild), opaque and depth-tested; against the terrain, lit by the hour with face shading, faded into the sky colour of their direction toward the; grid edge. Hidden underwater, in lava and when blind. The raymarched layer and its render target are gone, so; perf.js `cloudScale` / `cloudSteps` no longer do anything.; Biome colours (worldgen `biomeAirAt`): water takes its biome's classic colour in the chunk shader (worker.js tintGrid writes a water ratio into the lower half of the 1024 x 2048 tint map, blended over ~32 blocks like the grass tint); the day sky and horizon/fog ease toward the biome around the player (sky.js biomeAir, 5 samples, ~2 s fade); realm biomes tint the Ember / Void haze. Grass/foliage: classic biome colours smoothed on a 16-block lattice (worker.js pointTint / cornerTint).; Under water: fog of the biome water colour, 20-35 blocks in clear warm water by day, shorter in cold, swamp, deep or night water (sky.js waterFog); the sky through the surface is the water; a daylight floor (`uw`) keeps reef, hand and seagrass readable; pixel-stepped caustics drift on block tops below sea level.; Sun, moon and stars draw in the opaque pass before far terrain (no depth write), so mountains cover them.; HDR look (2026-11-27, supersedes the raw pipeline above): scene shaders write linear radiance into the half-float composer target (no clamping before the grade); the atlas and entity textures decode sRGB in hardware and three.js colour management is on. Light units (sky.js): sun key light ~1.65 on a face square to it (moon at night), sky ambient ~1.1 with classic face shading, sky dome x2.1, torches ~2.8 at the source with inverse-square-like falloff, emissive x5. Eye adaptation (sky.js adapt) meters the light field at the eye and 3 / 7 / 14 blocks along the view (no GPU readback, works on phones), partial adaptation, ~1 s. The grade (post.js) exposes, white-balances (per biome and hour), tonemaps with an ACES fit, encodes sRGB, then lift / gamma / gain, an S-curve, saturation with vibrance (wood / skin hues protected) and a vignette; glow takes only light brighter than white after exposure. Phones without the grade pass finish in each shader (sky.js TONE_GLSL ewOut) and three's ACES tone mapping covers built-in materials. Chunk shader (world.js): sun shading by face normal with an open-sky mask, voxel contact shadows marched through the section's light volume (tier 1: 4 steps, tier 2: 8), smooth sky light across faces at texel steps, deeper AO, water Fresnel reflection of the sky with a sun glint on pixel-stepped wave normals. Tier follows perf.js effects level (mobile 0). Biome palettes: post.js BIOME_GRADE; grass tints pushed 35 % further apart (worker.js pointTint). Texture-detail guard in the grade: midtone contrast is pulled back (post.js `mid`, black and white points kept) so high-contrast tiles (cobblestone, kiln front) keep their painted steps: measured texel spread out/in 0.86-1.14 on sunlit tops, no clipped or crushed texels (scratchpad look/detailcheck.mjs). Valuable blocks (tileInfo flag 32) get a specular sheen and twinkling pixel glints in HDR. Vegetation (src/grass.js): cross-shaped swaying plants within 28 blocks (14 on phones) are drawn as pixel blades, 3-5 per plant, each one column of the plant's texture, billboarded, 8 segments bent by the wind in 1/16-block steps (global wind direction and strength, gusts rolling across the land, flutter per plant, sway with height squared, per-species stiffness or the flora hook gen.plantParams, slow current for underwater plants); one instanced draw, columns rescanned one or two per frame; the chunk shader fades the crossed planes in where the blades fade out (tileInfo flag 16). Sky (sky.js SKY_F, one dome): deeper zenith, Mie-like sun halo, a long golden hour (orange / pink / purple bands on the sun's side), the blue hour, biome sky character (desert hazy warm, taiga / snow clear and cold, swamp green-grey, jungle humid), high cirrus streaks as a second layer, distant rain shafts, a rainbow ~90 s after a real shower, a grainy milky band, 4200 stars with clusters and colours, shooting stars, auroras in cold biomes at night, Ember smoulder and ash, Void nebula veils, a pixel sun disc and a moon halo. Box clouds grow 4-10 blocks tall with density, undersides glow at sunrise / sunset, lightning lights them; cloud shadows (the same mask projected along the sun) drift over the land in the chunk shader. Leaves: sun filters through canopies; far leaves (40 blocks, 16 on phones) fill their gaps with the darkest leaf tone. Perf / look round 2026-11-27: sun shafts moved into the glow's quarter-resolution combine (the grade is now 2 texture reads); contact shadows only within 40 blocks, smooth light within 64; no cloud shadow on water; water waves from one 64x64 tileable normal texture (sky.js makeWaterNormals, two reads, pixel-snapped, 8 Hz); perf.js ladder steps render scale and effects tier together down to 0.5 of the player's scale and drops two levels at once when frames run far over budget (judged after 0.6 s). Looks (Options): Cinematic (default), Vivid, Natural, Classic, plus Contrast and Saturation sliders; teal-cool shadows and warm highlights in linear light; stronger aerial haze. Atmosphere: analytic exponential height fog in the chunk and LOD shaders (thick in valleys and over water, thinning with altitude, open sky only so caves stay clear), morning mist from sunrise to mid-morning (humid biomes more, deserts less), sunlight in-scattered toward the sun; clouds in three levels: low box cumulus (y 330, 12-block cells), a mid layer of big thin cells (y 520, 24-block cells, faster wind), high cirrus in the dome; far clouds fade into the sky by distance. Smoothness round: the sky is baked every 3rd frame into a 512 x 256 equirect radiance texture (sky.js renderClouds); the dome is one texture read plus the sun's halo and disc (the dome is drawn first, so it used to shade every screen pixel); the hand renders as a composer pass before the grade (no full framebuffer reload after the grade); cloud shadows only on the high tiers within 160 blocks; grass blades off on the lowest effects tier. Live clouds: a weather-front field (CLOUD_FIELD) advected by the wind and biased by weather.js rain / thunder, cells morph (grow, merge, dissipate), storms build cumulonimbus towers with dark bellies and inner lightning, rain is local under the storm field (sky.localRain), distant rain shafts where fronts are, one wind (game.wind) for clouds, grass and particles. Ambient particles (src/ambientfx.js): falling leaves and petals, fireflies, dust motes, snow, rain splashes, embers, Ember ash, cave drips, footsteps, place puffs. Water: depth colour and see-through shallows (engine vWater.y), shore foam (vWater.x), caustics from the wave normals on floors and walls. Materials: derived normal maps from texel luminance (near, high tiers), polished / metal sheen (tileInfo flag 64). Options: Graphics preset (Low / Medium / High / Vibrant), Far View and range, Cloud Style, Fog, Volumetric Light, Grass Blades, Leaves, Shadows, Ambient Occlusion, Water Reflections, Vignette, Particles, Night (Pitch default: moonless nights near-black, full moon a faint cold blue, little night adaptation, torches flicker). Life and the uncanny (ambientfx.js): butterflies, gnats, bees, moths, seed fluff, magic motes by the magic field and nearby aura, demon embers / smoke / ground shadows where evil is high, and rare night or evil-place events (a shadow hand rising from cracked earth, ghost wisps, a shadow figure at the edge of the light that vanishes when looked at; game.events 'creepy' for the sound side). Foliage sways continuously with a per-position phase / speed / amplitude on the travelling gust wave (no shared tick); ground tufts: 5 camera-facing tufts per grass block within 22 blocks (2 within 10 on phones), one instanced draw, on every tier. Vibrant render path (src/render/vibrant/, Graphics: Vibrant; ?vibrant=1 / =0 to force): milestone (a): a toroidal 128 x 64 x 128 voxel occupancy volume around the player (R8, 1 MB; 16^3 slots rewritten a few per frame from the world's sections and on block edits; leaves partly transparent), a depth prepass of the chunk meshes at 1/2 resolution (1/3 on phones) and a DDA ray march toward the sun / moon per low-res pixel (exact voxel traversal, up to 64 cells), read by the chunk shader with a depth-aware 2x2 lookup: real pixel-shaped shadows from trees, overhangs and houses within 60 blocks (the sky-light mask beyond); contact shadows off in this path; pass 'vshadow' in the perf GPU timings. Milestone (b): the volume is RGBA (occupancy + each block's average colour, 4 MB); a second low-res pass casts two cosine-weighted rays per pixel (6 cells, new directions each frame) for voxel AO and one-bounce colour, accumulated over frames by reprojection with depth rejection (ping-pong half-float targets); the chunk shader multiplies its sky ambient by it (caves stay as dark as the light grid says). The shadow prepass uses a depth-only twin of the chunk material (world.depthMaterial: real sway and leaf cutouts). Texel-resolved local light: the chunk shader snaps its lighting point to the texture's 1/16 texel grid on the face plane (held light included, on every path, so no smooth circles); in the Vibrant path the held light and the nearest 8 light blocks (render/vibrant/lights.js, rescanned every 20 frames and on edits) are traced point lights: a DDA through the voxel volume per texel (up to 18 cells) so walls block them and corners cast pixel shadows, inverse-square-like falloff in the block-light colour; near them the light grid only fills in at 30 % (its flood round corners acts as bounce). The shadow and AO passes snap to the texel grid too. Soft shadows: the sun ray aims at a random point of the sun's disc each frame and frames accumulate by reprojection (ping-pong targets). Traced reflections: water (within 56 blocks) and polished / metal blocks (24) march the reflected ray through the voxel volume (24 cells): shores, trees and houses mirror in the water, sky where it misses. Cost round (v0.39.4+): the traced local lights (held light + nearest 8 light blocks) moved to a low-resolution pass (shadows.js LIGHT_F, depth-aware sampling in the chunk shader); traced reflections only on the top tier within 28 blocks; volumetric clouds every other frame at 1/8 resolution; the hand renders inside the scene pass (camera child, last in the transparent list, no depth test; no extra pass or depth clear), lit by the scene lights scaled by its own light; the Vibrant path switches itself off for the session when frames run over 20 ms for 2 s or the effects tier reaches 2 (main.js vibrantWatch; picking Graphics: Vibrant re-arms it). Voxel GI, milestone 1 (render/vibrant/probes.js): a 32 x 16 x 32 irradiance probe grid (one every 2 blocks, 64 x 32 x 64 blocks around the player, toroidal, half-float, ping-pong) converges every frame: each probe casts 6 rays (3 on phones) through the voxel volume (occupancy + albedo + a new emission volume): the sky where a ray escapes, at a hit the block's albedo x (direct sun with a short shadow ray + the emitters near it + last frame's probe light = multi-bounce) plus glowing blocks' and lava's emission. In the probe window the chunk shader takes its ambient from the probes (trilinear, facing- and occupancy-weighted, no leaks through walls) instead of the classic light grid, and its block light from the traced lights (now every light block within ~24 blocks, up to 32, shadowed); the grid stays for gameplay. Mobs, items and particles add the traced lights too (sky.js lightRGBAt). Adaptive quality (perf.js LEVELS vib): the traced effects step down before any pixels: no AO / bounce and 4 traced lights, then sun shadows only, then the Vibrant path off, then render scale. Next: traced reflections and water, volumetric light, tiers. Volumetric clouds (Cloud Style 'volumetric', Vibrant / High default): an 18-step raymarch of the live cloud field at quarter resolution (eighth on phones), soft eroded edges, silver lining, powder, dark storm bellies, composited by the dome; 'fancy' = the blocky two layers, 'fast' = one.; ## Performance; Measured on Leif's M1 MacBook (Chrome, 1440x749 at pixel ratio 1, rd 8) from the samples his browser posts every 10 s; (`saves/metrics.jsonl`). Run `node bench/optimize.mjs` for the ranked bottlenecks per build, `node bench/optimize.mjs --base v0.6 --cand v0.7`; to compare two builds, `node bench/health.mjs` for the last hour of load errors and perf (exit 1 when anything was reported).; | build | fps (median of samples) | frame p50 / p95 / p99 ms | main thread ms | GPU share (timer queries) | tris / calls |
|---|---|---|---|---|---|
| v3.2 | 56.2 | 16.7 / 33 / 34 | 7.9 | bloom 76%, scene 15%, grade 7% | 1.83 M / 451 |
| v0.4 | 35.5 | 17.7 / 51 / 149 | 9.8 | bloom 77%, scene 15%, grade 6% | 1.09 M / 276 |
| v0.6 | 29.4 | 33.3 / 67 / 101 | 7.2 | bloom 79%, scene 13%, grade 6% | 0.93 M / 292 |

What the numbers say (2026-11-26):
- **GPU-bound.** The main thread needs 7-10 ms a frame (pump + tick + render), the frames take 33-50 ms. Same spot, same
  triangles: 60 fps looking one way, 26 fps the other, so the cost is per pixel, not per triangle.
- **Bloom was 77-79% of the timed GPU frame.** UnrealBloomPass drew 13 passes (threshold, 10 blurs, composite, a full-screen
  additive blend back onto the scene). On a tiled GPU every render-target switch flushes tiles, and the blend re-read the
  whole scene target. Absolute timer values on Apple are meaningless (300+ ms a frame); only the shares are used.
- **Clouds were raymarched for every sky pixel at full resolution** (28 steps, two 3-octave noise lookups per step) inside
  the sky dome, which draws before the world, so no pixel was spared by depth.
- **Loading (v0.6): 37 s to the first ring,** with 0 chunks and 21 jobs in flight for the first 30 s (workers busy or still
  starting); after that streaming is fine (pump p95 0.3 ms, no holes).
- GPU timing itself cost frame time: one timer query per draw call, every frame (each query splits a Metal render pass).

What the optimizer changed (v0.7):
- `src/post.js` **Glow** replaces UnrealBloomPass: bright parts at 1/4 resolution, a 3-step dual-filter chain (1/8, 1/16,
  1/32), one combine at 1/4: 5 tiny passes. The grade pass adds it, so there is no full-screen blend pass any more.
- `src/sky.js` **clouds in their own low-resolution target** (half resolution per axis = 1/4 of the pixels; the dome samples it).
  Particles upload only live particles (they re-sent 4000 x 4 attributes every frame).
- `src/perf.js` **Adaptive** quality: per 1.5 s window, if more than 20% of frames miss 60 Hz while the main thread used under half
  the frame (GPU-bound), drop one level: cloud resolution and steps first, then render scale 0.9, 0.83, 0.75 of the player's
  scale (never lower, never higher). Climbs back after 8 s of smooth frames; a climb that fails within 6 s doubles the wait
  (up to 64 s). The level is remembered per browser; `?noadapt` or `settings.adaptive = false` turns it off. Colours are the
  same at every level. Samples carry `aq` (level) and `aqChanges`.
- GPU timing: one query per pass (scene split into sky / lod / world / trans phases, bloom, grade, clouds, hand) on one frame in 6.
  Readable pass names (`ewName`), not minified constructor names.
- Grade (`src/post.js`): neutral by default (no split tone by day, no extra vibrance or S-curve; the world shader already
  applies the vibrance setting), subtle dusk warmth and night coolness only, realms neutral, god rays only from the sun's glow.
- `src/main.js`: at most 3 ticks per frame (a hitch no longer makes the next frame long too), no per-frame allocations in
  render(), more CPU laps (`sky`, `lod`, `ents`, `fx`, `render` = GPU submission).
- Load health: `index.html` reports page errors, failed script/style/fetch loads, worker errors and failed imports;
  `src/perf.js` reports shader compile errors, WebGL context loss, console errors and a world that is not playable after
  60 s, all to `POST /api/errors` (`saves/errors.jsonl`, 30 a minute per address, rolls over at 8 MB). Samples carry
  `boot` = { engine, title, playable, ring } in ms since navigation start, `miss` (share of frames over 17.5 ms) and `long`.

Boot (v0.8.2 sample: engine 44.6 s, playable 92.6 s, first ring 101.8 s) is **network, not CPU**. The path from this
server (ops-1) to Leif's Mac runs direct over Tailscale with an RTT of 240-930 ms and about 10% retransmitted bytes
(`ss -ti`), which holds cubic TCP to roughly 16 KB/s per connection. The main thread's own work is small: painting the atlas
takes 0.13-0.4 s in node on this box. Before the fix a boot fetched the 605 KB main bundle, then worker.js (300 KB) once per
worker (6x), lodworker.js (287 KB, 3x) and the wasm (69 KB, up to 12x). Those files had no validator, so every boot sent
them all again: about 4.7 MB, or about 1.2 MB with no duplicate fetches.
- `package.json` build: esbuild `--splitting` with content-hashed `chunk-XXXXXXXX.js` files that the main bundle and both
  workers share (three.js is its own chunk). A fresh boot downloads 666 KB in all, with the wasm gzipped too. The chunk
  imports load in parallel, and parallel connections help on a lossy link. Chunks are cached forever, so a new build only
  downloads the chunks that changed.
- `server/src/main.rs`: `ETag` (mtime + size) and `304 Not Modified` for every no-cache file (pages, workers, wasm, mods).
  `application/wasm`. Log lines carry a unix-ms timestamp and the write time. Each connection asks for BBR (a no-op until
  root loads `tcp_bbr` and allows it).
- Samples carry `boot.phases` (head, eval, names, gl, atlas, world, lod, ui, mods: ms since navigation start), `frame1`/`frame1Ms`
  (first frame, shader compiles), and `boot.net` (page, bundle end, KB transferred, cached count, slowest resources).

Hitches (v0.29.0, 2026-11-27): Leif's samples show 13-25 frames over 50 ms per 10 s, p99 67-100 ms and a heap of 400-500 MB.
The main thread spends 5-14 ms per tick, and in one window `empires` averaged 12 ms per tick. `meshMs` (128-374) is time in the
mesh worker, not on the main thread.
- `src/perf.js` **SpikeTracker**: every frame with more than 25 ms of main-thread work, or an interval over 50 ms, records its top 3 causes.
  The causes are frame segments, tick time split by system (`tick:<system>`), `outside` (time between frames: worker
  messages, timers) and `gc` (heap fell more than 16 MB). Samples carry `spikes: { n, causes, worst[5], lt }`, where `lt`
  counts long tasks (PerformanceObserver) and how many fell outside any frame, plus `offMs`. `node bench/optimize.mjs` can rank them.
- `src/main.js` frame loop: the sim clock advances on every vsync. Vsyncs that the frame cap skips run at most one pending tick
  and some idle work, so ticks no longer pile into the rendered frame. A rendered frame runs more than one tick only while it
  has spent under 8 ms on ticks. A backlog over 3 ticks is dropped: under heavy load the world runs slightly slow and does not stutter.
- `game.idle(fn, key)`: a deduplicated idle-work queue. It runs in spare frame time (about 3 ms), on skipped vsyncs (about 6 ms) and in
  `requestIdleCallback`. Use it for anything that need not happen this frame: aura field rebuilds, structure plans, town
  records, tooltips. Split big jobs into steps that queue themselves again.

Open, for the owners (from the same data):
- engine (`src/world.js`): draw `cutout` meshes (leaves, double-sided, alpha test) after opaque with `renderOrder = 1` so
  depth rejects hidden leaf pixels; offer the existing `MOBILE` shader path when the adaptive level reaches 4+; find the
  30 s with 0 chunks at world start (v0.6 ttfr 37 s).
- ops-1 root (one time, the largest remaining boot win): `modprobe tcp_bbr` and `net.ipv4.tcp_allowed_congestion_control = reno cubic bbr`
  (or `tcp_congestion_control = bbr` for the whole host) in `/etc/sysctl.d/`. BBR is far less hurt than cubic by the ~10% loss.
- mods (`src/mods.js`): fixed 2026-11-27: only the dev page polls (every 2 s); published builds load their frozen `mods/` once.
- entities: `world.brightnessAt` gives a grey scalar while the terrain multiplies by the `skyLight` colour (orange at dusk,
  blue at night) and `torchLight`; tint entities by the same colours to match.

### Vegetation instances for the mesher (VEGF v1, src/flora/vegparams.js)

Every small plant (grass tufts, tall grass, ferns, flowers, bushes, reeds, cattails, seagrass, kelp, vines, mushrooms)
is drawn from its position: no per-block storage, no two alike. Flora owns the data; the renderer owns the
mesher and shaders.
- `vegSeed(x, y, z)`: uint32 integer hash (murmur3-style finaliser, same arithmetic in JS and wasm).
- `vegSpec(id)` / `vegTable()`: species rows, packed as 16 floats per block id: kind, height px lo/hi (16 =
  one block, two-block plants up to 32 from the bottom block; kind < 0 marks the top half, which draws nothing),
  blades lo/hi, lean, curl, width px lo/hi, colour jitter, head px lo/hi, petals lo/hi, stiffness, sway.
  Flowers take stem, head size and petals from their DNA.
- `vegInstance(id, x, y, z)`: height, blade count, lean and its direction (a slow 8-block field gives patches a
  common lean and height), curl, width, hue/light jitter, head size, petals, stiffness, sway, phase, rotation, water.
- `vegBlades(id, x, y, z, out)`: 12 floats per blade: base x/z px, height px, tip offset x/z px, curl, width px,
  shade -1..1, head px, petals, part (0 blade, 1 stem, 2 frond, 3 twig, 4 ribbon), +1 grows up / -1 hangs.
- Geometry: a blade is a column of 1-pixel segments (pixel quads or 1/16 boxes); segment k centre =
  base + tip * t^(1 + curl), t = (k + 0.5) / h. Wind: per-vertex weight t^1.5 * sway * (1 - 0.7 * stiffness)
  (block units at the tip), phase-shifted per instance; water plants follow the current instead of the wind.
  `bladeSegments()` is the reference. Proposed vertex flag: fx.y = 3 + weight (1 stays the old cross sway,
  2 the water wave).
- Ground cover (place.js): short tufts on most open grass (plains ~74%, meadow ~83%, savanna ~81%, forest
  floor ~62% of columns), taller where moist, thinning to bare ground within 3 blocks of trodden paths.

### Mob art (src/mobs/art)

Every mob model and skin comes from one art pass, installed by `src/mobs/art/index.js` over each def's `model` (the old builder stays as `def.legacyModel`; `?noart` turns the pass off, `?nobatch` turns off instancing).
- **Looks** (`species/animals.js`, `monsters.js`, `people.js`): our own box anatomy per species, each with variants by seed: horse coats x markings (40), cow, sheep faces (wool is one dyed material), pig, chicken, rabbit, cat breeds (9), wolf, fox, goat, llama, bear, donkey, mule, dolphin, squid and the glow squid, turtle, axolotl, frog, bee, fish (tropical: 12), deer (bucks with antlers), songbirds, owls, fireflies; the risen, the bony, crawlers (six palettes, 2-8 eyes), the bloomer, gel cubes, voidling, imps, lampwraith, sentinels, boars, ironhorn, bone rider, the bosses; hearthfolk in 16 profession outfits (hats, aprons, trims), raiders, casters, hagglers, the bellward.
- **Skins** (`paint.js`, pure, tested in node): one texel per model pixel, the classic box net per part, coats by kind (fur, wool, feather, scale, cloth, bone, metal, chitin, gel, fire, void...), regions (belly, back, socks, patches, spots, stripes), baked top light, eyes with a glint, a glow layer for eyes and embers. Every look of a species is one sheet in a 2048 atlas (`atlas.js`), painted on first use of the species.
- **Individuals** (`individual.js`, from `e.ind`): size (`e.ind.size`, rolled with stats and hitbox in src/mobs/individual.js; `SIZE_RANGE` suggests spiders 0.6-1.8), strong / swift build, old (greyer), young, leg / head / horn proportions from the individual's seed, scars (torn ear, broken horn, torn wing, scarred eye, flank scar, missing armour), the limp in the gait. The look is `e.skin`, saved with animals (src/animals.js KEEP).
- **Animation** (`anim.js`): stride from the distance the body really moved (no sliding feet), swing by speed, gallop, eased turning with the head leading, look-at within limits, idle breathing, ear flicks, tail wag and swish, grazing and pecking, attack swing / bite / charge, hurt recoil, death tip-over and fade, swimming, flying, perched birds, climbing crawlers, sitting pets, a ridden mount looks ahead; frame-rate independent.
- **Drawing** (`batch.js`): one InstancedMesh per species x part (instance colour = the mob's light, dye and hurt flash; per-instance uv offset = its look), so 150+ mobs cost a few hundred draws.
- **The bellward** (`species/golem.js`, Leif 2026-11-29 "too short ... more horrifying"): ~3.1 blocks (hitbox 2.98, so it still fits 3-high spawns and the empire cage), hunched torso, small sunken head under a heavy brow with deep-set glowing eyes, a rib cage over a glowing core, arms whose fists nearly drag; weathered riveted plates with rust tears, scars, cracks with roots and moss, glow leaking through the torso cracks; ember and cold looks. Its own motion (`sp.anim`, called after the shared rig): lumbering roll and dip, footfalls that shake the camera near you (`game.quake`, main.js) and kick dust, a slow head turn toward the nearest threat, a lift-and-slam attack. Test: `test/golem.test.mjs`.
- **The forest predators** (`species/forest.js`, Leif 2026-11-29 "dangerous" forest, monsters "deadly and powerful"): the gloomwolf (legs too long for the body, dog-legged hinds, a deep chest over a starved waist, ragged black fur with torn cut-out edges, vertebrae and ribs through the hide, pale glowing slanted eyes, a jaw wider than the skull hung open on teeth and four fangs; soot, ash and frost coats) and the hollowstag (~3 blocks at the antlers: a starved deer on stilt legs, a bare skull with empty sockets and a cold light in each, a hanging jaw, enormous dead antlers of four beam segments and five tines a side hung with swaying moss and bones; cold and grave looks). Eyes are glow pixels (bloom at night, evilK burns them brighter) plus an additive eyeshine that shows only in the dark and when it faces you. Motion reads `e.ai.mode` from the stalker brain (mobs/forest.js): the wolf crouches low to stalk, freezes dead still with a forepaw lifted when watched, leans into its circling trot, and pounces for real (`def.leap`: a spring from 2-5 blocks, forelegs reaching, jaw wide); the stag walks a wrong gait (irregular leg phases, a lurching stride, high-folding forelegs, the body skewed off its heading), its neck tracks you 30 blocks out, the skull tilts over toward you and twitches, and it charges (`def.charge`) with the neck down and antlers forward while the ground shakes. Test: `test/forestmobs.test.mjs`.
- Proof: `bench/mob-gallery.html` (`?only=a,b&seeds=3&cell=200&pose=walk|sit|swim|climb|hurt|dead|outfits&bg=sky|dusk|night&rot=0.6`), test: `test/mobart.test.mjs`.

### Texture tiles for builders (src/textures.js)

Any block can name these tiles; they resolve for every wood family without extra registration:
- `<wood>_leaves_under`: the darker, cooler underside of `<wood>_leaves` (shaded crown undersides); tinted like its leaves.
- `<wood>_needle_carpet`: fallen needles over litter with that wood's own fresh needles mixed in (larch golden, fir blue-green); `needle_carpet` is the plain rusty version (4 variants).
- Other texture hooks: `registerTextureVariants()` + `pickVariant`/`pickOrient` (variants), `TINTED`/`TINT_RGB` (biome tint),
  `OVERLAYS` (grass side, snow, moss, cracks), `TILE_SOURCE` (pack tile vs procedural, see assets/textures/LICENSES.md).

## Development

The build box is shared by about ten builders, so the default loop is small (measured 2026-11-27 at load 60-90):

| step | command | time | memory |
|---|---|---|---|
| live reload while editing | `npm run dev` (port 8766, `PORT=` to change), open `http://<box>:8766/` | page reloads ~0.1 s after a save | one node process |
| boot check without a browser | `npm run smoke` | 4-15 s | ~0.5 GB |
| tests affected by your edits | `npm run test:changed` | 0-25 s | < 0.5 GB per file, 4 at a time |
| fast suite (every `test/*.test.mjs`) | `npm test` | ~24 s wall, 360+ tests | peak 0.47 GB per file |
| slow suite (`test/*.slow.mjs`) | `npm run test:slow` | ~15 min, 2.5 GB (structgen sweeps) | run it on a quiet box, rarely |
| build | `npm run build` | ~2-3 s | |
| release | `V=v0.x npm run publish` | ~40 s (smoke + changed tests + build + dist check) | |
| play-test gate (debian, the whole game) | `node tools/soak.mjs [local \| url]` | ~8-9 min, one at a time | one Chrome page on debian |
| GPU screenshot (debian, warm) | `node tools/debshot.mjs spec.json outDir [url]` | on debian ~1.2 s per shot where the page is (settle + capture), a code change adds one bundle (~1 s) + one reload (~14 s); the PNG transfer to ops-1 adds 20-70 s on today's slow link | nothing on ops-1 but an rsync of changed files |

Before (same day): `node --test test/*.test.mjs` took over 15 minutes, because structgen alone ran 15 min at 2.5 GB before
the runner killed it. Many builders ran it at once, and a slow file sometimes never ended.

- `npm run dev` (`server/dev.mjs`) serves the source tree with no caching and no build step, and tells every open page to reload when a
  file under `src/`, `mods/` or `vendor/`, `style.css` or `index.html` changes. The last world reopens after the reload. It
  accepts and drops `/api/*`, and never touches the live server on 8765.
- `npm run smoke` (`test/smoke.mjs`) runs the browser boot in node:
  - it stubs the DOM and imports every module `src/main.js` imports, in the same order
  - it runs applyNames, registerLogSmelting, finalizeRecipes, registerTextureVariants and registerOrientations, then paints every atlas tile into a fake canvas
  - it checks for id collisions, blocks out of place, tiles outside the atlas and recipes with unknown ids
  - it starts `src/worker.js` in its own worker thread, as a browser does, then generates and meshes the 3x3 columns around spawn
  - it exits 1 on any exception. `--inject collision|painter` proves it fails. `--dist-only DIR` checks a built bundle (publish uses it)
  - use it instead of a headless-Chromium boot check. Keep Chromium for the one screenshot that proves a visual change
- `npm test` (`test/run.mjs`) runs the files as separate child processes, 4 at a time at low priority, with a 60 s timeout per file.
  A file that hangs or leaves a timer or socket open is killed and reported, so the run always ends. Each run prints time and peak
  memory per file and appends a summary line to `bench/tests.jsonl`.
- `npm run test:changed` reruns a test file only when a file it reaches through its imports changed since that test file last
  passed, or when it failed last time. Every run updates the record, including `npm test`. `--since 30` takes edits from the last 30 minutes instead.
- **One heavy test job at a time on the whole box.** `npm test`, `test:changed`, `test:slow` and `smoke` take a machine-wide
  lock first (`~/.cache/emberwild/test.lock`, an atomic mkdir holding the owner's pid, command and start time). While another job
  holds it they wait, printing `[queue] waiting: <job> (pid N) has run S s` every 15 s. A lock whose process is gone, or that is
  older than its job's limit (smoke 10 min, tests 20 min, slow 120 min), is taken over. A queued job gives up after 30 min
  (`EW_LOCK_WAIT_MIN`), and `EW_NO_LOCK=1` skips the queue on a machine of your own. `smoke --dist-only` is light and does not queue.
  When the load is above 40, the runner uses at most 2 test processes, whatever `--jobs` asks for. Waiting in the queue is
  normal on a busy box: it costs less than ten suites timing out side by side.
- **GPU screenshots: the ew-render service** (`tools/ewrender/`, a systemd `--user` unit `ew-render` on debian, GTX 1060).
  One headless Chrome keeps the game booted, so a shot costs pose + near-ring settle + one frame + PNG, not bundle + Chrome + boot.
  - Use it as before: `node tools/debshot.mjs <spec.json> <outDir> [url]`, same spec (see the comment at the top of
    `tools/debshot.mjs`), full size (1600x900 unless the spec says) and the spec's settings as given. Shots come back as
    `NAME.jpg` (JPEG q92, 5-8x fewer bytes than PNG over the slow link); `"format": "png"` (spec or shot) gives `NAME.png`
    with exact pixels for diff tests, `"webp"` (q95) also works. Each shot is streamed back and written the moment it is
    captured (`got NAME.jpg (N KB) at T ms`). Exit 0 = shots written,
    75 = busy (try again in a minute), 1 = failed. Builders always go warm: `--cold` is ignored, there is no cold fallback.
    Only a `DEBSHOT_LOCK` lane (the publisher's boot gate shooting a release URL from a cold boot) takes the cold path.
  - The bundle is built on ops-1 (debian, shared with other teams, took 80 s at load 110): `tools/ewrender/build.mjs` on the
    working tree, niced, under a flock so builders share one build, cached by source hash in `_iter/ewr-builds` (~1 s). It is
    built and uploaded only when the service says a new build epoch is due (`GET /epoch`). The upload sends only files that
    differ from the build the service runs (hard links for the rest) plus changed assets, vendor and mods into
    `debian:~/ewrender/mirror`. A build whose output is byte-identical to an existing one reuses it. If the shared tree does not
    bundle right now, debshot prints the esbuild error and `BUILD FAILED`, then shoots the service's previous build with a
    warning, so one builder's half-done edit does not stop the others.
  - **Build epochs**: the service rebuilds from the mirror at most every 4 minutes, or at once when nobody is waiting and the
    tree changed (that lone job then takes the new build). All other jobs in an epoch share the live page; a log line says when a
    shot came from an older build than the newest. When debian has >= 2.5 GB free, the next epoch boots in a second tab beside
    the live page and takes over between jobs (the old tab closes right after). `"fresh": true` jumps the epoch only when the
    requester is alone; otherwise it is ignored with a note. `spec.settings` are applied live per job (`game.applySettings`,
    as the options screen does), so different settings never cost a reload; seed, mode, query and target URL still do.
    `GET /health` reports `jobsPerBoot`, `waitP50` and `waitP90` (queue + boot ms).
  - Reloads are cheap on purpose: the Chrome profile (`~/ewrender/profile-0`) persists, so the HTTP cache, the GPU shader cache
    and the game's IndexedDB caches (`ew-gencache` generated sections, keyed by the worker bundle so a generator change starts
    fresh; `ew-lod` far tiles) survive reloads and restarts. Saves, settings, mods and the structure library are wiped per boot,
    as a cold run's fresh profile was. Between jobs the page is reset (UI closed, settings, spawn pose, time, weather).
    `bootShots` force a reload.
  - Settle = every column within 4 of the camera is loaded and no mesh waits for upload, hard cap 3 s; far streaming is never
    waited for. Then `wait` (default 150 ms) and `after` (50 ms); old `"wait": 6000` lines are honoured, so drop them.
  - Limits (lead 2026-11-29, after our runs overloaded debian): one warm page; Chrome closes after 15 idle minutes and boots on
    the next request; at most 4 jobs waiting and 1 per caller (`FOREMAN_NAME`, else the spec's directory), beyond that 'busy' at
    once; no Chrome start or page boot when debian has < 1.6 GB available (the old page closes first; 'busy' instead of an OOM kill); Chrome runs one renderer process with a 1.5 GB JS heap cap and unneeded features off; unit `MemoryMax=4G`, `Restart=always`, `CPUWeight=1000`, `IOWeight=1000`, `Nice=0`.
    Cold run dirs `~/ewshot/run-*` older than 30 min are reaped.
  - **At most 2 headless Chromes on debian in all** (`tools/ewrender/chrome-sem.cjs`, flock permits in `~/.cache/ew-chrome-sem/`,
    freed when the holder dies). Hooked into `~/ewshot/node_modules/puppeteer-core`'s `launch()`, which every cold run requires,
    so no client version can bypass it: permit 0 is the daemon's, permit 1 the gate's. Only one daemon can run (`daemon.lock`).
  - Each shot line prints `settle`, `capture` and `total` ms; a run ends with `warm: N shots in T ms (sync, build, queue, boot, slot)`.
    The link debian -> ops-1 is slow (2 MB took 49 s over net.mesh and over 120 s over Tailscale on 2026-11-29), so the client
    prefers the mesh route, images default to JPEG q92 and the NDJSON stream is gzipped.
  - Service: `POST /shot`, `POST /reload`, `GET /health`, `GET /stats` (fps, frame and GPU ms p50/p95 from `game.perf`, renderer,
    memory), `GET /eval?js=...` (read-only diagnostics in the live page) on port 47390 of debian's tailnet IP (127.0.0.1),
    mesh IP (127.0.0.1) and loopback, never 0.0.0.0; pages are served on loopback only. A job timeout or a crashed/hung page
    relaunches Chrome; systemd restarts the daemon. Logs: `journalctl --user -u ew-render` on debian.
  - Update the service after editing `tools/ewrender/`: `node tools/debshot.mjs --install` (copies it to `debian:~/ewrender`,
    refreshes the puppeteer hook, reinstalls the unit, restarts; in-flight clients wait for it and retry once).
- **The play-test gate: `node tools/soak.mjs [local | <url>] [--out DIR] [--quick]`** (Leif 2026-11-29: "the rendering and LOD
  system with chunks and updating chunks and loading chunks needs to be fucking reliable ... we can never release this").
  One scripted soak of the whole game the way Leif plays, ~8 min on the debian render service (one soak at a time: a box-wide
  flock, and the service admits one job per caller): a fresh world (its own boot key, never another builder's page) at Leif's
  settings (1440x778, render distance 12, every effect, adaptive quality as shipped), then 6 phases: stand 15 s (warm-up), walk
  100 + sprint 200 blocks; fly 1 km out and back; four fast 360 degree turns, teleport 2 km; teleport back, dig a 30-block
  tunnel and walk it, build a 16x8 wall; stand at the nearest water edge and at the nearest castle; day -> night.
  - Measured all the way through, in the page: every frame (interval + main-thread work; fps in 1 s windows), long tasks and
    their cause (the game's spike log), the 10 s perf samples (GPU ms per pass, triangles, draws, LOD pops / fades, memory),
    and twice a second holes in view, the player's own section and its 8 neighbours (data in, geometry in, held, culled,
    hidden: why it is missing), far ring coverage (surface patches shown / wanted), chunk ready latency (asked -> drawn); every
    10 s one frame's pixels (black, magenta); page / shader errors. Leif's own M1 samples (`saves/metrics.jsonl`) are printed
    beside it with an M1-equivalent estimate.
  - The release bar is `THRESHOLDS` at the top of `tools/soak.mjs` (lenient but explicit; tighten as the game gets there): zero
    own / neighbour sections missing and zero holes after settling, far cover >= 95 % within 20 s of arriving, no black pixels,
    no page or shader errors, fps p50 >= 55 on debian, frame p99 < 50 ms and no long task > 100 ms after warm-up, teleport
    playable within 15 s, water drawn by the river.
  - Out: `DIR/report.txt` (the table: the bug list everyone works from), `DIR/report.json`, one screenshot per phase, a line in
    `bench/soak.jsonl`. Exit 0 pass, 1 fail (the table says why), 75 debian busy / a soak running (retry later), 2 the run broke.
    `--quick` shortens every phase to check the soak itself (no verdict). The publisher can call it on each candidate
    (`node tools/soak.mjs https://play.ce-net.com/_iter/$V/`).
- Slow tests live in `test/<name>.slow.mjs`. That means sweeps over many seeds or worlds, soaks, and timing budgets, because
  timing asserts are flaky on a loaded box. A new test goes in `.test.mjs` only if the file stays under ~5 s.

## Modding

See [docs/MODDING.md](docs/MODDING.md): the API, the example mod, the editor and devtools, content packs. Drop a file into `mods/`, list it in `mods/index.json`, and on the dev page it loads within 2 seconds, while you play.

There is no build step for development. Edit a file and reload. three.js r170 is vendored in `vendor/`.
