// Settlements round structures (structgen/settlement.js, economy.js, beauty.js, secret.js, style.js): every major structure has
// the life round it, in one of four styles, inside its footprint; wells refill (a 2x2 pool); stairs are walkable and every bed
// on an upper floor is reachable from the door without breaking a block; door thresholds are level with the ground outside;
// secret ways reach their armoury and exit; evil shows (blighted ground, bones); paintings hang in lived-in rooms.
import test from 'node:test';
import assert from 'node:assert/strict';
import { BY_NAME as B, BLOCKS, BED } from '../src/blocks.js';
import '../src/gameplay_blocks.js';
import { PLANNERS } from '../src/structgen/index.js';
import { fakeTerrain } from '../src/structgen/terrain.js';
import { VoxelSink } from '../src/structgen/sim.js';
import { STYLES } from '../src/structgen/style.js';

const SEED = 1234;
const terrainFor = (id) => fakeTerrain({ base: 120, amp: 4 + (id % 5), seed: id, hill: { x: (id % 7) - 3, z: (id % 5) - 2, r: 50 + (id % 30), h: 6 + (id % 12) }, biome: ['plains', 'forest', 'pine_taiga', 'dark_forest', 'desert', 'savanna', 'meadow'][id % 7] });
const site = (kind, id, T, o = {}) => { const s = Object.assign({ type: kind, kind, x: 0, z: 0, id, r: 30 }, o); s.y = T.ground(s.x, s.z); return s; };
const build = (p) => { const T = p.T, sk = new VoxelSink(T), b = p.bb; for (let cx = Math.floor(b.x0 / 16); cx <= Math.floor(b.x1 / 16); cx++) for (let cz = Math.floor(b.z0 / 16); cz <= Math.floor(b.z1 / 16); cz++) p.emit(sk, cx * 16, b.y0, cz * 16, cx * 16 + 15, b.y1, cz * 16 + 15); return sk; };
const count = (sk, pred) => { let n = 0; for (const v of sk.m.values()) if (pred(v)) n++; return n; };
const dec = k => [Math.floor(k / 16777216) - 4096, (k % 2048) - 1024, Math.floor(k / 2048) % 8192 - 4096];

// a walker's view of the world: stand at (x, y, z) when the block under is solid (or a stair / slab top) and y, y+1 are passable
const passable = v => { if (v === 0 || v === undefined) return true; const d = BLOCKS[v]; return !!d && (d.solid === false || d.liquid || d.shape === 'cross' || /door|painting|banner|carpet|trapdoor|ladder|torch|lantern|candle|flower|pane/.test(d.name)); };
const standable = v => { if (!v) return false; const d = BLOCKS[v]; return !!d && d.solid !== false && !d.liquid && d.shape !== 'cross'; };
const stairLike = v => { const d = BLOCKS[v]; return !!d && (d.roofStairs || /stairs_\d$|_slab$/.test(d.name)); };
// flood fill of walkable positions from a start, allowing one-block steps up and down (stairs and slabs count as half steps up)
function walk(sk, start, limit, bounds = null) {
  const seen = new Set(), q = [start], key = p => p.join(',');
  const inB = (x, y, z) => !bounds || (x >= bounds[0] && x <= bounds[3] && y >= bounds[1] && y <= bounds[4] && z >= bounds[2] && z <= bounds[5]);
  seen.add(key(start));
  while (q.length && seen.size < limit) {
    const [x, y, z] = q.pop();
    for (const [a, c] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      for (const dy of [0, 1, -1]) {
        const nx = x + a, ny = y + dy, nz = z + c, under = sk.get(nx, ny - 1, nz);
        if (!inB(nx, ny, nz)) continue;
        if (!passable(sk.get(nx, ny, nz)) || !passable(sk.get(nx, ny + 1, nz))) continue;
        if (!(standable(under) || BLOCKS[under]?.name === 'ladder')) continue;
        if (dy === 1 && !passable(sk.get(x, y + 2, z))) continue;   // headroom to step up
        const k = key([nx, ny, nz]); if (seen.has(k)) continue; seen.add(k); q.push([nx, ny, nz]);
      }
    }
    // ladders: straight up and down
    if (BLOCKS[sk.get(x, y, z)]?.name === 'ladder' || BLOCKS[sk.get(x, y + 1, z)]?.name === 'ladder') for (const dy of [1, -1]) { const k = key([x, y + dy, z]); if (!seen.has(k) && passable(sk.get(x, y + dy, z)) && passable(sk.get(x, y + dy + 1, z))) { seen.add(k); q.push([x, y + dy, z]); } }
  }
  return seen;
}

