// Inventory follows the name: the multiplayer server takes what a player carries from their profile
// (server/src/main.rs /api/profile, src/profile.js) when they join, and writes it back when they leave.
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { MPServer } from '../server-mp/lib/server.js';
import { Bot } from '../server-mp/lib/bot.js';
import { BY_NAME as B } from '../src/blocks.js';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ew-prof-'));
let srv, api; const posted = [], bots = [];
after(async () => { for (const b of bots) b.close(); await srv?.stop().catch(() => {}); api?.close(); fs.rmSync(dir, { recursive: true, force: true }); setTimeout(() => process.exit(process.exitCode ?? 0), 1500).unref(); });

test('profile inventory comes in on join and goes back on leave', { timeout: 60000 }, async () => {
  api = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x');
    if (req.method === 'GET' && u.pathname === '/api/profile') {
      if (u.searchParams.get('name') !== 'Vivi') { res.writeHead(404); res.end('{}'); return; }
      res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ v: 1, name: 'Vivi', at: 1, player: { inv: [{ id: B.torch, n: 9 }, ...Array(35).fill(null)], level: 3 } })); return;
    }
    if (req.method === 'POST') { let b = ''; req.on('data', d => b += d); req.on('end', () => { posted.push(JSON.parse(b)); res.writeHead(200); res.end('{}'); }); return; }
    res.writeHead(404); res.end();
  }).listen(0, '127.0.0.1');
  await new Promise(r => api.once('listening', r));
  srv = await new MPServer({ dir, name: 'p', port: 0, host: '127.0.0.1', log: () => {}, profileApi: `http://127.0.0.1:${api.address().port}`, autosaveTicks: 1e9 }).start();
  const V = new Bot(`ws://127.0.0.1:${srv.port}/mp`, 'Vivi'); bots.push(V);
  await V.join();
  assert.equal(V.welcome.player.inv[0]?.id, B.torch); assert.equal(V.welcome.player.inv[0]?.n, 9); assert.equal(V.welcome.player.level, 3);
  await V.waitFor(() => V.lastPos?.tp, 30000, 'arrival');
  [...srv.sessions.values()][0].player.inv[1] = { id: B.stone, n: 5 };   // something found in the shared world
  V.close();
  for (let i = 0; i < 40 && !posted.length; i++) await new Promise(r => setTimeout(r, 100));
  const p = posted.at(-1);
  assert.equal(p?.name, 'Vivi'); assert.equal(p.player.inv[0].n, 9); assert.equal(p.player.inv[1].id, B.stone);
});
