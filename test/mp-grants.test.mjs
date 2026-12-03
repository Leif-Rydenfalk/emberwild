// Player grants (server-mp/lib/grants.js): signed, ce-cap-shaped capabilities per player. The hole they close
// (2026-12-03): with EW_MP_NAME_ONLY=1 and EW_MP_OPS=Leif, anyone who typed the name "Leif" took his record and
// got operator. Now operator needs a grant, and a name claimed by a grant cannot be taken by typing it.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { worldKey, mint, verify, covers, admit, grantLink, OP, JOIN } from '../server-mp/lib/grants.js';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ew-grants-'));
const K = worldKey(dir), other = worldKey(fs.mkdtempSync(path.join(os.tmpdir(), 'ew-grants-b-')));
const now = 1_800_000_000;

test('a world key is made once, kept private on disk, and reused', () => {
  const again = worldKey(dir);
  assert.equal(again.pub, K.pub);
  assert.equal(fs.statSync(path.join(dir, 'grant-key.pem')).mode & 0o077, 0, 'no group/other access to the key');
});

test('mint and verify: audience, world, abilities, expiry, tampering, another world, revocation', () => {
  const g = mint(K, { world: 'shared', name: 'Leif', abilities: [OP, JOIN], ttlS: 3600, now });
  const v = verify(K, g, { world: 'shared', name: 'leif', now: now + 10 });
  assert.ok(v.ok, v.why); assert.deepEqual(v.cap.abilities, [OP, JOIN]);
  assert.equal(verify(K, g, { world: 'shared', name: 'Mallory', now }).ok, false, 'another name');
  assert.equal(verify(K, g, { world: 'other', name: 'Leif', now }).ok, false, 'another world');
  assert.equal(verify(K, g, { world: 'shared', name: 'Leif', now: now + 3601 }).ok, false, 'expired');
  assert.equal(verify(K, g, { world: 'shared', name: 'Leif', now: now - 120 }).ok, false, 'not yet valid');
  assert.equal(verify(other, g, { world: 'shared', name: 'Leif', now }).ok, false, 'signed by another world key');
  const [h, p, s] = g.split('.');
  const forged = JSON.parse(Buffer.from(p, 'base64url')); forged.aud = 'mallory';
  assert.equal(verify(K, [h, Buffer.from(JSON.stringify(forged)).toString('base64url'), s].join('.'), { world: 'shared', name: 'Mallory', now }).ok, false, 'tampered payload');
  assert.equal(verify(K, 'garbage', { world: 'shared', name: 'Leif', now }).ok, false);
  assert.equal(verify(K, g, { world: 'shared', name: 'Leif', now, revoked: new Set([JSON.parse(Buffer.from(p, 'base64url')).nonce]) }).ok, false, 'revoked by nonce');
});

test('covers: the ce_cap rule (exact, or a trailing :* over its namespace)', () => {
  assert.ok(covers(['emberwild.world:*'], OP));
  assert.ok(covers([OP], OP));
  assert.ok(!covers([JOIN], OP));
  assert.ok(!covers(['emberwild.world:op-lite'], OP));
  assert.ok(!covers(['emberwild:*'], 'emberwildx.world:op'));
});

test('admit: the name-only hole is closed, Leif with his grant is operator on any device', () => {
  const ops = new Set(['leif']), base = { world: 'shared', key: K, ops, nameOnly: true, now, firstPlayer: false };
  const grant = mint(K, { world: 'shared', name: 'Leif', abilities: [OP, JOIN], ttlS: 86400 * 365, now });
  // before any grant was used: typing the op's name joins, but is not operator
  let a = admit({ ...base, name: 'Leif', rec: { name: 'Leif', tokenHash: 'x' }, grant: null });
  assert.ok(a.ok); assert.equal(a.op, false, 'an EW_MP_OPS name without a grant is not operator in name-only mode');
  // with the grant: operator, and the name becomes claimed
  const rec = { name: 'Leif', tokenHash: 'x' };
  a = admit({ ...base, name: 'Leif', rec, grant });
  assert.ok(a.ok && a.op); assert.ok(a.claim, 'the record is claimed by the grant');
  Object.assign(rec, a.claim);
  // someone else types "Leif" later: refused, nothing taken
  a = admit({ ...base, name: 'Leif', rec, grant: null });
  assert.equal(a.ok, false); assert.match(a.why, /claimed/);
  // Leif on his second device with the same grant: in, operator
  a = admit({ ...base, name: 'Leif', rec, grant });
  assert.ok(a.ok && a.op);
  // a grant for another name does not open Leif's
  const mal = mint(K, { world: 'shared', name: 'Mallory', abilities: [JOIN], ttlS: 3600, now });
  assert.equal(admit({ ...base, name: 'Leif', rec, grant: mal }).ok, false);
  // ordinary players are unchanged: no grant, no claim, they join as before
  a = admit({ ...base, name: 'Visitor', rec: null, grant: null });
  assert.ok(a.ok && !a.op && !a.claim);
});

test('admit: with token ownership (name-only off) the EW_MP_OPS list keeps working as before', () => {
  const a = admit({ world: 'shared', key: K, ops: new Set(['leif']), nameOnly: false, now, firstPlayer: false, name: 'Leif', rec: { name: 'Leif' }, grant: null });
  assert.ok(a.ok && a.op);
  const first = admit({ world: 'shared', key: K, ops: new Set(), nameOnly: false, now, firstPlayer: true, name: 'Host', rec: null, grant: null });
  assert.ok(first.op, 'the first player of an op-less world is operator (as before)');
});

test('grantLink puts the grant in the fragment (never sent to a server in a request line)', () => {
  const g = mint(K, { world: 'shared', name: 'Leif', abilities: [OP], ttlS: 60, now });
  const l = grantLink('https://play.ce-net.com/emberwild/', g);
  assert.ok(l.startsWith('https://play.ce-net.com/emberwild/#ewg=')); assert.ok(l.endsWith(g));
});