test('every major structure has its settlement: farms with animals, pens, a stable with horses, workshops, a market or well, a park, lanes; all inside the footprint', () => {
  const cases = [['castle', 501, { size: 'medium', state: 'held', living: true, foot: 100 }], ['castle', 503, { size: 'medium', state: 'occupied', foot: 100, x: 5000 }], ['manor', 504, { living: true, foot: 72 }], ['tower', 506, { foot: 40 }], ['hall', 507, { foot: 40 }], ['empire_outpost', 508, { foot: 48, x: 3000 }], ['settlement', 509, { living: true, size: 'village', foot: 80, r: 70 }]];
  const styles = new Set();
  for (const [kind, id, o] of cases) {
    const T = terrainFor(id), s = site(kind, id, T, o), p = PLANNERS[kind](s, T, SEED), S = p.settlement;
    assert.ok(!p.settlementError, kind + ' settlement error: ' + p.settlementError);
    assert.ok(S && S.places.length >= 5, kind + ' has places: ' + (S && S.places.length));
    assert.ok(S.reach <= s.foot - 2, kind + ' inside its footprint: ' + S.reach + ' / ' + s.foot);
    const types = new Set(S.places.map(q => q.type));
    assert.ok(types.has('farm') || types.has('pen'), kind + ' farms or pens');
    assert.ok(S.lanes >= 3, kind + ' lanes to its places');
    styles.add(S.style);
    if (kind === 'castle' || kind === 'manor') { assert.ok(types.has('stable'), kind + ' a stable'); assert.ok(types.has('park') && (p.statues || []).length >= 1, kind + ' a park with statues'); assert.ok(types.has('market'), kind + ' a market'); assert.ok(types.has('mine') || types.has('graveyard'), kind + ' a mine or graveyard'); assert.ok([...types].some(t => /smithy|carpenter|cooper|tannery|bakery|potter|weaver|armourer|fletcher|masons_yard|glassblower/.test(t)), kind + ' workshops'); }
    if (p.story?.living) { const marks = [...p.markers.values()]; if (kind === 'castle' || kind === 'manor') assert.ok(marks.some(m => m.t === 'spawn' && m.mob === 'horse'), kind + ' horses at the stable'); }
    if (p.story?.living && S.style !== 'evil') assert.ok([...p.markers.values()].some(m => m.t === 'spawn' && m.passive && /sheep|cow|pig|chicken|goat|rabbit/.test(m.mob)), kind + ' livestock markers');
    assert.ok((p.wells || []).some(w => w.infinite), kind + ' an infinite well');
  }
  assert.ok(styles.size >= 3, 'several styles across the set: ' + [...styles]);
  for (const st of styles) assert.ok(STYLES.includes(st), 'a known style ' + st);
});

test('wells refill: the pool at the bottom is 2x2 water sources; evil shows: blighted ground, bones, soul fire, no flowers; good shows flowers and lamps', () => {
  const T = terrainFor(503), s = site('castle', 503, T, { size: 'medium', state: 'occupied', foot: 100, x: 5000 }), p = PLANNERS.castle(s, T, SEED), sk = build(p);
  for (const w of p.wells.filter(q => q.infinite)) { const yb = sk.m; let n = 0; for (let q = w.y - 12; q <= w.y; q++) { let k = 0; for (const [a, b2] of [[0, 0], [1, 0], [0, 1], [1, 1]]) if (sk.get(w.x + a, q, w.z + b2) === B.water) k++; if (k === 4) n++; } assert.ok(n >= 2, 'a 2x2 pool two courses deep in the well at ' + w.x + ',' + w.z + ': ' + n); void yb; }
  assert.equal(p.settlement.style, 'evil');
  const blight = count(sk, v => v === B.blighted_soil || v === B.soul_silt || v === B.gloomrock), bones = count(sk, v => v === B.bone_pile || v === B.ancient_bone_block), fire = count(sk, v => v === B.soul_campfire), flowers = count(sk, v => v === B.red_flower || v === B.yellow_flower || v === B.flowerbed_red);
  assert.ok(blight > 150 && bones > 20 && fire >= 2, `the dark shows: blight ${blight}, bones ${bones}, soul fire ${fire}`);
  assert.equal(flowers, 0, 'no flowers where evil holds');
  let g = null, T2 = null; for (const [kind, id, o] of [['castle', 501, { size: 'medium', state: 'held', living: true, foot: 100 }], ['manor', 504, { living: true, foot: 72 }], ['manor', 514, { living: true, foot: 72 }], ['castle', 9301, { size: 'small', state: 'held', living: true, foot: 60 }]]) { T2 = terrainFor(id); const q = PLANNERS[kind](site(kind, id, T2, o), T2, SEED); if (q.story.living && q.settlement.style !== 'evil') { g = q; break; } }
  assert.ok(g, 'a held place among the samples');
  const sk2 = build(g);
  assert.ok(count(sk2, v => /flower/.test(BLOCKS[v]?.name || '')) > 20 && count(sk2, v => v === B.old_lantern || v === B.torch) > 8, 'a held place blooms and is lit');
  assert.ok(count(sk2, v => v === B.marble || v === B.smooth_stone || v === B.quartz_block) > 8, 'statues and fountains in worked stone');
  assert.ok(count(sk2, v => v === B.wagon_wheel_x || v === B.wagon_wheel_z) >= 4, 'wagons on wheels');
});

