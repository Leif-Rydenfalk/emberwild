// Parity package (main thread): classic mechanics registered through src/registry.js (SYSTEMS, HOOKS, item hooks).
// Each module installs itself on import; content (ids) lives in src/content/parity.js.
import '../thinice.js';   // thin ice creaks, then breaks under a jump
import './thrown.js';   // thrown things that carry a stack (spears, pearls): never lost
import './combat.js';   // shield, crossbow, spear, mace, spyglass, rift pearl, golden gear
import './blocks.js';   // falling blocks, anvil wear, iron doors, gel and honey, crawl/swim pose
import './realm.js';    // soul anchor, Warden rematch, rift gateways
import './navigate.js';  // compass, lodestone, echo compass, sun dial, charts, explorer charts, cartography, name plates
import './glimmer.js';   // glimmer circuits: power 0-15, wires, torches, relays, gauges, watchers, rams, funnels, throwers, plates, snares, sensors
import './vehicles.js';  // tracks and mine carts, boats, riding (saddle, barding, strider), drift wings and sky rockets
import './mobworld.js'; // classic explosions with blast resistance, mob gear, chasing mobs path round walls
import './fauna.js';    // bear, llama, dolphin, squid, turtle (scute, shell), axolotl, frog
import './support.js';  // classic support: plants, crops, carpets, tracks, doors pop off; hanging vines; tall pairs; settle pass for floating fluids
import './build.js';    // stairs/slab placement, plaster (concrete), fired clay and glazed tiles, travel chests keep contents, rift chest, recipe unlocks
import './place.js';    // wall torches/buttons/levers, ladders on the clicked wall, trapdoor halves, snow layers stack, scaffolding reach 6
import './wonders.js';  // crystal growth, mystery stew, conduit, hush catalyst/shrieker, trial cages + vault seals, bees in hives, heads, urns, effect swirls, falling dripstone
import './gamepad.js';  // gamepad: sticks, triggers, bumpers, classic console layout
import './ai/brain.js'; // mob brains: classic goals, sight/hearing/memory, A* paths (ai/nav.js), safety for every walking AI
import './ai/home.js';  // home energy: good homes keep monsters and raids off, evil homes make monsters your side
import './ai/danger.js'; // danger with distance and depth: armour, size, strength, abilities, magic (falls off near a good home)
import './ai/attract.js'; // attraction: a lived-in home draws settlers, wolves wanting a master, wandering animals
import './ai/more.js';  // fliers' 3D paths, fish schools, wolf packs, head look, spacing, knockback recovery, SERVICES.nav
import './populate.js'; // chunk-generation herds kept with their chunk, bats in caves
import './bestiary.js'; // bog bodies, grave knights, bone riders, burrowers, glow crawlers, deep stalker, deer, boar, birds, owls, fireflies, elites
import './haunt.js';    // haunted making: crafted gear rolls bonus enchantments / special effects, stronger with haunted things carried and the home field
import './souls.js';    // cozy and warm (regeneration pace), souls from kills, lootLuck(game, { depth, underground, place })
import './remains.js';  // remains: bones, hides, feathers... carry where they came from and stats from it; strong bone meal grows more
import './quality.js';  // every unit its own make (bell, mean classic, per-unit in stacks), bones as sticks, bone handles, magic-tree sticks
import './relics.js';  // relics: pilgrim's ash, thorn circlet, mourning bell, eclipse lens, saint's knucklebone; funeral bells; whispers at relic places
import './claims.js';  // claiming relic places, sanctums and Hunger altars: sneak-use ritual, XP, boons, polarity, lore, secret recipes
