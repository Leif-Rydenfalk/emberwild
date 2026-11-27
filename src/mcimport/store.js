// Imported terrain: FULL sections per column, in their own IndexedDB database (so the engine's
// 'emberwild' database version is untouched). Shared by the import worker (writes) and the chunk
// workers (reads, through ImportedSource).
//   db 'emberwild-imported' v1, store 'cols', key 'world|dim|cx,cz' ->
//   { v: 1, lo, hi, secs: [[cy, sectionMsg]], wl: Int32Array(x,y,z ...) }
//   sectionMsg is Section.toMsg(): a number (uniform id) or { b, n, pal, d }.
//   Inside an imported column, sections lo..hi that are not listed are air; above hi is air;
//   below lo our generator fills (the classic world has bedrock there).
import { Section } from '../chunkstore.js';
import { migrateSection } from '../orient.js';

const DB = 'emberwild-imported', VER = 2, STORE = 'cols', JOBS = 'jobs', PARTS = 'parts';
let dbp = null;
export function openDB(idb = globalThis.indexedDB) {
  if (dbp) return dbp;
  dbp = new Promise((res, rej) => {
    const r = idb.open(DB, VER);
    r.onupgradeneeded = () => {
      const d = r.result;
      if (!d.objectStoreNames.contains(STORE)) d.createObjectStore(STORE);
      if (!d.objectStoreNames.contains(JOBS)) d.createObjectStore(JOBS);     // fingerprint -> { world, started, radius }
      if (!d.objectStoreNames.contains(PARTS)) d.createObjectStore(PARTS);   // 'fingerprint|regionKey' -> what that region added
    };
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
  });
  return dbp;
}
export const colKey = (world, dim, cx, cz) => world + '|' + dim + '|' + cx + ',' + cz;
export function columnRecord(dec) {
  const secs = [];
  for (const { cy, sec } of dec.secs) { if (sec.d === null && sec.id === 0) continue; secs.push([cy, sec.toMsg(null)]); }
  const wl = dec.wl.length ? Int32Array.from(dec.wl.flat()) : null;
  const lo = Number.isFinite(dec.lo) ? dec.lo : 0, hi = Number.isFinite(dec.hi) ? dec.hi : -1;   // an empty chunk: air from cy 0 up
  return { v: 1, orient: 2, lo, hi, secs, wl };   // orient 2: facing ids from the compact 20000+ range
}
export async function putColumns(world, rows) {   // rows: [[dim, cx, cz, record]]
  const d = await openDB();
  return new Promise((res, rej) => {
    const t = d.transaction(STORE, 'readwrite'), s = t.objectStore(STORE);
    for (const [dim, cx, cz, rec] of rows) s.put(rec, colKey(world, dim, cx, cz));
    t.oncomplete = res; t.onerror = () => rej(t.error);
  });
}
export async function getColumns(world, list) {   // list: [[dim, cx, cz]] -> Map(key -> record)
  const d = await openDB(), out = new Map();
  return new Promise((res) => {
    const t = d.transaction(STORE), s = t.objectStore(STORE);
    for (const [dim, cx, cz] of list) { const k = colKey(world, dim, cx, cz), r = s.get(k); r.onsuccess = () => { if (r.result) out.set(k, r.result); }; }
    t.oncomplete = () => res(out); t.onerror = () => res(out);
  });
}
export async function deleteImported(world) {
  const d = await openDB();
  return new Promise((res) => { const t = d.transaction(STORE, 'readwrite'); t.objectStore(STORE).delete(IDBKeyRange.bound(world + '|', world + '|￿')); t.oncomplete = res; t.onerror = res; });
}

// ---------- interrupted imports: a job per source fingerprint, one part per finished region ----------
const req = (store, mode, fn) => openDB().then(d => new Promise((res, rej) => { const t = d.transaction(store, mode), r = fn(t.objectStore(store)); t.oncomplete = () => res(r?.result); t.onerror = () => rej(t.error); }));
export const getJob = (fp) => req(JOBS, 'readonly', s => s.get(fp));
export const putJob = (fp, job) => req(JOBS, 'readwrite', s => s.put(job, fp));
export const putPart = (fp, key, part) => req(PARTS, 'readwrite', s => s.put(part, fp + '|' + key));
export async function getParts(fp) {
  const d = await openDB(), out = [];
  return new Promise((res) => {
    const r = d.transaction(PARTS).objectStore(PARTS).openCursor(IDBKeyRange.bound(fp + '|', fp + '|\uffff'));
    r.onsuccess = () => { const c = r.result; if (!c) return res(out); out.push([String(c.key).slice(fp.length + 1), c.value]); c.continue(); };
    r.onerror = () => res(out);
  });
}
export async function deleteJob(fp) {
  await req(JOBS, 'readwrite', s => s.delete(fp));
  await req(PARTS, 'readwrite', s => s.delete(IDBKeyRange.bound(fp + '|', fp + '|\uffff')));
}
// a source's identity: names and sizes of its files (a .zip: its name, size and date)
export function fingerprint(src) {
  if (src.zip) return 'zip:' + src.zip.name + ':' + src.zip.size + ':' + (src.zip.lastModified || 0);
  let n = 0, size = 0, h = 0;
  for (const { path, file } of src.files) { n++; size += file.size; for (let i = 0; i < path.length; i++) h = (h * 31 + path.charCodeAt(i)) | 0; }
  return 'dir:' + n + ':' + size + ':' + (h >>> 0).toString(36);
}

