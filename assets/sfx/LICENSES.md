# Sound sample licences

Every file in `assets/sfx/` is cut from one of the packs below. All of them are **CC0 1.0 (public domain
dedication)** (except the underwater set at the end: public domain, CC0 and one CC BY 4.0 recording, credited there), <http://creativecommons.org/publicdomain/zero/1.0/>. Crediting is not required, but we credit
the authors anyway. `manifest.json` lists the exact source file of every sample (the `src` field).

Processing (2026-11-26): decoded to 48 kHz mono, leading silence trimmed, length capped with a short fade,
peak-normalised, loops made seamless with a 1.5 s crossfade, then encoded as Ogg Opus (40 kbit/s for effects,
24 kbit/s for loops).

| pack | author | used for | CC0 proof |
|---|---|---|---|
| Impact Sounds 1.0 | Kenney (kenney.nl) | footsteps on grass, concrete (stone), wood, snow and carpet (wool); hits on stone, wood, plank, metal, plate, glass, soft surfaces; punches; heavy bell (anvil) | <https://kenney.nl/assets/impact-sounds> ("Creative Commons CC0"), and License.txt in the pack: "License: (Creative Commons Zero, CC0)" |
| RPG Audio | Kenney | doors, creaks, latches, coins, cloth and belts (armour), metal pots, books, chop, dirt footsteps | <https://kenney.nl/assets/rpg-audio>, plus License.txt in the pack (CC0) |
| Interface Sounds | Kenney | the few UI sounds (tick, drop, glass, confirmation), the XP orb chime and the item pickup pluck | <https://kenney.nl/assets/interface-sounds>, plus License.txt in the pack (CC0) |
| 100 CC0 SFX | rubberduck | glass shatter, bells and gongs, paper, wooden box, keys, the item pickup plop | <https://opengameart.org/content/100-cc0-sfx> (License: CC0) |
| Different steps on wood, stone, leaves, gravel and mud | TinyWorlds | footsteps on leaves, gravel, mud and wood | <https://opengameart.org/content/different-steps-on-wood-stone-leaves-gravel-and-mud> (License: CC0) |
| Fantozzi's Footsteps (Grass/Sand & Stone) | Fantozzi (submitted by qubodup) | footsteps on sand and stone | <https://opengameart.org/content/fantozzis-footsteps-grasssand-stone> (License: CC0) |
| 42 Snow and gravel footsteps | Corsica_S (submitted by qubodup, released CC0 with the author's permission per the readme in the pack) | footsteps on gravel and on ice | <https://opengameart.org/content/42-snow-and-gravel-footsteps> (License: CC0) |
| 40 CC0 water / splash / slime SFX | rubberduck | small splashes, bubbles, slime, mud steps | <https://opengameart.org/content/40-cc0-water-splash-slime-sfx> (License: CC0) |
| 6 short water splashes | ezwa (submitted by qubodup) | splashes | <https://opengameart.org/content/6-short-water-splashes> (License: CC0) |
| Chunky Explosion | Joth | the nearby explosion | <https://opengameart.org/content/chunky-explosion> (License: CC0) |
| Explosion | TinyWorlds | the short explosion variant | <https://opengameart.org/content/explosion-0> (License: CC0) |
| Explosion somewhere far | pauliuw | far explosions, distant thunder | <https://opengameart.org/content/explosion-somewhere-far> (License: CC0) |
| Muffled Distant Explosion | NenadSimic | far explosions, distant thunder | <https://opengameart.org/content/muffled-distant-explosion> (License: CC0) |
| Sheep baa | AntumDeluge | the sheep (Woolback) | <https://opengameart.org/content/sheep-baa> (License: CC0) |
| Forest bird sounds | pauliuw | birdsong one-shots | <https://opengameart.org/content/forest-bird-sounds> (License: CC0) |
| Mild wind background noise | Bashar3A | (formerly the wind loop; replaced 2026-11-27, it was mostly microphone rumble) | <https://opengameart.org/content/mild-wind-background-noise> (License: CC0) |
| Amb rain loop 1 | Kresiek | the rain loop | <https://opengameart.org/content/amb-rain-loop-1> (License: CC0) |
| Sea and river wave sounds (Vistula) | RandomMind | (formerly the stream and shore loops; replaced 2026-11-27 by the water recordings below) | <https://opengameart.org/content/sea-and-river-wave-sounds> (License: CC0) |
| Crickets ambient noise (loopable) | Wolfgang_ | the night crickets loop | <https://opengameart.org/content/crickets-ambient-noise-loopable> (License: CC0) |
| Dripping water loop | Independent.nu (submitted by qubodup) | the cave drips loop | <https://opengameart.org/content/dripping-water-loop> (License: CC0) |

I checked each OpenGameArt page's "License(s)" field when downloading; every one read exactly "CC0" (no
other licence listed). I confirmed Kenney's licence on the asset page and in the `License.txt` inside each zip.

