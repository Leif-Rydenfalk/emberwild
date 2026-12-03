// Base power: your base sets the baseline (Leif: "When you craft something in a huge mega mansion base with huge
// smelters and shrines and ruins and gigantic sacrifices in your farm every 2 seconds, you're going to make a better
// pickaxe than in your starter base."). The dominant term of process power (src/magic/power.js).
//
//  value     every block is worth something to a base: its emanation and wealth (src/magic/emanation.js) plus an
//            installation weight (smelters, anvils, shelves, altars, cages, beds, farmland ...). Summed per 16^3
//            region: scanned once (lazily, budgeted), then kept exact by +new -old on every block change.
//  activity  what goes on: kills (sacrifices at dark places count double), harvests, burning furnaces, working
//            folk. A per-region rate that decays (half-life ~4 min), so a farm killing every few seconds keeps it high.
//  at(x,y,z) sums regions within ~56 blocks around a crafting or smelting spot (falloff), adds the story-site bonus
//            when a base is built into ruins, and gives power = 1 - exp(-(value/V + ACT (1 - exp(-activity/A)))) in 0..1.
// A starter hut is about 0 (classic); a mega base approaches 0.6-0.8. Pure logic.
import { BLOCKS } from '../blocks.js';
import { shelfLikeId } from '../shelflook.js';
import { emanationOf } from './emanation.js';

