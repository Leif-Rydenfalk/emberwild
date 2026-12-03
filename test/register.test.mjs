// The player's places survive generator changes and can be restored from the server copy:
//  - stored full sections (world.js pinAround -> save.js saveFull -> worker 'saved' pinned) win over the
//    generator: a house + chest stay identical even when generation changes (here: the generator carves
//    everything to air)
//  - the server backup encoding round-trips edits, full sections and every container's items
import test from 'node:test';
import assert from 'node:assert/strict';
import { BLOCKS, BY_NAME as B } from '../src/blocks.js';
import '../src/gameplay_blocks.js';
import * as W from '../src/worldgen.js';
import { Section, sectionFrom, secKey } from '../src/chunkstore.js';

const out = []; globalThis.onmessage = null; globalThis.postMessage = (m) => out.push(m);
await import('../src/worker.js');
const send = (m) => globalThis.onmessage({ data: m });
const meshes = () => out.filter(m => m.t === 'mesh');
// a job's sections may come in several batches (partial) before its last one
const wait = (n) => new Promise(r => { const iv = setInterval(() => { if (meshes().filter(m => !m.partial).length >= n) { clearInterval(iv); r(); } }, 2); });

test('a house and chest in stored full sections survive a generator change; untouched land follows the generator', async () => {
  const gen = new W.WorldGen(42), sp = gen.spawnPoint(0);
  const cx = Math.floor(sp[0] / 16), cz = Math.floor(sp[2] / 16), cy = Math.floor(sp[1] / 16);
  // the house section as stored: generated terrain + a stone room with a chest
  const house = sectionFrom(gen.generateSection(0, cx, cy, cz));
  for (let x = 2; x < 9; x++) for (let z = 2; z < 9; z++) for (let y = 0; y < 5; y++) house.set(x + (z << 4) + (y << 8), (x === 2 || x === 8 || z === 2 || z === 8 || y === 0 || y === 4) ? B.stone : 0);
  house.set(5 + (5 << 4) + (1 << 8), B.chest);
  const want = new Uint16Array(4096); house.decode(want, 0);
  // a new generator version: caves everywhere (here: everything carved to air)
  const orig = W.WorldGen.prototype.generateSection;
  W.WorldGen.prototype.generateSection = function () { return null; };
  try {
    send({ t: 'init', seed: 42, core: 'js', lv: false }); send({ t: 'dim', dim: 0 });
    send({ t: 'saved', dim: 0, chunks: [], pinned: [[secKey(cx, cy, cz), house.toMsg(null)]] });
    out.length = 0;
    send({ t: 'load', dim: 0, cx, cz, p: 0, list: [cy, cy + 1], data: [cy, cy + 1], gen: 1, force: true });
    await wait(1);
    const m = { data: Object.assign({}, ...meshes().map(x => x.data || {})) };
    const got = new Uint16Array(4096); Section.fromMsg(m.data[cy]).decode(got, 0);
    assert.deepEqual(got, want, 'house section identical to what was stored');
    const above = Section.fromMsg(m.data[cy + 1]);
    assert.ok(above.d === null && above.id === 0, 'an untouched section follows the (new) generator');
  } finally { W.WorldGen.prototype.generateSection = orig; }
});

test('server backup round trip: edits, full sections, containers with items', async () => {
  const THREE = await import('../vendor/three.module.js');   // world.js needs three only for its classes
  const { encodeBackup, decodeBackup } = await import('../src/world.js');
  const modified = new Map([['0|1,2,3', new Map([[5, B.stone], [4095, B.chest]])]]);
  const s8 = sectionFrom(new Uint16Array(4096).fill(B.stone)); s8.set(7, B.dirt); s8.set(9, B.chest);
  const s16 = new Section(0); for (let i = 0; i < 300; i++) s16.set(i, i + 1);   // > 256 ids: raw 16-bit
  const pinned = new Map([['0|1,2,3', s8.toMsg(null)], ['0|1,3,3', s16.toMsg(null)], ['0|1,4,3', 0]]);
  const meta = { name: 'w', be: { '0:21,40,61': { type: 'chest', items: [{ id: B.diamond ?? 1, n: 12 }, null] } }, worldSpawn: [1, 2, 3], flags: { a: 1 } };
  const json = JSON.parse(JSON.stringify(encodeBackup(meta, modified, pinned)));
  const back = decodeBackup(json);
  assert.deepEqual(back.meta, meta);
  assert.deepEqual([...back.modified.get('0|1,2,3')], [...modified.get('0|1,2,3')]);
  for (const [k, msg] of pinned) {
    const a = new Uint16Array(4096), b = new Uint16Array(4096);
    Section.fromMsg(msg).decode(a, 0); Section.fromMsg(back.pinned.get(k)).decode(b, 0);
    assert.deepEqual(b, a, 'full section ' + k);
  }
  assert.equal(json.counts.containers, 1);
});

