// Preserving: the drying rack and the crock (src/kitchen/pantry.js DRY, SMOKE, CROCK).
//   drying rack   hang up to four things (meat, fish, fruit, herbs, mushrooms); in daylight out of the rain they dry
//                 (jerky, dried fish, raisins, prunes, dried herbs ...); over a fire (one or two blocks below) they
//                 smoke instead, twice as fast (smoked fish, smoked sausage, smoked ham). Use empty-handed to take.
//   crock         salt and vegetables pickle (pickles, sauerkraut, pickled onions, beets, peppers, turnips); milk and
//                 salt age into cheese; grapes, apples, honey and barley ferment into wine, cider, mead and ale;
//                 nightshade into a dark wine, angelica into a cordial. The lid goes on by itself; when the crock
//                 is ready, use it empty-handed (drinks: with a glass flask) to take what it made.
// Pure state functions (rackTick, crockAdd, crockTick, crockTake) plus the block wiring (wirePreserves).
import { BLOCKS, ITEMS, BY_NAME as B } from '../blocks.js';
import { BE_TYPES, BE_TICK, UI_SCREENS } from '../registry.js';
import { DRY, SMOKE, RACK_TICKS, CROCK, CROCK_TICKS } from './pantry.js';
import { heatOfBlock } from './pot.js';

const name = id => ITEMS[id]?.name || '';
const creative = g => g?.player?.mode === 'creative';
export const RACK_SLOTS = 4, CROCK_MAX = 4, SALT_MAX = 4;

// ---------------------------------------------------------------- drying rack
export const newRack = () => ({ items: [null, null, null, null], t: [0, 0, 0, 0] });
export const rackOut = (id, smoking) => { const o = (smoking ? SMOKE : DRY)[name(id)]; return o && B[o] !== undefined ? B[o] : null; };
export const canHang = id => !!(DRY[name(id)] || SMOKE[name(id)]);
export function rackAdd(be, stack) {
  if (!stack || !canHang(stack.id)) return false;
  const i = be.items.findIndex(s => !s); if (i < 0) return false;
  be.items[i] = { id: stack.id, n: 1 }; be.t[i] = 0; return true;
}
// one tick: smoking (heat below) or drying (sun: day and dry); returns the number of items finished this tick
export function rackTick(be, { smoking = false, sun = false } = {}) {
  let done = 0;
  for (let i = 0; i < RACK_SLOTS; i++) {
    const s = be.items[i]; if (!s || s.done) continue;
    const out = rackOut(s.id, smoking); if (out === null || (!smoking && !sun)) continue;
    if (++be.t[i] >= (smoking ? RACK_TICKS.smoke : RACK_TICKS.dry)) { be.items[i] = { id: out, n: 1, done: true }; be.t[i] = 0; done++; }
  }
  return done;
}
export function rackTake(be) { const out = []; for (let i = 0; i < RACK_SLOTS; i++) if (be.items[i]) { out.push({ id: be.items[i].id, n: 1 }); be.items[i] = null; be.t[i] = 0; } return out; }
const rackSmoking = (w, x, y, z) => heatOfBlock(w.get(x, y - 1, z)) > 0 || heatOfBlock(w.get(x, y - 2, z)) > 0;
const rackSun = (game, w, x, y, z) => {
  const day = typeof game.daylight === 'number' ? game.daylight > 0.4 : ((game.time ?? 6000) % 24000) < 12500;
  const wx = game.weather; if (!day || wx?.raining === true || wx?.state === 'rain' || wx?.state === 'thunder') return false;
  try { return typeof w.skyExposed === 'function' ? !!w.skyExposed(x, y + 1, z) : true; } catch { return true; }
};

