#!/usr/bin/env node
// Load test: the sharded server (gateway + region workers) in its own process, swarms of protocol-only
// bots (swarm.mjs) ramped step by step. At every step it holds for --hold seconds and measures server
// CPU (all threads), memory, tick time p50/p99 per region server, bandwidth per player, hand-offs and
// their latency, edit propagation latency, and the bots' own CPU. Prints a table and writes JSON.
//   node server-mp/load/run.mjs --steps 100,250,500,1000 --hold 60 --workers 3 --out /tmp/x.json
// Run it capped on a shared box, e.g. systemd-run --user --scope -p CPUQuota=400% -p MemoryMax=4G -- node ...
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url)), ROOT = path.resolve(HERE, '..');
const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d; };
const STEPS = arg('steps', '100,250,500,1000').split(',').map(Number), HOLD = +arg('hold', 60), W = +arg('workers', 3), PORT = +arg('port', 18800);
const SPAN = +arg('span', 20000), TOWNS = +arg('towns', 40), PER_PROC = +arg('per-proc', 500), OUT = arg('out', path.join(os.tmpdir(), 'ew-load.json'));
const SIMR = arg('simr', '3'), VR = arg('vr', '1'), CELL = arg('cell', '256'), HEAP = arg('heap', '3072');
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const world = 'load' + process.pid;
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);

const srv = spawn(process.execPath, [`--max-old-space-size=${HEAP}`, path.join(ROOT, 'main.js'), '--world', world, '--seed', '42', '--host', '127.0.0.1', '--port', String(PORT), '--workers', String(W), '--simr', SIMR, '--vr', VR, '--cell', CELL],
  { env: { ...process.env, EW_MP_OPS: '*', EW_MP_MODS: '0', EW_MP_PACKS: '0', MALLOC_ARENA_MAX: process.env.MALLOC_ARENA_MAX || '2' }, stdio: ['ignore', 'pipe', 'pipe'] });
let srvLog = '';
srv.stdout.on('data', d => { srvLog += d; if (srvLog.length > 1e6) srvLog = srvLog.slice(-5e5); }); srv.stderr.on('data', d => { srvLog += d; });
const swarms = [];
const cleanup = () => { for (const s of swarms) try { s.p.kill('SIGTERM'); } catch {} try { srv.kill('SIGTERM'); } catch {} };
process.on('SIGINT', () => { cleanup(); process.exit(1); });
process.on('exit', cleanup);

const procCpu = (pid) => { try { const f = fs.readFileSync(`/proc/${pid}/stat`, 'utf8').split(') ')[1].split(' '); return (+f[11] + +f[12]) / 100; } catch { return NaN; } };
const threadCpu = (pid, tid) => { try { const f = fs.readFileSync(`/proc/${pid}/task/${tid}/stat`, 'utf8').split(') ')[1].split(' '); return (+f[11] + +f[12]) / 100; } catch { return NaN; } };
const procRss = (pid) => { try { return +(/VmRSS:\s+(\d+)/.exec(fs.readFileSync(`/proc/${pid}/status`, 'utf8'))[1]) / 1024; } catch { return NaN; } };
const status = async () => { try { return await (await fetch(`http://127.0.0.1:${PORT}/status`)).json(); } catch { return null; } };
function addSwarm(count, offset) {
  const p = spawn(process.execPath, ['--max-old-space-size=1024', path.join(HERE, 'swarm.mjs'), '--port', String(PORT), '--count', String(count), '--offset', String(offset), '--span', String(SPAN), '--towns', String(TOWNS), '--rate', '60'], { stdio: ['ignore', 'pipe', 'pipe'] });
  const sw = { p, last: null, buf: '' };
  p.stdout.on('data', d => { sw.buf += d; let i; while ((i = sw.buf.indexOf('\n')) >= 0) { const line = sw.buf.slice(0, i); sw.buf = sw.buf.slice(i + 1); try { sw.last = JSON.parse(line); sw.hist = (sw.hist || []).concat([sw.last]).slice(-50); } catch {} } });
  p.stderr.on('data', d => process.stderr.write('[swarm] ' + d));
  swarms.push(sw);
}
const sum = (f) => swarms.reduce((a, s) => a + (s.last ? f(s.last) : 0), 0);

