# Emberwild

An original voxel survival sandbox that runs in the browser (three.js, plain ES modules). It has three realms, a world that holds the ruins of a story that has already happened, crafting, smelting, enchanting, trading tables, house building, mobs and two bosses. Far terrain is drawn as LOD out to 16 km. Mods hot-reload while you play.

STATUS (2026-11-26): the shipped build is **v3**, served from foreman-ops-1 on the tailnet at `http://127.0.0.1:8765/emberwild/`. That path is a symlink to `_iter/v3/`, and older snapshots stay in `_iter/` (v1, v2, v2.1, v2.2, v3). The next release is **v0.3**: every mechanic of the genre, with our own names and content. See [Features (status)](#features-status) and [Roadmap (v0.3)](#roadmap-v03).

This README is the single source for features, plan and architecture. Update it in place and do not add parallel plan files. [MODDING.md](MODDING.md) is the modder's reference.

## Play

Click to capture the mouse. WASD moves, Space jumps, Shift sneaks (it keeps you from walking off edges), and Ctrl or double-tapping W sprints. Left mouse mines or attacks, right mouse places or uses, and middle mouse picks a block. 1-9 or the mouse wheel selects a hotbar slot. E opens the inventory, F swaps the held item with the offhand, Q drops an item (Ctrl+Q drops the stack), T opens chat, / starts a command, L opens the advancements, F3 shows debug info, F1 hides the HUD and Esc opens the menu. In creative mode, double-tap Space to fly.

Inventory screens work like the classic ones: click outside the panel to throw the carried stack (right click: one), drag to split (left: evenly, right: one each), shift-click to quick-move (armour to its slot, hotbar and main inventory swap when no container is open, the crafting result crafts as many as fit), double-click to gather, the wheel over a slot moves one item, and over a slot 1-9 swaps with that hotbar slot, F with the offhand and Q (Ctrl+Q) drops. Bundles merge: drop one bundle on another (right click: one stack), shift-click a bundle into another, double-click gathers all bundles, and shift-click stows small things in a bundle with room (option). Middle click on a block selects or swaps it in from the inventory. In creative, E opens icon tabs with search; the chest tab leads to armour and crafting. Options add Hotbar Refill (off, as classic) and an Auto GUI scale. The item watchdog (ui.js watch) guards every slot action; test/ui-slots.test.mjs runs 10k random actions against it.

There is no quest list. Milestones appear on the advancement screen (L) once you earn them, and the story is in the world: tablets, reading stands, ruins and loot.

URL options: `?autoplay` starts a fresh world straight away. Add `&seed=123`, `&mode=creative`, or `&world=<name>` to load a saved world, and `&debug` to open with the debug overlay.

Build and publish: `npm run build` bundles into `dist/`. `V=v4 npm run publish` snapshots the build into `_iter/v4/` and points `emberwild/` at it. Open clients notice the new `version.txt`, save, and reload onto it.

## Features (status)

Snapshot of 2026-11-26 22:40. The checklist is the full feature set of the genre: what things do, how they combine, drop odds and progression. Our names are always our own. Evidence is `file:line` or `file:function (line)`. Line numbers drift while builders edit, so the function name is the stable part.

Status values: **have** means it works in game. **partial** means data, a block or a UI exists but the mechanic is incomplete or not wired. **missing** means nothing exists yet.

Counts: **have 303 / partial 7 / missing 0** (310 rows).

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
| Taming and pets (sit, follow, defend) | have | animals.js feed (bone 1/3, fish 1/3, horse temper) through main.js use onUseEntity, AI.pet (follow, teleport, sit, defend); pets saved by the system and never despawned (entities.js tick) |  |
| Riding and saddles | have | systems/parity/vehicles.js: a saddle on a tamed horse or an ash strider (kept by animals.js KEEP / the parity save, dropped on death); use rides (game.mount), the seat follows the mount (HOOKS.playerMove), sneak gets off; mounts persist |  |
| Leads and fence tying | have | animals.js useOnAnimal/tickLeash (pull past 4, break past 10), lead on a fence ties | |
| Shearing with wool regrowth | have | animals.js shear (1-3 wool of its colour), graze (eats grass, regrows) | |
| Dyeing sheep | have | animals.js dye: any item with `dye: <colour>` (WP7's 16 dyes) | |
| Milking | have | animals.js: bucket on lowhorn/craghorn -> milk bucket (main.js use asks onUseEntity first), drinking clears effects |  |
| Egg laying and throwing | have | animals.js: cluckling egg every 5-10 min, thrown egg hatches 1/8 (1/32 of those four) | |
| Fleeing when hurt | have | entities.js:170,237 | |

### Fishing

| feature | status | evidence | our name |
|---|---|---|---|
| Fishing rod, bobber, bite timing | have | fishing.js Bobber, cast/reel, biteDelay 5-30 s minus 5 s per `ench.lure` | |
| Loot tables (fish, junk, treasure) and luck enchant | have | fishing.js LOOT, rollCatch, categoryOdds (85/10/5, Deepluck and the luck effect shift junk -1.95, treasure +2.1 per level); treasure gear and books enchanted at level 30 with treasure kinds (enchantAtLevel); 1-6 XP as orbs | Spiral Shell |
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
| Dormant villages woken by players | have | villagers/revive.js + index.js: every village ruin is a dormant settlement with 0-3 hidden survivors; it lacks what its fate took (fire: light, beds, food; plague: cleansed ground, food, light; siege: defence, a bell, light; withering: food, cleansed ground, beds; abandoned/haunted: light, a bell, beds). Supplied (torches, a bed, food thrown down by the well, a hearth bell, a warm unshadowed field, hostiles cleared), it wakes a stage at a time: still, stirring (out of hiding, wary, no trade), trading, rebuilding (the ruined houses restored block by block from the village's own structgen plan, `site.restore` in structgen/village.js), alive | |
| Trade kicks life, the realm spreads | have | villagers/index.js FOLK_HOOKS.trade + realm.js: each trade adds to prosperity (bounded +0.25), joins the place to the trader's realm and is light for the world arc; prosperity tiers set gear (none, leather, chain, iron, skycrystal), guards (more, harder hitting), house size and stone, room for more trades and the tier newcomers start at (journeyman at most); thriving places found daughter hamlets 60-110 blocks out and join them by road; realm strength feeds the arc and resists raids. Classic prices and XP unchanged | realm |
| Shadow and neglect | have | villagers/arc.js shadowAt + revive.js declineHour: under the arc's shadow an undefended place is raided when a player is near (raids.js g.raids.start) and otherwise declines (food, stores, folk leave) until it falls still again | |
| Multiplayer: shared settlements, reputation per player | have | mobs/folk.js gossipV/gossipOf/tradeRep take a player key (pidOf: the session key; single player keeps the one record); villagers run once a game tick however many players tick it, and count every player for nearness | |
| Far settlements grow | have | villagers/sim.js: unwatched settlements run coarse hours (gather, eat, builders pay for steps that are placed on the next visit), also for the real time the game was closed (saved timestamp), at most 72 hours caught up; everything persists in the folk and villagers systems | |

### Raids and raider threats

| feature | status | evidence | our name |
|---|---|---|---|
| Raider camp structure (outpost analog) | have | structures.js SPECS raider_camp (~735), LOOT | raider_camp |
| Raider mobs (archer, axe, caster, summoned spirits, siege beast) | have | mobs/raiders.js reaver, reaver_captain, cleaver, hexwright, rift_wisp, ironhorn; bog_crone in mobs/hostile.js | Reaver, Cleaver, Hexwright, Rift Wisp, Ironhorn |
| Omen and raid waves on settlements | have | raids.js waveComposition, waveCount (easy 3, normal 5, hard 7, +1 strong omen), Raid state machine; omen from a captain kill; hero after a win | the omen, hero |
| Manor (mansion analog) with residents | have | structures.js SPECS manor, structgen/manor.js (L/U/T/H/block plans, portico, hedged forecourt and fountain, stable, cellar or ritual chamber); mobs/raiders.js places cleavers and a hexwright once per manor | manor |
| Patrols | have | raids.js patrolRoll (after 5 days, every 10 min, 20%, open land), captain + 1-4 reavers | |
| Empire seats (woodland-mansion analog, huge, living) | have | structgen/empire.js planEmpireSeat + empire_rooms.js; structures.js STORY_SITES empire_seat (cell 9000, minDist 2500, FOOT 84); mansion / citadel / cathedral archetypes; throne room, war room, great hall, armoury, barracks, forbidden library, alchemy, ossuary, summoning circle (the heart), cells below, withered garden, skull-pillar wall and gatehouse or curtain walls; dark field at the heart 0.69-0.72, throne 0.61-0.63, rooms mean 0.57-0.59 (a manor 0.007) | empire seat |
| Pillager outposts and forward camps | have | empire_outpost (static, cell 3600, minDist 1200: tower with war standard, palisade, cages) and war_camp (raised by the empire toward its target, built in the world when a player first comes near) | outpost, war camp |
| Active empires (armies, outposts, patrols, raids on homes and hamlets) | have | src/empires/sim.js (hourly strategic tick: gather, recruit, notice targets by worth and nearness, camps, patrols, march, omen, raid or spoil, setbacks, fall), src/empires/index.js live glue; four powers in src/empires/lore.js | the Hexwright Conclave, the Silt Throne, the Unbelled Host, the Shuttered Court |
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
| Hot-realm neutral traders and beasts (piglin, hoglin, strider analogs) | have | mobs/realm.js ember_haggler (gold barter, barterRoll; group anger), cinder_boar, ash_strider on lava (def.mount for WP6) | Ember Haggler, Cinder Boar, Ash Strider |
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
| Gliding wings and rocket boost | have | systems/parity/vehicles.js glideHook: drift wings worn in the chest slot; jump in mid-air to glide with the classic lift and dive formula, a low box, wall hits hurt, 1 wear per second; a sky rocket used in flight boosts (classic 0.1 + pull toward 1.5 b/t for 22 ticks); rockets also load a crossbow; recipe paper + blast powder | drift wings, sky rocket |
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
| Candles | partial | content/parity.js 374-380 + systems/parity/wonders.js: candles are placed unlit, stack 1-4 on a cell, a flint striker lights them (light 3 per candle, classic), a bare hand puts them out, they drop as many as stood there; the 16 dyed colours still need 128 block ids (none left below 4000: 680-759 flora, 880+ magic, 2100-3999 importer) | candle |
| Heads and skulls | have | content/parity.js 370-373 mirewalker head, bone archer skull, bloomer head, crawler head (+ ash skull): dropped when a charged bloomer's blast kills that mob (systems/parity/wonders.js), placed by clicking a block, worn in the helmet slot | Ash Skull, heads |
| Lanterns and lamps | have | blocks.js:99,155,164,192 | glow lamp, old lantern, ember lantern, tide lantern |
| Bells | have | gameplay_blocks.js:48 hearth_bell; mobs/folk.js UI_SCREENS.bell rings it: folk go home, raiders within 48 are marked | Hearth Bell |
| Decorated pots from sherds | have | systems/parity/wonders.js: four potsherds or bricks in a diamond make a painted urn; use an item on an urn to put one stack in it (BE, spills when broken) | Painted Urn |

### Light, beacons, music

| feature | status | evidence | our name |
|---|---|---|---|
| Block light and sky light flood fill, smooth light, AO | have | light.js, worker.js | |
| Held light (torch in either hand) | have | main.js render (~375) | |
| Light sources set | have | torch, glow lamp, jack lantern, sunshard, crystals, glowcap (blocks.js) | |
| Beacon: pyramid tiers, two powers, sky check | have | main.js beaconLevels (912), tickBeacons (921), ui.js beaconScreen (516), recipes.js:85 | Beacon (Triad Star core) |
| Underwater power shrine (conduit analog) | have | content/parity.js 366 conduit (8 spiral conches around a heart of the tide) + systems/parity/wonders.js conduitFrame/conduitTick: in water with the 3x3x3 around it water, the three 5x5 tidestone rings count (16 to wake); every 2 s, swimmers within floor(frame / 7) x 16 get water breathing, night sight and haste for 13 s; a full frame (42) strikes a hostile in water 4 per 2 s | conduit |
| Jukebox and music discs | have | decor.js jukeboxUse + discTune: 4 discs with our own seeded modal tunes and distance falloff; discs are crafted from coal around a relic | Disc of the Hush, of Old Coin, of Embers, of the Tide |
| Generative soundtrack by mood | partial | audio/music.js is dormant: music is off (Leif: "no music for now", main.js musicEnabled) | |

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
| Mods with hot reload | have | mods.js, MODDING.md | |
| Multiplayer | have | server-mp/ (headless authoritative server, ws, persistence, ops) + src/net/client.js (connect glyph on the title, avatars, block and waterlog sync) |  |

### World generation, realms

| feature | status | evidence | our name |
|---|---|---|---|
| 22 biomes, including 3 magical forests | have | worldgen.js BIOMES (31-51) | gloamwood, elderwood, veilwood |
| Rivers, lakes, oceans, mountains, caves | have | worldgen.js header (1-11), _base | |
| Ores by height band | have | worldgen.js _ores (476-499) | |
| Deep layers below the old floor, no bedrock | have | worldgen.js:344, blocks.js:209-225 | |
| Procedural trees and flowers per biome and seed | have | flora.js, flora/*.js | |
| Structures: castles, villages, homesteads, manors, mines, dungeons, ruins, story sites (battlefield, siege camp, plague pit, burned farmstead), tomb, jungle shrine, hut, snow dome, shipwreck, citadel, raider camp, sanctum, deep city, trail ruin, ruined gate, vaults, watchtower | have | structures.js SPECS/STORY_SITES, LOOT; src/structgen/* (see [Structures](#structures-structgen)) | |
| Hot-realm structures (hall, bastion) | have | structures.js:226, LOOT ember_hall, bastion | Ember Hall, bastion |
| End-realm structures (void city, void ship) | have | structures.js:233, LOOT void_city, void_ship | |
| Geodes, dripstone caves, lush caves | partial | cave_crystal and fungal_turf/giant fungus (blocks.js:214-219) | |
| Far LOD terrain to 16 km | have | lod.js:13, lodworker.js | |
| Three realms with own resources | have | worldgen.js DIMS, :683 (ember quartz, magma rock); void crystals, palestone | Overworld, Ember Realm, Void Isles |
| Unbounded height (16^3 sections by dim,cx,cy,cz) | partial | chunkstore.js sections; WORLD_H = 384 still fixed (world.js:12) | |

### Feedback, audio, options

| feature | status | evidence | our name |
|---|---|---|---|
| Particles for breaking, crits, portals, sparks | have | sky.js Particles, main.js breakBlock (~531) | |
| Particles for weather, potions, crops and animals | have | rain and snow (weather.js), crop growth and bone meal (farming.js), hearts (animals.js), burning (entities.js), splash and lingering flasks (alchemy), effect swirls in each effect's colour on mobs (systems/parity/wonders.js swirls), conduit, trial and vault bursts |  |
| Sounds per material and action | have | recorded CC0 samples (assets/sfx: Kenney Impact Sounds, RPG Audio, Interface Sounds and OpenGameArt CC0 packs, see assets/sfx/LICENSES.md; 241 Opus files, about 0.9 MB, lazy-loaded by category from /assets/sfx/): all 416 blocks map to 28 material families (audio/materials.js) and each family to step/dig/break/place samples (audio/samples.js MATERIAL_SAMPLES: grass, dirt, gravel, sand, stone, wood, snow, wool, ice, leaves, mud, metal, glass, water...); a random file per play (never twice in a row), +-4 % pitch, +-2 dB; sneak/walk/sprint and landing by fall height. Items and UI from samples too (audio/sfx.js SAMPLED: doors, chests, latches, coins, cloth and metal armour, splashes, hits, explosions near/far, bell, anvil, minimal UI ticks); soft synthesis only as the fallback before loading. Compressor and limiter on the master, UI on its own dry bus; `audio.note(inst, pitch, pos)` for note blocks. Proof: `node src/audio/reel.mjs` renders a 60 s reel to dist/audio-reel.wav; test/audio.test.mjs | |
| Mob voices | have | every one of the 54 mobs has a voice (audio/voices.js, 46 archetypes on vowel formants and breath noise); the sheep is a recorded CC0 baa, the others are soft synthesis at low level until fitting CC0 recordings are found (audio.js mob) | |
| Ambience and room acoustics | have | mostly silence: recorded CC0 loops at very low level (wind by altitude and openness, rain muffled under roofs, a stream at flowing water, shore waves at coasts, night crickets, cave drips), rare recorded birdsong in daytime forests, distant thunder (audio/ambience.js). Room acoustics (audio/acoustics.js): every 0.5 s 24 rays from the head measure enclosure, room size, sky and surface absorption per material; that drives pre-delay, decay, wet level and damping of a procedural convolution reverb on world sounds, crossfaded between two convolvers (outdoors dry, stone caverns long and dark, wooden rooms short and warm, wool dead, the deep city longer still) | |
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

| package | block ids | item ids |
|---|---|---|
| WP1 fluids/fire/weather | 650-679 | 1450-1469 |
| WP2 circuits/rails | 2000-2079 (680-759 went to flora compound cells; the engine's per-id tables must grow past 1024 first) | 1470-1499 |
| WP3 farming/animals/fishing | 760-819 | 1500-1569 |
| WP4 alchemy/stations | 820-859 | 1570-1639 |
| WP5 folk/raids/mobs | 860-879 | 1640-1679 |
| WP6 travel/storage | 880-919 | 1680-1729 |
| WP7 building/decor/rules | 920-999 | 1730-1799 |

4. **Block state** is encoded in ids, as doors and stairs already are (`id = base + state`). Liquids get one id per flow level. Waterlogging is a sparse side table in fluids.js, not an id per block.
5. **Tests first, in node.** Logic modules must import without `document` or three.js, as recipes.js, enchant.js, trades.js and effects.js already do. Each package adds `test/<pkg>.test.mjs` (run with `npm test`, which is `node --test test/*.test.mjs`) against `test/fakeworld.mjs`, a Map-backed `get/set/setMany/top` with unbounded y that WP1 writes in Phase 0. The box is heavily loaded, so the browser is used for one proof screenshot per package only: harness `node steps.mjs <url> <steps.json> <outdir>`, steps `[{name, wait, js, after, shot}]`, URL `?autoplay&mode=creative`, global `game`.

### Phase 0 hooks (lead session, before the packages start)

| hook | where | shape |
|---|---|---|
| Scheduled block ticks | main.js tick | `game.schedule(x, y, z, delayTicks, kind)` with a per-dim min-heap, drained each tick, max N per tick, persisted in `meta.sched` |
| Neighbour updates | main.js onBlockChanged (790) | `game.events.emit('neighbor', x, y, z, old, b)` for the changed voxel and its 6 neighbours |
| System registry | main.js constructor and tick | `game.systems = []`, where each item is `{ tick(game), randomTick?(x, y, z, id), save?(), load?(o) }`; packages push themselves |
| Block entity factory | main.js blockEntity (720) | `BE_TYPES[type] = () => ({...})`, plus `tickBlockEntities` dispatch by type |
| UI routing | main.js openBlockUI (738) | `default: UI_SCREENS[def.ui]?.(game, be, x, y, z)` |
| Mob AI registry | entities.js tick (~298) | `AI[def.ai]?.(e, ctx)` when no built-in branch matches; `MOBS` stays the def table |
| Entity kinds | entities.js | `entities.vehicles[]` (boats, carts, mounts) ticked after mobs; `rider` and `mount` fields on player and entity |
| Item use and hit | main.js use (596), attackOrMine (478) | items already have `onUse`; add `onUseEntity(ent)` and `onHitEntity(ent)` |
| Content import | new src/content/index.js | imported by gameplay_blocks.js (so worker and main both see it) |
| Per-mob effects | entities.js | `e.fx = new Effects(e)` with the effects.js API reused |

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
4. **Release v0.3:** all package tests green under `npm test` (`node --test test/*.test.mjs`), one browser proof per package, the README status table updated in place, then `V=v0.3 npm run publish`.

## World (lore)

A broken world whose story already happened. Between the Hush (the Void) above and the Ember below hung the Dawn Heart; every living thing carries a wick of its light that rises at death (the Round). The Keepers of Lumen drew the Heart down through lenses until it reddened; the Sundering (the Lens War, Keeper against Keeper, with the Bell-Thrones, Sun-Kept and Tide Court) ended when the Quiet One carried the Heart into the Void and became the Hollow Warden. Embers fell and kindled the Ember Realm, the sea rose, and the Greying followed: wicks with nowhere to rise sink as Soul Silt and drain the living (blight, plague pits, burned hamlets, the walking dead). The last Keeper host went below and burned; three of them became the Ashen Triad. Most places are ruins; a hamlet with a ringing bell or a manned castle is rare.

The game never explains any of this. It shows up only in places, objects and short worn inscriptions. All the data lives in `src/lore/` (pure data, no DOM; `test/lore.test.mjs`):

| file | holds |
|---|---|
| `world.js` | cosmology, 9 eras with what remains of each, peoples and factions, relations, catastrophes, Greying signs, places by biome and realm, deep strata as history, survival reasons, `ARC` |
| `magic.js` | light and dark polarity, souls and silt, what the hidden numbers of `src/magic.js` mean (`auraWord`), every UI rune glyph (`RUNES`, `readRunes`), enchantment and brewing origins, forbidden rites, how magic changes places |
| `bosses.js` | Hollow Warden, Ashen Triad, Listener, Elder Sentinels (origin, guards, signs, props, last words), lesser threats, the arc to the Heart, a one-line bestiary |
| `stories.js` | 251 templates over 30 structure kinds (`SIGNS` builder vocabulary, `KINDS` with aliases for structures.js names), `storyFor(kind, rng, ctx)` |
| `fragments.js` | about 540 inscriptions by place, era, people and topic, secret chains (`SECRETS`), name, place and title generators for 11 cultures, `fragmentFor`, `secretFor`, `wear` |

## Structures (structgen)

Leif: "create a structure generator and dungeon generator system and use it for mine ruins and structures and villages and houses and mansions and castles ... a medieval theme on all of this", "this is a broken world ... most is ruins", "very rare to meet something again ... everything you see should have a purpose. a story."

- **System** (`src/structgen/`): each instance is planned once (seeded by its id and the world seed) into a `Plan`: ordered, layered paint ops with world boxes, indexed by chunk. `plan.emit(sink, box)` runs only the ops touching a query box and clips every write to that box and to the op's own box, so a 16^3 section, a column and a whole build give identical blocks. Ops read only the voxel they write. Layers: 0 terrain (levelling, paths), 1 buildings, 2 overlays (vines, rubble, flooding).
- **Pieces**: `jigsaw.js` piece grammar (connectors, rotation and mirroring, occupancy collision, size/depth/count limits, caps); `dungeon.js` BSP rooms + tree corridors + loop edges, roles by graph distance; `arch.js` levelling with blended margins (terracing), foundations to the ground, gable/steep/hip/flat roofs with rafters on ruins, round/square/octagonal towers with spiral stairs, machicolations, cones and pyramids, curtain walls with walk, parapets, battered plinth, buttresses, string course, slits; `houses.js` one parametric house (storeys, jetty, wall style, roof, chimney, porch, rooms) and role generators; `interior.js` furniture sets per room type; `palette.js` biome x age materials and `Decay`.
- **Kinds**: castle (single or concentric wards, gatehouse with portcullis and drawbridge over a moat or ditch, keep with bartizans, great hall, throne room, library, chapel, bailey buildings, dungeon cells), settlement / village_ruin, homestead, burned_farmstead, manor, mine (headframe, timbered galleries, shafts, inclines, caverns, cave-ins), dungeon, Keeper tower / hall (and gutted keep, roofless chapel), battlefield, siege_camp, plague_pit.
- **Story**: `story.js` draws each instance's story from `src/lore` (`storyFor`), maps its physical signs to builder flags (breach, burn, plague door nails and grey rings, graves, overgrowth, flood, cave-in, altar) and uses its inscriptions and loot hints; `loreAt`/`lootAt` answer per piece (chest markers carry a room table, `LOOT_ROOM`). Living variants are rare (`LIVING`).
- **Scene elements**: `ELEMENTS` declares footprint, terrain needs, relations and joins per kind; `placeFromScene(element, {terrain, seed})` places a kind chosen by a region planner.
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

  Villages, mines and dungeons keep the rarer spacing of the broken-world premise (classic would be villages every ~544 blocks and dungeons several per square chunk area); this is a decision for the lead.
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
- **Budget**: one meter per tick for the folk's thinking and the settlements' upkeep (`BUDGET_MS` 0.25): over it, folk keep walking on their last decision and chores wait a tick; path searches (heap A*, 200 expansions, one search a tick) stop at 40% of it. Test: 30 folk in a working hamlet, 0.24-0.36 ms a tick mean in node on FakeWorld.

- **Dormant villages and waking** (`revive.js`): see the feature table. Each look (every 200 ticks while a player is near) moves the stage at most one step, so waking is seen to happen; losing a need lets it slip back one. A ruin with nobody hiding stirs at most until a survivor arrives; a stirring ruin draws survivors, a still one does not.
- **Realm** (`realm.js`): a player's realm is their home and every settlement they woke, founded or trade with (`vx.realm[playerKey]`). `tickRealms` sums each realm's strength every minute; it goes to the arc as light once a day and adds to each member's resistance to the shadow.
- **World arc** (`arc.js`): light is reported for trades, waking stages, daughter hamlets and the realm's daily strength, through whichever of `arc.light / arc.add / arc.report` the director offers (queued until it exists); shadow is read through `arc.shadowAt / arc.at().shadow / arc.shadow`. The director had not landed when this was written: the adapter is duck-typed.

Left to do: a first house plan still costs one 2-15 ms tick (houseSpec and palette; the rasterising is spread); far-away hours do not move items in chests until the next visit (the ledger catches them up then); bedrolls are carpets until a bedroll block exists.

## World arc and empires (src/world/arc.js, src/empires, structgen/empire*.js)

Leif: "we're fighting actively building empires who are gathering armies and preparing attacks and using evil forces and insane amounts of evil magic"; "The world progresses with the player/players. In the beginning it's mostly still and dead everywhere. Then forces start rising. You as the player revive colonies and trade and kick them into life. And also evil starts to spread. Works in multiplayer too."

- **The arc** (`src/world/arc.js`, one per world, saved, authoritative on the MP server, every player contributes): `stir` = milestones (home 0.06, iron 0.1, enchanting 0.08, Ember realm 0.18, Void 0.12, great boss 0.25, a woken hamlet 0.04) + 0.01 per day (at most 0.2). Gates: seats wake at 0.15; raids at 0.2 with a home and iron; campaigns after the Ember realm (0.45); full war after the great boss (0.75). Measured playthrough: day 1 0.01 (still), home day 2 0.08, iron day 4 0.2 (raids open), Ember + enchanting day 8 0.5, boss day 14 0.93. `light` grows from settled survivors, trades, woken villages, cleansed land, raids beaten; `shadow` grows while seats stand awake, from raids nobody stopped and corruption, and falls with cleansing, outposts destroyed and seats fallen. Each awake seat casts a front (160 blocks, +6/h x (0.4 + shadow), at most 1400) that withers the land round players inside it a little each hour and dims the sky (`shadowAt`); cleansing and beaten outposts push it back. Read it as `game.arc` (light, shadow, gates(), shadowAt(x, z)).
- **Dormant villages wake** when a player brings what they lack: a hearth bell, a bed, 3 lights, 4 crops or farmland, and no blight within 10 of the centre (`villageNeeds`, `lacks`); three folk arrive and the place becomes a settlement (villagers' `newSettlement`).
- **Seats** (`structgen/empire.js`, `empire_rooms.js`): one levelled ground (r 40-58), a main block (great hall + throne room; war room + forbidden library above), two wings and a rear wing round an inner court with the summoning circle (the heart: an altar, a cage, soul fires, skulls, flasks of the Elixir of Death), corner towers with cones and black banners, a spire and rose window for a cathedral, curtain walls and square towers for a citadel; cells below the great hall (ladder, flood-tested); a withered garden (dead duskwood, withered beds, bone urns, banner posts down the drive). Stones per power: gloomrock, bone, basalt, duskstone. Plan median 5 ms, sections 0.22 ms on average; 60-117k blocks. Unique: names, rulers and relics drawn per seat, the four powers on a Latin square of cells (no two neighbouring cells hold the same power). 16 x 16 km worlds hold about six seats, nearest 3.6-7.2 km from spawn; outposts nearest about 3 km.
- **Empires** (`src/empires/sim.js`, once per in-game hour, abstract): income (+ per outpost, x (1 + shadow), x morale), recruits (cap 8 + 4/day, x2 in campaigns), notice (home worth from its place field good and power, hamlets by folk; 5 km reach), camps every 36 h a 420-640 step toward the target (never within 600 of spawn or 140 of a home), patrols every 8 h from each camp, then a raid: march (500 blocks/h), omen 10 h, wait 24 h, then spoil if nobody came (corrupted patch and banners), rest 72 h. Threat = target danger (spawns.js dangerAt) + days awake/30 + players' power/2 + shadow/2; no raid while it is under 0.4 (a weak new player at spawn), omen levels 1-5 from it. Measured: a home at spawn with iron sees the first raid on day 8.8; 8 empires cost 2.5 ms per simulated day.
- **Live, near players only** (`src/empires/index.js`): seats and outposts found from the world plan around players; garrisons spawn at the rooms' posts while a player is within ~100 (seat up to 14 incl. the ruler warlord and gloom magi; outpost 5 with a reaver captain whose death gives the omen as classic); the heart broken (the court cage, an outpost's standard) sets the empire back; heart and ruler both gone and it falls. Raids spawn their waves 28-44 blocks from the target when a player is there; killing them wins: hero, Elixirs of Dawn and Life, banners down, empire morale and resources cut. Gloom magi curse (weakness, slowness, darkness, blindness), summon wisps or the risen dead, and cast a withering field that corrupts the ground. Peaceful or doMobSpawning off: nothing spawns and no raid starts; mobGriefing off: no banners, no corruption.
- **Cleansing** (`src/empires/corrupt.js`): withered grass, blighted soil, withered shrubs and bone piles are the corruption (the field reads them as decay and dark); bone meal (r 1), an Elixir of Life (r 3) or of Dawn (r 4) used on them turns them back; corruption never touches a voxel a player edited.
- Tests: `test/empires.test.mjs` (17: seat size, rooms, decoration, dark field, uniqueness, perf, cells reachable, outposts, strategy over days, gates, classic raid numbers, setbacks and fall, sim perf and save/load determinism, the arc playthrough, revival, corruption and cleansing, a live raid won with rewards, rules toggles, MP aggregation, garrison and fall); helper `test/empires-world.mjs`.

Left to do: the black banner and the soul anchor could carry their own dark emanation (aura builder); villagers could read `game.arc.light` for more survivors and repopulating ruins on their own; seats have no Ember/Void counterparts yet; an empire's own structures do not grow (only camps are raised); the live raid fights a home or hamlet but does not yet path through doors; Leif's next words on how much war he wants.

## Architecture

### Files

| file | role | owner now |
|---|---|---|
| `src/blocks.js` | block and item registry; ids shared with the worker; append only, never renumber | worldgen builder |
| `src/textures.js` | procedural painters, atlas | worldgen builder |
| `src/worldgen.js`, `src/flora.js`, `src/flora/*` | realms, biomes, ores, procedural plants | worldgen builder |
| `src/structures.js`, `src/structgen/*`, `src/content/medieval.js`, `test/structgen.test.mjs` | structure sites, loot and lore; the structure and dungeon generator | structures builder |
| `src/empires/*`, `src/world/arc.js`, `src/structgen/empire*.js`, `src/mobs/empire.js`, `test/empires*.mjs` | empire seats, outposts and camps; the strategic sim, live raids, garrisons, corruption and cleansing; the world arc (stir, light, shadow, gates, revival) | empires builder |
| `src/world.js`, `src/worker.js`, `src/chunkstore.js`, `src/light.js`, `src/physics.js` | chunk streaming, sparse sections, light flood fill, meshing, collision | engine builder |
| `src/save.js` | IndexedDB worlds and edited chunks | engine builder |
| `src/lod.js`, `src/lodworker.js` | far terrain quadtree (one `// LOD hook` in main.js) | lod |
| `src/main.js` | game loop, input, interaction, block entities, portals, beacons, commands, saving | lead session |
| `src/entities.js` | mobs, AI, projectiles, drops, bosses | lead session |
| `src/player.js`, `src/effects.js` | movement, survival stats, inventory, status effects | lead session |
| `src/ui.js`, `style.css` | pixel UI and screens | lead session |
| `src/advancements.js`, `src/story.js` | advancement tree; lore text | lead session |
| `src/recipes.js`, `src/enchant.js`, `src/trades.js`, `src/gameplay_blocks.js`, `src/magic.js`, `src/names.js` | recipes, enchanting, trading, workstations, hidden magic, display names | lead session (enchant.js and effects.js pass to WP4 in v0.3) |
| `src/magic/*`, `src/content/athanor.js`, `test/aura.test.mjs`, `test/essence.test.mjs`, `test/aura-scenes.mjs` | home aura: emanations, area field, whispers, per-instance essence, life growth, Athanor and elixirs, aspects vocabulary | home aura builder |
| `src/villagers/*`, `test/villagers-autonomy.test.mjs` | autonomous villagers: needs and scheduler, chores, survivors settling, hamlets and house building, store chests, dormant villages and waking, realm, shadow, claims, far and offline simulation (classic folk stay in src/mobs/folk.js) | villagers builder |
| `src/audio.js`, `src/sky.js`, `src/post.js`, `src/mods.js` | synthesized audio, sky and particles, post grade, mod host | lead session |
| `src/audio/*.js`, `assets/sfx/` | sound: material map, sample bank (samples.js), room acoustics (acoustics.js), mob voices, ambience, UI/item sounds, dormant music, an offline renderer and the reel script (offline.js, reel.mjs); the CC0 samples with LICENSES.md and manifest.json (the engine and node budget stay in `src/audio.js`) | sound builder |
| `src/mcimport/*`, `src/mcimport.js`, `src/mcimportworker.js`, `src/content/imported.js`, `test/mcimport.test.mjs`, `test/mcfixture.mjs` | world import: classic saves (1.12-1.21, folder or .zip) into an Emberwild world; NBT/Anvil/zip readers, block-state and item mapping, imported blocks 2100+ and items from 3999 down, full imported sections in IndexedDB `emberwild-imported` | world import builder |
| `server/` | Rust static server (`emberwild-serve`, port 8765) with player snapshots | lead session |

v0.3 packages add their own files (see [Roadmap](#roadmap-v03)). Do not edit a file you do not own. Ask its owner in your report instead.

### Frozen interface: worldgen (src/worldgen.js)

```js
export const CW = 16;            // chunk width
export const SEA = 120;          // sea level (overworld)
export const GEN_VERSION = 3;    // bump whenever generation changes; older saves keep the player, drop terrain
export const DIMS = ['overworld', 'ember', 'void'];
export class WorldGen {
  constructor(seed)
  generateColumn(dim, cx, cz)    // being replaced by per-section generation (dim, cx, cy, cz) for unbounded height
  lodSample(dim, x, z) -> { h, r, g, b, water }   // cheap, 2D noise only
  column(x, z) -> { h, biome, ... }               // debug overlay
  spawnPoint(dim) -> [x, y, z]
  loreAt(x, y, z, dim), lootAt(x, y, z, dim), structureAt(dim, x, z)
}
```
`WORLD_H = 384` and `idx(x, y, z) = x + (z << 4) + (y << 8)` are the current column layout and are on their way out. New code must not depend on them.

### Frozen interface: World (src/world.js), used by main.js, entities.js, physics.js, mods.js

`get(x,y,z)` (-1 = unloaded), `def(x,y,z)`, `set(x,y,z,b)`, `setMany(list)`, `top(x,z,from?)`, `skyExposed(x,y,z)`, `lightNear(x,y,z,r)`, `loadedAt(x,z)`, `key(cx,cz)`, `chunks`, `modified` (sparse player edits only, so a worldgen change can drop them cleanly), `remeshAll()`, `setDim(dim)`, `update(px,pz)`, `pump(ms)`, `rd`, `stats`, `blockListeners`, `uniforms`, `setAtlas(tex)`, `randomBlocks(cx,cz,n,fn(x,y,z,id))`. Game code never reads chunk arrays directly. With sections, `randomBlocks` visits the loaded sections of a column, and `top` searches down from a given y instead of a fixed ceiling.

### Saves

The world meta (player, advancements, block entities `be` keyed `dim:x,y,z`, flags, time) goes into the IndexedDB `worlds` store. Edited chunks go into `chunks`. A `GEN_VERSION` change drops terrain and block entities and keeps the player. v0.3 systems persist through the Phase 0 `save()/load()` on `game.systems`, inside the meta.

### Colour pipeline and look (look pass 2026-11-26)

One rule for every pass: colours are display values (sRGB-encoded, as painted) used raw. Textures are sampled raw,
light is a plain multiplier in that space (classic block-game lighting), the renderer writes raw
(`outputColorSpace` Linear), `THREE.ColorManagement` is off (src/post.js) so hex colours on materials, lights and
particles are raw too, and the grade (src/post.js GRADE) is the only curve.
- Exposure: noon sky light is calibrated so a top face in full sun gets exactly 1.0, so a block in the world
  matches its inventory icon (measured: CIEDE2000 0.15-0.65 for grass, stone, planks, dirt, crafting table; 1.4 on
  snow from the shoulder). Face shades top 1.0, z sides 0.8, x sides 0.62, bottom 0.5 everywhere (chunks, LOD,
  icons; mobs, hand and decor through the hemisphere + key light set in main.js), AO 1.0/0.82/0.68/0.56.
- Light by hour (src/sky.js MOODS): warm gold morning and evening, neutral noon, cool blue moonlight at a 0.25
  floor (readable), a near-black cave ambient; block light warm, a quarter desaturated (no orange neon).
- Things three.js lights (mobs, hand, particles) use `litAt` / `openLight` (src/sky.js) on the terrain's scale.
- Atmosphere: fog = sky horizon colour (the sky is exactly the horizon colour at and below 0), plus the sun's warm
  haze toward the sun and one aerial haze shared by chunks and LOD (`1 - exp(-d / 1400)`, 0.45 max, thinner high
  up). Underwater fog murky blue-green and darker at night; Ember Realm warm dark haze; Void cold purple.
- Grade: neutral split tone with a tiny warmth (Options: Look Classic / Warm / Cold), a hue-keeping shoulder from
  0.93 to 1.0 (no clipped snow or sand), a light vignette. Glow adds only light above 1.0 (soft knee), so lit
  snow, sand and clouds never lay a grey veil; emissive blocks, lava and the sun glow. No new full-screen pass.
- Vibrance defaults to 100% (the old 115% boost is migrated once to 100%, settings.lookV).
- Clouds (src/sky.js CLOUD_V/F): the classic flat layer of boxes at y 330, cells 12 x 4 x 12 from a 256 x 256
  tileable mask (40 % cover, rain closes it), drifting east. One instanced draw of a 64 x 64 grid around the camera;
  empty cells and inner side faces are dropped in the vertex shader (no CPU rebuild), opaque and depth-tested
  against the terrain, lit by the hour with face shading, faded into the sky colour of their direction toward the
  grid edge. Hidden underwater, in lava and when blind. The raymarched layer and its render target are gone, so
  perf.js `cloudScale` / `cloudSteps` no longer do anything.

## Performance

Measured on Leif's M1 MacBook (Chrome, 1440x749 at pixel ratio 1, rd 8) from the samples his browser posts every 10 s
(`saves/metrics.jsonl`). Run `node bench/optimize.mjs` for the ranked bottlenecks per build, `node bench/optimize.mjs --base v0.6 --cand v0.7`
to compare two builds, `node bench/health.mjs` for the last hour of load errors and perf (exit 1 when anything was reported).

| build | fps (median of samples) | frame p50 / p95 / p99 ms | main thread ms | GPU share (timer queries) | tris / calls |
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

Open, for the owners (from the same data):
- engine (`src/world.js`): draw `cutout` meshes (leaves, double-sided, alpha test) after opaque with `renderOrder = 1` so
  depth rejects hidden leaf pixels; offer the existing `MOBILE` shader path when the adaptive level reaches 4+; find the
  30 s with 0 chunks at world start (v0.6 ttfr 37 s).
- ops-1 root (one time, the largest remaining boot win): `modprobe tcp_bbr` and `net.ipv4.tcp_allowed_congestion_control = reno cubic bbr`
  (or `tcp_congestion_control = bbr` for the whole host) in `/etc/sysctl.d/`. BBR is far less hurt than cubic by the ~10% loss.
- mods (`src/mods.js`): the poll fetches `mods/index.json` and every mod with `cache: 'no-store'` every 2 s (920 pairs in one
  evening). Poll every 30 s outside `?dev`, or drop `no-store` so that the new 304s apply.
- entities: `world.brightnessAt` gives a grey scalar while the terrain multiplies by the `skyLight` colour (orange at dusk,
  blue at night) and `torchLight`; tint entities by the same colours to match.

## Modding

See [MODDING.md](MODDING.md). Drop a file into `mods/`, list it in `mods/index.json`, and it loads within 2 seconds, while you play.

There is no build step for development. Edit a file and reload. three.js r170 is vendored in `vendor/`.
