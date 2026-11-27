// Heavy statistical sweeps for structgen (multi-world loot, station discovery, uniqueness over hundreds of
// instances). Not run by npm test: run it yourself, capped, when you change the tables or generators:
//   ~/dev/ce-fleet/bin/host-room demo sg-stats --cpu 200% --mem 2G -- node --test test/structgen-stats.slow.mjs
// structgen: determinism, section clipping == full build, collision-free layouts, terrain adaptation
// bounds, performance (plan < 20 ms, per-section query < 1 ms) and uniqueness (no two instances alike).
import test from 'node:test';
import { CLASSIC_KINDS } from '../src/structgen/loot.js';
import assert from 'node:assert/strict';
import { BY_NAME as B, BLOCKS, ITEMS, BED } from '../src/blocks.js';
import '../src/gameplay_blocks.js';
import { PLANNERS, planFor, placeFromScene, ELEMENTS } from '../src/structgen/index.js';
import { Plan, Occ, box } from '../src/structgen/core.js';
import { levelSite } from '../src/structgen/arch.js';
import { bsp } from '../src/structgen/dungeon.js';
import { Rand } from '../src/structgen/core.js';
import { fakeTerrain } from '../src/structgen/terrain.js';
import { VoxelSink } from '../src/structgen/sim.js';
import { storyFor } from '../src/structgen/story.js';

const SEED = 1234;
const KINDS = Object.keys(PLANNERS).filter(k => k !== 'realm_roads');   // realm roads are drawn by the road system now (plan2d trunk)
const UNDER = { mine: 26, dungeon: 18 };
function site(kind, id, T, o = {}) {
  const s = { type: kind, kind, x: o.x ?? 0, z: o.z ?? 0, id, living: !!o.living, r: { settlement: 44, village_ruin: 44, mine: 70 }[kind] || 30 };
  s.y = T.ground(s.x, s.z) - (UNDER[kind] || 0);
  return s;
}
const terrainFor = (id, hill = true) => fakeTerrain({ base: 120, amp: 4 + (id % 5), seed: id, hill: hill ? { x: (id % 7) - 3, z: (id % 5) - 2, r: 50 + (id % 30), h: 6 + (id % 12) } : null, biome: ['plains', 'forest', 'pine_taiga', 'dark_forest', 'desert', 'savanna', 'meadow'][id % 7] });
// emit a plan over its bounding box, section by section (16^3), into a sink
function emitSections(plan, sink) {
  const b = plan.bb; let n = 0;
  for (let cx = Math.floor(b.x0 / 16); cx <= Math.floor(b.x1 / 16); cx++) for (let cz = Math.floor(b.z0 / 16); cz <= Math.floor(b.z1 / 16); cz++)
    for (let cy = Math.floor(b.y0 / 16); cy <= Math.floor(b.y1 / 16); cy++) { plan.emit(sink, cx * 16, cy * 16, cz * 16, cx * 16 + 15, cy * 16 + 15, cz * 16 + 15); n++; }
  return n;
}
function digest(sink) {
  const keys = [...sink.m.keys()].sort((a, b) => a - b);
  let h = 2166136261;
  for (const k of keys) { const v = sink.m.get(k); h = Math.imul(h ^ (k % 1e9), 16777619); h = Math.imul(h ^ v, 16777619); }
  return (h >>> 0).toString(16) + ':' + keys.length;
}

