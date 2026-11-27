# Modding Emberwild

Modding API **1.0.0** (`Emberwild.version`, `api.version`). Within API major 1, everything on this page keeps working: new
calls may be added, but none are removed or changed. The host is `src/mods.js`, mod worldgen is `src/modgen.js`, and the
editor operations that mods can call are in `src/editor/ops.js`.

The complete example mod is `mods/examples/hearthstone/mod.js`. It adds two blocks (one painted, one from a PNG),
recipes, a kiln recipe, a mob with its own AI and spawn rule, a sound, a command, an event, storage, a structure, the
same structure generated in the world, and a worldgen feature. Read it next to this page.

## 1. A mod

A mod is one ES module, with optional files next to it (PNGs, more modules are not supported: keep it one file).

```js
export const meta = {
  id: 'hearthstone',            // unique; defaults to the file name
  name: 'Hearthstone', version: '1.0.0', description: '...',
  api: 1,                       // the API major this mod is written for (a newer one is refused with a message)
  deps: { emberwild: '>=1.0.0', otherMod: '^2.1' },   // or ['otherMod']; 'emberwild' is the game API
  after: ['someMod'],           // load after these if present (no hard dependency)
};
export default async function (api) {        // may be async (await api.image(...))
  // register things through api; all of it is removed again on unload
  return () => { /* optional extra cleanup */ };
}
export function worldgen(w) { /* optional: runs in every chunk worker and on the MP server */ }
```

You can also call `Emberwild.mod(meta, init, worldgen)` at the module's top level instead of using exports. Called
later (for example from the console), it loads an inline mod.

## 2. Where mods come from

| source | how | hot reload |
|---|---|---|
| `mods/index.json` | `{ "mods": ["builders-kit.js"], "entries": [{ "file": "examples/hearthstone/mod.js", "enabled": false }] }` | dev page only (`?dev` or `npm run dev`): every 2 s |
| a `.js` or `.zip` file | Esc, then ⚙ (Mods), then ⤒. A zip's entry is `mod.json`'s `main`, else `mod.js`, else the first `.js`; its PNGs are assets | re-add the file |
| a folder | Mods, then ⌸ (browsers with the File System Access API) | dev page: every 2 s |
| the MP server | reads `mods/index.json` from disk at start (`EW_MP_MODS_ON=a.js,b.js` switches on listed-but-off entries, `EW_MP_MODS=0` loads none) | restart |

- **`"mods"` stays a plain list of file names, forever.** Published loaders read it as file names. Put entries in the
  new object form (`{ file, enabled }`) under `"entries"`. The loader reads both.
- An entry with `"enabled": false` shows on the Mods screen as ○ and stays off until you switch it on (● / ○ per mod,
  remembered in this browser).
- Published builds get a frozen copy of `mods/` and load it once at boot. Only the dev page polls.
- A response that is not 2xx is never evaluated.
- Local mods (files, zips) are kept in IndexedDB and come back after a reload.

**Hot reload:** when a file changes, the old version is unloaded: its recipes, hooks, systems, commands, mobs, screens,
structures, spawn rules and worldgen are removed. The new version is then loaded, and every mod that depends on it is
reloaded after it. Blocks and items keep their ids and stay registered, so worlds stay valid. Worldgen changes apply to
sections generated from then on. Use devtools ⛰ ⟳ to regenerate the columns around you.

## 3. Isolation

Every function a mod hands to the game (hooks, events, systems, AI, block callbacks, commands, screens, painters,
models, block entities) is wrapped:

- An error is caught, counted, shown as a red toast (at most every 5 s) and listed on the Mods screen. It is never
  thrown into the game.
- After 25 errors (`FAULT_LIMIT`) the mod is switched off for the session.
- An error while loading (a bad import, a missing dependency, a too-new API, a taken name) marks only that mod. The
  others load.
- You can switch any mod off on the Mods screen. Errors in mod worldgen are counted in the worker and skipped.

Basic isolation means errors are contained. It is not a security sandbox: mods run with full page access. Install
only mods you trust.

## 4. Load order

Mods are loaded in dependency order (`deps`, then `after`), otherwise in index order. Dependency cycles, missing
dependencies and version mismatches (`>=`, `>`, `<=`, `<`, `^`, `~`, exact, `*`, space means "and") are reported per
mod. `api.provide(obj)` exposes an object to other mods, and `api.require(id)` returns it (it needs `deps`).

## 5. The API (`api`)

### Content

