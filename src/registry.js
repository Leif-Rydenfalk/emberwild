// Extension points for gameplay packages. Packages import this and register; shared files only dispatch.
export const SYSTEMS = [];      // { name, tick?(game), randomTick?(game, x, y, z, id), onScheduled?(game, x, y, z, kind), onNeighbor?(game, x, y, z, old, b), save?(), load?(o) }
export const BE_TYPES = {};     // type -> () => fresh block-entity state
export const BE_TICK = {};      // type -> (game, be, x, y, z) every tick while loaded
export const UI_SCREENS = {};   // block def.ui -> (game, be, x, y, z)
export const AI = {};           // mob def.ai -> (entities, e, ctx {dx, dy, dz, dist, target, game})
export const VEHICLE_TYPES = {}; // kind -> { create(game, x, y, z), tick(game, v), render?(game, v, alpha) }
export function system(s) { const i = SYSTEMS.findIndex(x => x.name === s.name); if (i >= 0) SYSTEMS[i] = s; else SYSTEMS.push(s); return s; }
