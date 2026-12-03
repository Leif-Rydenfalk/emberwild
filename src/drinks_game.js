// The cauldron and the barrel in the world (rules: src/drinks.js). Imports gameplay_blocks.js first: both blocks are the
// village's own (barrel 608, cauldron 613), so worlds already made have them. No ticking and no new blocks: a block entity
// keeps the times and everything is worked out when somebody looks.
import './gameplay_blocks.js';
import { BLOCKS, ITEMS, BY_NAME as B } from './blocks.js';
import { HOOKS, BE_TYPES, UI_SCREENS } from './registry.js';
import { shaped } from './recipes.js';
import { heatBelow } from './kitchen/pot.js';
import { worldTick } from './growth.js';
import { hash3, mulberry } from './noise.js';
import { wrapForeignItems } from './kitchen/install.js';
import { TRADES } from './trades.js';
import * as D from './drinks.js';

const SIDES = [[1, 0], [-1, 0], [0, 1], [0, -1]];
const creative = g => g.player?.mode === 'creative';
const say = (game, text) => game.ui?.toast?.(text);
const holdsNothing = be => !(be.items || []).some(Boolean);
const give = (game, name, n = 1) => {
  const id = B[name]; if (id === undefined || n <= 0) return;
  const left = game.player.give(id, n);
  if (left > 0) game.giveOrStash ? game.giveOrStash({ id, n: left }) : game.dropStack?.({ id, n: left });
};
// one of what is held goes, one of `name` comes (creative keeps its hands as they are)
const swap = (game, name, took = 1) => { if (creative(game)) return; game.player.consumeHeld(took); if (name) give(game, name); };

// ---------------------------------------------------------------- the barrel
export function barrelUse({ x, y, z, game, stack, click }) {
  if (game.world.get(x, y, z) !== B.barrel) return false;
  const p = game.player, name = stack ? ITEMS[stack.id]?.name : null, now = worldTick(game);
  if (p.sneak && stack && name !== 'mug' && name !== 'glass_flask' && !D.kindOfDrink(name)) return false;   // building against it
  const k = game.beKey(x, y, z), fresh = !game.blockEntities.has(k), be = game.blockEntity(x, y, z, 'chest');
  if (fresh && !be.drink) game.events?.emit?.('chest', k, be.items.some(Boolean));   // first looked into (as openBlockUI says it)
  const drinkHeld = name && D.kindOfDrink(name);
  if (!be.drink) {
    if (!drinkHeld || !holdsNothing(be) || p.sneak) return false;   // an ordinary barrel: it opens
  }
  if (click === false) return true;   // a held button does one thing
  if (name === 'mug' || name === 'glass_flask') {
    const r = D.draw(be.drink, name, now);
    if (!r.drink) { say(game, r.why); return true; }
    if (r.left) be.drink = r.left; else delete be.drink;
    be.mine = true; swap(game, r.drink);
    game.audio?.play?.('splash'); say(game, `${D.LABEL[r.drink]}. ${r.left ? r.left.n + ' left' : 'The barrel is empty'}`);
  } else if (drinkHeld) {
    const r = D.pour(be.drink || null, name, now);
    if (!r.ok) { say(game, r.why); return true; }
    be.drink = r.barrel; be.mine = true; swap(game, D.vesselOf(name));
    game.audio?.play?.('splash'); say(game, D.describeBarrel(be.drink, now));
  } else say(game, D.describeBarrel(be.drink, now));
  game.ui?.refresh?.();
  return true;
}
// a full barrel is not broken by a stray blow: sneak to spill it
function barrelBreak({ x, y, z, game }) {
  const be = game.blockEntities?.get(game.beKey(x, y, z));
  if (!be?.drink) return true;
  if (!creative(game) && !game.player.sneak) { say(game, 'There is drink in it: draw it off, or sneak and break to spill it'); return false; }
  delete be.drink; return true;
}

