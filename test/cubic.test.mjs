// Cubic chunks (src/world.js + src/secpool.js), with fake workers: every 16^3 section is its own unit - asked for with its
// own priority, drawn from its own range in a pooled region buffer as soon as its batch lands (a column's surface band
// waits for the whole band: the far-view hand-over), freed on its own when it leaves the window.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../vendor/three.module.js';
import '../src/gameplay_blocks.js';
import * as WG from '../src/worldgen.js';
import { Section } from '../src/chunkstore.js';
import { SecPool, PS } from '../src/secpool.js';   // positions are Int16 in 1/PS blocks

class FakeWorker { constructor() { this.posted = []; FakeWorker.all.push(this); } postMessage(m) { this.posted.push(m); } terminate() {} }
FakeWorker.all = [];
globalThis.Worker = FakeWorker;
const { World } = await import('../src/world.js');

const idx = (q) => new THREE.BufferAttribute(new Uint32Array(Math.max(1, q) * 6), 1);
const part = (n, v0 = 1) => ({ pos: new Float32Array(n * 3).fill(v0), uv: new Float32Array(n * 2), lt: new Uint8Array(n * 4), fx: new Uint8Array(n * 2) });

test('pool: first-fit reuse, neighbours merge, the end trims, growth keeps the data, compact packs it', () => {
  const p = new SecPool(['position', 'uv', 'lt', 'fx', 'born'], idx, 256);
  const a = p.alloc(8), b = p.alloc(16), c = p.alloc(8);
  assert.deepEqual([a, b, c], [0, 8, 24]);
  p.write(a, part(8, 1), 0, 8, [0, 0, 0], 0, 0); p.write(b, part(16, 2), 0, 16, [0, 0, 0], 0, 0); p.write(c, part(8, 3), 0, 8, [10, 0, 0], 0, 0);
  assert.equal(p.geo.attributes.position.array[c * 3] / PS, 13, 'positions shifted by the offset');
  p.release(b, 16);
  assert.ok(p.geo.attributes.position.array.subarray(b * 3, (b + 16) * 3).every(v => v === 0), 'a freed range draws nothing');
  assert.equal(p.alloc(4), 8, 'first fit into the hole');
  p.release(8, 4); p.release(a, 8);
  assert.deepEqual(p.free, [[0, 24]], 'freed neighbours merge');
  p.release(c, 8);
  assert.equal(p.hi, 0, 'the end trims back'); assert.deepEqual(p.free, []);
  const d = p.alloc(8); p.write(d, part(8, 5), 0, 8, [0, 0, 0], 0, 0);
  const e = p.alloc(400);   // grows past 256
  assert.ok(p.cap >= 408 && p.grows === 1);
  assert.equal(p.geo.attributes.position.array[d * 3] / PS, 5, 'growth copies what was there');
  p.release(e, 400); p.alloc(4); const f = p.alloc(4); p.write(f, part(4, 7), 0, 4, [0, 0, 0], 0, 0);
  const starts = p.compact([[d, 8], [f, 4]], 12);
  assert.deepEqual(starts, [0, 8]); assert.equal(p.hi, 12); assert.equal(p.cap, 256);
  assert.equal(p.geo.attributes.position.array[0] / PS, 5); assert.equal(p.geo.attributes.position.array[8 * 3] / PS, 7, 'packed in order');
});

const gen = new WG.WorldGen(42), sp = gen.spawnPoint(0);
const game = { scene: new THREE.Scene(), renderer: null, camera: null, settings: {}, gen, player: { pos: new THREE.Vector3(sp[0], sp[1], sp[2]), vel: new THREE.Vector3(), yaw: 0 } };
const world = new World(game);
world.instantEdits = false;
world.init(42, []); world.setDim(0);
const pcx = Math.floor(sp[0] / 16), pcz = Math.floor(sp[2] / 16);
const loads = () => FakeWorker.all.flatMap(w => w.posted.filter(m => m.t === 'load'));
const air = new Section(0).toMsg(null);
// a postBatch-style reply for column j: one quad per listed section, block data for the asked ones among them
function batch(j, secs, partial) {
  const secr = []; let v = 0;
  for (const cy of secs) { secr.push([j.cx, j.cz, cy, v, 4]); v += 4; }
  const opaque = v ? Object.assign(part(v), { v, tile: new Uint16Array(v), secr, ranges: secr }) : null;
  const data = Object.fromEntries(secs.filter(cy => j.data.includes(cy)).map(cy => [cy, air]));
  const base = secs.length ? Math.min(...secs) : 0;
  return { t: 'mesh', id: j.id, partial, dim: j.dim, cx: j.cx, cz: j.cz, secs, ox: j.cx * 16, oz: j.cz * 16, es: 0, list: j.list, mesh: { opaque, cutout: null, trans: null }, data, light: {}, vols: {}, gen: j.gen, baseY: base * 16, ms: 1 };
}

