// Detail layer (composition framework): the small things that make the land feel lived in and lived through.
//   roads      - ancient roads planned lazily per 512 tile as a graph between sites (structures, scene buildings,
//                the waystone, tile-edge crossings shared with the neighbour tile so roads continue),
//                routed on a coarse grid for gentle grades, then drawn per column: worn cobble/gravel/path,
//                collapsed and overgrown stretches, milestones, stone or broken wooden bridges, crossroad shrines,
//                abandoned carts and warning posts by the roadside
//   waterfalls - cliff falls and mountain springs: a source in a notch feeding falling water (the engine flows it)
//                into a plunge pool; waterfallsNear() lists them for spray particles
//   decals     - per-column details from noise: rock outcrops, scree, moss patches, fallen leaves, puddles,
//                animal trails, campfire remains, carved standing stones
//   story      - the local story picks the details: battlefields (war zones) get bones, broken spears and graves;
//                plague zones get burned house remains and warning posts; pilgrim scenes get shrines
// All deterministic and section-local: planning is 2D and cached per region; drawing touches one chunk column.
import { hash3 } from '../../noise.js';
import { BY_NAME as B } from '../../blocks.js';

const SEA = 120;
const sstep = (e0, e1, x) => { let t = (x - e0) / (e1 - e0); t = t < 0 ? 0 : t > 1 ? 1 : t; return t * t * (3 - 2 * t); };
function vnoise2(x, z, s) {
  const xi = Math.floor(x), zi = Math.floor(z), fx = x - xi, fz = z - zi, ux = fx * fx * (3 - 2 * fx), uz = fz * fz * (3 - 2 * fz);
  const a = hash3(xi, 0, zi, s), b = hash3(xi + 1, 0, zi, s), c = hash3(xi, 0, zi + 1, s), d = hash3(xi + 1, 0, zi + 1, s);
  return a + (b - a) * ux + (c - a) * uz + (a - b - c + d) * ux * uz;
}

// ---------------- roads: planned in the 2D world plan (src/plan2d/routes.js), drawn here ----------------
export function roadsNear(g, x0, z0, x1, z1) {
  return g.plan.query('routes', x0, z0, x1, z1).filter(e => e.type !== 'junction').map(e => e.params.legacy);
}
export function roadNodesNear(g, x0, z0, x1, z1) {
  const out = [], T = 512;   // the tiles under the box (a portal sits in both tiles of its edge: count it once)
  for (let tx = Math.floor(x0 / T); tx <= Math.floor(x1 / T); tx++) for (let tz = Math.floor(z0 / T); tz <= Math.floor(z1 / T); tz++)
    for (const e of g.plan.tile('routes', tx, tz)) { const nd = e.params.node; if (e.type === 'junction' && nd.x >= x0 - 8 && nd.x <= x1 + 8 && nd.z >= z0 - 8 && nd.z <= z1 + 8) out.push(nd); }
  return out;
}
// nearest point of a road to (x, z): { d, u (distance along), side (signed), tx, tz (direction) }
function roadDist(r, x, z) {
  let bd = 1e9, bu = 0, side = 0, tx = 1, tz = 0;
  for (let k = 0; k < r.pts.length - 1; k++) {
    const a = r.pts[k], b = r.pts[k + 1], vx = b[0] - a[0], vz = b[1] - a[1], L2 = vx * vx + vz * vz || 1;
    if (x < Math.min(a[0], b[0]) - 8 || x > Math.max(a[0], b[0]) + 8 || z < Math.min(a[1], b[1]) - 8 || z > Math.max(a[1], b[1]) + 8) continue;
    let t = ((x - a[0]) * vx + (z - a[1]) * vz) / L2; t = t < 0 ? 0 : t > 1 ? 1 : t;
    const ex = x - a[0] - vx * t, ez = z - a[1] - vz * t, d = Math.hypot(ex, ez);
    if (d < bd) { bd = d; const L = Math.sqrt(L2); bu = r.cum[k] + t * L; tx = vx / L; tz = vz / L; side = Math.sign(ex * tz - ez * tx) || 1; }
  }
  return { d: bd, u: bu, side, tx, tz };
}

