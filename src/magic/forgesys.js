// Great furnaces in play (src/magic/forge.js is the pure part): the one tick every kiln runs (the kiln, the fast ore
// kiln, the food oven), the forge cache kept fresh by block changes, the forge brick recipe, and SERVICES.forge for
// the builders who want it (warlord forge-fortresses, the kingdom's smiths: src/realm).
// Main thread and MP server (imported by main.js next to aura.js); no document, no three.js.
import { BLOCKS, ITEMS, BY_NAME as B } from '../blocks.js';
import { BE_TICK, HOOKS, SERVICES } from '../registry.js';
import * as CK from '../cooking.js';
import { SMELT, FUEL, smeltSource } from '../recipes.js';
import { topEss } from './essence.js';
import { placeAt } from './polarity.js';
import * as FG from './forge.js';
import { PLANS } from '../works/book.js';

const cache = new FG.ForgeCache();
export const forgeCache = () => cache;
const hooked = new WeakSet();
function hook(game) {
  if (hooked.has(game) || !game.events?.on) return;
  hooked.add(game);
  game.events.on('neighbor', (x, y, z) => cache.touch(game.world?.dim | 0, x, y, z));
}
// the forge a kiln at (x, y, z) belongs to (cached; rescanned when a block near it changes)
export function forgeAt(game, x, y, z) {
  const w = game.world;
  return cache.get(w.dim | 0, x, y, z, game.ticks | 0, () => {
    let place = null; try { place = placeAt(game, x + 0.5, y, z + 0.5, game.player); } catch { place = null; }
    let pp = null; try { pp = SERVICES.placePower?.(game, x, y, z) || null; } catch { pp = null; }   // power from what is built round it (src/works/place.js)
    return FG.forgeOf((a, b, c) => w.get(a, b, c), x, y, z, place, pp);
  });
}
const xpRoll = (x, rnd = Math.random) => { const f = Math.floor(x); return f + (rnd() < x - f ? 1 : 0); };
// the kiln options for forge f (null: exactly classic)
export function kilnOpts(f, rnd = Math.random) {
  return {
    smelt: SMELT, fuel: FUEL, bucket: B.bucket, source: smeltSource, forge: f, roll: rnd,
    need: FG.needOf, burnMul: FG.burnMulOf, yieldOf: FG.yieldOf, great: FG.greatRecipe,
    xpOf: res => xpRoll(CK.xpFor(res) * FG.xpMulOf(f), rnd),   // classic per-item experience, a forge's more; paid when the output is taken
    empower(st, inp, F, r) { const e = FG.empowerEss(st.ess || null, topEss(inp), F, r, st.id); if (e && e !== st.ess) st.ess = e; },
  };
}
const SPARK = { kiln: 0x888888, blast: 0xff9a40, oven: 0x9a9a9a };
const ticker = (station, off, on) => (game, be, x, y, z) => {
  hook(game);
  const w = game.world, id = w.get(x, y, z);
  if (id !== B[off] && id !== B[on]) return;   // the block is gone (the entity waits for its break handler)
  const f = forgeAt(game, x, y, z);
  if (f.tier) be.forge = { t: f.tier, nm: FG.forgeName(f), l: f.lean, S: f.S, m: f.meter, nx: f.next }; else delete be.forge;   // the screen's title and meter (src/works/ui.js)
  const r = CK.kilnTick(be, station, kilnOpts(f));
  if (r.done) game.events?.emit?.('smelt', r.done, r.n || 1);
  const lit = r.lit;
  if (lit && id === B[off]) w.set(x, y, z, B[on]);
  if (!lit && id === B[on]) w.set(x, y, z, B[off]);
  if (lit && Math.random() < 0.1 + 0.35 * (f.S || 0)) game.particles?.spark?.(x + 0.5, y + 1, z + 0.5, f.tier >= 3 ? (f.lean <= -0.35 ? 0xc04aff : f.lean >= 0.35 ? 0xffe08a : 0xff7a20) : SPARK[station]);
};
BE_TICK.kiln = ticker('kiln', 'kiln', 'kiln_lit');
if (B.blast_kiln !== undefined) BE_TICK.blast_kiln = ticker('blast', 'blast_kiln', 'blast_kiln_lit');
if (B.smoke_oven !== undefined) BE_TICK.smoke_oven = ticker('oven', 'smoke_oven', 'smoke_oven_lit');

// forge bricks: four bricks round a magma block
HOOKS.recipes.push(({ shaped }) => {
  if (B.forge_bricks === undefined || B.bricks === undefined || B.magma_rock === undefined) return;
  shaped([' B ', 'BMB', ' B '], { B: B.bricks, M: B.magma_rock }, B.forge_bricks, 4, 'forge');
});

// for other builders: the forge at a spot, what a smith gives for a thing, an example build (src/works/book.js PLANS:
// 1 hot kiln, 2 forge, 3 great furnace, 4 legend forge; any sensible build counts, these are only examples)
export const GREAT_FURNACE_PLAN = (tier = 3) => PLANS.forge[Math.max(1, Math.min(4, tier | 0)) - 1]();
SERVICES.forge = { at: forgeAt, name: FG.forgeName, smithValue: FG.smithValue, rarity: FG.forgeRarity, plan: GREAT_FURNACE_PLAN, craftStep: FG.craftStep, enchantStep: FG.enchantStep };
export { FG };
