// The modding API (src/mods.js, src/modgen.js): registration and unload, stable ids in the mod range, isolation
// (a failing mod never breaks the game or the other mods, and is switched off after FAULT_LIMIT errors),
// dependencies and load order, API versions, listed-but-off mods, worldgen across sections, the example mod.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { BY_NAME, BLOCKS, ITEMS } from '../src/blocks.js';
import '../src/gameplay_blocks.js';
import { RECIPES, SMELT } from '../src/recipes.js';
import { MOBS } from '../src/entities.js';
import { SYSTEMS, HOOKS, AI } from '../src/registry.js';
import { ModHost, dataImporter, satisfies, MOD_BLOCKS, MOD_ITEMS, FAULT_LIMIT } from '../src/mods.js';
import { MODGEN, applyModgen, loadModgen, unloadModgen, anchorsNear } from '../src/modgen.js';
import { Section } from '../src/chunkstore.js';
import { FakeWorld } from './fakeworld.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
function hostWith(files, extra = {}) {
  const src = { ...files };
  const game = { headless: true, world: FakeWorld.flat(1, 0), events: { h: {}, on(e, f) { (this.h[e] ||= []).push(f); }, emit(e, ...a) { for (const f of this.h[e] || []) f(...a); } }, ui: { chat() {}, toast() {} }, ...extra };
  const host = new ModHost(game, { headless: true, importer: dataImporter, log: () => {}, source: { index: async () => ({ mods: Object.keys(src).filter(f => !src[f].off), entries: Object.keys(src).filter(f => src[f].off).map(f => ({ file: f, enabled: false })) }), read: async (f) => (typeof src[f] === 'string' ? src[f] : src[f].src) } });
  game.mods = host;
  return { host, game, src };
}

test('satisfies: semver ranges', () => {
  assert.ok(satisfies('1.2.3', '>=1.2')); assert.ok(!satisfies('1.1.9', '>=1.2'));
  assert.ok(satisfies('1.9.0', '^1.2')); assert.ok(!satisfies('2.0.0', '^1.2'));
  assert.ok(satisfies('1.2.7', '~1.2')); assert.ok(!satisfies('1.3.0', '~1.2'));
  assert.ok(satisfies('1.2.3', '1.2.3')); assert.ok(satisfies('1.2.3', '1.2')); assert.ok(satisfies('3.0.0', '*'));
  assert.ok(satisfies('1.5.0', '>=1.0 <2'));
});

test('registration: block and item ids in the mod ranges, recipes, mobs, systems, hooks, commands; unload removes all but the ids', async () => {
  const { host, game, src } = hostWith({
    'a.js': `export const meta = { id: 'alpha', version: '1.2.0' };
      export default function (api) {
        const b = api.block({ name: 'alpha_block', texture: (px) => px(0, 0, [255, 0, 0]) });
        const i = api.item({ name: 'alpha_dust' });
        api.shaped(['XX', 'XX'], { X: api.B.stone }, b, 1); api.shapeless([api.B.dirt], i, 2); api.smelt(i, api.B.glass);
        api.mob('alpha_mob', { ai: (E, e, c) => ({ mx: 1, mz: 0 }) });
        api.system({ name: 's', tick() {} });
        api.hook('spawnMul', () => undefined);
        api.command('alpha', () => {});
        api.structure('alpha_hut', (set, x, y, z) => set(x, y, z, b));
        api.provide({ hello: () => 'hi' });
      }` });
  await host.poll();
  assert.deepEqual([...host.errors], []);
  const id = BY_NAME.alpha_block, it = BY_NAME.alpha_dust;
  assert.ok(id >= MOD_BLOCKS[0] && id <= MOD_BLOCKS[1], 'block id ' + id); assert.ok(it >= MOD_ITEMS[0] && it <= MOD_ITEMS[1], 'item id ' + it);
  assert.equal(BLOCKS[id].mod, 'alpha'); assert.equal(BLOCKS[id].orient, false);
  assert.equal(RECIPES.filter(r => r.src === 'a.js').length, 2); assert.equal(SMELT[it], BY_NAME.glass);
  assert.ok(MOBS.alpha_mob && AI[MOBS.alpha_mob.ai]); assert.ok(SYSTEMS.some(s => s.name === 'alpha:s'));
  const hooks = HOOKS.spawnMul.length;
  assert.ok(host.commands.alpha && host.structures.alpha_hut); assert.equal(host.provided.get('alpha').hello(), 'hi');
  // reload with a change: the same ids, the old registrations gone, new ones in
  src['a.js'] = src['a.js'].replace("api.command('alpha'", "api.command('alpha2'");
  await host.poll();
  assert.equal(BY_NAME.alpha_block, id, 'the id survives a reload');
  assert.ok(!host.commands.alpha && host.commands.alpha2); assert.equal(HOOKS.spawnMul.length, hooks, 'hooks are not doubled');
  assert.equal(RECIPES.filter(r => r.src === 'a.js').length, 2); assert.equal(SYSTEMS.filter(s => s.name === 'alpha:s').length, 1);
  // removed from the index: unloaded
  delete src['a.js']; await host.poll();
  assert.ok(!host.loaded.size); assert.equal(RECIPES.filter(r => r.src === 'a.js').length, 0); assert.equal(SMELT[it], undefined);
  assert.ok(!MOBS.alpha_mob); assert.ok(!SYSTEMS.some(s => s.name === 'alpha:s')); assert.equal(HOOKS.spawnMul.length, hooks - 1);
  assert.ok(!host.commands.alpha2 && !host.structures.alpha_hut);
  assert.ok(BLOCKS[id], 'blocks stay registered so worlds stay valid');
  void game;
});

