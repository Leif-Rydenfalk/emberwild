// The look of evil: what a place held by the dark gathers (Leif: "piles of bone and a lot more details should be present
// in evil structures"). Bone piles and skull cairns, hanging chains, cobwebs in every corner, dried blood stains (red
// carpet and wool on the floor), soul fire, broken furniture, and dimmed light (most torches and lanterns put out, soul
// lanterns left). `level` 0..1 scales the density. Used by evil.js for held ruins and by the legacy builders (tombs,
// camps) through evilScatter.
import { BY_NAME as B } from '../blocks.js';
import { H, SKIP } from './core.js';

const K = () => ({
  bone: B.bone_pile ?? B.ancient_bone_block, skull: B.ancient_bone_block, chain: B.iron_chain, web: B.silk_web, blood: B.red_carpet, wool: B.red_wool ?? B.red_carpet,
  fire: B.soul_campfire ?? B.campfire, sl: B.soul_lantern ?? B.ember_lantern ?? 0, torch: B.torch, lamp: B.old_lantern, chest: B.broken_chest, wheel: B.broken_wheel,
  fence: B.oak_fence, slab: B.oak_slab, barrel: B.barrel, stool: B.oak_planks, st: B.soul_torch ?? 0,
});
const LIGHTS = () => new Set([B.torch, B.old_lantern, B.jack_lantern, B.lantern_root].filter(v => v !== undefined));

// dress the rooms of a plan (each room piece: x0..x1, z0..z1, y0 floor)
export function evilDress(plan, site, rooms, level = 0.5) {
  const k = K(), sid = site.id | 0, lights = LIGHTS();
  rooms.forEach((p, i) => {
    const y = p.y0, h = Math.max(3, Math.min(5, (p.y1 ?? y + 5) - y - 1));
    plan.op(p.x0, y, p.z0, p.x1, y + h + 2, p.z1, c => {
      // every write reads only the voxel it writes (soft: air only), so any cut of the world gives the same blocks
      for (let x = p.x0 + 1; x < p.x1; x++) for (let z = p.z0 + 1; z < p.z1; z++) {
        const u = H(x, y, z, sid + 4301), wall = x === p.x0 + 1 || x === p.x1 - 1 || z === p.z0 + 1 || z === p.z1 - 1, corner = (x === p.x0 + 1 || x === p.x1 - 1) && (z === p.z0 + 1 || z === p.z1 - 1);
        if (corner) { if (u < 0.8) c.soft(x, y + 1, z, k.web); if (u < 0.6) c.soft(x, y + h, z, k.web); continue; }
        if (u < 0.05 + level * 0.07) { c.soft(x, y + 1, z, k.bone); if (H(x, 1, z, sid + 4302) < 0.35) c.soft(x, y + 2, z, H(x, 2, z, sid) < 0.5 ? k.skull : k.bone); }   // a heap, sometimes crowned by a skull
        else if (u < 0.10 + level * 0.1 && !wall) c.soft(x, y + 1, z, H(x, 3, z, sid) < 0.6 ? k.blood : k.wool);                                                  // dried blood on the floor
        else if (u < 0.13 + level * 0.11 && wall) c.soft(x, y + 1, z, H(x, 4, z, sid) < 0.5 ? k.fence : k.slab);                                                    // broken furniture against the walls
        else if (u < 0.135 + level * 0.015 && !wall) c.soft(x, y + 1, z, k.fire);                                                                                   // soul fire
        else if (u < 0.15 + level * 0.12 && !wall) { c.soft(x, y + 1, z, k.fence); c.soft(x, y + 2, z, k.chain); if (H(x, 6, z, sid) < 0.5) c.soft(x + 1, y + 1, z, k.bone); }   // a chained stake: a prisoner's post
        else if (u < 0.17 + level * 0.12 && wall) c.soft(x, y + 2, z, k.web);
      }
      // dim: put out most of the light, leave the odd soul lantern
      for (let x = p.x0; x <= p.x1; x++) for (let z = p.z0; z <= p.z1; z++) for (let q = 1; q <= h + 1; q++) {
        const v = c.get(x, y + q, z); if (v === SKIP || !lights.has(v)) continue;
        const u = H(x, q + y, z, sid + 4303);
        c.set(x, y + q, z, u < 0.7 ? 0 : (v === B.torch ? k.st || 0 : k.sl));
      }
    }, 3);
  });
}

// a looser scatter for the legacy canvas builders: cv (set/get/in), centre, radius, floor y, hash seed
export function evilScatter(cv, cx, cz, r, y, seed, level = 0.5) {
  const k = K();
  for (let x = cx - r; x <= cx + r; x++) for (let z = cz - r; z <= cz + r; z++) {
    if (!cv.in(x, z) || Math.hypot(x - cx, z - cz) > r) continue;
    const u = H(x, y, z, seed + 4311), here = cv.get(x, y + 1, z), floor = cv.get(x, y, z);
    if (here !== 0 || floor === 0 || floor === B.water || floor === B.lava) continue;
    if (u < 0.03 + level * 0.04) { cv.set(x, y + 1, z, k.bone); if (H(x, 2, z, seed) < 0.3) cv.set(x, y + 2, z, k.skull); }
    else if (u < 0.06 + level * 0.06) cv.set(x, y + 1, z, k.web);
    else if (u < 0.08 + level * 0.08) cv.set(x, y, z, k.blood);
    else if (u < 0.085 + level * 0.02) cv.set(x, y + 1, z, k.fire);
    else if (u < 0.1 + level * 0.1) { cv.set(x, y + 1, z, k.fence); if (H(x, 3, z, seed) < 0.5) { cv.set(x, y + 2, z, k.chain); } }
  }
}