test('a streaming job lists its sections nearest-first with their own priorities and asks only for what main lacks', () => {
  world.update(game.player.pos.x, game.player.pos.z, game.player.pos.y);
  const j = loads().find(m => m.cx === pcx && m.cz === pcz);
  assert.ok(j && j.stream, 'a streaming job for the player column');
  assert.equal(j.vp.length, j.list.length);
  for (let i = 1; i < j.vp.length; i++) assert.ok(j.vp[i] >= j.vp[i - 1], 'sorted by section priority');
  const pcy = Math.floor(game.player.pos.y / 16);
  assert.ok(Math.abs(j.list[0] - pcy) <= 1, `the player's own section level first (${j.list[0]} vs ${pcy})`);
  assert.deepEqual([...j.need].sort((a, b) => a - b), [...j.list].sort((a, b) => a - b), 'a new column needs all');
});

test('a batch shows its sections at once; the surface band waits for the whole band, then the column is ready', () => {
  const j = loads().find(m => m.cx === pcx && m.cz === pcz), c = world.cols.get(world.key(pcx, pcz)), b = world.band(c);
  const inBand = (cy) => cy >= b[0] && cy <= b[1];
  const off = j.list.filter(cy => !inBand(cy)), band = j.list.filter(inBand);
  assert.ok(off.length && band.length > 1, `sections outside (${off}) and in (${band}) the band`);
  // first batch: the non-band sections and one band section
  world.inbox.push(batch(j, [...off, band[0]], true)); world.pump(100);
  assert.ok(world.out.has(j.id), 'a partial batch keeps the job out');
  assert.ok(!c.ready, 'not ready while the band is incomplete');
  const drawn = (cy) => { const g = world.region(pcx, cy, pcz, false), sk = pcx + ',' + pcz + ',' + cy; return !!g?.secr[sk] && !g.hid.has(sk); };
  for (const cy of off) assert.ok(drawn(cy), `section ${cy} (outside the band) drawn at once`);
  assert.ok(drawn(band[0]), 'the column the player is in draws its band sections as they land (never invisible ground: held)');
  assert.ok(c.early, 'marked shown early (no hand-over dither later)');
  assert.ok(world.get(pcx * 16 + 3, off[0] * 16 + 3, pcz * 16 + 3) === 0, 'its blocks are readable before the column is ready');
  // last batch: the rest of the band
  world.inbox.push(batch(j, band.slice(1), false)); world.pump(100);
  assert.ok(!world.out.has(j.id), 'the last batch frees the job');
  assert.ok(c.ready && world.chunks.has(world.key(pcx, pcz)) && c.fadeT !== null, 'ready: in gameplay, the hand-over clock set');
  for (const cy of band) assert.ok(drawn(cy), `band section ${cy} drawn`);
});

test('a section leaving the window goes on its own: its range, its slot and its blocks; the others stay put', () => {
  const c = world.cols.get(world.key(pcx, pcz)), b = world.band(c);
  const lo = Math.min(...c.sent), g = world.region(pcx, lo, pcz, false), sk = pcx + ',' + pcz + ',' + lo;
  const keep = c.sent.filter(cy => cy !== lo).map(cy => [cy, JSON.stringify(world.region(pcx, cy, pcz, false).secr[pcx + ',' + pcz + ',' + cy])]);
  assert.ok(g.secr[sk] && c.secs.has(lo));
  assert.ok(lo < b[0], 'the lowest shown section is below the band');
  // the player climbs well above: the window moves up, the lowest section leaves (once the column's turn comes: its new
  // sections are 2+ above the player, so the neighbours' sections at the player's level go first)
  game.player.pos.y += 16 * 3;
  for (let k = 0; k < 6 && c.want.has(lo); k++) {
    world.update(game.player.pos.x, game.player.pos.z, game.player.pos.y);
    for (const j of loads()) if (world.out.has(j.id)) world.inbox.push(batch(j, j.need || [], false));   // every job answered (the neighbours' sections, volume asks)
    world.pump(100);
  }
  assert.ok(!c.want.has(lo), 'left the window');
  assert.ok(!g.secr[sk] && !c.secs.has(lo) && !c.has.has(lo) && c.slots.get(lo) === undefined, 'freed');
  for (const [cy, r] of keep) if (c.want.has(cy)) assert.equal(JSON.stringify(world.region(pcx, cy, pcz, false).secr[pcx + ',' + pcz + ',' + cy]), r, `section ${cy} untouched`);
});

