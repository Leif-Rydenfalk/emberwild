// Combat gear with classic rules: shield blocking, crossbow (charge, Triad Shot, Skewer, Quickdraw), thrown spear
// (Homing, Undertow, Stormcall, Harpoon), mace smash, spyglass zoom, rift pearl teleport, golden gear recipes.
import { BY_NAME as B, ITEMS, BLOCKS } from '../../blocks.js';
import { system, HOOKS } from '../../registry.js';
import * as BAL from '../../balance.js';
import { shaped } from '../../recipes.js';
import { tag } from '../../materials.js';
import { strike, rainingAt, weatherState } from '../../weather.js';
import { throwThing, lookDir } from './thrown.js';

const isShield = s => s && ITEMS[s.id]?.name === 'shield';
const isCrossbow = s => s && (ITEMS[s.id]?.name === 'crossbow' || ITEMS[s.id]?.crossbow);
const isSpear = s => s && /^(tide_spear|tide_fork)$/.test(ITEMS[s.id]?.name || '');
const isSpyglass = s => s && ITEMS[s.id]?.name === 'spyglass';
const HOLD_ITEMS = d => !!(d && (d.food || d.name === 'bow' || d.name === 'crossbow' || d.potion !== undefined || /spear|fork|spyglass/.test(d.name)));
const ench = (s, k) => s?.ench?.[k] | 0;
export const aquatic = e => !!(e?.def && (e.def.aquatic || e.def.ai === 'fish' || /drown|tide|fish|squid|turtle|axolotl|guardian|cod|salmon/.test(e.type || '')));

// per-game state (one player)
export const S = { shieldT: 0, shieldOff: 0, cbT: 0, spearT: 0, prevRight: false, pearlCd: 0 };

// ---------------------------------------------------------------- shield
export function shieldStack(p) { return isShield(p.held()) ? { st: p.held(), main: true } : isShield(p.offhand?.[0]) && !HOLD_ITEMS(p.heldDef?.()) ? { st: p.offhand[0], main: false } : null; }
export const blocking = g => S.shieldT >= BAL.SHIELD.raiseTicks && S.shieldOff <= 0 && !!shieldStack(g.player);
const UNBLOCKABLE = new Set(['fall', 'starve', 'drown', 'void', 'magic', 'poison', 'decay', 'wither', 'suffocate', 'freeze', 'lava', 'burn', 'fire', 'cactus', 'lightning']);
export function shieldHurt(p, amount, cause, from, attacker) {
  const g = p.game;
  if (!from || UNBLOCKABLE.has(cause) || !blocking(g)) return undefined;
  const d = lookDir(p), dx = from.x - p.pos.x, dz = from.z - p.pos.z, l = Math.hypot(dx, dz) || 1;
  if ((d.x * dx + d.z * dz) / (Math.hypot(d.x, d.z) || 1) / l < Math.cos(BAL.SHIELD.arc)) return undefined;   // from behind or the side
  const sh = shieldStack(p);
  if (amount >= BAL.SHIELD.wearMin && p.mode !== 'creative') {
    sh.st.dmg = (sh.st.dmg || 0) + 1 + Math.floor(amount);
    if (sh.st.dmg >= (ITEMS[sh.st.id].durability || 336)) { if (sh.main) p.inv[p.sel] = null; else p.offhand[0] = null; g.audio?.play?.('hit'); g.ui?.toast?.('Shield broke'); }
  }
  g.audio?.play?.('shield');
  if (attacker?.vel && attacker.pos) { attacker.vel.x -= dx / l * 0.5; attacker.vel.z -= dz / l * 0.5; }   // pushed back off the boss of the shield
  if (attacker?.def && (attacker.def.axe || /axe/.test(attacker.def.held || ''))) { S.shieldOff = BAL.SHIELD.axeDisable; S.shieldT = 0; }
  g.ui?.refresh?.();
  return 0;
}
HOOKS.playerHurt.push(shieldHurt);