try {
  for (let i = 0; i < 300 && !/on ws:/.test(srvLog); i++) await sleep(200);
  if (!/on ws:/.test(srvLog)) throw new Error('server did not start:\n' + srvLog);
  log(srvLog.trim().split('\n').pop());
  const idleRss = procRss(srv.pid);
  const results = [];
  let have = 0;
  for (const N of STEPS) {
    while (have < N) { const n = Math.min(PER_PROC - (have % PER_PROC), N - have); addSwarm(n, have); have += n; }
    log(`step ${N}: waiting for arrivals`); const idleNow = procRss(srv.pid);
    const t0 = Date.now();
    while (Date.now() - t0 < 600000) { await sleep(5000); const a = sum(s => s.arrived), st = await status(); log(`  arrived ${a}/${N}, online ${st?.players}, frozen ${st?.workers?.reduce((x, w) => x + (w?.frozen || 0), 0)}, rss ${procRss(srv.pid).toFixed(0)} MB`); if (a >= N * 0.95) break; }
    // hold and measure
    const g0 = threadCpu(srv.pid, srv.pid), c0 = procCpu(srv.pid), b0 = { i: sum(s => s.bytesIn), o: sum(s => s.bytesOut) }, sc0 = sum(s => s.cpuS), h0 = (await status())?.handoffs || 0, tA = Date.now();
    const ticks = [], rss = [], lat = [], own = [];
    await status();   // resets per-worker averages
    while (Date.now() - tA < HOLD * 1000) {
      await sleep(5000);
      const st = await status(); rss.push(procRss(srv.pid));
      if (st?.workers) ticks.push(st.workers.map(w => w?.tick || {}));
      for (const s of swarms) { if (s.last?.editLat?.p50 != null) lat.push(s.last.editLat); if (s.last?.ownLat?.p50 != null) own.push(s.last.ownLat); }
    }
    const secs = (Date.now() - tA) / 1000, cpu = procCpu(srv.pid) - c0, st = await status();
    const online = st?.players || 0;
    const r = {
      players: online, target: N, seconds: +secs.toFixed(0),
      serverCpuPct: +(cpu / secs * 100).toFixed(0), gatewayCpuPct: +((threadCpu(srv.pid, srv.pid) - g0) / secs * 100).toFixed(1), cpuPerPlayerPct: +(cpu / secs * 100 / Math.max(1, online)).toFixed(2),
      rssMB: +Math.max(...rss).toFixed(0), rssPerPlayerMB: +((Math.max(...rss) - idleRss) / Math.max(1, online)).toFixed(2),
      tickP50: Math.max(...ticks.flat().map(t => t.p50 || 0)), tickP99: Math.max(...ticks.flat().map(t => t.p99 || 0)), tickMax: Math.max(...ticks.flat().map(t => t.max || 0)),
      perWorker: st?.workers?.map(w => w && { players: w.players, p50: w.tick?.p50, p99: w.tick?.p99, parts: w.parts, sections: w.sections?.[0], queued: w.queued?.[0], entities: w.entities?.[0], heapMB: w.heapMB, genHeapMB: w.gen?.heapMB, sched: w.sched, fallQ: w.fallQ, be: w.be, edits: w.edits, recycled: w.gen?.recycled, ent0: w.ent0, genMsPerSection: w.gen?.msPerSection, genMade: w.gen?.made, trims: w.trims, shed: w.shed }),
      downKBsPerPlayer: +((sum(s => s.bytesIn) - b0.i) / 1024 / secs / Math.max(1, online)).toFixed(2), upKBsPerPlayer: +((sum(s => s.bytesOut) - b0.o) / 1024 / secs / Math.max(1, online)).toFixed(2),
      handoffsPerMin: +(((st?.handoffs || 0) - h0) / secs * 60).toFixed(1), handoffMs: st?.handoffMs,
      editLatMs: lat.length ? { p50: Math.max(...lat.map(l => l.p50)), p99: Math.max(...lat.map(l => l.p99)) } : null,
      ownEditMs: own.length ? { p50: Math.max(...own.map(l => l.p50)), p99: Math.max(...own.map(l => l.p99)) } : null,
      botCpuPctPer1000: +((sum(s => s.cpuS) - sc0) / secs * 100 / Math.max(1, online) * 1000).toFixed(0),
      corrections: sum(s => s.corrections), errors: sum(s => s.errors),
    };
    results.push(r);
    log(JSON.stringify(r));
    fs.writeFileSync(OUT, JSON.stringify({ when: new Date().toISOString(), host: os.hostname(), cpus: os.cpus().length, workers: W, simR: SIMR, vr: VR, cell: CELL, span: SPAN, towns: TOWNS, idleRssMB: idleRss, results }, null, 1));
  }
  console.log('\nplayers | server CPU | CPU/player | RSS MB | MB/player | tick p50/p99 ms | down/up KB/s/player | handoffs/min (p50/p99 ms) | edit latency p50/p99 ms');
  for (const r of results) console.log(`${r.players} | ${r.serverCpuPct}% | ${r.cpuPerPlayerPct}% | ${r.rssMB} | ${r.rssPerPlayerMB} | ${r.tickP50}/${r.tickP99} | ${r.downKBsPerPlayer}/${r.upKBsPerPlayer} | ${r.handoffsPerMin} (${r.handoffMs?.p50}/${r.handoffMs?.p99}) | ${r.editLatMs?.p50}/${r.editLatMs?.p99}`);
  console.log('results:', OUT);
} catch (e) { console.error('load test failed:', e.stack || e, '\n--- server log ---\n' + srvLog.slice(-3000)); process.exitCode = 1; }
finally {
  for (const s of swarms) try { s.p.kill('SIGTERM'); } catch {}
  await sleep(1000);
  srv.kill('SIGTERM');
  await new Promise(r => { srv.once('exit', r); setTimeout(r, 20000); });
  console.log('--- server log (tail) ---\n' + srvLog.split('\n').filter(l => !/autosave/.test(l)).slice(-15).join('\n'));
  fs.rmSync(path.join(ROOT, 'worlds', world), { recursive: true, force: true });
}