| call | notes |
|---|---|
| `api.block({ name, display, texture, light, hardness, tool, tier, sound, opaque, cutout, solid, shape, boxes, drop, ui, onUse, onBreak, onPlace, override })` -> id | Ids are hashed by name into **31800-32299** (probed past taken ids). The same mods give the same ids on every client and the server. `orient` defaults to false. A name the game already uses is refused unless you pass `override: true`, which replaces that block in place and keeps its id. `onUse({ game, x, y, z, stack })`: return `false` to let the click go on. |
| `api.item({ name, display, texture, food, durability, damage, tool, speed, tier, places, onUse })` -> id | Item ids **5000-5999**. |
| `texture:` | a painter `(px, rng) => px(x, y, [r, g, b, a])` on the 16x16 tile, an existing texture name, an image (`await api.image('textures/x.png')`, any size, scaled nearest), or `{ top, side, bottom, front }` of those |
| `api.texture(name, painter or image)` | a named tile other blocks can use |
| `api.image(path or url)` -> `{ width, height, data }` | a PNG from the mod's folder or zip. On the server it is a grey 16x16 |
| `api.asset(path)` -> `Uint8Array` | any file next to the mod |
| `api.shaped(['AB', 'BA'], { A: id, B: [id, id] }, out, n)`, `api.shapeless([ids], out, n)` | crafting |
| `api.smelt(input, output)`, `api.fuel(id, items)` | kiln and fuel (the previous value comes back on unload) |

### Mobs

`api.mob(name, def)` takes the `MOBS` shape from `src/entities.js`: `{ display, w, h, health, speed, xp, dims: [0],
drops: [[id, min, max, chance]], ai, model, spawn }`.

- `ai` is a built-in name (`passive`, `melee`, `archer`, ...) or a function `(entities, e, ctx) -> { mx, mz }`.
  `ctx` has `dx dy dz dist target game face(dx, dz)`, and `e.ai` is your scratch state.
- `model()` returns `{ root: THREE.Object3D, head, legs, arms }`. Ready-made builders are `api.models.box({ w, h, d,
  color, glow, eye })`, `api.models.biped({...})` and `api.models.quadruped({...})`.
- `spawn: { dim: 'overworld' | 'ember' | 'void', cat: 'creature' | 'monster' | ..., w, n: [min, max], biomes }` is
  removed on unload.

Related calls: `api.ai(name, fn)` registers a named AI, `api.spawnRule(dim, cat, entry)` adds a spawn rule, and
`api.spawn(type, x, y, z)` spawns a mob.

### Engine extension points (src/registry.js)

| call | |
|---|---|
| `api.system({ name, tick(game), randomTick(game, x, y, z, id), onScheduled, onNeighbor, save, load })` | named `<mod>:<name>` |
| `api.blockEntity(type, { create() -> state, tick(game, be, x, y, z) })` | |
| `api.screen(name, (game, be, x, y, z) => ...)` | opened for a block with `ui: name`. `api.ui.panel(title)`, `api.ui.button(label, fn)`, `api.ui.show(el)`, `api.ui.close()` |
| `api.hook(name, fn)` | one of `HOOKS`: `playerMove playerHurt render projectileHit effectAdd spawnMul craft click mobSteer place blockDrop fieldAt` (their contracts are in `src/registry.js`) |
| `api.vehicle(kind, { create, tick, render })` | |

### Events, commands, structures, sound

- `api.on(event, fn)` returns an unsubscribe function. The game's own events are `tick(game)`, `place(x, y, z, id)`,
  `break(x, y, z, id)`, `use(hit, stack)` and `chat(text)`. Returning `false` from place, break or use cancels the
  action. Every `game.events` name works too (`kill`, `eat`, `craft`, `pickup`, ...). `api.emit(name, ...)` fires
  your own events.
- `api.command(name, (args, game) => ..., help, { cheat: true })` adds `/name`. With `cheat: true` it needs Allow
  Cheats, like the game's cheat commands.
- `api.structure(name, fn(set, x, y, z, game))` or `api.structure(name, savedJson)` makes `/structure name` and lists it
  in the editor's library (▤).
- `api.sound(name, { wave, freq, to, dur, vol })` defines a small synth sound. `api.play(name, pos)` plays it or any
  built-in sound.

### World, player, misc