// ---------------- waterfalls ----------------
const WFC = 260;
export function springAt(g, gx, gz) {
  const m = g._springs || (g._springs = new Map()), k = gx * 65537 + gz;
  if (m.has(k)) return m.get(k);
  let v = null;
  const s = g.seed + 82001;
  if (hash3(gx, 0, gz, s) < 0.5) {
    for (let t = 0; t < 8 && !v; t++) {
      const x = Math.round(gx * WFC + 20 + hash3(gx, 1 + t, gz, s) * (WFC - 40)), z = Math.round(gz * WFC + 20 + hash3(gx, 20 + t, gz, s) * (WFC - 40)), c = g.col(x, z);
      if (c.water >= 0 || c.h < SEA + 25 || c.road || c.settle > 0) continue;
      // a cliff: the lowest neighbour 4+ below, the others at or above (the notch holds the source)
      let lo = null, hi = 0;
      for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const n = g.col(x + dx, z + dz); if (!lo || n.h < lo.h) lo = { x: x + dx, z: z + dz, h: n.h, dx, dz }; if (n.h >= c.h) hi++; }
      if (lo && c.h - lo.h >= 4 && hi >= 2 && lo.h >= SEA) v = { x, z, y: c.h, lo, drop: c.h - lo.h };
    }
  }
  if (m.size > 20000) m.clear();
  m.set(k, v);
  return v;
}
export function waterfallsNear(g, x0, z0, x1, z1) {
  const out = [];
  for (let gx = Math.floor((x0 - 4) / WFC); gx <= Math.floor((x1 + 4) / WFC); gx++) for (let gz = Math.floor((z0 - 4) / WFC); gz <= Math.floor((z1 + 4) / WFC); gz++) {
    const v = springAt(g, gx, gz);
    if (v && v.x >= x0 - 4 && v.x <= x1 + 4 && v.z >= z0 - 4 && v.z <= z1 + 4) out.push({ x: v.x, y: v.y, z: v.z, baseX: v.lo.x, baseY: v.lo.h, baseZ: v.lo.z, drop: v.drop });
  }
  return out;
}