// signature of an instance: its authored blocks relative to the site centre
function signature(kind, id) {
  const T = terrainFor(id), s = site(kind, id, T), p = PLANNERS[kind](s, T, SEED), sink = new VoxelSink(T, { terrain: false });
  const b = p.bb; p.emit(sink, b.x0, b.y0, b.z0, b.x1, b.y1, b.z1);
  const cells = new Set(), hist = new Map(); let h = 2166136261;
  const keys = [...sink.m.keys()].sort((a, c) => a - c);
  for (const k of keys) {
    const v = sink.m.get(k); if (!v) continue;
    const yy = (k % 2048) - 1024, z = Math.floor(k / 2048) % 8192 - 4096, x = Math.floor(k / 16777216) - 4096;
    cells.add((x - s.x) + ',' + (yy - s.y) + ',' + (z - s.z));
    hist.set(v, (hist.get(v) || 0) + 1);
    h = Math.imul(h ^ (x - s.x + 512) ^ ((z - s.z + 512) << 10) ^ ((yy - s.y + 512) << 20), 16777619); h = Math.imul(h ^ v, 16777619);
  }
  return { hash: h >>> 0, cells, hist };
}
const jaccard = (a, b) => { let i = 0; for (const k of a) if (b.has(k)) i++; return i / (a.size + b.size - i || 1); };
const cosine = (a, b) => { let d = 0, na = 0, nb = 0; for (const [k, v] of a) { d += v * (b.get(k) || 0); na += v * v; } for (const v of b.values()) nb += v * v; return d / Math.sqrt(na * nb || 1); };

test('uniqueness: no two instances alike (hashes distinct, shapes far from near-duplicates)', () => {
  const N = { castle: 40, manor: 60, settlement: 80, village_ruin: 80, mine: 120, empire_seat: 16, empire_outpost: 80, war_camp: 80 };
  const summary = {};
  for (const kind of KINDS) {
    const n = N[kind] || 200, sigs = [];
    for (let i = 0; i < n; i++) sigs.push(signature(kind, 100000 + i * 7919));
    const hashes = new Set(sigs.map(s => s.hash));
    assert.equal(hashes.size, n, kind + ': all instances distinct');
    let maxJ = 0, sumJ = 0, pairs = 0, maxC = 0;
    for (let i = 0; i < n; i++) for (let j = i + 1; j < Math.min(n, i + 25); j++) {
      const J = jaccard(sigs[i].cells, sigs[j].cells); maxJ = Math.max(maxJ, J); sumJ += J; pairs++;
      maxC = Math.max(maxC, cosine(sigs[i].hist, sigs[j].hist));
    }
    summary[kind] = { n, maxJaccard: +maxJ.toFixed(3), meanJaccard: +(sumJ / pairs).toFixed(3), maxHistCos: +maxC.toFixed(3) };
    assert.ok(maxJ < 0.75, `${kind}: near-duplicate shapes (max Jaccard ${maxJ.toFixed(3)})`);
    assert.ok(sumJ / pairs < 0.4, `${kind}: shapes too alike on average (${(sumJ / pairs).toFixed(3)})`);
  }
  console.log('structgen uniqueness:', JSON.stringify(summary));
});

