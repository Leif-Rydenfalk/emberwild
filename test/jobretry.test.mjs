// Worker jobs never leave holes or stuck in-flight counts (real worker.js message path):
//  - worldgen's column LRU outlives its FIFO surface record after 512 new columns ("reading 'maxTop'
//    at _slice"): the worker regenerates such a column instead of failing
//  - a job that throws is retried (twice) and then loads; one that always throws still gets answered
//    (skip), so main's in-flight count returns to zero
import test from 'node:test';
import assert from 'node:assert/strict';
import '../src/blocks.js';
import '../src/gameplay_blocks.js';
import * as W from '../src/worldgen.js';

const out = []; globalThis.onmessage = null; globalThis.postMessage = (m) => out.push(m);
await import('../src/worker.js');
const send = (m) => globalThis.onmessage({ data: m });
const answers = (cx, cz) => out.filter(m => (m.t === 'mesh' || m.t === 'skip') && m.cx === cx && m.cz === cz);
const until = (f, ms = 60000) => new Promise((r, j) => { const t0 = Date.now(); const iv = setInterval(() => { if (f()) { clearInterval(iv); r(); } else if (Date.now() - t0 > ms) { clearInterval(iv); j(new Error('timeout')); } }, 2); });
send({ t: 'init', seed: 7, core: 'js', lv: false }); send({ t: 'dim', dim: 0 });

test('a hot column whose surface record was evicted still loads (no maxTop failure)', async () => {
  // catch the worker's own generator instance
  const P = W.WorldGen.prototype, orig = P.generateSection; let wg = null;
  P.generateSection = function (...a) { wg = this; return orig.apply(this, a); };
  try {
    out.length = 0;
    send({ t: 'load', dim: 0, cx: 0, cz: 0, p: 0, list: [3], data: [3], gen: 1, force: true });
    await until(() => answers(0, 0).length);
    assert.ok(wg, 'worker generator seen');
    // play: 512+ new columns while column 0,0 stays in use (fresh in the column LRU)
    for (let i = 1; i <= 515; i++) { orig.call(wg, 0, 1000 + i, 3, 7); wg._column(0, 0, 0); }
    assert.ok(wg._cols.has('0:0:0') && !wg._surfCache.has(0), 'column cached, its surface record evicted');
    assert.throws(() => orig.call(wg, 0, 0, 5, 0), /maxTop/, 'worldgen alone fails on it');
    out.length = 0;
    send({ t: 'load', dim: 0, cx: 0, cz: 0, p: 0, list: [3, 4], data: [3, 4], gen: 1, force: true });
    await until(() => answers(0, 0).length);
    assert.equal(out.filter(m => m.t === 'error').length, 0, 'no job failed: ' + (out.find(m => m.t === 'error')?.msg || ''));
    assert.equal(answers(0, 0)[0].t, 'mesh');
    assert.ok(answers(0, 0)[0].data[4], 'the new section came back');
  } finally { P.generateSection = orig; }
});

test('a throwing job is retried and loads; one that always throws is still answered', async () => {
  const P = W.WorldGen.prototype, orig = P.generateSection;
  let fails = 0;
  P.generateSection = function (dim, cx, cy, cz) {
    if (cx === 50 && cz === 50 && fails < 3) { fails++; throw new TypeError("Cannot read properties of undefined (reading 'maxTop')"); }
    if (cx === 60 && cz === 60) throw new Error('always');
    return orig.call(this, dim, cx, cy, cz);
  };
  try {
    out.length = 0;
    send({ t: 'load', dim: 0, cx: 50, cz: 50, p: 0, list: [3], data: [3], gen: 1, force: true });
    send({ t: 'load', dim: 0, cx: 60, cz: 60, p: 0, list: [3], data: [3], gen: 1, force: true });
    await until(() => answers(50, 50).length && answers(60, 60).length);
    const a = answers(50, 50);
    assert.equal(a.length, 1, 'exactly one answer per job (in-flight count stays exact)');
    assert.equal(a[0].t, 'mesh', 'retried job loaded');
    assert.ok(a[0].data[3], 'with its blocks');
    const b = answers(60, 60);
    assert.equal(b.length, 1); assert.equal(b[0].t, 'skip', 'hopeless job answered with a skip');
    assert.ok(out.some(m => m.t === 'error' && m.cx === 60 && m.tries === 3), 'failure reported with its try count');
  } finally { P.generateSection = orig; }
});
