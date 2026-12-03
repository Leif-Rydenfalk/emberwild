// Live bugs from saves/errors.jsonl (v0.53.100-134) and Leif's 2026-11-30 reports (README backlog, commits c300b09 and
// c314790), each reproduced here first: the arcana voice crash, the worker bundles, the 413 on /api/metrics, the closing
// IndexedDB connection on save, the relic claims, and (todo, render work) log lighting and plants on the foliage system.
// Write-up: docs/CLAUDE-OPS1-BUGFIXES-ce019156.md.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import path from 'path';

const root = path.resolve(new URL('..', import.meta.url).pathname);

// ---------------------------------------------------------------- audio arcana: null voice
// errors.jsonl, 27 reports v0.53.74-134: "audio arcana TypeError: Cannot read properties of null (reading 't') at
// jt.play". A.voice() returns null when the voice pool is full; the guard after it sat inside the line's comment.
test('arcana: a full voice pool skips the sound instead of throwing', async () => {
  const { ArcanaScape } = await import('../src/audio/arcana.js');
  let sampled = 0;
  const A = {
    ctx: {}, now: () => 100, ambience: { env: {}, around: () => ({ x: 1, y: 2, z: 3 }) },
    voice: () => null, sample() { sampled++; }, done() {},
  };
  const s = new ArcanaScape(A);
  assert.doesNotThrow(() => s.play('mote', {}, 0.6));
  assert.equal(s.play('breath', {}, 0.6), false, 'no voice: nothing played');
  assert.equal(sampled, 0);
  assert.equal(s.n, 0);
  // with a voice it still plays
  A.voice = () => ({ t: 5 });
  assert.equal(s.play('mote', {}, 0.6), true);
  assert.equal(sampled, 1);
});

// ---------------------------------------------------------------- worker bundles
// errors.jsonl v0.53.115 and v0.53.134: "worker failed to load dist/acousticsworker.js" / "dist/sitesworker.js". The
// files are built; the loads failed on pages older than the pruned _iter versions (30 246 s into a session) and through
// the proxy while the upstream was down. This guards the build so the two bundles never drop out of it.
test('build: the acoustics and sites workers are entry points and kept as own outputs', () => {
  const src = fs.readFileSync(path.join(root, 'server/build.mjs'), 'utf8');
  for (const f of ['src/sitesworker.js', 'src/audio/acousticsworker.js']) {
    assert.ok(src.includes(`'${f}'`), f + ' is an esbuild entry point');
    assert.ok(fs.existsSync(path.join(root, f)), f + ' exists');
  }
  const own = src.match(/const own = (\/.*\/);/)[1];
  for (const n of ['sitesworker.js', 'acousticsworker.js']) assert.ok(eval(own).test(n), n + ' counts as this build\'s own output');
  // the pages construct them relative to their module, which esbuild resolves to dist/<name>.js
  assert.match(fs.readFileSync(path.join(root, 'src/sitescan.js'), 'utf8'), /new URL\('\.\/sitesworker\.js', import\.meta\.url\)/);
  assert.match(fs.readFileSync(path.join(root, 'src/audio/acousticsbridge.js'), 'utf8'), /new URL\('\.\/acousticsworker\.js', import\.meta\.url\)/);
});

