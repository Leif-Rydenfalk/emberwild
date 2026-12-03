// Summarize a V8 .cpuprofile (node --cpu-prof): top functions by self time and by inclusive time (ms).
//   node bench/cpuprof.mjs file.cpuprofile [--n 40] [--match worldgen]
import { readFileSync } from 'node:fs';
const f = process.argv[2], N = +(process.argv[process.argv.indexOf('--n') + 1] || 40) || 40;
const mi = process.argv.indexOf('--match'), M = mi > 0 ? new RegExp(process.argv[mi + 1]) : null;
const ui = process.argv.indexOf('--under'), U = ui > 0 ? new RegExp(process.argv[ui + 1]) : null;   // only samples whose stack holds a matching function
const p = JSON.parse(readFileSync(f, 'utf8'));
const byId = new Map(p.nodes.map(n => [n.id, n]));
const parent = new Map(); for (const n of p.nodes) for (const c of n.children || []) parent.set(c, n.id);
const dt = new Map(); // node id -> sampled ms
for (let i = 0; i < p.samples.length; i++) dt.set(p.samples[i], (dt.get(p.samples[i]) || 0) + (p.timeDeltas[i] || 0) / 1000);
const name = (n) => { const c = n.callFrame; return (c.functionName || '(anon)') + ' ' + (c.url || '').replace(/^.*\/emberwild\//, '') + ':' + (c.lineNumber + 1); };
const self = new Map(), incl = new Map();
for (const [id, ms] of dt) {
  if (U) { let c = id, ok = false; while (c !== undefined) { if (U.test(name(byId.get(c)))) { ok = true; break; } c = parent.get(c); } if (!ok) continue; }
  const n = byId.get(id); const k = name(n); self.set(k, (self.get(k) || 0) + ms);
  const seen = new Set(); let cur = id;
  while (cur !== undefined) { const kk = name(byId.get(cur)); if (!seen.has(kk)) { seen.add(kk); incl.set(kk, (incl.get(kk) || 0) + ms); } cur = parent.get(cur); }
}
const total = [...dt.values()].reduce((a, b) => a + b, 0);
const show = (m, t) => { console.log(`-- ${t} (total ${Math.round(total)} ms)`); [...m].filter(([k]) => !M || M.test(k)).sort((a, b) => b[1] - a[1]).slice(0, N).forEach(([k, v]) => console.log(String(Math.round(v)).padStart(8), (100 * v / total).toFixed(1).padStart(5) + '%', k)); };
show(self, 'self'); show(incl, 'inclusive');
