// Round 14 (Leif 2026-12-02: "not cancelling work OVER THERE when I'm over here"): a streaming job main takes back after the
// worker started it stops at its next section boundary and is answered exactly once (a skip, cancelled; what it finished may
// go out first as a partial batch), and a 'prio' message reaches started jobs too. Real worker.js message path.
import test from 'node:test';
import assert from 'node:assert/strict';
import '../src/blocks.js';
import '../src/gameplay_blocks.js';

const out = []; globalThis.onmessage = null; globalThis.postMessage = (m) => out.push(m);
await import('../src/worker.js');
const send = (m) => globalThis.onmessage({ data: m });
const finals = (id) => out.filter(m => (m.t === 'mesh' && !m.partial && m.id === id) || (m.t === 'skip' && m.id === id));
const until = (f, ms = 120000) => new Promise((r, j) => { const t0 = Date.now(); const iv = setInterval(() => { if (f()) { clearInterval(iv); r(); } else if (Date.now() - t0 > ms) { clearInterval(iv); j(new Error('timeout')); } }, 2); });
send({ t: 'init', seed: 7, core: 'js', lv: false }); send({ t: 'dim', dim: 0 });

test('a started streaming job that is cancelled stops at a section boundary and is answered once', async () => {
  out.length = 0;
  const list = [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13];
  send({ t: 'load', id: 1, dim: 0, cx: 3, cz: 3, p: 5, list, need: list, data: list, gen: 1, stream: true, vp: list.map(() => 0) });
  // the first batch (partial or final) shows the job ran; cancel right away
  await until(() => out.some(m => m.id === 1 && (m.t === 'mesh' || m.t === 'skip')));
  send({ t: 'cancel', ids: [1] });
  await until(() => finals(1).length >= 1);
  await new Promise(r => setTimeout(r, 300));   // nothing more may follow
  const f = finals(1);
  assert.equal(f.length, 1, `exactly one final answer for the id (got ${f.map(m => m.t + (m.partial ? '/partial' : '')).join(' ')})`);
  if (f[0].t === 'skip') assert.equal(f[0].cancelled, true, 'the skip says it was cancelled');
  // every section that went out as geometry was finished (no half section)
  for (const m of out) if (m.id === 1 && m.t === 'mesh') for (const cy of m.secs) assert.ok(list.includes(cy));
});

test("'prio' reaches a started job", async () => {
  out.length = 0;
  const list = [2, 3, 4, 5, 6, 7, 8, 9];
  send({ t: 'load', id: 2, dim: 0, cx: 9, cz: 9, p: 1, list, need: list, data: list, gen: 1, stream: true, vp: list.map(() => 0) });
  send({ t: 'load', id: 3, dim: 0, cx: 9, cz: 10, p: 2, list, need: list, data: list, gen: 1, stream: true, vp: list.map(() => 0) });
  await until(() => out.some(m => m.id === 2 && m.t === 'mesh'));   // job 2 started (its first batch is out)
  send({ t: 'prio', dim: 0, list: [[9, 9, 100], [9, 10, -50]] });   // the player turned: job 2 is behind now, job 3 ahead
  await until(() => finals(2).length && finals(3).length);
  // both answered exactly once, whatever order the slices gave them
  assert.equal(finals(2).length, 1); assert.equal(finals(3).length, 1);
  // job 3's final batch came no later than job 2's (the priority change took effect) unless job 2 had already finished
  const i2 = out.findIndex(m => m.id === 2 && m.t === 'mesh' && !m.partial), i3 = out.findIndex(m => m.id === 3 && m.t === 'mesh' && !m.partial);
  const before = out.slice(0, out.findIndex(m => m.id === 3 && m.t === 'mesh')).filter(m => m.id === 2 && m.t === 'mesh' && !m.partial).length;
  assert.ok(before === 1 || i3 <= i2, `job 3 (now ahead) finished at ${i3}, job 2 (now behind) at ${i2}`);
});
