#!/usr/bin/env node
// Headless soak: the server in its own process + N simulated players (no browsers) for D seconds.
// Two players fly out in different directions (terrain generation and streaming load), the others
// stand at spawn building and breaking, chatting, with night forced so mobs spawn around them.
// Reports server CPU and memory (total and per player), tick timing and bandwidth per player.
//   node server-mp/soak.mjs [--players 4] [--seconds 60]
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Bot } from './lib/bot.js';
import * as P from '../src/net/protocol.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? +process.argv[i + 1] : d; };
const N = arg('players', 4), SECONDS = arg('seconds', 60), PORT = arg('port', 18766);
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ew-soak-'));
const names = Array.from({ length: N }, (_, i) => 'bot' + i);
const world = 'soak' + process.pid;
fs.mkdirSync(path.join(HERE, 'worlds'), { recursive: true });

const child = spawn(process.execPath, ['--max-old-space-size=512', path.join(HERE, 'main.js'), '--world', world, '--seed', '42', '--host', '127.0.0.1', '--port', String(PORT)],
  { env: { ...process.env, EW_MP_OPS: names.join(',') }, stdio: ['ignore', 'pipe', 'pipe'] });
let log = '';
child.stdout.on('data', d => { log += d; }); child.stderr.on('data', d => { log += d; });
const cleanup = () => { try { child.kill('SIGTERM'); } catch {} };
process.on('exit', cleanup);
const CLK = os.constants?.CLK_TCK || 100;
const cpu = () => { const f = fs.readFileSync(`/proc/${child.pid}/stat`, 'utf8').split(') ')[1].split(' '); return (+f[11] + +f[12]) / 100; };
const rss = () => +(/VmRSS:\s+(\d+)/.exec(fs.readFileSync(`/proc/${child.pid}/status`, 'utf8'))[1]) / 1024;
const status = async () => (await fetch(`http://127.0.0.1:${PORT}/status`)).json();

try {
  for (let i = 0; i < 100 && !/on ws:/.test(log); i++) await sleep(100);
  if (!/on ws:/.test(log)) throw new Error('server did not start:\n' + log);
  const idle = { rss: rss(), cpu: cpu() };
  const url = `ws://127.0.0.1:${PORT}/mp`;
  const bots = [];
  for (const n of names) { const b = await new Bot(url, n).join(); bots.push(b); }
  await Promise.all(bots.map(b => b.waitFor(() => b.lastPos?.tp, 60000, 'arrival')));
  for (const [i, b] of bots.entries()) {
    b.send({ t: 'chat', text: i < 2 ? '/gamemode creative' : '/gamemode survival' });
    b.send({ t: 'chat', text: '/give stone 64' });
    if (i === 0) b.send({ t: 'chat', text: '/time set day' });
  }
  await sleep(500);
  const t0 = Date.now(), c0 = cpu(), bytes0 = bots.map(b => [b.bytesIn, b.bytesOut]);
  const rssS = []; let tick = 0;
  const home = bots.map(b => b.pos.slice());
  const timer = setInterval(() => {
    tick++;
    bots.forEach((b, i) => {
      const [hx, hy, hz] = home[i];
      if (tick === 600 && i === 0) b.send({ t: 'chat', text: '/time set night' });
      if (i < 2) {   // explorers: fly out at sprint-flight speed (0.9 blocks a tick), after rising 40 over the spawn
        const dir = i * Math.PI, [x, y, z] = b.pos, up = y < hy + 40 || b.corrections > (b.seenCorr || 0); b.seenCorr = b.corrections;   // straight up above the canopy first (bots have no collision of their own); a refused move means a hill: climb
        b.move(up ? x : x + Math.cos(dir) * 0.9, up ? y + 0.5 : y, up ? z : z + Math.sin(dir) * 0.9, { yaw: -dir - Math.PI / 2, flags: P.MF.fly | P.MF.sprint, sel: 0 });
      } else {       // builders: turn on the spot, place and break in front, chat now and then
        const a = tick / 40, yaw = a, pitch = Math.atan2(-1.62, 2);
        b.move(...b.pos, { yaw, pitch, flags: P.MF.ground, sel: 0 });
        if (tick % 10 === 0) b.act(tick % 20 ? 'rd' : 'ld', { yaw, pitch, sel: 0 });
        if (tick % 200 === 0) b.send({ t: 'chat', text: 'still here ' + tick });
      }
      if (tick % 40 === 0) b.send({ t: 'ping', c: performance.now() });
    });
  }, 50);
  const samples = [];
  while (Date.now() - t0 < SECONDS * 1000) { await sleep(5000); rssS.push(rss()); const s = await status(); samples.push(s); process.stdout.write(`  ${Math.round((Date.now() - t0) / 1000)}s rss ${rssS.at(-1).toFixed(0)}MB tick ${s.tickMsAvg}ms max ${s.maxTickMs} sections ${s.sections.join('/')} entities ${s.entities.join('/')}\n`); }
  clearInterval(timer);
  const secs = (Date.now() - t0) / 1000, used = cpu() - c0, st = samples.at(-1);
  const bw = bots.map((b, i) => ({ name: b.name, role: i < 2 ? 'explorer' : 'builder', downKBs: +((b.bytesIn - bytes0[i][0]) / 1024 / secs).toFixed(2), upKBs: +((b.bytesOut - bytes0[i][1]) / 1024 / secs).toFixed(2), snaps: b.counts.snap || 0, edits: b.counts.edits || 0, corrections: b.corrections, entitiesSeen: b.entities(), lastViolation: st.players.find(p => p.name === b.name)?.lastViolation }));
  const peak = Math.max(...rssS), avgRss = rssS.reduce((a, b) => a + b, 0) / rssS.length;
  const report = {
    players: N, seconds: +secs.toFixed(1),
    serverCpuPct: +(used / secs * 100).toFixed(1), cpuPctPerPlayer: +(used / secs * 100 / N).toFixed(1),
    rssIdleMB: +idle.rss.toFixed(0), rssAvgMB: +avgRss.toFixed(0), rssPeakMB: +peak.toFixed(0), rssPerPlayerMB: +((avgRss - idle.rss) / N).toFixed(1),
    tickMsAvg: st.tickMsAvg, maxTickMs: st.maxTickMs, overruns: st.overruns, sections: st.sections, entities: st.entities, edits: st.edits,
    bandwidth: bw, avgDownKBsPerPlayer: +(bw.reduce((a, b) => a + b.downKBs, 0) / N).toFixed(2), avgUpKBsPerPlayer: +(bw.reduce((a, b) => a + b.upKBs, 0) / N).toFixed(2),
  };
  console.log(JSON.stringify(report, null, 1));
  bots.forEach(b => b.close());
  await sleep(300);
} catch (e) { console.error('soak failed:', e.stack || e, '\n--- server log ---\n' + log.slice(-3000)); process.exitCode = 1; }
finally {
  child.kill('SIGTERM');
  await new Promise(r => { child.once('exit', r); setTimeout(r, 5000); });
  console.log('--- server log (tail) ---\n' + log.split('\n').filter(l => !/autosave/.test(l)).slice(-12).join('\n'));
  fs.rmSync(path.join(HERE, 'worlds', world), { recursive: true, force: true });
  fs.rmSync(dir, { recursive: true, force: true });
}
