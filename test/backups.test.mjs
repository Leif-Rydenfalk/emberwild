// The backup list (src/backups.js): newest first with age and size; restoring backs the present up first.
import test from 'node:test';
import assert from 'node:assert/strict';
import { backupRows as rows, ago, restoreAt, restoreWhenReady } from '../src/backups.js';

test('rows: newest first, age and size in words, junk dropped', () => {
  const now = 1e12, r = rows([{ t: now - 3600e3, bytes: 2048 }, { t: now - 30e3, bytes: 3 * 1024 * 1024 }, null, { t: 0 }], now);
  assert.equal(r.length, 2); assert.ok(r[0].t > r[1].t);
  assert.equal(r[0].note, 'just now · 3.0 MB'); assert.equal(r[1].note, '1 h ago · 2 KB');
  assert.equal(ago(now - 4 * 86400e3, now), '4 days ago'); assert.deepEqual(rows(null), []);
});
const game = (log) => ({ meta: { name: 'w' }, playing: true, player: {}, saveWorld: async () => log.push('save'),
  world: { serverBackup: (m, now) => log.push('backup ' + m.name + ' ' + now) }, restoreWorld: async (t) => { log.push('restore ' + t); return t; } });
test('restore: save and back up the present before replacing it', async () => {
  const log = []; assert.equal(await restoreAt(game(log), 5, 0), 5);
  assert.deepEqual(log, ['save', 'backup w true', 'restore 5']);
});
test('from the title: waits for the world, gives up without touching anything', async () => {
  const log = [], g = game(log); g.player.frozen = true; setTimeout(() => (g.player.frozen = false), 20);
  assert.equal(await restoreWhenReady(g, 'w', 7, { step: 5, pause: 0 }), 7);
  const l2 = []; assert.equal(await restoreWhenReady(game(l2), 'other', 7, { step: 1, tries: 3 }), false); assert.deepEqual(l2, []);
});
