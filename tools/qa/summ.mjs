// summarise one flight run: node summ.mjs <runDir>  -> prints a table and writes runDir/summary.json
import fs from 'fs'; import path from 'path';
const dir = process.argv[2]; const log = fs.readFileSync(path.join(dir, 'run.log'), 'utf8').split('\n');
const rows = [];
for (const l of log) {
  const m = l.match(/^js (\S+) (.*)$/); if (!m) continue; let o; try { o = JSON.parse(m[2]); } catch { rows.push({ name: m[1], raw: m[2].slice(0, 300) }); continue; }
  const ph = (o.ph && typeof o.ph === 'object') ? o.ph : o; const x = ph.x || {};
  rows.push({ name: m[1], fps: ph.fps, fps10: ph.fps10, p50: ph.ft?.p50, p95: ph.ft?.p95, p99: ph.ft?.p99, max: ph.ft?.max, lt: ph.lt?.max, ltTop: ph.lt?.top, spikes: ph.spikes?.causes,
    tris: ph.tris, calls: ph.calls, heap: ph.heap, gpu: ph.gpu?.p50, gpuBy: ph.gpu?.by, holes: ph.holes, own: ph.own, nb: ph.nb, far: ph.far, pops: ph.pops, err: ph.errs, px: ph.px,
    flown: x.flown, left: x.left, sprint: x.sprintShare, pos: x.pos, blocked: x.blocked, target: x.target, start: x.start, tpMs: x.tpMs, kinds: x.kinds, inv: x.invOpenMs,
    final: o.final, all: o.all ? { fps: o.all.fps, fps10: o.all.fps10, ft: o.all.ft, lt: o.all.lt, tris: o.all.tris, trisMax: o.all.trisMax, calls: o.all.calls, heap: o.all.heap, spikes: o.all.spikes?.causes, errs: o.all.errs } : undefined });
}
const other = log.filter((l) => /^(shot |fail |error|PAGE|UNCAUGHT|note|gpu:|playing after|warning)/.test(l)).map((l) => l.slice(0, 220));
fs.writeFileSync(path.join(dir, 'summary.json'), JSON.stringify({ rows, other }, null, 1));
for (const r of rows) console.log(r.name, JSON.stringify(r).slice(0, 900));
console.log(other.join('\n'));
