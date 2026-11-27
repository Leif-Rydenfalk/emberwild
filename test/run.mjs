// Test runner for the shared build box: runs test files in parallel child processes with a per-file timeout,
// measures wall time and peak memory per file, and kills anything that hangs (open timers or sockets).
//   node test/run.mjs                 fast suite: test/*.test.mjs                  (npm test)
//   node test/run.mjs --slow          statistical / multi-world / soak: test/*.slow.mjs (npm run test:slow)
//   node test/run.mjs --changed       only test files that import (directly or not) a file changed since the
//                                     last green --changed run, or since --since <minutes>  (npm run test:changed)
//   node test/run.mjs a.test.mjs ...  just these files
//   options: --jobs N (default 4), --timeout S (per file, default 60; slow 900), --json, --quiet
// Exit code 1 when any file fails or times out. A summary line is appended to bench/tests.jsonl.
import fs from 'fs';
import path from 'path';
import { spawn } from 'child_process';
import os from 'os';

const root = path.resolve(new URL('..', import.meta.url).pathname);
const argv = process.argv.slice(2);
const flag = (k) => argv.includes('--' + k);
const opt = (k, d) => { const i = argv.indexOf('--' + k); return i >= 0 && argv[i + 1] ? argv[i + 1] : d; };
const slow = flag('slow'), changed = flag('changed');
const jobs = +opt('jobs', 4), timeoutS = +opt('timeout', slow ? 900 : 60);
const cacheFile = path.join(root, 'node_modules/.cache/emberwild-test-changed.json');

// ---------- import graph ----------
const IMPORT = /(?:^|[\s;])(?:import|export)\s[^'"`]*?from\s*['"]([^'"]+)['"]|(?:^|[\s;(])import\s*['"]([^'"]+)['"]|import\(\s*['"]([^'"]+)['"]\s*\)/gm;
export function importsOf(file) {
  let src; try { src = fs.readFileSync(file, 'utf8'); } catch { return []; }
  const out = [];
  for (const m of src.matchAll(IMPORT)) {
    const s = m[1] || m[2] || m[3];
    if (!s || !s.startsWith('.')) continue;
    let p = path.resolve(path.dirname(file), s);
    if (!fs.existsSync(p) && fs.existsSync(p + '.js')) p += '.js';
    if (fs.existsSync(p) && fs.statSync(p).isDirectory()) p = path.join(p, 'index.js');
    if (fs.existsSync(p)) out.push(p);
  }
  return out;
}
// every file a test reaches through its imports (memoised walk)
export function closure(entry, memo = new Map()) {
  const seen = new Set(), stack = [entry];
  while (stack.length) {
    const f = stack.pop(); if (seen.has(f)) continue; seen.add(f);
    let deps = memo.get(f); if (!deps) memo.set(f, deps = importsOf(f));
    for (const d of deps) if (!seen.has(d) && !d.includes('/vendor/')) stack.push(d);
  }
  return seen;
}
function sourceFiles() {
  const out = [];
  const walk = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) { if (!/node_modules|pkg|target/.test(e.name)) walk(p); } else if (/\.(m?js|json)$/.test(e.name)) out.push(p); } };
  for (const d of ['src', 'test', 'server-mp', 'mods']) if (fs.existsSync(path.join(root, d))) walk(path.join(root, d));
  return out;
}
const mtimes = () => Object.fromEntries(sourceFiles().map(f => [path.relative(root, f), fs.statSync(f).mtimeMs]));

// ---------- pick files ----------
const named = argv.filter(a => /\.m?js$/.test(a)).map(a => path.resolve(a));
let files = named.length ? named : fs.readdirSync(path.join(root, 'test')).filter(f => slow ? f.endsWith('.slow.mjs') : f.endsWith('.test.mjs')).sort().map(f => path.join(root, 'test', f));
let now = null, why = '';
if (changed && !named.length) {
  now = mtimes();
  let prev = null; try { prev = JSON.parse(fs.readFileSync(cacheFile, 'utf8')); } catch {}
  const sinceMin = opt('since', null);
  let dirty;
  if (sinceMin) { const t = Date.now() - +sinceMin * 60e3; dirty = Object.keys(now).filter(f => now[f] > t); }
  else if (prev) dirty = Object.keys(now).filter(f => prev[f] !== now[f]);
  else dirty = Object.keys(now).filter(f => now[f] > Date.now() - 60 * 60e3);   // first run: the last hour
  const dirtyAbs = new Set(dirty.map(f => path.join(root, f)));
  const memo = new Map();
  files = files.filter(t => { for (const f of closure(t, memo)) if (dirtyAbs.has(f)) return true; return false; });
  why = `${dirty.length} changed file(s)${dirty.length ? ': ' + dirty.slice(0, 8).join(', ') + (dirty.length > 8 ? ' ...' : '') : ''}`;
}