// ---------------- drawing into one base column ----------------
export function detailPass(g, d, cx, cz, cols) {
  const ox = cx * 16, oz = cz * 16, seed = g.seed;
  const roads = roadsNear(g, ox, oz, ox + 15, oz + 15);
  const I = (lx, y, lz) => lx + (lz << 4) + (y << 8);
  const inC = (x, z) => x >= ox && x < ox + 16 && z >= oz && z < oz + 16;
  const SOFT = new Set([B.grass, B.dirt, B.sand, B.red_sand, B.snowy_grass, B.leaf_litter, B.withered_grass, B.blighted_soil, B.scorched_earth, B.ashsoil, B.gravel, B.moss_block, B.deep_moss, B.violet_turf, B.mud, B.coarse_dirt, B.trodden_path, B.spore_turf].filter(v => v !== undefined));
  const clearUp = (lx, y, lz, n) => { for (let k = 0; k < n; k++) { const i = I(lx, y + k, lz); if (y + k < 384 && d[i] !== 0 && !SOFT.has(d[i])) { const nm = d[i]; if (nm === B.water) break; } if (y + k < 384) d[i] = 0; } };
  for (let lz = 0; lz < 16; lz++) for (let lx = 0; lx < 16; lx++) {
    const c = cols[lx + lz * 16], x = ox + lx, z = oz + lz, h = c.h;
    if (c.settle > 0) continue;
    const top = d[I(lx, h, lz)], wet = c.water > h;
    // ---- roads ----
    let rd = null, rr = null;
    for (const r of roads) { if (x < r.x0 || x > r.x1 || z < r.z0 || z > r.z1) continue; const q = roadDist(r, x, z); if (q.d < r.w + 3.5 && (!rd || q.d < rd.d)) { rd = q; rr = r; } }
    if (rd && rd.d < rr.w) {
      if (wet) {   // bridge over the water
        const deck = c.water + 2, wood = rr.wood, gap = wood && hash3(Math.floor(rd.u / 3), rr.id, 3, seed) < 0.12;
        if (!gap && deck < 380) {
          d[I(lx, deck, lz)] = wood ? B.oak_planks : (hash3(x, deck, z, seed) < 0.25 ? B.cracked_stone_bricks : B.stone_bricks);
          for (let k = 1; k <= 3; k++) d[I(lx, deck + k, lz)] = 0;
          if (rd.d > rr.w - 0.7) d[I(lx, deck + 1, lz)] = wood ? B.oak_fence : (B.cobblestone_slab ?? B.stone_slab);
          if (!wood && (Math.floor(rd.u) % 10 === 0) && rd.d < 1) for (let y = h; y < deck; y++) d[I(lx, y, lz)] = B.stone_bricks;   // piers
        }
        c.road = true;
      } else if (h >= SEA && SOFT.has(top)) {
        const collapsed = hash3(Math.floor(rd.u / 14), rr.id, 7, seed) < 0.1, over = vnoise2(rd.u / 45, rr.id % 97, seed + 2) > 0.62;
        if (!collapsed) {
          const r2 = hash3(x, 11, z, seed);
          let b = rd.d < rr.w * 0.55 ? (r2 < 0.55 ? B.cobblestone : r2 < 0.8 ? B.gravel : B.mossy_cobblestone) : (r2 < 0.5 ? B.trodden_path : r2 < 0.75 ? B.gravel : (B.coarse_dirt ?? B.dirt));
          if (over && r2 < 0.55) b = r2 < 0.3 ? B.mossy_cobblestone : B.moss_block;
          d[I(lx, h, lz)] = b; c.top = b; c.fv = null; c.road = true;
          const a = I(lx, h + 1, lz); if (d[a] !== 0 && !SOFT.has(d[a])) d[a] = 0;
        }
      }
    } else if (rd && !wet && h >= SEA && rd.d < rr.w + 1.8) {
      // roadside: milestones, carts, warning posts (story), shrines handled at nodes
      const u = rd.u, sideOk = rd.side > 0;
      if (sideOk && u % 128 < 1 && u > 20) { d[I(lx, h + 1, lz)] = B.cobblestone; d[I(lx, h + 2, lz)] = B.stone_slab; }
      if (!sideOk && Math.floor(u / 310) !== Math.floor((u - 1) / 310) && hash3(Math.floor(u / 310), rr.id, 5, seed) < 0.45) {   // an abandoned cart
        d[I(lx, h + 1, lz)] = B.oak_planks; if (h + 2 < 384) d[I(lx, h + 2, lz)] = hash3(x, 3, z, seed) < 0.5 ? (B.barrel ?? B.oak_planks) : (B.straw_bale ?? B.oak_planks);
      }
      if (c.blight > 0.4 && !c.war && sideOk && u % 200 < 1) { d[I(lx, h + 1, lz)] = B.oak_fence; d[I(lx, h + 2, lz)] = B.oak_fence; d[I(lx, h + 3, lz)] = B.ancient_bone_block; }   // a warning post
    }
    if (c.road || wet || h < SEA) continue;
    // ---- decals (story first) ----
    const bn = g.biomes[c.biome].name, r = hash3(x, 901, z, seed), slope = c.slope ?? 0;
    if (c.blight > 0.4 && c.war) {   // old battlefield
      if (r < 0.004) d[I(lx, h + 1, lz)] = B.ancient_bone_block;
      else if (r < 0.007) { d[I(lx, h + 1, lz)] = B.oak_fence; if (r < 0.0045 + 0.0025 * 0.5) d[I(lx, h + 2, lz)] = B.oak_fence; }   // broken spears
      else if (r < 0.009) { d[I(lx, h + 1, lz)] = B.stone_slab; }   // a grave marker
      continue;
    }
    if (c.blight > 0.4 && !c.war) {   // plague land: burned house remains
      const hx = Math.floor(x / 96), hz = Math.floor(z / 96);
      if (hash3(hx, 3, hz, seed + 83001) < 0.5) {
        const bx = hx * 96 + 20 + Math.floor(hash3(hx, 4, hz, seed + 83001) * 56), bz = hz * 96 + 20 + Math.floor(hash3(hx, 5, hz, seed + 83001) * 56), ex = x - bx, ez = z - bz;
        if (Math.abs(ex) <= 3 && Math.abs(ez) <= 3) {
          d[I(lx, h, lz)] = B.scorched_earth ?? B.gravel;
          if ((Math.abs(ex) === 3 || Math.abs(ez) === 3) && hash3(x, 6, z, seed) < 0.7) { const n = 1 + Math.floor(hash3(x, 7, z, seed) * 2); for (let k = 1; k <= n; k++) d[I(lx, h + k, lz)] = B.charred_planks ?? B.duskwood_planks; }
          continue;
        }
      }
    }
    // rock outcrops and scree
    const out = vnoise2(x / 7, z / 7, seed + 84001);
    if (out > 0.9 - Math.min(0.08, slope * 0.02) && bn !== 'desert' && bn !== 'beach') { d[I(lx, h + 1, lz)] = out > 0.95 ? B.mossy_cobblestone : (B.andesite ?? B.stone); continue; }
    if (slope >= 2 && c.mtn > 0.2 && vnoise2(x / 5, z / 5, seed + 84002) > 0.6) { d[I(lx, h, lz)] = hash3(x, 12, z, seed) < 0.6 ? B.gravel : B.cobblestone; c.top = d[I(lx, h, lz)]; c.fv = null; continue; }
    const forest = /forest|wood|taiga|rainforest/.test(bn);
    if (forest && top === B.grass) {
      const mn = vnoise2(x / 8, z / 8, seed + 84003);
      if (mn > 0.72) { d[I(lx, h, lz)] = B.moss_block; c.top = B.moss_block; c.fv = null; }
      else if (mn < 0.18) { d[I(lx, h, lz)] = B.leaf_litter; c.top = B.leaf_litter; c.fv = null; }
    }
    // puddles in flat, damp ground (always held by the ground around)
    if (slope === 0 && c.Hm > 0 && top === B.grass && vnoise2(x / 9, z / 9, seed + 84004) > 0.86) {
      let held = true; for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const n = g.col(x + dx, z + dz); if (n.h < h) { held = false; break; } }
      if (held) { d[I(lx, h, lz)] = B.water; c.top = B.water; c.fv = null; c.puddle = true; continue; }
    }
    // animal trails
    if ((forest || /plains|meadow|savanna|taiga/.test(bn)) && Math.abs(vnoise2(x / 60, z / 60, seed + 84005) - 0.5) < 0.012) { d[I(lx, h, lz)] = B.trodden_path; c.top = B.trodden_path; c.fv = null; continue; }
    // campfire remains and carved standing stones (rare)
    if (r > 0.99975 && slope === 0) { d[I(lx, h, lz)] = B.scorched_earth ?? B.gravel; d[I(lx, h + 1, lz)] = B.campfire ?? B.cobblestone; continue; }
    if (r > 0.9996 && r <= 0.99975 && slope <= 1) { const n = 2 + Math.floor(hash3(x, 9, z, seed) * 3); for (let k = 1; k <= n; k++) d[I(lx, h + k, lz)] = k === n ? B.cracked_stone_bricks : B.mossy_stone_bricks; continue; }
  }
  // crossroad shrines at road junctions and pilgrim roads
  for (const nd of roadNodesNear(g, ox, oz, ox + 15, oz + 15)) {
    if (!((nd.kind === 'portal' && nd.deg >= 2) || nd.deg >= 3)) continue;
    const sx = nd.x + 4, sz = nd.z + 3;
    for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) {
      const x = sx + dx, z = sz + dz; if (!inC(x, z)) continue;
      const lx = x - ox, lz = z - oz, h = cols[lx + lz * 16].h;
      d[I(lx, h, lz)] = B.cobblestone;
      if (!dx && !dz) { d[I(lx, h + 1, lz)] = B.stone_bricks; d[I(lx, h + 2, lz)] = B.mossy_stone_bricks; d[I(lx, h + 3, lz)] = B.old_lantern; }
      else if (dx === 0 && dz === 1) d[I(lx, h + 1, lz)] = B.lore_tablet;
    }
  }
  // waterfalls: a source in the cliff notch, falling water down the face, a plunge pool at the foot
  for (const w of waterfallsNear(g, ox, oz, ox + 15, oz + 15)) {
    if (inC(w.x, w.z)) d[I(w.x - ox, w.y, w.z - oz)] = B.water;
    if (inC(w.baseX, w.baseZ) && B.water_fall !== undefined) for (let y = w.y; y > w.baseY; y--) { const i = I(w.baseX - ox, y, w.baseZ - oz); if (d[i] === 0) d[i] = B.water_fall; }
    for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) {
      const x = w.baseX + dx, z = w.baseZ + dz; if (!inC(x, z)) continue;
      const lx = x - ox, lz = z - oz, h = cols[lx + lz * 16].h;
      if (Math.abs(h - w.baseY) > 1) continue;
      // pool: water in a basin held by the ground around it
      d[I(lx, h, lz)] = B.water; d[I(lx, h - 1, lz)] = B.gravel;
    }
  }
}