test('discovery curve: basics near spawn, crafts further out, anvils and enchanting far or deep (sampled worlds)', async () => {
  const { WorldGen } = await import('../src/worldgen.js');
  const { isStructgenKind } = await import('../src/structgen/index.js');
  const { CURVE, SCENE_LOOT } = await import('../src/structgen/teach.js');
  const { sceneLoot } = await import('../src/structures.js');
  const R = 6000, firsts = { crafting_table: [], kiln: [], anvil: [], arcane_table: [], cold_kiln: [], workbench: [], farm_plot: [] };
  for (const seed of [1, 2, 3, 4, 5, 6]) {
    const g = new WorldGen(seed);
    const sites = g.st.near(0, -R, -R, R, R).filter(s => isStructgenKind(s.kind || s.type)).map(s => [Math.hypot(s.x, s.z), s]).filter(([d]) => d <= R).sort((a, b) => a[0] - b[0]);
    const first = {};
    for (const [d, s] of sites) {
      const p = g.st.planOf(s);
      for (const n of Object.keys(p.stations || {})) if (first[n] === undefined) first[n] = d;
      for (const t of p.teach || []) if (first[t.name] === undefined) first[t.name] = d;
    }
    for (const k of Object.keys(firsts)) firsts[k].push(first[k] ?? Infinity);
    assert.ok(g.st.starters().length >= 2, 'starter farmsteads near spawn');
  }
  const med = a => a.slice().sort((x, y) => x - y)[a.length >> 1];
  for (const k of ['crafting_table', 'kiln', 'cold_kiln', 'workbench', 'farm_plot']) assert.ok(Math.max(...firsts[k]) < 700, `${k} found near spawn in every world: ${firsts[k].map(Math.round)}`);
  for (const k of ['anvil', 'arcane_table']) {
    assert.ok(Math.min(...firsts[k]) > 1000, `${k} never right at spawn: ${firsts[k].map(Math.round)}`);
    assert.ok(med(firsts[k]) > 1500, `${k} typically beyond 1500: ${firsts[k].map(Math.round)}`);
    assert.ok(firsts[k].filter(Number.isFinite).length >= 3, `${k} does exist out there: ${firsts[k].map(Math.round)}`);
  }
  console.log('structgen discovery (first found, blocks from spawn):', JSON.stringify(Object.fromEntries(Object.entries(firsts).map(([k, v]) => [k, v.map(d => Number.isFinite(d) ? Math.round(d) : null)]))));
  // curve is monotone where it should be: rare stations start further out than the basics
  assert.ok(CURVE.anvil[0] >= 1500 && CURVE.arcane_table[0] >= 1500 && CURVE.crafting_table[0] === 0 && CURVE.kiln[0] === 0);
  // a scene gives a hint, not a shortcut
  for (const [scene] of Object.entries(SCENE_LOOT)) for (let i = 0; i < 200; i++) {
    const L = sceneLoot(i, 70, i * 3, scene, i % 3 === 0, 9);
    const ore = L.filter(s => s.id === B.iron_ore || s.id === B.raw_iron).reduce((a, s) => a + s.n, 0), coal = L.filter(s => s.id === B.coal).reduce((a, s) => a + s.n, 0);
    assert.ok(ore <= 3 && coal <= 4 && L.length <= 4, `${scene}: small (${ore} ore, ${coal} coal, ${L.length} stacks)`);
    for (const s of L) if (ITEMS[s.id].durability && s.dmg !== undefined) assert.ok(s.dmg < ITEMS[s.id].durability);
  }
});

