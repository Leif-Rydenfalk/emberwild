# Credits and licences

Emberwild's code, procedural pixel art (src/textures.js and the content painters), sounds synthesised in
`src/audio/`, worlds, lore and names are the project's own (Leif Rydenfalk).

## Third-party material

| what | where | author | licence |
|---|---|---|---|
| three.js r170 (renderer, post-processing passes) | `vendor/three.module.js`, `vendor/jsm/` | three.js authors | MIT (header in each file) |
| A few texture tiles (wool, fired clay, glazed tiles, plaster), harmonised into the atlas | `assets/textures/ppce/`, baked into `src/texture_pack_data.js` | XSSheep and the Pixel Perfection CE contributors | CC-BY-SA-4.0. Share-alike covers these tiles only. Details per tile: [assets/textures/LICENSES.md](assets/textures/LICENSES.md) |
| Recorded sound samples | `assets/sfx/` | Kenney (Impact Sounds, RPG Audio, Interface Sounds), rubberduck, TinyWorlds, Fantozzi, Corsica_S, ezwa, Joth, pauliuw, NenadSimic, AntumDeluge, Bashar3A, Kresiek, RandomMind and others on OpenGameArt; and Freesound sound authors (each listed with its page) | CC0 1.0. Source of every sample: [assets/sfx/LICENSES.md](assets/sfx/LICENSES.md), `assets/sfx/manifest.json` |
| Aetherplant procedural synth and its 123-sound catalogue (bow and arrows, heavenly sounds, combat and magic, block materials, footsteps, weather beds, birds, drums) | `core/src/synth.rs`, `src/audio/aetherplant*.js`, `src/audio/catalog.js` (from github.com/Leif-Rydenfalk/aetherplant `web/js/catalog100.js` at 9bc4989) | Leif Rydenfalk (Aetherplant) | the project's own |
| Monocraft font | `vendor/fonts/Monocraft*.otf` | Idrees Hassan | SIL Open Font License 1.1 ([vendor/fonts/MONOCRAFT-OFL.txt](vendor/fonts/MONOCRAFT-OFL.txt)) |
| Pixelify Sans, Silkscreen fonts | `vendor/fonts/*.woff2` | Stefie Justprince (Pixelify Sans), Jason Kottke (Silkscreen), via Google Fonts | SIL Open Font License 1.1 |
| esbuild (build only) | `node_modules/` | Evan Wallace | MIT |

Attribution for the share-alike tiles, as the licence asks: "Pixel Perfection by XSSheep and the Pixel Perfection CE
contributors, CC-BY-SA-4.0".
