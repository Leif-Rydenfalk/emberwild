import test from 'node:test';
import assert from 'node:assert/strict';
import { wantsReset, clearStorage, resetAll, RESET_DBS } from '../src/reset.js';

const store = (o) => ({ get length() { return Object.keys(o).length; }, key: (i) => Object.keys(o)[i], removeItem: (k) => { delete o[k]; }, o });
const env = (yes) => {
  const dropped = [], went = [];
  const ls = store({ 'ew-settings': '1', 'ew-profile:leif': '2', 'ew-mp-grant': 'g', 'ew-player-name': 'Leif', other: 'x' });
  return { dropped, went, ls, e: { confirm: () => yes, alert: () => {}, localStorage: ls, sessionStorage: { removeItem: () => {} },
    location: { pathname: '/emberwild/', replace: (u) => went.push(u) },
    indexedDB: { deleteDatabase: (n) => { dropped.push(n); const r = {}; queueMicrotask(() => r.onsuccess()); return r; } } } };
};

test('only ?reset=all asks for a reset', () => {
  assert.ok(wantsReset('?reset=all'));
  for (const s of ['', '?reseed', '?reset=1', '?noreset=all']) assert.ok(!wantsReset(s), s);
});
test('keeps identity, drops game data, other sites\' keys untouched', () => {
  const ls = env(true).ls; clearStorage(ls);
  assert.deepEqual(Object.keys(ls.o).sort(), ['ew-mp-grant', 'ew-player-name', 'other']);
});
test('confirmed: every database goes and the address is cleaned', async () => {
  const x = env(true); assert.ok(await resetAll(x.e));
  assert.deepEqual(x.dropped, RESET_DBS); assert.deepEqual(x.went, ['/emberwild/']); assert.equal(x.ls.o['ew-settings'], undefined);
});
test('cancelled: nothing is touched', async () => {
  const x = env(false); assert.equal(await resetAll(x.e), false);
  assert.deepEqual(x.dropped, []); assert.equal(x.ls.o['ew-settings'], '1');
});
