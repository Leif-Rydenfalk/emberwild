// Tree generation (src/flora/arbor.js + grow.js + place.js): every species x age builds a settled model
// (no floating wood or leaves, inside its extent, bounded size), quarter turns swap lying log axes,
// and chunks agree across borders whatever order they are generated in.
import test from 'node:test';
import assert from 'node:assert';
await import('../src/gameplay_blocks.js');
const F = await import('../src/flora.js');
const { registerOrientations } = await import('../src/orient.js');
registerOrientations();   // after every block registration, as main.js / worker.js do
const G = await import('../src/flora/grow.js');
const { BLOCKS } = await import('../src/blocks.js');
const { mulberry, seedFromString } = await import('../src/noise.js');

const BIO = { ash: 'ash_field', blight: 'blighted_woods', magical: 'magical_forest', taiga: 'pine_taiga', dark: 'dark_forest', water: null, default: null };
function speciesSet() {
  const out = [];
  for (const [kind, P] of Object.entries(F.PROFILES)) {
    const b = BIO[kind] === undefined ? kind : BIO[kind]; if (!b) continue;
    for (const giant of [false, true]) { const n = giant ? Math.min(3, F.familySize(7, b)) : F.familySize(7, b); for (let v = 0; v < n; v++) { const S = F.speciesFor(7, b, {}, v, giant); if (S) out.push(S); } }
  }
  return out;
}
const isLeaf = id => { const d = BLOCKS[id]; return !!d && (d.leaves === true || /_leaves(_\d+)?$/.test(d.name)); };
const key = (x, y, z) => x + ',' + y + ',' + z;
const N6 = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];

test('every species x age: settled, inside its extent, bounded size', () => {
  const list = speciesSet();
  assert.ok(list.length > 40, 'species ' + list.length);
  let models = 0;
  for (const S of list) for (const [, a] of F.AGES) {
    if (S.giant && a > 1.3) continue;
    const c = G.ageSpecies(S, a === 1 ? 1.0001 : a), ext = S.giant ? G.GEXTENT : G.EXTENT;
    const m = G.buildModel(c, mulberry(seedFromString(S.key + a)), { roots: true, ext });
    const fl = G.flatModel(m), V = new Map();
    for (let i = 0; i < fl.length; i += 5) { V.set(key(fl[i], fl[i + 1], fl[i + 2]), [fl[i + 3], fl[i + 4]]); assert.ok(Math.abs(fl[i]) <= ext && Math.abs(fl[i + 2]) <= ext, S.name + ' outside extent'); }
    assert.ok(V.size <= (S.giant ? 14000 : 3500), `${S.name} a${a}: ${V.size} voxels`);
    if (S.shape === 'mushroom') continue;
    // wood: one ground-connected structure
    const wood = [...V].filter(([, v]) => v[1]).map(([k]) => k), seen = new Set(wood.filter(k => +k.split(',')[1] <= 0));
    let q = [...seen];
    while (q.length) { const nq = []; for (const k of q) { const [x, y, z] = k.split(',').map(Number); for (const [dx, dy, dz] of N6) { const n = key(x + dx, y + dy, z + dz), v = V.get(n); if (v && v[1] && !seen.has(n)) { seen.add(n); nq.push(n); } } } q = nq; }
    assert.equal(seen.size, wood.length, `${S.name} a${a}: ${wood.length - seen.size} floating wood voxels`);
    // leaves: a log within 6 leaf steps (leaf decay never fires on a fresh tree)
    const dist = new Map(); q = [...seen];
    for (let d = 1; d <= 6 && q.length; d++) { const nq = []; for (const k of q) { const [x, y, z] = k.split(',').map(Number); for (const [dx, dy, dz] of N6) { const n = key(x + dx, y + dy, z + dz), v = V.get(n); if (v && !v[1] && isLeaf(v[0]) && !dist.has(n)) { dist.set(n, d); nq.push(n); } } } q = nq; }
    const leaves = [...V].filter(([, v]) => !v[1] && isLeaf(v[0])).length;
    assert.equal(dist.size, leaves, `${S.name} a${a}: ${leaves - dist.size} floating leaves`);
    models++;
  }
  assert.ok(models > 200, 'models ' + models);
});

test('older trees are bigger; giants dwarf mature trees', () => {
  const S = F.speciesFor(7, 'forest', {}, 0), size = a => G.buildModel(G.ageSpecies(S, a === 1 ? 1.0001 : a), mulberry(5)).m.size;
  assert.ok(size(0.3) < size(0.55) && size(0.55) < size(1.25), 'age ordering');
  const g = F.speciesFor(7, 'dark_forest', {}, 0, true);
  if (g.shape !== 'mushroom') assert.ok(G.buildModel(g, mulberry(5)).height >= 20, 'giant height');
});

