// Classic world wonders: budding crystal grows buds to clusters; mystery stew (suspicious stew) by flower; the
// conduit (tidestone frame, power to swimmers, strikes drowned things); hush catalyst (spreads hush from deaths)
// and shrieker (darkness, warnings, the Listener at four); trial cages (waves, then a key) and vault seals (a
// tarnished key opens one once per world, rewards one by one); bees that live in hives and bring honey home;
// mob heads from charged bloomer blasts, wearable; painted urns made from sherds that hold one stack; effect
// swirls on mobs; hanging dripstone falls when its ceiling goes.
import * as BAL from '../../balance.js';
import { canMerge, mixInto, tailCopy } from '../../magic/essence.js';   // similar things bundle; each item keeps its essence
import { BLOCKS, BY_NAME as B, ITEMS } from '../../blocks.js';
import { system, AI, BE_TYPES, BE_TICK } from '../../registry.js';
import { shaped, shapeless } from '../../recipes.js';
import { flowerDye, tag } from '../../materials.js';
import { EFFECTS } from '../../effects.js';
import { rainingAt } from '../../weather.js';
import { STEW_FX, COLOR_CANDLES } from '../../content/parity.js';
import { FALLING } from './blocks.js';
import { ST, markAround } from './glimmer.js';
import { SETTLE } from './support.js';

const K = (x, y, z) => x + ',' + y + ',' + z;
const N6 = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];

// ---------------------------------------------------------------- crystal growth (classic: each random tick 1 in 5, a random face)
export const BUDS = () => [B.crystal_bud_small, B.crystal_bud_medium, B.crystal_bud_large, B.crystal_cluster];
export function growBud(g, x, y, z, rnd = Math.random) {
  if (rnd() >= 0.2) return false;
  const [dx, dy, dz] = N6[(rnd() * 6) | 0], w = g.world, tx = x + dx, ty = y + dy, tz = z + dz, t = w.get(tx, ty, tz), S = BUDS();
  if (t === 0 || (t > 0 && BLOCKS[t]?.liquid && (BLOCKS[t].flow ?? 0) === 0 && (BLOCKS[t].fluid || BLOCKS[t].name) === 'water')) { w.set(tx, ty, tz, S[0]); return true; }
  const i = S.indexOf(t); if (i >= 0 && i < 3) { w.set(tx, ty, tz, S[i + 1]); return true; }
  return false;
}
if (B.crystal_cluster !== undefined) Object.assign(BLOCKS[B.crystal_cluster], { drop: B.cave_crystal_shard ?? BLOCKS[B.crystal_cluster].drop, dropChance: undefined, dropN: [4, 4] });   // classic 4 shards (Bounty more)

// ---------------------------------------------------------------- mystery stew
const STEW_BY_DYE = { red: 'night_sight', yellow: 'saturation', light_blue: 'saturation', magenta: 'fire_ward', purple: 'fire_ward', orange: 'weakness', pink: 'weakness', light_gray: 'mend', blue: 'leap', white: 'poison', black: 'decay' };
export function stewFor(flowerId) {
  const dye = flowerDye(flowerId), n = ITEMS[flowerId]?.name || '', c = (dye !== undefined && dye !== null ? ITEMS[dye]?.dye : null) || (n === 'red_flower' ? 'red' : n === 'yellow_flower' ? 'yellow' : n === 'meadow_daisy' ? 'light_gray' : null);
  const fx = STEW_BY_DYE[c] || (ITEMS[flowerId]?.name === 'bluebell' ? 'blindness' : 'night_sight');
  return B['mystery_stew_' + fx];
}
if (B.bowl !== undefined && B.mystery_stew_night_sight !== undefined) shapeless([B.bowl, B.red_mushroom, B.brown_mushroom, tag('flower')], B.mystery_stew_night_sight, 1, 'parity', { resolve: ids => stewFor(ids.find(id => tag('flower').includes(id))) ?? null });

