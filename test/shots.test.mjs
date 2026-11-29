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
