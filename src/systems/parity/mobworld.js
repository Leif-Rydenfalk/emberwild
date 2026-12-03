// Mobs and the world: classic explosions (rays, per-block blast resistance, exposure damage), mob gear (undead
// spawn with armour and weapons, pick up better gear, drop it 8.5% + 1% per Spoils level, picked-up things always),
// and chasing mobs that path round walls (A* over standable cells, refreshed as the target moves).
import { BLOCKS, BY_NAME as B, ITEMS } from '../../blocks.js';
import { system, HOOKS } from '../../registry.js';
import * as BAL from '../../balance.js';
import * as EN from '../../enchant.js';   // classic enchanted mob gear, regional difficulty
import { specialAt } from '../../inhabited.js';   // chunk inhabited time (saved with the world)
import { stampIdentity, identSeed } from '../../magic/identity.js';   // dropped gear is one of a kind

// ---------------------------------------------------------------- explosions (the one implementation; entities.explode delegates here)
// numbers and formulas live in src/balance.js: blastResistance / BLAST_RESISTANCE, explosionRays (1352 surface rays,
// classic intensity), explosionExposure, explosionDamage, explosionKnock, explosionDropChance (1 / power)
export const resistance = d => BAL.blastResistance(d);
export const blastCells = (get, x, y, z, r, rnd = Math.random) => BAL.explosionRays(x, y, z, r, (bx, by, bz) => { const b = get(bx, by, bz); return b > 0 ? BAL.blastResistance(BLOCKS[b]) : b < 0 ? 3600000 : -1; }, rnd).map(c => [c[0], c[1], c[2], get(c[0], c[1], c[2])]);
export const blastDamage = (d, r, exposure = 1) => BAL.explosionDamage(d, r, exposure);
export function explode(E, x, y, z, r, byMob) {
  const g = E.game, w = g.world, grief = !(byMob && g.rules?.mobGriefing === false), got = new Map(), list = [];
  g.events?.emit?.('explode', x, y, z, r);
  g.audio?.play?.('explode'); g.particles?.burst?.(x, y, z, 0xffcc66, 50, 0.6); g.particles?.burst?.(x, y, z, 0x555555, 40, 0.4);
  if (grief) for (const [bx, by, bz, id] of blastCells((a, b, c) => w.get(a, b, c), x, y, z, r)) {
    const d = BLOCKS[id]; if (!d || d.hardness < 0 || d.liquid) continue;
    if (d.explosive && !(bx === Math.floor(x) && by === Math.floor(y) && bz === Math.floor(z))) {   // chained blastkegs fuse 10-30 ticks
      const fuse = 10 + Math.floor(Math.random() * 21);
      if (E.prime) E.prime(bx, by, bz, d.explosive, fuse); else g.schedule?.(bx, by, bz, fuse, 'glim_keg:' + d.explosive);
      list.push([bx, by, bz, 0]); continue;
    }
    list.push([bx, by, bz, 0]);
    if (d.drop && Math.random() < BAL.explosionDropChance(r)) got.set(d.drop, (got.get(d.drop) || 0) + 1);
    // a woodpile the world made has no entity until asked: ask, so what it shows is what falls out
    const be = d.store && g.blockEntity ? g.blockEntity(bx, by, bz, d.store.kind) : g.blockEntities?.get?.(g.beKey?.(bx, by, bz));   // containers spill what they held (never lost)
    if (be) { for (const s of be.items || be.slots || []) if (s) g.dropStack?.(s, bx + 0.5, by + 0.5, bz + 0.5); g.blockEntities.delete(g.beKey(bx, by, bz)); }
  }
  w.setMany(list);
  for (const [id, n] of got) { const max = ITEMS[id]?.maxStack || 64; for (let left = n; left > 0; left -= max) E.dropItem(id, Math.min(max, left), x + (Math.random() - 0.5) * r * 0.8, y + 0.3, z + (Math.random() - 0.5) * r * 0.8); }   // grouped stacks
  const solid = (bx, by, bz) => { const b = w.get(bx, by, bz); return b > 0 && !!BLOCKS[b]?.solid && !BLOCKS[b].liquid; };
  const expo = o => BAL.explosionExposure(x, y, z, [o.pos.x - (o.w || 0.6) / 2, o.pos.y, o.pos.z - (o.w || 0.6) / 2, o.pos.x + (o.w || 0.6) / 2, o.pos.y + (o.h || 1.8), o.pos.z + (o.w || 0.6) / 2], solid);
  const p = g.player, pd = Math.hypot(p.pos.x - x, p.pos.y - y, p.pos.z - z);
  if (pd < r * 2) { const ex = expo(p), dmg = BAL.explosionDamage(pd, r, ex); if (dmg > 0) p.hurt(dmg, 'explosion', { x, z }); }
  for (const e of E.list) { const d = Math.hypot(e.pos.x - x, e.pos.y - y, e.pos.z - z); if (d < r * 2) { const ex = expo(e), dmg = BAL.explosionDamage(d, r, ex); if (dmg > 0) E.damage(e, dmg, { x, z }, BAL.explosionKnock(d, r, ex) * 1.5); } }
}