## Town and biome sounds (assets/sfx/town, assets/sfx/biome)

From Freesound, every one checked on its own page: the licence field reads "Creative Commons 0" and no other licence. We use the site's HQ previews of these CC0 sounds. The manifest lists the sound id as the file name (`../fs/<group>/<id>.ogg`).

Medieval check (2026-11-27): every recording's tags were searched for modern sounds (traffic, street, city, engines, sirens, music, phones, vehicles), and the beds were measured for steady low rumble (distant roads). Removed: a Vienna street market, an Irish pub with music, a stadium crowd, a school campus, a cartoon cowbell, church bells tagged as a music sample, skateboard wheels, a city dawn chorus, an indoor rainforest exhibit, a desert night with people, an urban park in rain, a human owl imitation. Crowd, market, tavern, children and panic beds are processed so no word can be made out: several offset, slightly detuned copies mixed and low-passed (the `babble` note below). Nature beds are high-passed against far rumble. Water (2026-11-27, replacing the synth and the older river loops): brook, river, falls, lake, shore, surf and underwater recordings were chosen by spectrum (no tonal hum, no rumble, no hiss-only takes) and softened (high-pass 80 Hz, low-pass 5-7.5 kHz, highs -4 dB); swim strokes and water steps are cut from swimming and water-movement recordings. Eating and creatures (2026-11-27, replacing synth tones): chewing, crunching, slurping and gulping recordings by food kind; cat, fox, goat, squeaks, bees, zombies, hisses, chitters, growls, roars, screeches, hums, grunts, a cackle, a dolphin, a ghost, frogs (cut from the swamp recording); a fuse, a teleport, war horns. Tags were checked for modern or cartoon sounds (a phone glitch, a sci-fi teleport and cartoon squeaks and bees were left out).

