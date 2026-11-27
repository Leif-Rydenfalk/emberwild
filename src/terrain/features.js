// Natural-feature registry (worldgen v6): procedural 3D landforms placed deterministically by world position
// and clipped into whatever chunk/section is being built. Each feature type declares where it may appear
// (biome + terrain rule), how rare it is (cell size and chance) and a builder with its own random shape, so
// no two arches, spires or stumps are the same. Flora and structgen can ask `featuresNear` / the WorldGen
// hook `naturalFeatureAt(x, z)` to avoid or decorate them.
import { hash3, mulberry } from '../noise.js';
import { BY_NAME as B } from '../blocks.js';

const SEA = 120;
const rngOf = (id, seed, k = 0) => mulberry((hash3(id, k, 77, seed) * 4294967296) >>> 0);
const sstep = (e0, e1, x) => { let t = (x - e0) / (e1 - e0); t = t < 0 ? 0 : t > 1 ? 1 : t; return t * t * (3 - 2 * t); };

// ---------- canvas over one 16 x H x 16 column array ----------
export class Canvas {
  constructor(d, ox, oz, H) { this.d = d; this.ox = ox; this.oz = oz; this.H = H; }
  in(x, z) { x -= this.ox; z -= this.oz; return x >= 0 && z >= 0 && x < 16 && z < 16; }
  touches(x0, z0, x1, z1) { return x1 >= this.ox && x0 <= this.ox + 15 && z1 >= this.oz && z0 <= this.oz + 15; }
  i(x, y, z) { return (x - this.ox) + ((z - this.oz) << 4) + (y << 8); }
  get(x, y, z) { if (!this.in(x, z) || y < 0 || y >= this.H) return -1; return this.d[this.i(x, y, z)]; }
  set(x, y, z, b) { if (!this.in(x, z) || y < 1 || y >= this.H || b === undefined) return; this.d[this.i(x, y, z)] = b; }
  // set only into air/plants/water (keeps terrain)
  add(x, y, z, b) { const g = this.get(x, y, z); if (g === 0 || g === B.tall_grass || g === B.water && y > SEA) this.set(x, y, z, b); }
  // footing: fill air below down to ground
  foot(x, y, z, b, max = 24) { for (let k = 1; k <= max; k++) { const g = this.get(x, y - k, z); if (g < 0 || (g !== 0 && g !== B.water && g !== B.tall_grass)) return; this.set(x, y - k, z, b); } }
}

// materials by setting
export function rockOf(c, gen, x, y, z) {
  const bn = gen.biomes[c.biome].name;
  if (bn === 'badlands') return gen._clayBand(y);
  if (bn === 'desert' || bn === 'oasis' || bn === 'savanna') return ((y >> 2) % 3 === 0) ? B.cream_clay ?? B.sandstone : B.sandstone;
  if (bn === 'snowy_tundra' || bn === 'snowy_peaks') return hash3(x, y, z, 5) < 0.2 ? B.packed_ice : B.stone;
  if (bn === 'ash_field') return hash3(x, y, z, 6) < 0.3 ? B.cobbled_duskstone : B.duskstone;
  return hash3(x, y, z, 7) < (c.Hm > 0 ? 0.3 : 0.1) ? B.mossy_cobblestone : hash3(x, y, z, 8) < 0.15 ? B.cobblestone : B.stone;
}
const isDry = bn => bn === 'desert' || bn === 'badlands' || bn === 'savanna' || bn === 'oasis';
const FOREST = new Set(['forest', 'dark_forest', 'birch_forest', 'elderwood', 'gloamwood', 'veilwood', 'riparian_forest', 'rainforest', 'pine_taiga', 'swamp', 'blighted_woods']);
const logOf = bn => bn === 'dark_forest' ? B.duskwood_log : bn === 'elderwood' ? B.elder_log : bn === 'gloamwood' ? B.gloam_log : bn === 'veilwood' ? B.veil_log : bn === 'birch_forest' ? B.birch_log : bn === 'pine_taiga' ? B.pine_log : bn === 'rainforest' ? B.canopy_log : B.oak_log;
const land = (c, gen, maxSlope = 2) => c.water < 0 && c.h > SEA + 1 && c.C > -0.05 && !c.road && c.settle <= 0 && c.river > 3 && gen._slope(c.x, c.z, c.h) <= maxSlope;
export function ellipsoid(cv, cx, cy, cz, rx, ry, rz, mat, rough = 0.25, seed = 0) {
  for (let x = Math.floor(cx - rx - 1); x <= cx + rx + 1; x++) for (let z = Math.floor(cz - rz - 1); z <= cz + rz + 1; z++) {
    if (!cv.in(x, z)) continue;
    for (let y = Math.floor(cy - ry - 1); y <= cy + ry + 1; y++) {
      const q = ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 + ((z - cz) / rz) ** 2;
      if (q <= 1 - rough * (hash3(x, y, z, seed) - 0.5)) cv.set(x, y, z, typeof mat === 'function' ? mat(x, y, z) : mat);
    }
  }
}

