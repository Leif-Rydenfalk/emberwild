import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as core from '../src/core/core.js';
import * as ch from '../src/lore/chronicle.js';
import * as rs from '../src/lore/ruinsite.js';
import { BY_NAME as B } from '../src/blocks.js';
import '../src/gameplay_blocks.js';

assert.ok(await core.ready());
const gen = (seed) => ({ seed, col: () => ({ h: 130 }) });
const chunkOf = (g, cx, cz) => { const d = new Uint16Array(16 * 16 * 384); rs.stampChunk(g, d, cx, cz); return d; };
const at = (d, ox, oz, x, y, z) => d[(x - ox) + ((z - oz) << 4) + (y << 8)];

test('lazy: nothing is computed until a chunk, tablet or chest asks', () => {
  rs._reset(); assert.equal(rs.ruinsInChunk(3, 9999, 9999).length, 0);   // computes only the 12 dynasty positions
  const t = performance.now(); for (let i = 0; i < 500; i++) rs.ruinsInChunk(77 + (i % 3), i, -i); assert.ok(performance.now() - t < 500);
});
test('ruins sit at lore coordinates, relics/hazard/inscriptions come from the chronicle', () => {
  const ws = 42; let found = 0;
  for (let i = 0; i < 12; i++) {
    const r = rs.ruinRecord(ws, i), ru = ch.ruin(ws, i), d = ch.dynasty(ws, i);
    assert.equal(r.x, Math.round(ru.x)); assert.equal(r.z, Math.round(ru.z));
    assert.equal(r.hazardKit, rs.HAZARDS[ru.hazard]); assert.deepEqual(r.relics.map(q => q.name), ch.ruinRelics(ws, i).map(q => q.name));
    assert.ok(r.pages[0].includes(d.name) && r.pages[0].includes(d.cause));
    assert.equal(rs.ruinNear(ws, r.x, r.z).dynasty, i);
    const L = rs.lootAt(ws, r.x, 140, r.z); assert.ok(L.length >= 1);
    for (const st of L.filter(q => q.dp)) { assert.equal(st.dp.length, 3); assert.ok(st.pe); }
    found++;
  }
  assert.equal(found, 12);
  assert.equal(rs.tabletAt(ws, rs.ruinRecord(ws, 0).x + 1, rs.ruinRecord(ws, 0).z).kind, 'lore_ruin');
  assert.equal(rs.lootAt(ws, 5, 140, 5 + 1e6), null);
});
test('relic items exist and every hazard block name is a real block', () => {
  for (const n of Object.values(rs.RELIC_ITEM)) assert.ok(B[n] !== undefined, n);
  for (const h of rs.HAZARDS) for (const n of h.blocks) assert.ok(B[n] !== undefined, n);
});
test('stamping: chest + tablet at the centre, deterministic across chunk borders, hazards per cause', () => {
  const causes = new Set();
  for (let ws = 1; ws < 40 && causes.size < 8; ws++) for (let i = 0; i < 12; i++) {
    const r = rs.ruinRecord(ws, i), g = gen(ws), cx = r.x >> 4, cz = r.z >> 4, ox = cx * 16, oz = cz * 16;
    const d = chunkOf(g, cx, cz);
    if (r.relicsLeft > 0 || r.sealed) assert.equal(at(d, ox, oz, r.x, 131, r.z), B.chest);
    if ((r.x + 1) >> 4 === cx) assert.equal(at(d, ox, oz, r.x + 1, 131, r.z), B.lore_tablet);
    else assert.equal(at(chunkOf(g, cx + 1, cz), ox + 16, oz, r.x + 1, 131, r.z), B.lore_tablet);
    assert.deepEqual(chunkOf(g, cx, cz), d);   // pure
    if (!causes.has(r.hazard)) {
      causes.add(r.hazard);
      const kit = r.hazardKit.blocks.map(n => B[n]); let hit = 0;
      for (let cx2 = (r.x - r.R) >> 4; cx2 <= (r.x + r.R) >> 4; cx2++) for (let cz2 = (r.z - r.R) >> 4; cz2 <= (r.z + r.R) >> 4; cz2++) { const dd = chunkOf(g, cx2, cz2); for (let k = 0; k < dd.length; k++) if (kit.includes(dd[k])) hit++; }
      assert.ok(hit > 0, 'hazard ' + r.hazardKit.name);
    }
  }
  assert.equal(causes.size, 8);
});
test('worldgen really stamps the ruin (chest at the centre, once the core is up)', async () => {
  const { WorldGen } = await import('../src/worldgen.js'); const g = new WorldGen(7);
  let ok = 0;
  for (let i = 0; i < 12 && !ok; i++) {
    const r = rs.ruinRecord(7, i); if (!(r.relicsLeft > 0 || r.sealed)) continue;
    const y = g.col(r.x, r.z).h, yy = Math.max(y, 121) + 1, sec = g.generateSection(0, r.x >> 4, yy >> 4, r.z >> 4);
    if (sec && sec.length) { assert.equal(sec[(r.x & 15) + ((r.z & 15) << 4) + ((yy & 15) << 8)], B.chest); ok++; }
  }
  assert.ok(ok >= 1);
});