- World: `api.get / set / setMany([[x, y, z, id]...])`.
- Player and feedback: `api.player`, `api.give(id, n)`, `api.toast(m)`, `api.chat(m)`, `api.particles`.
- Lookups: `api.B` (ids by name), `api.idOf(name)`, `api.BLOCKS`, `api.ITEMS`.
- Storage: `api.store.get(key, default)` and `api.store.set(key, value)` (per mod, this browser).
- Editor: `api.editor.ops` (fill, copy, rotate, brushes... see below) and `api.editor.session` (the live editor:
  `sel`, `clip`, `apply(list, label)`).
- Escape hatches: `api.game`, `api.THREE`.
- Cleanup and logging: `api.onDispose(fn)`, `api.log(...)`.

From the console: `game.api` is a mod API (id `console`), and `Emberwild.mod(meta, init)` loads an inline mod.

## 6. Worldgen (`export function worldgen(w)`)

This runs in every chunk worker and on the multiplayer server, so every machine builds the same world from the seed.
Do not touch the DOM in it or at the module's top level.

```js
export function worldgen(w) {
  w.feature('seams', { dims: [0], chance: 0.1, y: [-64, 40], place(s) {
    // s: x0 y0 z0 (section origin), rand(), get(x, y, z), set(x, y, z, id) inside this 16^3 section only, ground(x, z), biome(x, z)
  } });
  w.structure('shrine', { dims: [0], spacing: 160, chance: 0.35, reach: [4, 6, 4], biomes: ['plains'],
    anchor: (x, z, ctx) => ctx.ground(x, z) + 1,               // optional (default: the ground + 1)
    build(set, x, y, z, rand, ctx) { /* any blocks within reach of the anchor; clipped per section */ } });
  w.layer({ name: 'my_sites', tile: 512, build(plan, tx, tz) { return [/* plan2d elements */]; } });
}
```

`w.B`, `w.id(name)`, `w.seed`, `w.gen` (the WorldGen: `biomeAt`, `planAt`, `col`, `lodSample`), `w.ground(dim, x, z)`,
`w.biome(dim, x, z)` and `w.rng(seed)` are also available. A structure has one candidate per `spacing` cell, kept with
probability `chance`. Its blocks are computed once per anchor and written into each section they reach, so it may cross
sections and columns. Devtools ⛰ lists every mod feature and structure (switch each one off), the anchors near you
(⌖ to go there) and ⟳ to regenerate columns.

## 7. Multiplayer

The server loads the same `mods/index.json` (same ids, recipes, mobs, systems, commands, worldgen). The welcome message
carries its mod list (`id`, `version`, a hash of the source). The client compares it with its own and says in chat when
they differ. Local mods (files, zips, folders) stay client-side. Editor changes from operators go to the server
(`wedit`), which applies and broadcasts them.

## 8. The editor and devtools (for building mods' structures)

Both need **Allow Cheats** (`src/cheats.js`), and so do the cheat commands: `/restore /gamemode /give /tp /time
/weather /gamerule /surface /structure /spawn /effect /enchant /xp /kill /fill /heal /dim /difficulty /ed /sel /undo
/redo`. `/help`, `/seed`, `/mods`, `/stats` and chat always work.

- You choose it when you begin a world (the ⚑ on the title screen, off by default) or later from the pause screen (⚑).
  Switching it on marks the world (`meta.cheatsUsed`, recorded; nothing is taken away, as in the classic game).
- Worlds from before the switch get it on.
- In multiplayer, operators have cheats and nobody else does (the server checks).
- The devtools also open on a developer page (`?dev`, localhost).


- **B** (creative, or op in MP) toggles the editor. **G** opens the palette.
- Tools: select ⬚ (LMB / RMB corners, drag a face with LMB), brush ✎ (sphere, cylinder, noise, smooth, raise/lower,
  paint; `[` `]` radius, Shift+`[` `]` height, C shape), paste ⎘ (ghost preview, LMB to paste), line ⇶ (LMB start,
  RMB clone along). N cycles the tools.
- Keys: F fill, H hollow, K walls, U replace (offhand or aimed block to held), Del clear, Ctrl+C / X / V, R / Shift+R
  rotate, M / Shift+M mirror, Ctrl+Z / Ctrl+Y undo/redo (64 steps, 4M blocks).
- Library (G, then ▤): save the clipboard, import `.json` / `.nbt` / `.schem`, export any of the three, and load mod
  structures. Chat commands: `/ed`, `/sel x0 y0 z0 x1 y1 z1`, `/fill <block>`, `/undo`, `/redo`.
- **F4** shows the inspector (block id, name, facing, light, aura, essence, biome, plan2d, block entity, creature AI and
  path) and the perf HUD (frame graph, p50/p95/p99, CPU per lap and GPU per pass from `perf.js`, calls, tris,
  streaming).