// ---------- the registry ----------
export const FEATURE_TYPES = [
  { name: 'arch', cell: 2200, p: 0.12, r: 26,   // mostly placed by scenes (aqueducts)
    fits: (c, g) => land(c, g, 3) && (isDry(g.biomes[c.biome].name) || ['plains', 'meadow', 'stony_peaks', 'ash_field', 'pine_taiga'].includes(g.biomes[c.biome].name)),
    build(cv, f, g) {
      // span 12-40, rise 10-30, thick weathered legs, banded rock
      const r = rngOf(f.id, g.seed), a0 = r() * Math.PI, a = f.facing ?? a0, Ls = (f.span ?? (6 + r() * 14)), H = (f.rise ?? (10 + r() * (6 + Ls))), t = f.thick ?? (2.2 + r() * 2.2), legK = f.leg ?? 1.3, c = g.col(f.x, f.z);
      const ca = Math.cos(a), sa = Math.sin(a);
      for (let s = -Ls - 2; s <= Ls + 2; s += 0.5) {
        const u = Math.max(-1, Math.min(1, s / Ls)), px = f.x + ca * s, pz = f.z + sa * s;
        const gy = g.col(Math.round(px), Math.round(pz)).h, cy = f.y + H * Math.pow(Math.max(0, 1 - u * u), 0.55) + (gy - f.y) * u * u - 1;
        const rr = t * (1 + legK * Math.pow(Math.abs(u), 5)), ry = rr * (1.2 - 0.3 * (1 - Math.abs(u)));
        ellipsoid(cv, px, cy, pz, rr * (1.1 - 0.2 * Math.abs(u)), ry, rr, (x, y, z) => rockOf(c, g, x, y, z), 0.5, f.id);
        if (Math.abs(u) > 0.75) for (let x = Math.floor(px - rr - 1); x <= px + rr + 1; x++) for (let z = Math.floor(pz - rr - 1); z <= pz + rr + 1; z++) if (Math.hypot(x - px, z - pz) <= rr * 1.15) cv.foot(x, Math.floor(cy), z, rockOf(c, g, x, gy, z), 40);
      }
      // weathered talus at the feet
      for (let k = 0; k < 14; k++) { const s = (r() < 0.5 ? -1 : 1) * (Ls + r() * 6), px = Math.round(f.x + ca * s + (r() - 0.5) * 8), pz = Math.round(f.z + sa * s + (r() - 0.5) * 8); if (cv.in(px, pz)) cv.set(px, g.col(px, pz).h + 1, pz, r() < 0.5 ? B.cobblestone : B.gravel); }
    } },
  { name: 'spires', cell: 900, p: 0.5, r: 22,
    fits: (c, g) => land(c, g, 3) && (g.biomes[c.biome].name === 'badlands' || c.canyon < 4),   // badlands and canyon country only
    build(cv, f, g) {
      // a field of tall banded columns (15-45) with hard caps
      const r = rngOf(f.id, g.seed), n = 4 + (r() * 8 | 0), c = g.col(f.x, f.z), bn = g.biomes[c.biome].name;
      const bandA = isDry(bn) ? [B.sandstone, B.cream_clay ?? B.sandstone, B.red_sand, B.sandstone, B.fired_clay ?? B.sandstone] : [B.stone, B.cobblestone, B.stone, B.gravel, B.stone];
      const band = (y) => bn === 'badlands' ? g._clayBand(y) : bandA[((Math.floor(y / 3) % bandA.length) + bandA.length) % bandA.length];
      for (let k = 0; k < n; k++) {
        const sx = f.x + (r() - 0.5) * 34, sz = f.z + (r() - 0.5) * 34, r0 = 1.4 + r() * 2.2, H = 15 + r() * 30, ph = r() * 6, cap = r() < 0.75;
        if (!cv.touches(sx - 8, sz - 8, sx + 8, sz + 8)) continue;
        const gy = g.col(Math.round(sx), Math.round(sz)).h;
        for (let y = gy - 3; y <= gy + H; y++) {
          const kk = (y - gy) / H, rad = r0 * (1.35 - 0.55 * kk) + 0.5 * Math.sin((y - gy) * 0.45 + ph) - (y % 7 === 0 ? 0.4 : 0);
          for (let x = Math.floor(sx - rad - 1); x <= sx + rad + 1; x++) for (let z = Math.floor(sz - rad - 1); z <= sz + rad + 1; z++) if (Math.hypot(x - sx, z - sz) <= rad) cv.set(x, y, z, band(y));
        }
        if (cap) ellipsoid(cv, sx + (r() - 0.5), gy + H + 1.2, sz, r0 * (1.8 + r() * 0.8), 1.6, r0 * (1.8 + r() * 0.8), isDry(bn) ? (B.fired_clay ?? B.sandstone) : B.stone, 0.35, f.id + k);
      }
    } },
  { name: 'boulders', cell: 420, p: 0.6, r: 16,
    fits: (c, g) => land(c, g, 3) && !['snowy_peaks', 'mushroom_isles'].includes(g.biomes[c.biome].name),
    build(cv, f, g) {
      const r = rngOf(f.id, g.seed), n = 5 + (r() * 12 | 0), c = g.col(f.x, f.z), mossy = c.Hm > -0.05;
      for (let k = 0; k < n; k++) {
        const bx = f.x + (r() - 0.5) * 28, bz = f.z + (r() - 0.5) * 28, s = 0.9 + r() * r() * 3.2, gy = g.col(Math.round(bx), Math.round(bz)).h;
        ellipsoid(cv, bx, gy + s * 0.35, bz, s * (0.9 + r() * 0.5), s * (0.7 + r() * 0.3), s * (0.9 + r() * 0.5), (x, y, z) => mossy && y > gy + s * 0.5 && hash3(x, y, z, 3) < 0.6 ? B.moss_block : hash3(x, y, z, 4) < 0.2 ? B.cobblestone : B.stone, 0.4, f.id + k);
      }
    } },
  { name: 'fallen_giant', cell: 700, p: 0.55, r: 30,
    fits: (c, g) => land(c, g, 2) && FOREST.has(g.biomes[c.biome].name),
    build(cv, f, g) {
      const r = rngOf(f.id, g.seed), a = r() * 6.283, L = 20 + r() * 20, R = 2 + r() * 1.6, bn = g.biomes[g.col(f.x, f.z).biome].name, log = logOf(bn), hollow = R > 2.1;
      const ex = Math.cos(a), ez = Math.sin(a);
      for (let s = 0; s <= L; s += 0.5) {
        const px = f.x + ex * s, pz = f.z + ez * s, gy = g.col(Math.round(px), Math.round(pz)).h, rr = R * (1 - 0.35 * s / L), cy = gy + rr * 0.8;
        for (let x = Math.floor(px - rr - 1); x <= px + rr + 1; x++) for (let z = Math.floor(pz - rr - 1); z <= pz + rr + 1; z++) for (let y = Math.floor(cy - rr - 1); y <= cy + rr + 1; y++) {
          const dperp = Math.hypot((x - px) - ex * ((x - px) * ex + (z - pz) * ez), (z - pz) - ez * ((x - px) * ex + (z - pz) * ez), y - cy);
          if (dperp > rr) continue;
          if (hollow && dperp < rr - 1.1 && s > 1 && s < L - 1) { cv.set(x, y, z, 0); continue; }
          cv.set(x, y, z, y > cy + rr * 0.6 && hash3(x, y, z, 9) < 0.35 ? B.moss_block : log);
          if (y > cy + rr - 1 && hash3(x, y, z, 10) < 0.06) cv.add(x, y + 1, z, B.brown_mushroom);
        }
      }
      // torn root plate standing up at the base
      const gy0 = g.col(f.x, f.z).h, RP = R + 2.5 + r() * 2;
      for (let o = -RP; o <= RP; o++) for (let k = 0; k <= RP * 2; k++) {
        const x = Math.round(f.x - ex * 1 + -ez * o), z = Math.round(f.z - ez * 1 + ex * o), y = gy0 + k - 1;
        if (Math.hypot(o, k - RP) > RP + (hash3(x, y, z, 11) - 0.5) * 1.5) continue;
        cv.set(x, y, z, hash3(x, y, z, 12) < 0.55 ? B.dirt : hash3(x, y, z, 13) < 0.5 ? log : B.gravel);
      }
    } },
  { name: 'geode', cell: 400, p: 0.35, r: 12, under: true,   // buried, classic frequency (smooth basalt, calcite, crystal)
    fits: (c) => c.h > 50 && c.water < 0,
    build(cv, f, g) {
      // 8-20 across, crystal-lined hollow; buried (a scene may crack one open at the surface)
      const r = rngOf(f.id, g.seed), R = 4 + r() * 6, open = f.open === true && r() < 2;   // buried unless a scene opens it
      const cy = open ? f.y - Math.round(R * 0.35) : 14 + Math.floor(r() * Math.max(1, Math.min(70, f.y - 30)));
      for (let x = Math.floor(f.x - R - 1); x <= f.x + R + 1; x++) for (let z = Math.floor(f.z - R - 1); z <= f.z + R + 1; z++) {
        if (!cv.in(x, z)) continue;
        const top = g.col(x, z).h;
        for (let y = Math.floor(cy - R - 1); y <= cy + R + 1; y++) {
          const d = Math.hypot(x - f.x, (y - cy) * 1.1, z - f.z) + (hash3(x, y, z, 14) - 0.5) * 0.8;
          if (d > R) continue;
          if (open && y > top - 1 && d > R - 2.2) { cv.set(x, y, z, 0); continue; }          // cracked shell at the surface
          let b = d > R - 1 ? (B.smooth_basalt ?? B.polished_duskstone) : d > R - 2 ? (B.calcite ?? B.cloudstone) : d > R - 3.2 ? B.cave_crystal : 0;
          if (b === 0 && d > R - 4.2 && hash3(x, y, z, 15) < 0.35) b = B.crystal_cluster;   // clusters all over the inner wall
          if (b === 0 && y > top) continue;
          cv.set(x, y, z, b);
        }
      }
    } },
  { name: 'crystal_outcrop', cell: 900, p: 0, r: 14,   // only where a crystal network breaches
    fits: (c, g) => land(c, g, 4) && (c.mtn > 0.3 || g.biomes[c.biome].magic || ['stony_peaks', 'snowy_peaks'].includes(g.biomes[c.biome].name)),
    build(cv, f, g) {
      // a big glowing cluster: many prisms from one root, the middle ones tallest
      const r = rngOf(f.id, g.seed), n = 7 + (r() * 9 | 0);
      ellipsoid(cv, f.x, f.y, f.z, 4.5, 2.5, 4.5, B.cave_crystal, 0.4, f.id);
      for (let k = 0; k < n; k++) {
        const a = r() * 6.283, off = r() * 5, bx = f.x + Math.cos(a) * off, bz = f.z + Math.sin(a) * off, gy = g.col(Math.round(bx), Math.round(bz)).h - 1;
        const L = (18 - off * 2) * (0.5 + r() * 0.5) + 5, tilt = 0.15 + off * 0.08, tx = Math.cos(a) * tilt, tz = Math.sin(a) * tilt, R0 = 1.2 + r() * 1.6;
        for (let s = 0; s <= L; s += 0.5) {
          const px = bx + tx * s, pz = bz + tz * s, py = gy + s, rr = R0 * (1 - 0.75 * Math.pow(s / L, 1.5)) + 0.35;
          for (let x = Math.floor(px - rr); x <= px + rr; x++) for (let z = Math.floor(pz - rr); z <= pz + rr; z++) if (Math.abs(x - px) + Math.abs(z - pz) <= rr + 0.3) cv.set(x, Math.round(py), z, B.cave_crystal);
        }
        cv.add(Math.round(bx + tx * L), Math.round(gy + L + 1), Math.round(bz + tz * L), B.crystal_cluster);
      }
      for (let k = 0; k < 20; k++) { const x = Math.round(f.x + (r() - 0.5) * 22), z = Math.round(f.z + (r() - 0.5) * 22); if (cv.in(x, z)) cv.add(x, g.col(x, z).h + 1, z, B.crystal_cluster); }
    } },
  { name: 'standing_stones', cell: 1400, p: 0, r: 16,   // only as the sealed entrance of a crystal network
    fits: (c, g) => land(c, g, 1) && ['plains', 'meadow', 'pine_taiga', 'snowy_tundra', 'blighted_woods', 'ash_field', 'birch_forest', 'riparian_forest'].includes(g.biomes[c.biome].name),
    build(cv, f, g) {
      // a circle 9-25 across of 4-8 high stones, some joined by lintels, a central altar, worn paths
      const r = rngOf(f.id, g.seed), R = 6 + r() * 6.5, n = Math.max(7, Math.round(R * 0.9 + r() * 3)), y0 = f.y;
      const mat = (x, y, z) => { const h = hash3(x, y, z, 23); return h < 0.3 ? B.mossy_stone_bricks : h < 0.5 ? B.cracked_stone_bricks : h < 0.6 ? B.mossy_cobblestone : B.stone; };
      // worn ground: ring path + a path out
      for (let x = Math.floor(f.x - R - 2); x <= f.x + R + 2; x++) for (let z = Math.floor(f.z - R - 2); z <= f.z + R + 2; z++) {
        if (!cv.in(x, z)) continue;
        const d = Math.hypot(x - f.x, z - f.z), top = g.col(x, z).h;
        if ((Math.abs(d - (R - 1.6)) < 0.9 || (Math.abs(z - f.z) < 1 && x > f.x)) && hash3(x, 1, z, 24) < 0.75) cv.set(x, top, z, hash3(x, 2, z, 25) < 0.3 ? B.gravel : B.trodden_path);
      }
      const tops = [];
      for (let k = 0; k < n; k++) {
        const a = k / n * 6.283 + (r() - 0.5) * 0.15, sx = Math.round(f.x + Math.cos(a) * R), sz = Math.round(f.z + Math.sin(a) * R), gy = g.col(sx, sz).h;
        const H = 4 + (r() * 5 | 0), fallen = r() < 0.18, tx = Math.abs(Math.sin(a)) > 0.7 ? 1 : 0, tz = 1 - tx;
        if (fallen) { const da = a + Math.PI / 2; for (let s = 0; s < H; s++) for (let w = 0; w < 2; w++) { const x = Math.round(sx + Math.cos(da) * s) + tx * w, z = Math.round(sz + Math.sin(da) * s) + tz * w; cv.set(x, g.col(x, z).h + 1, z, mat(x, s, z)); } tops.push(null); continue; }
        for (let y = gy - 1; y <= gy + H; y++) for (let w = 0; w < 2; w++) cv.set(sx + tx * w, y, sz + tz * w, mat(sx, y, sz));
        tops.push({ x: sx, z: sz, y: gy + H, tx, tz });
      }
      // lintels on some neighbouring pairs of equal height
      for (let k = 0; k < tops.length; k++) {
        const a = tops[k], b = tops[(k + 1) % tops.length];
        if (!a || !b || r() > 0.45 || Math.abs(a.y - b.y) > 1) continue;
        const y = Math.max(a.y, b.y) + 1, L = Math.hypot(b.x - a.x, b.z - a.z);
        for (let s = 0; s <= L + 1; s += 0.5) { const x = Math.round(a.x + (b.x - a.x) * s / L), z = Math.round(a.z + (b.z - a.z) * s / L); cv.set(x, y, z, mat(x, y, z)); }
      }
      if (f.sealed) {
        // the circle stands over the Keepers' shaft: a seal plate with a worn lens socket, steps worn around it
        for (let dx = -3; dx <= 3; dx++) for (let dz = -3; dz <= 3; dz++) { const dd = Math.hypot(dx, dz); if (dd > 3.4) continue; const x = f.x + dx, z = f.z + dz, top = g.col(x, z).h; for (let y = y0; y <= top + 2; y++) cv.set(x, y, z, 0); cv.set(x, y0, z, dd < 2.6 ? B.vault_seal : B.stone_bricks); }
        cv.set(f.x, y0, f.z, B.cave_crystal);
      } else for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 0; dz++) { cv.set(f.x + dx, y0 + 1, f.z + dz, B.stone_bricks); cv.set(f.x + dx, y0 + 2, f.z + dz, B.stone_slab); }
    } },
  { name: 'sinkhole', cell: 800, p: 0, r: 22,   // only as a collapsed hall (scene)
    fits: (c, g) => land(c, g, 2) && c.h > SEA + 18 && ['rainforest', 'savanna', 'plains', 'forest', 'oasis', 'meadow', 'blighted_woods', 'dark_forest'].includes(g.biomes[c.biome].name),
    build(cv, f, g) {
      const r = rngOf(f.id, g.seed), R = 4 + r() * 5, D = 14 + r() * 14, warm = g.col(f.x, f.z).T > 0.2;
      for (let x = Math.floor(f.x - R * 1.5); x <= f.x + R * 1.5; x++) for (let z = Math.floor(f.z - R * 1.5); z <= f.z + R * 1.5; z++) {
        if (!cv.in(x, z)) continue;
        const top = g.col(x, z).h, d0 = Math.hypot(x - f.x, z - f.z) + (hash3(x, 0, z, 16) - 0.5) * 1.6;
        for (let y = top; y >= f.y - D; y--) {
          const dep = (f.y - y) / D, rad = R * (0.85 + 0.45 * Math.sin(Math.min(1, dep) * Math.PI));   // bell: the rim overhangs
          if (d0 > rad || dep < -0.1) continue;
          cv.set(x, y, z, warm && dep > 0.72 ? B.water : 0);
        }
        if (d0 > R * 0.85 - 1 && d0 < R * 0.85 + 0.6 && hash3(x, 1, z, 17) < 0.4) for (let k = 1; k < 6 + (hash3(x, 2, z, 18) * 8 | 0); k++) cv.add(x, top - k, z, B.hanging_vines);
      }
      if (f.hall) {
        // the sinkhole is the fallen roof of a buried hall: pillars, rubble, an inner door
        const hy = Math.round(f.y - D - 6), HX = 14 + Math.round(r() * 6), HZ = 9 + Math.round(r() * 4), ha = r() < 0.5;
        for (let u = -HX; u <= HX; u++) for (let v = -HZ; v <= HZ; v++) {
          const x = f.x + (ha ? u : v), z = f.z + (ha ? v : u), e = Math.abs(u) === HX || Math.abs(v) === HZ;
          if (!cv.in(x, z)) continue;
          for (let y = hy - 1; y <= hy + 9; y++) {
            const roof = y === hy + 9 || (y > hy + 6 && Math.abs(v) > HZ - 3);
            let b = (y === hy - 1) ? (hash3(x, y, z, 33) < 0.3 ? B.mossy_lumen_bricks : B.lumen_bricks) : e || roof ? (hash3(x, y, z, 34) < 0.35 ? B.cracked_lumen_bricks : B.lumen_bricks) : 0;
            if (!e && !roof && y < hy + 7 && Math.abs(u) % 5 === 0 && Math.abs(v) === HZ - 3) b = hash3(x, 1, z, 35) < 0.25 && y > hy + 2 ? 0 : B.lumen_pillar;
            if (Math.hypot(x - f.x, z - f.z) < R * 0.9 && y > hy + 4) b = (b && hash3(x, y, z, 36) < 0.5) ? b : 0;   // where the roof fell in
            cv.set(x, y, z, b);
          }
          if (!e && hash3(x, 2, z, 37) < 0.08) cv.set(x, hy, z, hash3(x, 3, z, 38) < 0.5 ? B.cracked_lumen_bricks : B.gravel);
        }
        const dx = ha ? HX - 1 : 0, dz = ha ? 0 : HX - 1;
        cv.set(f.x + dx, hy, f.z + dz, B.chest); cv.set(f.x - dx, hy, f.z - dz, B.lore_tablet);
        for (let y = hy; y <= hy + 2; y++) cv.set(f.x + (ha ? HX : 0), y, f.z + (ha ? 0 : HX), B.vault_seal);
        // a ladder of roots down from the rim
        for (let y = hy; y <= f.y; y++) cv.add(Math.round(f.x + R * 0.8), y, f.z, B.hanging_vines);
      }
    } },
  { name: 'mushroom_rock', cell: 1100, p: 0.15, r: 8,
    fits: (c, g) => land(c, g, 2) && isDry(g.biomes[c.biome].name),
    build(cv, f, g) {
      const r = rngOf(f.id, g.seed), c = g.col(f.x, f.z), pr = 1.2 + r() * 1.2, H = 5 + r() * 5, cr = 3.8 + r() * 3, ct = 1.8 + r() * 1.4, lean = (r() - 0.5) * 0.25;
      for (let y = f.y - 1; y <= f.y + H; y++) { const k = (y - f.y) / H, cx = f.x + lean * (y - f.y), rr = pr * (1.3 - 0.5 * Math.sin(k * Math.PI)); for (let x = Math.floor(cx - rr - 1); x <= cx + rr + 1; x++) for (let z = Math.floor(f.z - rr - 1); z <= f.z + rr + 1; z++) if (Math.hypot(x - cx, z - f.z) <= rr) cv.set(x, y, z, rockOf(c, g, x, y, z)); }
      ellipsoid(cv, f.x + lean * H, f.y + H + ct * 0.6, f.z, cr, ct, cr * (0.8 + r() * 0.4), (x, y, z) => rockOf(c, g, x, y, z), 0.35, f.id);
    } },
  { name: 'lava_tube', cell: 900, p: 0.45, r: 40, under: true,
    fits: (c) => c.h > 70,
    build(cv, f, g) {
      const r = rngOf(f.id, g.seed), pts = [[f.x, 22 + r() * 25, f.z]];
      for (let k = 0; k < 6; k++) { const p = pts[pts.length - 1], a = r() * 6.283; pts.push([p[0] + Math.cos(a) * 12, Math.max(12, p[1] + (r() - 0.5) * 6), p[2] + Math.sin(a) * 12]); }
      const R = 2 + r() * 1.2;
      for (let k = 0; k < pts.length - 1; k++) for (let s = 0; s <= 1; s += 0.08) {
        const px = pts[k][0] + (pts[k + 1][0] - pts[k][0]) * s, py = pts[k][1] + (pts[k + 1][1] - pts[k][1]) * s, pz = pts[k][2] + (pts[k + 1][2] - pts[k][2]) * s;
        if (!cv.touches(px - 4, pz - 4, px + 4, pz + 4)) continue;
        for (let x = Math.floor(px - R - 1); x <= px + R + 1; x++) for (let z = Math.floor(pz - R - 1); z <= pz + R + 1; z++) for (let y = Math.floor(py - R - 1); y <= py + R + 1; y++) {
          const d = Math.hypot(x - px, (y - py) * 1.3, z - pz);
          if (d > R + 1 || y > g.col(x, z).h - 6) continue;
          if (d <= R) cv.set(x, y, z, y < py - R + 1.2 ? B.lava : 0);
          else { const o = cv.get(x, y, z); if (o > 0 && o !== B.lava && o !== B.water) cv.set(x, y, z, hash3(x, y, z, 19) < 0.3 ? B.magma_rock : B.abyssal_basalt ?? B.duskstone); }
        }
      }
    } },
  { name: 'ice_cave', cell: 900, p: 0, r: 48,   // only as a frozen crypt (scene)
    fits: (c, g) => land(c, g, 4) && ['snowy_tundra', 'snowy_peaks', 'pine_taiga'].includes(g.biomes[c.biome].name) && c.h > SEA + 20,
    build(cv, f, g) {
      // a blue-ice mouth arching out of the ground, then a winding ice tunnel down with ice ribs
      const r = rngOf(f.id, g.seed); let a = r() * 6.283;
      const R = 3 + r() * 1.8, ribs = 3 + (r() * 3 | 0);
      // entrance arch above ground
      const ex = f.x - Math.cos(a) * 3, ez = f.z - Math.sin(a) * 3;
      for (let k = 0; k < ribs; k++) {
        const cx = ex - Math.cos(a) * k * 2.5, cz = ez - Math.sin(a) * k * 2.5, gy = g.col(Math.round(cx), Math.round(cz)).h, RR = R + 1.6 - k * 0.3;
        for (let t = 0; t <= Math.PI; t += 0.08) for (let th = 0; th < 1.6; th += 0.8) {
          const x = Math.round(cx + Math.cos(a + Math.PI / 2) * Math.cos(t) * (RR + th)), z = Math.round(cz + Math.sin(a + Math.PI / 2) * Math.cos(t) * (RR + th)), y = Math.round(gy + Math.sin(t) * (RR + th) * 1.1);
          cv.set(x, y, z, th === 0 ? B.packed_ice : B.ice);
        }
      }
      let p = [f.x, f.y - 1, f.z];
      for (let k = 0; k < 48; k++) {
        a += (r() - 0.5) * 0.5; p = [p[0] + Math.cos(a) * 0.9, p[1] - 0.3 - r() * 0.25, p[2] + Math.sin(a) * 0.9];
        if (!cv.touches(p[0] - 6, p[2] - 6, p[0] + 6, p[2] + 6)) continue;
        const rib = k % 6 === 0;
        for (let x = Math.floor(p[0] - R - 2); x <= p[0] + R + 2; x++) for (let z = Math.floor(p[2] - R - 2); z <= p[2] + R + 2; z++) for (let y = Math.floor(p[1] - R - 2); y <= p[1] + R + 2; y++) {
          const d = Math.hypot(x - p[0], (y - p[1]) * 0.9, z - p[2]);
          if (d <= R - (rib ? 0.8 : 0)) cv.set(x, y, z, y < p[1] - R + 1.2 ? B.snow_block : 0);
          else if (d <= R + 1.3) { const o = cv.get(x, y, z); if (o > 0 && o !== B.water) cv.set(x, y, z, hash3(x, y, z, 20) < 0.6 ? B.packed_ice : B.ice); }
          else if (rib && d <= R + 0.2) cv.set(x, y, z, B.packed_ice);
        }
      }
      // the frozen crypt at the bottom: the dead of a winter battle laid in ice niches
      const [qx, qy, qz] = p.map(Math.round);
      for (let x = qx - 6; x <= qx + 6; x++) for (let z = qz - 5; z <= qz + 5; z++) for (let y = qy - 2; y <= qy + 4; y++) {
        const e = Math.abs(x - qx) === 6 || Math.abs(z - qz) === 5 || y === qy - 2 || y === qy + 4;
        cv.set(x, y, z, e ? (hash3(x, y, z, 31) < 0.5 ? B.packed_ice : B.ice) : 0);
        if (!e && y === qy - 1 && (Math.abs(z - qz) === 4) && x % 2 === 0) { cv.set(x, y, z, B.ancient_bone_block); cv.set(x, y + 1, z, B.packed_ice); }
      }
      cv.set(qx + 4, qy - 1, qz, B.chest); cv.set(qx - 4, qy - 1, qz, B.lore_tablet); cv.set(qx, qy + 3, qz, B.old_lantern);
    } },
  { name: 'waterfall', cell: 520, p: 0.7, r: 6,
    fits: (c, g) => c.water < 0 && c.h > SEA + 12 && (c.mtn > 0.2 || c.rockN > 0.3 || c.canyon < 4) && g._slope(c.x, c.z, c.h) >= 5,
    tries: 10,
    build(cv, f, g) {
      // water spills from the cliff top down the face into a small plunge pool
      let lo = null;
      for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const c = g.col(f.x + dx, f.z + dz); if (!lo || c.h < lo.h) lo = { x: f.x + dx, z: f.z + dz, h: c.h }; }
      if (!lo || lo.h > f.y - 4) return;
      cv.set(f.x, f.y, f.z, B.water);
      for (let y = f.y; y > lo.h; y--) cv.add(lo.x, y, lo.z, B.water);
      for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) { const x = lo.x + a, z = lo.z + b, h = g.col(x, z).h; if (Math.abs(h - lo.h) <= 2) { cv.set(x, lo.h, z, B.water); cv.set(x, lo.h - 1, z, B.water); cv.set(x, lo.h - 2, z, B.gravel); } }
    } },
  { name: 'giant_roots', cell: 1300, p: 0, r: 34,   // only as the felled wood (scene)
    fits: (c, g) => land(c, g, 2) && FOREST.has(g.biomes[c.biome].name),
    build(cv, f, g) {
      // the broken trunk of something enormous (12-30 high, hollow, jagged) with roots arching out
      // in loops high enough to walk under before they dive back into the ground
      const r = rngOf(f.id, g.seed), bn = g.biomes[g.col(f.x, f.z).biome].name, log = logOf(bn), SR = 3 + r() * 2.5, SH = 12 + r() * 18;
      for (let x = Math.floor(f.x - SR - 1); x <= f.x + SR + 1; x++) for (let z = Math.floor(f.z - SR - 1); z <= f.z + SR + 1; z++) {
        const d = Math.hypot(x - f.x, z - f.z), gy = g.col(x, z).h;
        if (d > SR) continue;
        const ang = Math.atan2(z - f.z, x - f.x), top = f.y + SH * (0.55 + 0.45 * Math.abs(Math.sin(ang * 2.5 + f.id))) - (hash3(x, 0, z, 21) * 3 | 0);   // jagged break
        for (let y = gy - 3; y <= top; y++) cv.set(x, y, z, d > SR - 1.3 ? (hash3(x, y, z, 22) < 0.15 ? B.moss_block : log) : (y > f.y ? 0 : B.dirt));
        if (d > SR - 1.3 && hash3(x, 1, z, 26) < 0.3) for (let k = 1; k < 5; k++) cv.add(x + Math.sign(x - f.x), top - k, z + Math.sign(z - f.z), B.hanging_vines);
      }
      const n = 4 + (r() * 4 | 0);
      for (let k = 0; k < n; k++) {
        const a = k / n * 6.283 + r() * 0.5, L = 12 + r() * 14, Hr = 4 + r() * 5, R0 = 1.3 + r() * 0.8;
        for (let s = 0; s <= L; s += 0.4) {
          const u = s / L, px = f.x + Math.cos(a) * (SR - 0.5 + s), pz = f.z + Math.sin(a) * (SR - 0.5 + s), gy = g.col(Math.round(px), Math.round(pz)).h;
          const py = gy + Hr * Math.sin(Math.min(1, u * 1.15) * Math.PI) + (1 - u) * 2 - 1, rr = R0 * (1 - 0.5 * u) + 0.4;
          ellipsoid(cv, px, py, pz, rr, rr, rr, log, 0, 0);
        }
      }
      for (let k = 0; k < 8; k++) cv.add(Math.round(f.x + (r() - 0.5) * 5), f.y + 1, Math.round(f.z + (r() - 0.5) * 5), r() < 0.5 ? B.brown_mushroom : B.red_mushroom);
    } },
];
export const BY_TYPE = Object.fromEntries(FEATURE_TYPES.map((t, i) => [t.name, Object.assign(t, { ti: i })]));

