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
        if (plan.noDress && plan.noDress.has(x + ',' + z)) continue;   // stair halls and tower rooms stay as the castle built them (nothing on a stair, its foot or landing)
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

// ---- the ground the dark stands on (Leif 2026-11-28: "evil should really show its evil (bones, skeletons, ground getting dark)"):
// blight spreading from the core out to radius r, densest near it: blighted soil, soul silt and gloomrock in place of grass, dead
// shrubs for flowers, bone piles and skulls, the odd soul fire, bare dead trees. Layer 0 (before buildings), every write reads
// only the column it changes. S: a style (style.js) with ground / deadPlants / bones / skull / soulFire; level 0..1 density.
export function evilGround(plan, cx, cz, r, seed, o = {}) {
  const S = o.S || {}, inner = o.inner ?? 0, level = o.level ?? 0.6;
  const ground = (S.ground && S.ground.length ? S.ground : [B.soul_silt, B.coarse_dirt ?? B.dirt].filter(v => v !== undefined)), dead = S.deadPlants || [B.withered_shrub].filter(v => v !== undefined), bones = S.bones || [B.bone_pile].filter(v => v !== undefined);
  const skull = S.skull ?? B.ancient_bone_block, fire = S.soulFire ?? B.soul_campfire, log = S.log ?? B.duskwood_log ?? B.oak_log;
  const TURF = () => new Set([B.grass, B.snowy_grass, B.dirt, B.leaf_litter, B.coarse_dirt, B.sand, B.mud, B.podzol].filter(v => v !== undefined));
  const turf = TURF(), pick = (l, x, z, k) => l.length ? l[Math.floor(H(x, k, z, seed) * l.length)] : 0;
  plan.op(cx - r, -64, cz - r, cx + r, 400, cz + r, c => c.cols(Math.max(c.x0, cx - r), Math.max(c.z0, cz - r), Math.min(c.x1, cx + r), Math.min(c.z1, cz + r), (x, z) => {
    const d = Math.hypot(x - cx, z - cz); if (d > r || c.wet(x, z)) return;
    // blight falls off with distance, in blotches (a coarse noise over the smooth fall-off)
    // coherent blotches (coarse cells) over a smooth fall-off: dark patches with living ground between, not an even speckle
    const t = Math.max(0, 1 - Math.max(0, d - inner) / Math.max(1, r - inner)), blot = H(x >> 3, 7, z >> 3, seed + 4401) * 0.5 + H(x >> 4, 8, z >> 4, seed + 4402) * 0.5;
    const p = level * (0.15 + t * 0.85) * (blot < 0.35 ? 0.15 : 0.4 + blot);
    const g = c.ground(x, z), top = c.get(x, g, z);   // (SKIP when the ground block lies in another section: only that one write is skipped there)
    const u = H(x, 9, z, seed + 4403);
    if (top !== SKIP && turf.has(top) && u < p) c.set(x, g, z, pick(ground, x, z, 10));
    // (no early return on what the ground holds: that read may be SKIP in a neighbouring vertical section; the growth above is soft, on air only, and lanes and floors clear it)
    const v = H(x, 11, z, seed + 4404);
    if (v < p * 0.08) c.soft(x, g + 1, z, pick(bones, x, z, 12));
    else if (v < p * 0.1 && skull) { c.soft(x, g + 1, z, pick(bones, x, z, 13)); c.soft(x, g + 2, z, skull); }
    else if (v < p * 0.115 && fire) c.soft(x, g + 1, z, fire);
    else if (v < p * 0.14) c.soft(x, g + 1, z, pick(dead, x, z, 14));
    else if (v < p * 0.15 && log) { const hh = 3 + Math.floor(H(x, 15, z, seed) * 3); for (let q = 1; q <= hh; q++) c.soft(x, g + q, z, log); }   // a dead tree's trunk
    // its bare branches: each written from its own column (the root's test replayed), so any cut of the world agrees
    for (const [ox, oz] of [[-1, 0], [0, 1]]) { const rx = x + ox, rz = z + oz, rd = Math.hypot(rx - cx, rz - cz); if (rd > r || c.wet(rx, rz)) continue;
      const rt = Math.max(0, 1 - Math.max(0, rd - inner) / Math.max(1, r - inner)), rb = H(rx >> 3, 7, rz >> 3, seed + 4401) * 0.5 + H(rx >> 4, 8, rz >> 4, seed + 4402) * 0.5, rp = level * (0.15 + rt * 0.85) * (rb < 0.35 ? 0.15 : 0.4 + rb), rv = H(rx, 11, rz, seed + 4404);
      if (rv >= rp * 0.14 && rv < rp * 0.15 && log) { const rg = c.ground(rx, rz), rh = 3 + Math.floor(H(rx, 15, rz, seed) * 3); c.soft(x, rg + rh + (ox ? 0 : 1), z, log); } }
  }), 0);
}

// after everything is built (layer 3): no fresh flower or hedge survives within r of the dark; each becomes a withered shrub or dead grass
export function evilWither(plan, cx, cz, r, seed) {
  const dead = [B.withered_shrub, B.withered_grass].filter(v => v !== undefined); if (!dead.length) return;
  const FL = () => new Set(Object.entries(B).filter(([n]) => /flower|^bluebell$|^meadow_daisy$|^wildflowers$|^sunflower|^tall_grass$|^wood_fern$|^flowerbed_/.test(n)).map(([, id]) => id));
  const fl = FL();
  plan.op(cx - r, -64, cz - r, cx + r, 400, cz + r, c => c.cols(Math.max(c.x0, cx - r), Math.max(c.z0, cz - r), Math.min(c.x1, cx + r), Math.min(c.z1, cz + r), (x, z) => {
    if (Math.hypot(x - cx, z - cz) > r) return;
    const g = c.ground(x, z);
    for (let q = g; q <= g + 3; q++) { const v = c.get(x, q, z); if (v !== SKIP && v > 0 && fl.has(v)) c.set(x, q, z, q === g ? (B.blighted_soil ?? B.coarse_dirt ?? B.dirt) : dead[Math.floor(H(x, q, z, seed) * dead.length)]); }
  }), 3);
}