// ---------------------------------------------------------------- crossbow
export const crossbowCharge = st => Math.max(1, BAL.CROSSBOW.chargeTicks - BAL.CROSSBOW.quickPer * ench(st, 'quickdraw'));
// the next arrow of a carried quiver (offhand first), without taking it: the same order the bow shoots in
function quiverNext(p) {
  const ui = p.game?.ui; if (!ui?.nextOf) return null;
  for (const q of [p.offhand?.[0], ...p.inv]) { if (!q || ITEMS[q.id]?.holds !== 'arrows') continue; const nx = ui.nextOf(q); if (nx) return nx.item; }
  return null;
}
function ammo(p) {
  const q = quiverNext(p);
  if (q) return { quiver: true, id: q.id, pot: q.id === B.tipped_arrow ? q.dmg | 0 : undefined };
  const ti = B.tipped_arrow !== undefined ? p.inv.findIndex(x => x?.id === B.tipped_arrow) : -1;
  if (ti >= 0) return { i: ti, id: B.tipped_arrow, pot: p.inv[ti].dmg | 0 };
  const gi = B.glimmer_arrow !== undefined ? p.inv.findIndex(x => x?.id === B.glimmer_arrow) : -1;   // spectral role (mobs/realm_folk.js)
  if (gi >= 0) return { i: gi, id: B.glimmer_arrow };
  const ai = p.inv.findIndex(x => x?.id === B.arrow);
  if (ai >= 0) return { i: ai, id: B.arrow };
  // none loose: out of any other bundle that carries them
  for (const id of [B.tipped_arrow, B.glimmer_arrow, B.arrow]) if (id !== undefined && p.count?.(id)) return { deep: true, id };
  const ri = B.sky_rocket !== undefined ? p.offhand?.[0]?.id === B.sky_rocket : false;
  if (ri) return { off: true, id: B.sky_rocket };
  return p.mode === 'creative' ? { id: B.arrow, free: true } : null;
}
export function loadCrossbow(g, st) {
  const p = g.player, a = ammo(p); if (!a) return false;
  if (!a.free && p.mode !== 'creative') {
    if (a.quiver || a.deep) {
      const one = a.quiver ? p.game.ui.quiverArrow() : p.takeOne(a.id); if (!one) return false;
      a.id = one.id; a.pot = one.id === B.tipped_arrow ? one.dmg | 0 : undefined;
    } else if (a.off) { if (--p.offhand[0].n <= 0) p.offhand[0] = null; } else if (--p.inv[a.i].n <= 0) p.inv[a.i] = null;
  }
  st.loaded = { id: a.id, pot: a.pot };
  g.ui?.refresh?.();   // the latch is the end of the span sound (tickCombat)
  return true;
}
export function fireCrossbow(g, st) {
  const p = g.player, L = st.loaded; if (!L) return false;
  st.loaded = undefined; delete st.loaded;
  const T = g.THREE, d = lookDir(p), multi = ench(st, 'triadshot') > 0;
  const angles = multi ? [0, -BAL.CROSSBOW.multiAngle, BAL.CROSSBOW.multiAngle] : [0];
  for (const a of angles) {
    const c = Math.cos(a), s = Math.sin(a), dir = { x: d.x * c - d.z * s, y: d.y, z: d.x * s + d.z * c };
    if (L.id === B.sky_rocket) { rocketShot(g, dir); continue; }
    const from = T ? new T.Vector3(p.pos.x + dir.x * 0.5, p.pos.y + p.eye, p.pos.z + dir.z * 0.5) : { x: p.pos.x, y: p.pos.y + p.eye, z: p.pos.z, clone() { return this; } };
    const dv = T ? new T.Vector3(dir.x, dir.y, dir.z) : dir;
    g.entities.shoot('arrow', from, dv, p, BAL.CROSSBOW.power, false);
    const pr = g.entities.projectiles[g.entities.projectiles.length - 1];
    if (pr) { pr.dmg = BAL.CROSSBOW.damage; pr.pierce = ench(st, 'skewer'); if (L.pot !== undefined) pr.pot = L.pot; pr.bolt = true; if (L.id === B.glimmer_arrow) { pr.glowT = BAL.REALM?.glimmerArrow?.glowTicks ?? 200; pr.mesh?.material?.color?.setHex?.(0xffe080); } }
  }
  p.damageHeld(multi ? 3 : 1);
  g.audio?.sfx?.('crossbow_fire', {});
  return true;
}
function rocketShot(g, dir) {   // a sky rocket shot from a crossbow bursts where it hits
  throwThing(g, { kind: 'rocket', stack: null, speed: 1.6, grav: 0, color: 0xd04020,
    onMob: (gg, t, e) => { gg.entities.damage(e, 7, t.pos, 0.6); burst(gg, t); return 'gone'; },
    onBlock: (gg, t) => { burst(gg, t); return 'gone'; } });
}
function burst(g, t) { g.particles?.burst?.(t.pos.x, t.pos.y, t.pos.z, 0xffa040, 30, 0.4); g.audio?.play?.('explode'); for (const e of g.entities.list) if (!e.dead && Math.hypot(e.pos.x - t.pos.x, e.pos.y - t.pos.y, e.pos.z - t.pos.z) < 2.5) g.entities.damage(e, 5, t.pos, 0.5); }
// piercing bolts fly on through (Skewer level) mobs
HOOKS.projectileHit.push((ents, pr, hit) => {
  if (!pr.bolt || !(pr.pierce > 0) || hit === ents.game.player) return undefined;
  ents.damage(hit, pr.dmg, pr.pos, 0.5); ents.game.audio?.play?.('arrowhit');
  (pr.skip ||= new Set()).add(hit); pr.pierce--;
  return true;
});