// ---------- run ----------
const peakKB = (pid) => { try { const s = fs.readFileSync(`/proc/${pid}/status`, 'utf8'); return +(s.match(/VmRSS:\s+(\d+)/) || [])[1] || 0; } catch { return 0; } };
function runOne(file) {
  return new Promise((resolve) => {
    const t0 = performance.now();
    const child = spawn(process.execPath, ['--test', '--test-reporter=tap', '--test-concurrency=1', `--test-timeout=${timeoutS * 1000}`, file], { cwd: root, stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, EW_TEST: '1' } });
    try { os.setPriority(child.pid, 10); } catch {}   // shared build box: tests yield to the live server and builds
    let out = '', peak = 0, timedOut = false;
    child.stdout.on('data', d => out += d); child.stderr.on('data', d => out += d);
    // node --test runs the file in a grandchild: sum the RSS of the whole process group we can see
    const kids = () => { try { return fs.readFileSync(`/proc/${child.pid}/task/${child.pid}/children`, 'utf8').trim().split(/\s+/).filter(Boolean); } catch { return []; } };
    const poll = setInterval(() => { let kb = peakKB(child.pid); for (const k of kids()) kb += peakKB(k); peak = Math.max(peak, kb); }, 100);
    const kill = setTimeout(() => { timedOut = true; for (const k of kids()) { try { process.kill(+k, 'SIGKILL'); } catch {} } child.kill('SIGKILL'); }, timeoutS * 1000 + 5000);
    child.on('close', (code) => {
      clearInterval(poll); clearTimeout(kill);
      const n = (k) => +(out.match(new RegExp(`^# ${k} (\\d+)`, 'm')) || [])[1] || 0;
      resolve({ file: path.relative(root, file), ms: Math.round(performance.now() - t0), mb: Math.round(peak / 1024), code, timedOut, tests: n('tests'), pass: n('pass'), fail: n('fail'), out });
    });
  });
}
const t0 = performance.now(), results = [];
if (!flag('quiet')) console.log(`# ${files.length} test file(s), ${jobs} at a time, ${timeoutS} s each${why ? ' - ' + why : ''}`);
let next = 0;
await Promise.all(Array.from({ length: Math.min(jobs, files.length) }, async () => {
  while (next < files.length) {
    const r = await runOne(files[next++]); results.push(r);
    const bad = r.code !== 0 || r.timedOut;
    if (!flag('quiet') || bad) console.log(`${bad ? 'FAIL' : 'ok  '} ${r.file.padEnd(36)} ${String(r.ms).padStart(6)} ms ${String(r.mb).padStart(5)} MB  ${r.pass}/${r.tests}${r.timedOut ? '  TIMEOUT (killed)' : ''}`);
    if (bad) console.log(r.out.split('\n').filter(l => /^not ok|^\s+(error|expected|actual|message|stack|location):|Error|timed out/i.test(l)).slice(0, 25).join('\n'));
  }
}));
const wall = Math.round(performance.now() - t0), failed = results.filter(r => r.code !== 0 || r.timedOut);
const sum = { t: Date.now(), mode: slow ? 'slow' : changed ? 'changed' : named.length ? 'named' : 'fast', files: results.length, tests: results.reduce((a, r) => a + r.tests, 0),
  fail: failed.length, wallMs: wall, peakMB: Math.max(0, ...results.map(r => r.mb)), slowest: results.slice().sort((a, b) => b.ms - a.ms).slice(0, 3).map(r => `${path.basename(r.file)}:${r.ms}`), load: +fs.readFileSync('/proc/loadavg', 'utf8').split(' ')[0] };
console.log(`# ${sum.tests} tests in ${sum.files} files, ${failed.length} failed file(s), ${(wall / 1000).toFixed(1)} s wall, peak ${sum.peakMB} MB per file (load ${sum.load})`);
if (flag('json')) console.log(JSON.stringify({ ...sum, results: results.map(({ out, ...r }) => r) }));
try { fs.appendFileSync(path.join(root, 'bench/tests.jsonl'), JSON.stringify(sum) + '\n'); } catch {}
if (changed && !failed.length && now) { fs.mkdirSync(path.dirname(cacheFile), { recursive: true }); fs.writeFileSync(cacheFile, JSON.stringify(now)); }
process.exit(failed.length ? 1 : 0);