// ---------------------------------------------------------------- conduit
const FRAME = /^(tidestone|tidestone_bricks|dark_tidestone|tide_lantern)$/;
export function conduitFrame(get, x, y, z) {
  let frame = 0, water = true;
  for (let dy = -1; dy <= 1 && water; dy++) for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) { if (!dx && !dy && !dz) continue; const b = get(x + dx, y + dy, z + dz); if (!(b > 0 && BLOCKS[b]?.liquid && (BLOCKS[b].fluid || BLOCKS[b].name) === 'water')) { water = false; break; } }
  if (!water) return 0;
  // the three rings of the classic frame: in the planes x=0, y=0, z=0, the 5x5 square edge minus the corners
  for (let a = -2; a <= 2; a++) for (let b = -2; b <= 2; b++) {
    if (Math.abs(a) !== 2 && Math.abs(b) !== 2) continue;
    for (const [dx, dy, dz] of [[a, b, 0], [a, 0, b], [0, a, b]]) if (FRAME.test(BLOCKS[get(x + dx, y + dy, z + dz)]?.name || '')) frame++;
  }
  return Math.floor(frame * 42 / 48);   // 48 ring cells counted (corners shared) -> the classic 42-block scale
}
export function conduitTick(g, x, y, z) {
  const f = conduitFrame((a, b, c) => g.world.get(a, b, c), x, y, z); if (f < 16) return 0;
  const range = Math.floor(f / 7) * 16, p = g.player;
  if (p && p.inWater && Math.hypot(p.pos.x - x - 0.5, p.pos.y - y, p.pos.z - z - 0.5) < range) for (const k of ['water_breath', 'night_sight', 'haste']) p.fx?.add?.(k, 1, 260);
  if (f >= 42) for (const e of g.entities?.list || []) if (!e.dead && e.def?.hostile && Math.hypot(e.pos.x - x - 0.5, e.pos.y - y, e.pos.z - z - 0.5) < 8 && g.world.get(e.pos.x, e.pos.y + 0.5, e.pos.z) === B.water) { g.entities.damage(e, 4, null, 0); break; }
  return f;
}
if (B.conduit !== undefined && B.heart_of_the_tide !== undefined && B.spiral_conch !== undefined) shaped(['NNN', 'NHN', 'NNN'], { N: B.spiral_conch, H: B.heart_of_the_tide }, B.conduit, 1, 'parity');

// ---------------------------------------------------------------- hush catalyst and shrieker
export const HUSH = BAL.PARITY.HUSH;   // classic numbers live in src/balance.js
export function catalystBloom(g, x, y, z, xp, rnd = Math.random) {
  let n = Math.max(1, xp | 0), placed = 0; const w = g.world;
  for (let tries = 0; tries < n * 6 && placed < n; tries++) {
    const bx = Math.floor(x + (rnd() - 0.5) * 8), bz = Math.floor(z + (rnd() - 0.5) * 8);
    for (let by = Math.floor(y) + 2; by >= Math.floor(y) - 3; by--) {
      const id = w.get(bx, by, bz), above = w.get(bx, by + 1, bz), d = BLOCKS[id];
      if (!(id > 0) || !d.solid || !d.opaque || d.hardness < 0 || d.ui || id === B.hush_vein || BLOCKS[id]?.name?.startsWith('hush')) continue;
      if (above !== 0) continue;
      w.set(bx, by, bz, B.hush_vein); placed++;
      const r = rnd(); if (r < 0.1 && B.hush_sensor !== undefined) w.set(bx, by + 1, bz, B.hush_sensor); else if (r < 0.11 && B.hush_shrieker !== undefined) { w.set(bx, by + 1, bz, B.hush_shrieker); (g.blockEntity?.(bx, by + 1, bz, 'shrieker') || {}).tame = true; }
      break;
    }
  }
  return placed;
}
BE_TYPES.shrieker = () => ({ cd: 0, tame: false });
export const WARN = { level: 0, last: 0 };
export function shriek(g, x, y, z) {
  const be = g.blockEntity?.(x, y, z, 'shrieker') || { cd: 0 }; if ((be.cd || 0) > g.ticks) return false;
  be.cd = g.ticks + HUSH.shriekCd;
  g.audio?.play?.('shriek'); g.particles?.burst?.(x + 0.5, y + 1, z + 0.5, 0x40d0c0, 20, 0.2);
  const p = g.player;
  if (p && Math.hypot(p.pos.x - x, p.pos.y - y, p.pos.z - z) < HUSH.darkRange) p.fx?.add?.('gloom', 1, HUSH.darkTicks);
  if (be.tame) return true;
  if (g.ticks - WARN.last > HUSH.warnDecay) WARN.level = Math.max(0, WARN.level - Math.floor((g.ticks - WARN.last) / HUSH.warnDecay));
  WARN.level++; WARN.last = g.ticks;
  if (WARN.level >= HUSH.warnMax && !g.entities.list.some(e => e.type === 'listener' && !e.dead)) {
    WARN.level = 0;
    for (let k = 0; k < 20; k++) { const sx = Math.floor(x + (Math.random() - 0.5) * 10), sz = Math.floor(z + (Math.random() - 0.5) * 10); for (let sy = y + 3; sy > y - 6; sy--) if (BLOCKS[g.world.get(sx, sy - 1, sz)]?.solid && g.world.get(sx, sy, sz) === 0 && g.world.get(sx, sy + 1, sz) === 0 && g.world.get(sx, sy + 2, sz) === 0) { g.entities.spawn('listener', sx + 0.5, sy, sz + 0.5); return true; } }
  }
  return true;
}

