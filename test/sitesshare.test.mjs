// Site cells and reaches shared from the sites worker (src/sitesworker.js share, src/structures.js adoptShared; 2026-12-03).
// The real sites worker (a worker thread) warms a box as sitescan.js sitewarm does; its reply must arrive (it failed
// with "could not be cloned" whenever the box held a planned structure) and its broadcast on 'ew-sites' must carry
// pristine cells and reaches. A generator that adopts them must make the very same sections as one that derives
// everything itself, and must not plan a structure only to learn its reach.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Worker } from 'node:worker_threads';
await import('../src/blocks.js'); await import('../src/gameplay_blocks.js');
const { WorldGen } = await import('../src/worldgen.js');
const { SITES_CHANNEL } = await import('../src/structures.js');

const BOOT = `const { parentPort, workerData } = require('node:worker_threads');
globalThis.self = globalThis; globalThis.onmessage = null; globalThis.postMessage = (m, t) => parentPort.postMessage(m, t);
import(workerData.url).then(() => parentPort.on('message', (d) => globalThis.onmessage && globalThis.onmessage({ data: d })));`;
const SEED = 921958034, X = -1330, Z = 1000, R = 96;

function warm() {
  return new Promise((resolve, reject) => {
    const w = new Worker(BOOT, { eval: true, workerData: { url: new URL('../src/sitesworker.js', import.meta.url).href } });
    const bc = new BroadcastChannel(SITES_CHANNEL);
    let reply = null, shared = null;
    const done = () => { if (reply && shared) { bc.close(); w.terminate(); resolve({ reply, shared }); } };
    bc.onmessage = (e) => { shared = e.data; done(); };
    w.on('message', (m) => { reply = m; if (m.err) { bc.close(); w.terminate(); resolve({ reply, shared: null }); } else done(); });
    w.on('error', reject);
    w.postMessage({ id: 1, warm: true, seed: SEED, imported: null, dim: 0, x0: X - R, z0: Z - R, x1: X + R, z1: Z + R });
  });
}
const fnv = (s) => { if (!s) return 'n'; if (s.uniform !== undefined) return 'u' + s.uniform; let h = 0x811c9dc5; for (let i = 0; i < s.length; i++) { h ^= s[i] & 255; h = Math.imul(h, 0x01000193); h ^= s[i] >>> 8; h = Math.imul(h, 0x01000193); } return (h >>> 0).toString(16); };
function sections(g) {
  const out = [];
  for (let cx = Math.floor((X - 40) / 16); cx <= Math.floor((X + 40) / 16); cx += 2) for (let cz = Math.floor((Z - 40) / 16); cz <= Math.floor((Z + 40) / 16); cz += 2) {
    const top = Math.floor(g.sectionTop(0, cx, cz) / 16);
    for (let cy = top; cy >= top - 3; cy--) out.push(fnv(g.generateSection(0, cx, cy, cz)));
  }
  return out;
}

test('sites worker: the warm reply arrives and the broadcast carries pristine cells and reaches', { timeout: 300000 }, async () => {
  const { reply, shared } = await warm();
  assert.equal(reply.err, null, 'warm reply failed: ' + reply.err);
  assert.ok(reply.entries.length > 0, 'no entries');
  assert.ok(shared && shared.entries.length > 0 && shared.reach.length > 0, 'no broadcast');
  for (const [, v] of shared.entries) if (v && typeof v === 'object') assert.equal(v.plan, undefined, 'a shared site carries its plan');
  // adopted = derived: the same sections, and the reaches come from the share instead of plans
  const a = new WorldGen(SEED), b = new WorldGen(SEED);
  const n = a.st.adoptShared(shared);
  assert.ok(n > 0, 'nothing adopted');
  assert.equal(a.st.adoptShared({ ...shared, seed: SEED + 1 }), 0, 'another seed must not be adopted');
  const ha = sections(a), hb = sections(b);
  assert.deepEqual(ha, hb, 'adopting the shared cells changed the world');
});