test('a game name is refused unless override: true', async () => {
  const { host } = hostWith({ 'b.js': `export default (api) => { api.block({ name: 'stone' }); }`, 'c.js': `export default (api) => { api.block({ name: 'glass', override: true, light: 3 }); }` });
  await host.poll();
  assert.match(host.errors.get('b.js'), /taken by the game/);
  assert.equal(BLOCKS[BY_NAME.glass].light, 3); assert.equal(BY_NAME.glass, 11, 'an override keeps the id');
});

test('isolation: a throwing init, a throwing hook and a throwing command never escape; a mod that keeps failing is switched off', async () => {
  const { host, game } = hostWith({
    'bad.js': `export default function (api) { throw new Error('boom'); }`,
    'flaky.js': `export const meta = { id: 'flaky' }; export default function (api) { api.on('tick', () => { throw new Error('tick'); }); api.command('flaky', () => { throw new Error('cmd'); }); }`,
    'good.js': `export default function (api) { api.command('good', () => 'ok'); }`,
  });
  await host.poll();
  assert.match(host.errors.get('bad.js'), /boom/); assert.ok(host.loaded.has('good.js') && host.loaded.has('flaky.js'));
  assert.doesNotThrow(() => host.commands.flaky.fn([], game));
  for (let i = 0; i < FAULT_LIMIT + 5; i++) for (const f of host.hooks.tick) assert.doesNotThrow(() => f(game));
  await new Promise(r => setTimeout(r, 5));
  assert.ok(!host.loaded.has('flaky.js'), 'switched off'); assert.ok(host.tripped.has('flaky.js')); assert.equal(host.hooks.tick.length, 0);
  assert.equal(host.commands.good.fn(), 'ok');
});

test('dependencies: load order, missing and too-old dependencies, API version, cascade reload', async () => {
  const { host, src } = hostWith({
    'needs-base.js': `export const meta = { id: 'addon', deps: { base: '>=1.1' } }; export default (api) => { api.command('addon', () => api.require('base').n); }`,
    'base.js': `export const meta = { id: 'base', version: '1.2.0' }; export default (api) => { api.provide({ n: 1 }); }`,
    'missing.js': `export const meta = { id: 'm', deps: ['nothere'] }; export default () => {};`,
    'old.js': `export const meta = { id: 'o', deps: { base: '>=2' } }; export default () => {};`,
    'future.js': `export const meta = { id: 'f', api: 9 }; export default () => {};`,
  });
  await host.poll();
  const order = [...host.loaded.values()].map(i => i.id);
  assert.ok(order.indexOf('base') < order.indexOf('addon'), 'base first: ' + order);
  assert.equal(host.commands.addon.fn(), 1);
  assert.match(host.errors.get('missing.js'), /needs mod nothere/); assert.match(host.errors.get('old.js'), /needs base >=2/); assert.match(host.errors.get('future.js'), /modding API 9/);
  const at = host.loaded.get('needs-base.js').at;
  src['base.js'] = src['base.js'].replace('n: 1', 'n: 2');
  await new Promise(r => setTimeout(r, 3)); await host.poll();
  assert.ok(host.loaded.get('needs-base.js').at > at, 'the dependent reloaded after its dependency'); assert.equal(host.commands.addon.fn(), 2);
});

