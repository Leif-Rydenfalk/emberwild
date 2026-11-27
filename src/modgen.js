// Mod worldgen: features and structures from mods, applied to every freshly generated section. It runs where
// terrain is generated: every chunk worker (src/worker.js) and the multiplayer server (server-mp/lib/world.js), so
// all of them build the same world from the same seed. A mod adds worldgen with a `worldgen` export:
//
//   export function worldgen(w) {
//     w.feature('glow_moss', { dims: [0], chance: 0.3, place(s) { ... s.set(x, y, z, w.B.glowstone) ... } });
//     w.structure('hearth_shrine', { spacing: 192, chance: 0.4, reach: [6, 10, 6], biomes: ['plains'], build(set, x, y, z, rand) { ... } });
//     w.layer({ name: 'my_sites', tile: 512, build(plan, tx, tz) { return [] } });   // a 2D world-plan layer (src/plan2d)
//   }
//
// A feature sees one section (16^3) at a time and may only write inside it. A structure is anchored on a grid of
// `spacing` blocks (one candidate per cell, kept with probability `chance`), stands on the ground there, and is
// clipped to each section it reaches (reach: its extent from the anchor in x, y, z), so it may cross sections.
// The module must not touch the DOM at its top level: it is imported in workers and in node too.
import { BY_NAME, BLOCKS } from './blocks.js';
import { registerLayer, LAYERS } from './plan2d/index.js';

export const MODGEN = new Map();   // mod key -> { features: [], structures: [], layers: [] }
export const MODGEN_STATS = { applied: 0, errors: 0, lastError: '', ms: 0 };
export const MODGEN_OFF = new Set();   // devtools: feature / structure names switched off
const builds = new Map();          // structure anchor key -> change list (LRU)

