// IndexedDB saves: world metadata + every modified chunk (generated chunks are recomputed from the seed).
import * as W from './worldgen.js';
import { deleteImported } from './mcimport/store.js';
import { migrateOldId } from './orient.js';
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
  forgetSaved(name);
  await tx('worlds', 'readwrite', s => s.delete(name));
  await deleteImported(name).catch(() => {});   // imported terrain lives in its own database
  await tx('chunks', 'readwrite', s => s.delete(IDBKeyRange.bound(name + '|', name + '|￿')));
}
// Chunks: only sparse player edits are stored, one record per 16^3 section (cubic chunks, any y):
//   key 'world|dim|cx,cy,cz' -> { v: 5, gen: GEN_VERSION, i: Uint16Array(local index), b: Uint16Array(block id) }
//   (v4 = same, but facing variants under the old 4000+ id formula: migrated on load)
// `modified` is Map('dim|cx,cy,cz' -> Map(localIndex -> id)). v3 per-column records of the same
// generator version are split into sections on load (and rewritten as v4 on the next save);
// records from another generator version and old full-chunk saves are dropped.
const GEN = W.GEN_VERSION ?? 0;
// Only the sections that changed since the last save are written (performance owner 2026-11-29: every 30 s save
// rewrote every edited section ever, a Uint16Array pair and an IndexedDB put each, growing with the session as the
// settle pass and fluids add sections). A section's content signature (its size and an order-free hash of its
// entries) is kept per world after a write lands; a changed or new section differs and is written again.
const SAVED = new Map();     // world name -> Map(section key -> signature)
export function sectionSig(m) {
  let h = m.size * 0x9e3779b1 | 0, a = 0;
  for (const [i, b] of m) { let x = Math.imul((i + 1) ^ Math.imul(b + 7, 0x85ebca6b), 0xc2b2ae35); x ^= x >>> 15; a = (a + x) | 0; h ^= Math.imul(x, 0x27d4eb2f); }
  return (h ^ a) + ':' + m.size;
}
export function forgetSaved(name) { if (name === undefined) SAVED.clear(); else SAVED.delete(name); }
export async function saveChunks(name, modified) {
  const d = await db();
  const seen = SAVED.get(name) || new Map(), wrote = [];
  return new Promise((res, rej) => {
    const t = d.transaction('chunks', 'readwrite'), s = t.objectStore('chunks');
    for (const [k, m] of modified) {
      if (!(m instanceof Map)) continue;
      const sig = sectionSig(m); if (seen.get(k) === sig) continue;
      s.put({ v: 5, gen: GEN, i: Uint16Array.from(m.keys()), b: Uint16Array.from(m.values()) }, name + '|' + k);
      wrote.push([k, sig]);
    }
    t.oncomplete = () => { for (const [k, sig] of wrote) seen.set(k, sig); SAVED.set(name, seen); res(wrote.length); };
    t.onerror = () => rej(t.error);
  });
}
// keep(dim, cx, cz): records of an older generator version are kept where this returns true
// (imported worlds keep the player's edits inside imported columns across a generator bump)
export async function loadChunks(name, keep = null) {
  const d = await db(), out = new Map();
  const put = (k, i, b) => { let m = out.get(k); if (!m) out.set(k, m = new Map()); m.set(i, b); };
  return new Promise(res => {
    const t = d.transaction('chunks', 'readwrite');
    const r = t.objectStore('chunks').openCursor(IDBKeyRange.bound(name + '|', name + '|\uffff'));
    r.onsuccess = () => {
      const c = r.result;
      if (!c) return;
      const v = c.value, k = c.key.slice(name.length + 1);
      if (k.startsWith('full|')) { c.continue(); return; }   // stored full sections (loadFull)
      const [kd, kc] = k.split('|'), kp = kc ? kc.split(',').map(Number) : [];
      const kept = v && v.gen !== GEN && keep && kp.length === 3 && keep(+kd, kp[0], kp[2]);
      if (v && (v.v === 5 || v.v === 4) && (v.gen === GEN || kept) && v.i && v.b) {
        // v4 records hold facing variants under the old id formula (4000 + base*6 + dir - 1)
        const mig = v.v === 4 ? migrateOldId : (b) => b;
        for (let j = 0; j < v.i.length; j++) put(k, v.i[j], mig(v.b[j]));
      } else if (v && v.v === 3 && v.gen === GEN && v.i && v.b) {
        // v3: 'dim|cx,cz' with column index x + z*16 + y*256 (y >= 0)
        const [dim, ck] = k.split('|'), [cx, cz] = ck.split(',');
        for (let j = 0; j < v.i.length; j++) { const i = v.i[j]; put(dim + '|' + cx + ',' + (i >> 12) + ',' + cz, i & 4095, migrateOldId(v.b[j])); }
        c.delete();
      } else c.delete();       // old full-chunk save or stale generator version
      c.continue();
    };
    t.oncomplete = () => res(out); t.onerror = () => res(out);
  });
}

// Full sections around everything the player touched (edits, chests, beds, homes, spawn): stored as they
// were (generated base + edits) and preferred over the generator on every later load, so generator changes
// (caves, ores, ...) can never carve, shift or remove a house or the ground under it. Never dropped on a
// generator bump. key 'world|full|dim|cx,cy,cz' -> { v: 1, s: Section.toMsg() }
export async function saveFull(name, pinned, only = null) {
  const d = await db();
  return new Promise((res, rej) => {
    const t = d.transaction('chunks', 'readwrite'), s = t.objectStore('chunks');
    for (const [k, msg] of pinned) if (!only || only.has(k)) s.put({ v: 1, s: msg }, name + '|full|' + k);
    t.oncomplete = res; t.onerror = () => rej(t.error);
  });
}
export async function loadFull(name) {
  const d = await db(), out = new Map(), pre = name + '|full|';
  return new Promise(res => {
    const r = d.transaction('chunks').objectStore('chunks').openCursor(IDBKeyRange.bound(pre, pre + '\uffff'));
    r.onsuccess = () => { const c = r.result; if (!c) return res(out); if (c.value?.s !== undefined) out.set(c.key.slice(pre.length), c.value.s); c.continue(); };
    r.onerror = () => res(out);
  });
}

// every terrain record of a world (edits and full sections), before a restore rewrites them
export async function clearChunks(name) {
  forgetSaved(name);
  await tx('chunks', 'readwrite', s => s.delete(IDBKeyRange.bound(name + '|', name + '|\uffff')));
}