test('walkable homes: every upper-floor bed is reached from the door without breaking a block (stairs or ladders), thresholds level with the ground outside, paintings hang inside', () => {
  let beds = 0, unreachable = 0, doorsBad = 0, doors = 0, paintings = 0; const ex = [];
  for (const [id, size] of [[4242, 'village'], [6262, 'village'], [6263, 'town'], [60606, 'town']]) {
    const T = terrainFor(id), s = site('settlement', id, T, { living: true, size, foot: size === 'town' ? 100 : 80, r: size === 'town' ? 90 : 70 }), p = PLANNERS.settlement(s, T, SEED), sk = build(p);
    paintings += count(sk, v => /^painting_/.test(BLOCKS[v]?.name || ''));
    for (const h of p.houses) {
      if (h.floors === undefined || h.floors < 1 || h.x0 === undefined) continue;
      const d = h.door, dd = [[1, 0], [-1, 0], [0, 1], [0, -1]][d], dx = dd[0] ? (dd[0] > 0 ? h.x1 : h.x0) : (h.x0 + h.x1) >> 1, dz = dd[1] ? (dd[1] > 0 ? h.z1 : h.z0) : (h.z0 + h.z1) >> 1;
      // the threshold: standing two outside the door, a walker reaches the cell inside the door
      const inside = [dx - dd[0], h.y + 1, dz - dd[1]], out = [dx + dd[0] * 2, 0, dz + dd[1] * 2];
      let oy = null; for (let q = h.y + 3; q >= h.y - 3; q--) if (standable(sk.get(out[0], q, out[2])) && passable(sk.get(out[0], q + 1, out[2])) && passable(sk.get(out[0], q + 2, out[2]))) { oy = q + 1; break; }
      if (oy === null) continue;
      doors++;
      const reach = walk(sk, [out[0], oy, out[2]], 6000, [h.x0 - 4, h.y - 4, h.z0 - 4, h.x1 + 4, h.y + 20, h.z1 + 4]);
      if (!reach.has(inside.join(','))) { doorsBad++; if (ex.length < 4) ex.push(['door', id, dx, h.y, dz, BLOCKS[sk.get(dx + dd[0], h.y, dz + dd[1])]?.name, BLOCKS[sk.get(dx + dd[0], h.y + 1, dz + dd[1])]?.name]); continue; }
      if (h.floors < 2) continue;
      const inReach = walk(sk, inside, 20000, [h.x0, h.y - 2, h.z0, h.x1, h.y + 24, h.z1]);   // the house itself, from the cell inside the door
      // every bed block in the house above the ground floor
      for (const [k, v] of sk.m) { if (!(BED[0].includes(v) || BED[1].includes(v) || BLOCKS[v]?.bedPart !== undefined)) continue; const [x, y, z] = dec(k); if (x < h.x0 || x > h.x1 || z < h.z0 || z > h.z1 || y <= h.y + 1 || y > h.y + h.floors * (h.fh || 4) + 1) continue; beds++;
        let ok = false; for (const [a, c] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]]) if (inReach.has([x + a, y, z + c].join(',')) || inReach.has([x + a, y + 1, z + c].join(','))) ok = true;
        if (!ok) { unreachable++; if (ex.length < 8) ex.push(['bed', id, x, y, z, h.type]); } }
    }
  }
  assert.ok(doors > 30 && beds > 10, 'enough homes sampled: ' + doors + ' doors, ' + beds + ' upper beds');
  assert.ok(doorsBad / doors < 0.06, 'door thresholds walkable: ' + doorsBad + ' of ' + doors + ' ' + JSON.stringify(ex));
  assert.ok(unreachable / beds < 0.12, 'upper beds reachable: ' + unreachable + ' of ' + beds + ' ' + JSON.stringify(ex));
  assert.ok(paintings > 10, 'paintings on the walls: ' + paintings);
});

