// Terrain register: every section of a world, the first time the server generates it, is written to disk as it
// came out of the generator (before player edits) and is loaded from disk forever after. Later generator changes
// can then never alter land anyone has seen: the server keeps its stored blocks, and clients - who still generate
// terrain themselves - get the difference between their generator's output and the stored section as extra edits
// (fixesFor). Only never-visited land uses the current generator.
//   worlds/<name>/terrain/<dim>/r.<rx>.<rz>.secs   append-only, one section per line:
//     [secKey, fingerprint, id]                          uniform section
//     [secKey, fingerprint, bits, n, palB64|null, dB64]  palette / raw section (chunkstore.js toMsg)
// Lines are flushed and fsynced every second. `fingerprint` names the generator code that made the section.
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { Section } from '../../src/chunkstore.js';

const REGION = 16;
const b64 = (a) => Buffer.from(a.buffer, a.byteOffset, a.byteLength).toString('base64');
const unb64 = (s, T) => { const b = Buffer.from(s, 'base64'); const c = new Uint8Array(b.length); c.set(b); return new T(c.buffer); };

// a hash of the code that decides terrain: GEN_VERSION and every game source file except the client-only ones
export function generatorFingerprint(srcDir, genVersion) {
  const h = createHash('sha256'); h.update('gen:' + genVersion);
  const walk = (d) => { for (const f of fs.readdirSync(d, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) { const p = path.join(d, f.name); if (f.isDirectory()) { if (!/^(net|editor)$/.test(f.name)) walk(p); } else if (/\.js$/.test(f.name) && !/^(ui|audio|post|sky|lod|perf|textures|main)\.js$/.test(f.name)) h.update(f.name + ':' + fs.readFileSync(p)); } };
  try { walk(srcDir); } catch {}
  return h.digest('hex').slice(0, 12);
}

export class TerrainStore {
  constructor(dir, fingerprint) {
    this.dir = dir; this.fp = fingerprint;
    this.secs = new Map();     // 'dim|sk' -> { msg, fp }
    this.byCol = new Map();    // 'dim|cx,cz' -> Set(sk)
    this.queue = new Map();    // file -> [lines]
    this.fixCache = new Map(); // 'dim|sk' -> [i, id, ...] (stored vs this generator), only when fp differs
    this.load();
  }
  load() {
    for (const d of ['0', '1', '2']) {
      const dd = path.join(this.dir, d); if (!fs.existsSync(dd)) continue;
      for (const f of fs.readdirSync(dd)) {
        if (!f.endsWith('.secs')) continue;
        for (const line of fs.readFileSync(path.join(dd, f), 'utf8').split('\n')) {
          if (!line) continue;
          let a; try { a = JSON.parse(line); } catch { continue; }   // a torn last line after a crash: skipped
          const [sk, fp] = a, msg = a.length === 3 ? a[2] : { b: a[2], n: a[3], pal: a[4] ? unb64(a[4], Uint16Array) : null, d: unb64(a[5], a[2] === 16 ? Uint16Array : Uint8Array) };
          if (!this.secs.has(d + '|' + sk)) this.index(+d, sk, { msg, fp });   // the first record wins, always
        }
      }
    }
  }
  index(dim, sk, rec) {
    this.secs.set(dim + '|' + sk, rec);
    const [cx, , cz] = sk.split(','), ck = dim + '|' + cx + ',' + cz;
    let s = this.byCol.get(ck); if (!s) this.byCol.set(ck, s = new Set()); s.add(sk);
  }
  get size() { return this.secs.size; }
  has(dim, sk) { return this.secs.has(dim + '|' + sk); }
  // a fresh copy of the stored section (callers mutate it with edits)
  get(dim, sk) {
    const r = this.secs.get(dim + '|' + sk); if (!r) return null;
    const m = r.msg;
    return typeof m === 'number' ? new Section(m) : Section.fromMsg({ b: m.b, n: m.n, pal: m.pal, d: m.d.slice() });
  }
  // the generator's section, stored the first time only
  put(dim, sk, sec) {
    if (this.has(dim, sk)) return false;
    const msg = sec.toMsg(null);
    this.index(dim, sk, { msg, fp: this.fp });
    const [cx, , cz] = sk.split(',').map(Number), f = path.join(this.dir, String(dim), `r.${Math.floor(cx / REGION)}.${Math.floor(cz / REGION)}.secs`);
    const line = JSON.stringify(typeof msg === 'number' ? [sk, this.fp, msg] : [sk, this.fp, msg.b, msg.n, msg.pal ? b64(msg.pal) : null, b64(msg.d)]);
    let q = this.queue.get(f); if (!q) this.queue.set(f, q = []); q.push(line);
    return true;
  }
  // durable: append and fsync (every second from the server tick, and on shutdown)
  flush() {
    let n = 0;
    for (const [f, lines] of this.queue) {
      fs.mkdirSync(path.dirname(f), { recursive: true });
      const fd = fs.openSync(f, 'a');
      try { fs.writeSync(fd, lines.join('\n') + '\n'); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
      n += lines.length;
    }
    this.queue.clear();
    return n;
  }
  // for a client generating terrain itself: the cells where today's generator differs from what is stored
  // ({ secKey: [i, id, ...] } for column cx,cz). Empty when the stored sections came from this very generator.
  fixesFor(dim, cx, cz, generate) {
    const out = {}, ks = this.byCol.get(dim + '|' + cx + ',' + cz);
    if (!ks) return out;
    for (const sk of ks) {
      const k = dim + '|' + sk, rec = this.secs.get(k);
      if (rec.fp === this.fp) continue;
      let fix = this.fixCache.get(k);
      if (!fix) {
        const [x, y, z] = sk.split(',').map(Number), fresh = generate(dim, x, y, z), stored = this.get(dim, sk);
        fix = [];
        for (let i = 0; i < 4096; i++) { const a = stored.get(i); if (fresh.get(i) !== a) fix.push(i, a); }
        this.fixCache.set(k, fix);
      }
      if (fix.length) out[sk] = fix;
    }
    return out;
  }
}
