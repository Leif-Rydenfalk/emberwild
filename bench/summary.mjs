// Quality snapshot for the Emberwild agent: player frame timings (saves/metrics.jsonl, from real browsers),
// feature coverage (README status counts), tests, bundle size, worldgen speed. Appends one line to
// bench/history.jsonl and prints it, so every cycle can be compared with the last.
import fs from 'fs';
import { execSync } from 'child_process';
const root = new URL('..', import.meta.url).pathname;
const since = Date.now() - 6 * 3600e3;
const rows = fs.existsSync(root + 'saves/metrics.jsonl') ? fs.readFileSync(root + 'saves/metrics.jsonl', 'utf8').trim().split('\n').map(l => { try { return JSON.parse(l); } catch { return null; } }).filter(r => r && r.t > since && r.chunks > 50) : [];
const q = (a, p) => { const s = a.slice().sort((x, y) => x - y); return s.length ? s[Math.min(s.length - 1, Math.floor(s.length * p))] : null; };
const readme = fs.readFileSync(root + 'README.md', 'utf8');
const m = readme.match(/have\D{0,10}(\d+)\D{1,20}partial\D{0,10}(\d+)\D{1,20}missing\D{0,10}(\d+)/i);
let tests = null;
// the runner prints either node:test's "# pass N / # fail N" or its own "# N tests in M files, K failed file(s)"
const parseTests = out => {
  const runner = out.match(/# (\d+) tests in \d+ files, (\d+) failed file/);
  if (runner) return { pass: +runner[1], fail: +runner[2] };
  return { pass: +(out.match(/(?:#|ℹ) pass (\d+)/) || [])[1] || 0, fail: +(out.match(/(?:#|ℹ) fail (\d+)/) || [])[1] || 0 };
};
try { tests = parseTests(execSync('npm test --silent 2>&1', { cwd: root, timeout: 600000 }).toString()); } catch (e) { tests = parseTests(String(e.stdout || '')); if (!tests.fail) tests.fail = -1; }
let gen = null;
try { const { WorldGen } = await import(root + 'src/worldgen.js'); const g = new WorldGen(42); const t0 = performance.now(); for (let i = 0; i < 64; i++) g.generateColumn ? g.generateColumn(0, i % 8, (i / 8) | 0) : g.generate(0, i % 8, (i / 8) | 0); gen = +((performance.now() - t0) / 64).toFixed(2); } catch (e) { gen = 'error: ' + e.message; }
const size = f => { try { return fs.statSync(root + f).size; } catch { return null; } };
const snap = {
  t: Date.now(), samples: rows.length,
  fps: q(rows.map(r => r.fps), 0.5), p95: q(rows.map(r => r.p95), 0.5), worstP99: q(rows.map(r => r.p99), 0.9),
  tris: q(rows.map(r => r.tris), 0.5), calls: q(rows.map(r => r.calls), 0.5), versions: [...new Set(rows.map(r => r.ver))],
  features: m ? { have: +m[1], partial: +m[2], missing: +m[3] } : null, tests,
  genMsPerColumn: gen, bundleGz: size('dist/main.js.gz'), workerGz: size('dist/worker.js.gz'),
  // split build (v0.9+): every gzipped module a fresh browser downloads once (main, workers, shared chunks, wasm)
  allGz: (() => { try { return fs.readdirSync(root + 'dist').filter(f => f.endsWith('.js.gz')).reduce((a, f) => a + fs.statSync(root + 'dist/' + f).size, 0) + (size('dist/pkg/core_bg.wasm.gz') || size('dist/pkg/core_bg.wasm') || 0); } catch { return null; } })(),
  // Leif's M1 per build (the optimizer's proof: compare the newest build with the one before)
  mac: Object.fromEntries([...new Set(rows.filter(r => /Macintosh/.test(r.ua)).map(r => r.ver))].map(v => { const R = rows.filter(r => r.ver === v && /Macintosh/.test(r.ua)); return [v, { n: R.length, fps: q(R.map(r => r.fps), 0.5), p95: q(R.map(r => r.p95), 0.5), p99: q(R.map(r => r.p99), 0.9), aq: q(R.map(r => r.aq ?? null).filter(x => x != null), 0.5) }]; })),
  load: +fs.readFileSync('/proc/loadavg', 'utf8').split(' ')[0],
};
fs.appendFileSync(root + 'bench/history.jsonl', JSON.stringify(snap) + '\n');
console.log(JSON.stringify(snap));
