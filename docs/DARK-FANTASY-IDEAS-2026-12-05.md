# Dark Fantasy Direction & Bold Ideas for Emberwild (2026-12-05)

> **Attribution rule (`docs/LEIF-IDEAS.md`):** Every new proposal in this document is an AI idea by **Gemini 4 Neon** and is explicitly marked `(Gemini 4 Neon)`. Any words of Leif Rydenfalk quoted for grounding are verbatim and marked `/Leif Rydenfalk`, never altered or merged with AI ideas.

## Grounding: Emberwild's Soul

Emberwild already stands apart from ordinary block games because it has a true mythic spine (`src/lore/world.js`, `src/lore/voice.js`): the Dawn Heart was taken into the Void Isles by the Quiet One; the sun is only the sky's memory of it; every living thing carries a borrowed *wick*; broken wicks sink into *Soul Silt* and draw down the living (*the Greying*); fire frees a wick upward and a bell's tone loosens silt.

Leif's own direction (verbatim anchors from `agent/CHARTER.md`, `README.md`, and `docs/PLAYER-REPORTS.md`):
- `"this is the feeling that minecraft brought as a child. nostalgia. mystery. endless exploration and finding new things ... this time we have ai to build it out as i play and its truly infinite and infinite content."` /Leif Rydenfalk
- `"all rendering needs to be pixelated and look voxel"` /Leif Rydenfalk
- `"make night and evil horrifying, like a horror game ... fear of the unknown; monsters deadly or feel deadly and powerful"` /Leif Rydenfalk
- `"continue adding features and systems that are in minecraft and polishing existing to work exactly like in minecraft. start with exact minecraft balancing. always. minecraft is very well balanced."` /Leif Rydenfalk

The proposals below push Emberwild further into **melancholic, tactile, folklore-heavy dark fantasy**—where the world feels ancient, haunted, and vast, yet still cozy by a hearth and fair by classic rules (always warned, always counterable, almost no UI text, zero main-thread bloat).

---

## 1. Atmosphere (Sky, Light, Weather, Special Nights & Dread)

