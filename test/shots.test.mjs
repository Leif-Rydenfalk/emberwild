// Player screenshots (src/shots.js): when a shot is taken (perf sample, spike over 100 ms at most once a minute, F8),
// the Options toggle, one upload at a time, the body format; and a round trip through the real server binary
// (server/src/shots.rs) when it is built.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs'; import os from 'os'; import path from 'path'; import { spawn } from 'child_process'; import net from 'net';
import { Shots, packShot, shotSize } from '../src/shots.js';

// browser stand-ins: createImageBitmap records the snapshot call (it must happen in the same task as the draw),
// OffscreenCanvas encodes a fake WebP
const calls = { bitmap: 0, encode: [] };
globalThis.createImageBitmap = (src, o) => { calls.bitmap++; calls.last = o; return Promise.resolve({ w: o.resizeWidth, h: o.resizeHeight, close() {} }); };
globalThis.OffscreenCanvas = class { constructor(w, h) { this.w = w; this.h = h; } getContext() { return { drawImage() {} }; }
  async convertToBlob({ type }) { calls.encode.push(type); const b = Buffer.concat([Buffer.from('RIFF\0\0\0\0WEBPVP8 '), Buffer.alloc(200, 3)]); return new Blob([b], { type: type === 'image/webp' ? 'image/webp' : type }); } };
const realFetch = globalThis.fetch, posts = [];
const okFetch = async (url, o) => { posts.push({ url, o }); return { ok: true, status: 200 }; };

function fakeGame() {
  return { version: 'vtest', settings: {}, playing: true, fps: 58.7, time: 6000, daylight: 1, world: { dim: 'overworld' },
    player: { pos: { x: 1.23, y: 70, z: -4.56 }, yaw: 0.5, pitch: -0.1 },
    renderer: { domElement: { width: 2880, height: 1800 } },
    perf: { last: null, spikes: { recent: [] } } };
}
const flush = () => new Promise((r) => setTimeout(r, 5));

test('size and body format', () => {
  assert.deepEqual(shotSize(2880, 1800), [960, 600]);
  assert.deepEqual(shotSize(800, 451), [800, 452]);
  const b = packShot({ a: 1 }, new Uint8Array([9, 8]));
  const nl = b.indexOf(10); assert.equal(new TextDecoder().decode(b.slice(0, nl)), '{"a":1}'); assert.deepEqual([...b.slice(nl + 1)], [9, 8]);
});

test('a shot per perf sample, spikes at most once a minute, toggle respected, one upload at a time', async () => {
  globalThis.fetch = okFetch; posts.length = 0; calls.bitmap = 0;
  const g = fakeGame(), s = new Shots(g);
  s.afterRender(); assert.equal(calls.bitmap, 0, 'nothing before the first sample');
  g.perf.last = { p50: 16.6, p95: 22, aq: 0, spikes: { causes: { pump: 40 } } }; s.afterRender();
  assert.equal(calls.bitmap, 1, 'snapshot taken synchronously in afterRender'); assert.deepEqual([calls.last.resizeWidth, calls.last.resizeHeight], [960, 600]);
  g.perf.last = { p50: 17 }; s.afterRender(); assert.equal(calls.bitmap, 1, 'busy: the upload in flight blocks the next grab');
  await s.pending; await flush();
  s.afterRender(); assert.equal(calls.bitmap, 2, 'the waiting sample goes once the upload is done'); await s.pending;
  assert.equal(posts.length, 2);
  const body = Buffer.from(posts[0].o.body), meta = JSON.parse(body.subarray(0, body.indexOf(10)).toString());
  assert.equal(meta.ver, 'vtest'); assert.equal(meta.reason, 'sample'); assert.deepEqual(meta.pos, [1.2, 70, -4.6]); assert.equal(meta.dim, 'overworld');
  assert.equal(meta.tod, 6000); assert.equal(meta.fps, 58.7); assert.equal(meta.p95, 22); assert.deepEqual(meta.causes, { pump: 40 }); assert.equal(meta.type, 'image/webp');
  assert.equal(body.subarray(body.indexOf(10) + 1, body.indexOf(10) + 5).toString(), 'RIFF');
  assert.equal(posts[0].url, '/api/shot'); assert.equal(posts[0].o.keepalive, true, 'small shots ride keepalive');
  // spikes: > 100 ms takes a shot with the spike's causes, a second one within a minute does not
  g.perf.spikes.recent.push({ t: 1e9, ms: 180, work: 150, top: [['pump', 120]] }); s.afterRender(); await s.pending;
  assert.equal(calls.bitmap, 3); const m3 = JSON.parse(Buffer.from(posts[2].o.body).toString().split('\n')[0]);
  assert.equal(m3.reason, 'spike'); assert.equal(m3.spike.ms, 180);
  g.perf.spikes.recent.push({ t: 1e9 + 1, ms: 300, work: 250, top: [] }); s.afterRender(); assert.equal(calls.bitmap, 3, 'one spike shot a minute');
  g.perf.spikes.recent.push({ t: 1e9 + 2, ms: 60, work: 50, top: [] }); s.afterRender(); assert.equal(calls.bitmap, 3, 'small spikes never');
  // F8 / request, and the Options toggle off stops everything
  assert.equal(s.request('f8'), true); s.afterRender(); await s.pending; assert.equal(calls.bitmap, 4);
  g.settings.shots = false; assert.equal(s.request('f8'), false); g.perf.last = { p50: 1 }; s.afterRender(); assert.equal(calls.bitmap, 4);
  assert.equal(s.sent, 4); assert.equal(s.failed, 0);
});