test('Emberwild.mod(meta, init) style, listed-but-off mods, switching on and off', async () => {
  const { host } = hostWith({
    'style.js': `Emberwild.mod({ id: 'styled', version: '2.0.0' }, (api) => { api.command('styled', () => 2); });`,
    'opt.js': { src: `export default (api) => { api.command('opt', () => 3); }`, off: true },
  });
  await host.poll();
  assert.equal(host.loaded.get('style.js').version, '2.0.0'); assert.equal(host.commands.styled.fn(), 2);
  assert.ok(!host.loaded.has('opt.js') && host.isOff('opt.js'));
  await host.setEnabled('opt.js', true); assert.equal(host.commands.opt.fn(), 3);
  await host.setEnabled('style.js', false); assert.ok(!host.loaded.has('style.js') && !host.commands.styled);
  assert.deepEqual(host.manifest().map(m => m.id).sort(), ['opt']);
});

test('worldgen: features stay in their section, structures cross sections, deterministic per seed', async () => {
  const gen = { seed: 99, col: () => ({ h: 20 }), biomeAt: () => 'plains', lodSample: () => ({ h: 20 }) };
  const src = `export function worldgen(w) {
    w.feature('dots', { chance: 1, place(s) { s.set(s.x0 + 3, s.y0 + 3, s.z0 + 3, w.B.glass); s.set(s.x0 + 30, s.y0, s.z0, w.B.glass); } });
    w.structure('tower', { spacing: 32, chance: 1, reach: [2, 40, 2], build(set, x, y, z) { for (let k = 0; k < 30; k++) set(x, y + k, z, w.B.stone_bricks); } });
  }`;
  await loadModgen('t.js', src, () => gen, dataImporter);
  const an = anchorsNear(gen, 0, 16, 16, 16).find(a => a.name === 'tower');
  assert.ok(an && an.y === 21);
  const cx = Math.floor(an.x / 16), cz = Math.floor(an.z / 16);
  const s1 = new Section(0), s2 = new Section(0), again = new Section(0);
  applyModgen(s1, 0, cx, 1, cz, gen); applyModgen(s2, 0, cx, 2, cz, gen); applyModgen(again, 0, cx, 1, cz, gen);
  const i = (x, y, z) => (x & 15) + ((z & 15) << 4) + ((y & 15) << 8);
  assert.equal(s1.get(i(an.x, 21, an.z)), BY_NAME.stone_bricks); assert.equal(s2.get(i(an.x, 40, an.z)), BY_NAME.stone_bricks, 'the tower continues in the section above');
  assert.equal(s1.get(i(3, 3, 3)), BY_NAME.glass, 'the feature');
  for (let k = 0; k < 4096; k++) assert.equal(again.get(k), s1.get(k));
  unloadModgen('t.js'); assert.ok(!MODGEN.has('t.js'));
});

test('the example mod (mods/examples/hearthstone) loads: blocks, recipes, mob, structure, worldgen', async () => {
  const modDir = path.join(ROOT, 'mods') + '/';
  const game = { headless: true, gen: { seed: 1, col: () => ({ h: 10 }), biomeAt: () => 'plains', lodSample: () => ({ h: 10 }) }, events: { on() {} }, ui: { chat() {}, toast() {} } };
  const host = new ModHost(game, { headless: true, importer: dataImporter, log: () => {}, enable: ['examples/hearthstone/mod.js'],
    source: { index: async () => JSON.parse(fs.readFileSync(modDir + 'index.json', 'utf8')), read: async (f) => fs.readFileSync(modDir + f, 'utf8'), asset: async (b, p) => new Uint8Array(fs.readFileSync(modDir + b + p)) } });
  await host.poll();
  assert.deepEqual([...host.errors], []);
  const info = host.loaded.get('examples/hearthstone/mod.js');
  assert.equal(info.id, 'hearthstone'); assert.equal(info.blocks, 2); assert.ok(info.worldgen);
  assert.ok(BY_NAME.hearthstone && BY_NAME.hearth_bricks && ITEMS[BY_NAME.hearthstone].light === 11);
  assert.ok(RECIPES.some(r => r.src === 'examples/hearthstone/mod.js')); assert.ok(MOBS.hearth_sprite && host.structures.hearth_shrine && host.commands.hearth);
  const m = MOBS.hearth_sprite.model(); assert.ok(m.root && m.legs);
  const list = []; host.structures.hearth_shrine((x, y, z, b) => list.push(b), 0, 0, 0); assert.ok(list.includes(BY_NAME.hearthstone));
  await new Promise(r => setTimeout(r, 20));
  assert.ok(MODGEN.get('examples/hearthstone/mod.js')?.structures.length === 1);
  host.stop(); assert.ok(!MODGEN.has('examples/hearthstone/mod.js'));
});
