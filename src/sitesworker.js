// Structure-site scans off the main thread (src/sitescan.js): its own WorldGen for the world's seed (and the imported
// world's edge, like lodworker.js), answering gen.st.near(dim, box) for the far calls, the callers and the empires.
// A cold 1500-block tile of near() was 0.5-2.6 s of one frame on Leif's M1 (v0.53.65 tick:audio.far+caves); here it
// costs nothing on the main thread. Only the matching sites come back, as plain data (no plans, no caches).
import './blocks.js';
import './gameplay_blocks.js';
import * as WG from './worldgen.js';
import { importSource } from './mcimport/blend.js';
import { match, plainSite } from './sitescan.js';

let gen = null, key = null;
self.onmessage = (e) => {
  const m = e.data;
  let out = null, err = null;
  try {
    const k = m.seed + '|' + (m.imported ? JSON.stringify(m.imported).length : 0);
    if (!gen || key !== k) { gen = new WG.WorldGen(m.seed); if (m.imported) gen.setImported?.(importSource(m.imported)); key = k; }
    const f = { kinds: m.kinds || null, re: m.re ? m.re.map(r => new RegExp(r)) : null };
    out = [];
    for (const s of gen.st.near(m.dim | 0, m.x0, m.z0, m.x1, m.z1) || []) if (match(s, f)) out.push(plainSite(s));
  } catch (x) { err = String(x?.message || x); out = null; }
  self.postMessage({ id: m.id, sites: out, err });
};
