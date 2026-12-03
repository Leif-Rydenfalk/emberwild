// The sliced autosave (src/saveslice.js) writes the same world as saveWorld, a piece per budget slice: listWorlds gives
// the same meta (systems restored from their own records), loadChunks the same edits, and no step is one big clone.
import './dom-stub.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';

function fakeIDB() {
  const stores = { worlds: new Map(), chunks: new Map() }, log = [];
  const d = { onclose: null, onversionchange: null, close() {} };
  const range = (r, k) => k >= r.lo && k <= r.hi;
  d.transaction = (names) => {
    const t = { oncomplete: null, onerror: null, onabort: null, error: null }, ops = [];
    t.objectStore = (n) => ({
      put(v, k) { const c = structuredClone(v); log.push([n, k ?? v.name]); stores[n].set(k ?? v.name, c); return {}; },
      delete(k) { for (const kk of [...stores[n].keys()]) if (k && k.lo !== undefined ? range(k, kk) : kk === k) stores[n].delete(kk); return {}; },
      getAll() { const r = { result: [...stores[n].values()].map(v => structuredClone(v)) }; queueMicrotask(() => r.onsuccess?.()); return r; },
      get(k) { const r = { result: structuredClone(stores[n].get(k)) }; queueMicrotask(() => r.onsuccess?.()); return r; },
      openCursor(rg) {
        const keys = [...stores[n].keys()].filter(k => range(rg, k)).sort(); let i = 0; const r = { result: null };
        const adv = () => { const k = keys[i++]; r.result = k === undefined ? null : { key: k, value: stores[n].get(k), continue: () => queueMicrotask(adv), delete() { stores[n].delete(k); } }; r.onsuccess?.(); };
        queueMicrotask(adv); return r;
      },
    });
    setTimeout(() => t.oncomplete?.(), 0);
    return t;
  };
  return { stores, log, open() { const r = { result: null }; setTimeout(() => { r.result = d; r.onsuccess?.(); }, 0); return r; } };
}
globalThis.indexedDB = fakeIDB();
globalThis.IDBKeyRange = { bound: (lo, hi) => ({ lo, hi }) };

function game(S, Budget) {
  const mods = new Map();
  for (let i = 0; i < 300; i++) mods.set('0|' + i + ',4,0', new Map([[1, 5], [i + 2, 7], [99, 3]]));
  const big = (n) => ({ rows: Array.from({ length: 400 }, (_, i) => [n, i, 'x' + i]) });
  const sys = [{ name: 'a', save: () => big('a') }, { name: 'b', save: () => ({ k: 1 }) }, { name: 'c', save: () => 7 }, { name: 'd', save: () => null }, { name: 'world_sim', save: () => game.ws ||= big('w') }];
  const g = { meta: { name: 'w1', seed: 5, systems: {} }, budget: new Budget(), systems: sys, time: 100, ticks: 55, adv: { s: { x: 1 } }, sched: [[10, 1, 2, 3, 'k']], schedNow: () => 4, blockEntities: new Map([['1,2,3', { t: 1 }]]),
    enchantSeed: 3, dawnRestored: true, flags: { f: 1 }, player: { serialize: () => ({ hp: 20 }), mode: 'survival' }, world: { dim: 0, modified: mods, pinNew: new Set(), pinned: new Map() }, saved: 0, saveProfile() { this.profiled = (this.profiled || 0) + 1; }, saveDirty: true };
  g.world.serverBackup = (m) => { g.backed = m; };
  return g;
}
const drive = async (g, p) => { let n = 0, done = false; p.then(() => { done = true; }); while (!done && n < 2000) { g.budget.begin(); g.budget.run(); await new Promise(r => setTimeout(r, 0)); n++; } return n; };

test('a sliced save equals a whole save, in many small steps', async () => {
  const { Budget } = await import('../src/budget.js');
  const S = await import('../src/save.js'), { startSlicedSave } = await import('../src/saveslice.js');
  const g = game(S, Budget), idb = globalThis.indexedDB;
  const p = startSlicedSave(g); const ticks = await drive(g, p);
  assert.equal(await p, true); assert.ok(ticks > 3, 'spread over ticks: ' + ticks);
  assert.equal(g.saveDirty, false); assert.ok(g.backed && g.profiled === 1);
  const w1 = (await S.listWorlds())[0], ch1 = await S.loadChunks('w1');
  // the reference: the whole save into a second world of the same state
  g.meta = { name: 'w2', seed: 5, systems: {} }; g.world.modified = new Map(g.world.modified);
  await S.saveWorld(Object.assign(g.meta, { played: 1, time: g.time, ticks: g.ticks, player: g.player.serialize(), adv: g.adv.s, systems: Object.fromEntries(g.systems.map(s => [s.name, s.save()])), sched: [[6, 1, 2, 3, 'k']], dim: 0, be: Object.fromEntries(g.blockEntities), enchantSeed: 3, dawnRestored: true, flags: g.flags, mode: 'survival' }));
  await S.saveChunks('w2', g.world.modified);
  const w2 = (await S.listWorlds()).find(x => x.name === 'w2'), ch2 = await S.loadChunks('w2');
  const strip = (w) => { const { name, played, ...r } = w; return r; };
  assert.deepEqual(strip(w1), strip(w2));
  assert.deepEqual([...ch1].map(([k, m]) => [k, [...m]]), [...ch2].map(([k, m]) => [k, [...m]]));
  assert.equal(ch1.size, 300);
  assert.ok(w1.systems.a.rows.length === 400 && w1.systems.c === 7 && w1.systems.d === null && w1.systems.b.k === 1);
  assert.ok(idb.stores.chunks.has('w1#sys#a'), 'a system in its own record');
  // a second sliced save writes only what changed: the same world_sim object and unedited sections are skipped
  S.sysMarkWritten('w1#sys#world_sim', game.ws);   // (a loaded world hands the object back to its system, which saves that same object)
  idb.log.length = 0; g.meta = g.meta.name === 'w2' ? { ...g.meta, name: 'w1' } : g.meta; g.meta.name = 'w1'; g.world.modified.set('0|1,4,0', new Map([[1, 9]]));
  const p2 = startSlicedSave(g); await drive(g, p2); await p2;
  const sec = idb.log.filter(([s, k]) => s === 'chunks' && /^w1\|/.test(k)).length, ws = idb.log.filter(([, k]) => k === 'w1#sys#world_sim').length;
  assert.equal(sec, 1, 'one changed section'); assert.equal(ws, 0, 'the unchanged snapshot is not written again');
});

test('a whole save cancels a running sliced one', async () => {
  const { Budget } = await import('../src/budget.js');
  const { startSlicedSave } = await import('../src/saveslice.js');
  const g = game(null, Budget); g.meta.name = 'w3'; const p = startSlicedSave(g);
  g.budget.begin(); await new Promise(r => setTimeout(r, 5)); g.budget.run(); g._sv.cancel();
  await drive(g, p); assert.equal(await p, true); assert.equal(g._sv, null);
});
