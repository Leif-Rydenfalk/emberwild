// Test runner for the shared build box: runs test files in parallel child processes with a per-file timeout,
// measures wall time and peak memory per file, and kills anything that hangs (open timers or sockets).
//   node test/run.mjs                 fast suite: test/*.test.mjs                  (npm test)
//   node test/run.mjs --slow          statistical / multi-world / soak: test/*.slow.mjs (npm run test:slow)
//   node test/run.mjs --changed       only test files whose import closure changed since that file last passed
//                                     (or --since <minutes>)                            (npm run test:changed)
//   node test/run.mjs a.test.mjs ...  just these files
//   options: --jobs N (default 4), --timeout S (per file, default 60; slow 900), --json, --quiet
// Exit code 1 when any file fails or times out. A summary line is appended to bench/tests.jsonl.
import fs from 'fs';
import path from 'path';
import { spawn } from 'child_process';
import os from 'os';
import { acquire } from './lock.mjs';

const root = path.resolve(new URL('..', import.meta.url).pathname);
const argv = process.argv.slice(2);
const flag = (k) => argv.includes('--' + k);
const opt = (k, d) => { const i = argv.indexOf('--' + k); return i >= 0 && argv[i + 1] ? argv[i + 1] : d; };
const slow = flag('slow'), changed = flag('changed');
const load1 = +fs.readFileSync('/proc/loadavg', 'utf8').split(' ')[0];
// a busy box (load > 40) gets at most 2 test processes at a time, whatever --jobs asks for
let jobs = Math.max(1, Math.min(+opt('jobs', 4), load1 > 40 ? 2 : Infinity)); const timeoutS = +opt('timeout', slow ? 900 : 60);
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

// ---------- pick files ----------
const named = argv.filter(a => /\.m?js$/.test(a)).map(a => path.resolve(a));
let files = named.length ? named : fs.readdirSync(path.join(root, 'test')).filter(f => slow ? f.endsWith('.slow.mjs') : f.endsWith('.test.mjs')).sort().map(f => path.join(root, 'test', f));
// --changed: a test file reruns when any file it reaches through its imports changed since it last passed
// (per-file signature of the closure's mtimes, kept in node_modules/.cache), or when it never passed yet.
// Every run of this runner records passes, so `npm test` also refreshes the cache.
let why = '', cache = {};
try { cache = JSON.parse(fs.readFileSync(cacheFile, 'utf8')); } catch {}
const memo = new Map();
const sigOf = (t) => { let h = 2166136261; for (const f of [...closure(t, memo)].sort()) { let m = 0; try { m = fs.statSync(f).mtimeMs; } catch {} const s = path.relative(root, f) + m; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); } return (h >>> 0).toString(16); };
const sigs = new Map(files.map(t => [t, sigOf(t)]));
if (changed && !named.length) {
  const sinceMin = opt('since', null);
  const before = files.length;
  if (sinceMin) { const t = Date.now() - +sinceMin * 60e3; files = files.filter(f => [...closure(f, memo)].some(d => { try { return fs.statSync(d).mtimeMs > t; } catch { return false; } })); }
  else files = files.filter(t => cache[path.relative(root, t)] !== sigs.get(t));
  why = `${before - files.length} of ${before} unchanged since they last passed`;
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
// one heavy test job at a time on the whole machine (test/lock.mjs); the wait does not count toward the run
if (files.length) await acquire(`npm ${slow ? 'run test:slow' : changed ? 'run test:changed' : 'test'} in ${root}`, { maxMin: slow ? 120 : 20 });
{ const l = +fs.readFileSync('/proc/loadavg', 'utf8').split(' ')[0]; if (l > 40) jobs = Math.min(jobs, 2); }   // the load may have changed while queued
const t0 = performance.now(), results = [];
if (!flag('quiet')) console.log(`# ${files.length} test file(s), ${jobs} at a time${load1 > 40 ? ` (load ${load1})` : ''}, ${timeoutS} s each${why ? ' - ' + why : ''}`);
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
// remember what passed (a fresh read first: other builders may run the suite at the same time)
try { cache = JSON.parse(fs.readFileSync(cacheFile, 'utf8')); } catch {}
for (const r of results) { const k = r.file, abs = path.join(root, k); if (r.code === 0 && !r.timedOut && sigs.has(abs)) cache[k] = sigs.get(abs); else delete cache[k]; }
try { fs.mkdirSync(path.dirname(cacheFile), { recursive: true }); fs.writeFileSync(cacheFile + '.tmp', JSON.stringify(cache)); fs.renameSync(cacheFile + '.tmp', cacheFile); } catch {}
process.exit(failed.length ? 1 : 0);
