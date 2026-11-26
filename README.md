# Emberwild

An original voxel survival sandbox that runs in the browser (three.js, plain ES modules). It has three realms, a world that holds the ruins of a story that has already happened, crafting, smelting, enchanting, trading tables, house building, mobs and two bosses. Far terrain is drawn as LOD out to 16 km. Mods hot-reload while you play.

STATUS (2026-11-26): the shipped build is **v3**, served from foreman-ops-1 on the tailnet at `http://127.0.0.1:8765/emberwild/`. That path is a symlink to `_iter/v3/`, and older snapshots stay in `_iter/` (v1, v2, v2.1, v2.2, v3). The next release is **v0.3**: every mechanic of the genre, with our own names and content. See [Features (status)](#features-status) and [Roadmap (v0.3)](#roadmap-v03).

This README is the single source for features, plan and architecture. Update it in place and do not add parallel plan files. [MODDING.md](MODDING.md) is the modder's reference.

## Play

Click to capture the mouse. WASD moves, Space jumps, Shift sneaks (it keeps you from walking off edges), and Ctrl or double-tapping W sprints. Left mouse mines or attacks, right mouse places or uses, and middle mouse picks a block. 1-9 or the mouse wheel selects a hotbar slot. E opens the inventory, F swaps the held item with the offhand, Q drops an item (Ctrl+Q drops the stack), T opens chat, / starts a command, L opens the advancements, F3 shows debug info, F1 hides the HUD and Esc opens the menu. In creative mode, double-tap Space to fly.

There is no quest list. Milestones appear on the advancement screen (L) once you earn them, and the story is in the world: tablets, reading stands, ruins and loot.

URL options: `?autoplay` starts a fresh world straight away. Add `&seed=123`, `&mode=creative`, or `&world=<name>` to load a saved world, and `&debug` to open with the debug overlay.

Build and publish: `npm run build` bundles into `dist/`. `V=v4 npm run publish` snapshots the build into `_iter/v4/` and points `emberwild/` at it. Open clients notice the new `version.txt`, save, and reload onto it.

## Features (status)

Snapshot of 2026-11-26 22:40. The checklist is the full feature set of the genre: what things do, how they combine, drop odds and progression. Our names are always our own. Evidence is `file:line` or `file:function (line)`. Line numbers drift while builders edit, so the function name is the stable part.

Status values: **have** means it works in game. **partial** means data, a block or a UI exists but the mechanic is incomplete or not wired. **missing** means nothing exists yet.

Counts: **have 205 / partial 39 / missing 53** (297 rows).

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
| Bouncy and sticky blocks | missing | | |
| Crawl and swim pose (one-block gaps) | missing | | |
| Water currents and bubble columns that push | have | fluids.js applyCurrent, Fluids.tick; bubble columns over ashsoil (rise) and magma rock (sink) | bubble rise, bubble sink |
| Hunger gating sprint (food > 6) | have | player.js:119 | |

### Blocks and materials

| feature | status | evidence | our name |
|---|---|---|---|
| Block registry with shapes (cube, cross, boxes, liquid, portal) | have | blocks.js registerBlock (21-37) | |
| Stone, soil, sand, clay and deep-layer families | have | blocks.js:52-245 (duskstone, gloomrock, umbral, abyssal basalt, primeval) | duskstone, gloomrock |
| Wood families (logs, leaves, planks) | have | blocks.js:90-95,137-185; flora.js (procedural families, ids 400-599) | amberwood, duskwood, canopy, gloam, elder, veil |
| Plank recipes for every wood | have | building.js addRecipes: log -> 4 planks for all 28 families with planks (built-in + flora); every planks counts in the shared planks recipes and as fuel; gloam, elder and veil logs have no planks block | |
| Stairs and slabs for every material | partial | building.js PLAN slabs10: slabs for 10 more materials (sandstone, bricks, cobblestone, birch, pine, duskstone bricks, polished duskstone, mud, ember and pale bricks); stairs for 8 more materials are in PLAN (stairs8) but wait for block ids | |
| Walls and fence gates | have | building.js PLAN walls (cobblestone, stone brick) and gate (id = base + axis*2 + open); decor.js attachBehaviours places by facing and toggles | oak fence gate |
| Trapdoors | have | building.js PLAN trapdoor (closed + 4 open facings, climbable when open), decor.js toggle; oak only | oak trapdoor |
| Doors | partial | blocks.js:135-141, main.js toggleDoor (685): oak only | |
| Glass, panes, stained glass | have | blocks.js glass and pane; 16 translucent stained glass colours (building.js PLAN stained_glass), 8 glass + dye | |
| Directional placement (logs by axis, furnace facing) | partial | only stairs and doors face the player, main.js use (~650) | |
| Hardness, correct tool and tier harvest | have | main.js breakInfo (512) | |
| Support-dependent blocks pop off (plants, torches, cactus stacks) | have | main.js breakBlock (~539-547) | |
| Gravity blocks (sand, gravel, red sand) | partial | main.js onBlockChanged (790) and tickFalling (795): they drop instantly, with no falling entity, no damage and no landing rules | |
| Silk-touch harvesting | have | main.js breakBlock: Gentlehand makes a block with another drop (ore, glass, leaves, stone) drop itself, no XP | Gentlehand |
| Fortune-style extra drops | have | main.js breakBlock (~557) | Bounty |
| Ore blocks of all tiers | have | blocks.js:14-18,121-126,220-225 | azurite (lapis), skycrystal (diamond), heartstone |
| Copper-like metal | partial | content/building.js copper_ore (smelts to copper_ingot), copper block from 2x2 ingots; worldgen does not place copper_ore yet | copper |
| Concrete-like and powder-to-solid blocks | partial | building.js powderSets + decor.js onNeighbor turn powder into concrete next to water; the 32 blocks are in PLAN but cut until more block ids exist | |
| Terracotta-like coloured clay | have | blocks.js:128-132 | fired, rust, cream, umber, rose clay |

### Tools, weapons, armour

| feature | status | evidence | our name |
|---|---|---|---|
| Tool kinds (pickaxe, axe, shovel, sword, hoe) | have | blocks.js TOOL_KINDS (~293) | |
| Tool tiers | partial | blocks.js TIERS (~286): wood, stone, iron and skycrystal; no gold tier, no top upgrade tier | |
| Durability, wear and break | have | player.js damageHeld (59-68) | |
| Armour slots and armour points | have | player.js:69,75-78; ui.js:343 | |
| Armour tiers | partial | blocks.js ARMOR (~299): iron and skycrystal only; no leather, mail or gold; no toughness | |
| Melee critical hits (falling) | have | main.js attackOrMine (~489) | |
| Attack cooldown and sweep attack | partial | main.js attackOrMine: a grounded, walking sword hit sweeps mobs within 1.5 of the target (1 + Wide Arc share); no attack cooldown |  |
| Bow with charge | have | main.js releaseBow (706), entities.js shoot (151) | |
| Crossbow | missing | | |
| Thrown spear-like weapon | missing | | |
| Shield blocking | missing | offhand exists (player.js:23) | |
| Shears | missing | | |
| Fire starter | have | blocks.js:251, main.js use (~624) | Flint Striker |
| Spyglass | missing | | |
| Totem-like death save | have | player.js useKnot (from hurt): an undying knot in either hand is used up, 1 hp, effects cleared, mend II 45 s, absorption II 5 s, fire ward 40 s; content/mobs.js undying_knot (hexwright drop) | Undying Knot |
| Heavy smash weapon (fall-damage mace analog) | missing | | |

### Crafting and processing stations

| feature | status | evidence | our name |
|---|---|---|---|
| 2x2 and 3x3 shaped and shapeless crafting with mirroring | have | recipes.js matchRecipe (97), ui.js craftingScreen (290), 95 recipes | |
| Recipe book and unlocks | missing | | |
| Smelting with fuel | have | main.js tickBlockEntities (759), recipes.js SMELT/FUEL (86-92) | Kiln |
| Stored smelting XP | have | cooking.js kilnTick/takeXp (Ore Kiln, Smoke Oven); main.js tickBlockEntities stores classic per-item XP on the Kiln (enchant.js smeltXp), ui.js kilnScreen pays it as the output is taken, breaking the Kiln releases it as orbs |  |
| Fast ore furnace (blast furnace analog) | have | cooking.js recipeFor('blast')/kilnTick (100 ticks, ores and scrap only), content/alchemy.js blast_kiln 825/826, UI_SCREENS.blast_kiln | Ore Kiln |
| Fast food oven (smoker analog) | have | cooking.js recipeFor('oven') (food only, 100 ticks), content/alchemy.js smoke_oven 827/828 | Smoke Oven |
| Campfire cooking | have | cooking.js campfireAdd/campfireTick (4 slots, 600 ticks, no fuel), content/alchemy.js campfire 829/830: food on by hand, shovel puts out, striker relights, smoke column taller over a straw bale, burns who stands on it | Campfire |
| Stonecutter | have | stonecut.js cuts (families from the registry by name, so WP7 families join without edits; slabs 2), content/alchemy.js stonecutter 831, UI_SCREENS.stonecutter | |
| Smithing upgrade (top tier) | have | smithing.js smith (keeps enchantments, damage, name, work), UI_SCREENS.smithing, embersteel tools/armour 1590-1598, buried_slag 833 smelts to scrap, 4 scrap + 4 gold = ingot. Ore placement in the Ember Realm and template loot wait on worldgen (asked); until then magma rock there drops scrap at 1.5% | Embersteel, Emberforge Template |
| Armour trims (pattern + material) | partial | smithing.js TRIM_PATTERNS (6) / TRIM_MATERIALS (9), `stack.trim`, kept through drops (main.js dropStack/dropHeld carry every stack field); no tint on the icon or model yet | tide, ember, hush, keeper, dusk, vault |
| Loom | have | decor.js UI_SCREENS.loom (banner + dye, 10 glyph patterns, up to 6 layers); the loom block gets `ui: loom` at load | |
| Cartography table | partial | gameplay_blocks.js:46, a block only | |
| Fletching table | partial | gameplay_blocks.js:43, a workstation only | |

### Enchanting, anvil, grindstone

| feature | status | evidence | our name |
|---|---|---|---|
| Enchanting table: 3 offers, bookshelf power, level cost | have | enchant.js rollEnchants and countBookshelves (classic ring, two high, open space between), main.js openBlockUI, ui.js enchantScreen | Arcane Table |
| Enchantment set | partial | enchant.js ENCHANTS with groups, treasure and curse flags; old keys translated on every load (migrateStack: player.js load, main.js block entities and /restore, trades). Wired: Warding/Emberward/Blastward/Shaftward/Featherstep (player.js hurt protectionReduction), Emberward burn time (fire.js, lava), Endurance (wearChance, tools and armour), Bramblehide (attacker passed from entities.js melee and projectiles), Gills (airBonusTicks), Soulstride (ashsoil), Hushstep (sneak speed), Keen Edge/Gravebane/Chitinbane/Harpoon (damageBonus), Wide Arc, Gentlehand, Boundless, Recoil, Tidehand, Tidestride, Rekindle, Deepluck, Lurecall, Rimewalk. Homing, Undertow, Stormcall, Skewer, Quickdraw and Triad Shot wait for a trident-like and a crossbow item | Swiftdig, Bounty, Endurance, Keen Edge, Flamebrand, Thrust, Spoils, Power, Flame, Warding, Featherstep, Gills, Gentlehand, Rekindle, Boundless, Recoil, Gravebane, Chitinbane, Bramblehide, Tidehand, Tidestride, Rimewalk, Wide Arc, Deepluck, Lurecall, Homing, Undertow, Triad Shot, Curse of Clinging, Curse of Fading |
| Enchanted books | have | gameplay_blocks.js I(1401), enchant.js anvilCombine | |
| Anvil: repair, combine, rename, prior-work penalty | have | enchant.js anvilCombine (conflicting enchantments are skipped), ui.js anvilScreen (427), main.js openBlockUI (755) | |
| Anvil wear and falling anvil | missing | | |
| Grindstone: disenchant with XP return | have | enchant.js grind (curses stay), ui.js grindstoneScreen (461), main.js:756 | |
| Name tags on mobs | partial | gameplay_blocks.js I(1402): item only | |
| Hidden item magic and aura | partial | magic.js magicOf/attune/auraAt; nothing reads it yet | |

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
| Suspicious-stew-like effect food | missing | | |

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
| Riding and saddles | missing | WP6; dunrunner def has `mount: { speed, jump }` and calls `game.mount(e)` when tamed | |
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

### Raids and raider threats

| feature | status | evidence | our name |
|---|---|---|---|
| Raider camp structure (outpost analog) | have | structures.js SPECS raider_camp (~735), LOOT | raider_camp |
| Raider mobs (archer, axe, caster, summoned spirits, siege beast) | have | mobs/raiders.js reaver, reaver_captain, cleaver, hexwright, rift_wisp, ironhorn; bog_crone in mobs/hostile.js | Reaver, Cleaver, Hexwright, Rift Wisp, Ironhorn |
| Omen and raid waves on settlements | have | raids.js waveComposition, waveCount (easy 3, normal 5, hard 7, +1 strong omen), Raid state machine; omen from a captain kill; hero after a win | the omen, hero |
| Manor (mansion analog) with residents | have | structures.js SPECS manor, structgen/manor.js (L/U/T/H/block plans, portico, hedged forecourt and fountain, stable, cellar or ritual chamber); mobs/raiders.js places cleavers and a hexwright once per manor | manor |
| Patrols | have | raids.js patrolRoll (after 5 days, every 10 min, 20%, open land), captain + 1-4 reavers | |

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
| Stone-hiding pest and cave spider | partial | content/mobs.js hollow_stone/hollow_duskstone (worldgen must place them), mobs/hostile.js stone_mite wakes kin, vein_crawler in mines; mobs imported by main.js | Stone Mite, Vein Crawler |
| Ocean guardians at the drowned citadel | have | mobs/realm.js tide_sentinel (beam, spines), three elder_sentinel per citadel with mining weariness | Tide Sentinel, Elder Sentinel |
| Void-city turret mob (shulker analog) | have | mobs/realm.js pale_shell, homing bolts with levitation, four per void city | Pale Shell |
| Deep-dark blind hunter | have | mobs/realm.js listener: rises after 4 sounds in the deep city (mining, steps, `sound` events), tracks noise, pulse through armour | The Listener |
| Wind-caster for challenge vaults | have | mobs/realm.js gale_wisp (wind bolts knock back), spawns.js vault rows | Gale Wisp |
| Neutral animals (wolf, bee, bear, goat, golem, dolphin, llama) | missing | | |
| Water mobs (fish, squid, turtle, axolotl, frog) | missing | | |
| Spawn rules: light, caps, cave or surface | have | spawns.js SPAWNS per realm and biome (weights, groups, moon, slime chunks, structures, caps), pickSpawn, spawnTick, addSpawn; entities.js spawning() delegates to spawnTick and honours doMobSpawning |  |
| Spawner cages in dungeons | have | main.js tickCages (870); structgen plans mark cages and spawn hooks (`plan.markers`, t: 'cage' / 'spawn') | spawner_cage |
| Mob pathfinding | partial | entities.js tick (217-302): steers straight at the target and jumps walls | |
| Mob equipment and rare drops | partial | entities.js:83, a 3% iron drop; WP5 rare drops (tide fork 3%, pennant, undying knot, gust core, dusk membrane) | |
| Despawning by distance | have | entities.js:225 | |
| Burning, fireproof, lava damage | have | entities.js:234-235,305 | |

### Bosses

| feature | status | evidence | our name |
|---|---|---|---|
| End-realm boss with healing crystals, dives, bolts | have | entities.js bossAI (~312), main.js checkBoss (1063), onBossDead (1072) | The Hollow Warden |
| Boss health bar | have | ui.js:110,157 | |
| Summoned three-headed boss (skull pattern on ashsoil) | have | main.js trySummon (898), entities.js:106, triadAI (351) | Ashen Triad |
| Boss rematch and exit gateways to outer isles | missing | | |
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
| Realm respawn anchor | missing | | |
| House detection (enclosed and roofed) | have | main.js isHouse (849) | |

### Fluids, fire, explosions

| feature | status | evidence | our name |
|---|---|---|---|
| Water and lava sources, buckets | have | main.js use (~609), blocks.js:64-65 | |
| Flow levels and spreading | partial | fluids.js tickFluid: water 7, lava 3 (7 in the Ember Realm), falling columns, slope finding, drain, resumes at unloaded edges; player and mobs swim in flowing water (player.js, entities.js fluidOf); breaking a block leaves the hole to fluids.js. Pending: flowing heights in worker.js meshing |  |
| Infinite water source rule | have | fluids.js tickFluid (2 side sources over solid or source) | |
| Lava + water: obsidian, cobblestone, stone, basalt | have | fluids.js lavaContact (on every neighbour change) and the falling rule (stone); basalt over ashsoil beside packed ice | abyssal basalt |
| Waterlogged blocks | partial | fluids.js side table (setWaterlogged, acts as a source, saved; breaking leaves water; bucket empties it); a water bucket on stairs, slabs, fences and the like waterlogs them (main.js use); not rendered yet (worker.js) |  |
| Water evaporates in the hot realm | have | main.js use (~658) | |
| Underwater fog, drowning, air bar | have | main.js render (~366), player.js:218 | |
| Fire block, spread, burnable blocks, rain putting it out | have | fire.js tickFire (MC odds per flammability, 4 ages, burnout, rain, `rules.doFireTick`), lavaIgnite, flint striker onUse, bodies burn; pale flame burns forever on ashsoil | fire, pale flame |
| Explosions with block destruction, drops and chain reactions | have | entities.js explode (196) | Blastkeg (Powder Keg) |
| Blast resistance per block | partial | entities.js:206: hardness >= 50 or unbreakable only | |
| Pressure-plate traps | have | main.js tickTraps (890) | pressure_tile |

### Logic circuits

| feature | status | evidence | our name |
|---|---|---|---|
| Power dust and wires with signal strength 0-15 | missing | | glimmer dust (proposed) |
| Power source block and power ore | missing | | glimmer block / glimmer ore (proposed) |
| Inverter torch | missing | | glimmer torch (proposed) |
| Repeater (delay, lock) | missing | | relay (proposed) |
| Comparator (compare, subtract, read containers) | missing | | balance (proposed) |
| Pistons and sticky pistons (push limit 12) | missing | | |
| Observer | missing | | watcher (proposed) |
| Hopper | missing | | |
| Dropper and dispenser | missing | | spout, launcher (proposed) |
| Levers | partial | blocks.js:244 stone_lever has a `lever` flag; no logic | |
| Buttons | partial | wooden_button and stone_button blocks (content/building.js, `button.ticks`); powering logic is WP2 | |
| Pressure plates (powering) | partial | blocks.js:243 pressure_tile, trap only | |
| Tripwire hooks | missing | | |
| Powered doors, trapdoors, gates | missing | | |
| Lamps | missing | | |
| Note block | missing | | chime block (proposed) |
| Daylight sensor | missing | | sun plate (proposed) |
| Target block | missing | | bullseye (proposed) |
| Auto-crafter | missing | | |
| Sound sensor and calibrated sensor | missing | | hush sensor (proposed) |

### Transport

| feature | status | evidence | our name |
|---|---|---|---|
| Rails (plain, powered, detector, activator) | partial | blocks.js:224 mine_track, decoration only | mine track |
| Minecarts (plain, chest, hopper, explosive) | missing | | |
| Boats and chest boats | missing | | |
| Rideable horse-like mounts with armour | missing | | |
| Lava-walking mount | missing | | |
| Gliding wings and rocket boost | partial | blocks.js:282 drift_wings item with durability, void_ship loot; no glide physics | Drift Wings |
| Hot-realm portal with 8:1 coordinates, link-or-build | have | main.js tryPortal (960), travel (1000), onArrive (1016) | Ember Gate |
| End-realm gate from eyed frames | have | main.js setEye (947), blocks.js:241-242 | Void Gate, rift frames |
| Thrown teleport item | missing | | |

### Navigation and information

| feature | status | evidence | our name |
|---|---|---|---|
| Coordinates and debug overlay | have | ui.js setDebug, F3 | |
| Maps (explore, zoom, copy, lock, markers) | missing | | |
| Compass | missing | trades.js:38 falls back to a book (`B.compass ?? B.book`) | |
| Lodestone-linked compass | missing | | |
| Death-point compass | missing | | |
| Clock | missing | | |
| Explorer maps from traders | missing | | |
| Readable lore (tablets, stands, letters) | have | main.js openBlockUI lore (749), structures.js loreAt (682), ui.js loreScreen | |

### Storage and inventory

| feature | status | evidence | our name |
|---|---|---|---|
| Player inventory, hotbar, offhand, armour slots | have | player.js:23, ui.js:327-343, main.js:270 | |
| Drop, pick-block, creative item picker | have | main.js dropHeld (576), pickBlock (585), ui.js creativeScreen | |
| Item entities: physics, magnet pickup, 5-minute despawn | have | entities.js tickDrops (~382) | |
| Chest (27 slots), with world loot | have | main.js blockEntity (720), structures.js lootAt (704) | |
| Double chest | missing | | |
| Barrel | have | gameplay_blocks.js:47 `ui:'chest'` | |
| Portable box that keeps its contents | missing | | |
| Linked private storage across the world | missing | | |
| Bundles | missing | | |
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
| Glazed and patterned tiles | partial | blocks.js:237 painted_tile; 16 glazed tiles are in PLAN (smelted from concrete) but cut until more block ids exist | |
| Dyes (16 colours) for wool, glass, beds, clay, concrete, banners | partial | 16 dye items (building.js DYE_SOURCES: poppy, dandelion, azurite, coal, quartz, mushroom, vines, bluebell, daisy, then mixes); they dye wool in 16 colours (any wool), stained glass and banners; beds, clay and concrete wait for block ids | |
| Coloured beds | missing | | |
| Candles | partial | one uncoloured candle (string over honeycomb, light 7) | candle |
| Heads and skulls | partial | gameplay_blocks.js R(610) ash_skull | Ash Skull |
| Lanterns and lamps | have | blocks.js:99,155,164,192 | glow lamp, old lantern, ember lantern, tide lantern |
| Bells | have | gameplay_blocks.js:48 hearth_bell; mobs/folk.js UI_SCREENS.bell rings it: folk go home, raiders within 48 are marked | Hearth Bell |
| Decorated pots from sherds | partial | blocks.js:238 painted_urn, I(1306) potsherd; no crafting | Painted Urn |

### Light, beacons, music

| feature | status | evidence | our name |
|---|---|---|---|
| Block light and sky light flood fill, smooth light, AO | have | light.js, worker.js | |
| Held light (torch in either hand) | have | main.js render (~375) | |
| Light sources set | have | torch, glow lamp, jack lantern, sunshard, crystals, glowcap (blocks.js) | |
| Beacon: pyramid tiers, two powers, sky check | have | main.js beaconLevels (912), tickBeacons (921), ui.js beaconScreen (516), recipes.js:85 | Beacon (Triad Star core) |
| Underwater power shrine (conduit analog) | missing | | |
| Jukebox and music discs | have | decor.js jukeboxUse + discTune: 4 discs with our own seeded modal tunes and distance falloff; discs are crafted from coal around a relic | Disc of the Hush, of Old Coin, of Embers, of the Tide |
| Generative soundtrack by mood | have | audio/music.js Music: sparse nostalgic phrases (soft piano, harp, bells, bowed low strings, a pad) with 70-220 s silences; moods day, night, snow, magic woods, cave, ember, void; one phrase at a time, notes created just before they sound; waits for a jukebox, lore and the deep city (audio.js tickMusic, main.js tick) | |

### Late-genre systems

| feature | status | evidence | our name |
|---|---|---|---|
| Archaeology: brush, suspicious blocks, sherd loot | have | decor.js brushUse: 4 strokes on loose gravel or sand, brushLoot (potsherd 40%, coins, tokens, letters, lens shards, key, discs) | brush |
| Bees, hives, honey, pollination | partial | hive block (block entity honey 0-5), honeycomb and honey bottle; no bee mob (a WP3 role) and no pollination | hive |
| Oxidising metal with waxing and scraping | have | 4 copper stages on random ticks (building.js oxidizeStep), honeycomb wax and axe scrape (decor.js), waxed set saved with the world | copper, tarnished, weathered, verdigris copper |
| Sound-sensing blocks, shriekers, catalysts | partial | blocks.js:196-197 hush_vein and hush_bloom (`hush` flag), I(1309) hush_echo; no sensing | Hush |
| Challenge vaults with key-locked rewards and waves | partial | structures.js LOOT vault, blocks.js:194 vault_seal, I(1305) tarnished_key; no unlock and no waves | vault, Tarnished Key |
| Amethyst-like crystal growth | partial | blocks.js:214-215 cave_crystal and crystal_cluster, worldgen only | |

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
| Multiplayer | missing | server/ is a static file and snapshot server | |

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
| Particles for weather, potions, crops and animals | missing | | |
| Synthesized sounds per material and action | have | audio/materials.js: all 416 blocks map by name to 28 families (stone, duskstone, cinder, brick, wood, planks, bamboo, leaves, grass, plant, dirt, gravel, sand, snow, ice, glass, wool, metal, crystal, bone, mud, moss, fungal, soul silt, cloudstone, water, lava, fire) for step/dig/break/place/land with per-hit pitch; steps by sneak/walk/sprint, landing by fall height. audio/sfx.js: pickup, xp by size, level-up, armour by material, eat/drink, bow draw/release, arrow hits, explosions (distance delay and low-pass), doors/trapdoors/gates, chests/barrels, grindstone, enchant, anvil, beacon, bell, craft, trade, raid horn, note-block instruments (`audio.note(inst, pitch, pos)`). audio.js: positional panners, cave reverb, underwater muffle, a hard 63-node budget; test/audio.test.mjs | |
| Mob voices | have | audio/voices.js: 46 archetypes (moo, bleat, cluck, neigh, growl/bark, meow/purr, fox, bee, fish, villager hums, groans, rattles, hisses, slimes, warps, boss roars...), every one of the 54 mobs has an explicit voice for idle/hurt/death/attack plus footsteps by style; babies pitch up (audio.js mob, watchMobs) | |
| Ambience: wind, weather, water, wildlife, caves, realms | have | audio/ambience.js: wind by altitude, biome and speed; rain muffled under roofs; thunder delayed by distance; river and waterfall noise at flowing water, waves at coasts; birdsong by biome (dawn chorus), owls, crickets, cicadas, frogs near water; rustling leaves; cave drips, rumbles, moans and reverb; lava pops, fire and furnace crackle, crystal shimmer, portal and beacon hum; the deep city's heartbeat in near silence; the Ember Realm's roar; the Void's wind and whistle; all positional | |
| Subtitles for sounds | have | rules.js: glyph captions for sounds and mob voices (an option) | |
| Options: render distance, FOV, sensitivity, volumes, vibrance, bloom, GUI scale, bobbing, clouds | have | ui.js settings (586-607) | |
| Key rebinding, invert mouse, brightness, colour-blind aids, reduced motion | partial | rules.js optionsScreen (/options, and the ⌨ button in the Options menu, ui.js settings): rebinding of 13 actions, invert mouse, brightness, subtitles, reduced motion; no colour-blind aids |  |
| Touch and gamepad controls | missing | | |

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
- **Spacing** (16 x 16 km, seed 1234): 2 castles (~6 km apart), 9 villages (2 living), 42 homesteads, 1 manor, 31 mines, 69 dungeons; median distance between surface finds ~600 m.
- **Blocks** (`content/medieval.js`, ids 227-252, tentative): iron bars, chain, chandelier, four banners (x/z), slate and clay roof tiles with stairs, wattle and daub, weapon rack, charred planks, bone pile, altar stone.

## Architecture

### Files

| file | role | owner now |
|---|---|---|
| `src/blocks.js` | block and item registry; ids shared with the worker; append only, never renumber | worldgen builder |
| `src/textures.js` | procedural painters, atlas | worldgen builder |
| `src/worldgen.js`, `src/flora.js`, `src/flora/*` | realms, biomes, ores, procedural plants | worldgen builder |
| `src/structures.js`, `src/structgen/*`, `src/content/medieval.js`, `test/structgen.test.mjs` | structure sites, loot and lore; the structure and dungeon generator | structures builder |
| `src/world.js`, `src/worker.js`, `src/chunkstore.js`, `src/light.js`, `src/physics.js` | chunk streaming, sparse sections, light flood fill, meshing, collision | engine builder |
| `src/save.js` | IndexedDB worlds and edited chunks | engine builder |
| `src/lod.js`, `src/lodworker.js` | far terrain quadtree (one `// LOD hook` in main.js) | lod |
| `src/main.js` | game loop, input, interaction, block entities, portals, beacons, commands, saving | lead session |
| `src/entities.js` | mobs, AI, projectiles, drops, bosses | lead session |
| `src/player.js`, `src/effects.js` | movement, survival stats, inventory, status effects | lead session |
| `src/ui.js`, `style.css` | pixel UI and screens | lead session |
| `src/advancements.js`, `src/story.js` | advancement tree; lore text | lead session |
| `src/recipes.js`, `src/enchant.js`, `src/trades.js`, `src/gameplay_blocks.js`, `src/magic.js`, `src/names.js` | recipes, enchanting, trading, workstations, hidden magic, display names | lead session (enchant.js and effects.js pass to WP4 in v0.3) |
| `src/audio.js`, `src/sky.js`, `src/post.js`, `src/mods.js` | synthesized audio, sky and particles, post grade, mod host | lead session |
| `src/audio/*.js` | sound recipes: materials, mob voices, ambience, UI/item one-shots, music (the engine and node budget stay in `src/audio.js`) | sound builder |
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

## Modding

See [MODDING.md](MODDING.md). Drop a file into `mods/`, list it in `mods/index.json`, and it loads within 2 seconds, while you play.

There is no build step for development. Edit a file and reload. three.js r170 is vendored in `vendor/`.