export const BASE = { V: 4000, A: 120, ACT: 0.5, HALF: 4800, REACH: 3, UP: 1, SCAN_BUDGET: 6, RUIN: 150, KEEP_HALF: 72000, KEEP_MAX: 80 };
// what lives and works at a base (aura.js census, every ~10 s): a farm of animals, folk at their chores
export const LIFE = { animal: 0.15, pet: 0.3, folk: 0.3, R: 32 };
// what is kept at a base (aura.js restStep, per container visit): enchanted gear, things of power, books
export const KEEP = { ench: 3, power: 1.5, book: 0.5, remains: 0.5 };
// installation weights (first match): what makes a base capable
export const INSTALL = [
  [/^spawner_cage$/, 40], [/^altar_stone$|^arcane_table$|^hunger_altar$/, 25], [/^athanor$/, 30], [/^beacon$/, 40], [/^conduit$/, 20],
  [/^kiln(_lit)?$|^blast_kiln(_lit)?$|^smoke_oven(_lit)?$/, 15], [/^brewing_stand$|^cauldron$/, 10], [/anvil$|^smithing_table$|^stonecutter$|^grindstone$/, 10],
  [/^bookshelf$|^lectern$/, 3], [/^bed$|^bed_(head|foot)/, 4], [/chest$|^barrel$/, 2], [/^set_elixir_/, 5], [/^campfire$|fireplace/, 6],
  [/^farmland$|^rich_soil$/, 0.6], [/^(wheat|carrots|potatoes|beetroot)_\d/, 0.3], [/_door_|^iron_door/, 1], [/_glass$|^glass$|_pane$/, 0.3],
  [/_planks$|_bricks?$|^polished_|_tiles$|_slab|_stairs|_wall$/, 0.15], [/_wool$|_carpet$/, 0.3],
];
const vcache = new Map();
export function blockValue(id) {
  if (id <= 0) return 0;
  let v = vcache.get(id); if (v !== undefined) return v;
  const d = BLOCKS[id]; if (!d) { vcache.set(id, 0); return 0; }
  const like = shelfLikeId(id); if (like !== id) { v = blockValue(like); vcache.set(id, v); return v; }
  const e = emanationOf(id), w = INSTALL.find(([re]) => re.test(d.name));
  v = +((w ? w[1] : 0) + (e ? (e.trace ? 0.1 : 1) * 2 * e.mag + 20 * (e.pow || 0) : 0)).toFixed(5);   // traces count a tenth
  vcache.set(id, v); return v;
}
export class BaseMap {
  constructor() { this.reg = new Map(); this.act = new Map(); this.kept = new Map(); }
  clear() { this.reg.clear(); }
  // what is kept in a container at (x, y, z): a value refreshed on every visit, fading over hours when the
  // chest is gone (per container, summed per region when the base is read)
  keep(dim, x, y, z, value, now) {
    const k = this.key(dim, Math.floor(x) >> 4, Math.floor(y) >> 4, Math.floor(z) >> 4) + '#' + Math.floor(x) + ',' + Math.floor(y) + ',' + Math.floor(z);
    if (!(value > 0)) { this.kept.delete(k); return 0; }
    this.kept.set(k, { v: Math.min(BASE.KEEP_MAX, value), t: now });
    if (this.kept.size > 20000) { let n = 0; for (const kk of this.kept.keys()) { this.kept.delete(kk); if (++n > 5000) break; } }
    return value;
  }
  keptIn(regionKey, now) {
    let v = 0; for (const [k, r] of this.kept) if (k.startsWith(regionKey + '#')) v += r.v * Math.pow(0.5, Math.max(0, now - r.t) / BASE.KEEP_HALF);
    return v;
  }
  key(dim, rx, ry, rz) { return (dim | 0) + '|' + rx + ',' + ry + ',' + rz; }
  scan(world, dim, rx, ry, rz) {
    let v = 0, partial = false;
    for (let y = ry * 16; y < ry * 16 + 16; y++) for (let z = rz * 16; z < rz * 16 + 16; z++) for (let x = rx * 16; x < rx * 16 + 16; x++) {
      const b = world.get(x, y, z); if (b < 0) { partial = true; continue; } if (b) v += blockValue(b);
    }
    const r = { v: +v.toFixed(3), partial };
    if (!partial) this.reg.set(this.key(dim, rx, ry, rz), r);
    return r;
  }
  // exact incremental update (only for regions already scanned)
  change(dim, x, y, z, old, b) {
    const r = this.reg.get(this.key(dim, Math.floor(x) >> 4, Math.floor(y) >> 4, Math.floor(z) >> 4));
    if (r) r.v = +(r.v + blockValue(b) - blockValue(old > 0 ? old : 0)).toFixed(3);
  }
  // activity: a decaying rate per region
  bump(dim, x, y, z, amount, now) {
    const k = this.key(dim, Math.floor(x) >> 4, Math.floor(y) >> 4, Math.floor(z) >> 4);
    const a = this.act.get(k) || { a: 0, t: now };
    a.a = this.decayed(a, now) + amount; a.t = now; this.act.set(k, a);
    if (this.act.size > 20000) { let n = 0; for (const kk of this.act.keys()) { this.act.delete(kk); if (++n > 5000) break; } }
  }
  decayed(a, now) { return a ? a.a * Math.pow(0.5, Math.max(0, now - a.t) / BASE.HALF) : 0; }
  // the base around (x, y, z); `budget` regions may be scanned now (the rest count once prewarmed)
  at(world, x, y, z, now = 0, budget = BASE.SCAN_BUDGET, site = null) {
    const dim = world?.dim | 0, rx = Math.floor(x) >> 4, ry = Math.floor(y) >> 4, rz = Math.floor(z) >> 4;
    let value = 0, activity = 0, missing = 0, scanned = 0;
    for (let dy = -BASE.UP; dy <= BASE.UP; dy++) for (let dz = -BASE.REACH; dz <= BASE.REACH; dz++) for (let dx = -BASE.REACH; dx <= BASE.REACH; dx++) {
      const d = Math.max(Math.abs(dx), Math.abs(dz)), fall = d <= 1 ? 1 : d === 2 ? 0.7 : 0.45;
      const k = this.key(dim, rx + dx, ry + dy, rz + dz);
      let r = this.reg.get(k);
      if (!r && scanned < budget) { r = this.scan(world, dim, rx + dx, ry + dy, rz + dz); scanned++; }
      if (!r) { missing++; continue; }
      value += (r.v + (this.kept.size ? this.keptIn(k, now) : 0)) * fall; activity += this.decayed(this.act.get(k), now) * fall;
    }
    if (site && value > 200) value += BASE.RUIN;   // a base built into a ruin or sanctum draws on it
    // what goes on adds at most ACT to the exponent: a busy farm lifts a base, it does not replace one
    const power = 1 - Math.exp(-(value / BASE.V + BASE.ACT * (1 - Math.exp(-activity / BASE.A))));
    return { value: +value.toFixed(1), activity: +activity.toFixed(2), power: +power.toFixed(4), missing };
  }
  // scan one missing region near (x, y, z) (spread over ticks so a base is known before anyone crafts)
  prewarm(world, x, y, z) {
    const dim = world?.dim | 0, rx = Math.floor(x) >> 4, ry = Math.floor(y) >> 4, rz = Math.floor(z) >> 4;
    for (let d = 0; d <= BASE.REACH; d++) for (let dy = -BASE.UP; dy <= BASE.UP; dy++) for (let dz = -d; dz <= d; dz++) for (let dx = -d; dx <= d; dx++) {
      if (Math.max(Math.abs(dx), Math.abs(dz)) !== d) continue;
      if (!this.reg.has(this.key(dim, rx + dx, ry + dy, rz + dz))) { this.scan(world, dim, rx + dx, ry + dy, rz + dz); return true; }
    }
    return false;
  }
  saveActivity(now) { return [...this.act].map(([k, a]) => [k, +this.decayed(a, now).toFixed(3)]).filter(([, v]) => v >= 0.05); }
  loadActivity(list, now) { this.act = new Map((list || []).map(([k, v]) => [k, { a: v, t: now }])); }
  saveKept(now) { return [...this.kept].map(([k, r]) => [k, +(r.v * Math.pow(0.5, Math.max(0, now - r.t) / BASE.KEEP_HALF)).toFixed(2)]).filter(([, v]) => v >= 0.1); }
  loadKept(list, now) { this.kept = new Map((list || []).map(([k, v]) => [k, { v, t: now }])); }
}