test('a failing upload never throws into the game', async () => {
  globalThis.fetch = async () => { throw new Error('offline'); };
  const g = fakeGame(), s = new Shots(g); g.perf.last = {}; s.afterRender(); await s.pending;
  assert.equal(s.failed, 1); assert.equal(s.busy, false);
  globalThis.fetch = async () => ({ ok: false, status: 429 }); g.perf.last = {}; s.afterRender(); await s.pending; assert.equal(s.failed, 2);
});

test('report: grab hands the frame back without uploading, explicit asks ignore the toggle, state carries errors', async () => {
  globalThis.fetch = okFetch; posts.length = 0;
  const g = fakeGame(), s = new Shots(g, { watchErrors: false }); g.settings.shots = false;   // automatic shots off
  g.perf.last = { p95: 30 }; g.perf.spikes.recent = [{ t: 5, ms: 140, top: [['pump', 90]] }];
  const p = s.grab('report'); s.afterRender(); const x = await p;
  assert.ok(x?.blob && x.meta.reason === 'report' && x.meta.w === 960); assert.equal(posts.length, 0, 'grab never uploads');
  s.errors.push({ t: 1, kind: 'error', msg: 'boom' });
  const st = s.state(); assert.equal(st.perf.p95, 30); assert.equal(st.spikes[0].ms, 140); assert.equal(st.errors[0].msg, 'boom');
  Object.assign(x.meta, { text: 'trees float', tags: ['bug'], state: st });
  assert.equal(await s.upload(s.reportUrl, x.meta, x.blob), true); assert.equal(posts[0].url, '/api/report');
  assert.equal(s.request('f8', null, true), true, 'F8 goes even with the toggle off'); s.afterRender(); await s.pending; assert.equal(posts.length, 2);
  // no frame within 300 ms (tab in the background): grab draws one itself
  let drew = 0; g.composer = { render() { drew++; } }; const q = await s.grab('report'); assert.equal(drew, 1); assert.ok(q?.blob);
});