// ---------- reading side (chunk workers) ----------
// const IMP = new ImportedSource(meta.name, meta.imported.cols)
// await IMP.prefetch(dim, cx, cz)        before a job for column cx,cz runs (fetches its 3x3)
// IMP.section(dim, cx, cy, cz)           Section | undefined (undefined: not imported, generate)
// IMP.top(dim, cx, cz)                   highest non-air imported section, or undefined
export class ImportedSource {
  constructor(world, cols, { cap = 1500, fetch = getColumns } = {}) {
    this.world = world; this.cap = cap; this.fetch = fetch;
    this.has = [new Set(), new Set(), new Set()];
    for (let d = 0; d < 3; d++) { const a = cols?.[d] || []; for (let i = 0; i + 1 < a.length; i += 2) this.has[d].add(a[i] + ',' + a[i + 1]); }
    this.cache = new Map();   // key -> { lo, hi, secs: Map(cy -> msg), top, wl }
    this.waiting = new Map();
  }
  imported(dim, cx, cz) { return this.has[dim].has(cx + ',' + cz); }
  // true when every imported column of the 3x3 around cx,cz is cached
  ready(dim, cx, cz) {
    for (let x = cx - 1; x <= cx + 1; x++) for (let z = cz - 1; z <= cz + 1; z++) if (this.imported(dim, x, z) && !this.cache.has(colKey(this.world, dim, x, z))) return false;
    return true;
  }
  async prefetch(dim, cx, cz) {
    const want = [];
    for (let x = cx - 1; x <= cx + 1; x++) for (let z = cz - 1; z <= cz + 1; z++) {
      if (!this.imported(dim, x, z)) continue;
      const k = colKey(this.world, dim, x, z);
      if (this.cache.has(k)) { const v = this.cache.get(k); this.cache.delete(k); this.cache.set(k, v); continue; }
      if (this.waiting.has(k)) { want.push(this.waiting.get(k)); continue; }
      want.push([dim, x, z]);
    }
    const list = want.filter(Array.isArray);
    const pend = want.filter(w => !Array.isArray(w));
    if (list.length) {
      const p = this.fetch(this.world, list).then(m => {
        for (const [d, x, z] of list) {
          const k = colKey(this.world, d, x, z), r = m.get(k);
          this.waiting.delete(k);
          this.cache.set(k, r ? this.unpack(r) : { lo: 0, hi: -1, secs: new Map(), top: undefined });
        }
        while (this.cache.size > this.cap) this.cache.delete(this.cache.keys().next().value);
      });
      for (const [d, x, z] of list) this.waiting.set(colKey(this.world, d, x, z), p);
      pend.push(p);
    }
    if (pend.length) await Promise.all(pend);
  }
  unpack(r) {
    const secs = new Map(); let top;
    for (const [cy, m] of r.secs) { secs.set(cy, m); if (top === undefined || cy > top) top = cy; }
    return { lo: r.lo, hi: r.hi, secs, top, wl: r.wl, oldIds: r.orient !== 2 };
  }
  section(dim, cx, cy, cz) {
    if (!this.imported(dim, cx, cz)) return undefined;
    const c = this.cache.get(colKey(this.world, dim, cx, cz));
    if (!c) return undefined;   // not prefetched: caller generates (should not happen inside a prefetched 3x3)
    if (cy < c.lo) return undefined;
    const m = c.secs.get(cy);
    if (m === undefined) return new Section(0);
    const sec = typeof m === 'number' ? new Section(m) : Section.fromMsg({ b: m.b, n: m.n, pal: m.pal, d: m.d.slice() });   // private copy: edits mutate it
    if (c.oldIds) migrateSection(sec);   // imported before facing ids moved to 20000+
    return sec;
  }
  top(dim, cx, cz) {
    if (!this.imported(dim, cx, cz)) return undefined;
    return this.cache.get(colKey(this.world, dim, cx, cz))?.top;
  }
}
