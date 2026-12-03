// Terrain generation off the tick: a region server (or the single-process server with asyncGen) asks
// for sections here and keeps ticking; finished sections come back as transferable section messages.
// Same WorldGen, seed and GEN_VERSION as the clients. Caches are trimmed like the server's (trimGen).
import { parentPort, workerData } from 'node:worker_threads';
import './hooks.js';
import { WorldGen } from '../../src/worldgen.js';
import { SITE_RULES } from '../../src/siterules.js';
import { sectionFrom } from '../../src/chunkstore.js';
import { seedFromString } from '../../src/noise.js';

SITE_RULES.v = workerData.siteRules || 0;
const gen = new WorldGen(seedFromString(String(workerData.seed)));
let made = 0, ms = 0, errors = 0;
function trim() {
  if (process.memoryUsage().heapUsed < (workerData.trimHeapMB ?? 192) * 1e6) return;
  for (const k of Object.keys(gen)) { const v = gen[k]; if (v instanceof Map && v.size > 512 && k !== '_cvProvided') v.clear(); }
  if (Array.isArray(gen.cache)) gen.cache.fill(undefined);
}
parentPort.on('message', (m) => {
  if (m.t !== 'gen') return;
  const out = [], tr = [];
  for (const [dim, cx, cy, cz] of m.list) {
    const t0 = performance.now();
    let sec;
    try { sec = sectionFrom(gen.generateSection(dim, cx, cy, cz)); }
    catch (e) { errors++; if (errors <= 5) console.error('[mp] gen', dim, cx, cy, cz, e.stack || e); sec = sectionFrom(null); }   // never strand a request
    ms += performance.now() - t0; made++;
    out.push([dim, cx, cy, cz, sec.toMsg(tr)]);
    if (made % 100 === 0) trim();
  }
  parentPort.postMessage({ t: 'secs', list: out, made, ms, heapMB: process.memoryUsage().heapUsed / 1e6 }, tr);
});
