// Player profiles on the shared server (src/profile.js + server/src/main.rs profile_api):
//  - the real server binary (temp root, temp port): CORS preflight and headers on /api/*, profile round trip
//    with history and restore-by-time, open writes without any token, worlds listing
//  - the client: newer of server and browser copy wins, unreachable server is "unknown" (never a new player),
//    the overlay carries inventory/armour/XP but leaves position and health with the world
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const BIN = new URL('../server/target/release/emberwild-serve', import.meta.url).pathname;
const store = new Map();
globalThis.localStorage = { getItem: k => store.has(k) ? store.get(k) : null, setItem: (k, v) => store.set(k, String(v)), removeItem: k => store.delete(k) };

async function withServer(fn) {
  const root = mkdtempSync(join(tmpdir(), 'ew-prof-')), port = 19000 + Math.floor(Math.random() * 900);
  const p = spawn(BIN, ['127.0.0.1:' + port, root], { stdio: 'ignore' });
  const base = 'http://127.0.0.1:' + port;
  try {
    for (let i = 0; i < 100; i++) { try { await fetch(base + '/api/profiles'); break; } catch { await new Promise(r => setTimeout(r, 50)); } }
    await fn(base);
  } finally { p.kill(); rmSync(root, { recursive: true, force: true }); }
}

test('server: CORS on /api/*, profile round trip with history, open writes, worlds list', { skip: !existsSync(BIN) && 'server not built' }, async () => {
  await withServer(async (base) => {
    const pre = await fetch(base + '/api/profile?name=Leif', { method: 'OPTIONS', headers: { Origin: 'http://localhost:8000', 'Access-Control-Request-Method': 'POST' } });
    assert.equal(pre.status, 204);
    assert.equal(pre.headers.get('access-control-allow-origin'), '*');
    assert.match(pre.headers.get('access-control-allow-methods'), /POST/);
    const w1 = await fetch(base + '/api/profile?name=Leif', { method: 'POST', body: JSON.stringify({ name: 'Leif', at: 1, player: { inv: [{ id: 5, n: 3 }] } }) });
    assert.equal(w1.status, 200, 'no token needed');
    assert.equal(w1.headers.get('access-control-allow-origin'), '*');
    const t1 = (await w1.json()).saved;
    await fetch(base + '/api/profile?name=leif', { method: 'POST', body: JSON.stringify({ name: 'Leif', at: 2, player: { inv: [{ id: 6, n: 1 }] } }) });
    const now = await (await fetch(base + '/api/profile?name=LEIF')).json();
    assert.equal(now.player.inv[0].id, 6, 'any case, newest');
    const old = await (await fetch(base + '/api/profile?name=Leif&before=' + (t1 + 1))).json();
    assert.equal(old.player.inv[0].id, 5, 'restore by time');
    assert.equal((await (await fetch(base + '/api/profilehist?name=Leif')).json()).length, 2);
    const names = await (await fetch(base + '/api/profiles')).json();
    assert.deepEqual(names.map(n => n.name), ['Leif']);
    // shared world saves: no token, listed for everyone
    const ws = await fetch(base + '/api/worldsave?world=Shared', { method: 'POST', body: '{"meta":{"name":"Shared"}}' });
    assert.equal(ws.status, 200);
    const worlds = await (await fetch(base + '/api/worlds')).json();
    assert.deepEqual(worlds.map(w => w.name), ['Shared']);
    assert.equal((await (await fetch(base + '/api/worldsaves?world=Shared')).json()).length, 1);
    // the client against this server
    const P = await import('../src/profile.js?' + Date.now());
    const api = new URLSearchParams(); api.set('api', base);
    globalThis.location = { search: '?' + api, protocol: 'http:' };
    assert.equal(await P.apiBase(), base);
    const got = await P.loadProfile('Leif');
    assert.equal(got.player.inv[0].id, 6);
    // a newer browser copy wins and is sent to the server
    localStorage.setItem('ew-profile:leif', JSON.stringify({ name: 'Leif', at: Date.now() + 1000, player: { inv: [{ id: 9, n: 2 }] } }));
    assert.equal((await P.loadProfile('Leif')).player.inv[0].id, 9);
    await new Promise(r => setTimeout(r, 200));
    assert.equal((await (await fetch(base + '/api/profile?name=Leif')).json()).player.inv[0].id, 9, 'server caught up');
    assert.equal(await P.loadProfile('Nobody'), null, 'unknown name: new player');
  });
});

test('client: unreachable server is unknown, overlay carries only what travels', async () => {
  const P = await import('../src/profile.js?x' + Date.now());
  globalThis.location = { search: '?api=http://127.0.0.1:1', protocol: 'http:' };
  assert.equal(await P.loadProfile('Stranger'), undefined, 'never treated as a new player');
  const ser = { pos: [1, 2, 3], health: 7, inv: [null], armor: [null], xp: 0, level: 0, known: [] };
  const prof = P.profileFrom('Leif', { pos: [9, 9, 9], health: 20, inv: [{ id: 3, n: 1 }], armor: [{ id: 4, n: 1 }], xp: 0.5, level: 12, known: [7] });
  assert.equal(prof.player.pos, undefined);
  const o = P.overlay(ser, prof);
  assert.deepEqual(o.pos, [1, 2, 3]); assert.equal(o.health, 7);
  assert.equal(o.inv[0].id, 3); assert.equal(o.armor[0].id, 4); assert.equal(o.level, 12); assert.deepEqual(o.known, [7]);
  assert.equal(P.cleanName('  Leif<script> '), 'Leifscript');
});
