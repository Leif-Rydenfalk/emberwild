// The browser's world-gen worker has no `process` and no node: modules (2026-12-03: `process.env.EW_NOFURN` in
// structgen/interior.js killed the worker on debian while every node test passed). Two checks:
//  1. static: every module the worker entry (src/worker.js) imports, transitively, uses `process` only behind a
//     `typeof process` guard and imports no `node:` / fs / path module;
//  2. dynamic: in a worker thread whose `process` global is removed before the generator loads, every structgen
//     planner plans and emits a sample site (a plan list that is undefined for some kind throws here, as it did in the browser).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { Worker } from 'node:worker_threads';

const root = path.resolve(new URL('..', import.meta.url).pathname);
function graph(entry) {
  const seen = new Set(), todo = [entry];
  while (todo.length) {
    const f = todo.pop(); if (seen.has(f) || !fs.existsSync(f)) continue; seen.add(f);
    const src = fs.readFileSync(f, 'utf8');
    for (const m of src.matchAll(/(?:import|export)\s[^'"]*?from\s*['"]([^'"]+)['"]|import\(\s*['"]([^'"]+)['"]\s*\)|^import\s+['"]([^'"]+)['"]/gm)) {
      const spec = m[1] || m[2] || m[3]; if (!spec.startsWith('.')) { if (/^(node:|fs$|path$|os$|child_process)/.test(spec)) todo.push('NODE:' + f + ':' + spec); continue; }
      todo.push(path.resolve(path.dirname(f), spec));
    }
  }
  return [...seen];
}

test('worker-safe: no unguarded process or node modules in what src/worker.js loads', () => {
  const files = graph(path.join(root, 'src/worker.js')), bad = [];
  for (const f of files) {
    if (f.startsWith('NODE:')) { bad.push(f); continue; }
    fs.readFileSync(f, 'utf8').split('\n').forEach((l, i) => {
      const code = l.replace(/\/\/.*$/, '');
      if (/(^|[^.\w$])process\s*\.\s*\w/.test(code) && !/typeof\s+process/.test(code)) bad.push(path.relative(root, f) + ':' + (i + 1) + ' ' + code.trim().slice(0, 120));
    });
  }
  assert.ok(files.length > 50, 'module graph found: ' + files.length);
  assert.deepEqual(bad, []);
});

test('worker-safe: every structgen planner runs with no process global (worker thread)', async () => {
  const code = `
    const { parentPort } = require('node:worker_threads');
    const url = ${JSON.stringify(new URL('../src/', import.meta.url).href)};
    (async () => {
      const real = globalThis.process; Object.defineProperty(globalThis, 'process', { value: undefined, configurable: true, writable: true });
      const out = [];
      try {
        await import(url + 'blocks.js'); await import(url + 'gameplay_blocks.js');
        const { PLANNERS } = await import(url + 'structgen/index.js');
        const { fakeTerrain } = await import(url + 'structgen/terrain.js');
        const { VoxelSink } = await import(url + 'structgen/sim.js');
        const T = fakeTerrain({ base: 120, amp: 4, seed: 3 });
        for (const kind of Object.keys(PLANNERS)) {
          for (const o of [{ living: true }, { living: false }]) {
            try {
              const s = Object.assign({ type: kind, kind, x: 0, z: 0, y: 121, id: 5150 + kind.length, size: kind === 'castle' ? 'medium' : kind === 'settlement' ? 'village' : undefined, state: o.living ? 'held' : 'fallen' }, o);
              const p = PLANNERS[kind](s, T, 77), sk = new VoxelSink(T), b = p.bb;
              if (b.x1 >= b.x0) p.emit(sk, b.x0, b.y0, b.z0, Math.min(b.x1, b.x0 + 47), b.y1, Math.min(b.z1, b.z0 + 47));
            } catch (e) { out.push(kind + (o.living ? ' living' : ' ruin') + ': ' + String(e && e.stack || e).split('\\n').slice(0, 3).join(' | ')); }
          }
        }
      } catch (e) { out.push('load: ' + String(e && e.stack || e).split('\\n').slice(0, 3).join(' | ')); }
      globalThis.process = real;
      parentPort.postMessage(out);
    })();`;
  const errs = await new Promise((res, rej) => { const w = new Worker(code, { eval: true }); w.once('message', m => { res(m); w.terminate(); }); w.once('error', rej); });
  assert.deepEqual(errs, []);
});
