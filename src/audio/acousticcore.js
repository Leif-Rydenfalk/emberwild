// Glue for the acoustics kernels in core_bg.wasm (core/src/acoustics.rs): the audio's ray tracing over a bounded
// window of voxel sections round the listener (block ids + the renderer's light), run in the acoustics worker
// (audio/acousticsworker.js). Works in a worker and in node (tests). Flat typed arrays only cross the boundary.
//   const C = await loadAcousticCore(module?)    null when wasm is unavailable
//   C.setTables(t)                 per-id tables from acousticTables() (main thread, audio/acousticsbridge.js)
//   C.put(cx, cy, cz, msg)         a section as Section.toMsg() gives it; C.putLight(cx, cy, cz, light); C.drop / C.clear
//   C.set(x, y, z, id)             one edited cell (base id)
//   C.probe / C.occ / C.caveRays / C.flood / C.mouths / C.portals / C.shelter: the same answers as the JS
//     acoustics.js probe, propagation.js occlusionOf, caves.js castRay / AirFlood / findMouths, portals.js
//     tracePortals / windShelter (test/acoustics.test.mjs compares every one)
// acousticTables(BLOCKS, ...) builds the tables in slices (a generator: the main thread spends ~1 ms a tick on it).
import { Section, SV } from '../chunkstore.js';

export const F = { SOLID: 1, LIQUID: 2, OPAQUE: 4, WATER: 8, LAVA: 16, DEF: 32, PPASS: 64 };
export const NIDS = 65536;

// per-id tables, sliced: yields between slices; the last value is the tables object
// fns: { absorb(def) -> 0..1, cost(id), pinfo(id) -> [pass, sky, cost], refl(id), base(rawId) -> id }
export function* acousticTables(BLOCKS, fns, slice = 256) {
  const t = { base: new Uint16Array(NIDS), fl: new Uint8Array(NIDS), absorb: new Float64Array(NIDS).fill(0.3), cost: new Float64Array(NIDS), psky: new Float64Array(NIDS).fill(1), pcost: new Float64Array(NIDS).fill(1), refl: new Float64Array(NIDS), n: BLOCKS.length };
  for (let i = 0; i < NIDS; i++) t.base[i] = i;
  const n = Math.min(NIDS, BLOCKS.length);
  for (let id = 1; id < n; id++) {
    if ((id & (slice - 1)) === 0) yield null;
    const b = fns.base ? fns.base(id) : id; if (b !== id) t.base[id] = b;
    const d = BLOCKS[id]; if (!d) continue;
    let f = F.DEF;
    if (d.solid) f |= F.SOLID;
    if (d.liquid) f |= F.LIQUID;
    if (d.opaque) f |= F.OPAQUE;
    const nm = d.name || '';
    if (/^(water|bubble_)/.test(nm)) f |= F.WATER; else if (/^lava/.test(nm)) f |= F.LAVA;
    const pi = fns.pinfo(id); if (pi[0]) f |= F.PPASS; t.psky[id] = pi[1]; t.pcost[id] = pi[2];
    t.fl[id] = f; t.absorb[id] = fns.absorb(d); t.cost[id] = fns.cost(id); t.refl[id] = fns.refl(id);
  }
  return t;
}
// the assembled tables in one go (tests, node)
export function acousticTablesNow(BLOCKS, fns) { const g = acousticTables(BLOCKS, fns); let r; do r = g.next(); while (!r.done); return r.value; }

async function wasmBytes(url) {
  if (url.protocol === 'file:') { const fsName = 'node:fs/promises'; const fs = await import(/* @vite-ignore */ fsName); return fs.readFile(url); }
  const r = await fetch(url); if (!r.ok) throw new Error('core_bg.wasm ' + r.status); return r.arrayBuffer();
}
// why the last load gave null (round 7: the worker sends it to the bridge, the metrics carry it)
export let loadError = null;
export async function loadAcousticCore(module = null, url = new URL('../core/pkg/core_bg.wasm', import.meta.url)) {
  let X; loadError = null;
  try {
    const inst = module instanceof WebAssembly.Module ? await WebAssembly.instantiate(module, {}) : (await WebAssembly.instantiate(await wasmBytes(url), {})).instance;
    X = inst.exports; if (!X.ac_probe) { loadError = 'core_bg.wasm has no ac_probe (old core build)'; return null; }
  } catch (e) { loadError = String(e?.stack || e?.message || e).slice(0, 600); console.warn('[acoustics] wasm unavailable', e?.message || e); return null; }
  try { return makeApi(X); } catch (e) { loadError = 'makeApi: ' + String(e?.stack || e?.message || e).slice(0, 600); return null; }
}