// ---------------------------------------------------------------- crock
export const newCrock = () => ({ items: [], salt: 0, t: 0, out: null, back: [] });
export function crockRecipe(be) {
  const ids = be.items.map(s => s.id); if (!ids.length) return null;
  const first = name(ids[0]);
  if (!ids.every(id => id === ids[0])) return null;
  return CROCK.find(c => c.ins.includes(first) && (!c.salt || be.salt > 0)) || null;
}
export const crockAccepts = id => CROCK.some(c => c.ins.includes(name(id)));
// put one thing in (salt, or an ingredient of the same kind as what is in); returns true when it went in
export function crockAdd(be, stack) {
  if (!stack || be.out) return false;
  if (name(stack.id) === 'salt') { if (be.salt >= SALT_MAX) return false; be.salt++; be.t = 0; return true; }
  if (!crockAccepts(stack.id) || be.items.length >= CROCK_MAX || (be.items.length && be.items[0].id !== stack.id)) return false;
  be.items.push({ id: stack.id, n: 1 }); be.t = 0; return true;
}
// one tick: returns 'done' when it finished, 'working' while it works, null when idle
export function crockTick(be) {
  if (be.out) return null;
  const rc = crockRecipe(be); if (!rc) { be.t = 0; return null; }
  if (++be.t < CROCK_TICKS) return 'working';
  const n = be.items.length, out = B[rc.out]; if (out === undefined) return null;
  be.out = { id: out, n: rc.n * n };
  if (rc.back && B[rc.back] !== undefined) be.back.push({ id: B[rc.back], n });
  if (rc.salt) be.salt = Math.max(0, be.salt - Math.ceil(n / 2));
  be.items = []; be.t = 0;
  return 'done';
}
// take what it made: drinks need a glass flask each (container: the held stack, used up one per drink)
export function crockTake(be, container = null) {
  if (!be.out) { const back = be.back.splice(0); return back; }
  const d = ITEMS[be.out.id], res = [...be.back.splice(0)];
  if (d?.returns) {
    const fl = B.glass_flask; if (!container || container.id !== fl || container.n <= 0) return res;
    const k = Math.min(be.out.n, container.n); container.n -= k; res.push({ id: be.out.id, n: k }); be.out.n -= k;
    if (be.out.n <= 0) be.out = null;
    return res;
  }
  res.push({ ...be.out }); be.out = null;
  return res;
}

// ---------------------------------------------------------------- wiring
const drop = (game, st, x, y, z) => { if (st && st.n > 0) game.entities?.dropItem?.(st.id, st.n, x + 0.5, y + 0.9, z + 0.5); };
const give = (game, st, x, y, z) => { const left = game.player?.give?.(st.id, st.n) ?? st.n; if (left > 0) drop(game, { id: st.id, n: left }, x, y, z); };
function rackUse({ game, x, y, z, stack }) {
  const be = game.blockEntity(x, y, z, 'kitchen_rack'), p = game.player;
  if (stack && canHang(stack.id)) { if (rackAdd(be, stack)) { if (!creative(game)) p.consumeHeld(); game.audio?.place?.('wool'); setRack(game, x, y, z, be); } return true; }
  if (!stack) { for (const st of rackTake(be)) give(game, st, x, y, z); game.audio?.play?.('pop'); setRack(game, x, y, z, be); return true; }
  return false;
}
function setRack(game, x, y, z, be) {
  const w = game.world, id = w.get(x, y, z), full = be.items.some(Boolean);
  if (full && id === B.drying_rack) w.set(x, y, z, B.drying_rack_full);
  if (!full && id === B.drying_rack_full) w.set(x, y, z, B.drying_rack);
}
function rackTicker(game, be, x, y, z) {
  const w = game.world, id = w.get(x, y, z); if (id !== B.drying_rack && id !== B.drying_rack_full) return;
  if (!be.items.some(s => s && !s.done)) return;
  const smoking = rackSmoking(w, x, y, z);
  const done = rackTick(be, { smoking, sun: smoking ? false : ((game.ticks | 0) % 20 === 0 ? (be._sun = rackSun(game, w, x, y, z)) : be._sun ?? rackSun(game, w, x, y, z)) });
  if (smoking && Math.random() < 0.05) game.particles?.spark?.(x + 0.5, y + 0.9, z + 0.5, 0x9a9a9a);
  if (done) game.audio?.play?.('pop');
}
const rackBreak = ({ x, y, z, game }) => { const be = game.blockEntity?.(x, y, z, 'kitchen_rack'); if (be && !creative(game)) for (const st of rackTake(be)) drop(game, st, x, y, z); };

