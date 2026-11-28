// Ember Realm mobs: classic stats, spawn rarity and caps, magma cube sizes, portal frame obsidian count.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { BY_NAME as B } from '../src/blocks.js';
import '../src/gameplay_blocks.js';
import { MOBS } from '../src/entities.js';
import '../src/mobs/realm.js';
import '../src/mobs/realm_folk.js';
import '../src/mobs/hostile.js';
import { SPAWNS } from '../src/spawns.js';
import { REALM } from '../src/balance.js';
import { REALM_CRIES } from '../src/mobs/realm_folk.js';
import { MOB_VOICES } from '../src/audio/voices.js';

test('ghast: 10 hp, 4x4 hitbox (hittable), a fireball every 3 s, rare and capped', () => {
  const g = MOBS.cinder_imp;
  assert.equal(g.health, 10); assert.equal(g.w, 4); assert.equal(g.h, 4); assert.equal(g.shootEvery, 60);
  const rows = SPAWNS.ember.monster.filter(e => e.type === 'cinder_imp');
  assert.ok(rows.length && rows.every(e => e.cap && e.cap <= 2 && e.w <= 50 && e.n[1] === 1), 'ghast: groups of 1, cap 2 within 48 blocks');
  const wastes = SPAWNS.ember.monster.filter(e => !e.structure && e.biomes?.includes('cinder_wastes')), tot = wastes.reduce((a, e) => a + e.w, 0);
  assert.ok(wastes.find(e => e.type === 'cinder_imp').w / tot < 0.35, 'ghast is a minor share of the wastes table (classic 50 of 168)');
});
test('stats: blaze, wither skeleton, brute, piglin, hoglin, zoglin, zombified piglin, strider, enderman', () => {
  assert.equal(MOBS.lampwraith.health, 20); assert.equal(MOBS.cinder_skeleton.health, 20); assert.equal(MOBS.cinder_skeleton.damage, 8);
  assert.equal(MOBS.cinder_thane.health, 50); assert.equal(MOBS.ember_haggler.health, 16);
  assert.equal(MOBS.cinder_boar.health, 40); assert.equal(MOBS.greyed_boar.health, 40); assert.equal(MOBS.greyed_haggler.health, 20);
  assert.equal(MOBS.ash_strider.health, 20); assert.equal(MOBS.voidling.health, 40);
});
test('barter table: 18 entries, total weight 459', () => {
  assert.equal(REALM.barter.length, 18); assert.equal(REALM.barter.reduce((a, r) => a + r[1], 0), 459);
});
test('magma cube: 16/4/1 hp, 6/4/3 damage, large splits to medium splits to small', () => {
  const L = MOBS.magma_blob, M = MOBS.magma_blob_m, S = MOBS.magma_blob_s;
  assert.deepEqual([L.health, M.health, S.health], [16, 4, 1]); assert.deepEqual([L.damage, M.damage, S.damage], [6, 4, 3]);
  assert.equal(L.splits, 'magma_blob_m'); assert.equal(M.splits, 'magma_blob_s'); assert.ok(!S.splits);
});
test('easier eyes: voidling drops a void eye 3 in 4', () => {
  const d = MOBS.voidling.drops.find(x => x[0] === B.void_eye); assert.equal(d[3], 0.75);
});
test('portal: the far-side frame is 10 obsidian with no platform (source check)', () => {
  const s = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
  assert.ok(/classic frame: 10 obsidian, no corners, no platform/.test(s));
  assert.ok(!/a\.to === 1 \? B\.obsidian/.test(s), 'no obsidian floor');
});
test('ember spawn rows: classic per-biome weights, ghasts capped, no base swarm rows', () => {
  const of = (t, b) => SPAWNS.ember.monster.find(e => e.type === t && e.biomes?.includes(b));
  assert.equal(of('cinder_imp', 'cinder_wastes').w, 50); assert.equal(of('greyed_haggler', 'cinder_wastes').w, 100);
  assert.equal(of('magma_blob', 'basalt_scar').w, 100); assert.equal(of('cinder_skeleton', 'ash_vale').n[0], 5);
  assert.ok(SPAWNS.ember.monster.filter(e => e.type === 'cinder_imp').every(e => e.biomes && e.cap <= 2));
  assert.ok(SPAWNS.ember.lava.every(e => e.biomes) && SPAWNS.ember.lava.length >= 3);
});
test('horror: every biome has far cries and every Nether mob has a voice', () => {
  for (const [b, set] of Object.entries(REALM_CRIES)) assert.ok(set.length, b);
  for (const m of ['cinder_imp', 'lampwraith', 'cinder_thane', 'greyed_haggler', 'greyed_boar', 'cinder_boar', 'ember_haggler', 'cinder_skeleton', 'magma_blob', 'ash_strider', 'voidling']) assert.ok(MOB_VOICES[m], m);
});