test('loot: every chest resolves its own table; classic-style variety and rarity over 500+ chests', async () => {
  const { WorldGen } = await import('../src/worldgen.js');
  const { lootAt, resolveLoot, setActiveStructures } = await import('../src/structures.js');
  const { TABLES } = await import('../src/structgen/loot.js');
  // every table item exists
  for (const [k, t] of Object.entries(TABLES)) if (typeof t !== 'string') for (const p of t) for (const e of p.entries) assert.ok(B[e[0]] !== undefined, k + ': ' + e[0]);
  const CH = new Set([B.chest, B.old_chest, B.rotten_chest, B.broken_chest]);
  let chests = [], N0 = 0;
  const results = [];
  for (const seed of [21, 22, 23, 24]) {
    const g = new WorldGen(seed); chests = [];
    for (const s of g.st.near(0, -2000, -2000, 2000, 2000)) {
      const k = s.kind || s.type;
      if (PLANNERS[k]) { for (const [key, m] of g.st.planOf(s).markers) if (m.t === 'chest' && !m.scene) chests.push([...key.split(',').map(Number), g, k]); }
      else { const r = Math.min(s.r + 6, 32); for (let cx = Math.floor((s.x - r) / 16); cx <= Math.floor((s.x + r) / 16); cx++) for (let cz = Math.floor((s.z - r) / 16); cz <= Math.floor((s.z + r) / 16); cz++) { const d = g.generateColumn(0, cx, cz); for (let i = 0; i < d.length; i++) if (CH.has(d[i]) && Math.abs((i >> 8) - s.y) <= 30) chests.push([cx * 16 + (i & 15), i >> 8, cz * 16 + ((i >> 4) & 15), g, k]); } }   // only this site's own band (other builders' features place chests too)
    }
    setActiveStructures(g.st);
    for (const [x, y, z, , k] of chests) { const R = resolveLoot(x, y, z, 0); results.push([x, y, z, k, { source: R.source, table: R.table, ruin: (R.plan || R.pseudo)?.story?.ruin || null }, lootAt(x, y, z, 0)]); }
    N0 += chests.length; chests = null;
  }
  assert.ok(N0 >= 500, 'sampled chests: ' + N0);
  const tables = {}, freq = {}, contents = [], perChest = { golden_apple: 0, enchanted_book: 0, skycrystal: 0, iron_ingot: 0, azurite: 0 };
  let empty = 0, cache = 0, nOwn = 0, looted = 0, lootedEmpty = 0; const cacheAt = [];
  for (const [x, y, z, k, R, L] of results) {
    if (R.source === 'cache') { cache++; if (cacheAt.length < 5) cacheAt.push([x, y, z, k]); }
    tables[R.table] = (tables[R.table] || 0) + 1;
    contents.push([x, y, z, L.map(s => s.id + ':' + s.n).sort().join(',')]);
    if (R.ruin === 'looted') { looted++; if (L.length <= 1) lootedEmpty++; } else if (L.length <= 1) empty++;   // looted ruins are meant to be near empty
    const ids = new Set(L.map(s => ITEMS[s.id].name)); if (!CLASSIC_KINDS.has(R.table) && !CLASSIC_KINDS.has(k)) { nOwn++; for (const n of ids) freq[n] = (freq[n] || 0) + 1; }   // classic tables roll classic odds (their rotten flesh is common by design) for (const n of Object.keys(perChest)) if (ids.has(n)) perChest[n]++;
  }
  const N = results.length;
  assert.equal(cache, 0, 'no chest inside a structure falls back to a generic cache: ' + JSON.stringify(cacheAt));
  assert.ok(Object.keys(tables).length >= 15, 'many tables in play: ' + JSON.stringify(tables));
  // variety: many distinct items, high entropy, no item in more than ~a third of chests
  const H = -Object.values(freq).reduce((a, v) => { const p = v / Object.values(freq).reduce((b, w) => b + w, 0); return a + p * Math.log2(p); }, 0);
  assert.ok(Object.keys(freq).length >= 80, 'distinct items: ' + Object.keys(freq).length);
  assert.ok(H > 4.8, 'item entropy ' + H.toFixed(2));   // story-first contents: varied, not uniform noise
  for (const [n, v] of Object.entries(freq)) assert.ok(v / Math.max(1, nOwn) < 0.35, `${n} in ${(100 * v / Math.max(1, nOwn)).toFixed(0)}% of chests (own tables)`);
  // classic-like rarity of valuables; some near-empty chests, not many
  assert.ok(perChest.golden_apple / N < 0.08 && perChest.enchanted_book / N < 0.1 && perChest.skycrystal / N < 0.12, JSON.stringify(perChest) + ' of ' + N);
  assert.ok(perChest.iron_ingot / N < 0.3 && perChest.azurite / N < 0.12, 'not every chest has iron and azurite: ' + JSON.stringify(perChest));
  assert.ok(empty / (N - looted) > 0.02 && empty / (N - looted) < 0.25, 'near-empty chests (not looted): ' + empty + ' of ' + (N - looted));
  if (looted >= 20) assert.ok(lootedEmpty / looted > 0.3, 'looted ruins keep little: ' + lootedEmpty + ' of ' + looted);
  // neighbouring chests differ
  for (let i = 0; i < contents.length; i++) for (let j = i + 1; j < Math.min(contents.length, i + 40); j++) {
    const a = contents[i], b = contents[j];
    if (Math.abs(a[0] - b[0]) + Math.abs(a[2] - b[2]) <= 12 && a[3].length > 0 && a[3] === b[3]) assert.fail('neighbouring chests identical at ' + a.slice(0, 3) + ' / ' + b.slice(0, 3));
  }
  console.log('structgen loot:', JSON.stringify({ chests: N, tables: Object.keys(tables).length, items: Object.keys(freq).length, entropy: +H.toFixed(2), nearEmpty: empty, perChest }));
});