// ---------------------------------------------------------------- the cauldron
const potAt = (game, x, y, z) => { const be = game.blockEntity(x, y, z, 'brew_pot'); if (be.water === undefined) Object.assign(be, D.emptyPot()); return be; };
const clearPot = c => { Object.assign(c, D.emptyPot()); delete c.grain; delete c.fruit; };
// the empty barrel beside the cauldron (no drink, no goods)
function barrelBeside(game, x, y, z) {
  for (const [dx, dz] of SIDES) {
    if (game.world.get(x + dx, y, z + dz) !== B.barrel) continue;
    const be = game.blockEntity(x + dx, y, z + dz, 'chest');
    if (!be.drink && holdsNothing(be)) return be;
  }
  return null;
}
export function cauldronUse({ x, y, z, game, stack, click }) {
  if (game.world.get(x, y, z) !== B.cauldron) return false;
  const name = stack ? ITEMS[stack.id]?.name : null, p = game.player, now = worldTick(game);
  if (p.sneak && stack) return false;
  if (click === false) return true;
  const c = potAt(game, x, y, z), heated = heatBelow(game.world, x, y, z) > 0;
  D.potHeat(c, heated, now);
  const added = name ? D.potAdd(c, name, stack.n) : null;
  if (added) {
    if (added.took) { c.mine = true; swap(game, added.gives, added.took); game.audio?.play?.('splash'); D.potHeat(c, heated, now); }
    say(game, added.why || D.describePot(c, heated, now));
  } else if (p.sneak && !stack && (c.kind || c.water)) {
    if (D.potRaw(c)) { if (!creative(game)) give(game, c.grain || c.fruit, c.n); say(game, 'You take the makings back out'); } else say(game, 'You tip the cauldron out');
    clearPot(c);
  } else if (D.potReady(c, now)) {
    const cask = barrelBeside(game, x, y, z);
    if (!cask) say(game, 'Stand an empty barrel right beside the cauldron');
    else {
      cask.drink = D.fillBarrel(c.kind, now); cask.mine = true; clearPot(c);
      game.audio?.play?.('splash'); say(game, D.describeBarrel(cask.drink, now));
    }
  } else if (c.kind === 'wine' && c.n >= D.NEED.wine && !stack) {
    c.treads++; game.audio?.play?.('splash'); say(game, D.describePot(c, heated, now));
  } else say(game, D.describePot(c, heated, now));
  game.ui?.refresh?.();
  return true;
}
function cauldronBreak({ x, y, z, game }) {
  const k = game.beKey?.(x, y, z), be = game.blockEntities?.get(k);
  if (!be || be.type !== 'brew_pot') return true;
  if (be.kind && !D.potRaw(be) && !creative(game) && !game.player.sneak) { say(game, 'A brew is in it: ladle it into a barrel, or sneak and break to spill it'); return false; }
  if (be.kind && D.potRaw(be) && !creative(game)) give(game, be.grain || be.fruit, be.n);
  game.blockEntities.delete(k); return true;
}

// ---------------------------------------------------------------- barrels of the villages' cellars, pantries, taverns
export function seedWorldBarrel(game, be, x, y, z) {
  if (game.world.get(x, y, z) !== B.barrel || be.drink) return;
  let c = null; try { c = game.gen?.chestStoryAt?.(x, y, z, game.world?.dim | 0); } catch { c = null; }
  if (!c || c.classic) return;
  const drink = D.seedBarrel({ role: c.role, level: c.level, cond: c.cond }, mulberry((hash3(x, y, z, (game.seed | 0) + 4471) * 4294967296) >>> 0), worldTick(game));
  if (drink) { be.drink = drink; be.items.fill(null); }
}

export function installDrinks() {
  BE_TYPES.brew_pot = () => D.emptyPot();
  UI_SCREENS.brew_pot = () => {};
  Object.assign(BLOCKS[B.barrel], { onUse: barrelUse, kitchenUse: barrelUse, onBreak: barrelBreak, sneakUse: true });
  // (a ui keeps held food from being eaten at it; waterlog false: a water bucket fills it, not the block's cell)
  Object.assign(BLOCKS[B.cauldron], { onUse: cauldronUse, kitchenUse: cauldronUse, onBreak: cauldronBreak, sneakUse: true, waterlog: false, ui: 'brew_pot' });
  if (!HOOKS.loot.includes(seedWorldBarrel)) HOOKS.loot.push(seedWorldBarrel);
  D.addDrinkTrades(TRADES);   // the folk buy drink by what it is worth, and sell some
  wrapForeignItems();   // the glass flask's own use gives way at a barrel
  if (B.mug !== undefined) shaped(['PSP', 'PPP'], { P: B.oak_planks, S: B.stick }, B.mug, 4);
}
installDrinks();