1. **The Dying Wick — Dread-Reactive Firelight** *(Prototyped on `feat/dark-fantasy-ideas`)*: When dread or an unseen horror mob draws close, your held torch and nearby placed flames suffer uneasy cold-draft gutters—dipping lower and cooling slightly in hue as if the Greying is pulling on the wick itself—and occasionally spit pale ash-blue sparks. You know something entered the hall behind you because your own lantern shudders, with zero HUD clutter. (Gemini 4 Neon)
2. **True Rare-Night Sky & Moonlight Wash** *(Prototyped on `feat/dark-fantasy-ideas`)*: Rare nights (`src/systems/rarenights.js`) should paint the whole nocturnal world, not just the moon disc: a Red Moon casts a muted crimson-rust key light across peaks, fog, and cloud undersides; a Green Fire night washes mist and clouds in aurora jade; a Silver Night drenches valleys in crisp high-contrast silver-blue. (Gemini 4 Neon)
3. **The Dusk Bell & Witching Hush** *(Prototyped on `feat/dark-fantasy-ideas`)*: At twilight, living hamlets, manned keeps, and lone belfries toll softly across the hills to loosen the silt; dead/ruined villages answer with silence or a single cracked toll. At deep midnight or under a New Moon, pale wick-motes rise quietly off graves, bone piles, ossuary walls, and soul silt. (Gemini 4 Neon)
4. **The Falling Moon Cycle (Omen & Counter-Ritual for R073)**: Every 28th or 36th night after the player first crosses into the Void Isles (or claims a dark relic), a rare **Low Moon / Eclipse Night** begins where the 16x16 pixel moon hangs visibly larger and lower over the horizon, tides/water darken, and a slow sub-bass groan travels through stone. Instead of an unpreventable fail state, lighting beacons, ringing a town's great bell, or destroying an Eclipse Lens Tower on a nearby peak drives it back—turning the "moon-falling bad ending" into an unforgettable mythic siege with a clear escape and lore tablets explaining the Quiet One's tether. (Gemini 4 Neon)
5. **Two More Rare Nights — Ashfall & Dead Fog**: Expand special nights with **Ashfall Night** (warm slow-drifting grey pixel cinders drifting down from the Ember cracks below, orange horizon glow, fire-kin roam far from portals) and **Shroud Fog** (low valley mist hugging water and hollows at dawn and dusk, visibility tight to ~28 blocks while hilltop watchtower lanterns still pierce through like lighthouses). (Gemini 4 Neon)
6. **Pixelated Rain & Lightning Silhouettes**: Snap rain streaks to the shared pixel-art lattice (`PXG.BP`) and let close lightning flashes briefly reveal **hidden silhouettes**—for 0.25 seconds, distant tall Watchers, standing colossi, or ruined spires cast crisp dark outlines against white-violet clouds while wet roofs glint. (Gemini 4 Neon)
7. **Cold Breath & Torch-Steam**: In snowy biomes, crypts, and high dread (`p.dread > 0.45`), small crisp pixel puffs of breath drift in front of the player and nearby villagers, and rain hitting an open torch or campfire throws faint pixel steam. (Gemini 4 Neon)
8. **Dawn Relief (The Heart's Memory)**: Surviving an entire Red Moon or high-dread night awake outdoors triggers a quiet emotional payoff at sunrise: warm amber dawn motes lift off the dew, dread drains twice as fast for 30 seconds, and distant birds resume in a sudden chorus after the night's hush. (Gemini 4 Neon)

---

## 2. Worldgen (Biomes, Scars of History & Deep Strata)

1. **The Ashen Marches & Weeping Fens (Greying Scar Biomes)**: Rare dark-fantasy sub-biomes far from spawn—**Weeping Fen** (black mirror-water, drowned cypress roots, sunken bells visible through Beer-Lambert teal water, floating lantern-reeds) and **Cinder Scar** (a linear gouge miles long where an Ember shard struck during the Taking: obsidian ribs, smoking fissures, warm ash drifts, rich iron and ancient bone). (Gemini 4 Neon)
2. **Sunken Roads & Milestone Rings**: Connect distant ruins and hamlets with weathered Keeper roads whose cobblestones break into moss, sunken ruts, and leaning **wick-posts** every ~80 blocks. Following an old road always leads somewhere meaningful—a living village, a burned hamlet, a collapsed bridge, or a Keeper vault. (Gemini 4 Neon)
3. **Glacial & Marble Citadels of the Good Path (R176)**: Balance dark obsidian castles with rare **Sun-Marble Abbeys** on high snowy peaks and **Frozen Tide Reliquaries** locked inside sea-ice spires—places of blinding cold light where the old Lampward tried to preserve the Dawn Heart's reflection in ice lenses. (Gemini 4 Neon)
4. **Volcanic Calderas & Lava-Glass Fields (R176)**: Far-flung basalt calderas with tiered cooled lava terraces, natural fumarole chimneys that vent pixel ash columns visible in the 16 km far view, and rare obsidian-framed natural portals already half-collapsed. (Gemini 4 Neon)
5. **The Stratum of Bells (Underground Worldgen Layer)**: Deep in `duskstone` and `gloomrock` (`y < -40`), generate rare **Listening Vaults** of the Deep Choir—immense hollow stone domes ribbed like overturned ships, hanging cracked bronze bells, zero torches, where a single dropped block or footstep echoes for five seconds. (Gemini 4 Neon)
6. **Drowned Streets Along Every Coast**: Along beaches and shallow oceans (`1–5` blocks deep), generate half-buried cobbled streets, tilted chimney stacks, and sea-lantern posts from the night of the Drowning, clearly readable through the refracting pixel water shader. (Gemini 4 Neon)
7. **Petrified Elderwood Groves**: Rings of colossal grey stone-bark trunks whose hollow cores still glow faintly gold inside—trees that died standing during the Greying and turned to mineral over centuries. (Gemini 4 Neon)

---

## 3. Ruins (Set Pieces, Castles & Environmental Storytelling)

1. **The Last Stand Vignettes**: Give ruined rooms coherent micro-stories instead of random clutter: a barricaded door with planks nailed from the *inside* and a skeleton holding a burned-out candle; a bell-ringer's rope still hanging down into a collapsed belfry; an eclipse astronomy room with a broken lens pointed at a hole in the roof. (Gemini 4 Neon)
2. **Lantern-Lit Castle Silhouettes on the 16 km Horizon (R154, R175)**: Ensure manned keeps and occupied dark castles place warm amber or cursed violet **signal braziers and tall slit windows** that bake into the LOD far-lights pass, so from kilometers away across a dark valley you can tell at a glance whether a mountain fortress is dead, held by Hearthfolk, or held by a dark warlord. (Gemini 4 Neon)
3. **The Chained Bridge & Tollhouse**: Across deep canyons and rivers, generate medieval stone viaducts with a fortified gatehouse—some intact with a lone hermit toll-keeper who trades maps, others broken mid-span with hanging iron chains and a fallen wagon below. (Gemini 4 Neon)
4. **Plague-Sealed Hamlets (Quarantine Villages)**: Rare dead villages ringed by a circle of white ash and grey gravel (`GREYING_SIGNS.grey_ring`), doors nailed shut from outside, a cold pyre in the square, and one intact cellar with preserved supplies and a single faded letter explaining why the bell stopped. (Gemini 4 Neon)
5. **Hanging Iron Cages, Gibbets & Chandeliers (R352)**: Multi-block chain-hung wrought-iron braziers and candle wheels in gothic halls that sway very slightly in wind drafts and cast flickering light down onto stone floors. (Gemini 4 Neon)
6. **The Sunken Library & Flooded Crypt**: Half-submerged Keeper archives where upper shelves hold dry, whispering books while lower stacks sit underwater—requiring diving or draining to reach the sealed azurite folios. (Gemini 4 Neon)
7. **Siege Scars Around Fallen Keeps**: Outside ruined Bell-Throne castles, pair the keep with a matching directional **breach** in the curtain wall, scattered stone shot, rotted timber siege towers, and an overgrown camp facing that exact wall. (Gemini 4 Neon)

---

## 4. Lore (Wordless Storytelling, Relics & the Broken Round)

1. **Wax-Sealed Rubbings & Keeper Tablets**: Instead of long lore books, clicking a carved `lore_tablet` or `colossus_face` with paper + charcoal takes a **rubbing**—an inventory item carrying 2–3 stark lines in Emberwild's canon voice plus a tiny glyph map hint pointing roughly toward a sister ruin or deep vault. (Gemini 4 Neon)
2. **Item Scars & Lineage Lore (R047, R048)**: Carry short one-line provenance tags through crafting, smelting, and combat without cluttering UI with numbers: iron smelted in a lava-ringed dark forge becomes *"Quenched in red dark"*; a sword that slew a warlord under a Red Moon gains *"Drank beneath the red moon"*; a shield that blocked a Nightfiend reads *"Scarred by the dark before dawn"*. (Gemini 4 Neon)
3. **The Nine Lamps — Collectibles Without a Checklist**: Scatter nine distinct ancient **Lamp Relics** (each tied to one of the Keepers' nine orders: Lens, Bell, Tide, Choir, Hearth, Root, Wing, Forge, and the Shuttered Ninth) across the world's greatest biomes and ruins. Placing them in your hall silently shifts your home's aura, choir hum, and visual motes—no quest tracker, pure discovery. (Gemini 4 Neon)
4. **Gravestone Offerings & Answered Wishes**: Placing a lit candle, bread, or flower into a grave's `offering_bowl` at Pilgrim Graves or a Lone Belfry produces no menu—just a soft distant chime, a brief golden wick rising into the sky, and a subtle luck/ward grace for the night. Robbing an offering bowl chills your lantern and raises dread. (Gemini 4 Neon)
5. **The Unread Script**: Keep Keeper inscriptions in ancient ruins partially rendered in crisp 16x16 runic pixel glyphs on stone blocks (`azurite_inlay`), with only fragments decipherable as you find more Keeper tokens or study living bookshelves. (Gemini 4 Neon)
6. **Regional Cartography Through Landmarks**: Villager traders and Hermits sell stained, hand-drawn **Pilgrim Maps** marked with only a single cryptic ink sketch (a crown of thorns, a drowned bell, a red spire) and a compass direction—never GPS coordinates. (Gemini 4 Neon)

---

## 5. Creatures (Horror, Uncanny Folk & Night Ecology)

1. **The Bell-Warden (Rare Haunted-Castle Elite)**: A towering rusted-iron penitent dragging a cracked bronze bell by a chain in evil keeps. You hear the slow metallic drag and muffled boom two rooms before you see its dim ember slit-eyes. Its toll briefly snuffs nearby player torches (reversible by relighting), and it drops **Bell-Bronze** for crafting ward-bells and heavy maces. (Gemini 4 Neon)
2. **The Lantern-Moth & Bog-Lure (Mimicry in the Dark)**: In swamps and blighted woods at night, a harmless-looking warm amber light bobs among the reeds—slightly too steady, slightly too orange compared to the pale blue Corpse Candle. Step too close and it reveals a jagged Mire-Angler hiding in the black water. Sharp observers learn to tell true Corpse Candles from lures by colour and drift. (Gemini 4 Neon)
3. **The Hollow Pilgrim (Silent Neutral Wanderer)**: A tall cloaked traveler walking old roads in rain or fog, carrying a staff hung with three tiny swaying lanterns. They never speak, never attack unless struck, and silently trade rare relics (Pilgrim's Ash, Lens Shards, Faded Letters) for simple warm food or lit candles—leaving behind only wet footprints. (Gemini 4 Neon)
4. **Crows, Hounds & Herd Omens**: Give ordinary animals dark-fantasy instincts. Before a Red Moon, a Warlord raid, or when a Nightfiend spawns nearby, village dogs whine and face the threat direction, crows wheel noisily off rooftops into the sky, and sheep crowd toward lanterns. (Gemini 4 Neon)
5. **The Silt-Crawler & Bone-Choir (Deep Cavern Horror)**: Below `y = -48` in `umbral_stone`, pale blind stalkers that react *only* to sound (mining, sprinting, falling blocks) rather than sight—honoring the Deep Choir's lore. Crouching and placing wool/moss lets you slip past them in complete silence. (Gemini 4 Neon)
6. **Risen Folk Who Remember Their Trade**: Rare undead found inside ruined hamlets still perform broken muscle-memory loops until disturbed—a hollowed smith striking a cold anvil in the dark, a drowned bell-ringer tugging an empty rope—before slowly turning their heads toward your torchlight. (Gemini 4 Neon)
7. **Ember Realm Leviathans & Ash-Crows (R006)**: High in the Ember Realm's vast caverns, huge slow silhouettes of burnt bone-whales drift silently through the smoke far overhead—mostly unreachable set-piece life that makes the underworld feel unfathomably huge and ancient. (Gemini 4 Neon)

---

## 6. Sound (Acoustic Terror, Bells, Silences & Spatial Storytelling)

1. **The Sudden Breath-Hold Before Ambush**: Enhance `src/audio/horror.js` so that 1.5 seconds before a Ghost wails, a Redmaw lunges, or a Nightfiend closes from behind, crickets, wind, and rain drop by 60% into an unnatural vacuum—making the sudden strike or whisper feel twice as visceral without raising peak volume. (Gemini 4 Neon)
2. **Distant Bell Network**: Living hamlets ring a warm bronze dusk bell; lone belfries ring a cold iron wind-bell when storm gusts exceed a threshold; evil black spires emit a low, slightly flat *inverted* bell resonance heard from 300 blocks away through terrain occlusion (`core/src/acoustics.rs`). (Gemini 4 Neon)
3. **Ember Realm Acoustic Identity (R006)**: Layer three distinct Ember soundscapes—the rhythmic sub-bass *forge-heartbeat* of Bastions, the whistling *ash-organ* of Soul Silt plains (where faint syllable-like wind formants almost sound like names), and the cracking *cooling-glass* ticks of Basalt Scars. (Gemini 4 Neon)
4. **Torch-Hiss & Hearth Comfort Contrast**: Make fire sound profoundly safe: inside an enclosed room with a hearth or campfire during a storm, muffle the wind and rain via the Rust acoustics worker and let soft wood-crackle and kettle-simmer sit warm in the foreground—because dark fantasy horror only hits hard when shelter feels genuinely precious. (Gemini 4 Neon)
5. **Room-Memory Echoes in Ruins**: In ruined halls and cathedrals, occasionally play a single ultra-quiet, long-reverb echo of *your own* footsteps half a second late—or, at high dread, one extra step after you stop walking. (Gemini 4 Neon)
6. **Material Weight & Bassy Block Impact (R016)**: Deepen the low-end thud (60–110 Hz body layer) on heavy stone, duskstone, iron, and timber placement/breaking so mining deep underground feels heavy, physical, and cavernous. (Gemini 4 Neon)

---

## 7. Magic (Wicks, Polarity, Living Books & Power With Cost)

1. **Wick-Tending & Consecrated Hearths**: Building a home with warm materials, lit candles, bells, and hearth-bread strengthens the local **Kindle** field (`src/magic/polarity.js`). At high Kindle enclosure, lanterns burn steadier even on a Red Moon, undead slow at your threshold, and food cooked at your hearth carries a faint comforting warmth against cold and dread. (Gemini 4 Neon)
2. **Dark Forge & Shadow-Tempering (Cost & Power)**: Bring **Shadow** (`p.pot.shadow`) back from haunted castles and smelt iron or embersteel beside soul silt, bones, or lava channels (`src/works/surround.js`). The resulting blade deals bounded extra damage in darkness or against bosses, **but** carries a faint permanent dread floor (`carriedDread`) and dims torches slightly when drawn—classic power-with-a-price. (Gemini 4 Neon)
3. **Soul-Candle Wards & Salt/Ash Lines**: Laying a line of **Pilgrim's Ash** or placing **Skull Candles** across a doorway creates a physical, visible dark-fantasy ward: ghosts and minor undead hesitate to cross the unbroken line until a heavy mob breaks it. Simple, tactile, zero-UI magic. (Gemini 4 Neon)
4. **Eclipse Mirrors & Sunlight Focusing**: Craft **Lens Frames** from `lens_shard` + gold/bronze to catch daylight or moonlight from a rooftop shaft and bounce a crisp pixel beam down into dark mines, sanctuaries, or underground farms—directly resurrecting the Keepers' High Lumen craft. (Gemini 4 Neon)
5. **Quarrelling & Bound Grimoires**: Extend `src/systems/livingshelves.js` so that placing a cursed/dark book beside a holy/lore book doesn't just throw sparks—leaving them arguing overnight can occasionally condense a single **Ink Wisp** or leave a cryptic margin-note on an empty paper placed on the adjacent lectern. (Gemini 4 Neon)
6. **Bells as Sonic Magic**: Ringing a crafted **Hearth Bell** vs. a **Funeral Bell** produces distinct bounded area magic—Hearth Bells rally nearby villagers, clear minor dread, and call followers; Funeral Bells reveal invisible/faded ghosts, loosen Soul Silt into harvestable wisps, and slow undead. (Gemini 4 Neon)

---

## 8. Settlements (Beleaguered Hamlets, Dusk Rituals & Leadership)

1. **The Dusk Ritual (Shutters, Bells & Watchfires)**: When evening falls (`time ~ 11500`), villagers don't merely run into boxes—the bell-ringer tolls the hamlet bell, folk light porch lanterns, guards take posts by the gate braziers, and shutters/doors close. Approaching a living village across a dark moor feels like reaching an island of human warmth in a vast dead world. (Gemini 4 Neon)
2. **Watchtower Signal Chain**: When a player repairs and lights a ruined hilltop **Signal Brazier** within 1.5 km of a living village or allied keep, the settlement notices: patrols range farther, caravans travel safer along that road, and at night you can see the linked chain of orange pixel fires across the mountains. (Gemini 4 Neon)
3. **Sanctuary Refugees & Reviving Dead Hamlets**: Clearing all spawner cages and blight from a fallen village, ringing its repaired bell, and lighting a central hearth invites wandering wayfarers and survivors to slowly resettle it—turning `src/empires/corrupt.js` cleansing and `src/villagers/revive.js` into an emotional dark-fantasy restoration loop. (Gemini 4 Neon)
4. **Hearthfolk Superstitions & Rumor Signs**: Villagers react visibly to what you carry and do: arrive drenched in Shadow carrying cursed relics from an evil castle and folk nervously step back, pull children indoors, and whisper; arrive after slaying a Nightfiend or cleansing a plague pit and they hang your lantern sigil, pour ale from the brewery barrel, and offer hidden heirloom stock. (Gemini 4 Neon)
5. **The Plague-Doctor & Bell-Caster Professions**: Rare village specialists in older hamlets—a **Bell-Caster** who repairs cracked bells and trades bronze/wards, and a **Herb-Wife / Apothecary** who brews bitter anti-Greying tonics, cleansing draughts, and tallow candles from swamp herbs. (Gemini 4 Neon)

---

## 9. Gameplay Systems (Classic Balance + Tactile Dark-Fantasy Depth)

1. **Light Fights Evil — Portable Oil & Tallow Lanterns**: Keep classic torches working identically to Java Minecraft (never breaking muscle memory), while making **Wrought-Iron Lanterns** and **Soul Lanterns** feel authentically special: rain never sputters a glass-shielded lantern, held lanterns resist dread-guttering better than open torches, and hanging one on your belt/offhand leaves your sword hand free with warm swaying shadows. (Gemini 4 Neon)
2. **Pilgrimage Oaths (Wordless Self-Chosen Challenges)**: Kneeling (sneaking + using) at a Fallen Colossus, Lone Belfry, or Hollow God Shrine lets you accept a silent **Vigil**—for example, carrying an unlit Keeper Lamp from a distant ruin back to a living village hearth without dying. Completing it kindles the lamp into a permanent home-aura centerpiece. Zero quest log; just the object in your pack. (Gemini 4 Neon)
3. **Winter, Frostbite & Hearth Economy**: Pair `src/systems/cold.js` and `src/storepile.js` so cold snaps and high-altitude nights give real purpose to woodpiles, fur-lined cloaks, hot stews from the kitchen pot, and insulated stone rooms—all bounded and forgiving near spawn, harsher in the northern march. (Gemini 4 Neon)
4. **Logical Ruin Decay & Salvage Craft**: Follow Leif's rule that abandoned houses never hold fresh bread—instead they hold **weathered relics** (tarnished keys, dry parchment, rusted tools, cracked lenses, aged wine in sealed cellar barrels) that can be restored at a smithy or brewery into prized trade goods or heirlooms. (Gemini 4 Neon)
5. **The Ten Beacons & Rising Dark Empires**: Tie the endgame (ten beacons + sworn followers) into the atmosphere itself: each beacon lit visibly pushes back the sky's subtle Greying tint in its region, quiets distant horror drones within its horizon, and provokes the nearest dark Warlord to light black signal fires on their citadel in answer—making the whole 16 km landscape a living chessboard of light against the Hush. (Gemini 4 Neon)

---

## Prototyped & Verified on `main`

Four high-impact, zero-bloat atmospheric and dark-fantasy gameplay improvements from the ideas above are implemented, unit-tested, and landed on `main`:

1. **The Dying Wick — Dread-Reactive Firelight & Cursed-Ground Mist (`src/flicker.js`, `src/main.js`, `src/ambientfx.js`)** (Gemini 4 Neon):
   - Added pure `dreadFlicker(kind, seed, t, dread)` and `dreadColorShift(dread, f)` plus `FlickerField.update(t, cx, cz, dread)`—bit-for-bit identical at `dread === 0`, while high dread or unseen nearby horrors cause open flames and torch grids to suffer uneasy cold-draft gutters and subtle pale-ash shifts.
   - Wired `main.js` to pass live dread/fear into both `world.flickField.update(...)` and the held light, so carrying a torch into haunted halls or having a stalker behind you visibly trembles the flame in your hand.
   - Added dark-fantasy torch sparks (pale-blue / crimson sparks under high dread or rare nights) and slow-rising nocturnal **wick-motes / pale ground mist** over graves, ossuary walls, bone piles, withered grass, and soul silt in `src/ambientfx.js` (strictly respecting `MIN_D`, `AMBIENT_CAP`, and non-black colour invariants).

2. **The Dusk Bell, Witching Hush & True Rare-Night Sky Wash (`src/systems/darkomens.js`, `src/sky.js`, `src/main.js`)** (Gemini 4 Neon):
   - Extended `Sky.update` / `toRadiance` in `src/sky.js` with pure helper `applyMoodWash(...)` so active rare nights (`red`, `green`, `silver`) ease their atmospheric tint into the night's moonlight key (`out.keyRad`), horizon fog (`out.fog`), and moonlit clouds (`u.cloudLit`)—making Blood/Red Moons, Green Fire nights, and Silver Nights transform the entire landscape, while leaving ordinary nights and daytime bit-for-bit unchanged.
   - Added `src/systems/darkomens.js` (registered as system `dark_omens`, ticking once every 2 s):
     - **Dusk Bell**: at twilight (`11800..12450`), softly tolls a living hamlet's bronze bell, a lone belfry/castle's iron bell, or a ruined settlement's rare cracked toll (via soft structure lookup—never cold-planning on the main thread).
     - **Witching Hush & Pale Wicks**: around deep midnight (`17600..18600`) or under a New Moon outside home shelter, rises pale wick-motes off nearby graves/bones/soul silt and plays a rare distant Hush toll/whisper.
     - **Dawn Relief**: at sunrise (`23100..23800`) after enduring high dread or a Red Moon outdoors, gently accelerates dread recovery and lifts warm golden dawn motes.

3. **Gravestone Offerings & Answered Wishes (`src/content/relics.js`, `src/systems/offerings.js`, `src/main.js`)** (Gemini 4 Neon):
   - Made `offering_bowl` interactive (no menu): right-clicking with a candle/torch/lumen shard/pilgrim's ash, bread/flower/honey, or gold/old coin/keeper token consumes 1 item, lifts golden pixel wicks, chimes a soft bell, eases dread and carried shadow, and grants bounded `grace` + `ward`/`luck` (once per bowl per day, saved across reloads).
   - Breaking a grave's `offering_bowl` or `gravestone` in survival mode triggers the **Grave Chill**: raises dread, adds a touch of shadow, whispers in the dark, and chills the flame in your hand.

4. **Soul-Candle Threshold Wards & Pre-Ambush Breath-Hold (`src/systems/wards.js`, `src/audio/horror.js`, `src/mobs/ghost.js`)** (Gemini 4 Neon):
   - Placing `skull_candle`, `soul_lantern`, `soul_torch`, `soul_campfire`, or `funeral_bell` creates a tangible threshold ward: ghosts and minor undead (never elites or bosses) hesitate when stepping within 3 blocks, taking brief slowness and gentle pushback with a pale ward glint; active `ward` blessing (from Pilgrim's Ash or Offerings) carries the same soft personal ward within 4 blocks.
   - Added `Horror.triggerHush(...)` so ambient beds suddenly drop into a brief horror vacuum right before a Ghost wails or when an unseen Nightfiend, Void Watcher, Void Gaunt, or Redmaw closes within 11 blocks in the dark.
