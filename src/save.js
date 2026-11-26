// IndexedDB saves: world metadata + every modified chunk (generated chunks are recomputed from the seed).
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
export async function saveChunks(name, modified) {
  const d = await db();
  return new Promise((res, rej) => {
    const t = d.transaction('chunks', 'readwrite'), s = t.objectStore('chunks');
    for (const [k, data] of modified) s.put(data, name + '|' + k);
    t.oncomplete = res; t.onerror = () => rej(t.error);
  });
}
export async function loadChunks(name) {
  const d = await db(), out = new Map();
  return new Promise(res => {
    const r = d.transaction('chunks').objectStore('chunks').openCursor(IDBKeyRange.bound(name + '|', name + '|￿'));
    r.onsuccess = () => { const c = r.result; if (!c) return res(out); out.set(c.key.slice(name.length + 1), c.value); c.continue(); };
  });
}
