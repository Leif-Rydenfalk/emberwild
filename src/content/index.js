// Package content (blocks/items/painters) registered in a fixed order; imported by gameplay_blocks.js so the
// worker and the main thread register identical ids. Packages append one import line here.
import './alchemy.js';      // WP4 alchemy and stations (blocks 820-859, items 1570-1639)
import './building.js';     // WP7 building, decoration, rules and meta (blocks 920-999, items 1730-1799)
import './mobs.js';         // WP5 folk, raids, hostile roster (blocks 860-879, items 1640-1679)
import './farming.js';     // WP3 farming, food, animals, fishing (blocks 760-819, items 1500-1569)
import './fluids.js';       // WP1 fluids, fire, weather and sky (blocks 650-679, items 1450-1469)
import './medieval.js';      // Structures medieval blocks (TENTATIVE 227-252, see medieval.js)
import './worldgen_extra.js'; // worldgen v6 painters (withered lands)
import './kitchen.js';      // Kitchen: pots, slush, cutting board, crops, feasts (blocks 256-299, items 1800-1999)
