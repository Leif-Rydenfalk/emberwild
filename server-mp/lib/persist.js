// Server world on disk: server-mp/worlds/<name>/
//   meta.json      seed, time, block entities, systems, schedules, flags (HeadlessGame.serializeMeta)
//   players.json   { name: { tokenHash, op, data: Player.serialize() + dim } }
//   sections/<dim>/r.<rx>.<rz>.json   snapshot of the sparse player edits of the 16x16 columns of one region:
//                  { "cx,cy,cz": [localIndex, id, localIndex, id, ...] }
//   sections/<dim>/r.<rx>.<rz>.log    append-only edits since that snapshot, one "cx,cy,cz i id" per line,
//                  flushed every second; replayed over the snapshot on load, emptied when the region is
//                  snapshotted again (autosave). A crash loses at most a second of edits.
//   worker-<i>.json   region server i (gateway mode): its block entities, schedules, package-system state
// Only regions with new edits are rewritten; every write goes to a temp file and is renamed into place.
import fs from 'node:fs';
import path from 'node:path';

export const REGION = 16;   // columns per region side

export function writeAtomic(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = file + '.tmp' + process.pid;
  const fd = fs.openSync(tmp, 'w');
  try { fs.writeSync(fd, data); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
  fs.renameSync(tmp, file);
}
const readJSON = (f, dflt) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return dflt; } };
const regionOf = (sk) => { const [cx, , cz] = sk.split(',').map(Number); return Math.floor(cx / REGION) + '.' + Math.floor(cz / REGION); };

export class WorldStore {
  constructor(dir) { this.dir = dir; this.logQ = new Map(); }
  loadWorkerMeta(i) { return readJSON(path.join(this.dir, `worker-${i}.json`), null); }
  saveWorkerMeta(i, o) { writeAtomic(path.join(this.dir, `worker-${i}.json`), JSON.stringify(o)); }
  // every worker's block entities (a world re-sharded over a different number of servers keeps them)
  loadAllWorkerBE() { const out = {}; try { for (const f of fs.readdirSync(this.dir)) if (/^worker-\d+\.json$/.test(f)) Object.assign(out, readJSON(path.join(this.dir, f), {}).be || {}); } catch {} return out; }
  logEdit(dim, sk, i, id) { const f = dim + '|' + regionOf(sk); let a = this.logQ.get(f); if (!a) this.logQ.set(f, a = []); a.push(sk + ' ' + i + ' ' + id); }
  flushLog() {
    if (!this.logQ.size) return 0;
    let n = 0;
    for (const [f, lines] of this.logQ) {
      const [d, rr] = f.split('|'), file = path.join(this.dir, 'sections', d, `r.${rr}.log`);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      const fd = fs.openSync(file, 'a');   // durable: on disk (fsync) before the next second's edits
      try { fs.writeSync(fd, lines.join('\n') + '\n'); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
      n += lines.length;
    }
    this.logQ.clear();
    return n;
  }
  exists() { return fs.existsSync(path.join(this.dir, 'meta.json')); }
  loadMeta() { return readJSON(path.join(this.dir, 'meta.json'), null); }
  loadPlayers() { return readJSON(path.join(this.dir, 'players.json'), {}); }
  // -> Map('dim|cx,cy,cz' -> Map(i -> id))
  loadEdits() {
    const out = new Map(), root = path.join(this.dir, 'sections');
    for (const d of ['0', '1', '2']) {
      const dd = path.join(root, d);
      if (!fs.existsSync(dd)) continue;
      for (const f of fs.readdirSync(dd)) {
        if (!/^r\.-?\d+\.-?\d+\.json$/.test(f)) continue;
        const o = readJSON(path.join(dd, f), {});
        for (const [sk, a] of Object.entries(o)) { const m = new Map(); for (let i = 0; i + 1 < a.length; i += 2) m.set(a[i], a[i + 1]); out.set(d + '|' + sk, m); }
      }
      for (const f of fs.readdirSync(dd)) {   // then the edits logged since each snapshot
        if (!/^r\.-?\d+\.-?\d+\.log$/.test(f)) continue;
        for (const line of fs.readFileSync(path.join(dd, f), 'utf8').split('\n')) {
          const [sk, i, id] = line.split(' '); if (id === undefined) continue;
          let m = out.get(d + '|' + sk); if (!m) out.set(d + '|' + sk, m = new Map()); m.set(+i, +id);
        }
      }
    }
    return out;
  }
  // dirty: Set('dim|cx,cy,cz'); rewrites each touched region from `modified`; returns files written
  saveEdits(modified, dirty) {
    const regions = new Set();
    for (const mk of dirty) { const [d, sk] = mk.split('|'); regions.add(d + '|' + regionOf(sk)); }
    if (!regions.size) return 0;
    const byRegion = new Map([...regions].map(r => [r, {}]));
    for (const [mk, m] of modified) {
      const [d, sk] = mk.split('|'), r = byRegion.get(d + '|' + regionOf(sk));
      if (!r || !(m instanceof Map) || !m.size) continue;
      const a = []; for (const [i, id] of m) a.push(i, id); r[sk] = a;
    }
    this.flushLog();
    for (const [r, o] of byRegion) {
      const [d, rr] = r.split('|');
      writeAtomic(path.join(this.dir, 'sections', d, `r.${rr}.json`), JSON.stringify(o));
      try { fs.rmSync(path.join(this.dir, 'sections', d, `r.${rr}.log`), { force: true }); } catch {}
    }
    return byRegion.size;
  }
  saveMeta(meta) { writeAtomic(path.join(this.dir, 'meta.json'), JSON.stringify(meta)); }
  savePlayers(players) { writeAtomic(path.join(this.dir, 'players.json'), JSON.stringify(players)); }
  bytes() {
    let n = 0;
    const walk = (d) => { if (!fs.existsSync(d)) return; for (const f of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, f.name); if (f.isDirectory()) walk(p); else n += fs.statSync(p).size; } };
    walk(this.dir); return n;
  }
}