- **Shift+F4** opens the tools: overlays (chunk / section borders, light, aura, biome, paths), creatures, worldgen (the
  `terrain/params.js` switches and mod features, regenerate 1/9/25 columns), and world (teleport, time, weather, game
  mode).
- **`** (Backquote) opens the console. JS eval needs dev mode (`?dev`, localhost, or localStorage `ew-dev=1`). In scope
  are `game api B ed dev THREE sel() aim() here()`.

## 9. Testing a mod headlessly

```sh
npm run smoke                       # loads every mod in mods/index.json (listed-but-off ones too) from disk, checks tiles and worldgen
node --test test/modapi.test.mjs    # the API contract: registration, unload, isolation, deps, worldgen, the example mod
```

## 10. Content packs (textures, sounds, structures, lore)

Open the pause screen and press ▧ (Packs), or **drop a `.zip` or a folder anywhere on the game**. Packs stack: the
list runs from lowest to highest priority, so a pack lower down wins (move packs with ↑ ↓). Switch each one with ● / ○,
remove it with ✕. Every pack shows its author and licence, and the built-in Pixel Perfection CE tiles (CC-BY-SA-4.0)
are listed as a switchable pack too. Packs are kept in IndexedDB and come back next session. They apply live: the atlas
is rebuilt in place and nothing reloads. The code is in `src/packs/`.

**Classic (Java) resource packs** (`pack.mcmeta` and `assets/minecraft/...`):

- `textures/block/*.png` and `textures/item/*.png` are mapped to our tiles through the world importer's block map
  (`src/mcimport/blockmap.js`, the classic name to our block id to that block's tile per face):
  - faces: `_top`, `_side`, `_bottom`, `_front`, `_end`
  - lit variants: `_on`, `_lit` (`furnace_front_on` becomes our lit kiln front)
  - crop stages: `wheat_stage7`
  - doors and two-tall plants: `_top`, `_bottom`
  - liquids: `water_still`, `lava_still`
  - the colour families: wool, terracotta, concrete, glazed
  - our renamed blocks: `netherrack` is cinderstone, `end_stone` is palestone, ...
- Stairs, slabs and walls use their material's tiles, so they follow.
- 196 of 196 common vanilla texture names reach our tiles (`test/packs.test.mjs`).
- After loading, the pack row shows its **coverage**: how many of our block tiles got pack art (for example
  `116/961` for the PPCE subset we ship), and the names it could not place.
- Any resolution works: 32x, 64x and larger tiles are box-filtered down to 16x16, with crisp alpha edges. The atlas
  stays 16 px per tile.
- Animated strips (a height that is a multiple of the width) use their first frame. Our water and lava animate in the
  shader.
- Classic grey grass, leaves and vines get the classic default tint, and the grass side gets its overlay.
- `sounds/**/*.ogg` map to our sample families: `step/stone*` to `step_stone`, `dig/wood*` to `dig_wood`,
  `random/explode*` to `explosion`, ...
- Ignored: `models/`, `blockstates/`, `lang/`, `shaders/`, `font/`, entity textures, and every script.

**Our own packs**:

```
pack.json              { "format": "emberwild-pack", "id": "my-pack", "name": "My Pack", "author": "...", "licence": "CC0-1.0", "version": "1", "url": "..." }
textures/<tile>.png    any of our atlas tile names (the devtools inspector shows a block's name; tiles are <name>, <name>_top, item_<name>, ...)
sounds/<sample>_0.ogg  our sample names (assets/sfx/manifest.json: step_stone, dig_wood, explosion, door_open, ...), several = random pick
structures/*.json|nbt|schem   editor library and /structure <name>
lore/*.json            { "title": "...", "text": ["page", "page"] } (one object or a list): tablets
mods/*.js              offered on the Mods screen, switched off until you switch them on
LICENSE.txt            shown when pack.json has no licence
```

**Safety:** only data is read from a pack: PNG, OGG, WAV, JSON, mcmeta, NBT, schem, txt and md. Nothing in a pack
runs. A pack's `mods/*.js` load only as mods you switch on yourself.

**Multiplayer:** put the zips in `packs/` next to `mods/` and list them in `packs/index.json` as
`{ "packs": ["my-pack.zip"] }`. The server serves them at `/packs/<file>` and names them (with a hash) in the welcome.
A client fetches and adds the ones it lacks, and switches on the ones it has. `EW_MP_PACKS=0` lists none.