// ---------------------------------------------------------------- mob gear
export const GEAR = BAL.PARITY.GEAR;   // classic numbers live in src/balance.js
export const GEARED = /^(mirewalker|dune_walker|tidewalker|bone_archer|frost_archer|bog_archer|cinder_skeleton)$/;
const SLOTS = ['helmet', 'chestplate', 'leggings', 'boots'];
// mult: the classic special multiplier of the regional difficulty (enchant.js gearMultAt; 1 = the full chances);
// hard: the harder piece-stop chance (10% instead of 25%) and weapon chance (5% instead of 1%)
export function rollGear(e, rnd = Math.random, mult = 1, hard = false) {
  if (!GEARED.test(e.type) || e.gear) return e;
  e.gear = { armor: [null, null, null, null], hand: null };
  if (rnd() < GEAR.armorChance * mult) {
    let t = rnd(), mat = 'leather'; for (const [m, p] of GEAR.tiers) { if (t < p) { mat = m; break; } t -= p; }
    for (let s = 3; s >= 0; s--) { if (s < 3 && rnd() > (hard ? 0.9 : GEAR.nextPiece)) break; const id = B[mat + '_' + SLOTS[s]]; if (id !== undefined) e.gear.armor[s] = { id, n: 1, dmg: 0 }; }
  }
  if (!/archer/.test(e.type) && rnd() < (hard ? 0.05 : GEAR.weaponChance)) { const id = rnd() < 1 / 3 ? B.iron_sword : B.iron_shovel; if (id !== undefined) e.gear.hand = { id, n: 1, dmg: 0 }; }
  // classic enchanted gear: the weapon 25%, each armour piece 50% (x mult), at level 5 + mult x rand(18)
  if (e.gear.hand) EN.mobGearEnchant(e.gear.hand, mult, true, rnd);
  for (const a of e.gear.armor) if (a) EN.mobGearEnchant(a, mult, false, rnd);
  applyGear(e);
  return e;
}
// the classic special multiplier where a mob spawns: regional difficulty with the column's inhabited time (src/inhabited.js)
export const gearMultAt = (g, e) => specialAt(g, e?.pos?.x ?? g?.player?.pos?.x ?? 0, e?.pos?.z ?? g?.player?.pos?.z ?? 0);
export function gearArmor(e) { let pts = 0, tough = 0; for (const a of e.gear?.armor || []) if (a) { pts += ITEMS[a.id]?.armor?.points || 0; tough += ITEMS[a.id]?.armor?.toughness || 0; } return [pts, tough]; }
function applyGear(e) {
  const h = e.gear?.hand, base = e.def?.damage || 1, wd = h ? (ITEMS[h.id]?.damage || 0) : 0;
  e.gearMul = wd > base ? wd / base : 1;
  e.dmgMul = (e.baseDmgMul ?? (e.baseDmgMul = e.dmgMul || 1)) * e.gearMul;
  // a hint of it on the model: a coloured cap for a helmet
  try {
    const T = globalThis.__parityTHREE, head = e.model?.head, hel = e.gear?.armor[0];
    if (T && head && hel && !e._cap) { const col = { leather: 0x8a5a34, golden: 0xe8c040, chain: 0x9a9aa4, iron: 0xd0d0d8, skycrystal: 0x60d0e0 }[ITEMS[hel.id].name.split('_')[0]] ?? 0xcccccc; e._cap = new T.Mesh(new T.BoxGeometry(0.55, 0.18, 0.55), new T.MeshLambertMaterial({ color: col })); e._cap.position.y = 0.28; head.add(e._cap); }
  } catch { /* model-less in tests */ }
}
// a geared mob walking over better gear takes it (and then always drops it, so nothing of yours is lost)
export function pickUp(g, e) {
  if (!e.gear || e.dead || !e.canPick) return;
  for (const d of [...(g.entities.drops || [])]) {
    if (Math.abs(d.pos.x - e.pos.x) > 1 || Math.abs(d.pos.z - e.pos.z) > 1 || Math.abs(d.pos.y - e.pos.y) > 1.5) continue;
    const def = ITEMS[d.id]; if (!def) continue;
    const st = { id: d.id, n: 1, ...(d.extra || {}) };
    if (def.armor) { const s = def.armor.slot, cur = e.gear.armor[s]; if (cur && (ITEMS[cur.id].armor?.points || 0) >= (def.armor.points || 0)) continue; if (cur) drop(g, e, cur); e.gear.armor[s] = st; }
    else if (def.tool === 'sword' || def.tool === 'axe') { const cur = e.gear.hand; if (cur && (ITEMS[cur.id].damage || 0) >= (def.damage || 0)) continue; if (cur) drop(g, e, cur); e.gear.hand = st; }
    else continue;
    st.picked = true; e.persist = true;
    if (--d.n <= 0) { g.entities.group?.remove?.(d.mesh); g.entities.drops.splice(g.entities.drops.indexOf(d), 1); }
    applyGear(e); return st;
  }
  return null;
}
function drop(g, e, st) { const { id, n, picked, ...extra } = st; void picked; g.entities.dropItem(id, n, e.pos.x, e.pos.y + 0.5, e.pos.z, Object.keys(extra).length ? extra : null); }
export function dropGear(g, e, spoils = 0, rnd = Math.random) {
  if (!e.gear) return [];
  const out = [];
  for (const st of [...e.gear.armor, e.gear.hand]) {
    if (!st) continue;
    if (st.picked || rnd() < GEAR.dropChance + GEAR.perSpoils * spoils) {
      if (!st.picked) { const dur = ITEMS[st.id]?.durability || 0; if (dur) st.dmg = Math.floor(dur * (0.5 + rnd() * 0.45)); stampIdentity(st, identSeed(g.seed | 0, e.pos.x, e.pos.y, e.pos.z, (e.id | 0) & 1023, st.id), { place: `on the body of ${/^[aeiou]/i.test(e.def?.name || e.type || '') ? 'an' : 'a'} ${String(e.def?.display || e.def?.name || e.type || 'creature').replace(/_/g, ' ').toLowerCase()}`, origin: (g.world?.dim | 0) === 1 ? 'fire' : null }); }   // its own maker and story (src/magic/identity.js)
      drop(g, e, st); out.push(st.id);
    }
  }
  return out;
}

