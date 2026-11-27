// The realm grid (a realm is REALM x REALM landmark cells of 640): a leaf module so the 2D plan and structgen
// can both read it without an import cycle (plan2d/atlas.js, plan2d/routes.js, structgen/land.js, structures.js)
export const REALM = 4;