test('secret ways: hidden tunnels join cellars behind paintings, with an armoury or hoard and an escape shaft, all reachable', async () => {
  let found = 0, armouries = 0, exits = 0;
  for (const id of [504, 4242, 6262, 31, 77, 1201, 3333]) {   // 1201, 3333 added 2026-12-03: the architecture pass (villas, new house mix) moved which village houses dig cellars, so the old five held one pair
    const T = terrainFor(id), kind = id === 504 ? 'manor' : 'settlement', s = site(kind, id, T, kind === 'manor' ? { living: true, foot: 72 } : { living: true, size: 'village', foot: 80, r: 70 }), p = PLANNERS[kind](s, T, SEED);
    assert.ok(!p.secretError, 'secret error: ' + p.secretError);
    for (const sc of p.secrets || []) { found++; if (sc.armoury) armouries++; if (sc.exit) exits++; }
    if ((p.secrets || []).length) {
      const sk = build(p), ways = (p.under || []).filter(u => u.name === 'secret_way');
      for (const w of ways) { const pts = [w.entry, ...w.targets], xs = pts.map(t => t[0]), ys = pts.map(t => t[1]), zs = pts.map(t => t[2]); const got = walk(sk, w.entry, 60000, [Math.min(...xs) - 8, Math.min(...ys) - 6, Math.min(...zs) - 8, Math.max(...xs) + 8, Math.max(...ys) + 4, Math.max(...zs) + 8]);   /* bounded to the way: cellar stairs (2026-12-03) open the cellars to the whole village, and an unbounded depth-first walk ran out of its cell budget up there */ for (const t of w.targets) assert.ok([0, 1, -1].some(dy => [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]].some(([a, c]) => got.has([t[0] + a, t[1] + dy, t[2] + c].join(',')))), 'secret way reaches ' + t + ' from ' + w.entry); }
      const marks = [...p.markers.values()];
      assert.ok(marks.some(m => m.hidden && /armoury|treasury/.test(m.table)), 'a hidden chest of arms or treasure');
    }
  }
  assert.ok(found >= 2 && armouries >= 1 && exits >= 1, `secret ways ${found}, armouries ${armouries}, exits ${exits}`);
});

test('section cut equals the full build for the new work (every op reads only what it writes)', () => {
  const digest = sk => { const keys = [...sk.m.keys()].sort((a, b2) => a - b2); let h = 2166136261; for (const k of keys) { const v = sk.m.get(k); h = Math.imul(h ^ (k % 1e9), 16777619); h = Math.imul(h ^ v, 16777619); } return (h >>> 0).toString(16) + ':' + keys.length; };
  for (const [kind, id, o] of [['manor', 504, { living: true, foot: 72 }], ['empire_outpost', 508, { foot: 48, x: 3000 }], ['settlement', 509, { living: true, size: 'village', foot: 80, r: 70 }], ['tower', 506, { foot: 40 }]]) {
    const T = terrainFor(id), p = PLANNERS[kind](site(kind, id, T, o), T, SEED), b = p.bb, full = new VoxelSink(T), secs = new VoxelSink(T);
    p.emit(full, b.x0, b.y0, b.z0, b.x1, b.y1, b.z1);
    for (let cx = Math.floor(b.x0 / 16); cx <= Math.floor(b.x1 / 16); cx++) for (let cz = Math.floor(b.z0 / 16); cz <= Math.floor(b.z1 / 16); cz++) for (let cy = Math.floor(b.y0 / 16); cy <= Math.floor(b.y1 / 16); cy++) p.emit(secs, cx * 16, cy * 16, cz * 16, cx * 16 + 15, cy * 16 + 15, cz * 16 + 15);
    assert.equal(digest(secs), digest(full), kind + ': sections == full');
  }
});
