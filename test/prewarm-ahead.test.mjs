// Plan ahead (handoff emberwild-diagnosis 2026-12-03 finding 1, fix c; Leif 2026-12-03: "currently the gameplay is shit
// because of the lag"). World.prewarmTick sends idle workers the point the player reaches in ~4 s (prewarmPoint); the
// worker plans road tiles and scene regions there (worldgen.prewarm) before any job asks. Proved here: (1) the point and
// its re-send key, (2) after prewarm the column at that point generates without planning anything new (the multi-second
// calls left the job path), while a cold generator plans there, (3) a 'prewarm' message to an idle worker plans at once.
import test from 'node:test';
import assert from 'node:assert/strict';
import '../src/blocks.js';
import '../src/gameplay_blocks.js';
const { WorldGen } = await import('../src/worldgen.js');
const { prewarmPoint } = await import('../src/world.js');

test('prewarmPoint: 4 s of horizontal velocity ahead, capped at 160 blocks, keyed by 512-block road tile', () => {
  const p = prewarmPoint({ x: 100, y: 70, z: -40 }, { x: 0.3, y: -1, z: 0 });   // 6 blocks/s along +x
  assert.equal(p.x, 124); assert.equal(p.z, -40);
  assert.equal(p.key, Math.floor((124 - 256) / 512) + ',' + Math.floor((-40 - 256) / 512));
  const still = prewarmPoint({ x: 5, y: 0, z: 5 }, null); assert.equal(still.x, 5); assert.equal(still.z, 5);
  const fast = prewarmPoint({ x: 0, y: 0, z: 0 }, { x: 2, y: 0, z: 0 });   // elytra 40 b/s -> 160, not 160 * 4
  assert.equal(Math.round(fast.x), 160); assert.equal(fast.z, 0);
  assert.equal(prewarmPoint({ x: 255, z: 0 }, null).key === prewarmPoint({ x: 257, z: 0 }, null).key, false, 'a new road tile is a new key');
});

const plans = (g) => (g.plan.tiles.get('routes')?.size || 0) + (g._scenePlans?.size || 0);
function column(g, x, z) {
  const cx = Math.floor(x / 16), cz = Math.floor(z / 16), t0 = performance.now();
  for (let cy = 9; cy >= 2; cy--) g.generateSection(0, cx, cy, cz);
  return performance.now() - t0;
}

test('after prewarm at the look-ahead point, the job there plans nothing new; cold, it does', () => {
  for (const [seed, x, z] of [[7, 1300, -2600], [42, -3100, 900]]) {
    const cold = new WorldGen(seed); const c0 = plans(cold); const coldMs = column(cold, x, z);
    assert.ok(plans(cold) > c0, `seed ${seed}: a cold job at (${x},${z}) plans regions inline (${c0} -> ${plans(cold)})`);
    const warm = new WorldGen(seed);
    const t0 = performance.now(); let n = 0; while (warm.prewarm(x, z, 4, 1, 0)) n++; const warmPlanMs = performance.now() - t0;   // as World.prewarmTick asks (sr 0)
    const w0 = plans(warm), jobMs = column(warm, x, z);
    assert.equal(plans(warm), w0, `seed ${seed}: the job after prewarm planned ${plans(warm) - w0} new road tiles / scene regions`);
    console.log(`seed ${seed} (${x},${z}): cold job ${coldMs.toFixed(0)} ms | idle prewarm ${warmPlanMs.toFixed(0)} ms in ${n + 1} slices of 4 ms budget | job after prewarm ${jobMs.toFixed(0)} ms`);
  }
});

test('a prewarm message to an idle worker plans right away (no job needed to wake it)', async () => {
  const out = []; globalThis.onmessage = null; globalThis.postMessage = (m) => out.push(m);
  await import('../src/worker.js');
  const send = (m) => globalThis.onmessage({ data: m });
  const until = (f, ms = 180000) => new Promise((r, j) => { const t0 = Date.now(); const iv = setInterval(() => { if (f()) { clearInterval(iv); r(); } else if (Date.now() - t0 > ms) { clearInterval(iv); j(new Error('timeout')); } }, 5); });
  send({ t: 'init', seed: 7, core: 'js', lv: false }); send({ t: 'dim', dim: 0 });
  const list = [4, 5, 6];   // one small job so the worker has meshed (prewarm waits for the first mesh)
  send({ t: 'load', id: 1, dim: 0, cx: 0, cz: 0, p: 1, list, need: list, data: list, gen: 1, stream: true, vp: list.map(() => 0) });
  await until(() => out.some(m => m.id === 1 && (m.t === 'mesh' || m.t === 'skip') && !m.partial));
  send({ t: 'prewarm', dim: 0, x: 1300, z: -2600, sr: 0 });
  const stat = async () => { out.length = 0; send({ t: 'wstat' }); await until(() => out.some(m => m.t === 'wstat')); return out.find(m => m.t === 'wstat').s; };
  let s = await stat(); assert.equal(s.prewarm.got, 1);
  const t0 = Date.now(); while ((s = await stat()).prewarm.at) { if (Date.now() - t0 > 180000) throw new Error('prewarm never finished'); await new Promise(r => setTimeout(r, 100)); }
  console.log(`idle worker finished the look-ahead plan in ${Date.now() - t0} ms with no job queued`);
});
