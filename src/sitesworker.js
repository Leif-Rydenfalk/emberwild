// Structure-site scans off the main thread (src/sitescan.js): its own WorldGen for the world's seed (and the imported
// world's edge, like lodworker.js), answering gen.st.near(dim, box) for the far calls, the callers and the empires.
// A cold 1500-block tile of near() was 0.5-2.6 s of one frame on Leif's M1 (v0.53.65 tick:audio.far+caves); here it
// costs nothing on the main thread. Only the matching sites come back, as plain data (no plans, no caches).
import { SITE_RULES } from './siterules.js';
import { genLoad } from './core/genwasm.js';
import './blocks.js';
import './gameplay_blocks.js';
import * as WG from './worldgen.js';
import { importSource } from './mcimport/blend.js';
import { match, plainSite } from './sitescan.js';
import { nodeAt, siteRecord, nodesFor } from './plan3d/index.js';
import { lootParts, SITES_CHANNEL, tpKey } from './structures.js';
globalThis.EW_SITES_WORKER = true;   // this thread's generator shares, it never adopts (structures.js shareListen)

let gen = null, key = null;
// warm requests: the site-cache entries (structures.js st.sites: raw candidates, spaced cells, land.js records) that a
// near() over the box reads or writes are sent back, so the main thread's structureAt / find / near round the player
// hit its cache instead of planning cold cells in a frame (a cold structureAt was up to ~200 ms: spawning, villagers)
let rec = null;
// every site object is copied when first stored (PRISTINE), before a plan moves or resizes it (structgen planners set
// site.r / x / z / y): the chunk workers adopt these copies (structures.js adoptShared), the values they would derive
const PRISTINE = new WeakMap();
function watch(st) {
  const m = st.sites; if (m._watched) return; m._watched = true;
  const get = m.get.bind(m), set = m.set.bind(m), has = m.has.bind(m);
  m.get = (k) => { if (rec) rec.add(k); return get(k); };
  m.has = (k) => { if (rec) rec.add(k); return has(k); };
  m.set = (k, v) => { if (rec) rec.add(k); if (v && typeof v === 'object' && !PRISTINE.has(v)) { let c = null; try { c = structuredClone(v); } catch { /* not plain: not shared */ } PRISTINE.set(v, c); } return set(k, v); };
}
// (2026-12-03) the warm-up's cells and reaches go to the chunk workers too (BroadcastChannel; structures.js adoptShared)
let bc = null;
// the reach of every site in the entries, keyed as a chunk worker keys it (structures.js reachOf: kind:id:x:z of the site
// as first derived), and the reaches measured now
function reachOfEntries(entries, RC, fresh) {
  const out = new Map(fresh);
  for (const [, v] of entries) { const c = v && PRISTINE.get(v); if (!c) continue; const k = (c.kind || c.type) + ':' + c.id + ':' + c.x + ':' + c.z, r = RC.get(k); if (r !== undefined) out.set(k, r); }
  return [...out];
}
// entries as first derived: each site's pristine copy (one copy per object, so a raw candidate and its cell stay one object)
function pristine(entries) {
  const e = [];
  for (const [k, v] of entries) { if (!v || typeof v !== 'object') { e.push([k, v]); continue; } const c = PRISTINE.get(v); if (c) e.push([k, c]); }
  return e;
}
function share(e, reach) {
  if (gen?.imp) return;
  try { bc ||= new BroadcastChannel(SITES_CHANNEL); } catch { return; }
  if (e.length || reach.length) try { bc.postMessage({ seed: gen.seed, tp: tpKey(), entries: e, reach }); } catch { /* the workers derive them */ }
}
self.onmessage = (e) => {
  const m = e.data;
  if (m?.t === 'wasm') { if (m.gencore) genLoad(true, m.genModule || null, m.genHostHypot ?? null); return; }
  let out = null, err = null;
  try {
    SITE_RULES.v = m.siteRules || 0;
    const k = m.seed + '|' + SITE_RULES.v + '|' + (m.imported ? JSON.stringify(m.imported).length : 0);
    if (!gen || key !== k) { gen = new WG.WorldGen(m.seed); if (m.imported) gen.setImported?.(importSource(m.imported)); key = k; watch(gen.st); }
    if (m.under) {        // an underworld site's living record (src/plan3d/living.js): plain data, no plan
      const n = nodeAt(gen, m.gx, m.gy, m.gz), r = n ? siteRecord(gen, n) : null;
      const rec = r ? { kind: r.kind, id: r.id, x: r.x, y: r.y, z: r.z, r: r.r, residents: r.residents || null, town: r.town ? JSON.parse(JSON.stringify(r.town)) : null, sounds: (r.sounds || []).map(s => ({ x: s.x, y: s.y, z: s.z, r: s.r, tag: s.tag })) } : null;   // town: the plain town record (villagers' under towns, round 4)
      self.postMessage({ id: m.id, sites: null, rec, err: null });
      return;
    }
    if (m.seat) {         // an empire seat's / outpost's / occupied castle's plan facts (empires seatInfo, holding; round 5:
      // planned here, it was a 600 ms 'empires.plan' idle task): the site as plain data is planned exactly as there
      let p = null; try { p = gen.st.planOf(m.site); } catch { p = null; }
      const E = p?.empire, O = p?.occupied;
      const rec = { empire: E ? JSON.parse(JSON.stringify({ y: E.y, faction: E.faction, name: E.name, heart: E.heart, throne: E.throne, gate: E.gate, posts: (E.posts || []).slice(0, 24), caged: E.caged || [] })) : null,
        occupied: O ? JSON.parse(JSON.stringify({ throne: O.throne, faction: O.faction, name: O.name, posts: (O.posts || []).slice(0, 24), danger: O.danger })) : null };
      self.postMessage({ id: m.id, sites: null, rec, err: null });
      return;
    }
    if (m.kinds) {        // the structure kind at each of a chunk's 256 columns (populate.js spot context; round 4)
      const out = new Array(256), x0 = m.cx * 16, z0 = m.cz * 16;
      for (let i = 0; i < 256; i++) { const st = gen.structureAt(0, x0 + (i & 15), z0 + (i >> 4)); out[i] = st ? (typeof st === 'string' ? st : st.kind || st.type) : null; }
      self.postMessage({ id: m.id, sites: null, rec: out, err: null });
      return;
    }
    if (m.lists) {        // (round 7) the one-off lists findSoft needs (starters 234 ms, sanctums 233 ms cold in node on ops-1)
      const st = gen.st;
      self.postMessage({ id: m.id, sites: null, rec: { st: st.starters(), wv: st.waystone(), sanct: st.sanctums() }, err: null });
      return;
    }
    if (m.nodes) {        // the underworld plan's nodes round a point (plan3d nodesFor; round 4)
      self.postMessage({ id: m.id, sites: null, rec: nodesFor(gen, m.x, m.y, m.z, m.r, m.ry), err: null });
      return;
    }
    if (m.call) {         // a whitelisted generator query with a plain answer (round 4: the far water's springs)
      const ok = { waterfallsNear: 1 }; const rec = ok[m.call] ? gen[m.call](...(m.args || [])) : null;
      self.postMessage({ id: m.id, sites: null, rec: rec ?? null, err: null });
      return;
    }
    if (m.loot) {         // a generated chest's loot, the half that resolves its place (structures.js lootParts; round 4)
      const rec = lootParts(m.x, m.y, m.z, m.dim | 0, !!m.luck);
      self.postMessage({ id: m.id, sites: null, rec: JSON.parse(JSON.stringify(rec)), err: null });
      return;
    }
    if (m.cells) {        // named site cells ([type, gx, gz]): their site-cache entries back, as warm does (empires' discovery; round 4)
      watch(gen.st); rec = new Set();
      try { for (const [t, gx, gz] of m.cells) { try { gen.st._cell(t, gx, gz); } catch { /* left cold */ } } } finally { const keys = rec; rec = null; out = []; for (const kk of keys) if (gen.st.sites.has(kk)) out.push([kk, gen.st.sites.get(kk)]); }
      self.postMessage({ id: m.id, entries: out, err: null });
      return;
    }
    if (m.warm) {
      watch(gen.st); rec = new Set();
      // with reach (round 4): the structures' true reach (reachOf: their whole plan, up to ~1.8 s for a castle) is measured
      // here and sent back, so the main thread's find() / structureAt never plans a castle to learn how far it reaches
      const RC = gen.st._reachC || (gen.st._reachC = new Map()), had = new Set(RC.keys()); let reach = [];
      let all = [];   // every reach in the box (a chunk worker that started later lacks the older ones too)
      try { const got = gen.st.near(m.dim | 0, m.x0, m.z0, m.x1, m.z1, (m.dim | 0) === 0); if ((m.dim | 0) === 0) for (const st of got) gen.st.reachOf(st); } finally { const keys = rec; rec = null; out = []; for (const kk of keys) if (gen.st.sites.has(kk)) out.push([kk, gen.st.sites.get(kk)]); for (const [kk, r] of RC) if (!had.has(kk)) reach.push([kk, r]); all = reachOfEntries(out, RC, reach); }
      // (2026-12-03) the pristine copies: a planned site carries its plan (closures over the terrain: "could not be
      // cloned"), so this reply failed whenever the box held a planned structure, i.e. nearly always (reachOf plans them)
      const clean = pristine(out);
      self.postMessage({ id: m.id, entries: clean, reach, err: null });   // structured clone keeps shared site objects shared
      if ((m.dim | 0) === 0) share(clean, all);
      return;
    }
    const f = { kinds: m.kinds || null, re: m.re ? m.re.map(r => new RegExp(r)) : null };
    out = [];
    for (const s of gen.st.near(m.dim | 0, m.x0, m.z0, m.x1, m.z1) || []) if (match(s, f)) out.push(plainSite(s));
  } catch (x) { err = String(x?.message || x); out = null; }
  self.postMessage({ id: m.id, sites: out, err });
};