// ---------------------------------------------------------------- trial cages and vault seals
export const TRIAL = BAL.PARITY.TRIAL;   // classic numbers live in src/balance.js
BE_TYPES.trial = () => ({ state: 'wait', spawned: 0, alive: [], until: 0, mob: null });
export function tickTrial(g, be, x, y, z, rnd = Math.random) {
  const p = g.player, near = p && !p.dead && p.mode !== 'creative' && Math.hypot(p.pos.x - x - 0.5, p.pos.y - y, p.pos.z - z - 0.5) < TRIAL.range;
  if (be.state === 'cool') { if (g.ticks >= be.until) be.state = 'wait'; return be.state; }
  be.mob ||= ['mirewalker', 'bone_archer', 'crawler', 'stone_mite'][Math.floor(((x * 73856093) ^ (z * 19349663)) >>> 0) % 4];
  if (be.state === 'wait') { if (near) { be.state = 'fight'; be.spawned = 0; be.alive = []; be.next = g.ticks; } return be.state; }
  be.alive = be.alive.filter(e => !e.dead && g.entities.list.includes(e));
  if (be.spawned < TRIAL.total && be.alive.length < TRIAL.atOnce && g.ticks >= (be.next || 0)) {
    for (let k = 0; k < 8; k++) { const sx = x + 0.5 + (rnd() - 0.5) * 8, sz = z + 0.5 + (rnd() - 0.5) * 8; if (g.world.get(sx, y, sz) === 0 && g.world.get(sx, y + 1, sz) === 0) { const e = g.entities.spawn(be.mob, sx, y, sz); if (e) { e.persist = true; be.alive.push(e); be.spawned++; g.particles?.burst?.(sx, y + 1, sz, 0xe08030, 10); } break; } }
    be.next = g.ticks + TRIAL.every;
  }
  if (be.spawned >= TRIAL.total && !be.alive.length) {   // all beaten: a key and a little more, then rest
    const drop = (id, n) => id !== undefined && g.entities.dropItem(id, n, x + 0.5, y + 1.2, z + 0.5);
    drop(B.tarnished_key, 1); const r = rnd(); if (r < 0.5) drop(B.arrow, 4 + ((rnd() * 4) | 0)); else if (r < 0.8) drop(B.bread, 2); else drop(B.iron_ingot, 2);
    be.state = 'cool'; be.until = g.ticks + TRIAL.cooldown;
  }
  return be.state;
}
BE_TICK.trial = (g, be, x, y, z) => tickTrial(g, be, x, y, z);
export const VAULT_LOOT = [['iron_ingot', 3, 20], ['golden_apple', 1, 4], ['arrow', 8, 15], ['skycrystal', 1, 6], ['tarnished_key', 1, 0], ['emerald', 2, 12], ['trim_vault', 1, 3], ['crossbow', 1, 5], ['shield', 1, 5], ['gold_ingot', 4, 12], ['golden_carrot', 3, 8], ['tipped_arrow', 4, 6]];
BE_TYPES.vault = () => ({ opened: false, queue: [] });
export function openVault(g, x, y, z, rnd = Math.random) {
  const be = g.blockEntity(x, y, z, 'vault'); if (be.opened) return false;
  const p = g.player, s = p.held(); if (!s || s.id !== B.tarnished_key) return false;
  p.consumeHeld(1); be.opened = true;
  const pool = VAULT_LOOT.filter(([n, , w]) => w > 0 && B[n] !== undefined), tw = pool.reduce((t, r) => t + r[2], 0);
  for (let k = 0; k < 3 + ((rnd() * 3) | 0); k++) { let r = rnd() * tw; for (const [n, c, wgt] of pool) if ((r -= wgt) < 0) { be.queue.push([B[n], Math.max(1, Math.round(c * (0.5 + rnd())))]); break; } }
  be.next = g.ticks + 20; g.audio?.play?.('unlock');
  return true;
}
BE_TICK.vault = (g, be, x, y, z) => { if (be.queue?.length && g.ticks >= (be.next || 0)) { const [id, n] = be.queue.shift(); g.entities.dropItem(id, n, x + 0.5, y + 1.1, z + 0.5); g.audio?.play?.('pop'); be.next = g.ticks + 20; } };

