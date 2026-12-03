// Which village-site rule this world was made with (meta.siteRules; main.js sets it before the generator and sends it to
// the workers). 0: worlds from before R112 keep their terrain as it was; 1: ravine-free villages (R112) and snowy
// shores without sand (R177); 2: modular farmsteads (structgen/yard.js: fields, pens, sheds, wells and woodpiles as
// modules on graded ground, every entrance joined by paths, trees cleared round the yard).
// 3: village woodpiles are real store piles (src/storepile.js).
// 4: crypt stairs to the Deep rise inside small churches, and the Deep's lamps change with depth (src/deep/depth.js).
// A leaf module with no imports: importing it never changes the order the block registrations load in.
export const SITE_RULES = { v: 0 };
// the rule a world made now gets (main.js, server-mp)
export const SITE_RULES_NOW = 4;