function crockUse({ game, x, y, z, stack }) {
  const be = game.blockEntity(x, y, z, 'kitchen_crock'), p = game.player;
  if (be.out || be.back.length) {
    if (!stack || stack.id === B.glass_flask) {
      const got = crockTake(be, stack); for (const st of got) give(game, st, x, y, z);
      if (stack && stack.n <= 0 && p.inv) p.inv[p.sel] = null;
      if (got.length) game.audio?.play?.('pop');
      setCrock(game, x, y, z, be); game.ui?.refresh?.();
      return true;
    }
    return true;
  }
  if (stack && crockAdd(be, stack)) {
    const d = ITEMS[stack.id];
    if (!creative(game)) { p.consumeHeld(); if (d?.name === 'milk_bucket' && B.bucket !== undefined) { /* the bucket comes back when the cheese is done (rc.back) */ } }
    game.audio?.place?.('gravel'); setCrock(game, x, y, z, be);
    return true;
  }
  if (!stack && be.items.length) { for (const st of be.items.splice(0)) give(game, st, x, y, z); be.t = 0; setCrock(game, x, y, z, be); return true; }
  return true;
}
function setCrock(game, x, y, z, be) {
  const w = game.world, id = w.get(x, y, z);
  const want = be.out ? B.crock_ready : crockRecipe(be) ? B.crock_sealed : B.crock;
  if (id !== want && (id === B.crock || id === B.crock_sealed || id === B.crock_ready)) w.set(x, y, z, want);
}
function crockTicker(game, be, x, y, z) {
  const id = game.world.get(x, y, z); if (id !== B.crock && id !== B.crock_sealed && id !== B.crock_ready) return;
  const ev = crockTick(be);
  if (ev === 'done') { setCrock(game, x, y, z, be); game.audio?.play?.('pop'); game.events?.emit?.('kitchen', 'done', [x, y, z]); }
  else if (ev === 'working' && id !== B.crock_sealed) setCrock(game, x, y, z, be);
}
const crockBreak = ({ x, y, z, game }) => { const be = game.blockEntity?.(x, y, z, 'kitchen_crock'); if (!be || creative(game)) return; for (const st of [...be.items, ...be.back, ...(be.out ? [be.out] : [])]) drop(game, st, x, y, z); for (let k = 0; k < be.salt; k++) drop(game, { id: B.salt, n: 1 }, x, y, z); };

export function wirePreserves() {
  for (const n of ['drying_rack', 'drying_rack_full']) if (B[n] !== undefined) Object.assign(BLOCKS[B[n]], { onUse: rackUse, kitchenUse: rackUse, onBreak: rackBreak, onPlace: ({ x, y, z, game }) => game.blockEntity(x, y, z, 'kitchen_rack') });
  for (const n of ['crock', 'crock_sealed', 'crock_ready']) if (B[n] !== undefined) Object.assign(BLOCKS[B[n]], { onUse: crockUse, kitchenUse: crockUse, onBreak: crockBreak, onPlace: ({ x, y, z, game }) => game.blockEntity(x, y, z, 'kitchen_crock') });
  BE_TYPES.kitchen_rack = newRack; BE_TICK.kitchen_rack = rackTicker; UI_SCREENS.kitchen_rack = (game, be, x, y, z) => rackUse({ game, x, y, z, stack: game.player.held() });
  BE_TYPES.kitchen_crock = newCrock; BE_TICK.kitchen_crock = crockTicker; UI_SCREENS.kitchen_crock = (game, be, x, y, z) => crockUse({ game, x, y, z, stack: game.player.held() });
}