// ---------------------------------------------------------------- bees live in hives
export const HIVE = BAL.PARITY.HIVE;   // classic numbers live in src/balance.js
export function hiveRelease(g, be, x, y, z) {
  if (!(be.bees > 0) || g.daylight < 0.5 || rainingAt(g, x, y, z) || g.ticks < (be.nextOut || 0)) return null;
  const e = g.entities.spawn('bloomwing', x + 0.5, y + 1.1, z + 0.5); if (!e) return null;
  be.bees--; be.nextOut = g.ticks + HIVE.out; e.hive = [x, y, z]; e.home = { x: x + 0.5, y: y + 1, z: z + 0.5 }; e.persist = true;
  return e;
}
export function beeHome(g, e) {
  const h = e.hive; if (!h) return false;
  const want = e.pollen || e.ai?.nectarT > 600 || g.daylight < 0.5 || rainingAt(g, h[0], h[1], h[2]);
  if (!want) { e.ai.nectarT = (e.ai.nectarT || 0) + 1; return false; }
  const dx = h[0] + 0.5 - e.pos.x, dy = h[1] + 0.5 - e.pos.y, dz = h[2] + 0.5 - e.pos.z, l = Math.hypot(dx, dy, dz) || 1;
  if (l < 1.3) {
    const id = g.world.get(h[0], h[1], h[2]); if (!BLOCKS[id]?.hive) { e.hive = null; return false; }
    const be = g.blockEntity(h[0], h[1], h[2], 'hive'); be.bees = (be.bees || 0) + 1; if (e.pollen) be.honey = Math.min(HIVE.honeyMax, (be.honey || 0) + 1);
    e.dead = 1; g.entities.remove?.(e); return true;
  }
  e.vel.x += dx / l * 0.015; e.vel.y += dy / l * 0.015; e.vel.z += dz / l * 0.015;
  return true;
}
function wrapBee() {
  const orig = AI.bee; if (!orig || orig.parityHive) return;
  const wbee = (E, e, c) => { if (e.hive && !(e.ai?.angry > 0) && beeHome(c.game, e)) return { mx: 0, mz: 0 }; return orig(E, e, c); };
  wbee.parityHive = true; AI.bee = wbee;
}
// honey only from bees bringing nectar home (the decor hive filled by itself: classic says bees)
export const HIVE_TICK = (g, be, x, y, z) => { if (be.bees === undefined) be.bees = be.natural ? 3 : 0; if (be.bees > 0) hiveRelease(g, be, x, y, z); };
BE_TICK.hive = HIVE_TICK;

// ---------------------------------------------------------------- heads from charged bloomers
export const HEAD_OF = { mirewalker: 'mirewalker_head', bone_archer: 'bone_archer_skull', bloomer: 'bloomer_head', crawler: 'crawler_head' };
let chargedBlast = null;

// ---------------------------------------------------------------- painted urns from sherds; one stack inside
BE_TYPES.urn = () => ({ items: [null] });
export function useUrn({ x, y, z, game: g, stack }) {
  const be = g.blockEntity(x, y, z, 'urn'), p = g.player;
  if (!stack) { const s = be.items[0]; if (s) { g.audio?.play?.('pop'); } return true; }
  const cur = be.items[0], max = ITEMS[stack.id]?.maxStack || 64;
  if (!cur) be.items[0] = tailCopy(stack, 1);
  else if (cur.id === stack.id && cur.n < max && !cur.ench && !stack.ench && canMerge(cur, stack)) { mixInto(cur, stack, 1); cur.n++; }
  else return true;
  p.consumeHeld(1); g.audio?.play?.('click'); g.particles?.burst?.(x + 0.5, y + 1, z + 0.5, 0xc89060, 4, 0.05);
  return true;
}
if (B.painted_urn !== undefined) { BLOCKS[B.painted_urn].onUse = useUrn; if (B.potsherd !== undefined) shaped([' S ', 'S S', ' S '], { S: [B.potsherd, B.brick].filter(v => v !== undefined) }, B.painted_urn, 1, 'parity'); }

