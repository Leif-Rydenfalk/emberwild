// Package content (blocks/items/painters) registered in a fixed order; imported by gameplay_blocks.js so the
// worker and the main thread register identical ids. Packages append one import line here.
import './alchemy.js';      // WP4 alchemy and stations (blocks 820-859, items 1570-1639)
import './building.js';     // WP7 building, decoration, rules and meta (blocks 920-999, items 1730-1799)
import './mobs.js';         // WP5 folk, raids, hostile roster (blocks 860-879, items 1640-1679)
import './farming.js';     // WP3 farming, food, animals, fishing (blocks 760-819, items 1500-1569)
import './fluids.js';       // WP1 fluids, fire, weather and sky (blocks 650-679, items 1450-1469)
import './medieval.js';      // Structures medieval blocks (TENTATIVE 227-252 and 112-114, see medieval.js)
import './worldgen_extra.js'; // worldgen v6 painters (withered lands)
import './kitchen.js';      // Kitchen: pots, slush, cutting board, crops, feasts (blocks 256-299, items 1800-1999); pantry and menu (blocks 36000-36259, items 36400-36839, src/kitchen/menureg.js)
import './imported.js';   // World import: blocks for imported saves (blocks 2100-3999, items counted down from 3999)
import './parity.js';     // Parity: classic mechanics content (blocks 300-399, items 1680-1729 and 1470-1499)
import './athanor.js';    // Home aura: the Athanor and its elixirs (blocks 880-888, items 2020-2027), src/magic/aura.js
import './realm.js';      // Lore & realms: fungi, nuggets, ember charge, glimmer arrow (blocks/items 29200-29205, orient: false)
import './companions.js'; // Pets and followers: the war horn (items 28700-29199), src/pets, src/army
import './pile.js';       // the Pile: things nobody had room for (block 32400, src/pile.js)
import './storepile.js';  // store piles: woodpile, stone stack, coal heap, sack stack, earth heap (blocks 37600-37689, src/storepile.js)
import './coins.js';      // copper and gold coins (items 32500-32501), minted from nuggets
import './underworld.js'; // the underworld: hold stone, lanterns, nests, mazes, lichen bread, cave fish (blocks 32600-32614, items 32700-32703), src/plan3d
import './settlement.js'; // Settlements: wagon wheels, blighted soil, gravestones, marble, flower beds, paintings (blocks 32800-32819), src/structgen/settlement.js
import './enchanting.js';  // enchanting and golden food: the enchanted golden apple (items 33100-33109)
import { applyStackPolicy } from '../stacking.js';
applyStackPolicy();   // stack sizes after all content above: dishes, flasks and filled buckets stack to 16 (src/stacking.js)
import './books.js';      // Knowledge books by category (items 2028-2035), src/magic/books.js
import './larder.js';     // Freshness: salt and rotten food (items 2036-2037), src/magic/freshness.js
import './arcane.js';     // magical architecture: balustrades, flagstones, gothic wall pieces, runes, soul braziers (blocks 33400-33416), src/structgen/arcane.js
import './relics.js';     // dark-fantasy motifs and relics (blocks 33200-33212, items 33300-33304), src/structgen/relics.js, src/systems/parity/relics.js
import './deep.js';       // the Deep: dread masonry, cursed lanterns, deep rock (blocks 33500-33506), src/deep
import './kingdom.js';    // the kingdom: the sigil, sealed writs and scrolls, the book of law (items 34000-34049), src/realm
import './forge.js';      // Great furnaces: forge bricks (block 34200), src/magic/forge.js, src/magic/forgesys.js
import './works.js';      // Powered builds and machinery: millstone, bellows, potion / relic / crystal shelves, the Book of Works (blocks 34210-34219, items 34220-34229), src/works
import './furniture.js';  // cozy furniture: chairs, stool, table (blocks 34300-34305), src/structgen/interior.js, src/villagers/rest.js
import './horror.js';     // the rift trap of deadly evil castles: dread sigil, spent sigil (blocks 37400-37401), src/systems/dreadtrap.js
import './drinks.js';   // the mug and the drinks (items 37750-37756), src/drinks.js, src/drinks_game.js
import './gilded_shelves.js';   // golden and iron-bound bookshelves (blocks 37500-37505)