// Leif 2026-11-29: "sometimes it decides to make the chunk I'm in invisible". The play gate (main.js loadedAt) lets the
// player stand wherever the section's blocks are in, ready column or not: the column they are in and its neighbours must
// draw every section as it lands, never hold the band back for the far-view hand-over; farther columns still wait for it.
test('round the player a not-ready column draws its band sections as they land; farther columns wait for the hand-over', () => {
  game.player.pos.set(sp[0] + 16 * 60, sp[1], sp[2]);   // fresh ground: every column new
  const qx = Math.floor(game.player.pos.x / 16), qz = pcz;
  const jobFor = (x, z) => loads().filter(m => m.cx === x && m.cz === z && world.out.has(m.id)).pop();
  for (let k = 0; k < 8 && !(jobFor(qx, qz) && jobFor(qx + 2, qz)); k++) world.update(game.player.pos.x, game.player.pos.z, game.player.pos.y);
  const jn = jobFor(qx, qz), jf = jobFor(qx + 2, qz);
  assert.ok(jn && jf, 'jobs for the player column and one two columns away');
  const cn = world.cols.get(world.key(qx, qz)), cf = world.cols.get(world.key(qx + 2, qz));
  const bandOf = (c, j) => { const b = world.band(c); return j.list.filter(cy => cy >= b[0] && cy <= b[1]).sort((a, b2) => a - b2); };
  const bn = bandOf(cn, jn), bf = bandOf(cf, jf);
  assert.ok(bn.length > 1 && bf.length > 1);
  const drawn = (c, cy) => { const g = world.region(c.cx, cy, c.cz, false), sk = c.cx + ',' + c.cz + ',' + cy; return !!g?.secr[sk] && !g.hid.has(sk); };
  world.inbox.push(batch(jn, [bn[0]], true), batch(jf, [bf[0]], true)); world.pump(100);
  assert.ok(!cn.ready && !cf.ready, 'neither column ready (band incomplete)');
  assert.ok(drawn(cn, bn[0]), 'the column the player stands in: its landed band section is drawn');
  assert.ok(!drawn(cf, bf[0]), 'two columns away: held for the hand-over');
  // the player walks into the far column: its band section shows at once, and stays shown when they walk back
  game.player.pos.x += 32; world.update(game.player.pos.x, game.player.pos.z, game.player.pos.y); world.pump(100);
  assert.ok(drawn(cf, bf[0]), 'walked in: drawn');
  game.player.pos.x -= 32; world.update(game.player.pos.x, game.player.pos.z, game.player.pos.y); world.pump(100);
  assert.ok(drawn(cf, bf[0]), 'walked out again: still drawn (never hidden once shown)');
  // the band completes: ready, and what was on screen does not dither in a second time
  const g = world.region(cn.cx, bn[0], cn.cz, false), r = g.secr[cn.cx + ',' + cn.cz + ',' + bn[0]].opaque, born0 = g.pools.opaque.geo.attributes.born.array[r[0]];
  world.inbox.push(batch(jn, bn.slice(1), false)); world.pump(100);
  assert.ok(cn.ready, 'ready');
  for (const cy of bn) assert.ok(drawn(cn, cy), `band section ${cy} drawn`);
  assert.equal(g.pools.opaque.geo.attributes.born.array[r[0]], born0, 'no second dither-in for a section already shown');
  assert.ok(performance.now() - cn.fadeT >= 1e4 - 1, 'the far view hands over at once (nothing to dither: it was drawn)');
});
