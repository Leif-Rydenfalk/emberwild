// House parts (src/structgen/additions.js): every module, from every side, on flat and stepped ground: nothing floats,
// nothing built is replaced, every door is reached on foot (the tower to its top), refusals say why.
import test from 'node:test';
import assert from 'node:assert/strict';
await import('../src/gameplay_blocks.js');
const { BLOCKS, BY_NAME: B } = await import('../src/blocks.js');
const A = await import('../src/structgen/additions.js');

const K = (x, y, z) => x + ',' + y + ',' + z;
function world(height = () => 10) {
  const m = new Map();
  const ground = (x, y, z) => (y > height(x, z) ? 0 : y === height(x, z) ? B.grass : B.dirt);
  return { m, height, get: (x, y, z) => m.get(K(x, y, z)) ?? ground(x, y, z), set: (x, y, z, id) => m.set(K(x, y, z), id) };
}
function house(w) { for (let x = -3; x <= 3; x++) for (let z = -3; z <= 3; z++) for (let y = 11; y <= 18; y++) if (Math.abs(x) === 3 || Math.abs(z) === 3) w.set(x, y, z, B.oak_planks); }
const FACES = [[1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1]];
const apply = (w, r) => { for (let i = 0; i < r.cells.length; i += 4) w.set(r.cells[i], r.cells[i + 1], r.cells[i + 2], r.cells[i + 3]); };
const open = (id) => { const d = BLOCKS[id]; return id === 0 || !!d.door || !!d.bed || !d.solid && !d.liquid || /torch/.test(d.name); };
const stand = (w, x, y, z) => { const d = BLOCKS[w.get(x, y - 1, z)]; return d?.solid && !/fence|torch/.test(d.name) && open(w.get(x, y, z)) && open(w.get(x, y + 1, z)); };
// everywhere a walker gets to from the start: one block up (with headroom) or down at a time
function walk(w, from) {
  const seen = new Set([K(...from)]), q = [from];
  while (q.length && seen.size < 6000) {
    const [x, y, z] = q.shift();
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) for (const dy of [0, 1, -1]) {
      const n = [x + dx, y + dy, z + dz];
      if (seen.has(K(...n)) || Math.abs(n[0]) > 30 || Math.abs(n[2]) > 30 || !stand(w, ...n)) continue;
      if (dy === 1 && !open(w.get(x, y + 2, z))) continue;
      if (dy === -1 && !open(w.get(n[0], n[1] + 2, n[2]))) continue;
      seen.add(K(...n)); q.push(n);
    }
  }
  return seen;
}
// every placed block hangs together with the ground (or the house) through blocks
function floating(w, r) {
  const solidAt = (x, y, z) => w.get(x, y, z) !== 0, bad = [];
  const rooted = new Set();
  const all = [];
  for (let i = 0; i < r.cells.length; i += 4) if (r.cells[i + 3]) all.push([r.cells[i], r.cells[i + 1], r.cells[i + 2]]);
  const mine = new Set(all.map((c) => K(...c)));
  const N = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
  const q = all.filter(([x, y, z]) => N.some(([a, b, c]) => !mine.has(K(x + a, y + b, z + c)) && solidAt(x + a, y + b, z + c)));
  for (const c of q) rooted.add(K(...c));
  while (q.length) { const [x, y, z] = q.pop(); for (const [a, b, c] of N) { const k = K(x + a, y + b, z + c); if (mine.has(k) && !rooted.has(k)) { rooted.add(k); q.push([x + a, y + b, z + c]); } } }
  for (const c of all) if (!rooted.has(K(...c))) bad.push(c);
  return bad;
}
const stepped = (x, z) => 10 + (((x > 4) | 0) - ((z < -6) | 0));
const anchor = (face, y = 12) => [face[0] * 3, y, face[2] * 3];

