// Generation cache (src/gencache.js): it never goes off for the whole session. Leif's M1 (v0.53.151, 19:20): the cache
// went off mid-session (another tab deleted or upgraded the database, or a burst of errors) and every section was
// generated again until the reload. Now: off with a reason, back after a pause with a fresh connection.
import { test } from 'node:test';
import assert from 'node:assert/strict';

// a tiny IndexedDB stand-in: open succeeds (async), transactions complete or fail on demand
function fakeIDB() {
  const F = { opens: 0, failTx: false, dbs: [] };
  F.open = () => {
    F.opens++;
    const rq = {};
    setTimeout(() => {
      const db = { objectStoreNames: { contains: () => true }, closed: false, close() { this.closed = true; },
        transaction() {
          const tx = { objectStore: () => ({ put() {}, index: () => ({ getAll() { const r = { result: [] }; setTimeout(() => r.onsuccess?.(), 0); return r; } }) }) };
          setTimeout(() => { if (F.failTx) { tx.error = new Error('QuotaExceededError'); tx.onabort?.(); } else tx.oncomplete?.(); }, 0);
          return tx;
        } };
      F.dbs.push(db); rq.result = db; rq.onsuccess?.();
    }, 0);
    return rq;
  };
  return F;
}
const tick = (ms = 5) => new Promise(r => setTimeout(r, ms));

test('a deleted / upgraded database (another tab): off with a reason, back after the pause', async () => {
  const F = fakeIDB(); globalThis.indexedDB = F;
  try {
    const { GenCache } = await import('../src/gencache.js');
    const G = new GenCache('k', 1e6); await tick();
    assert.equal(G.on, true);
    G.pause = ((p) => function (why) { return p.call(this, why, 20); })(G.pause);   // a short pause for the test
    F.dbs[0].onversionchange();
    assert.equal(G.on, false); assert.equal(G.stats.why, 'versionchange'); assert.ok(F.dbs[0].closed, 'its connection let go');
    await tick(60);
    assert.equal(G.on, true, 'back on'); assert.equal(F.opens, 2, 'with a fresh connection');
    // a burst of failing writes (quota): off, then back
    F.failTx = true;
    for (let i = 0; i < 22 && G.on; i++) { G.put(0, i, 0, 0, 7); await G.flush(); }
    assert.equal(G.on, false); assert.match(G.stats.why, /^errors/);
    F.failTx = false; await tick(60);
    assert.equal(G.on, true, 'back on after the errors');
    G.put(0, 1, 0, 0, 7); await G.flush(); assert.equal(G.errRun, 0, 'a good write clears the error run');
  } finally { delete globalThis.indexedDB; }
});
