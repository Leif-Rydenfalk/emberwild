// IndexedDB saves: world metadata + every modified chunk (generated chunks are recomputed from the seed).
import * as W from './worldgen.js';
const DB = 'emberwild', VER = 1;
let dbp = null;
function db() {
  if (dbp) return dbp;
  dbp = new Promise((res, rej) => {
    const r = indexedDB.open(DB, VER);
    r.onupgradeneeded = () => { const d = r.result; d.createObjectStore('worlds', { keyPath: 'name' }); d.createObjectStore('chunks'); };
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
  });
  return dbp;
}
const tx = async (store, mode, fn) => { const d = await db(); return new Promise((res, rej) => { const t = d.transaction(store, mode); const out = fn(t.objectStore(store)); t.oncomplete = () => res(out?.result ?? out); t.onerror = () => rej(t.error); }); };

export async function listWorlds() {
  const d = await db();
  return new Promise(res => { const r = d.transaction('worlds').objectStore('worlds').getAll(); r.onsuccess = () => res(r.result.sort((a, b) => (b.played || 0) - (a.played || 0))); });
}
export const saveWorld = (meta) => tx('worlds', 'readwrite', s => s.put(meta));
export async function deleteWorld(name) {
  await tx('worlds', 'readwrite', s => s.delete(name));
  await tx('chunks', 'readwrite', s => s.delete(IDBKeyRange.bound(name + '|', name + '|￿')));
}
// Chunks: only sparse player edits are stored, one record per column:
//   { v: 3, gen: GEN_VERSION, i: Uint32Array(voxel index in column), b: Uint16Array(block id) }
// `modified` is Map('dim|cx,cz' -> Map(voxelIndex -> id)). Records from an older generator
// version, and old full-chunk saves (raw Uint16Array), are dropped on load.
const GEN = W.GEN_VERSION ?? 0;
export async function saveChunks(name, modified) {
  const d = await db();
  return new Promise((res, rej) => {
    const t = d.transaction('chunks', 'readwrite'), s = t.objectStore('chunks');
    for (const [k, m] of modified) {
      if (!(m instanceof Map)) continue;
      s.put({ v: 3, gen: GEN, i: Uint32Array.from(m.keys()), b: Uint16Array.from(m.values()) }, name + '|' + k);
    }
    t.oncomplete = res; t.onerror = () => rej(t.error);
  });
}
export async function loadChunks(name) {
  const d = await db(), out = new Map();
  return new Promise(res => {
    const t = d.transaction('chunks', 'readwrite');
    const r = t.objectStore('chunks').openCursor(IDBKeyRange.bound(name + '|', name + '|\uffff'));
    r.onsuccess = () => {
      const c = r.result;
      if (!c) return;
      const v = c.value;
      if (v && v.v === 3 && v.gen === GEN && v.i && v.b) {
        const m = new Map();
        for (let j = 0; j < v.i.length; j++) m.set(v.i[j], v.b[j]);
        out.set(c.key.slice(name.length + 1), m);
      } else c.delete();       // old full-chunk save or stale generator version
      c.continue();
    };
    t.oncomplete = () => res(out); t.onerror = () => res(out);
  });
}