test('lying logs: axis variants, swapped by a quarter turn', () => {
  const S = F.speciesFor(7, 'forest', {}, 0);
  const m = G.buildModel(S, mulberry(3)), fl = G.flatModel(m);
  const lying = [];
  for (let i = 0; i < fl.length; i += 5) { const d = BLOCKS[fl[i + 3]]; if (d && d.orientBase === S.log && (d.facing === 1 || d.facing === 2)) lying.push(fl[i + 3]); }
  assert.ok(lying.length > 0, 'branches lie along x / z');
  const c0 = G.compileFlat([fl], 0, 0), c1 = G.compileFlat([fl], 1, 0);
  let n0 = 0, n1 = 0; for (const c of c0.values()) for (let i = 1; i < c.length; i += 3) if (BLOCKS[c[i]]?.facing === 2) n0++;
  for (const c of c1.values()) for (let i = 1; i < c.length; i += 3) if (BLOCKS[c[i]]?.facing === 1) n1++;
  assert.equal(n0, n1, 'along-x logs become along-z after a quarter turn');
  for (let rot = 0; rot < 4; rot++) for (const mir of [0, 1]) for (const [X, Z] of [[3, -2], [-5, 7], [0, 4]]) {   // unorient inverts the stamp orientation
    const [x, z] = G.unorient(X, Z, rot, mir), c = G.compileFlat([new Int32Array([x, 0, z, 1, 1])], rot, mir);
    assert.ok(c.has(G.colKey(X, Z)), `rot ${rot} mir ${mir}`);
  }
});
// real-worldgen border agreement and the time budget: test/flora-trees.slow.mjs

test('tree tiles: undersides on crown bottoms, needle carpets for conifers, ids 30700-30799', async () => {
  const L = await import('../src/flora/litter.js');
  for (const id of [...Object.values(F.LITTER), ...L.UNDER.values()]) { const d = BLOCKS[id]; assert.ok(id >= 30700 && id <= 30799 && d && d.orient === false, d?.name); assert.ok(Array.isArray(d.drops), d.name); }
  const fir = BLOCKS[L.UNDER.get(F.FAMILY.fir.leaves)];
  assert.ok(fir.leaves === true && isLeaf(fir.id) && fir.shearDrop === F.FAMILY.fir.leaves && fir.drops.length >= 1);
  assert.ok(L.litterFor('fir', 0, 0) === F.LITTER.fir_needle_carpet && L.litterFor('oak', 0, 0) !== F.LITTER.needle_carpet);
  const S = F.speciesFor(7, 'forest', {}, 0), m = G.buildModel(S, mulberry(3));
  let under = 0, misplaced = 0;
  const has = (x, y, z) => ((m.m.get(((y + 32) << 12) | ((x + 32) << 6) | (z + 32)) ?? 0) & 7) >= 2;   // leaf or wood below (hanging vines / fruit are fine)
  for (const [k, v] of m.m) if (BLOCKS[v >> 3].underOf) { under++; const y = (k >> 12) - 32, x = ((k >> 6) & 63) - 32, z = (k & 63) - 32; if (has(x, y - 1, z)) misplaced++; }
  assert.ok(under > 10, 'undersides ' + under);
  assert.equal(misplaced, 0, 'undersides only where no leaf or wood is below');
});

test('water trees: mangroves in shallow water stand on prop roots reaching the bed', () => {
  let S = null; for (let v = 0; v < 8 && !S; v++) { const q = F.speciesFor(7, 'swamp', {}, v); if (q && q.family === 'mangrove' && q.shape !== 'shrub' && q.shape !== 'mushroom') S = q; }
  if (!S) for (let v = 0; v < 8 && !S; v++) { const q = F.speciesFor(7, 'mangrove_swamp', {}, v); if (q && q.family === 'mangrove' && q.shape !== 'shrub') S = q; }
  assert.ok(S, 'a mangrove species');
  const m = G.buildModel(S, mulberry(11), { wet: 3, roots: false }), fl = G.flatModel(m);
  let bed = 0, high = 0;
  for (let i = 0; i < fl.length; i += 5) { if (!fl[i + 4] || !/_log$/.test(BLOCKS[fl[i + 3]].name)) continue; const r = Math.hypot(fl[i], fl[i + 2]); if (fl[i + 1] <= -1 && r >= 2) bed++; if (fl[i + 1] >= 4 && r >= 1.5 && r <= 4) high++; }
  assert.ok(bed >= 3, 'prop roots reach the bed away from the trunk: ' + bed);
  assert.ok(high > 0, 'roots start above a 3-deep water surface');
});