| sound | author | used for (processing) | CC0 proof |
|---|---|---|---|
| ambience cave7.ogg | fonografico | bed_cave | <https://freesound.org/people/fonografico/sounds/636125/> (License: Creative Commons 0) |
| chicken sound - clucking.wav | chanyatenn | town_chicken | <https://freesound.org/people/chanyatenn/sounds/424076/> (License: Creative Commons 0) |
| Kids, toddlers, children playing with parents.wav | SpliceSound | town_children (babble x4, low-pass 1200 Hz) | <https://freesound.org/people/SpliceSound/sounds/260126/> (License: Creative Commons 0) |
| cicadas 8_28_13 10_08 AM.wav | harryScary | bed_cicadas (high-pass 250 Hz) | <https://freesound.org/people/harryScary/sounds/268964/> (License: Creative Commons 0) |
| cicadas.wav | laughatlantic | bed_cicadas (high-pass 250 Hz) | <https://freesound.org/people/laughatlantic/sounds/320113/> (License: Creative Commons 0) |
| Farm Cows | adgrogan2 | town_cow | <https://freesound.org/people/adgrogan2/sounds/719976/> (License: Creative Commons 0) |
| moo.wav | GoombaGuy | town_cow | <https://freesound.org/people/GoombaGuy/sounds/243343/> (License: Creative Commons 0) |
| cows_mooing_mono_4824.wav | Mystikuum | town_cow | <https://freesound.org/people/Mystikuum/sounds/401636/> (License: Creative Commons 0) |
| Cow Moo 2 | invertedturtle | town_cow | <https://freesound.org/people/invertedturtle/sounds/546479/> (License: Creative Commons 0) |
| Caw.ogg | egomassive | town_crow | <https://freesound.org/people/egomassive/sounds/536732/> (License: Creative Commons 0) |
| Hooded Crow: Cawing | Mish7913 | town_crow | <https://freesound.org/people/Mish7913/sounds/741366/> (License: Creative Commons 0) |
| Crow Caw | qubodup | town_crow | <https://freesound.org/people/qubodup/sounds/813115/> (License: Creative Commons 0) |
| Wind blowing into some cactus spine, on the top of the mountain, in the desert of Atacama (Chile). | felix.blume | bed_desert, loop_wind (high-pass 120 Hz; high-pass 120 Hz, low-pass 6.5 kHz) | <https://freesound.org/people/felix.blume/sounds/156414/> (License: Creative Commons 0) |
| Dog Barking Distance - 1.wav | SpaceJoe | town_dog | <https://freesound.org/people/SpaceJoe/sounds/485962/> (License: Creative Commons 0) |
| Dog Bark | aunrea | town_dog | <https://freesound.org/people/aunrea/sounds/495658/> (License: Creative Commons 0) |
| Dog.wav | Weak_Hero | town_dog | <https://freesound.org/people/Weak_Hero/sounds/612858/> (License: Creative Commons 0) |
| Animal Dog Bark And Growl 01.wav | abhisheky948 | town_dog | <https://freesound.org/people/abhisheky948/sounds/625501/> (License: Creative Commons 0) |
| Drone Synth Dark Dramatic Atmo Background Cinematic | szegvari | bed_void | <https://freesound.org/people/szegvari/sounds/585150/> (License: Creative Commons 0) |
| High-Frequency Scratches over a Deep Drone in a Vast Reverberant Space | bassimat | bed_void | <https://freesound.org/people/bassimat/sounds/867250/> (License: Creative Commons 0) |
| Eating a Toastie.wav | squashy555 | eat_soft | <https://freesound.org/people/squashy555/sounds/235905/> (License: Creative Commons 0) |
| eating a croissant 01.wav | inbeeld | eat_soft | <https://freesound.org/people/inbeeld/sounds/320675/> (License: Creative Commons 0) |
| Biting into an apple.wav | 775noise | eat_crunch | <https://freesound.org/people/775noise/sounds/494568/> (License: Creative Commons 0) |
| Apple Munch.wav | GentlemanWalrus | eat_crunch | <https://freesound.org/people/GentlemanWalrus/sounds/518049/> (License: Creative Commons 0) |
| apple crunch eat sound | kirikkola | eat_crunch | <https://freesound.org/people/kirikkola/sounds/822335/> (License: Creative Commons 0) |
| Crunchy cookie eating.wav | Morgan169 | eat_crunch | <https://freesound.org/people/Morgan169/sounds/362024/> (License: Creative Commons 0) |
| Eat_Crunchy.mp3 | schoman3 | eat_crunch | <https://freesound.org/people/schoman3/sounds/507453/> (License: Creative Commons 0) |
| Drink gulp.wav | ZacMakesLOUDNoises | drink_gulp | <https://freesound.org/people/ZacMakesLOUDNoises/sounds/187951/> (License: Creative Commons 0) |
| Drink_Gulp.mp3 | Defaultv | drink_gulp | <https://freesound.org/people/Defaultv/sounds/534336/> (License: Creative Commons 0) |
| Drinking Tea From a Cup Slowly | R1nkata | drink_gulp | <https://freesound.org/people/R1nkata/sounds/723602/> (License: Creative Commons 0) |
| Gulp - Gulp | yuliana_yurukova | drink_gulp | <https://freesound.org/people/yuliana_yurukova/sounds/772532/> (License: Creative Commons 0) |
| Gross horror eating sounds | LUMEdev | eat_meat | <https://freesound.org/people/LUMEdev/sounds/819496/> (License: Creative Commons 0) |
| sipping a coffee | florianreichelt | eat_slurp | <https://freesound.org/people/florianreichelt/sounds/447388/> (License: Creative Commons 0) |
| Slurping soup  making noise -  tomando sopa fazendo barulho | levi_cunha | eat_slurp | <https://freesound.org/people/levi_cunha/sounds/872130/> (License: Creative Commons 0) |
| swallowing water | miacx | eat_swallow | <https://freesound.org/people/miacx/sounds/614488/> (License: Creative Commons 0) |
| Swallowing | oldhiccup | eat_swallow | <https://freesound.org/people/oldhiccup/sounds/725310/> (License: Creative Commons 0) |
| amb_forest.wav | Dokuta_Gerovv | bed_forest (high-pass 180 Hz) | <https://freesound.org/people/Dokuta_Gerovv/sounds/662084/> (License: Creative Commons 0) |
| AMBForst_Birds_Day_Yport_260128_edn | kevinklang | bed_dawn, bed_forest (high-pass 180 Hz; high-pass 200 Hz) | <https://freesound.org/people/kevinklang/sounds/843607/> (License: Creative Commons 0) |
| Cicadas and frogs - Antioquia Suroccidental - Bolombolo Colombia | fenixevendir | bed_frogs, mob_frog (high-pass 220 Hz) | <https://freesound.org/people/fenixevendir/sounds/502204/> (License: Creative Commons 0) |
| crowing_cock.wav | alice_d25 | town_rooster | <https://freesound.org/people/alice_d25/sounds/245830/> (License: Creative Commons 0) |
| Gallina.wav | sbaneat | town_chicken | <https://freesound.org/people/sbaneat/sounds/393053/> (License: Creative Commons 0) |
| HEN - 1 | SamuelGremaud | town_chicken | <https://freesound.org/people/SamuelGremaud/sounds/517778/> (License: Creative Commons 0) |
| horse neigh shortened.wav | shadoWisp | town_horse | <https://freesound.org/people/shadoWisp/sounds/269571/> (License: Creative Commons 0) |
| Morning rainforest.m4a | lkillam7 | bed_jungle (high-pass 160 Hz) | <https://freesound.org/people/lkillam7/sounds/634887/> (License: Creative Commons 0) |
| Boiling Liquid 1 | Yoyodaman234 | bed_lava | <https://freesound.org/people/Yoyodaman234/sounds/334671/> (License: Creative Commons 0) |
| pot boiling.WAV | jonsept | bed_lava | <https://freesound.org/people/jonsept/sounds/579112/> (License: Creative Commons 0) |
| dripping rain hitting leaves 2 | newtad1 | bed_rain_leaves (high-pass 200 Hz) | <https://freesound.org/people/newtad1/sounds/836411/> (License: Creative Commons 0) |
| navette de métier à tisser.wav | Naïma | town_loom | <https://freesound.org/people/Na%C3%AFma/sounds/510266/> (License: Creative Commons 0) |
| Bees buzzing 1 | fthgurdy | mob_bee | <https://freesound.org/people/fthgurdy/sounds/528935/> (License: Creative Commons 0) |
| Bee Buzz 2 | AKkingStudio | mob_bee | <https://freesound.org/people/AKkingStudio/sounds/582684/> (License: Creative Commons 0) |
| Witch's Laugh.wav | NikoMyth | mob_cackle | <https://freesound.org/people/NikoMyth/sounds/348142/> (License: Creative Commons 0) |
| Mad Magician Laugh Low Quality | qubodup | mob_cackle | <https://freesound.org/people/qubodup/sounds/857070/> (License: Creative Commons 0) |
| cat meow | tuberatanka | mob_cat | <https://freesound.org/people/tuberatanka/sounds/110011/> (License: Creative Commons 0) |
| SND_CatHighMeows.wav | megrez7274 | mob_cat | <https://freesound.org/people/megrez7274/sounds/508686/> (License: Creative Commons 0) |
| Begging Meow | Lukey1028 | mob_cat | <https://freesound.org/people/Lukey1028/sounds/732521/> (License: Creative Commons 0) |
| Small Cat Meow | PolterKaist | mob_cat | <https://freesound.org/people/PolterKaist/sounds/795848/> (License: Creative Commons 0) |
| Insect Animal Growl Chitter | SecureSubset | mob_chitter | <https://freesound.org/people/SecureSubset/sounds/800277/> (License: Creative Commons 0) |
| Dolphin Noise-.wav | jfournier18 | mob_dolphin | <https://freesound.org/people/jfournier18/sounds/456151/> (License: Creative Commons 0) |
| foxBark2.wav | Setzilla | mob_fox | <https://freesound.org/people/Setzilla/sounds/173208/> (License: Creative Commons 0) |
| Barking 2.wav | Mrthenoronha | mob_fox | <https://freesound.org/people/Mrthenoronha/sounds/420449/> (License: Creative Commons 0) |
| Barking 5.wav | Mrthenoronha | mob_fox | <https://freesound.org/people/Mrthenoronha/sounds/420452/> (License: Creative Commons 0) |
| Ghost Breath.wav | Argon098 | mob_ghost | <https://freesound.org/people/Argon098/sounds/338344/> (License: Creative Commons 0) |
| Ghost Kid sigh, less verb | HorrorAudio | mob_ghost | <https://freesound.org/people/HorrorAudio/sounds/507451/> (License: Creative Commons 0) |
| Happy Goat | poodaddy69 | mob_goat | <https://freesound.org/people/poodaddy69/sounds/495688/> (License: Creative Commons 0) |
| Goat Baa.mp3 | satoristudios3 | mob_goat | <https://freesound.org/people/satoristudios3/sounds/677217/> (License: Creative Commons 0) |
| Nigerian Dwarf Buck Goat | satoristudios3 | mob_goat | <https://freesound.org/people/satoristudios3/sounds/677220/> (License: Creative Commons 0) |
| Dog Shih Tzu Growling 03.wav | Glitchedtones | mob_growl | <https://freesound.org/people/Glitchedtones/sounds/372537/> (License: Creative Commons 0) |
| Low dog growl | randbsoundbites | mob_growl | <https://freesound.org/people/randbsoundbites/sounds/829986/> (License: Creative Commons 0) |
| growl 9.wav | _stubb | mob_growl | <https://freesound.org/people/_stubb/sounds/389653/> (License: Creative Commons 0) |
| large_animal_groan_growl.wav | Vaporpup | mob_growl | <https://freesound.org/people/Vaporpup/sounds/571386/> (License: Creative Commons 0) |
| GruntM.ogg | egomassive | mob_grunt | <https://freesound.org/people/egomassive/sounds/536751/> (License: Creative Commons 0) |
| Man Struggle.wav | HenKonen | mob_grunt | <https://freesound.org/people/HenKonen/sounds/682137/> (License: Creative Commons 0) |
| ManGrunting | dvdiso | mob_grunt | <https://freesound.org/people/dvdiso/sounds/786287/> (License: Creative Commons 0) |
| Grunt 3 | aulix24 | mob_grunt | <https://freesound.org/people/aulix24/sounds/795468/> (License: Creative Commons 0) |
| hiss3.wav | Reitanna | mob_hiss | <https://freesound.org/people/Reitanna/sounds/343928/> (License: Creative Commons 0) |
| Snake Hiss | xoiziox | mob_hiss | <https://freesound.org/people/xoiziox/sounds/553374/> (License: Creative Commons 0) |
| Hisss 2.m4a | Zeval34 | mob_hiss | <https://freesound.org/people/Zeval34/sounds/578484/> (License: Creative Commons 0) |
| hmm.wav | kanyonwyvern | mob_hum | <https://freesound.org/people/kanyonwyvern/sounds/697497/> (License: Creative Commons 0) |
| hmm2.wav | kanyonwyvern | mob_hum | <https://freesound.org/people/kanyonwyvern/sounds/699008/> (License: Creative Commons 0) |
| Cat meowing and purr.wav | 14FPanskaZummer_Jakub | mob_purr | <https://freesound.org/people/14FPanskaZummer_Jakub/sounds/418160/> (License: Creative Commons 0) |
| House Cats - Tom Cat, Purr | TheKingOfGeeks360 | mob_purr | <https://freesound.org/people/TheKingOfGeeks360/sounds/807969/> (License: Creative Commons 0) |
| 26-Roar.wav | cazadordoblekatana | mob_roar | <https://freesound.org/people/cazadordoblekatana/sounds/429124/> (License: Creative Commons 0) |
| Roar.wav | Music15tree | mob_roar | <https://freesound.org/people/Music15tree/sounds/491443/> (License: Creative Commons 0) |
| High Pitched Roar | FaraiGame1 | mob_roar | <https://freesound.org/people/FaraiGame1/sounds/615886/> (License: Creative Commons 0) |
| [SFX] weird high-pitched screech noise | waveplaySFX | mob_screech | <https://freesound.org/people/waveplaySFX/sounds/394638/> (License: Creative Commons 0) |
| Corella screech x2 | magicthighs | mob_screech | <https://freesound.org/people/magicthighs/sounds/436572/> (License: Creative Commons 0) |
| squeak.wav | semccab | mob_squeak | <https://freesound.org/people/semccab/sounds/154381/> (License: Creative Commons 0) |
| mouse squek.mp3 | FairCashew | mob_squeak | <https://freesound.org/people/FairCashew/sounds/684866/> (License: Creative Commons 0) |
| SZ_Zombies_05.wav | PaulMorek | mob_zombie | <https://freesound.org/people/PaulMorek/sounds/196723/> (License: Creative Commons 0) |
| Zombie Attack | soykevin | mob_zombie | <https://freesound.org/people/soykevin/sounds/213509/> (License: Creative Commons 0) |
| Zombie1.wav | CrocyTC | mob_zombie | <https://freesound.org/people/CrocyTC/sounds/353063/> (License: Creative Commons 0) |
| Zombie Growl 5.wav | tonsil5 | mob_zombie | <https://freesound.org/people/tonsil5/sounds/555417/> (License: Creative Commons 0) |
| Machinery Inside Top Of Windmill (Veendermolen in Roelofarendsveen).aif | RutgerMuller | town_mill | <https://freesound.org/people/RutgerMuller/sounds/148292/> (License: Creative Commons 0) |
| Windmill and Crows 01.wav | LiftPizzas | town_mill | <https://freesound.org/people/LiftPizzas/sounds/611152/> (License: Creative Commons 0) |
| Wind_howl_minor.mp3 | Defaultv | bed_highwind | <https://freesound.org/people/Defaultv/sounds/534353/> (License: Creative Commons 0) |
| Burlingame howling wind.wav | Andron827 | bed_highwind, loop_wind (high-pass 120 Hz, low-pass 6.5 kHz) | <https://freesound.org/people/Andron827/sounds/646874/> (License: Creative Commons 0) |
| owl.wav | stomachache | owl | <https://freesound.org/people/stomachache/sounds/53262/> (License: Creative Commons 0) |
| Owl Recording | smllfrey84 | owl | <https://freesound.org/people/smllfrey84/sounds/763652/> (License: Creative Commons 0) |
| Crowd in panic | IENBA | town_panic (babble x3, low-pass 2400 Hz) | <https://freesound.org/people/IENBA/sounds/491405/> (License: Creative Commons 0) |
| Pig.ogg | egomassive | town_pig | <https://freesound.org/people/egomassive/sounds/536746/> (License: Creative Commons 0) |
| Swine - Pig; Dinosaur-like Grunt | TheKingOfGeeks360 | town_pig | <https://freesound.org/people/TheKingOfGeeks360/sounds/842313/> (License: Creative Commons 0) |
| Rain on Shed Roof | timothyd4y | bed_rain_roof (high-pass 140 Hz) | <https://freesound.org/people/timothyd4y/sounds/527499/> (License: Creative Commons 0) |
| Rain on roofs | xkeril | bed_rain_roof (high-pass 140 Hz) | <https://freesound.org/people/xkeril/sounds/669487/> (License: Creative Commons 0) |
| Quake Short.wav | TheMinkman | rumble | <https://freesound.org/people/TheMinkman/sounds/199803/> (License: Creative Commons 0) |
| Sawing Wood | Mateusz_Chenc | town_saw | <https://freesound.org/people/Mateusz_Chenc/sounds/519661/> (License: Creative Commons 0) |
| Sawing Wood.mp3 | Bricklover | town_saw | <https://freesound.org/people/Bricklover/sounds/532880/> (License: Creative Commons 0) |
| deeper saw wood.wav | Pagey1969 | town_saw | <https://freesound.org/people/Pagey1969/sounds/566037/> (License: Creative Commons 0) |
| Anvil - Lokomo 125 kg - Hammer on 6mm steel 1 time | ldezem | town_smithy | <https://freesound.org/people/ldezem/sounds/386129/> (License: Creative Commons 0) |
| Metal hit_1(sword, hammer, blacksmith).wav | o_ciz | town_smithy | <https://freesound.org/people/o_ciz/sounds/475416/> (License: Creative Commons 0) |
| Forging | adamcreeper | town_smithy | <https://freesound.org/people/adamcreeper/sounds/780503/> (License: Creative Commons 0) |
| CROWD | SamuelGremaud | town_crowd, town_market, town_tavern (babble x5, low-pass 1100 Hz; babble x5, low-pass 900 Hz; babble x7, low-pass 650 Hz) | <https://freesound.org/people/SamuelGremaud/sounds/545756/> (License: Creative Commons 0) |
| market ambiance, walla, background talking | camdenavenue | town_crowd, town_market (babble x5, low-pass 1100 Hz; babble x5, low-pass 900 Hz) | <https://freesound.org/people/camdenavenue/sounds/853387/> (License: Creative Commons 0) |
| Babbling Brook | KEPPLER1332 | water_brook (soft: high-pass 80 Hz, low-pass 7500 Hz, highs -4 dB) | <https://freesound.org/people/KEPPLER1332/sounds/691616/> (License: Creative Commons 0) |
| r17 babbling brook | Democrocernus | water_brook (soft: high-pass 80 Hz, low-pass 6000 Hz, highs -4 dB) | <https://freesound.org/people/Democrocernus/sounds/818648/> (License: Creative Commons 0) |
| Small Waves Lapping on Lake Ontario Close Perspective | robotjay | water_lake (soft: high-pass 80 Hz, low-pass 7500 Hz, highs -4 dB) | <https://freesound.org/people/robotjay/sounds/518467/> (License: Creative Commons 0) |
| Lapping lake waves med detail cottage 24 96 180722.wav | TRP | water_lake (soft: high-pass 80 Hz, low-pass 5000 Hz, highs -4 dB) | <https://freesound.org/people/TRP/sounds/573171/> (License: Creative Commons 0) |
| Atmos Dam Lake Water Lapping Manly Australia | DangerLaef | water_lake (soft: high-pass 80 Hz, low-pass 7500 Hz, highs -4 dB) | <https://freesound.org/people/DangerLaef/sounds/827295/> (License: Creative Commons 0) |
| Water flowing in a small river of the High Atlas in Morocco. | felix.blume | water_river (soft: high-pass 80 Hz, low-pass 7500 Hz, highs -4 dB) | <https://freesound.org/people/felix.blume/sounds/156014/> (License: Creative Commons 0) |
| Small waterfall and flowing river. | Tom_Kaszuba | water_river (soft: high-pass 80 Hz, low-pass 6500 Hz, highs -4 dB) | <https://freesound.org/people/Tom_Kaszuba/sounds/660250/> (License: Creative Commons 0) |
| River flowing below waterfall. | Tom_Kaszuba | water_falls (soft: high-pass 80 Hz, low-pass 7000 Hz, highs -4 dB) | <https://freesound.org/people/Tom_Kaszuba/sounds/660258/> (License: Creative Commons 0) |
| 200906 Water waves lapping, lake, gentle, close, PEC 9am.flac | TRP | water_shore (soft: high-pass 80 Hz, low-pass 7500 Hz, highs -4 dB) | <https://freesound.org/people/TRP/sounds/568819/> (License: Creative Commons 0) |
| the sea.WAV | HOGGanimation | water_shore (soft: high-pass 80 Hz, low-pass 7500 Hz, highs -4 dB) | <https://freesound.org/people/HOGGanimation/sounds/612692/> (License: Creative Commons 0) |
| water splash.wav | VacekH | water_splash (soft: high-pass 80 Hz, low-pass 8000 Hz, highs -4 dB) | <https://freesound.org/people/VacekH/sounds/189504/> (License: Creative Commons 0) |
| BGSaSc Ocean Large Waves Pebble Beach Stones Rumble.wav | Profispiesser | water_surf (soft: high-pass 80 Hz, low-pass 7000 Hz, highs -4 dB) | <https://freesound.org/people/Profispiesser/sounds/543819/> (License: Creative Commons 0) |
| Ocean Waves on Beach | goochiano | water_surf (soft: high-pass 80 Hz, low-pass 7000 Hz, highs -4 dB) | <https://freesound.org/people/goochiano/sounds/623052/> (License: Creative Commons 0) |
| Creek Swimming.mp3 | JazzyBay | water_step, water_stroke (soft: high-pass 80 Hz, low-pass 7000 Hz, highs -4 dB) | <https://freesound.org/people/JazzyBay/sounds/435055/> (License: Creative Commons 0) |
| Water, Gentle Movement.wav | Daen23 | water_step, water_stroke (soft: high-pass 80 Hz, low-pass 7000 Hz, highs -4 dB) | <https://freesound.org/people/Daen23/sounds/431627/> (License: Creative Commons 0) |
| Ambiance_Underwater_Stereo.wav | Nox_Sound | water_under (soft: high-pass 80 Hz, low-pass 1800 Hz, highs -4 dB) | <https://freesound.org/people/Nox_Sound/sounds/482116/> (License: Creative Commons 0) |
| Fresh and light snowfall | florianreichelt | bed_snow | <https://freesound.org/people/florianreichelt/sounds/455929/> (License: Creative Commons 0) |
| water wheel mill in the forest 3 | rozhkovkirill | town_waterwheel | <https://freesound.org/people/rozhkovkirill/sounds/724850/> (License: Creative Commons 0) |
| Chain Rattling - 1 | Roxis_Boy | town_well | <https://freesound.org/people/Roxis_Boy/sounds/401622/> (License: Creative Commons 0) |
| metal_chain_pickup1 | funkysandwich | town_well | <https://freesound.org/people/funkysandwich/sounds/871035/> (License: Creative Commons 0) |
| whoosh.mp3 | usagi_mira | whoosh | <https://freesound.org/people/usagi_mira/sounds/334130/> (License: Creative Commons 0) |
| Whoosh | qubodup | whoosh | <https://freesound.org/people/qubodup/sounds/60013/> (License: Creative Commons 0) |
| quick woosh | florianreichelt | whoosh | <https://freesound.org/people/florianreichelt/sounds/683101/> (License: Creative Commons 0) |
| Whoosh Short | FartCTO | whoosh | <https://freesound.org/people/FartCTO/sounds/789840/> (License: Creative Commons 0) |
| wolf 2.wav | genel | wolf | <https://freesound.org/people/genel/sounds/399186/> (License: Creative Commons 0) |
| 13-Aullido Lobo.wav | efsdcnveoi | wolf | <https://freesound.org/people/efsdcnveoi/sounds/427694/> (License: Creative Commons 0) |
| Match Sizzle 01 | squareal | fx_fuse | <https://freesound.org/people/squareal/sounds/237402/> (License: Creative Commons 0) |
| Match Sizzle 02 | squareal | fx_fuse | <https://freesound.org/people/squareal/sounds/237407/> (License: Creative Commons 0) |
| war horn.wav | adharca | fx_horn | <https://freesound.org/people/adharca/sounds/539956/> (License: Creative Commons 0) |
| Booga Booga War Horn Variant 4 | Palaniru | fx_horn | <https://freesound.org/people/Palaniru/sounds/720204/> (License: Creative Commons 0) |
| Teleport - Rpg | colorsCrimsonTears | fx_teleport | <https://freesound.org/people/colorsCrimsonTears/sounds/563542/> (License: Creative Commons 0) |
| magic-sound | SkySpeira | fx_teleport | <https://freesound.org/people/SkySpeira/sounds/714261/> (License: Creative Commons 0) |