function hash(...a) { let h = 0x811c9dc5; for (const v of a) { const s = String(v); for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } h ^= 0x9e37; h = Math.imul(h, 16777619); } return h >>> 0; }
export function rng(seed) { let s = seed >>> 0 || 1; return () => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

// the api a mod's worldgen(w) gets
// getGen: () => the current WorldGen (workers get theirs at world start, after the mods may have loaded)
export function genApi(key, getGen) {
  const entry = { features: [], structures: [], layers: [] };
  MODGEN.set(key, entry);
  const gq = typeof getGen === 'function' ? getGen : () => getGen;
  return {
    B: BY_NAME, BLOCKS, get gen() { return gq(); }, get seed() { return gq()?.seed | 0; },
    id: (n) => BY_NAME[n],
    feature(name, def) { entry.features.push({ dims: [0], chance: 1, ...def, name, mod: key }); },
    structure(name, def) { entry.structures.push({ dims: [0], spacing: 256, chance: 0.25, reach: [8, 16, 8], ...def, name, mod: key }); },
    layer(def) { if (!LAYERS.some(l => l.name === def.name)) { registerLayer(def); entry.layers.push(def.name); } },
    ground: (dim, x, z) => groundY(gq(), dim, x, z),
    biome: (dim, x, z) => { try { return gq().biomeAt(dim, x, z); } catch { return null; } },
    rng,
  };
}
export function groundY(gen, dim, x, z) {
  try { return dim === 0 && gen.col ? Math.floor(gen.col(Math.floor(x), Math.floor(z)).h) : Math.floor(gen.lodSample(dim, x, z).h); } catch { return null; }
}
// import a mod's source and run its worldgen export (also the third argument of Emberwild.mod(meta, init, worldgen))
export async function loadModgen(key, src, getGen, importer) {
  unloadModgen(key);
  if (!src) return false;
  let captured = null;
  const prev = globalThis.Emberwild;
  globalThis.Emberwild = { ...(prev || {}), mod: (meta, init, wg) => { captured = wg || meta?.worldgen || null; } };
  try {
    const mod = await importer(src, key);
    const wg = mod.worldgen || captured;
    if (typeof wg !== 'function') { MODGEN.delete(key); return false; }
    await wg(genApi(key, getGen));
    builds.clear();
    return true;
  } catch (e) { MODGEN.delete(key); MODGEN_STATS.errors++; MODGEN_STATS.lastError = key + ': ' + (e?.message || e); return false; }
  finally { if (prev) globalThis.Emberwild = prev; else delete globalThis.Emberwild; }
}
export function unloadModgen(key) { if (MODGEN.delete(key)) builds.clear(); }
export const hasModgen = () => MODGEN.size > 0;

// apply every mod feature and structure to a just generated section (Section from chunkstore.js)
export function applyModgen(sec, dim, cx, cy, cz, gen) {
  if (!MODGEN.size || !sec) return;
  const t0 = performance.now(), seed = gen?.seed | 0, x0 = cx * 16, y0 = cy * 16, z0 = cz * 16;
  const idx = (x, y, z) => (x - x0) + ((z - z0) << 4) + ((y - y0) << 8);
  const inside = (x, y, z) => x >= x0 && x < x0 + 16 && y >= y0 && y < y0 + 16 && z >= z0 && z < z0 + 16;
  for (const entry of MODGEN.values()) {
    for (const f of entry.features) {
      if (MODGEN_OFF.has(f.name) || !f.dims.includes(dim)) continue;
      if (f.y && (y0 + 15 < f.y[0] || y0 > f.y[1])) continue;
      const rand = rng(hash(seed, f.name, cx, cy, cz));
      if (rand() >= f.chance) continue;
      const s = {
        dim, cx, cy, cz, x0, y0, z0, rand, gen,
        get: (x, y, z) => (inside(x, y, z) ? sec.get(idx(x, y, z)) : -1),
        set: (x, y, z, id) => { x = Math.floor(x); y = Math.floor(y); z = Math.floor(z); if (inside(x, y, z) && id >= 0) sec.set(idx(x, y, z), id); },
        ground: (x, z) => groundY(gen, dim, x, z),
        biome: (x, z) => { try { return gen.biomeAt(dim, x, z); } catch { return null; } },
      };
      try { f.place(s); } catch (e) { MODGEN_STATS.errors++; MODGEN_STATS.lastError = f.name + ': ' + (e?.message || e); }
    }
    for (const st of entry.structures) {
      if (MODGEN_OFF.has(st.name) || !st.dims.includes(dim)) continue;
      const S = st.spacing, [rx, ry, rz] = st.reach;
      for (let gx = Math.floor((x0 - rx) / S); gx <= Math.floor((x0 + 15 + rx) / S); gx++) for (let gz = Math.floor((z0 - rz) / S); gz <= Math.floor((z0 + 15 + rz) / S); gz++) {
        const key = seed + '|' + st.mod + '|' + st.name + '|' + dim + '|' + gx + ',' + gz;
        let b = builds.get(key);
        if (b === undefined) {
          b = null;
          const rand = rng(hash(seed, st.name, dim, gx, gz));
          if (rand() < st.chance) {
            const ax = gx * S + Math.floor(rand() * S), az = gz * S + Math.floor(rand() * S);
            let ok = true;
            if (st.biomes) { let bi = null; try { bi = gen.biomeAt(dim, ax, az); } catch {} ok = st.biomes.includes(bi); }
            const ay = ok ? (st.anchor ? st.anchor(ax, az, { gen, dim, ground: (x, z) => groundY(gen, dim, x, z), rand }) : groundY(gen, dim, ax, az) + 1) : null;
            if (ok && ay != null && Number.isFinite(ay)) {
              const list = [];
              try { st.build((x, y, z, id) => { if (id >= 0) list.push(Math.floor(x), Math.floor(y), Math.floor(z), id); }, ax, ay, az, rand, { gen, dim }); }
              catch (e) { MODGEN_STATS.errors++; MODGEN_STATS.lastError = st.name + ': ' + (e?.message || e); }
              b = { ax, ay, az, list: Int32Array.from(list) };
            }
          }
          builds.set(key, b);
          if (builds.size > 512) builds.delete(builds.keys().next().value);
        }
        if (!b || b.ay + ry < y0 || b.ay - ry > y0 + 15) continue;
        const L = b.list;
        for (let i = 0; i < L.length; i += 4) if (inside(L[i], L[i + 1], L[i + 2])) sec.set(idx(L[i], L[i + 1], L[i + 2]), L[i + 3]);
      }
    }
  }
  MODGEN_STATS.applied++; MODGEN_STATS.ms += performance.now() - t0;
}
// every structure anchor near a point (devtools / tests): [{ mod, name, x, y, z }]
export function anchorsNear(gen, dim, x, z, r = 256) {
  const out = [];
  for (const entry of MODGEN.values()) for (const st of entry.structures) {
    if (!st.dims.includes(dim)) continue;
    const S = st.spacing;
    for (let gx = Math.floor((x - r) / S); gx <= Math.floor((x + r) / S); gx++) for (let gz = Math.floor((z - r) / S); gz <= Math.floor((z + r) / S); gz++) {
      const rand = rng(hash(gen?.seed | 0, st.name, dim, gx, gz));
      if (rand() >= st.chance) continue;
      const ax = gx * S + Math.floor(rand() * S), az = gz * S + Math.floor(rand() * S);
      out.push({ mod: st.mod, name: st.name, x: ax, z: az, y: groundY(gen, dim, ax, az) + 1 });
    }
  }
  return out;
}
