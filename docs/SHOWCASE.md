# World import showcase

Openly licensed classic-game worlds and builds that Emberwild's importer (`src/mcimport/`) was tested on. We only
use material whose licence explicitly allows redistribution and derived screenshots. Every source is listed with
its licence and authors.

## Worlds

Source: [OvercastCommunity/CommunityMaps](https://github.com/OvercastCommunity/CommunityMaps) at commit
`4f20b06d3741c2165bdc438fb0845285c6cfddae`. The repository is licensed **CC BY-SA 4.0** (its `LICENSE.md`).
Screenshots of these maps are adaptations, so they are shared under CC BY-SA 4.0 too, with the credits below.

| Map | Authors (from the map's `map.xml`) | Format | Chunks | Blocks | Coverage | Import time (node, ops-1 under load) |
|---|---|---|---|---|---|---|
| Medieval Village (`dtcm/medieval_village`) | StanleyTheCow, mariogoat, FbprZ7 | Anvil, 1.12 numeric ids | 29 | 29,678 | 100% | 0.28 s |
| Nordic Village (`koth/nordic_village`) | killtrixy, k6ren, Tundren | Anvil, 1.12 | 67 | 259,539 | 100% | 0.22 s |
| Cherry City (`ctf/cherry_city`) | Minuyo, Alphaboy98yt | Anvil, 1.12 | 90 | 102,623 | 100% | 0.33 s |
| Bodiam Castle (`other/bedwars/bodiam_castle`) | _Pear, Santiagx, _iMan, Wesdial | Anvil, 1.12 | 80 | 174,251 | 100% | 0.11 s |

Coverage is the share of non-air blocks that map to an Emberwild block (not to a placeholder).
These maps also came across with 258 signs (text kept) and 119 containers (contents kept).

## Structures

Source: [PrismarineJS/prismarine-schematic](https://github.com/PrismarineJS/prismarine-schematic), test files,
**MIT** licence (Copyright (c) 2020 PrismarineJS).

| File | Format | Size | Blocks | Coverage |
|---|---|---|---|---|
| `smallhouse1.schem` | Sponge v2 | 21×28×20 | 3,201 | 100% |
| `viking-house1.schematic` | MCEdit (legacy ids) | 23×35×23 | 2,492 | 100% |
| `worldedit-v3.schem` | Sponge v3 | 16×4×16 | 1,016 | 99.2% (turtle eggs have no equivalent yet) |

## Screenshots

`docs/img/import-panel.png` shows the import panel after Medieval Village came in. It lists chunk count,
coverage, time, speed and every unmapped block, which here is none (✓).

In-world shots (aerial, street and blend border) are scripted. The script drops the .zip on the title glyph,
imports it, enters the world, then places the camera.

These shots could not be rendered on ops-1 on 2026-11-27. The host was at load 66–93 with under 1 GB free, and
headless Chromium (SwiftShader WebGL) crashed while the world was drawing. Rerun on a free host:

```sh
host-room demo ew-shots --cpu 300% --mem 3G -- node bench/import-shots.mjs <port> medieval_village.zip docs/img/medieval
```

## Reproduce

1. Run `git clone --filter=blob:none --no-checkout https://github.com/OvercastCommunity/CommunityMaps`, then
   sparse-checkout the map folders. Zip a folder, or drop the folder itself on the ᛟ glyph on the title page.
2. For structures, drop a `.nbt`, `.schem`, `.schematic` or `.litematic` file on the game window. Then use
   **R** to turn it, **M** to mirror it, **[ ]** to raise or lower it, **⏎** to place it and **Esc** to cancel.
