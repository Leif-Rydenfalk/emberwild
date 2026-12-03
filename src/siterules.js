// Which village-site rule this world was made with (meta.siteRules; main.js sets it before the generator and sends it to
// the workers). 0: worlds from before R112 keep their terrain as it was; 1: ravine-free villages (R112) and snowy
// shores without sand (R177).
// A leaf module with no imports: importing it never changes the order the block registrations load in.
export const SITE_RULES = { v: 0 };
