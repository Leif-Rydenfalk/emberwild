# Emberwild

An original voxel survival sandbox that runs in the browser (three.js, no build step). It has three realms, an eight-chapter story, crafting, smelting, enchanting, house building, mobs and a boss. Mods hot-reload while you play.

STATUS: playable iteration v1 (2026-11-26). Served from foreman-ops-1 on the tailnet: `http://127.0.0.1:8765/` (latest) and `http://127.0.0.1:8765/_iter/v1/` (snapshot).

## Play

Click to capture the mouse. WASD moves, Space jumps, Shift sneaks (it keeps you from walking off edges), and Ctrl or double-tapping W sprints. Left mouse mines or attacks, right mouse places or uses, middle mouse picks a block. 1-9 or the mouse wheel selects a hotbar slot. E opens the inventory, Q drops an item (Ctrl+Q drops the stack), T opens chat, / starts a command, F3 shows debug info, F1 hides the HUD and Esc opens the menu. In creative mode, double-tap Space to fly.

The tracker in the top-right corner shows your current quest. Read the waystone tablet at the shrine where you wake.

URL options: `?autoplay` starts a fresh world straight away, `&seed=123`, `&mode=creative`, and `&world=<name>` loads a saved world.

## What is in it

- **World:** chunked 16x16x128 terrain generated in a Web Worker. Biomes are plains, forest, birch forest, pine, snow, desert, ocean, beaches and mountains. There are spaghetti and cheese caves, lava lakes, ores (coal, iron, gold, azurite, skycrystal), trees, flowers, cactus, reeds, pumpkins, and waystone shrines that hold lore and loot.
- **Realms:** the Overworld; the Ember Realm (cinderstone caverns, a lava sea, sunshard, ember quartz, ashsoil and bastion bridges); and the Void Isles (floating palestone islands, obsidian spires topped with void crystals, and the Hollow Warden boss).
- **Lighting:** sky light and block light are flood-filled per chunk, with smooth lighting and ambient occlusion per vertex. Torchlight is warm and flickers, the sky fills shadowed sides, and a vibrance pass and bloom on emissive blocks are adjustable. There is a day/night cycle with sun, moon, stars and drifting clouds.
- **Movement:** a fixed 20-tick physics step. Walking is 4.3 blocks/s, sprinting 5.7, sneaking 1.4, and the jump apex is 1.25 blocks. Includes sprint-jumping, sneak edge-guard, step-up onto slabs and stairs, swimming, ladders, ice slip, ashsoil slow and creative flight.
- **Survival:** health, hunger and saturation, regeneration, fall damage, drowning, lava, cactus, armor, XP and levels, death and respawn, and beds that set your spawn and skip the night.
- **Crafting:** 83 shaped and shapeless recipes, including tools in four tiers, armor, building blocks, stairs, slabs, doors, fences, panes, ladders, beds, chests, kilns, bows and arrows, books and dyes.
- **Kiln:** smelting with fuel. **Arcane table:** three enchantment offers, scaled by nearby bookshelves (Swiftdig, Bounty, Endurance, Keen Edge, Flamebrand, Thrust, Spoils, Power, Flame, Warding, Featherstep, Gills).
- **Farming:** a hoe, farmland and wheat in four growth stages. Saplings grow into trees, grass spreads, and reeds and cactus grow.
- **Mobs:** Woolback, Snoutling and Cluckling (passive); Mirewalker, Bone Archer, Crawler, Bloomer and Voidling (hostile); Cinder Imp and Magma Blob (Ember Realm); and the Hollow Warden (boss). Mobs have walk and attack animations, knockback, burning, drops and spawning rules.
- **Story:** "The Fading Dawn", eight chapters plus an epilogue, told through tablets, chapter cards and a quest journal.
- **Audio:** all synthesized with Web Audio. That covers material footsteps and digging, mob voices, combat, portals and a generative soundtrack whose mood follows the realm.
- **Textures:** all painted in code, a 16x16 pixel atlas with no image files.
- **Saves:** IndexedDB, storing only the chunks you changed plus world metadata. The game autosaves every 30 s.

## Modding

See [MODDING.md](MODDING.md). Drop a file into `mods/`, list it in `mods/index.json`, and it loads within 2 seconds, while you play.

## Layout

| file | role |
|---|---|
| `src/blocks.js` | block and item registry (ids shared with the worker) |
| `src/textures.js` | procedural texture painters, atlas |
| `src/worldgen.js` | Overworld, Ember Realm and Void Isles generators |
| `src/worker.js` | chunk generation, light flood fill and meshing (Web Worker) |
| `src/world.js` | chunk streaming, edits, lighting shader |
| `src/physics.js` | swept AABB collision, raycasts |
| `src/player.js` | movement physics, survival stats, inventory |
| `src/entities.js` | mobs, AI, projectiles, drops, boss |
| `src/main.js` | game loop, input, mining and placing, portals, kilns, commands, saving |
| `src/ui.js`, `style.css` | pixel UI |
| `src/story.js`, `src/enchant.js`, `src/recipes.js`, `src/audio.js`, `src/sky.js`, `src/mods.js`, `src/save.js` | the rest |

There is no build step. Edit a file and reload. three.js r170 is vendored in `vendor/`.
