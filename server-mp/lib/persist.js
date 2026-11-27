// Server world on disk: server-mp/worlds/<name>/
//   meta.json      seed, time, block entities, systems, schedules, flags (HeadlessGame.serializeMeta)
//   players.json   { name: { tokenHash, op, data: Player.serialize() + dim } }
//   sections/<dim>/r.<rx>.<rz>.json   sparse player edits of the 16x16 columns of one region:
//                  { "cx,cy,cz": [localIndex, id, localIndex, id, ...] }
// Only regions with new edits are rewritten; every write goes to a temp file and is renamed into place.
import fs from 'node:fs';
import path from 'node:path';

export const REGION = 16;   // columns per region side

export function writeAtomic(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = file + '.tmp' + process.pid;
  fs.writeFileSync(tmp, data);
  fs.renameSync(tmp, file);
}
const readJSON = (f, dflt) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return dflt; } };
const regionOf = (sk) => { const [cx, , cz] = sk.split(',').map(Number); return Math.floor(cx / REGION) + '.' + Math.floor(cz / REGION); };

export class WorldStore {
  constructor(dir) { this.dir = dir; }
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
    for (const [r, o] of byRegion) { const [d, rr] = r.split('|'); writeAtomic(path.join(this.dir, 'sections', d, `r.${rr}.json`), JSON.stringify(o)); }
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