test('backup worker: full sections sent once plus new ones, encoded off the main thread, decodes to the same save', async () => {
  const { decodeBackup } = await import('../src/backupcodec.js');
  const posts = [], replies = [];
  const saveOn = globalThis.onmessage, savePost = globalThis.postMessage, saveFetch = globalThis.fetch;
  globalThis.fetch = async (url, o) => { posts.push({ url, body: o.body }); return { status: 200 }; };
  globalThis.postMessage = (m) => replies.push(m);
  await import('../src/backupworker.js?bk');
  const bk = globalThis.onmessage;
  globalThis.onmessage = saveOn;
  try {
    const s1 = sectionFrom(new Uint16Array(4096).fill(B.stone)); s1.set(3, B.chest);
    bk({ data: { t: 'reset', pinned: [['0|1,2,3', s1.toMsg(null)]] } });
    bk({ data: { t: 'pins', list: [['0|1,3,3', 0]] } });
    bk({ data: { t: 'backup', url: 'http://x/api/worldsave?world=w', meta: { name: 'w', be: { '0:1,2,3': { type: 'chest', items: [] } } }, mods: [['0|1,2,3', Uint16Array.of(3), Uint16Array.of(B.chest)]] } });
    for (let i = 0; i < 100 && !replies.length; i++) await new Promise(r => setTimeout(r, 5));
    assert.equal(posts.length, 1); assert.equal(replies[0].status, 200);
    const back = decodeBackup(JSON.parse(posts[0].body));
    assert.deepEqual([...back.pinned.keys()].sort(), ['0|1,2,3', '0|1,3,3']);
    const a = new Uint16Array(4096); Section.fromMsg(back.pinned.get('0|1,2,3')).decode(a, 0);
    assert.equal(a[3], B.chest); assert.equal(a[4], B.stone);
    assert.equal(back.modified.get('0|1,2,3').get(3), B.chest);
    assert.ok(back.meta.be['0:1,2,3']);
  } finally { globalThis.fetch = saveFetch; globalThis.postMessage = savePost; }
});

test('pinTick: a wanted section is pinned once its column becomes ready, even with no later arrival', async () => {
  await import('../vendor/three.module.js');
  const { World } = await import('../src/world.js');
  const posts = [];
  // a stub world: only what pinTick touches; chunks is a real ColMap-like map with ver
  const chunks = new Map(); chunks.ver = 0; const set = chunks.set.bind(chunks); chunks.set = (k, v) => { chunks.ver++; return set(k, v); };
  const w = Object.assign(Object.create(World.prototype), {
    dim: 0, chunks, pinWant: new Set(['0|' + secKey(1, 2, 3)]), pinned: new Map(), pinNew: new Set(), _secIn: 0,
    worker: { postMessage: (m) => posts.push(m) }, key: (cx, cz) => cx + ',' + cz,
  });
  const col = { secs: new Map() };
  col.secs.set(2, { toMsg: () => 0 }); w._secIn++;   // the section's data arrives in world.cols (not ready yet)
  w.pinTick();
  assert.equal(w.pinned.size, 0, 'not ready yet: not pinned');
  w.chunks.set('1,3', col);                           // checkReady: the column joins world.chunks
  for (let i = 0; i < 5; i++) w.pinTick();
  assert.equal(w.pinned.size, 1, 'pinned after the column became ready');
  assert.equal(w.pinWant.size, 0);
  assert.equal(posts.length, 1);
});
