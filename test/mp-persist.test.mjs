// A locked shared world keeps everything: build a house and a chest, change the terrain generator, restart the
// server (with another seed asked for, even): every block, the chest and the inventory are identical, on the
// server and for a client whose own generator changed too (it gets the difference as edits).
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { MPServer } from '../server-mp/lib/server.js';
import { Bot } from '../server-mp/lib/bot.js';
import { WorldGen } from '../src/worldgen.js';
import { BY_NAME as B } from '../src/blocks.js';
import { sectionFrom } from '../src/chunkstore.js';
import { seedFromString } from '../src/noise.js';
import { sectionHash, unpackSection } from '../src/net/protocol.js';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ew-lock-')), wdir = path.join(dir, 'shared'), bdir = path.join(dir, 'backups');
let srv; const bots = [];
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const realGen = WorldGen.prototype.generateSection;
after(async () => { WorldGen.prototype.generateSection = realGen; for (const b of bots) b.close(); await srv?.stop().catch(() => {}); fs.rmSync(dir, { recursive: true, force: true }); setTimeout(() => process.exit(process.exitCode ?? 0), 1500).unref(); });
const start = (o = {}) => new MPServer({ dir: wdir, name: 'shared', seed: '777', port: 0, host: '127.0.0.1', log: () => {}, ops: ['*'], lock: true, backupDir: bdir, autosaveTicks: 1e9, ...o }).start();
const join = async (name) => { const b = new Bot(`ws://127.0.0.1:${srv.port}/mp`, name); bots.push(b); await b.join(); await b.waitFor(() => b.lastPos?.tp, 30000, 'arrival'); return b; };

test('locked world: builds, chests and inventories survive a generator change and a restart', { timeout: 120000 }, async () => {
  srv = await start();
  const A = await join('Leif');
  const g = srv.game, w = g.worlds[0];
  const [px, py, pz] = A.pos.map(Math.floor), x0 = px + 3, y0 = py - 1, z0 = pz + 3;
  // a 5x5 plank house, 4 high, with a chest inside
  const list = [];
  for (let dx = 0; dx < 5; dx++) for (let dz = 0; dz < 5; dz++) for (let dy = 0; dy <= 4; dy++) {
    const wall = dx === 0 || dx === 4 || dz === 0 || dz === 4 || dy === 0 || dy === 4;
    list.push(x0 + dx, y0 + dy, z0 + dz, wall ? B.oak_planks : 0);
  }
  list.push(x0 + 2, y0 + 1, z0 + 2, B.chest);
  A.send({ t: 'wedit', dim: 0, list });
  await A.waitFor(() => A.edits.get(`${x0 + 2},${y0 + 1},${z0 + 2}`) === B.chest, 5000, 'house built');
  g.inDim(0, () => { const be = g.blockEntity(x0 + 2, y0 + 1, z0 + 2, 'chest'); be.items[0] = { id: B.iron_ingot, n: 17 }; be.items[5] = { id: B.torch, n: 3 }; });
  const sa = [...srv.sessions.values()][0]; sa.player.inv[0] = { id: B.stone, n: 42 };
  await sleep(1300);   // the edit log and the terrain register are fsynced every second
  // the world keeps living (grass spreads, leaves decay): freeze the clock, then record what must come back
  srv.running = false; clearTimeout(srv.timer);
  // every block of the house's sections and their neighbours, as the server has them now
  const cells = [];
  for (let x = x0 - 16; x < x0 + 24; x += 1) for (let z = z0 - 16; z < z0 + 24; z += 3) for (let y = y0 - 8; y < y0 + 12; y += 1) { const id = w.get(x, y, z); if (id >= 0) cells.push([x, y, z, id]); }
  assert.ok(cells.length > 5000, 'sampled ' + cells.length);
  const items = (be) => JSON.stringify(be.items.map(s => s && [s.id, s.n]));   // game systems may annotate stacks (essence, timers); the items are what must stay
  const chest = items(g.blockEntities.get(`0:${x0 + 2},${y0 + 1},${z0 + 2}`));
  A.close(); await sleep(300);
  await srv.stop();
  assert.ok(JSON.parse(fs.readFileSync(path.join(wdir, 'world.json'), 'utf8')).locked, 'world.json locked');

  // "a code update": the generator now makes every stone dirt and drops a pillar in every section
  WorldGen.prototype.generateSection = function (...a) {
    const r = realGen.apply(this, a); if (!r || typeof r.uniform === 'number') return r;
    const out = Uint16Array.from(r); for (let i = 0; i < out.length; i++) if (out[i] === B.stone) out[i] = B.dirt; for (let y = 0; y < 16; y++) out[8 + 8 * 16 + y * 256] = B.glass ?? B.dirt; return out;
  };
  srv = await start({ seed: '999', genFP: 'changed-generator' });   // another seed asked for: the lock keeps 777
  assert.equal(String(srv.game.meta.seed), '777', 'seed kept');
  const w2 = srv.game.worlds[0];
  for (const [x, y, z] of cells) w2.loadSection(x >> 4, y >> 4, z >> 4);
  const bad = cells.filter(([x, y, z, id]) => w2.get(x, y, z) !== id);
  assert.equal(bad.length, 0, `server: ${bad.length} cells changed, e.g. ${JSON.stringify(bad.slice(0, 3))}`);
  assert.equal(items(srv.game.blockEntities.get(`0:${x0 + 2},${y0 + 1},${z0 + 2}`)), chest, 'chest contents identical');

  // a client on the new code: its own (changed) generator plus what the server sends gives the stored world
  const A2 = await join('Leif');
  assert.equal(A2.welcome.player.inv[0]?.n, 42, 'inventory kept');
  // the client generates its sections itself (with the changed generator), sends one hash each, gets back the
  // sections the server holds differently - whole - and shows those
  const gen = new WorldGen(seedFromString('777')), mine = new Map();
  const local = (sk) => { let s = mine.get(sk); if (!s) { const [x, y, z] = sk.split(',').map(Number); mine.set(sk, s = sectionFrom(gen.generateSection(0, x, y, z))); } return s; };
  const sks = [...new Set(cells.map(([x, y, z]) => (x >> 4) + ',' + (y >> 4) + ',' + (z >> 4)))];
  A2.send({ t: 'sechash', dim: 0, list: sks.map(sk => [sk, sectionHash((i) => local(sk).get(i))]) });
  await A2.waitFor(() => A2.msgs.some(m => m.t === 'secfix'), 10000, 'secfix');
  const fixed = new Map(A2.msgs.find(m => m.t === 'secfix').list.map(([sk, p]) => [sk, unpackSection(p)]));
  assert.ok(fixed.size > 0 && fixed.size <= sks.length, `sections sent whole: ${fixed.size} of ${sks.length}`);
  const view = (x, y, z) => { const sk = (x >> 4) + ',' + (y >> 4) + ',' + (z >> 4), i = (x & 15) + ((z & 15) << 4) + ((y & 15) << 8); return fixed.has(sk) ? fixed.get(sk)[i] : local(sk).get(i); };
  const cbad = cells.filter(([x, y, z, id]) => view(x, y, z) !== id);
  assert.equal(cbad.length, 0, `client: ${cbad.length} cells differ, e.g. ${JSON.stringify(cbad.slice(0, 3))}`);
  // backups: one copy before the restart, never deleted
  assert.ok(fs.readdirSync(bdir).some(n => n.endsWith('-start')), 'start backup taken');
});