// ---------------------------------------------------------------- spear
export function spearDamage(st, e) { return BAL.SPEAR.damage + (aquatic(e) ? BAL.SPEAR.harpoonPer * ench(st, 'harpoon') : 0); }
export function releaseSpear(g, st) {
  const p = g.player, und = ench(st, 'undertow');
  if (und) {   // Undertow: only in water or rain, and it throws you instead
    if (!(p.inWater || rainingAt(g, p.pos.x, p.pos.y + 1, p.pos.z))) return false;
    const d = lookDir(p), v = BAL.SPEAR.undertowPer * (0.5 + und * 0.5);
    p.vel.x += d.x * v; p.vel.y += d.y * v + 0.1; p.vel.z += d.z * v; p.fallStart = null;
    p.damageHeld(1); g.audio?.play?.('swim'); return 'riptide';
  }
  const slot = p.sel, stack = Object.assign({}, st);
  if (p.mode !== 'creative') { p.inv[slot] = null; stack.dmg = (stack.dmg || 0) + 1; }
  const hom = ench(stack, 'homing');
  throwThing(g, { kind: 'spear', stack: p.mode === 'creative' ? null : stack, speed: BAL.SPEAR.speed, grav: 0.05, homing: hom ? BAL.SPEAR.returnSpeed * 8 * hom : 0, color: 0x40a0a8, slot,
    onMob(gg, t, e) {
      gg.entities.damage(e, spearDamage(t.stack || st, e), t.pos, 0.4);
      if (ench(t.stack || st, 'stormcall') && weatherState(gg) === 'thunder' && gg.world.skyExposed?.(e.pos.x, e.pos.y + 2, e.pos.z)) strike(gg, Math.floor(e.pos.x), Math.floor(e.pos.y), Math.floor(e.pos.z));
      if (t.homing) { t.back = t.homing; t.noclip = true; return null; }
      return 'fall';
    },
    onBlock: (gg, t) => (t.homing ? 'stick' : 'drop') });
  g.audio?.play?.('bow'); g.ui?.refresh?.();
  return true;
}

// ---------------------------------------------------------------- mace
export function maceHit({ game: g, ent, stack }) {
  const p = g.player, fall = p.fallStart !== null && p.fallStart !== undefined && p.vel.y < 0 ? p.fallStart - p.pos.y : 0;
  if (!(fall > BAL.MACE.minFall)) return undefined;   // an ordinary swing
  const d = ITEMS[stack.id], charge = BAL.attackCharge(g.atkT ?? 100, BAL.attackSpeedOf(d));
  g.atkT = 0; g.swing = 6;
  const dmg = BAL.chargedDamage(BAL.attackDamageOf(d), charge) + BAL.maceBonus(fall);
  g.entities.damage(ent, dmg, p.pos, 0.6);
  for (const o of g.entities.list) if (o !== ent && !o.dead && !o.tamed && Math.hypot(o.pos.x - ent.pos.x, o.pos.z - ent.pos.z) < 3.5) { const dx = o.pos.x - ent.pos.x, dz = o.pos.z - ent.pos.z, l = Math.hypot(dx, dz) || 1; o.vel.x += dx / l * 0.7; o.vel.z += dz / l * 0.7; o.vel.y = 0.4; }
  p.fallStart = null; p.vel.y = 0.05;   // the smash spends the fall: no fall damage
  g.particles?.burst?.(ent.pos.x, ent.pos.y + 0.2, ent.pos.z, 0x9a8a70, 24, 0.3); g.audio?.play?.('crit');
  p.damageHeld(1);
  return false;
}

// ---------------------------------------------------------------- rift pearl
export function throwPearl(g, st) {
  const p = g.player;
  if (S.pearlCd > 0) return false;
  S.pearlCd = BAL.PEARL.cooldown;
  p.consumeHeld(1);
  const land = (gg, t) => {
    const pl = gg.player; if (pl.dead || gg.world.dim !== t.dim) return 'gone';
    pl.pos.set(t.pos.x - t.vel.x * 0.3, Math.floor(t.pos.y - t.vel.y * 0.3) + 0.01, t.pos.z - t.vel.z * 0.3); pl.prev?.copy?.(pl.pos); pl.vel.set(0, 0, 0); pl.fallStart = null;
    gg.particles?.burst?.(pl.pos.x, pl.pos.y + 1, pl.pos.z, 0xb060ff, 20); gg.audio?.play?.('teleport');
    pl.invuln = 0; pl.hurt(BAL.PEARL.fallDamage, 'fall');
    return 'gone';
  };
  throwThing(g, { kind: 'pearl', stack: null, speed: BAL.PEARL.speed, grav: BAL.PEARL.grav, color: 0x6a3090, geom: T => new T.SphereGeometry(0.12, 6, 4),
    onMob: (gg, t, e) => { gg.entities.damage(e, 0, t.pos, 0.3); return land(gg, t); }, onBlock: land });
  return true;
}