// ---------------------------------------------------------------- swirls for mob effects
export function swirls(g) {
  for (const e of g.entities?.list || []) {
    if (e.dead || !e.fx?.on) continue;
    for (const k in e.fx.on) { if (Math.random() < 0.3) { const c = EFFECTS[k]?.color; g.particles?.spark?.(e.pos.x + (Math.random() - 0.5) * e.w, e.pos.y + Math.random() * e.h, e.pos.z + (Math.random() - 0.5) * e.w, c ? parseInt(c.slice(1), 16) : 0xffffff); } break; }
  }
}

// ---------------------------------------------------------------- hanging dripstone falls
export function dripFall(g, x, y, z) {
  const w = g.world, id = w.get(x, y, z); if (id !== B.dripstone_spike) return false;
  const above = w.get(x, y + 1, z), below = w.get(x, y - 1, z);
  if (above < 0 || below < 0 || (above > 0 && BLOCKS[above]?.solid) || (below > 0 && BLOCKS[below]?.solid) || above === id || below === id) return false;
  w.set(x, y, z, 0);
  const f = { id, x: x + 0.5, y, z: z + 0.5, vy: 0, y0: y, age: 0, mesh: null, shatter: true };
  FALLING.push(f);
  return true;
}
if (B.dripstone_spike !== undefined) Object.assign(BLOCKS[B.dripstone_spike], { fallHurt: 2, fallMax: 40 });

