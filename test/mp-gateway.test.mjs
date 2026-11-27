// Sharded multiplayer (server-mp/lib/gateway.js + region-worker.js): two region servers behind one
// gateway. A player flying across a cell border is handed off without a teleport; players on
// different region servers see each other; an edit made on one region server reaches a player on the
// other; the per-region edit log survives a restart.
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Gateway, ownerOf } from '../server-mp/lib/gateway.js';
import { Bot } from '../server-mp/lib/bot.js';
import { MF } from '../src/net/protocol.js';

const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ew-gw-'));
const CELL = 64;
let gw; const bots = [];
const bot = (...a) => { const b = new Bot(...a); bots.push(b); return b; };
after(async () => {
  for (const b of bots) b.close();
  await gw?.stop().catch(() => {});
  fs.rmSync(dir, { recursive: true, force: true });
  setTimeout(() => process.exit(process.exitCode ?? 0), 1500).unref();
});
const start = async () => { gw = await new Gateway({ dir, name: 'gw', seed: '42', port: 0, host: '127.0.0.1', ops: ['*'], workers: 2, cell: CELL, simR: 2, vr: 1, log: () => {}, autosaveTicks: 1e9 }).start(); return `ws://127.0.0.1:${gw.port}/mp`; };
// first x (stepping 8 from x0 along +x) whose cell another server owns
const otherCell = (x0, z, me) => { for (let x = x0; x < x0 + 64 * CELL; x += 8) if (ownerOf(0, x, z, CELL, 2) !== me && ownerOf(0, x + 8, z, CELL, 2) !== me) return x + 8; return null; };

test('gateway with two region servers', { timeout: 120000 }, async (t) => {
  let url = await start();
  const A = await bot(url, 'Ash').join();
  await A.waitFor(() => A.lastPos?.tp, 30000, 'arrival');
  A.send({ t: 'chat', text: '/gamemode creative' });
  await sleep(300);
  const [x0, y0, z0] = A.pos, me = ownerOf(0, x0, z0, CELL, 2);
  const tx = otherCell(x0, z0, me);
  assert.ok(tx !== null, 'a cell of the other server nearby');

  await t.test('hand-off: flying across a cell border moves the player to the other server, no teleport', { timeout: 40000 }, async () => {
    const y = y0 + 40;
    for (let k = 0; A.pos[1] < y && k < 200; k++) { A.move(A.pos[0], A.pos[1] + 0.5, A.pos[2], { flags: MF.fly }); await sleep(50); }
    const tps = A.msgs.filter(m => m.t === 'pos').length;
    for (let k = 0; A.pos[0] < tx + 6 && k < 600; k++) { A.move(A.pos[0] + 0.6, y, A.pos[2], { flags: MF.fly }); await sleep(50); }
    await sleep(1500);
    assert.ok(gw.stats.handoffs >= 1, 'handed off');
    assert.equal(gw.sessions.get([...gw.sessions.keys()][0]).worker, ownerOf(0, A.pos[0], A.pos[2], CELL, 2));
    assert.equal(A.msgs.filter(m => m.t === 'pos').length, tps, 'no position reset on the way');
    assert.ok(gw.handoffMs.q(0.5) !== null && gw.handoffMs.q(0.5) < 3000, 'hand-off latency ' + gw.handoffMs.q(0.5) + ' ms');
    // the new server simulates: a refused move is answered by it
    const c0 = A.corrections; A.move(A.pos[0] + 80, y, A.pos[2], { flags: MF.fly });
    await A.waitFor(() => A.corrections > c0, 5000, 'correction from the new region server');
  });

  await t.test('across servers: players see each other and each other\'s edits', { timeout: 40000 }, async () => {
    const B = await bot(url, 'Birch').join();
    await B.waitFor(() => B.lastPos?.tp, 30000, 'arrival');
    B.send({ t: 'chat', text: '/gamemode creative' }); await sleep(300);
    // Birch flies up to the border on its side, Ash waits just across it
    const y = A.pos[1];
    for (let k = 0; B.pos[1] < y && k < 300; k++) { B.move(B.pos[0], B.pos[1] + 0.5, B.pos[2], { flags: MF.fly }); await sleep(50); }
    for (let k = 0; B.pos[0] < tx - 12 && k < 600; k++) { B.move(Math.min(tx - 12, B.pos[0] + 0.6), y, A.pos[2], { flags: MF.fly }); await sleep(50); }
    await sleep(800);
    const sa = [...gw.sessions.values()].find(s => s.name === 'Ash'), sb = [...gw.sessions.values()].find(s => s.name === 'Birch');
    assert.notEqual(sa.worker, sb.worker, 'Ash and Birch are on different region servers');
    await B.waitFor(() => [...B.snap.values()].some(s => s.kind === 3 && s.type === 'Ash'), 5000, 'Ash in Birch\'s snapshots');
    await A.waitFor(() => [...A.snap.values()].some(s => s.kind === 3 && s.type === 'Birch'), 5000, 'Birch in Ash\'s snapshots');
    // Ash builds right next to itself (on its own server): Birch, on the other server, sees it
    const [ax, ay, az] = A.pos.map(Math.floor);
    A.send({ t: 'wedit', dim: 0, list: [ax - 3, ay - 2, az, 1] });
    await B.waitFor(() => B.edits.get(`${ax - 3},${ay - 2},${az}`) === 1, 5000, 'the edit made on the other server');
    B.close();
  });

  await t.test('persistence: the region edit log is replayed after a restart', { timeout: 40000 }, async () => {
    const [x, y, z] = A.pos.map(Math.floor);
    A.send({ t: 'wedit', dim: 0, list: [x, y - 3, z, 1] });
    await A.waitFor(() => A.edits.get(`${x},${y - 3},${z}`) === 1, 5000, 'edit');
    await sleep(1500);   // the log is flushed every second
    const logs = fs.readdirSync(path.join(dir, 'sections', '0')).filter(f => f.endsWith('.log') || f.endsWith('.json'));
    assert.ok(logs.length, 'region files written');
    A.close(); await sleep(300);
    await gw.stop();
    url = await start();
    const A2 = await bot(url, 'Ash').join();
    await A2.waitFor(() => A2.lastPos?.tp, 30000, 'arrival again');
    A2.send({ t: 'need', dim: 0, cols: [[x >> 4, z >> 4]] });
    await A2.waitFor(() => A2.counts.cols, 5000, 'cols');
    assert.equal(A2.edits.get(`${x},${y - 3},${z}`), 1, 'edit survived');
    assert.ok(Math.abs(A2.welcome.player.pos[0] - A.pos[0]) < 2, 'position survived the hand-off and restart');
  });
});