// ---------------------------------------------------------------- paths for chasing mobs
const solid = id => id < 0 || (id > 0 && !!BLOCKS[id]?.solid && !BLOCKS[id]?.door) || (id > 0 && !!BLOCKS[id]?.liquid && BLOCKS[id]?.name === 'lava');
const floor = id => id > 0 && !!BLOCKS[id]?.solid && !BLOCKS[id]?.liquid;
const stand = (get, x, y, z) => !solid(get(x, y, z)) && !solid(get(x, y + 1, z)) && floor(get(x, y - 1, z));
// A* with a binary heap; returns waypoints [[x, y, z]...] (feet cells) or null
export function findPath(get, from, goal, max = 600) {
  const K = (x, y, z) => (x & 0x3ff) | ((z & 0x3ff) << 10) | (((y + 512) & 0x7ff) << 20), [gx, gy, gz] = goal;
  const h = (x, y, z) => Math.abs(x - gx) + Math.abs(z - gz) + Math.abs(y - gy);
  const heap = [], push = n => { heap.push(n); let i = heap.length - 1; while (i) { const p = (i - 1) >> 1; if (heap[p].f <= heap[i].f) break; [heap[p], heap[i]] = [heap[i], heap[p]]; i = p; } };
  const pop = () => { const t = heap[0], l = heap.pop(); if (heap.length) { heap[0] = l; for (let i = 0; ;) { const a = 2 * i + 1, b = a + 1; let m = i; if (a < heap.length && heap[a].f < heap[m].f) m = a; if (b < heap.length && heap[b].f < heap[m].f) m = b; if (m === i) break; [heap[m], heap[i]] = [heap[i], heap[m]]; i = m; } } return t; };
  const seen = new Map(); push({ x: from[0], y: from[1], z: from[2], g: 0, f: h(...from), up: null }); seen.set(K(...from), 0);
  let n = 0, best = null;
  while (heap.length && n++ < max) {
    const c = pop();
    if (!best || h(c.x, c.y, c.z) < h(best.x, best.y, best.z)) best = c;
    if (Math.abs(c.x - gx) <= 1 && Math.abs(c.z - gz) <= 1 && Math.abs(c.y - gy) <= 1) { best = c; break; }
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) for (const dy of [0, 1, -1, -2, -3]) {
      const x = c.x + dx, y = c.y + dy, z = c.z + dz;
      if (dy === 1 && solid(get(c.x, c.y + 2, c.z))) continue;
      if (!stand(get, x, y, z)) continue;
      const k = K(x, y, z), gg = c.g + 1 + (dy ? 0.4 : 0);
      if (gg < (seen.get(k) ?? Infinity)) { seen.set(k, gg); push({ x, y, z, g: gg, f: gg + h(x, y, z), up: c }); }
      break;
    }
  }
  if (!best || best.up === null) return null;
  const out = []; for (let c = best; c && c.up; c = c.up) out.unshift([c.x, c.y, c.z]);
  return out;
}
export function steerMob(g, e, tx, ty, tz) {
  const dx = tx - e.pos.x, dz = tz - e.pos.z;
  if (Math.hypot(dx, dz) < 2 && Math.abs(ty - e.pos.y) < 1.5) { e.path = null; return null; }
  const ai = e.ai, now = g.ticks, get = (x, y, z) => g.world.get(x, y, z);
  const goal = [Math.floor(tx), Math.floor(ty), Math.floor(tz)];
  if (!e.path || now >= (ai.repath || 0) || (e.pathGoal && Math.hypot(e.pathGoal[0] - goal[0], e.pathGoal[2] - goal[2]) > 3)) {
    ai.repath = now + 20 + ((e.id || 0) % 7);
    e.path = findPath(get, [Math.floor(e.pos.x), Math.floor(e.pos.y + 0.01), Math.floor(e.pos.z)], goal, 600); e.pathGoal = goal;
  }
  const P = e.path; if (!P?.length) return null;
  while (P.length && Math.hypot(P[0][0] + 0.5 - e.pos.x, P[0][2] + 0.5 - e.pos.z) < 0.4) P.shift();
  if (!P.length) return null;
  return { mx: P[0][0] + 0.5 - e.pos.x, mz: P[0][2] + 0.5 - e.pos.z };
}
HOOKS.mobSteer.push(steerMob);

// ---------------------------------------------------------------- install
let installed = null;
system({
  name: 'parity_mobworld',
  tick(g) {
    const E = g.entities;
    if (installed !== g && E) {
      installed = g; globalThis.__parityTHREE = g.THREE;
      if (!E.spawn.parityGear) { const s0 = E.spawn.bind(E); E.spawn = (...a) => { const e = s0(...a); if (e && GEARED.test(e.type)) { const m = gearMultAt(g, e); rollGear(e, Math.random, m, g.rules?.difficultyLevel === 3); e.canPick = Math.random() < GEAR.pickChance * m; } return e; }; E.spawn.parityGear = true; }
      if (!E.damage.parityGear) { const d0 = E.damage.bind(E); E.damage = (e, amt, ...r) => { if (e?.gear) { const [pts, t] = gearArmor(e); if (pts) amt = BAL.armorReduce(amt, pts, t); } return d0(e, amt, ...r); }; E.damage.parityGear = true; }
      g.events?.on?.('kill', e => dropGear(g, e, g.lootBonus || 0));
    }
    if (g.ticks % 10 === 0) for (const e of E?.list || []) if (e.gear && e.canPick) pickUp(g, e);
  },
});
