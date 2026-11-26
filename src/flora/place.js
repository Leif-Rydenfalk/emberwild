// Column planting: trees on two jittered anchor grids (3x3 normal, 11x11 giants), each anchor
// decided by world position + seed only, so any column (any chunk, any worker) reproduces exactly
// the same trees. Built tree models are cached per anchor; a column only copies its own slice.
import { BLOCKS } from '../blocks.js';
import { hash3, seedFromString } from '../noise.js';
import { PROFILES, biomeKind, speciesFor, familySize } from './species.js';
import { buildModel, compileModel, colKey, EXTENT } from './grow.js';
import { FLOWERS, PLANTS } from './plants.js';
import { FAMILY, FAMILIES } from './materials.js';
import { FLORA_PAINTERS } from './paint.js';
import { mulberry } from '../noise.js';

const CELL = 3, GCELL = 11, SEA_DEFAULT = 120;

// ---- cheap value noise (bilinear on a hashed lattice), [0,1)
function vnoise(x, z, s) {
  const xi = Math.floor(x), zi = Math.floor(z), fx = x - xi, fz = z - zi;
  const u = fx * fx * (3 - 2 * fx), v = fz * fz * (3 - 2 * fz);
  const a = hash3(xi, 0, zi, s), b = hash3(xi + 1, 0, zi, s), c = hash3(xi, 0, zi + 1, s), d = hash3(xi + 1, 0, zi + 1, s);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

// ---- surface classes
const surfCache = new Map();
function surfClass(id) {
  if (id === undefined || id === null) return 'fertile';
  let c = surfCache.get(id);
  if (c) return c;
  const n = (BLOCKS[id] && BLOCKS[id].name) || '';
  c = /snow/.test(n) ? 'snowy' : /grass|dirt|moss|podzol|mud|loam|soil|turf|meadow|humus|peat/.test(n) ? 'fertile' : /sand|red_sand|dune/.test(n) ? 'sandy' : 'barren';
  surfCache.set(id, c);
  return c;
}

// ---- neighbour sampling: ctx.sample(wx, wz) (preferred) or ctx.column; fallback = this column
function sampleAt(ctx, wx, wz) {
  const f = ctx.sample || ctx.column;
  if (f && (wx !== ctx.wx || wz !== ctx.wz)) {
    const o = f(wx, wz);
    if (o) return { y: o.surfaceY ?? o.h ?? ctx.surfaceY, biome: o.biome ?? ctx.biome, climate: o.climate || { temp: o.temp ?? 0, humid: o.humid ?? 0, magic: o.magic ?? 0 }, block: o.surfaceBlock, water: o.water ?? o.waterY ?? -1 };
  }
  return { y: ctx.surfaceY, biome: ctx.biome, climate: ctx.climate || {}, block: ctx.surfaceBlock, water: ctx.water ?? -1 };
}

// ---- per (seed, dim) anchor caches
const worlds = new Map();
function world(seed, dim) {
  const k = seed + '|' + dim;
  let w = worlds.get(k);
  if (!w) { w = { s: seedFromString(String(seed)), normal: new Map(), giant: new Map(), n: 0 }; worlds.set(k, w); if (worlds.size > 6) worlds.delete(worlds.keys().next().value); }
  if (w.n > 30000) { w.normal.clear(); w.giant.clear(); w.n = 0; }
  return w;
}
const ck = (cx, cz) => (cx + 1048576) * 2097152 + (cz + 1048576);

function profileOf(kind, climate) {
  const P = PROFILES[kind] || PROFILES.default;
  return P;
}
// magic overlay: strong magic in any forested kind turns it into magical forest
function effectiveKind(biome, climate) {
  const k = biomeKind(biome);
  const m = climate && climate.magic || 0;
  if (m > 0.78 && (k === 'forest' || k === 'dark' || k === 'birch' || k === 'rainforest' || k === 'meadow' || k === 'taiga' || k === 'swamp')) return 'magical';
  return k;
}
const KIND_BIOME = { magical: 'magical_forest' };

function treeAnchor(ctx, W, cx, cz, giant) {
  const map = giant ? W.giant : W.normal, key = ck(cx, cz);
  let a = map.get(key);
  if (a !== undefined) return a;
  a = null;
  const C = giant ? GCELL : CELL, s = W.s + (giant ? 7919 : 0);
  const h = hash3(cx, 11, cz, s);
  if (h < 0.93) {
    const ax = cx * C + Math.floor(hash3(cx, 12, cz, s) * C), az = cz * C + Math.floor(hash3(cx, 13, cz, s) * C);
    const smp = sampleAt(ctx, ax, az);
    const kind = effectiveKind(smp.biome, smp.climate), P = profileOf(kind);
    const glade = vnoise(ax / 42, az / 42, W.s + 3);
    const dens = giant ? P.giant * (glade > P.glade ? 0.3 : 1) : P.density * (glade < P.glade ? 1 : 0.12 + (1 - glade) * 0.4);
    const sc = surfClass(smp.block);
    const ok = (sc === 'fertile' || sc === 'snowy' || (P.sand && sc === 'sandy')) && !(smp.water > smp.y);
    if (h < dens && ok) {
      let blocked = false;
      if (!giant) {   // keep normal trees out of giant trunks
        const gx = Math.floor(ax / GCELL), gz = Math.floor(az / GCELL);
        for (let dz = -1; dz <= 1 && !blocked; dz++) for (let dx = -1; dx <= 1 && !blocked; dx++) {
          const g = treeAnchor(ctx, W, gx + dx, gz + dz, true);
          if (g && Math.abs(g.ax - ax) <= 3 && Math.abs(g.az - az) <= 3) blocked = true;
        }
      }
      if (!blocked) {
        const biomeName = KIND_BIOME[kind] || smp.biome;
        const n = familySize(ctx.seed, biomeName);
        if (n) {
          const grove = vnoise(ax / 23, az / 23, W.s + 5), rv = hash3(ax, 14, az, W.s);
          const variant = giant ? Math.floor(rv * Math.min(3, n)) : rv < 0.72 ? Math.floor(grove * n) % n : Math.floor(rv * 997) % n;
          const S = speciesFor(ctx.seed, biomeName, smp.climate, variant, giant);
          if (S) {
            const model = buildModel(S, mulberry((hash3(ax, 15, az, W.s) * 4294967296) | 0));
            a = { ax, az, ay: smp.y + 1, cols: compileModel(model), species: S };
          }
        }
      }
    }
  }
  map.set(key, a); W.n++;
  return a;
}

function writeTrees(ctx, W) {
  const { wx, wz, lx, lz } = ctx;
  for (let layer = 0; layer < 2; layer++) {
    const giant = layer === 0, C = giant ? GCELL : CELL;
    const cx0 = Math.floor((wx - EXTENT) / C), cx1 = Math.floor((wx + EXTENT) / C);
    const cz0 = Math.floor((wz - EXTENT) / C), cz1 = Math.floor((wz + EXTENT) / C);
    for (let cz = cz0; cz <= cz1; cz++) for (let cx = cx0; cx <= cx1; cx++) {
      const a = treeAnchor(ctx, W, cx, cz, giant);
      if (!a) continue;
      const dx = wx - a.ax, dz = wz - a.az;
      if (dx < -EXTENT || dx > EXTENT || dz < -EXTENT || dz > EXTENT) continue;
      const col = a.cols.get(colKey(dx, dz));
      if (!col) continue;
      for (let i = 0; i < col.length; i += 3) {
        const y = a.ay + col[i], id = col[i + 1];
        if (col[i + 2]) ctx.set(lx, y, lz, id, true);
        else { const o = ctx.get(lx, y, lz); if (o === 0 || (o > 0 && BLOCKS[o] && BLOCKS[o].replaceable && !BLOCKS[o].liquid)) ctx.set(lx, y, lz, id, false); }
      }
    }
  }
}

// ---- flower pools per (kind, climate bucket, seed)
const pools = new Map();
function flowerPool(seed, kind, climate) {
  const tb = Math.round((climate.temp || 0) * 3), hb = Math.round((climate.humid || 0) * 2), magic = kind === 'magical' || (climate.magic || 0) > 0.6;
  const key = `${seed}|${kind}|${tb}|${hb}|${magic}`;
  let p = pools.get(key);
  if (p) return p;
  const t = tb / 3, h = hb / 2;
  const scored = FLOWERS.filter(f => !f.magic || magic).map(f => [Math.abs(f.temp - t) + Math.abs(f.humid - h) * 0.5 + (f.magic ? -1 : 0) + mulberry(seedFromString(key + f.name))() * 0.6, f]);
  scored.sort((a, b) => a[0] - b[0]);
  p = scored.slice(0, kind === 'meadow' || magic ? 14 : 8).map(e => e[1]);
  pools.set(key, p);
  return p;
}
function tuftFor(kind, climate, r, sc) {
  const pal = sc === 'snowy' || (climate.temp || 0) < -0.45 ? 'frost' : kind === 'savanna' || kind === 'badlands' || (climate.humid || 0) < -0.35 ? 'dry' : kind === 'meadow' || kind === 'plains' ? (r < 0.5 ? 'meadow' : 'lush') : 'lush';
  const hh = r < 0.45 ? 'short' : r < 0.8 ? 'mid' : 'tall';
  return PLANTS[`tuft_${pal}_${hh}`];
}

function placeGround(ctx, W, kind, P) {
  const { wx, wz, lx, lz, surfaceY } = ctx;
  const climate = ctx.climate || {}, g = P.ground || {}, s = W.s;
  let y = surfaceY + 1;
  let above = ctx.get(lx, y, lz);
  const water = BLOCKS[above] && BLOCKS[above].liquid;
  const r = hash3(wx, 77, wz, s), r2 = hash3(wx, 78, wz, s), r3 = hash3(wx, 79, wz, s);
  if (water) {
    if (!g.lily || r > g.lily) return;
    let top = y, k = 0;
    while (k < 3 && BLOCKS[ctx.get(lx, top, lz)]?.liquid) { top++; k++; }
    if (k < 3 && ctx.get(lx, top, lz) === 0) ctx.set(lx, top, lz, PLANTS.lily_pad, false);
    return;
  }
  if (above !== 0) return;
  const sc = surfClass(ctx.surfaceBlock);
  const sea = ctx.sea ?? SEA_DEFAULT;
  const put = id => ctx.set(lx, y, lz, id, false);
  const put2 = (b, t) => { if (ctx.get(lx, y + 1, lz) === 0) { ctx.set(lx, y, lz, b, false); ctx.set(lx, y + 1, lz, t, false); } else put(b); };
  if (g.reeds && surfaceY <= sea + 1 && (sc === 'fertile' || sc === 'sandy') && r < g.reeds) { if (r2 < 0.5) put2(PLANTS.cattail, PLANTS.cattail_top); else put(PLANTS.rush); return; }
  if (sc === 'sandy' || sc === 'barren') {
    if (g.desert && r < g.desert) put(r2 < 0.55 ? PLANTS.dead_bush : r2 < 0.85 ? PLANTS.desert_sage : PLANTS.prickly_pear);
    else if (sc === 'barren' && g.grass && r < g.grass * 0.2) put(tuftFor(kind, climate, r2, sc));
    return;
  }
  if (sc === 'snowy') {
    if (g.lichen && r < g.lichen) put(PLANTS.frost_lichen);
    else if (r < (g.grass || 0) * 0.3) put(PLANTS.tuft_frost_short);
    else if (g.flowers && r3 < g.flowers) { const pool = flowerPool(ctx.seed, kind, climate); const f = pool[Math.floor(r2 * pool.length)]; if (f && !f.tall) put(f.id); }
    return;
  }
  // fertile ground: magical glow flora first
  const magic = kind === 'magical' || (climate.magic || 0) > 0.6;
  if (magic && r3 < (g.glow || 0.03)) {
    const k = Math.floor(r2 * 5);
    put([PLANTS.glowfern, PLANTS.crystal_sprout, PLANTS.glow_moss, PLANTS.glowshroom, PLANTS.violet_glowcap][k]);
    return;
  }
  // flower patches: meadows of one colour + mixed fields
  const pool = (g.flowers || g.patch) ? flowerPool(ctx.seed, kind, climate) : null;
  if (pool && pool.length) {
    const pn = vnoise(wx / 9, wz / 9, s + 21);
    const inPatch = g.patch && pn > 1 - g.patch;
    let f = null;
    if (inPatch && r < g.patchDens * Math.min(1, (pn - (1 - g.patch)) / 0.08)) {
      const mixed = g.mixed && vnoise(wx / 47, wz / 47, s + 23) < g.mixed;
      const pick = mixed ? r2 : vnoise(wx / 31, wz / 31, s + 22);
      f = pool[Math.floor(pick * pool.length * 0.9999)];
    } else if (g.flowers && r < g.flowers) f = pool[Math.floor(r2 * pool.length)];
    if (f) { if (f.tall) { if (r3 < 0.6) put2(f.id, f.top); else put(pool.find(q => !q.tall)?.id ?? f.id); } else put(f.id); return; }
  }
  let acc = 0;
  const roll = (p) => { acc += p || 0; return r < acc; };
  if (roll(g.mush)) { put(magic && r2 < 0.5 ? PLANTS.glowshroom : [PLANTS.spotted_toadstool, PLANTS.tan_cap, PLANTS.ink_cap, PLANTS.chanterelle][Math.floor(r2 * 4)]); return; }
  if (roll(g.moss)) { put(magic ? PLANTS.glow_moss : PLANTS.moss_carpet); return; }
  if (roll(g.fern)) { put(magic && r2 < 0.4 ? PLANTS.glowfern : PLANTS.fern); return; }
  if (roll(g.bracken)) { put(PLANTS.bracken); return; }
  if (roll(g.bush)) { put(r2 < 0.5 ? PLANTS.berry_bush : r2 < 0.8 ? PLANTS.blossom_shrub : PLANTS.dry_shrub); return; }
  if (roll(g.leafBush)) { const fam = FAMILY.linden || FAMILIES[0]; put(fam.leaves); return; }
  if (roll(g.tall)) { const p = g.tallPal === 'golden' ? 'golden' : 'lush'; put2(PLANTS['tallgrass_' + p], PLANTS[`tallgrass_${p}_top`]); return; }
  if (roll(g.grass)) put(tuftFor(kind, climate, r2, sc));
}

export function plantColumn(ctx) {
  if (ctx.dim !== undefined && ctx.dim !== 0 && ctx.dim !== 'overworld') return;
  const kind = effectiveKind(ctx.biome, ctx.climate);
  const P = profileOf(kind);
  const W = world(ctx.seed, ctx.dim ?? 0);
  writeTrees(ctx, W);
  placeGround(ctx, W, kind, P);
}

// ---- LOD canopy tint
const avgCache = new Map();
const VANILLA = { oak: [0.25, 0.68, 0.16], birch: [0.5, 0.81, 0.29], pine: [0.18, 0.48, 0.29] };
function leafColour(name) {
  let c = avgCache.get(name);
  if (c) return c;
  if (VANILLA[name]) c = VANILLA[name];
  else if (name.startsWith('cap_')) c = name === 'cap_red' ? [0.78, 0.2, 0.18] : name === 'cap_glow' ? [0.3, 0.85, 0.95] : [0.6, 0.45, 0.3];
  else {
    const p = FLORA_PAINTERS[name + '_leaves'];
    const img = new Uint8ClampedArray(1024);
    let r = 0, g = 0, b = 0, n = 0;
    if (p) { p(img, mulberry(seedFromString(name + '_leaves'))); for (let i = 0; i < 1024; i += 4) if (img[i + 3] > 20) { r += img[i]; g += img[i + 1]; b += img[i + 2]; n++; } }
    c = n ? [r / n / 255, g / n / 255, b / n / 255] : [0.3, 0.6, 0.2];
  }
  avgCache.set(name, c);
  return c;
}
const kindTints = new Map();
export function lodTint(biome, x, z) {
  const kind = biomeKind(biome);
  let t = kindTints.get(kind);
  if (!t) {
    const P = PROFILES[kind] || PROFILES.default, fams = [];
    for (const [w, sh, list] of P.trees) for (const f of list) fams.push([w / list.length, leafColour(f)]);
    t = fams.length ? fams : [[1, [0.45, 0.62, 0.3]]];
    kindTints.set(kind, t);
  }
  if (!t.base) {   // weighted mean canopy colour of the biome's templates
    let W = 0; const m = [0, 0, 0];
    for (const [w, c] of t) { W += w; m[0] += c[0] * w; m[1] += c[1] * w; m[2] += c[2] * w; }
    t.base = m.map(v => v / W); t.W = W;
  }
  if (t.length === 1) return t[0][1].slice();
  // groves: lean toward one family picked (by weight) from low-frequency position noise
  let n = vnoise(x / 48, z / 48, 991) * t.W, b = t[t.length - 1][1];
  for (const [w, c] of t) { n -= w; if (n <= 0) { b = c; break; } }
  const a = t.base, k = 0.35;
  return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
}
