// Extension points for gameplay packages. Packages import this and register; shared files only dispatch.
export const SYSTEMS = [];      // { name, tick?(game), randomTick?(game, x, y, z, id), onScheduled?(game, x, y, z, kind), onNeighbor?(game, x, y, z, old, b), save?(), load?(o) }
export const BE_TYPES = {};     // type -> () => fresh block-entity state
export const BE_TICK = {};      // type -> (game, be, x, y, z) every tick while loaded
export const UI_SCREENS = {};   // block def.ui -> (game, be, x, y, z)
export const AI = {};           // mob def.ai -> (entities, e, ctx {dx, dy, dz, dist, target, game})
export const VEHICLE_TYPES = {}; // kind -> { create(game, x, y, z), tick(game, v), render?(game, v, alpha) }
export function system(s) { const i = SYSTEMS.findIndex(x => x.name === s.name); if (i >= 0) SYSTEMS[i] = s; else SYSTEMS.push(s); return s; }
// Player and frame hooks (parity package, src/systems/parity). Each list is called in order by one line in the
// shared file named after it; a hook that returns a value other than undefined decides for everyone after it.
//   playerMove(player, input) -> true: this hook moved the player this tick (riding, gliding); player.js skips its own physics
//   playerHurt(player, amount, cause, from, attacker) -> number: the new amount (0 = blocked); player.js hurt()
//   render(game, dt, alpha): after entities are drawn (vehicles, thrown things); main.js render()
//   projectileHit(entities, pr, hit) -> true: the projectile flies on (piercing); entities.js tickProjectiles
//   effectAdd(target, name, level, ticks) -> number: the new duration; effects.js Effects.add (src/magic/aura.js: place field)
//   spawnMul(game, x, y, z) -> number: multiplies the monster spawn chance there (1 = classic); spawns.js spawnTick
//   craft(stack, inputs) : a crafted stack was just made from inputs (adds essence: theirs, the place's); recipes.js craftResult
//   blockDrop(game, x, y, z, id) -> extra fields for the mined block's drop (its essence), or undefined; main.js breakBlock
//   loot(game, be, x, y, z) : a generated chest was just filled (add books by place); main.js blockEntity
//   place(game, {hit, stack, d, place, x, y, z}) -> true: placed (or refused) here; a number: place that id instead; main.js use
//   mobSteer(game, e, tx, ty, tz) -> {mx, mz}: the way a chasing mob walks toward its target (paths round walls); entities.js melee
//   click(game, 'attack' | 'use') -> true: a parity thing under the crosshair took the click (carts, boats); main.js attackOrMine / use
//   inventory(game) -> true: this hook opened its own screen for the inventory key (riding a horse: its saddle, armour and packs); main.js keys
//   fieldAt(field, x, y, z, f) -> a field to use instead (living things on top of the block field: pets at home, src/pets); src/magic/field.js at
export const HOOKS = { playerMove: [], playerHurt: [], render: [], projectileHit: [], effectAdd: [], spawnMul: [], craft: [], click: [], mobSteer: [], place: [], blockDrop: [], sow: [], cropLost: [], fieldAt: [], inventory: [], loot: [], recipes: [] };   // recipes: (api {shaped, shapeless}) run once by finalizeRecipes, for packages recipes.js imports (no cycle)
// shared services one package offers others: SERVICES.nav = { navigate, findPath, profileOf, unsafeStep, standable, cachedGet } (src/systems/parity/ai/nav.js)
export const SERVICES = {};