// ---------- placement ----------
function site(gen, t, gx, gz) {
  const m = gen._featCache || (gen._featCache = new Map());
  const k = t.ti + ':' + gx + ':' + gz;
  let s = m.get(k);
  if (s !== undefined) return s;
  s = null;
  const seed = gen.seed + 9000 + t.ti * 131;
  if (hash3(gx, 1, gz, seed) < t.p) {
    const tries = t.tries || 3, mg = t.r + 4;
    for (let a = 0; a < tries && !s; a++) {
      const x = Math.floor(gx * t.cell + mg + hash3(gx, 2 + a, gz, seed) * (t.cell - 2 * mg)), z = Math.floor(gz * t.cell + mg + hash3(gx, 20 + a, gz, seed) * (t.cell - 2 * mg));
      const c = gen.col(x, z);
      if (t.fits(c, gen)) s = { type: t.name, x, z, y: c.h, r: t.r, id: (hash3(gx, 50, gz, seed) * 2147483647) | 0 };
    }
  }
  if (m.size > 40000) m.clear();
  m.set(k, s);
  return s;
}
export function featuresNear(gen, x0, z0, x1, z1, pad = 0) {
  const out = [];
  for (const t of FEATURE_TYPES) {
    const P = t.r + 2 + pad;
    for (let gx = Math.floor((x0 - P) / t.cell); gx <= Math.floor((x1 + P) / t.cell); gx++) for (let gz = Math.floor((z0 - P) / t.cell); gz <= Math.floor((z1 + P) / t.cell); gz++) {
      const s = site(gen, t, gx, gz);
      if (s && s.x + s.r + pad >= x0 && s.x - s.r - pad <= x1 && s.z + s.r + pad >= z0 && s.z - s.r - pad <= z1) out.push(s);
    }
  }
  return out;
}
export function placeFeatures(gen, d, cx, cz, H) {
  const cv = new Canvas(d, cx * 16, cz * 16, H);
  for (const f of featuresNear(gen, cx * 16, cz * 16, cx * 16 + 15, cz * 16 + 15)) {
    try { BY_TYPE[f.type].build(cv, f, gen); } catch (e) { /* a feature must never break a chunk */ }
  }
}
void sstep;