const bin = path.resolve(new URL('..', import.meta.url).pathname, 'server/target/release/emberwild-serve');
test('round trip through emberwild-serve: /api/shot, /api/shots, the image, /shots-live/', { skip: !fs.existsSync(bin) && 'server not built' }, async () => {
  globalThis.fetch = realFetch;
  const port = await new Promise((r) => { const sv = net.createServer().listen(0, '127.0.0.1', () => { const p = sv.address().port; sv.close(() => r(p)); }); });   // a free port
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ew-shot-'));
  const srv = spawn(bin, [`127.0.0.1:${port}`, dir], { stdio: 'ignore' });
  try {
    const base = `http://127.0.0.1:${port}`;
    let up = false; for (let i = 0; i < 60 && !up; i++) { try { up = /Player Shots/.test(await (await fetch(base + '/shots-live/')).text()); } catch { await new Promise((r) => setTimeout(r, 50)); } }
    assert.ok(up, 'our server answers on ' + port);
    const img = Buffer.concat([Buffer.from('RIFF\0\0\0\0WEBPVP8 '), Buffer.alloc(3000, 5)]);
    const r = await fetch(base + '/api/shot', { method: 'POST', body: packShot({ ver: 'v9.9.9', reason: 'test', fps: 60 }, img), headers: { 'User-Agent': 'Mozilla/5.0 (Macintosh; Mac OS X 14) Chrome/131' } });
    assert.equal(r.status, 200); const { file } = await r.json(); assert.match(file, /^\d{4}-\d\d-\d\d\/\d{6}-\d{3}-v9\.9\.9-mac-chrome\.webp$/);
    const idx = (await (await fetch(base + '/api/shots?n=5')).text()).trim().split('\n').map((l) => JSON.parse(l));
    assert.equal(idx.length, 1); assert.equal(idx[0].m.reason, 'test'); assert.equal(idx[0].bytes, img.length);
    const im = await fetch(base + '/saves/shots/' + file); assert.equal(im.headers.get('content-type'), 'image/webp'); assert.equal((await im.arrayBuffer()).byteLength, img.length);
    const page = await fetch(base + '/shots-live/'); assert.match(await page.text(), /Player Shots/);
    const rp = await fetch(base + '/api/report', { method: 'POST', body: packShot({ ver: 'v9.9.9', reason: 'report', text: 'water flickers', tags: ['rendering'], state: { errors: [] } }, img) });
    assert.equal(rp.status, 200);
    const reps = (await (await fetch(base + '/api/reports?n=5')).text()).trim().split('\n').map((l) => JSON.parse(l));
    assert.equal(reps[0].m.text, 'water flickers'); assert.equal(reps[0].dir, 'reports');
    assert.equal((await fetch(base + '/saves/reports/' + reps[0].file)).status, 200);
    const big = await fetch(base + '/api/shot', { method: 'POST', body: packShot({}, Buffer.concat([img, Buffer.alloc(700 * 1024)])) }); assert.equal(big.status, 413);
  } finally { srv.kill(); fs.rmSync(dir, { recursive: true, force: true }); }
});

// ---- the repro dump (Leif 2026-11-29: "Do they allow the builders to recreate the entire situation? Dump as much as possible")
import { rleEncode, rleDecode, gzipText, DUMP_V } from '../src/shots.js';
import { buildSpec, restorePart, summarize, parseDump, loadReport } from '../tools/replay-report.mjs';

