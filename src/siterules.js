// Which village-site rule this world was made with (meta.siteRules; main.js sets it before the generator and sends it to
// the workers). 0: worlds from before R112 keep their terrain as it was; 1: ravine-free villages (R112) and snowy
// shores without sand (R177); 2: modular farmsteads (structgen/yard.js: fields, pens, sheds, wells and woodpiles as
// modules on graded ground, every entrance joined by paths, trees cleared round the yard).
// 3: village woodpiles are real store piles (src/storepile.js).
// 4: crypt stairs to the Deep rise inside small churches, and the Deep's lamps change with depth (src/deep/depth.js).
// 5: houses composed round their household, a room for each need (structgen/rooms.js: hearth, bedrooms with a bed for
// everyone, pantry, workshop by trade, washroom, study, shrine, store, joined by doors); yard parts each serve a named need
// (water, heat, food, waste) with a path to the house; village houses get their own small yard between the plots and lanes.
// Wild vines, berry bushes and fruit trees and old vineyard rows (flora/wildfruit.js, structgen/vineyard.js) stand in
// worlds made with rule 4 or later.
// A leaf module with no imports: importing it never changes the order the block registrations load in.
// 6: every fruit its own wild plant (apple, strawberry, raspberry, bilberry, elder, quince, fig, cinder thorn),
// bramble, wild vegetable patches and mushroom colonies (flora/wildfruit.js); mushrooms no longer fall out of grass.
export const SITE_RULES = { v: 0 };
export const WILD_FRUIT_RULE = 4;
// the rule a world made now gets (main.js, server-mp)
export const ORCHARD_RULE = 6;
export const SITE_RULES_NOW = 6;