// ---------------------------------------------------------------- 413 /api/metrics
// errors.jsonl: 8 x "413 /api/metrics" (to v0.53.134). The server caps a metrics post at 16 384 bytes
// (server/src/main.rs snapshot_api); a long session's perf sample (mboot.wboot per worker, spikes, progNew) grew past it.
test('metrics: an oversized sample is trimmed under the server cap, the small fields kept', async () => {
  const { fitMetrics, METRICS_CAP } = await import('../src/metricspost.js');
  const rs = fs.readFileSync(path.join(root, 'server/src/main.rs'), 'utf8');
  assert.equal(METRICS_CAP, +rs.match(/"\/api\/metrics", _\) => \("metrics", \d+, ([\d_]+)usize/)[1].replace(/_/g, ''), 'client cap = server cap');
  const wboot = Array.from({ length: 6 }, (_, i) => ({ modules: 1000 + i, prog: { gens: 200, genMs: 9000, at: '-28,15,49', t: 91000 }, init: 17000, worldgen: 17100, core: 18000, firstJob: 19000, firstMesh: 28000, pad: 'x'.repeat(3000) }));
  const s = { t: 1, ver: 'v0.53.134', fps: 18.9, p50: 50.4, mboot: { wboot, playable: 246757 }, spikes: { worst: 'y'.repeat(6000) }, small: 1 };
  assert.ok(JSON.stringify(s).length > METRICS_CAP, 'the sample is over the cap as sent today');
  const body = fitMetrics(s);
  assert.ok(body.length <= METRICS_CAP, `trimmed to ${body.length}`);
  const o = JSON.parse(body);
  assert.equal(o.ver, 'v0.53.134'); assert.equal(o.fps, 18.9); assert.equal(o.small, 1);
  assert.deepEqual(o.trimmed, ['mboot'], 'only the biggest field went, and it is named');
  assert.equal(fitMetrics({ a: 1 }), '{"a":1}', 'a normal sample is untouched');
  // both posters go through it
  for (const f of ['src/perf.js', 'src/audio.js']) {
    const t = fs.readFileSync(path.join(root, f), 'utf8');
    assert.ok(t.includes('postMetrics('), f + ' posts through postMetrics');
    assert.ok(!/fetch\(?.?\('\/api\/metrics'/.test(t), f + ' has no raw metrics fetch left');
  }
});

// ---------------------------------------------------------------- IndexedDB connection closing
// errors.jsonl v0.53.46-103: unhandled rejection "Failed to execute 'transaction' on 'IDBDatabase': The database
// connection is closing." at saveWorld: save.js cached one connection forever, and the browser can close it under us.
function fakeIDB() {
  const opened = [];
  const mkDb = () => {
    const stores = { worlds: new Map(), chunks: new Map() }, d = { closing: false, onclose: null, onversionchange: null };
    d.close = () => { d.closing = true; };
    d.transaction = (names) => {
      if (d.closing) { const e = new Error("Failed to execute 'transaction' on 'IDBDatabase': The database connection is closing."); e.name = 'InvalidStateError'; throw e; }
      const t = { oncomplete: null, onerror: null, onabort: null, error: null };
      t.objectStore = (n) => ({ put(v, k) { stores[n].set(k ?? v.name, v); return {}; }, getAll() { const r = { result: [...stores[n].values()] }; queueMicrotask(() => r.onsuccess?.()); return r; } });
      setTimeout(() => t.oncomplete?.(), 0);
      return t;
    };
    return d;
  };
  return {
    opened,
    open() { const r = { result: null }; setTimeout(() => { r.result = mkDb(); opened.push(r.result); r.onsuccess?.(); }, 0); return r; },
  };
}
test('save: a connection the browser closed is replaced, the save lands', async () => {
  const idb = fakeIDB(); globalThis.indexedDB = idb;
  const S = await import('../src/save.js?idb-closing');   // a fresh module: its own cached connection
  await S.saveWorld({ name: 'w', seed: 1 });
  assert.equal(idb.opened.length, 1);
  idb.opened[0].close();                         // the browser closes it (no close event seen yet)
  await assert.doesNotReject(S.saveWorld({ name: 'w', seed: 2 }), 'the save retries on a fresh connection');
  assert.equal(idb.opened.length, 2);
  const ws = await S.listWorlds();
  assert.equal(ws.length, 1);
  // a forced close event drops the cached connection up front
  idb.opened[1].onclose();
  await S.saveWorld({ name: 'w', seed: 3 });
  assert.equal(idb.opened.length, 3);
  delete globalThis.indexedDB;
});

// ---------------------------------------------------------------- Leif 2026-11-30: shrines and holy relics
// report 102303-754: "I want shrines and holy relics: when you go to them they give you power once you claim it. You get
// XP by exploring and learning from these holy relics, and also evil, deadly hell relics and sites." (slice 1 in
// src/systems/parity/claims.js, its own suite test/claims.test.mjs). Here: the README table is what the code gives, and
// the core promise (power once, XP, holy and hell) holds.
test('relics: the README table matches the code; a claim gives XP and power once', async () => {
  await import('../src/gameplay_blocks.js'); await import('../src/content/index.js');
  const { RELICS, claimRelic, boonLevel } = await import('../src/systems/parity/claims.js');
  const readme = fs.readFileSync(path.join(root, 'README.md'), 'utf8');
  const rows = [...readme.matchAll(/^\| ([^|]+?) \| (holy|old|evil)(?:, hell)? \| (\d) \| (\d+) \|/gm)];
  assert.ok(rows.length >= 10, 'the relic table is in the README');
  const byXp = new Map(Object.entries(RELICS).map(([k, r]) => [r.xp, [k, r]]));
  for (const [, place, nature, tier, xp] of rows) {
    const hit = byXp.get(+xp); assert.ok(hit, `${place}: ${xp} XP in RELICS`);
    assert.equal(hit[1].nature, nature, place); assert.equal(hit[1].tier, +tier, place);
  }
  assert.ok(RELICS.hunger_altar.hell && RELICS.black_spire.nature === 'evil' && RELICS.sanctum.nature === 'holy');
  const p = { xp: 0, pot: null, known: new Set(), inv: [null], sel: 0, fx: { add() {} }, held() { return null; }, addXp(n) { this.xp += n; } };
  const at = { key: 'pilgrim_graves@1,2', kind: 'pilgrim_graves', relic: RELICS.pilgrim_graves, cx: 1, cy: 64, cz: 2 };
  const out = claimRelic({ ticks: 10, seed: 1, meta: {} }, p, at);
  assert.equal(out.xp, 30); assert.equal(p.xp, 30, 'XP for learning from it');
  assert.equal(boonLevel(p, 'holy'), 1, 'its power');
  assert.equal(claimRelic({ ticks: 20, seed: 1, meta: {} }, p, at), null, 'once only');
  assert.equal(p.xp, 30);
});

// ---------------------------------------------------------------- Leif 2026-11-30 14:23: render reports (open)
// 142301-770 (v0.53.112): "The log has no colour and looks gray in contrast to the leaves. The log needs to fix its
// lighting." The trunk under the crown is lit by the chunk light volume (sky light drops through every leaf block,
// filter 1, and the leaf cubes still count for AO), while the leaf field (leaffield.js) lights its own sprites from the
// brightest open neighbour: a lit crown on a dark trunk. Needs a shader change checked in the browser.
test('log lighting: a trunk under its crown is lit like the crown (Leif 142301-770)', { todo: 'render: light volume vs leaf field light, verify in the browser' }, () => {});
// 142354-376 (v0.53.112): "The plant block should USE the same foliage system as the plants and grass. All plants must use
// the same particle system like the leaves and grass." The dump's view ray ends on mossy_cobblestone (35) at
// (4, 121, 155), drawn as a plain cube; isLeaf (core/mesh-js.js) hands only *_leaves cubes to the leaf field, so no
// mossy or bush cube (cave_bush 299, mangrove_roots, moss) gets the foliage system.
test('plants on the foliage system: mossy and bush cubes drawn by the leaf / grass field (Leif 142354-376)', { todo: 'design + render: which cubes count as plants, then their sprites' }, () => {});