// a world whose blocks are a function of the position (noise-ish ids: a hard case for RLE + gzip), with columns,
// sections, regions and edits like world.js keeps them
function fakeWorld(blockAt) {
  const sec = { get: () => 1, bytes: () => 4096 };
  const w = { dim: 0, rd: 8, rdCur: 6, inbox: [], out: new Map(), swapQ: new Map(), deferred: new Set(), standIn: new Map([[5, [0, 0, 4, 0]]]), overrides: new Map([['1,0,4', {}]]),
    groups: new Map(), cols: new Map(), chunks: new Map(), workers: [1, 2], stats: { inflight: 2, sections: 99 }, lv: { cap: 512, next: 40, free: [1, 2] }, modified: new Map(), set: [],
    regKey: (cx, cy, cz) => Math.floor(cx / 4) + ',' + Math.floor(cy / 4) + ',' + Math.floor(cz / 4), visAt: (x, z, y) => y >= 4,
    getRaw: (x, y, z) => blockAt(Math.floor(x), Math.floor(y), Math.floor(z)), memory: () => ({ bytes: 5e6, meshBytes: 9e6, sections: 300, columns: 40 }),
    setMany(list) { for (const c of list) this.set.push(c); } };
  for (let cx = -4; cx <= 4; cx++) for (let cz = -4; cz <= 4; cz++) {
    const c = { cx, cz, ready: (cx + cz) % 3 !== 0, secs: new Map(), sent: [], has: new Set(), sb: new Map(), slots: new Map(), needVol: new Set(), want: new Set(), jobs: 0, sig: 'x', band: [3, 6] };
    for (let cy = 2; cy < 8; cy++) { c.secs.set(cy, sec); c.sent.push(cy); if (cy > 2) c.has.add(cy); c.slots.set(cy, cy * 10 + cx); }
    c.sb.set(5, performance.now() / 1000);   // fading in now
    w.cols.set(cx + ',' + cz, c); if (c.ready) w.chunks.set(cx + ',' + cz, c);
    const g = w.groups.get(w.regKey(cx, 4, cz)) || { key: w.regKey(cx, 4, cz), secr: {}, hid: new Set() }; g.secr[cx + ',' + cz + ',4'] = { opaque: [cx * 100 + 1000, 64] }; if (cx === 0) g.hid.add(cx + ',' + cz + ',4'); w.groups.set(g.key, g);
  }
  w.modified.set('0|0,4,0', new Map([[0, 7], [17, 8], [4095, 9]])); w.modified.set('0|3,4,-2', new Map([[5, 3]])); w.modified.set('1|0,4,0', new Map([[1, 1]])); w.modified.set('0|40,4,40', new Map([[1, 1]]));
  return w;
}
function dumpGame(blockAt) {
  const g = fakeGame(); g.world = fakeWorld(blockAt);
  Object.assign(g, { meta: { name: 'Leifs World', seed: 'hello 42', mode: 'survival', genVersion: 14, cheats: true }, seed: 123, ticks: 9000, daylight: 0.8,
    weather: { state: 'rain', rain: 0.6, thunder: 0, moon: 3 }, sky: { weather: { rain: 0.6, thunder: 0, flash: 0, moon: 3 } },
    systems: [{ name: 'weather', save: () => ({ clock: { a: 5, rain: true, thunder: false, rainT: 300, thunderT: 900 }, day: 2 }) }, { name: 'villagers', save: () => ({ n: 3 }) }],
    settings: { rd: 10, quality: 'high', settingsV: 9, fov: 80 },
    camera: { position: { x: 1, y: 71.6, z: -4, constructor: Object }, quaternion: { x: 0, y: 0.2, z: 0, w: 0.98 }, fov: 80, near: 0.05, far: 1000, aspect: 1.6 },
    entities: { list: [{ id: 1, type: 'cow', pos: { x: 5, y: 70, z: 2 }, vel: { x: 0, y: 0, z: 0 }, yaw: 1.2, health: 8, ai: { t: 3 }, def: {}, mesh: {} }, { id: 2, type: 'zombie', pos: { x: 500, y: 70, z: 2 } }], drops: [], projectiles: [],
      spawn(type, x, y, z) { const e = { type, pos: { x, y, z } }; this.list.push(e); return e; }, remove(e) { this.list.splice(this.list.indexOf(e), 1); } },
    blockEntities: new Map([['0:3,70,-2', { type: 'chest', items: [{ id: 5, n: 2 }] }], ['0:900,70,0', { type: 'chest' }]]) });
  Object.assign(g.player, { pos: { x: 1.234567, y: 70.5, z: -4.5, set(x, y, z) { this.x = x; this.y = y; this.z = z; } }, vel: { x: 0, y: -0.1, z: 0 }, health: 17, flying: false, sel: 2, mode: 'survival',
    held() { return { id: 'stone_axe', n: 1 }; }, serialize() { return { inv: [null, null, { id: 'stone_axe', n: 1 }, { id: 'torch', n: 30 }], armor: [null, null, null, null], offhand: [null], sel: 2, fx: { speed: [1, 300] } }; },
    fx: { serialize: () => ({ speed: [1, 300] }) } });
  g.perf.last = { fps: 58, p50: 16.6, p95: 24, mem: { blocks: 5 } }; g.perf.frames = [16.6, 17, 33]; g.perf.spikes = { recent: [{ t: 1, ms: 140, top: [['pump', 90]] }], n: 3, causes: { pump: 200 } };
  return g;
}
const noisy = (x, y, z) => (y < 60 ? (((x * 73856093) ^ (y * 19349663) ^ (z * 83492791)) >>> 0) % 40 : y < 72 ? 3 : 0);

