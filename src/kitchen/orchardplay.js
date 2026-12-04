// Orchard behaviour (main thread, node-safe): the fruit tales and the ledger, tomatoes climbing a rope, mushroom
// colonies on rich soil, the knife in the field (straw from grass, more from a carcass), crates and sacks, and the
// slices an unfinished placed feast still holds when it is broken. Wired by src/kitchen/install.js.
import { BLOCKS, ITEMS, BY_NAME as B } from '../blocks.js';
import { FRUIT_TALES, ledgerPages } from './tales.js';
import { CRATES, SACKS, CUPBOARDS } from './larderblocks.js';

const creative = g => g?.player?.mode === 'creative';
const drop = (game, id, n, x, y, z, extra) => { if (id !== undefined && n > 0) game.entities?.dropItem?.(id, n, x + 0.5, y + 0.5, z + 0.5, extra); };

// ---------------------------------------------------------------- tales: checked every two seconds, a slot scan
export function tellTales(game) {
  const p = game.player; if (!p?.inv || creative(game)) return null;
  p.tales ||= new Set();
  for (const s of p.inv) {
    const name = s && ITEMS[s.id]?.name; if (!name || !FRUIT_TALES[name] || p.tales.has(name)) continue;
    const first = !p.tales.size;
    p.tales.add(name);
    game.ui?.toast?.(`${FRUIT_TALES[name][0]}. ${FRUIT_TALES[name][1]}`, 'lore');
    game.audio?.play?.('page');
    // the ledger comes with the first tale (inventory full: it lies at your feet; two paper, string and an apple make another)
    if (first && B.orchard_ledger !== undefined && p.give?.(B.orchard_ledger, 1)) drop(game, B.orchard_ledger, 1, p.pos.x - 0.5, p.pos.y, p.pos.z - 0.5);
    return name;   // one at a time
  }
  return null;
}

// ---------------------------------------------------------------- tomatoes on ropes
export const ROPE_CHANCE = { climb: 0.2, ripen: 0.18 };
export function tomatoRopeTick(game, x, y, z, id, rng = Math.random) {
  const w = game.world;
  if (id !== B.tomatoes_3 && id !== B.tomato_rope && id !== B.tomato_rope_ripe) return false;
  if (w.get(x, y + 1, z) === B.rope && rng() < ROPE_CHANCE.climb) w.set(x, y + 1, z, B.tomato_rope);
  if (id === B.tomato_rope && rng() < ROPE_CHANCE.ripen) w.set(x, y, z, B.tomato_rope_ripe);
  return true;
}
export function pickTomatoRope({ game, x, y, z }) {
  if (game.world.get(x, y, z) !== B.tomato_rope_ripe) return false;
  drop(game, B.tomato, 1 + (Math.random() * 2 | 0), x, y, z); game.world.set(x, y, z, B.tomato_rope); game.audio?.play?.('pop');
  return true;
}

// ---------------------------------------------------------------- mushroom colonies
export function plantColony({ game, x, y, z, stack }) {
  const name = stack && ITEMS[stack.id]?.name, kind = name === 'brown_mushroom' ? 'brown' : name === 'red_mushroom' ? 'red' : null;
  if (!kind || game.player?.sneak || game.world.get(x, y + 1, z) !== 0) return false;
  game.world.set(x, y + 1, z, B[kind + '_colony_0']); game.audio?.place?.('grass');
  if (!creative(game)) game.player.consumeHeld?.();
  return true;
}

// ---------------------------------------------------------------- the knife
const holdsKnife = game => !!ITEMS[game.player?.held?.()?.id]?.knife;
export const STRAW_CHANCE = 0.3;
export function knifeStraw(o, rng = Math.random) {
  const { game, x, y, z } = o || {};
  if (game && !creative(game) && holdsKnife(game) && rng() < STRAW_CHANCE) drop(game, B.straw, 1, x, y, z);
}
// a knife-killed animal gives one more of its meat; a snoutling a ham half the time
export function butcher(game, e, rng = Math.random) {
  if (!holdsKnife(game) || e?.playerHitAt === undefined || !Array.isArray(e.deathLoot)) return;
  const meat = e.deathLoot.find(([id]) => /^(raw_meat|raw_beef|raw_chicken|raw_rabbit|mutton)$/.test(ITEMS[id]?.name || ''));
  if (!meat) return;
  e.deathLoot.push([meat[0], 1]);
  if (e.type === 'snoutling' && rng() < 0.5) e.deathLoot.push([B.ham, 1]);
}

// ---------------------------------------------------------------- recipes
export function addLarderRecipes(m) {
  if (!m?.shaped) return;
  const src = 'kitchen';
  for (const [block, item] of [...CRATES, ...SACKS]) if (B[block] !== undefined && B[item] !== undefined) {
    m.shaped(['AAA', 'AAA', 'AAA'], { A: B[item] }, B[block], 1, src);
    m.shapeless([B[block]], B[item], 9, src);
  }
  for (const [block, planks] of CUPBOARDS) if (B[planks] !== undefined) m.shaped(['PPP', 'S S', 'PPP'], { P: B[planks], S: B.stick }, B[block], 1, src);
  m.shaped(['SSS'], { S: B.straw }, B.straw_mat, 3, src);
  m.shaped(['R R', ' R ', 'R R'], { R: B.rope }, B.safety_net, 2, src);
}

// ---------------------------------------------------------------- wiring
export function installOrchard() {
  const d = ITEMS[B.orchard_ledger];
  if (d) d.onUse = ({ game }) => { game.ui?.loreScreen?.({ title: 'Orchard Ledger', pages: ledgerPages(game.player.tales), kind: 'book' }); };
  for (const n of ['tomato_rope', 'tomato_rope_ripe']) {
    const ripe = n.endsWith('ripe');
    BLOCKS[B[n]].onBreak = ({ game, x, y, z }) => { if (creative(game)) return; drop(game, B.rope, 1, x, y, z); if (ripe) drop(game, B.tomato, 1 + (Math.random() * 2 | 0), x, y, z); };
  }
  Object.assign(BLOCKS[B.tomato_rope_ripe], { onUse: pickTomatoRope, kitchenUse: pickTomatoRope });
  for (const n of ['tall_grass', 'tall_grass_top']) {
    const g = BLOCKS[B[n]]; if (!g || g._knifeStraw) continue;
    const orig = g.onBreak; g._knifeStraw = true;
    g.onBreak = function (o) { const r = orig?.call(this, o); knifeStraw(o); return r; };
  }
}