// generated hives hold three bees; generated trial cages and vault seals get their state; geode crystal buds (8.3% of crystal, untouched cells)
const hash = (x, y, z) => { let h = (x * 374761393 + y * 668265263 + z * 2147483647) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
for (const d of BLOCKS) if (d?.hive) SETTLE.set(d.id, (g, x, y, z, id, ed) => { if (!ed && !g.blockEntities?.has(g.beKey(x, y, z))) { const be = g.blockEntity(x, y, z, 'hive'); be.natural = true; be.bees = 3; } });
if (B.trial_cage !== undefined) SETTLE.set(B.trial_cage, (g, x, y, z) => g.blockEntity?.(x, y, z, 'trial'));
if (B.cave_crystal !== undefined && B.budding_crystal !== undefined) SETTLE.set(B.cave_crystal, (g, x, y, z, id, ed, opts) => { if (!ed && hash(x, y, z) < 0.083) g.world.set(x, y, z, B.budding_crystal, opts); });   // opts: support.js GEN (generated content)
// heads: placed by clicking a block (worn from the inventory's helmet slot)
function placeHead({ game: g, hit, stack }) {
  if (!hit) return false;
  const hd = BLOCKS[g.world.get(hit.x, hit.y, hit.z)]; if (hd?.ui && !g.player.sneak) return false;
  const x = hit.x + hit.n[0], y = hit.y + hit.n[1], z = hit.z + hit.n[2], c = g.world.get(x, y, z);
  if (!(c === 0 || BLOCKS[c]?.replaceable)) return true;
  g.world.set(x, y, z, stack.id); g.audio?.place?.('stone'); g.player.consumeHeld(1); return true;
}
for (const n of Object.values(HEAD_OF)) if (B[n] !== undefined) ITEMS[B[n]].useOnBlock = placeHead;

let installed = null;
system({
  name: 'parity_wonders',
  randomTick(g, x, y, z, id) { if (id === B.budding_crystal) { growBud(g, x, y, z); return true; } return false; },
  onNeighbor(g, x, y, z, old, b, isNb) {
    if (isNb && g.world.get(x, y, z) === B.dripstone_spike) dripFall(g, x, y, z);
    if (!isNb && b === B.trial_cage) g.blockEntity?.(x, y, z, 'trial');
  },
  tick(g) {
    if (installed !== g) {
      installed = g; wrapBee(); BE_TICK.hive = HIVE_TICK;
      g.events?.on?.('kill', e => {
        if (!e?.pos) return;
        // catalysts within 8 spread hush from the death
        const cx = Math.floor(e.pos.x), cy = Math.floor(e.pos.y), cz = Math.floor(e.pos.z);
        for (let dy = -8; dy <= 8; dy += 1) for (let dz = -8; dz <= 8; dz++) for (let dx = -8; dx <= 8; dx++) { if (Math.abs(dx) + Math.abs(dz) > 12) continue; if (g.world.get(cx + dx, cy + dy, cz + dz) === B.hush_catalyst) { catalystBloom(g, e.pos.x, e.pos.y, e.pos.z, e.def?.xp || 1); return; } }
      });
      g.events?.on?.('kill', e => { if (chargedBlast && g.ticks - chargedBlast.t < 3 && HEAD_OF[e?.type] && B[HEAD_OF[e.type]] !== undefined && Math.hypot(e.pos.x - chargedBlast.x, e.pos.z - chargedBlast.z) < 8) g.entities.dropItem(B[HEAD_OF[e.type]], 1, e.pos.x, e.pos.y + 0.5, e.pos.z); });
      g.events?.on?.('explode', (x, y, z, r) => { if (r >= 6) chargedBlast = { x, y, z, t: g.ticks }; });   // a charged bloomer's blast is 6
      g.events?.on?.('vibration', (sx, sy, sz) => { for (let dy = -2; dy <= 2; dy++) for (let dz = -8; dz <= 8; dz++) for (let dx = -8; dx <= 8; dx++) if (g.world.get(sx + dx, sy + dy, sz + dz) === B.hush_shrieker) { shriek(g, sx + dx, sy + dy, sz + dz); return; } });
      if (B.vault_seal !== undefined) BLOCKS[B.vault_seal].onUse = ({ x, y, z, game }) => openVault(game, x, y, z);
    }
    if (g.ticks % 40 === 0) for (const [k, be] of g.blockEntities || []) if (be.type === 'conduit' && k.startsWith(g.world.dim + ':')) { const [x, y, z] = k.slice(k.indexOf(':') + 1).split(',').map(Number); if (g.world.get(x, y, z) === B.conduit) conduitTick(g, x, y, z); else g.blockEntities.delete(k); }
    if (g.ticks % 4 === 0) swirls(g);
    const p = g.player;   // stepping on a shrieker sets it off (not when sneaking)
    if (p && !p.sneak && p.onGround && g.world.get(p.pos.x, p.pos.y - 0.2, p.pos.z) === B.hush_shrieker) shriek(g, Math.floor(p.pos.x), Math.floor(p.pos.y - 0.2), Math.floor(p.pos.z));
  },
  save() { return { warn: WARN }; },
  load(o) { WARN.level = o?.warn?.level || 0; WARN.last = o?.warn?.last || 0; },
});
BE_TYPES.conduit = () => ({});
if (B.conduit !== undefined) BLOCKS[B.conduit].onPlace = ({ x, y, z, game }) => game.blockEntity(x, y, z, 'conduit');
export { ST, markAround };

// ---------------------------------------------------------------- candles: stack 1-4, light with a striker, put out by hand
export const candleId = (n, lit, color) => (color ? COLOR_CANDLES[color]?.[(n - 1) * 2 + (lit ? 1 : 0)] : n === 1 && lit ? B.candle : B[`candle_${n}${lit ? '_lit' : ''}`]);
export function useCandle({ x, y, z, game: g, stack }) {
  const d = BLOCKS[g.world.get(x, y, z)]; if (!d?.candles) return false;
  const name = stack && ITEMS[stack.id]?.name;
  if (name === 'flint_striker' && !d.lit) { g.world.set(x, y, z, candleId(d.candles, true, d.candleColor)); g.player.damageHeld?.(1); g.audio?.play?.('ignite'); return true; }
  if (stack?.id === B.candle || ITEMS[stack?.id]?.candleColor) return false;   // adding one: the place hook
  if (d.lit && !stack) { g.world.set(x, y, z, candleId(d.candles, false, d.candleColor)); g.audio?.play?.('fizz'); return true; }
  return false;
}
for (const d of BLOCKS) if (d?.candles) d.onUse = useCandle;
import { HOOKS as _H } from '../../registry.js';
_H.place.push((g, o) => {
  const pd = BLOCKS[o.place]; if (o.place !== B.candle && !pd?.candleColor) return undefined;
  const w = g.world, here = BLOCKS[w.get(o.hit.x, o.hit.y, o.hit.z)], color = pd.candleColor;
  if (here?.candles && here.candles < 4 && here.candleColor === color) { w.set(o.hit.x, o.hit.y, o.hit.z, candleId(here.candles + 1, here.lit, color)); g.player.consumeHeld(1); g.audio?.place?.('wool'); g.swing = 6; return true; }
  return color ? undefined : B.candle_1;   // placed unlit, as in the classic game
});
for (const [c, ids] of Object.entries(COLOR_CANDLES)) { const dye = B[c + '_dye']; if (dye !== undefined && B.candle !== undefined) shapeless([B.candle, dye], ids[0], 1, 'parity'); }