test('rle round trip', () => {
  const a = Int32Array.from([5, 5, 5, -1, -1, 0, 7, 7]); const r = rleEncode(a);
  assert.deepEqual(r, [5, 3, -1, 2, 0, 1, 7, 2]); assert.deepEqual([...rleDecode(r, a.length)], [...a]);
});

test('repro dump: everything a builder needs, gzip under 3 MB, through emberwild-serve with a chunked POST, then a replay spec', async () => {
  globalThis.fetch = okFetch; posts.length = 0;
  const g = dumpGame(noisy), s = new Shots(g, { watchErrors: false });
  for (let i = 0; i < 260; i++) s.lines.push({ t: i, k: i % 50 ? 'log' : 'warn', m: 'line ' + i }); s.lines.splice(0, s.lines.length - 200);
  for (let i = 0; i < 5000; i++) s.afterRender();   // frame intervals
  const p = s.grab('report', null, true); s.afterRender(); const x = await p;
  const d = await x.dump; assert.equal(d.v, DUMP_V);
  assert.equal(d.world.seed, 'hello 42'); assert.equal(d.world.name, 'Leifs World'); assert.equal(d.build.genVersion, 14); assert.equal(d.build.ver, 'vtest'); assert.equal(d.build.settingsV, 9);
  assert.equal(d.weather.state, 'rain'); assert.equal(d.weather.clock.clock.rainT, 300); assert.equal(d.world.time, 6000);
  assert.deepEqual(d.player.pos, [1.234567, 70.5, -4.5], 'exact position'); assert.equal(d.player.held.id, 'stone_axe'); assert.equal(d.player.saved.inv[3].n, 30); assert.deepEqual(d.player.fx, { speed: [1, 300] });
  assert.equal(d.mem.geometries ?? null, null); assert.equal(d.mem.blocksMB, 4.8);
  assert.equal(d.sections.cols.length, 49); assert.equal(d.sections.sum.cols, 49); assert.ok(d.sections.sum.culled >= 1 && d.sections.sum.fading >= 1 && d.sections.sum.standIn === 1 && d.sections.sum.overrides === 1, JSON.stringify(d.sections.sum));
  const c0 = d.sections.cols.find((c) => c.cx === 0 && c.cz === 0), s4 = c0.secs.find((q) => q.cy === 4);
  assert.deepEqual(s4.ranges, { opaque: [1000, 64] }); assert.equal(s4.slot, 40); assert.equal(s4.cull, true); assert.equal(s4.vis, true);
  assert.equal(d.blocks.size, 64); assert.deepEqual(d.blocks.origin, [1 - 32, 70 - 32, -5 - 32]);
  const a = rleDecode(d.blocks.rle, 64 ** 3); assert.equal(a[(3 * 64 + 9) * 64 + 20], noisy(1 - 32 + 3, 70 - 32 + 20, -5 - 32 + 9));
  assert.equal(Object.keys(d.edits.mods).length, 2, 'this realm, within 4 columns'); assert.deepEqual(d.edits.mods['0|0,4,0'], [0, 7, 17, 8, 4095, 9]);
  assert.deepEqual(Object.keys(d.blockEntities), ['0:3,70,-2']); assert.equal(d.entities.near.length, 1); assert.equal(d.entities.near[0].type, 'cow');
  assert.equal(d.console.length, 200); assert.ok(d.perf.frames30s.length > 1000); assert.equal(d.perf.last.p95, 24); assert.equal(d.perf.window.length, 3);
  assert.equal(d.systems.villagers.n, 3); assert.equal(d.settings.rd, 10); assert.equal(d.stream.lv.used, 38);
  // light context on every shot
  assert.equal(x.meta.ctx.seed, 'hello 42'); assert.equal(x.meta.ctx.gen, 14); assert.equal(x.meta.ctx.sec.cols, 49); assert.ok(JSON.stringify(x.meta.ctx).length < 1500);
  // packed: dumpBytes first, gzip, well under the server's 4 MB
  const pk = await s.packDump(d, { ...x.meta, reason: 'report', text: 'the hill is missing' });
  assert.ok(JSON.stringify(pk.meta).startsWith('{"dumpBytes":')); assert.equal(pk.meta.dumpEnc, 'gzip'); assert.ok(pk.bytes.length < 3e6, 'gz ' + pk.bytes.length);
  assert.deepEqual(JSON.parse(zlib.gunzipSync(pk.bytes)), JSON.parse(JSON.stringify(d)));
  assert.equal(await s.upload('/api/report', pk.meta, x.blob, pk.bytes), true);
  const body = Buffer.from(posts.at(-1).o.body); assert.equal(posts.at(-1).o.keepalive, false);
  assert.deepEqual([...body.subarray(body.length - pk.bytes.length)], [...pk.bytes]);
  // the replay spec
  const spec = buildSpec(d); assert.equal(spec.seed, 'hello%2042'); assert.equal(spec.mode, 'survival'); assert.equal(spec.settings.rd, 10);
  const sh = spec.shots[0]; assert.equal(sh.x, 1); assert.equal(sh.z, -5); assert.equal(sh.t, 6000); assert.equal(sh.canvas, true); assert.equal(sh.rain, true); assert.equal(sh.yaw, 0.5);
  const part = JSON.parse(sh.js.match(/restore\((.*), \{ mobs/s)[1]); assert.deepEqual(part.player.pos, [1.234567, 70.5, -4.5]); assert.equal(part.blocks.rle.length, d.blocks.rle.length); assert.equal(part.entities.near[0].type, 'cow');
  assert.equal(buildSpec(d, { blocks: false }).shots[0].js.includes('"rle"'), false);
  const lines = summarize(d, 15).join('\n'); assert.match(lines, /gen 14 \(tree 15!\)/); assert.match(lines, /seed hello 42/); assert.match(lines, /sections r3: cols 49/); assert.match(lines, /held stone_axe/); assert.match(lines, /cow 1/);
  // through the real server: a chunked POST (the Cloudflare tunnel sends reports that way), the dump stored beside the picture
  if (fs.existsSync(bin)) {
    globalThis.fetch = realFetch;
    const port = await new Promise((r) => { const sv = net.createServer().listen(0, '127.0.0.1', () => { const q = sv.address().port; sv.close(() => r(q)); }); });
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ew-dump-')), srv = spawn(bin, [`127.0.0.1:${port}`, dir], { stdio: 'ignore' });
    try {
      const base = `http://127.0.0.1:${port}`; let up = false;
      for (let i = 0; i < 60 && !up; i++) { try { up = (await fetch(base + '/shots-live/')).ok; } catch { await new Promise((r) => setTimeout(r, 50)); } }
      const full = packShot(pk.meta, Buffer.concat([Buffer.from(await x.blob.arrayBuffer()), Buffer.from(pk.bytes)]));
      const chunks = []; for (let i = 0; i < full.length; i += 65536) chunks.push(full.subarray(i, i + 65536));
      const stream = new ReadableStream({ pull(c) { const n = chunks.shift(); if (n) c.enqueue(n); else c.close(); } });
      const r = await fetch(base + '/api/report', { method: 'POST', body: stream, duplex: 'half' }); assert.equal(r.status, 200, await r.clone().text());
      const res = await r.json(); assert.match(res.dump, /\.dump\.json\.gz$/);
      const row = JSON.parse((await (await fetch(base + '/api/reports?n=1')).text()).trim()); assert.equal(row.dump, res.dump); assert.equal(row.dumpBytes, pk.bytes.length); assert.equal(row.bytes, x.blob.size);
      const back = parseDump(Buffer.from(await (await fetch(base + '/saves/reports/' + row.dump)).arrayBuffer())); assert.deepEqual(back, JSON.parse(JSON.stringify(d)));
      // replay-report loads it from the server like a builder would
      fs.writeFileSync(path.join(dir, 'row.json'), JSON.stringify(row));
      const lr = await loadReport(path.join(dir, 'row.json'), { from: base }); assert.equal(lr.dump.world.seed, 'hello 42');
      const big = packShot({ reason: 'report' }, Buffer.concat([Buffer.from(await x.blob.arrayBuffer()), Buffer.alloc(4.2e6)]));
      assert.equal((await fetch(base + '/api/report', { method: 'POST', body: big })).status, 413);
      const shot3 = packShot({ reason: 'f8' }, Buffer.concat([Buffer.from(await x.blob.arrayBuffer()), Buffer.alloc(700 * 1024)]));
      assert.equal((await fetch(base + '/api/shot', { method: 'POST', body: shot3 })).status, 413, 'automatic shots keep 600 KB');
    } finally { srv.kill(); fs.rmSync(dir, { recursive: true, force: true }); }
  }
});

test('restore puts the reported blocks, edits, pose, time, inventory and mobs back', async () => {
  const g = dumpGame(noisy), s = new Shots(g, { watchErrors: false }), d = s.dump();
  const h = dumpGame((x, y, z) => (y < 64 ? 1 : 0)), r = new Shots(h, { watchErrors: false });   // another build's terrain
  Object.assign(h.player, { pos: { x: 0, y: 0, z: 0, set(x, y, z) { this.x = x; this.y = y; this.z = z; } }, yaw: 0, pitch: 0 }); h.time = 100;
  const part = JSON.parse(JSON.stringify(restorePart(d))), out = await r.restore(part, { waitMs: 0 });
  const want = rleDecode(d.blocks.rle, 64 ** 3); let differ = 0; for (let i = 0; i < want.length; i++) { const [x0, y0, z0] = d.blocks.origin, x = Math.floor(i / 4096), z = Math.floor(i / 64) % 64, y = i % 64; if (want[i] >= 0 && want[i] !== h.world.getRaw(x0 + x, y0 + y, z0 + z)) differ++; }
  assert.equal(out.set, differ); assert.ok(out.set > 1000 && out.same > 0);
  assert.equal(out.edits, 1, 'only the edit outside the snapshot cube (section 3,4,-2) is set from the edit list');
  assert.deepEqual([h.player.pos.x, h.player.pos.y, h.player.pos.z], [1.234567, 70.5, -4.5]); assert.equal(h.player.yaw, 0.5); assert.equal(h.time, 6000);
  assert.equal(h.player.inv[3].id, 'torch'); assert.equal(h.player.sel, 2); assert.equal(out.mobs, 1); assert.equal(h.entities.list.filter((e) => e.type === 'cow').length, 1);
});

// non-blocking report: the sliced builders give the same bytes as the one-shot ones, and really yield
import { runSliced, stringifyParts, gzipParts } from '../src/shots.js';
import zlib from 'zlib';
test('sliced dump: same blocks, same JSON text, gzip of parts, yields between slices', async () => {
  const w = { getRaw: (x, y, z) => (y < 0 ? -1 : (x * 7 + z * 3 + (y >> 2)) % 5), dim: 0, cols: new Map() };
  const g = { world: w, player: { pos: { x: 3.5, y: 10, z: -2 } }, settings: {}, systems: [], meta: {}, perf: { spikes: { recent: [] } } };
  const s = new Shots(g, { watchErrors: false });
  const b1 = s.blocks(8), st = {}, b2 = await runSliced(s.blocksGen(8), { sliceMs: 0, stats: st });
  assert.deepEqual(b2, b1); assert.deepEqual(rleDecode(b1.rle, 16 ** 3).length, 4096); assert.ok(st.slices > 8, 'one slice per x slab at sliceMs 0');
  const d = await s.dumpAsync(); assert.equal(typeof d.ms, 'object'); assert.ok('blocks' in d.ms && 'sections' in d.ms && d.ms.cpu >= 0);
  const obj = { a: 1, b: undefined, c: { x: [1, 'é\n'] }, d: null }, sp = await runSliced(stringifyParts(obj), { sliceMs: 0 });
  assert.equal(sp.parts.join(''), JSON.stringify(obj)); assert.equal(sp.len, JSON.stringify(obj).length);
  const z = await gzipParts(sp.parts); assert.equal(z.enc, 'gzip'); assert.equal(zlib.gunzipSync(z.bytes).toString(), JSON.stringify(obj));
  const pk = await s.packDump(Promise.resolve(d), { reason: 'report' }); assert.ok(pk.meta.ms.json >= 0 && pk.meta.ms.gzip >= 0); assert.ok(pk.bytes.length > 0);
  assert.ok(pk.meta.dumpBytes === pk.bytes.length && Object.keys(pk.meta)[0] === 'dumpBytes');
});