test('castle states and loot by fate (sampled world): fewer fallen castles; looted ruins near spawn, evil holds far out with cages, a lieutenant and a dark hoard', async () => {
  const { WorldGen } = await import('../src/worldgen.js');
  const { setActiveStructures, lootAt } = await import('../src/structures.js');
  const g = new WorldGen(12);
  const cs = g.st.near(0, -4500, -4500, 4500, 4500).filter(s => s.kind === 'castle');
  const st = {}; for (const s of cs) st[s.state] = (st[s.state] || 0) + 1;
  assert.ok(cs.length >= 20, 'castles sampled: ' + cs.length);
  assert.ok((st.fallen || 0) / cs.length < 0.4 && ((st.held || 0) + (st.besieged || 0) + (st.rebuilding || 0)) / cs.length > 0.45, JSON.stringify(st));
  // fates
  const { fateFor } = await import('../src/structgen/evil.js');
  const near = { x: 300, z: 200, id: 5, state: 'fallen' }, story = { living: false };
  assert.equal(fateFor(near, story), 'looted', 'near spawn a ruin is plundered, not held by evil');
  let evil = 0; for (let i = 0; i < 200; i++) if (fateFor({ x: 7000, z: 0, id: i, state: 'fallen' }, story) === 'evil') evil++;
  assert.ok(evil > 60 && evil < 160, 'far out, many are held by evil: ' + evil);
  // an occupied castle: cages, the hoard, darkened arms
  const s = cs.filter(c => c.state === 'occupied').sort((a, b) => Math.hypot(b.x, b.z) - Math.hypot(a.x, a.z))[0];
  if (!s) return;   // occupied castles are rare now (Leif: most places lived in)
  const p = g.st.planOf(s), marks = [...p.markers.entries()];
  assert.ok(p.story.ruin === 'evil' && p.occupied && p.occupied.posts.length >= 2, 'held by the host');
  assert.ok(marks.filter(([, m]) => m.t === 'cage').length >= 2, 'cages through its halls');
  const hoard = marks.filter(([, m]) => m.table === 'evil_hoard');
  assert.ok(hoard.length >= 2, 'the hoard in the keep');
  setActiveStructures(g.st);
  let dark = 0, items = 0;
  for (const [k] of hoard) { const [x, y, z] = k.split(',').map(Number); for (const it of lootAt(x, y, z)) { items++; if (it.ess?.d?.includes('shadow_tempered')) dark++; } }
  assert.ok(items >= 4 && dark >= 1, 'dark arms in the hoard: ' + dark + ' of ' + items);
});

test('most places are lived in (sampled world): settlements and castles held or thriving, few ruins', async () => {
  const { WorldGen } = await import('../src/worldgen.js');
  const g = new WorldGen(31), all = g.st.near(0, -5000, -5000, 5000, 5000);
  const castles = all.filter(s => s.kind === 'castle'), towns = all.filter(s => /settlement|village_ruin/.test(s.kind));
  const share = (L, f) => L.filter(f).length / Math.max(1, L.length);
  assert.ok(share(castles, s => s.state === 'held') > 0.55 && share(castles, s => s.state === 'fallen' || s.state === 'occupied') < 0.2, 'castles: ' + JSON.stringify(castles.reduce((a, s) => (a[s.state] = (a[s.state] || 0) + 1, a), {})));
  assert.ok(share(towns, s => s.living) > 0.6, 'settlements lived in: ' + share(towns, s => s.living).toFixed(2));
});