function makeApi(X) {
  const mem = X.memory; let buf = null, io = null, ids = null, lt = null;
  X.ac_live();                                  // allocates the state (memory grows once here)
  const P = { io: X.ac_io(), ids: X.ac_ids(), lt: X.ac_light(), base: X.ac_base(), fl: X.ac_flags(), tf: X.ac_tf() };   // fixed addresses from now on
  const v = () => { if (buf !== mem.buffer) { buf = mem.buffer; io = new Float64Array(buf, P.io, 4096); ids = new Uint16Array(buf, P.ids, SV); lt = new Uint8Array(buf, P.lt, SV); } };
  const putDirs = (dirs) => { v(); for (let i = 0; i < dirs.length; i++) { const d = dirs[i]; io[i * 3] = d[0] ?? d.dx; io[i * 3 + 1] = d[1] ?? d.dy; io[i * 3 + 2] = d[2] ?? d.dz; } };
  const nn = (a) => (Number.isNaN(a) ? null : a);
  const C = {
    X,
    setTables(t) {
      new Uint16Array(mem.buffer, P.base, NIDS).set(t.base);
      new Uint8Array(mem.buffer, P.fl, NIDS).set(t.fl);
      [t.absorb, t.cost, t.psky, t.pcost].forEach((a, k) => { new Float64Array(mem.buffer, P.tf, NIDS).set(a); X.ac_table(k, NIDS); });
    },
    put(cx, cy, cz, m) {
      if (typeof m === 'number') { X.ac_put(cx, cy, cz, m); return; }
      const s = m instanceof Section ? m : Section.fromMsg(m); v();
      if (s.d === null) { X.ac_put(cx, cy, cz, s.id); return; }
      s.decode(ids, 0); X.ac_put(cx, cy, cz, -1);
    },
    putLight(cx, cy, cz, l) {
      if (l == null) X.ac_put_light(cx, cy, cz, -1);
      else if (typeof l === 'number') X.ac_put_light(cx, cy, cz, l | 0);
      else { v(); lt.set(l.length === SV ? l : l.subarray(0, SV)); X.ac_put_light(cx, cy, cz, -2); }
    },
    drop: (cx, cy, cz) => X.ac_drop(cx, cy, cz), clear: () => X.ac_clear(), live: () => X.ac_live(),
    set: (x, y, z, id) => X.ac_set(x, y, z, id), get: (x, y, z) => X.ac_get(x, y, z), skyExposed: (x, y, z) => !!X.ac_sky(x, y, z),
    // acoustics.js probe()
    probe(x, y, z, rays, max = 24) {
      putDirs(rays); X.ac_probe(x, y, z, rays.length, max); v();
      const hits = io[0], dsum = io[1], asum = io[2], upHits = io[3], ups = io[4], near = io[5], nw = io[6], walls = [];
      for (let k = 0; k < nw; k++) walls.push([io[7 + k * 2], io[8 + k * 2]]);
      const n = rays.length;
      let open = ups ? 1 - upHits / ups : 0;
      open = Math.max(open * 0.7, X.ac_sky(x, y, z) ? Math.max(open, 0.6) : 0);
      walls.sort((a, b) => a[0] - b[0]);
      return { enclosure: hits / n, free: dsum / n, open, absorb: hits ? asum / hits : 1, near, walls };
    },
    occ: (ax, ay, az, bx, by, bz, cap = 4) => X.ac_occ(ax, ay, az, bx, by, bz, cap),
    // caves.js castRay() for each direction
    caveRays(x, y, z, dirs, max = 48) {
      putDirs(dirs); X.ac_cave_rays(x, y, z, dirs.length, max); v();
      const out = new Array(dirs.length);
      for (let i = 0; i < dirs.length; i++) { const f = io[i * 3 + 1]; out[i] = { free: io[i * 3], found: f === 1 ? 'water' : f === 2 ? 'lava' : null, fd: io[i * 3 + 2] }; }
      return out;
    },
    // caves.js AirFlood run to the end (its summary())
    flood(x, y, z, budget = 600) {
      X.ac_flood(x, y, z, budget); v();
      const pos = (i) => (Number.isNaN(io[i]) ? null : { x: io[i], y: io[i + 1], z: io[i + 2] });
      const farPts = []; for (let k = 0; k < io[16]; k++) farPts.push([io[17 + k * 3], io[18 + k * 3], io[19 + k * 3]]);
      return {
        volume: io[0], open: io[1] === 1, far: io[2], farPts,
        way: io[3] >= 0 ? { pos: pos(5), far: io[4] } : null,
        water: io[8] >= 0 ? { pos: pos(9), d: io[8] } : null,
        lava: io[12] >= 0 ? { pos: pos(13), d: io[12] } : null,
      };
    },
    // caves.js findMouths()
    mouths(x, y, z, dirs, max = 40) {
      putDirs(dirs); const n = X.ac_mouths(x, y, z, dirs.length, max); v();
      const out = []; for (let k = 0; k < n; k++) { const o = 1 + k * 5; out.push({ x: io[o], y: io[o + 1], z: io[o + 2], t: io[o + 3], size: io[o + 4] }); }
      return out;
    },
    // portals.js tracePortals()
    portals(x, y, z, { cap = 700, maxDist = 28 } = {}) {
      X.ac_portals(x, y, z, cap, maxDist); v();
      return { reach: io[0], open: io[1], dist: io[2], dx: io[3], dy: io[4], dz: io[5], area: io[6], cells: io[7], roof: io[8], enclosed: io[9] === 1 };
    },
    shelter: (x, y, z, dir = [0.8, 0.6], reach = 12) => X.ac_shelter(x, y, z, dir[0], dir[1], reach),
    nn,
  };
  return C;
}