test('every module, from every side, on flat and stepped ground', () => {
  for (const kind of A.ADDITION_NAMES) for (const face of FACES) for (const [t, h] of [['flat', () => 10], ['stepped', stepped]]) {
    const w = world(h); house(w);
    const before = (x, y, z) => w.get(x, y, z);
    const at = anchor(face, kind === 'balcony' ? 15 : 12), r = A.planAddition(kind, { get: before, at, face });
    const tag = `${kind} ${face} ${t}`;
    assert.ok(!r.why, tag + ': ' + r.why);
    for (let i = 0; i < r.cells.length; i += 4) { const now = w.get(r.cells[i], r.cells[i + 1], r.cells[i + 2]); assert.ok(A.isSoft(now) || A.isNatural(now), `${tag} replaces ${BLOCKS[now].name}`); }
    apply(w, r);
    assert.deepEqual(floating(w, r), [], tag + ' floats');
    const start = [face[0] * 14 + 14 * Math.abs(face[2]), 0, face[2] * 14 + 14 * Math.abs(face[0])];
    start[1] = h(start[0], start[2]) + 1;
    const got = [...walk(w, start)].map((k) => k.split(',').map(Number));
    const inBox = ([x, , z]) => x > r.box.x0 && x < r.box.x1 && z > r.box.z0 && z < r.box.z1;
    if (kind === 'barn' || kind === 'bedroom' || kind === 'granary') assert.ok(got.some((p) => inBox(p) && [2, 3, 4].some((q) => !open(w.get(p[0], p[1] + q, p[2])))), tag + ': the room is not reached');
    if (kind === 'tower') assert.ok(got.some((p) => inBox(p) && p[1] === r.box.y + 9), tag + ': the top is not reached ' + Math.max(...got.map((p) => p[1] - r.box.y)));
    if (kind === 'balcony') assert.ok(got.some((p) => p[1] === at[1] + 1 && Math.max(Math.abs(p[0] - at[0]), Math.abs(p[2] - at[2])) <= 2), tag + ': the balcony is not reached');
    assert.ok(r.need.wood + r.need.stone > 5, tag + ' costs something');
  }
});

test('asked on the ground it faces whoever asked; water, a building or a cliff are refused with a reason', () => {
  const w = world();
  const r = A.planAddition('well', { get: w.get, at: [0, 10, 0], face: [0, 1, 0], from: [0, 11, -5] });
  assert.ok(r.box.z0 >= -3 && r.box.z1 <= 3, JSON.stringify(r.box));
  const wet = world(); for (let x = -9; x <= 9; x++) for (let z = 1; z <= 9; z++) wet.set(x, 10, z, B.water);
  assert.match(A.planAddition('barn', { get: wet.get, at: [0, 11, 0], face: [0, 0, 1] }).why, /water/);
  const built = world(); built.set(0, 10, 6, B.oak_planks);
  assert.match(A.planAddition('barn', { get: built.get, at: [0, 11, 0], face: [0, 0, 1] }).why, /built/);
  const cliff = world((x, z) => (z > 5 ? 16 : 10));
  assert.ok(A.planAddition('tower', { get: cliff.get, at: [0, 11, 0], face: [0, 0, 1] }).why);
  assert.match(A.planAddition('balcony', { get: w.get, at: [0, 10, 0], face: [0, 1, 0] }).why, /wall/);
  assert.ok(A.planAddition('castle', { get: w.get, at: [0, 10, 0] }).why);
});

test('nothing of anybody is built over: torches, crops, saplings, rails, empty piles, and ground somebody laid', () => {
  const o = { at: [0, 11, 0], face: [0, 0, 1] };
  const plain = A.planAddition('barn', { get: world().get, ...o });
  assert.ok(!plain.why);
  for (const name of ['torch', 'wheat_2', 'oak_sapling', 'old_lantern', 'mine_track', 'glimmer_trace', 'woodpile']) {
    const w = world(); w.set(0, 11, 6, B[name]);
    assert.match(A.planAddition('barn', { get: w.get, ...o }).why || '', /placed|built|in the way/, name);
  }
  const wild = world(); wild.set(0, 11, 6, B.tall_grass); wild.set(1, 11, 6, B.red_flower); wild.set(2, 11, 6, B.snow_layer_2);
  assert.ok(!A.planAddition('barn', { get: wild.get, ...o }).why, 'wild growth is cleared');
  for (const name of ['stone', 'dirt', 'sand', 'gravel']) {
    const w = world(); w.set(0, 11, 6, B[name]);
    const r = A.planAddition('barn', { get: w.get, theirs: (x, y, z) => x === 0 && y === 11 && z === 6, ...o });
    assert.match(r.why || '', /you put/, name);
  }
});
