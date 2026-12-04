// IndexedDB compiled texture atlas cache (ew-atlas-cache).
// Persists the synthesized 512x2048 RGBA atlas buffer keyed by atlasFingerprint() so repeat visits
// restore the full atlas (including baked texture-pack tiles) in <15 ms instead of re-running 3,437
// procedural tile painters on every reload. Safe no-op in Node, private browsing, or with ?nocache.

const DB_NAME = 'ew-atlas-cache';
const STORE = 'atlases';
const DB_VER = 1;
const MAX_ENTRIES = 2;
const READ_TIMEOUT_MS = 180;

let dbPromise = null;
let testBackend = null;   // optional in-memory Map for unit tests

export function cacheDisabled() {
  try {
    const q = new URLSearchParams(globalThis.location?.search || '');
    if (q.has('nocache') || q.has('noatlasCache')) return true;
  } catch {}
  return false;
}

export function _setAtlasCacheBackend(mapOrNull) {
  testBackend = mapOrNull;
  dbPromise = null;
}

function openDB() {
  if (testBackend) return Promise.resolve(null);
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, DB_VER);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: 'key' });
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => { dbPromise = null; resolve(null); };
      req.onblocked = () => resolve(null);
    } catch {
      dbPromise = null;
      resolve(null);
    }
  });
  return dbPromise;
}

function normalizeRecord(rec) {
  if (!rec || !rec.data || !rec.width || !rec.height) return null;
  let data = rec.data;
  if (data instanceof ArrayBuffer) data = new Uint8ClampedArray(data);
  else if (ArrayBuffer.isView(data) && !(data instanceof Uint8ClampedArray)) {
    data = new Uint8ClampedArray(data.buffer, data.byteOffset, data.byteLength);
  }
  if (!(data instanceof Uint8ClampedArray)) return null;
  if (data.byteLength !== rec.width * rec.height * 4) return null;
  return {
    key: rec.key,
    width: rec.width,
    height: rec.height,
    data,
    packBaked: !!rec.packBaked,
    asked: rec.asked || null,
  };
}

// Read the best available cached atlas in a single IDB transaction: prefers `packKey` (fully pack-baked),
// falling back to `baseKey` (base procedural atlas). Never rejects; times out safely after READ_TIMEOUT_MS.
export async function readBestAtlasCache(packKey, baseKey) {
  if (cacheDisabled()) return null;
  if (testBackend) {
    return normalizeRecord(testBackend.get(packKey) || (baseKey ? testBackend.get(baseKey) : null));
  }
  const db = await Promise.race([
    openDB(),
    new Promise((r) => setTimeout(() => r(null), READ_TIMEOUT_MS)),
  ]);
  if (!db) return null;
  return new Promise((resolve) => {
    let settled = false;
    const done = (v) => { if (!settled) { settled = true; resolve(v); } };
    const timer = setTimeout(() => done(null), READ_TIMEOUT_MS);
    try {
      const tx = db.transaction(STORE, 'readonly');
      const st = tx.objectStore(STORE);
      const r1 = st.get(packKey);
      r1.onsuccess = () => {
        const hit1 = normalizeRecord(r1.result);
        if (hit1 || !baseKey || baseKey === packKey) { clearTimeout(timer); done(hit1); return; }
        const r2 = st.get(baseKey);
        r2.onsuccess = () => { clearTimeout(timer); done(normalizeRecord(r2.result)); };
        r2.onerror = () => { clearTimeout(timer); done(null); };
      };
      r1.onerror = () => { clearTimeout(timer); done(null); };
    } catch {
      clearTimeout(timer);
      done(null);
    }
  });
}

// Persist a compiled atlas buffer asynchronously and prune stale entries so storage stays bounded (~4-8 MB max).
export async function writeAtlasCache({ key, width, height, data, packBaked = false, asked = null }) {
  if (!key || !data || !width || !height || cacheDisabled()) return false;
  const copy = new Uint8Array(data.buffer, data.byteOffset, data.byteLength).slice();
  const rec = { key, width, height, data: copy, packBaked: !!packBaked, asked: packBaked ? null : asked, t: Date.now() };
  if (testBackend) {
    testBackend.set(key, rec);
    if (testBackend.size > MAX_ENTRIES) {
      const oldest = [...testBackend.values()].sort((a, b) => a.t - b.t);
      while (testBackend.size > MAX_ENTRIES && oldest.length) testBackend.delete(oldest.shift().key);
    }
    return true;
  }
  const db = await openDB();
  if (!db) return false;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE, 'readwrite');
      const st = tx.objectStore(STORE);
      st.put(rec);
      const allReq = st.getAllKeys();
      allReq.onsuccess = () => {
        const keys = allReq.result || [];
        if (keys.length > MAX_ENTRIES) {
          for (const k of keys) if (k !== key) { try { st.delete(k); } catch {} }
        }
      };
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
      tx.onabort = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}

export async function clearAtlasCache() {
  if (testBackend) { testBackend.clear(); return true; }
  const db = await openDB();
  if (!db) return false;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).clear();
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}
