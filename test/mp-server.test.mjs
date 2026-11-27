// Multiplayer server (server-mp/): authority over edits, movement bounds, late-join catch-up,
// inventory checks and persistence, with real WebSocket bots against one in-process server.
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { MPServer } from '../server-mp/lib/server.js';
import { Bot } from '../server-mp/lib/bot.js';
import { BY_NAME as B } from '../src/blocks.js';

const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ew-mp-'));
let srv, url;
const quiet = () => {};
const arrived = (b) => b.waitFor(() => b.lastPos?.tp, 20000, 'arrival');
const ticks = (n) => sleep(n * 50 + 30);
const bots = [];
const bot = (...a) => { const b = new Bot(...a); bots.push(b); return b; };
// npm test must always finish: whatever happens, close every socket and the server, and never let
// a stray handle keep this file's process alive
after(async () => {
  for (const b of bots) b.close();
  await srv?.stop().catch(() => {});
  fs.rmSync(dir, { recursive: true, force: true });
  setTimeout(() => process.exit(process.exitCode ?? 0), 1500).unref();
});
const session = (name) => [...srv.sessions.values()].find(s => s.name === name);

test('multiplayer server', { timeout: 90000 }, async (t) => {
  try { await run(t); } finally { for (const b of bots) b.close(); await srv?.stop(); }
});
async function run(t) {
  srv = await new MPServer({ dir, name: 'test', seed: '42', port: 0, host: '127.0.0.1', log: quiet, autosaveTicks: 1e9 }).start();
  url = `ws://127.0.0.1:${srv.port}/mp`;
  const A = await bot(url, 'Alda').join(), Bb = await bot(url, 'Brann').join();
  await Promise.all([arrived(A), arrived(Bb)]);
  const g = srv.game, w = g.worlds[0];
  const x0 = Math.floor(A.pos[0]), z0 = Math.floor(A.pos[2]);
  const y0 = Math.floor(A.pos[1]) - 1;
  // a stone platform with air above, so the aim below is exact
  const list = [];
  for (let dx = -4; dx <= 6; dx++) for (let dz = -3; dz <= 3; dz++) { list.push([x0 + dx, y0, z0 + dz, B.stone]); for (let k = 1; k <= 5; k++) list.push([x0 + dx, y0 + k, z0 + dz, 0]); }
  w.setMany(list);
  const sa = session('Alda'), sb = session('Brann');
  for (const [s, id] of [[sa, B.dirt], [sb, B.cobblestone]]) { s.player.mode = 'survival'; s.player.inv.fill(null); s.player.inv[0] = { id, n: 5 }; }
  const pitch = Math.atan2(-1.62, 2);
  A.move(x0 + 0.5, y0 + 1, z0 + 0.5, { yaw: -Math.PI / 2, pitch });
  for (let k = 1; k <= 4; k++) { Bb.move(x0 + 0.5 + k, y0 + 1, z0 + 0.5, { yaw: Math.PI / 2, pitch }); await ticks(1); }
  await ticks(4);
  assert.equal(A.corrections + Bb.corrections, 0, 'plain moves are accepted: ' + (sa.lastViolation || sb.lastViolation));

  await t.test('edit authority: two players place on the same block, both see one result', { timeout: 20000 }, async () => {
    const C = (x0 + 2) + ',' + (y0 + 1) + ',' + z0;
    // both predicted their own block there
    A.send({ t: 'pred', dim: 0, list: [[x0 + 2, y0 + 1, z0, B.dirt]] });
    Bb.send({ t: 'pred', dim: 0, list: [[x0 + 2, y0 + 1, z0, B.cobblestone]] });
    A.act('rd', { yaw: -Math.PI / 2, pitch, sel: 0 });
    Bb.act('rd', { yaw: Math.PI / 2, pitch, sel: 0 });
    // mouse up again (a click, not a held button: holding keeps placing every 4 ticks, as in the browser)
    A.move(...A.pos, { yaw: -Math.PI / 2, pitch }); Bb.move(...Bb.pos, { yaw: Math.PI / 2, pitch });
    await ticks(16);
    const got = w.get(x0 + 2, y0 + 1, z0);
    assert.ok(got === B.dirt || got === B.cobblestone, 'the contested cell holds one of the two blocks: ' + got);
    for (const k of new Set([...A.edits.keys(), ...Bb.edits.keys()].filter(k => k !== undefined))) {
      const [x, y, z] = k.split(',').map(Number);
      assert.equal(A.edits.get(k), w.get(x, y, z), 'Alda sees the server block at ' + k);
      assert.equal(Bb.edits.get(k), w.get(x, y, z), 'Brann sees the server block at ' + k);
    }
    assert.equal(A.edits.get(C), got); assert.equal(Bb.edits.get(C), got);
    // the loser was told its prediction was wrong
    const loser = got === B.dirt ? Bb : A;
    assert.ok(loser.msgs.some(m => m.t === 'set'), 'the losing prediction is corrected');
    assert.equal(sa.player.inv[0].n, 4, 'Alda paid one dirt'); assert.equal(sb.player.inv[0].n, 4, 'Brann paid one cobblestone (placed somewhere valid)');
    await A.waitFor(() => A.inv?.inv[0]?.n === 4, 3000, 'inventory push');
    // then Brann (creative now) breaks the contested block: the last valid edit wins for both
    sb.player.mode = 'creative';
    const bp = Math.atan2(-(1.62 - 0.5), 2);
    Bb.move(x0 + 4.5, y0 + 1, z0 + 0.5, { yaw: Math.PI / 2, pitch: bp });
    if (w.get(x0 + 3, y0 + 1, z0) > 0) w.set(x0 + 3, y0 + 1, z0, 0);   // clear the line of sight
    await ticks(3);
    Bb.act('ld', { yaw: Math.PI / 2, pitch: bp, sel: 0 });
    Bb.move(...Bb.pos, { yaw: Math.PI / 2, pitch: bp });
    await ticks(4);
    assert.equal(w.get(x0 + 2, y0 + 1, z0), 0, 'broken');
    assert.equal(A.edits.get(C), 0); assert.equal(Bb.edits.get(C), 0);
    sb.player.mode = 'survival';
  });

  await t.test('movement: speed, rise and noclip are refused and corrected', { timeout: 20000 }, async () => {
    const before = sa.player.pos.clone(), c0 = A.corrections;
    A.move(before.x + 60, before.y, before.z);
    await A.waitFor(() => A.corrections > c0, 3000, 'speed correction');
    assert.ok(sa.player.pos.distanceTo(before) < 0.01, 'server kept the old position');
    assert.ok(/speed/.test(sa.lastViolation));
    await ticks(2);
    A.move(before.x, before.y + 12, before.z);
    await A.waitFor(() => A.corrections > c0 + 1, 3000, 'rise correction');
    await ticks(2);
    A.move(before.x, y0 - 0.5, before.z);                   // inside the stone platform
    await A.waitFor(() => A.corrections > c0 + 2, 3000, 'noclip correction');
    assert.ok(/inside/.test(sa.lastViolation));
    await ticks(2);
    A.move(before.x + 0.3, before.y, before.z + 0.2);
    await ticks(3);
    assert.ok(Math.abs(sa.player.pos.x - (before.x + 0.3)) < 1e-3, `a normal step is accepted (${sa.lastViolation}, await ${sa.awaitTeleport}, ${sa.player.pos.toArray()} vs ${before.toArray()})`);
  });

  await t.test('late join: a new player gets the edit set of the columns it asks for', { timeout: 20000 }, async () => {
    w.set(x0 + 5, y0 + 1, z0 + 2, B.glass ?? B.stone);
    await ticks(2);
    const Cb = await bot(url, 'Cira').join();
    await arrived(Cb);
    Cb.send({ t: 'need', dim: 0, cols: [[(x0 + 5) >> 4, (z0 + 2) >> 4], [(x0 + 2) >> 4, z0 >> 4]] });
    await Cb.waitFor(() => Cb.counts.cols, 3000, 'cols');
    assert.equal(Cb.edits.get((x0 + 5) + ',' + (y0 + 1) + ',' + (z0 + 2)), B.glass ?? B.stone);
    for (const [k, v] of Cb.edits) { const [x, y, z] = k.split(',').map(Number); assert.equal(v, w.get(x, y, z), 'catch-up matches the server at ' + k); }
    assert.ok(Cb.edits.size >= 50, 'the platform edits came along: ' + Cb.edits.size);
    // and sees the others in its snapshots
    await Cb.waitFor(() => [...Cb.snap.values()].some(s => s.kind === 3 && s.type === 'Alda'), 3000, 'Alda in snapshots');
    Cb.close();
  });

  await t.test('inventory: rearranging is accepted, duplicating is refused', { timeout: 20000 }, async () => {
    const inv = sa.player.inv.map(s => s && { ...s });
    const moved = inv.slice(); moved[5] = moved[0]; moved[0] = null;
    A.send({ t: 'sync', close: true, inv: moved, armor: sa.player.armor, offhand: sa.player.offhand, cursor: null, crafts: [], dropped: [], be: null });
    await A.waitFor(() => A.msgs.some(m => m.t === 'inv' && m.ok === true), 3000, 'sync ok');
    assert.equal(sa.player.inv[5]?.id, B.dirt); assert.equal(sa.player.inv[0], null);
    const dup = sa.player.inv.map(s => s && { ...s }); dup[6] = { id: B.dirt, n: 64 };
    A.send({ t: 'sync', close: true, inv: dup, armor: sa.player.armor, offhand: sa.player.offhand, cursor: null, crafts: [], dropped: [], be: null });
    await A.waitFor(() => A.msgs.some(m => m.t === 'inv' && m.ok === false), 3000, 'sync refused');
    assert.equal(sa.player.inv[6], null, 'no free dirt');
  });

  await t.test('persistence: edits and players survive a restart', { timeout: 20000 }, async () => {
    const cells = [[x0 + 5, y0 + 1, z0 + 2], [x0 - 4, y0, z0 - 3], [x0 + 2, y0 + 1, z0]].map(([x, y, z]) => [x, y, z, w.get(x, y, z)]);
    const inv = JSON.stringify(sa.player.inv), pos = sa.player.pos.toArray();
    A.close(); Bb.close();
    await ticks(4);
    await srv.stop();
    srv = await new MPServer({ dir, name: 'test', port: 0, host: '127.0.0.1', log: quiet, autosaveTicks: 1e9 }).start();
    url = `ws://127.0.0.1:${srv.port}/mp`;
    const w2 = srv.game.worlds[0];
    for (const [x, y, z, id] of cells) { w2.loadSection(x >> 4, y >> 4, z >> 4); assert.equal(w2.get(x, y, z), id, `block at ${x},${y},${z}`); }
    const A2 = await bot(url, 'Alda').join();
    assert.equal(JSON.stringify(A2.welcome.player.inv), inv, 'inventory restored');
    assert.ok(Math.hypot(...A2.welcome.player.pos.map((v, i) => v - pos[i])) < 0.01, 'position restored');
    const thief = bot(url, 'Alda', { token: 'someone-else' });
    await assert.rejects(thief.join(), /belongs to someone else/);
    A2.close();
  });

}
