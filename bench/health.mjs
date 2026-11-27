// Load health for the lead: the last hour (or --hours N) of client error reports (saves/errors.jsonl) and perf
// samples (saves/metrics.jsonl), per browser and build. Exit code 1 when any error was reported.
//   node bench/health.mjs [--hours 1] [--json]
import fs from 'fs';
import { summarise } from './optimize.mjs';
const root = new URL('..', import.meta.url).pathname;
const i = process.argv.indexOf('--hours'), hours = i > 0 ? +process.argv[i + 1] : 1, t0 = Date.now() - hours * 3600e3;
const lines = (f) => { try { return fs.readFileSync(root + f, 'utf8').trim().split('\n').map(l => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean); } catch { return []; } };
const who = (ua = '') => /Macintosh/.test(ua) ? 'mac' : /Windows/.test(ua) ? 'windows' : /Android|iPhone/.test(ua) ? 'mobile' : /Linux/.test(ua) ? 'linux' : 'other';
const errs = {}, kinds = {};
for (const e of lines('saves/errors.jsonl')) {
  if (e.st < t0) continue;
  for (const x of e.r?.errs || []) {
    const k = `${who(e.r.ua)} ${e.r.ver} ${x.kind}: ${String(x.msg).slice(0, 160)}${x.src ? ' @' + x.src : ''}`;
    errs[k] = (errs[k] || 0) + (x.n || 1); kinds[x.kind] = (kinds[x.kind] || 0) + (x.n || 1);
  }
}
const groups = {};
for (const r of lines('saves/metrics.jsonl')) if (r.t >= t0) (groups[`${who(r.ua)} ${r.ver}`] ||= []).push(r);
const perf = Object.fromEntries(Object.entries(groups).map(([k, R]) => { const s = summarise(R); return [k, { samples: s.n, fps: s.fps, p50: s.p50, p95: s.p95, p99: s.p99, cpu: s.cpuTotal, gpu: s.gpu, ttfr: s.ttfr, holesPerMin: s.holesPerMin, aq: s.aq, boot: s.boot, last: s.to }]; }));
if (process.argv.includes('--json')) console.log(JSON.stringify({ hours, kinds, errors: errs, perf }));
else {
  console.log(`# Emberwild health, last ${hours} h`);
  console.log(Object.keys(kinds).length ? `errors by kind: ${JSON.stringify(kinds)}` : 'no error reports');
  for (const [k, n] of Object.entries(errs).sort((a, b) => b[1] - a[1]).slice(0, 25)) console.log(`  ${n}x ${k}`);
  for (const [k, p] of Object.entries(perf)) console.log(`${k}: ${p.samples} samples, fps ${p.fps}, frame p50/p95/p99 ${p.p50}/${p.p95}/${p.p99} ms, cpu ${p.cpu} ms, gpu% ${JSON.stringify(p.gpu)}, ttfr ${p.ttfr ?? '-'} ms, holes/min ${p.holesPerMin ?? '-'}, aq ${p.aq ?? '-'}${p.boot ? ', boot ' + JSON.stringify(p.boot) : ''}, last ${p.last}`);
  if (!Object.keys(perf).length) console.log('no perf samples (nobody playing)');
}
process.exit(Object.keys(kinds).length ? 1 : 0);
