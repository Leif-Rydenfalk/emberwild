// The multiplayer server and the server tests load main.js headless (server-mp/lib/hooks.js swaps its bootstrap line):
// a changed bootstrap line must not turn that into a syntax error (it did in v0.53.159).
import test from 'node:test';
import assert from 'node:assert/strict';
await import('../server-mp/lib/hooks.js');

test('main.js loads headless and exports Game', async () => {
  await import('../src/gameplay_blocks.js');
  const m = await import('../src/main.js');
  assert.equal(typeof m.Game, 'function');
});