// ---------------------------------------------------------------- per-tick hold / release
export function tickCombat(g) {
  const p = g.player; if (!p || p.dead) return;
  const right = !!(g.mouse?.right && (g.locked ?? true) && !g.ui?.open);
  const st = p.held();
  if (S.shieldOff > 0) S.shieldOff--;
  if (S.pearlCd > 0) S.pearlCd--;
  S.shieldT = right && shieldStack(p) && S.shieldOff <= 0 ? S.shieldT + 1 : 0;
  // crossbow: hold to load, click again to fire
  if (isCrossbow(st)) {
    if (st.loaded) { if (right && !S.prevRight) fireCrossbow(g, st); S.cbT = 0; }
    else if (right) {
      if (++S.cbT === 1 && ammo(p)) g.audio?.sfx?.('crossbow_load', { rate: BAL.CROSSBOW.chargeTicks / crossbowCharge(st) });   // creak, ratchet, latch: as long as the span
      if (S.cbT >= crossbowCharge(st)) { loadCrossbow(g, st); S.cbT = -1e9; }
    }
    else S.cbT = 0;
  } else S.cbT = 0;
  if (isSpear(st)) { if (right) S.spearT++; else { if (S.prevRight && S.spearT >= BAL.SPEAR.minPull) releaseSpear(g, st); S.spearT = 0; } } else S.spearT = 0;
  g.zoomMul = right && isSpyglass(st) ? 0.1 : g.glideZoom || 1;
  S.prevRight = right;
}
system({ name: 'parity_combat', tick: tickCombat });

// ---------------------------------------------------------------- item hooks and recipes
const noop = () => {};
for (const n of ['shield', 'crossbow', 'spyglass', 'tide_spear', 'tide_fork']) if (B[n] !== undefined) ITEMS[B[n]].onUse ||= noop;   // right-click is a hold action
if (B.rift_pearl !== undefined) ITEMS[B.rift_pearl].onUse = ({ game, stack }) => throwPearl(game, stack);
if (B.mace !== undefined) ITEMS[B.mace].onHitEntity = maceHit;
if (B.shield !== undefined) ITEMS[B.shield].offhandOk = true;

const TOOL_PAT = { pickaxe: ['MMM', ' S ', ' S '], axe: ['MM', 'MS', ' S'], shovel: ['M', 'S', 'S'], sword: ['M', 'M', 'S'], hoe: ['MM', ' S', ' S'] };
for (const k in TOOL_PAT) shaped(TOOL_PAT[k], { M: B.gold_ingot, S: B.stick }, B['golden_' + k], 1, 'parity');
shaped(['MMM', 'M M'], { M: B.gold_ingot }, B.golden_helmet, 1, 'parity');
shaped(['M M', 'MMM', 'MMM'], { M: B.gold_ingot }, B.golden_chestplate, 1, 'parity');
shaped(['MMM', 'M M', 'M M'], { M: B.gold_ingot }, B.golden_leggings, 1, 'parity');
shaped(['M M', 'M M'], { M: B.gold_ingot }, B.golden_boots, 1, 'parity');
const PLANKS = tag('planks');
if (B.snare_hook !== undefined) shaped(['I', 'S', 'P'], { I: B.iron_ingot, S: B.stick, P: PLANKS }, B.snare_hook, 2, 'parity');
if (B.crossbow !== undefined) shaped(['SIS', 'XHX', ' S '], { S: B.stick, I: B.iron_ingot, X: B.string, H: B.snare_hook }, B.crossbow, 1, 'parity');
if (B.shield !== undefined) shaped(['WIW', 'WWW', ' W '], { W: PLANKS, I: B.iron_ingot }, B.shield, 1, 'parity');
if (B.spyglass !== undefined) shaped(['C', 'M', 'M'], { C: B.cave_crystal_shard, M: B.copper_ingot }, B.spyglass, 1, 'parity');
if (B.mace !== undefined) shaped(['B', 'C', 'S'], { B: B.iron_block, C: B.gust_core, S: B.stick }, B.mace, 1, 'parity');
export { BLOCKS };