From OpenGameArt (licence field "CC0"; `dog-barking-mono` was skipped because it is OGA-BY 3.0):

| pack | author | used for | CC0 proof |
|---|---|---|---|
| Crow | fvcalderan | town_crow | <https://opengameart.org/content/crow> (License: CC0) |
| Crow caw | zeroisnotnull | town_crow | <https://opengameart.org/content/crow-caw> (License: CC0) |
| Crows singing | IgnasD | town_crow | <https://opengameart.org/content/crows-singing> (License: CC0) |
| Blacksmith's hammer | VishwaJai | town_smithy | <https://opengameart.org/content/blacksmiths-hammer> (License: CC0) |
| Hammer on anvil | themightyglider | town_smithy | <https://opengameart.org/content/hammer-on-anvil> (License: CC0) |
| Children voices | Yaroslav_Novikov | town_children | <https://opengameart.org/content/children-voices> (License: CC0) |
| Chain winch sounds | bart | town_well | <https://opengameart.org/content/chain-winch-sounds> (License: CC0) |
| Horse trotting | EZduzziteh | town_trot | <https://opengameart.org/content/horse-trotting> (License: CC0) |

## Underwater set (`assets/sfx/under`, 2026-11-28)

Leif: "underwater sound effects and bubbles like Subnautica, actual samples you find, with our own effects in our own
synths." Twelve freely licensed hydrophone and water recordings from Wikimedia Commons, processed by
`tools/uwsamples.mjs` through our own chain (filters, granular stretch, pitch layers, and the Rust Aetherplant Long
Hall FDN reverb in `core/src/synth.rs`), then encoded as Ogg Opus. `manifest.json` lists the Commons files behind
every sample (`src`). CC0 and public-domain sources need no credit; **CC BY 4.0 requires it**: the current loop
(`uw_current`) is derived from "Underwater sound of a river" by Thomas Bresson, CC BY 4.0
(<https://creativecommons.org/licenses/by/4.0/>), changed as described above.

| Commons file | author / source | licence | used for |
|---|---|---|---|
| [161691 felixblume dolphin-screaming-underwater-in-caribbean-sea-mexico.wav](https://commons.wikimedia.org/wiki/File:161691_felixblume_dolphin-screaming-underwater-in-caribbean-sea-mexico.wav) | Felix Blume (freesound.org/people/felix.blume) | CC0 1.0 | shallow sunlit water bed (uw_shallow) |
| [Humpbackwhale2.ogg](https://commons.wikimedia.org/wiki/File:Humpbackwhale2.ogg) | Spyrogumas (own work) | CC0 1.0 | ocean bed (uw_ocean), distant calls (uw_call) |
| [Akhumphi1x.ogg](https://commons.wikimedia.org/wiki/File:Akhumphi1x.ogg) | NOAA PMEL Vents (US government work) | Public domain | distant calls (uw_call) |
| [Beluga vocalizations.ogg](https://commons.wikimedia.org/wiki/File:Beluga_vocalizations.ogg) | Fisheries Research Agency Japan / NOAA NMFS | Public domain | calls (uw_call), a deep groan (uw_creak) |
| [Sperm Whale Ordinary Clicks.ogg](https://commons.wikimedia.org/wiki/File:Sperm_Whale_Ordinary_Clicks.ogg) | Kurzon (own work) | CC0 1.0 | fish clicks (uw_click) |
| [Sperm Whale Slow Clicks.ogg](https://commons.wikimedia.org/wiki/File:Sperm_Whale_Slow_Clicks.ogg) | NOAA SWFSC (US government work) | Public domain | far clicks (uw_click) |
| [Svalbard Sample for Wiki.ogg](https://commons.wikimedia.org/wiki/File:Svalbard_Sample_for_Wiki.ogg) | Max Eastley (bearded seals and ice, Svalbard) | Public domain (released by the author) | ocean and deep beds (uw_ocean, uw_deep), metallic groans (uw_creak) |
| [Bloop real.ogg](https://commons.wikimedia.org/wiki/File:Bloop_real.ogg) | NOAA PMEL (US government work) | Public domain | deep bed (uw_deep), eerie swells (uw_swell) |
| [Upsweep 20×.ogg](https://commons.wikimedia.org/wiki/File:Upsweep_20%C3%97.ogg) | NOAA PMEL (US government work) | Public domain | deep bed (uw_deep), eerie swells (uw_swell) |
| [Water bubbles chortling.ogg](https://commons.wikimedia.org/wiki/File:Water_bubbles_chortling.ogg) | stephan (pdsounds.org) | Public domain | every bubble (uw_bubble, uw_bubble_burst, uw_pop), kelp rustle, cave drips, the breath out |
| [Water vaporizing on hot stones.ogg](https://commons.wikimedia.org/wiki/File:Water_vaporizing_on_hot_stones.ogg) | natalie (pdsounds.org) | Public domain | vent hiss (uw_vent), sand shifting (uw_sand), the breath out |
| [Underwater sound of a river.mp3](https://commons.wikimedia.org/wiki/File:Underwater_sound_of_a_river.mp3) | Thomas Bresson (own work) | **CC BY 4.0** | the current (uw_current) |

Considered and not used: "Killer whale.ogg" (public domain claimed, no author given) and "MH370 Underwater Sound.ogg" (status unclear).
