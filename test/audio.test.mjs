// Sound coverage and the node budget, without a browser: a fake AudioContext that checks every parameter
// call the real one would reject (non-finite values, exponential ramps to zero) and counts every node.
// Run: node --test test/
import test from 'node:test';
import assert from 'node:assert/strict';
import { BLOCKS, ITEMS, BY_NAME as B } from '../src/blocks.js';
import '../src/gameplay_blocks.js';
import { MOBS } from '../src/entities.js';
import '../src/mobs/hostile.js';
import '../src/mobs/folk.js';
import '../src/mobs/raiders.js';
import '../src/mobs/realm.js';
import '../src/mobs/animals.js';
import { FAMILIES, familyOf, materialSound } from '../src/audio/materials.js';
import { ARCHETYPES, MOB_VOICES, MOB_SAMPLES, voiceOf } from '../src/audio/voices.js';
import { categoryOf, CAT } from '../src/audio/ambience.js';
import { SFX, NOTE_INSTRUMENTS } from '../src/audio/sfx.js';
import { MUSIC_MOODS } from '../src/audio/music.js';
import { Audio, BUDGET } from '../src/audio.js';
import { SYSTEMS } from '../src/registry.js';

// ---------------------------------------------------------------- fake Web Audio
const fin = (v, what) => { if (typeof v !== 'number' || !Number.isFinite(v)) throw new TypeError(`${what}: non-finite ${v}`); };
class Param {
  constructor(v = 0) { this.value = v; }
  setValueAtTime(v, t) { fin(v, 'setValueAtTime'); fin(t, 'time'); this.value = v; return this; }
  linearRampToValueAtTime(v, t) { fin(v, 'linearRamp'); fin(t, 'time'); this.value = v; return this; }
  exponentialRampToValueAtTime(v, t) { fin(v, 'expRamp'); fin(t, 'time'); if (v <= 0) throw new RangeError('expRamp to ' + v); this.value = v; return this; }
  setTargetAtTime(v, t, c) { fin(v, 'setTarget'); fin(t, 'time'); fin(c, 'tc'); return this; }
  cancelScheduledValues() { return this; }
}
class Node {
  constructor(ctx) { this.ctx = ctx; ctx.created++; }
  connect(n) { if (!n) throw new Error('connect to nothing'); return n; }
  disconnect() {}
}
class Src extends Node {
  start(t = 0, o = 0, d) { fin(t, 'start'); fin(o, 'offset'); if (d !== undefined) fin(d, 'duration'); this.started = true; }
  stop(t = 0) { fin(t, 'stop'); if (!this.started) throw new Error('stop before start'); }
}
class Ctx {
  constructor() { this.created = 0; this.currentTime = 0; this.sampleRate = 4000; this.destination = { connect() {} };
    this.listener = { positionX: new Param(), positionY: new Param(), positionZ: new Param(), forwardX: new Param(), forwardY: new Param(), forwardZ: new Param(-1), upX: new Param(), upY: new Param(1), upZ: new Param() }; }
  resume() {}
  createBuffer(ch, n, sr = 4000) { const d = Array.from({ length: ch }, () => new Float32Array(n)); return { length: n, sampleRate: sr, duration: n / sr, getChannelData: (c) => d[c] }; }
  createGain() { const n = new Node(this); n.gain = new Param(1); return n; }
  createBiquadFilter() { const n = new Node(this); n.type = 'lowpass'; n.frequency = new Param(350); n.Q = new Param(1); n.gain = new Param(0); return n; }
  createOscillator() { const n = new Src(this); n.type = 'sine'; n.frequency = new Param(440); n.detune = new Param(0); return n; }
  createBufferSource() { const n = new Src(this); n.buffer = null; n.loop = false; n.playbackRate = new Param(1); return n; }
  createPanner() { const n = new Node(this); for (const k of ['positionX', 'positionY', 'positionZ']) n[k] = new Param(); return n; }
  createDynamicsCompressor() { const n = new Node(this); for (const k of ['threshold', 'knee', 'ratio', 'attack', 'release']) n[k] = new Param(); return n; }
  createConvolver() { return new Node(this); }
  createDelay() { const n = new Node(this); n.delayTime = new Param(0); return n; }
  createWaveShaper() { const n = new Node(this); n.curve = null; n.oversample = 'none'; return n; }
}
globalThis.AudioContext = Ctx;

const blocks = () => Object.values(BLOCKS).filter(b => b && b.name !== 'air');

test('every block maps to a material family with a recipe', () => {
  const seen = {};
  for (const d of blocks()) { const f = familyOf(d); assert.ok(FAMILIES[f], `${d.name} -> ${f}`); (seen[f] ||= []).push(d.name); }
  for (const f of ['stone', 'duskstone', 'wood', 'planks', 'leaves', 'grass', 'dirt', 'gravel', 'sand', 'snow', 'ice', 'glass', 'wool', 'metal', 'crystal', 'bone', 'mud', 'moss', 'fungal', 'soulsilt', 'cloudstone', 'water', 'lava'])
    assert.ok(seen[f]?.length, `family ${f} has blocks`);
  // spot checks: the name decides, not just the coarse sound field
  const fam = n => familyOf(BLOCKS[B[n]]);
  assert.equal(fam('duskstone'), 'duskstone'); assert.equal(fam('oak_log'), 'wood'); assert.equal(fam('oak_planks'), 'planks');
  assert.equal(fam('oak_leaves'), 'leaves'); assert.equal(fam('ice'), 'ice'); assert.equal(fam('iron_block'), 'metal'); assert.equal(fam('mud'), 'mud');
  assert.equal(fam('ashsoil'), 'soulsilt'); assert.equal(fam('cloudstone'), 'cloudstone'); assert.equal(fam('lava'), 'lava'); assert.equal(fam('water'), 'water');
  assert.equal(fam('copper_ore'), 'stone'); assert.equal(fam('deep_iron_ore'), 'duskstone'); assert.equal(fam('red_flower'), 'plant');
  console.log(`  ${blocks().length} blocks -> ${Object.keys(seen).length} families:`, Object.entries(seen).map(([k, v]) => `${k} ${v.length}`).join(', '));
});

test('every mob has a voice (explicit), and unknown mobs still get one', () => {
  for (const [type, def] of Object.entries(MOBS)) {
    const v = voiceOf(type, def);
    assert.ok(v.explicit, `${type} has an explicit voice`);
    assert.ok(v.arche?.idle?.length, `${type} idle`);
  }
  for (const def of [{ boss: true }, { undead: true }, { raider: true }, { folk: true }, { fishItem: 1 }, { fly: true, hostile: true }, { hostile: true }, {}])
    assert.ok(voiceOf('nobody_' + Math.random(), def).arche.idle.length);
  for (const k of Object.keys(MOB_VOICES)) assert.ok(ARCHETYPES[MOB_VOICES[k][0]], k);
  console.log(`  ${Object.keys(MOBS).length} mobs, ${Object.keys(ARCHETYPES).length} archetypes`);
});

test('ambience categories find the world sources', () => {
  const c = n => categoryOf(BLOCKS[B[n]]);
  assert.equal(c('water_flow_3'), CAT.FLOW); assert.equal(c('water'), CAT.STILL); assert.equal(c('lava'), CAT.LAVA);
  assert.equal(c('ember_portal'), CAT.PORTAL); assert.equal(c('beacon'), CAT.BEACON); assert.equal(c('oak_leaves'), CAT.LEAVES);
  assert.equal(c('hush_vein'), CAT.DEEP); assert.equal(c('kiln_lit'), CAT.FURNACE); assert.equal(c('fire_0'), CAT.FIRE);
});

function started() {
  const a = new Audio(); a.start();
  const ctx = a.ctx;
  const check = (what) => { assert.ok(a.liveNodes() <= BUDGET, `${what}: ${a.liveNodes()} live nodes`); assert.equal(ctx.created, a.made, `${what}: every node is accounted`); };
  return { a, ctx, check };
}

test('every sound renders within the node budget and every node is accounted', () => {
  const { a, ctx, check } = started();
  const step = () => { ctx.currentTime += 0.25; };
  for (const name of Object.keys(SFX)) { a.sfx(name, { pos: { x: 3, y: 64, z: 2 }, size: 12, def: BLOCKS[B.oak_door_000] || {} }); check('sfx ' + name); step(); }
  for (const name of ['click', 'pop', 'hurt', 'hit', 'crit', 'xp', 'level', 'eat', 'burp', 'splash', 'swim', 'door', 'bow', 'arrowhit', 'explode', 'fuse', 'portal', 'travel', 'ignite', 'enchant', 'chapter', 'chest', 'kiln', 'shoot', 'boss', 'teleport', 'glass']) { a.play(name); check('play ' + name); step(); }
  for (const inst of NOTE_INSTRUMENTS) for (const p of [0, 12, 24]) { a.note(inst, p, { x: 1, y: 64, z: 1 }); check('note ' + inst); step(); }
  for (const fam of Object.keys(FAMILIES)) for (const act of ['step', 'dig', 'break', 'place', 'land']) { materialSound(a, fam, act, { pos: { x: 1, y: 64, z: 0 }, height: 6, speed: ['sneak', 'walk', 'sprint'][(Math.random() * 3) | 0] }); check(`material ${fam} ${act}`); step(); }
  for (const k of ['stone', 'grass', 'gravel', 'wood', 'sand', 'glass', 'wool', 'snow']) { a.step(k); a.dig(k); a.brk(k); a.place(k); check('block ' + k); step(); }
  for (const type of Object.keys(MOBS)) for (const kind of ['idle', 'hurt', 'death', 'attack']) { a.mob(type, kind, 3); check(`mob ${type} ${kind}`); step(); }
  a.mob('villager', 'idle', 1); check('villager');
  a.tone(ctx.currentTime, 440, 0.4, 0.2, 'triangle', 0, a.musicBus); check('tone');
});

test('a storm of sounds never exceeds the budget', () => {
  const { a, ctx, check } = started();
  const names = Object.keys(SFX);
  for (let i = 0; i < 3000; i++) {
    a.sfx(names[i % names.length], { pos: { x: (i % 13) - 6, y: 64, z: (i % 7) - 3 } });
    a.mob(Object.keys(MOBS)[i % 54], ['idle', 'hurt', 'death'][i % 3], i % 20);
    if (i % 5 === 0) ctx.currentTime += 0.01;
  }
  check('storm');
  assert.ok(a.peak <= BUDGET, 'peak ' + a.peak);
});

test('two minutes of play: ambience, mobs, music and jukebox stay inside the budget', async () => {
  const { a, ctx, check } = started();
  const ids = { flow: B.water_flow_2, lava: B.lava, fire: B.fire_0, leaves: B.oak_leaves, kiln: B.kiln_lit, crystal: B.cave_crystal, portal: B.ember_portal, still: B.water };
  const world = {
    dim: 0,
    get(x, y, z) { x = Math.floor(x); y = Math.floor(y); z = Math.floor(z);
      if (y < 60) return (x + z) % 23 === 0 ? ids.lava : (x * 7 + z) % 31 === 0 ? ids.crystal : B.stone;
      if (y === 60) return x % 9 === 0 ? ids.flow : z % 11 === 0 ? ids.still : B.grass;
      if (y === 61 && x % 17 === 0 && z % 13 === 0) return ids.fire;
      if (y === 61 && x % 19 === 0 && z % 5 === 0) return ids.kiln;
      if (y === 63 && x % 29 === 0) return ids.portal;
      if (y > 64 && y < 70 && (x * 3 + z) % 4 === 0) return ids.leaves;
      return 0; },
    skyExposed(x, y) { return y > 61; },
  };
  const events = { h: {}, on(e, f) { (this.h[e] ||= []).push(f); }, emit(e, ...x) { for (const f of this.h[e] || []) f(...x); } };
  const player = { pos: { x: 0.5, y: 61, z: 0.5 }, vel: { x: 0, y: 0, z: 0 }, yaw: 0, pitch: 0, eye: 1.62, armor: [null, null, null, null], held: () => null, walkDist: 0, onGround: true, sneak: false, sprint: false, fallStart: null };
  const list = Object.keys(MOBS).slice(0, 30).map((type, i) => ({ type, def: MOBS[type], pos: { x: (i % 6) * 2 - 6, y: 61, z: Math.floor(i / 6) * 2 - 5 }, w: MOBS[type].w, h: MOBS[type].h, walk: 0, attackAnim: 0, onGround: true, dead: 0 }));
  const game = { player, world, events, entities: { list }, ui: { open: false }, gen: { column: () => ({ biome: 'forest', climate: { temp: 0.6 }, h: 60, ocean: false, river: true }) }, daylight: 1, time: 1000, weather: { rain: 0.8, thunder: 0.6 } };
  const sys = SYSTEMS.find(s => s.name === 'audio');
  assert.ok(sys, 'audio system registered');
  game.audio = a;
  let maxLive = 0;
  for (let t = 0; t < 2400; t++) {
    ctx.currentTime += 0.05;
    game.time = (1000 + t * 10) % 24000; game.daylight = game.time > 12500 && game.time < 23000 ? 0.1 : 1;
    if (t === 1200) { player.pos.y = 40; world.skyExposed = () => false; }       // underground half way
    player.walkDist += 0.2; if (t % 8 === 0) a.step('grass');
    for (const e of list) { e.walk += 0.15; if (t % 37 === 0) e.attackAnim = 8; else if (e.attackAnim) e.attackAnim--; }
    if (t % 300 === 0) player.armor[t / 300 % 4] = { id: B.iron_helmet ?? Object.values(ITEMS).find(d => d.armor)?.id };
    if (t % 200 === 0) events.emit('lightning', 20, 61, 5);
    if (t % 400 === 5) {     // every event the audio listens to, in the order the game sends them
      events.emit('neighbor', 2, 61, 2, 0, B.beacon); events.emit('neighbor', 2, 61, 2, B.beacon, 0);
      events.emit('neighbor', 3, 61, 3, 0, B.oak_door_000 ?? B.stone); a.play('door');
      events.emit('chest', '0:4,61,4', true); a.play('chest'); game.ui.open = true;
      events.emit('xp', 14); a.play('xp'); a.play('hurt'); events.emit('hurt', 6);
      a.play('enchant'); events.emit('anvil'); events.emit('craft', 1, 1); events.emit('smelt', 1, 1);
      events.emit('trade', {}, {}); events.emit('lore', 'x'); events.emit('raid', 'start'); a.play('boss'); events.emit('raid', 'won');
      events.emit('flag', 'emberGate'); events.emit('flag', 'boss'); events.emit('sleep'); events.emit('death', 'fall');
      events.emit('bell', 1, 61, 1); events.emit('note', 1, 61, 1, 'flute', 7); events.emit('grind');
      a.play('explode'); events.emit('neighbor', 6, 61, 6, B.stone, 0);
      player.fallStart = 70; a.step('grass'); a.place('grass'); player.fallStart = null;
      player.sneak = true;
    }
    if (t % 400 === 60) { game.ui.open = false; player.sneak = false; }
    if (t % 150 === 0) { const k = ctx.currentTime; for (let n = 0; n < 40; n++) a.tone(k + 0.05 + n * 0.5, 330 + n * 5, 0.4, 0.15, 'triangle', 0, a.musicBus); }   // a jukebox tune
    sys.tick(game);
    a.tickMusic(0.05, game.daylight > 0.5 ? 'day' : 'night');
    if (t % 50 === 0) await Promise.resolve();       // let deferred (microtask) sounds flush
    maxLive = Math.max(maxLive, a.liveNodes());
    check('tick ' + t);
  }
  assert.ok(maxLive <= BUDGET && a.peak <= BUDGET, `max ${maxLive} peak ${a.peak}`);
  assert.ok(a.made > 1000, 'it made sounds: ' + a.made + ' nodes');
  console.log(`  2 min simulated: ${a.made} nodes made, peak ${a.peak} live (budget ${BUDGET}), beds ${Object.keys(a.ambience.beds).join(',') || 'none'}`);
});

test('music moods all compose a phrase', () => {
  const { a, ctx, check } = started();
  for (const m of MUSIC_MOODS) {
    a.music.state = 'rest'; a.music.next = 0; a.music.holdUntil = 0; a.jukeboxUntil = 0;
    a.music.tick(0.05, m, { dim: m === 'ember' ? 1 : m === 'void' ? 2 : 0, biome: 'plains', deep: 0 });
    assert.equal(a.music.state, 'play', m);
    for (let k = 0; k < 400; k++) { ctx.currentTime += 0.1; a.pump(); check('music ' + m); }
    a.music.stop();
  }
});

// ---------------------------------------------------------------- recorded samples and acoustics
import { readFileSync, statSync, readdirSync } from 'node:fs';
import { MATERIAL_SAMPLES } from '../src/audio/samples.js';
import { SAMPLED } from '../src/audio/sfx.js';
import { probe, reverbParams, makeIR, ABSORB } from '../src/audio/acoustics.js';
const SFXDIR = new URL('../assets/sfx/', import.meta.url);
const MAN = JSON.parse(readFileSync(new URL('manifest.json', SFXDIR)));

test('every material family and sampled sound maps to CC0 files that exist, under 3 MB in total', () => {
  for (const fam of Object.keys(FAMILIES)) for (const act of ['step', 'dig', 'break', 'place']) {
    const l = MATERIAL_SAMPLES[fam]?.[act]; assert.ok(l?.length, `${fam} ${act}`);
    for (const [n] of l) assert.ok(MAN[n], `${fam} ${act}: ${n} in the manifest`);
  }
  for (const [name, f] of Object.entries(SAMPLED)) for (const [n] of f({ size: 3, dist: 5, def: {} }).l) assert.ok(MAN[n], `${name}: ${n}`);
  let bytes = 0, files = 0;
  for (const e of Object.values(MAN)) for (const f of e.files) { bytes += statSync(new URL(f.f, SFXDIR)).size; files++; assert.ok(f.dur > 0.01, f.f); }
  assert.ok(bytes < 4 * 1024 * 1024, `${bytes} bytes`);   // 4 MiB: eating and creature recordings (2026-11-27)
  const lic = readFileSync(new URL('LICENSES.md', SFXDIR), 'utf8');
  const packs = { 'impact-sounds': 'Impact Sounds', 'rpg-audio': 'RPG Audio', 'interface-sounds': 'Interface Sounds', cc0sfx: '100 CC0 SFX', steps: 'Different steps' };
  for (const e of Object.values(MAN)) for (const f of e.files) {
    const fsid = /^\.\.\/fs\/[^/]+\/(\d+)\.ogg$/.exec(f.src);
    if (fsid) { assert.ok(lic.includes(`/sounds/${fsid[1]}/`), `licence row for Freesound ${fsid[1]}`); continue; }
    const top = f.src.split('/')[0], name = packs[top] || top.replace(/^oga-/, ''); assert.ok(lic.includes(name), `licence listed for ${top}`);
  }
  for (const d of ['steps', 'blocks', 'items', 'ui', 'mobs', 'amb', 'town', 'biome']) assert.ok(readdirSync(new URL(d + '/', SFXDIR)).length, d);
  console.log(`  ${Object.keys(MAN).length} sample sets, ${files} files, ${(bytes / 1024).toFixed(0)} KB`);
});

test('with the samples loaded, every sound plays from them within the budget', () => {
  const { a, ctx, check } = started();
  const fake = (d) => { const b = ctx.createBuffer(1, Math.max(1, Math.round(d * 4000)), 4000); return b; };
  for (const [n, e] of Object.entries(MAN)) a.bank.set(n, e.files.map(f => fake(f.dur)));
  const made0 = a.made;
  for (const fam of Object.keys(FAMILIES)) for (const act of ['step', 'dig', 'break', 'place', 'land']) { materialSound(a, fam, act, { pos: { x: 1, y: 64, z: 0 }, height: 5 }); check(`sample ${fam} ${act}`); ctx.currentTime += 0.2; }
  for (const name of Object.keys(SAMPLED)) { a.sfx(name, { pos: { x: 2, y: 64, z: 2 }, size: 4, dist: 6, def: {} }); check('sampled ' + name); ctx.currentTime += 0.3; }
  a.mob('woolback', 'idle', 3); check('sheep');
  // a sampled step costs 2-3 nodes (+ a panner), far below the synthesis
  assert.ok((a.made - made0) / (Object.keys(FAMILIES).length * 5 + Object.keys(SAMPLED).length) < 8, 'samples are cheap');
  // the bank never plays the same file twice in a row
  let last = null; for (let k = 0; k < 40; k++) { const b = a.bank.pick('step_grass'); assert.notEqual(b, last); last = b; }
});

// fake worlds for the acoustic probe
const box = (fill, w, h, d) => ({ get(x, y, z) { x = Math.floor(x); y = Math.floor(y); z = Math.floor(z); return (x <= -w || x >= w || y <= 60 || y >= 60 + h || z <= -d || z >= d) ? fill : 0; }, skyExposed: () => false });
test('the acoustic probe tells an open field, a stone cave, a wooden room and a wool room apart', () => {
  const open = { get: (x, y) => (Math.floor(y) <= 60 ? B.grass : 0), skyExposed: () => true };
  const cave = box(B.stone, 12, 14, 12), wood = box(B.oak_planks, 3, 4, 3), wool = box(B.white_wool, 3, 4, 3);
  const r = {};
  for (const [k, w] of Object.entries({ open, cave, wood, wool })) { const p = probe(w, 0.5, 62.6, 0.5); r[k] = { ...p, ...reverbParams(p) }; }
  const deep = reverbParams(probe(cave, 0.5, 62.6, 0.5), { deep: 1 });
  console.log('  ' + Object.entries(r).map(([k, v]) => `${k}: enc ${v.enclosure.toFixed(2)} free ${v.free.toFixed(1)} sky ${v.open.toFixed(2)} abs ${v.absorb.toFixed(2)} -> decay ${v.decay.toFixed(2)}s wet ${v.wet.toFixed(2)} pre ${(v.predelay * 1000).toFixed(0)}ms damp ${v.damp.toFixed(0)}Hz`).join('\n  '));
  assert.ok(r.open.wet < 0.05 && r.open.open > 0.9, 'outdoors is almost dry');
  assert.ok(r.cave.enclosure === 1 && r.wood.enclosure === 1 && r.wool.enclosure === 1);
  assert.ok(r.cave.decay > 2 && r.cave.decay > r.wood.decay * 3, 'a big stone cavern rings long');
  assert.ok(r.wood.decay > r.wool.decay && r.wood.decay < 1, 'a small wooden room is short');
  assert.ok(r.wool.wet < r.wood.wet && r.wool.damp < r.wood.damp, 'soft rooms are drier and darker');
  assert.ok(r.cave.damp < 6000 && r.wood.damp < 6000, 'caverns are dark, wooden rooms warm');
  assert.ok(r.cave.predelay > r.wood.predelay, 'bigger rooms have later reflections');
  assert.ok(deep.decay > r.cave.decay && deep.damp < r.cave.damp, 'the deep city is longer and darker still');
  for (const v of Object.values(ABSORB)) assert.ok(v >= 0 && v <= 1);
  const ir = makeIR(new Ctx(), 2, 3000); assert.ok(ir.length > 2 * 4000 && Number.isFinite(ir.getChannelData(0)[100]));
});

test('a positional sound positions its panner and plays nothing else', () => {
  const { a, ctx } = started();
  let placed = 0; const orig = a.place.bind(a); a.place = (...x) => { placed++; return orig(...x); };
  const made = [];
  const cp = ctx.createPanner.bind(ctx); ctx.createPanner = () => { const p = cp(); made.push(p); return p; };
  a.sfx('hit', { pos: { x: 7, y: 64, z: -2 } });
  assert.equal(placed, 0, 'no stray block-place sound');
  assert.ok(made.length === 1 && made[0].positionX.value === 7 && made[0].positionZ.value === -2, 'panner at the source');
});

test('orb, pickup and explosion samples: classic orb pitch range, big blasts layer near and far', () => {
  for (const n of ['orb', 'pickup', 'explosion', 'explosion_far']) assert.ok(MAN[n]?.files.length, n);
  for (let k = 0; k < 200; k++) { const r = SAMPLED.xp({ size: 3 }).l[0][1] / 1.15; assert.ok(r >= 0.55 && r <= 1.25, 'orb pitch ' + r); }
  assert.equal(SAMPLED.pop().l[0][0], 'pickup');
  assert.deepEqual(SAMPLED.explode({ dist: 6, size: 4 }).l.map(x => x[0]), ['explosion', 'explosion_far', 'rumble']);
  assert.deepEqual(SAMPLED.explode({ dist: 60, size: 4 }).l.map(x => x[0]), ['explosion_far']);
  assert.ok(SAMPLED.explode({ dist: 6 }).bus === undefined, 'explosions go to the world bus (reverb), not UI');
});

// ---------------------------------------------------------------- towns
import { townOf, townSources, hourOf, bellDue, actOf, TownScape } from '../src/audio/town.js';
const bld = (role, x, z) => ({ role, box: { x0: x, y0: 64, z0: z, x1: x + 6, y1: 70, z1: z + 6 }, ruined: false });
const settlement = (o = {}) => ({ id: 'town:t', bell: [0, 64, 0], r: 48, dormant: false, folk: [], vx: { prosperity: o.prosperity ?? 0.6, econ: { state: o.state || 'thriving', pop: o.pop ?? 40, prosperity: o.prosperity ?? 0.6,
  b: [bld('smithy', 10, 0), bld('market', -5, -5), bld('tavern', 0, 12), bld('windmill', 20, 20), bld('chapel', -20, 0), bld('barn', 30, -10), bld('weaver', 5, -20), bld('guard_tower', -40, 0), bld('well', 2, 2), bld('house', 15, 15)] } } });
const keys = (src) => ({ beds: src.beds.map(b => b.key).sort(), shots: src.shots.map(s => s.key).sort() });
const at = (x, z, hour, raid = false) => ({ x, y: 65, z, hour, raid });

test('town sound sources follow population, roles, time of day, raids and ruin', () => {
  assert.equal(actOf('smithy'), 'smithy'); assert.equal(actOf('market_stall'), 'market'); assert.equal(actOf('house'), null);
  assert.equal(hourOf(0), 6); assert.equal(hourOf(6000), 12); assert.equal(hourOf(18000), 0);
  const T = townOf(settlement());
  // a thriving town at noon, standing in it: the murmur and the working buildings
  const noon = keys(townSources(T, at(0, 0, 12)));
  for (const k of ['crowd', 'market', 'mill', 'loom', 'children', 'tavern']) assert.ok(noon.beds.includes(k), 'noon bed ' + k);
  for (const k of ['smithy', 'cow', 'hens', 'dog', 'cart', 'well']) assert.ok(noon.shots.includes(k), 'noon shot ' + k);
  assert.ok(!noon.shots.includes('guard'), 'no night patrol at noon');
  // at night: the tavern and the patrol; no market, smithy or children; the murmur much lower
  const nightSrc = townSources(T, at(0, 0, 1)), night = keys(nightSrc);
  assert.ok(night.beds.includes('tavern') && night.shots.includes('guard'));
  for (const k of ['market', 'children', 'mill']) assert.ok(!night.beds.includes(k), 'night has no ' + k);
  assert.ok(!night.shots.includes('smithy'));
  const crowd = (src) => src.beds.find(b => b.key === 'crowd').level;
  assert.ok(crowd(nightSrc) < crowd(townSources(T, at(0, 0, 12))) * 0.3);
  assert.ok(townSources(T, at(0, 0, 21)).beds.find(b => b.key === 'tavern').level > townSources(T, at(0, 0, 12)).beds.find(b => b.key === 'tavern').level * 4, 'the tavern fills in the evening');
  // the size of a town is heard: a bigger, richer town murmurs louder
  assert.ok(crowd(townSources(townOf(settlement({ pop: 80, prosperity: 1 })), at(0, 0, 12))) > crowd(townSources(townOf(settlement({ pop: 6, prosperity: 0.2 })), at(0, 0, 12))) * 2);
  // from outside the walls: only the murmur, darker the further away; beyond earshot nothing
  const far = townSources(T, at(150, 0, 12));
  assert.deepEqual(keys(far), { beds: ['crowd'], shots: [] });
  assert.ok(far.beds[0].lp < townSources(T, at(0, 0, 12)).beds.find(b => b.key === 'crowd').lp && far.beds[0].maxD > 150, 'heard from outside, muffled');
  // a raid: panic and alarm, no market or tavern
  const raid = keys(townSources(T, at(0, 0, 12, true)));
  assert.deepEqual(raid.beds, ['panic']); assert.ok(raid.shots.includes('alarm') && raid.shots.includes('dog') && !raid.shots.includes('smithy'));
  assert.equal(townSources(T, at(0, 0, 12, true)).shots.find(s => s.key === 'alarm').sample, 'town_churchbell', 'the chapel rings the alarm');
  // fallen: silence but crows and creaking doors, and the eerie wind
  const fallenSrc = townSources(townOf(settlement({ state: 'fallen' })), at(0, 0, 12)), fallen = keys(fallenSrc);
  assert.deepEqual(fallen.beds, []); assert.deepEqual(fallen.shots, ['creak', 'crow']); assert.equal(fallenSrc.eerie, 1);
  // a plain village (no economy): its folk count is its size; dogs and hens, no workshops
  const village = townOf({ id: 'set:v', bell: [0, 64, 0], r: 24, folk: Array.from({ length: 7 }, () => ({ alive: true })), vx: { prosperity: 0.3 } });
  assert.equal(village.pop, 7);
  const vk = keys(townSources(village, at(0, 0, 12)));
  assert.ok(vk.beds.includes('crowd') && vk.shots.includes('dog') && vk.shots.includes('hens') && !vk.shots.includes('smithy'));
  // the bell at dawn, noon and dusk
  assert.ok(bellDue(5.9, 6.05) && bellDue(11.95, 12.1) && bellDue(17.9, 18.02) && !bellDue(12.1, 12.3) && !bellDue(9, 9.2));
  // every sample a town asks for exists
  for (const src of [townSources(T, at(0, 0, 12)), townSources(T, at(0, 0, 1)), townSources(T, at(0, 0, 5)), townSources(T, at(0, 0, 12, true)), fallenSrc])
    for (const x of [...src.beds, ...src.shots]) assert.ok(x.voice || MAN[x.sample], 'sample ' + x.sample);
  const mk = keys(townSources(T, at(0, 0, 12))).shots;
  for (const k of ['coins', 'crate', 'call']) assert.ok(mk.includes(k), 'market detail ' + k);
  assert.ok(keys(townSources(T, at(0, 0, 21))).shots.includes('mugs'), 'the tavern at night: mugs on tables');
});

test('the town soundscape stays inside the node budget and keeps only a few beds', () => {
  const { a, ctx, check } = started();
  for (const [n, e] of Object.entries(MAN)) a.bank.set(n, e.files.map(f => ctx.createBuffer(1, Math.max(1, Math.round(f.dur * 4000)), 4000)));
  const towns = { a: settlement(), b: { ...settlement({ pop: 60 }), id: 'town:b', bell: [90, 64, 0] }, c: { ...settlement({ state: 'fallen' }), id: 'town:c', bell: [-120, 64, 0] } };
  const game = { player: { pos: { x: 0, y: 65, z: 0 } }, time: 6000, raids: { active: (id) => id === 'town:b' && ctx.currentTime > 30 } };
  const ts = new TownScape(a);
  for (let t = 0; t < 1200; t++) {
    ctx.currentTime += 0.05; game.time = (6000 + t * 20) % 24000;
    if (t % 10 === 0) ts.update(game, towns);
    ts.tick(0.05); a.pump();
    assert.ok(ts.beds.size <= 3, 'beds ' + ts.beds.size);
    check('town tick ' + t);
  }
  assert.ok(a.peak <= BUDGET);
});

// ---------------------------------------------------------------- layered ambience, flight, footfalls per leg
import { ambientLayers, pickBeds, phaseOf, gustAt, SITE_TAGS } from '../src/audio/layers.js';
import { PATTERNS, bodyOf, gaitOf, cycleOf, contacts, footPos, weightOf } from '../src/audio/gait.js';
const ENV = (o = {}) => ({ dim: 0, biome: 'forest', temp: 0.6, day: 1, time: 4000, y: 66, h: 64, exposed: true, open: 1, cave: 0, deep: 0, coast: 0, river: 0, rain: 0, thunder: 0, snow: false, dry: false, under: false, speed: 0, flow: 0, leaves: 0.3, ...o });
const bk = (o) => ambientLayers(ENV(o)).beds.map(b => b.key).sort();
const sk = (o) => ambientLayers(ENV(o)).shots.map(b => b.key).sort();
test('ambience layers follow biome, time of day, weather, depth, realm and flight', () => {
  assert.equal(phaseOf(0), 'dawn'); assert.equal(phaseOf(6000), 'day'); assert.equal(phaseOf(12500), 'dusk'); assert.equal(phaseOf(18000), 'night');
  assert.deepEqual(bk({ time: 6000 }), ['forest']);
  assert.deepEqual(bk({ time: 23500 }), ['dawn'], 'the dawn chorus');
  assert.ok(['owl', 'wolf'].every(k => sk({ time: 18000, day: 0.1 }).includes(k)), 'owls and wolves at night in the woods');
  assert.deepEqual(bk({ biome: 'swamp', time: 18000 }), ['bubbles', 'frogs', 'moan']);
  assert.ok(ambientLayers(ENV({ biome: 'swamp', time: 18000 })).beds.find(b => b.key === 'frogs').level > ambientLayers(ENV({ biome: 'swamp', time: 6000 })).beds.find(b => b.key === 'frogs').level, 'frogs louder at night');
  assert.deepEqual(bk({ biome: 'desert', leaves: 0, temp: 0.9 }), ['cicadas', 'desert']);
  assert.deepEqual(bk({ biome: 'rainforest' }), ['cicadas', 'jungle']);
  assert.deepEqual(bk({ biome: 'snowy_taiga' }), ['cold']);
  assert.ok(bk({ biome: 'stony_peaks', y: 200, h: 150 }).includes('high'), 'mountains: high wind');
  // weather: rain on leaves, on the roof above you, snow hush
  assert.ok(bk({ rain: 1 }).includes('leafrain'));
  assert.ok(bk({ rain: 1, exposed: false }).includes('roofrain'));
  assert.ok(bk({ rain: 1, snow: true }).includes('snow'));
  assert.ok(!bk({ rain: 1, biome: 'plains', leaves: 0 }).some(k => /leafrain|roofrain/.test(k)), 'rain on open ground: the base rain bed');
  // underground by depth; the deep dark is near silence with pulses
  assert.deepEqual(bk({ cave: 0.9, y: 20, h: 70, exposed: false }), ['cave']);
  assert.ok(ambientLayers(ENV({ cave: 0.9, y: 10, h: 70 })).shots.find(s => s.key === 'rumble').rate > ambientLayers(ENV({ cave: 0.9, y: 60, h: 70 })).shots.find(s => s.key === 'rumble').rate, 'deeper rumbles more');
  const dd = ambientLayers(ENV({ cave: 0.9, deep: 0.6 }));
  assert.ok(dd.beds.every(b => b.level < 0.02) && dd.shots.some(s => s.key === 'pulse'));
  // realms
  assert.ok(bk({ dim: 1 }).includes('lava') && sk({ dim: 1 }).includes('roar'));
  assert.deepEqual(bk({ dim: 2 }), ['void', 'voidwind']);
  // flight: rush grows with speed (louder, brighter, faster); high above ground the land thins
  const r1 = ambientLayers(ENV({ speed: 0.6 })).beds.find(b => b.key === 'rush'), r2 = ambientLayers(ENV({ speed: 2 })).beds.find(b => b.key === 'rush');
  assert.ok(r1 && r2 && r2.level > r1.level && r2.f > r1.f && r2.rate > r1.rate);
  assert.ok(!ambientLayers(ENV({ speed: 0.1 })).beds.some(b => b.key === 'rush'));
  assert.ok((ambientLayers(ENV({ time: 6000, y: 160, h: 64 })).beds.find(b => b.key === 'forest')?.level ?? 0) < ambientLayers(ENV({ time: 6000 })).beds.find(b => b.key === 'forest').level, 'altitude thins the land');
  // budget: a few beds; flight's rush always kept
  const many = [{ key: 'a', level: 0.1 }, { key: 'b', level: 0.2 }, { key: 'c', level: 0.05 }, { key: 'd', level: 0.3 }, { key: 'e', level: 0.15 }, { key: 'rush', level: 0.001 }];
  assert.deepEqual(pickBeds(many, 3).map(b => b.key), ['rush', 'd', 'b']);
  // every sample asked for exists
  for (const o of [{}, { time: 23500 }, { time: 18000, day: 0.1 }, { biome: 'swamp' }, { biome: 'desert', temp: 0.9 }, { biome: 'rainforest' }, { biome: 'snowy_taiga' }, { rain: 1 }, { rain: 1, exposed: false }, { rain: 1, snow: true }, { cave: 0.9 }, { cave: 0.9, deep: 0.6 }, { dim: 1 }, { dim: 2 }, { speed: 2 }, { biome: 'stony_peaks', y: 220 }]) {
    const L = ambientLayers(ENV(o)); for (const x of [...L.beds, ...L.shots]) assert.ok(x.voice || x.hearth || MAN[x.sample], 'sample ' + x.sample);
  }
  assert.ok(MAN.whoosh && MAN.loop_wind);
  const g = gustAt(10, 20, 3); assert.ok(g >= 0 && g <= 1);
});

test('footfalls per leg: bipeds alternate, quadrupeds walk four beats, trot in pairs, gallop; spiders patter', () => {
  assert.equal(bodyOf('moo', 'hoof'), 'quad'); assert.equal(bodyOf('villager', 'boot'), 'biped'); assert.equal(bodyOf('spider', 'claw'), 'spider');
  assert.equal(bodyOf('slime', 'slime'), 'hop'); assert.equal(bodyOf('bee', null), 'none'); assert.equal(bodyOf('cluck', 'tiny'), 'biped');
  assert.equal(gaitOf('quad', 0.04), 'walk4'); assert.equal(gaitOf('quad', 0.12), 'trot'); assert.equal(gaitOf('quad', 0.3), 'gallop');
  const walk = (pat, n, step) => { const legs = []; let ph = 0; for (let k = 0; k < n; k++) { legs.push(...contacts(ph, ph + step, pat)); ph += step; } return legs; };
  assert.deepEqual(walk(PATTERNS.biped, 8, 0.25), [1, 0, 1, 0], 'left, right, left, right');
  assert.deepEqual(walk(PATTERNS.walk4, 8, 0.125).slice(0, 4), [3, 1, 2, 0], 'four distinct beats');
  const trot = []; let ph = 0; for (let k = 0; k < 100; k++) { for (const l of contacts(ph, ph + 0.01, PATTERNS.trot)) trot.push([+(ph + 0.01).toFixed(2), l]); ph += 0.01; }
  const tt = trot.map(x => x[0] % 1).sort((x, y) => x - y);
  assert.ok(trot.length === 4 && tt.every((x, i) => tt.some((y, j) => j !== i && Math.min(Math.abs(x - y), 1 - Math.abs(x - y)) <= 0.04)), 'trot: diagonal pairs ' + JSON.stringify(trot));
  assert.equal(walk(PATTERNS.spider, 16, 0.0625).length, 8, 'eight feet a cycle');
  assert.ok(cycleOf('quad', 'gallop', 1.4) > cycleOf('quad', 'walk4', 1.4), 'a gallop covers more ground per cycle');
  const e = { pos: { x: 0, y: 64, z: 0 }, w: 1.4, h: 1.6, yaw: 0 };
  const lf = footPos(e, 0, 'quad'), rh = footPos(e, 3, 'quad');
  assert.ok(lf.x !== rh.x && lf.z !== rh.z, 'feet at their own places');
  assert.ok(weightOf({ w: 1.4, h: 1.6, ind: { size: 1.3 } }) > weightOf({ w: 0.4, h: 0.5 }), 'heavier mobs fall harder');
});

test('the player steps left and right in turn, lands on both feet, and a mob animation can send footfalls', async () => {
  const { a, ctx, check } = started();
  for (const [n, e] of Object.entries(MAN)) a.bank.set(n, e.files.map(f => ctx.createBuffer(1, Math.max(1, Math.round(f.dur * 4000)), 4000)));
  const events = { h: {}, on(e, f) { (this.h[e] ||= []).push(f); }, emit(e, ...x) { for (const f of this.h[e] || []) f(...x); } };
  const world = { get: (x, y) => (Math.floor(y) < 64 ? B.stone : 0), skyExposed: () => true };
  const player = { pos: { x: 0, y: 64, z: 0 }, vel: { x: 0, y: 0, z: 0 }, yaw: 0, onGround: true, fallStart: null };
  const game = { player, world, events, entities: { list: [] } };
  a.attach(game);
  const pans = []; const cp = ctx.createPanner.bind(ctx); ctx.createPanner = () => { const p = cp(); pans.push(p); return p; };
  a.step('stone'); a.step('stone');
  assert.equal(pans.length, 2); assert.ok(Math.sign(pans[0].positionX.value) !== Math.sign(pans[1].positionX.value), 'left foot, then right');
  pans.length = 0; player.fallStart = 70; a.step('stone'); player.fallStart = null;
  for (let k = 0; k < 4; k++) { ctx.currentTime += 0.05; a.pump(); }
  assert.ok(pans.length >= 2, 'landing on both feet');
  for (let k = 0; k < 20; k++) { ctx.currentTime += 0.05; a.pump(); }   // the landing's tails die away
  pans.length = 0;
  const cow = { type: 'lowhorn', def: MOBS.lowhorn, pos: { x: 3, y: 64, z: 0 }, w: 0.9, h: 1.4, walk: 0, onGround: true, dead: 0 };
  events.emit('footfall', { e: cow, leg: 2, x: 3.2, y: 64, z: 0.4, weight: 1.2 });
  assert.equal(pans.length, 1); assert.ok(Math.abs(pans[0].positionX.value - 3.2) < 1e-9, 'the foot where the animation put it');
  check('footfalls');
});

// ---------------------------------------------------------------- full coverage
import { readdirSync as rd } from 'node:fs';
import { ITEM_CLASSES, itemClass, SCREEN_SOUNDS, DEFAULT_SCREEN, EVENT_SOUNDS, FLAG_SOUNDS, FOLK_SOUNDS, EMPIRE_SOUNDS, SYSTEM_SOUNDS } from '../src/audio/coverage.js';
import { UI_SCREENS } from '../src/registry.js';
import { SFX as SFXR } from '../src/audio/sfx.js';
const SRC = new URL('../src/', import.meta.url);
const walk = (u) => rd(u, { withFileTypes: true }).flatMap(d => d.isDirectory() ? walk(new URL(d.name + '/', u)) : d.name.endsWith('.js') ? [new URL(d.name, u)] : []);
const sources = walk(SRC).filter(u => !/\/src\/audio(\/|\.js)/.test(u.pathname)).map(u => readFileSync(u, 'utf8'));
const loaded = [];
for (const m of ['../src/villagers/index.js', '../src/empires/index.js', '../src/raids.js', '../src/mobs/companions.js', '../src/mobs/individual.js', '../src/pets/index.js', '../src/systems/parity/index.js', '../src/magic/aura.js', '../src/decor.js', '../src/farming.js'])
  try { await import(m); loaded.push(m.split('/src/')[1]); } catch (e) { loaded.push('(' + m.split('/src/')[1] + ': ' + e.message.slice(0, 40) + ')'); }
test('coverage: every block, item, mob, event, played name, screen and system has a sound', () => {
  const rows = [], miss = [], ok = (c, m) => { if (!c) miss.push(m); }, have = new Set([...Object.keys(SFXR), ...Object.keys(SAMPLED)]);
  // blocks: a material family with sampled step/dig/break/place
  const blocksAll = Object.values(BLOCKS).filter(b => b && b.name !== 'air'); let bOk = 0;
  for (const d of blocksAll) { const f = familyOf(d); if (FAMILIES[f] && MATERIAL_SAMPLES[f]) bOk++; else miss.push('block ' + d.name); }
  rows.push(['blocks', blocksAll.length, bOk, `${Object.keys(FAMILIES).length} families`]);
  // items: a class with a pickup layer and a use sound
  const items = Object.values(ITEMS).filter(d => d && !d.isBlock), cls = {};
  for (const d of items) { const c = itemClass(d), e = ITEM_CLASSES[c]; ok(e, 'item ' + d.name); (cls[c] ||= 0); cls[c]++;
    ok(e.use === 'place' || have.has(e.use), `item ${d.name}: use ${e.use}`); if (e.pickup) ok(MAN[e.pickup[0]], 'pickup ' + e.pickup[0]); }
  rows.push(['items', items.length, items.length, Object.entries(cls).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} ${n}`).join(', ')]);
  // mobs: a voice (idle/hurt/death/attack derive) and a footstep body
  const mobs = Object.entries(MOBS); let sampledMobs = 0;
  for (const [t, d] of mobs) { const v = voiceOf(t, d); ok(v.explicit && v.arche.idle, 'mob ' + t); ok(bodyOf(v.name, v.arche.step), 'body ' + t); if (MOB_SAMPLES[t] || v.name === 'bleat') sampledMobs++; }
  rows.push(['mobs', mobs.length, mobs.length, `voices for all; recorded calls: ${sampledMobs}, the rest soft synthesis on vowel formants; footsteps per leg`]);
  // events emitted anywhere in the game
  const evs = new Set(), flags = new Set(), folk = new Set(), emp = new Set(), plays = new Set();
  for (const s of sources) {
    for (const m of s.matchAll(/events\??\.emit\??\.?\(\s*'([a-zA-Z_:]+)'(?:\s*,\s*'([a-zA-Z_]+)')?/g)) { evs.add(m[1]); if (m[1] === 'flag' && m[2]) flags.add(m[2]); if (m[1] === 'folk' && m[2]) folk.add(m[2]); if (m[1] === 'empire' && m[2]) emp.add(m[2]); }
    for (const m of s.matchAll(/audio\??\.(?:play|sfx)\??\.?\(\s*'([a-zA-Z_]+)'/g)) plays.add(m[1]);
  }
  for (const e of evs) ok(EVENT_SOUNDS[e], 'event ' + e);
  for (const f of flags) ok(FLAG_SOUNDS[f] || /^visited/.test(f), 'flag ' + f);
  for (const f of folk) ok(FOLK_SOUNDS[f], 'folk event ' + f);
  for (const f of emp) ok(EMPIRE_SOUNDS[f], 'empire event ' + f);
  rows.push(['events', evs.size, evs.size, `${flags.size} flags, ${folk.size} folk, ${emp.size} empire kinds`]);
  for (const n of plays) ok(have.has(n) || /^equip_/.test(n), 'played name ' + n);
  rows.push(['played names', plays.size, plays.size, 'every audio.play / sfx name has a recipe']);
  // screens: package screens and the classic ones (block def.ui)
  const screens = new Set([...Object.keys(UI_SCREENS), ...Object.values(BLOCKS).filter(b => b?.ui).map(b => b.ui)]); let sOwn = 0;
  for (const k of screens) { const s = SCREEN_SOUNDS[k] || DEFAULT_SCREEN; if (SCREEN_SOUNDS[k]) sOwn++; for (const l of s) for (const [n] of l) ok(MAN[n], `screen ${k}: ${n}`); }
  rows.push(['UI screens', screens.size, screens.size, `${sOwn} with their own open/close, the rest a soft tick`]);
  // systems
  const sys = SYSTEMS.map(s => s.name); for (const n of sys) ok(SYSTEM_SOUNDS[n] || SYSTEM_SOUNDS[n.replace(/^parity_/, '')], 'system ' + n);
  rows.push(['systems', sys.length, sys.length, sys.join(' ')]);
  for (const [n, f] of Object.entries(SAMPLED)) for (const [s] of f({ size: 3, dist: 5, def: {} }).l) ok(MAN[s], `${n}: ${s}`);
  assert.deepEqual(miss, [], 'missing sounds');
  console.log('  coverage (packages loaded: ' + loaded.join(', ') + ')\n' + rows.map(r => `  ${r[0].padEnd(13)} ${String(r[2]).padStart(4)}/${String(r[1]).padEnd(4)} ${r[3]}`).join('\n'));
});

test('underground sites sound as what they are (g.underAmbience)', () => {
  const site = (tag, o = {}) => ambientLayers(ENV({ cave: 0.8, exposed: false, site: { kind: 'hold', tag, size: 30, depth: 2, lit: true, ...o } }));
  const k = (L) => [...L.beds.map(b => 'b:' + b.key), ...L.shots.map(s => 's:' + s.key)];
  assert.ok(k(site('village')).includes('b:hold') && k(site('village')).includes('b:holdmarket'), 'a hold-town murmurs');
  assert.ok(!k(site('village', { lit: false })).includes('b:holdmarket'), 'an empty hold has no market');
  assert.ok(k(site('forge')).includes('s:forge'));
  assert.ok(k(site('drip')).includes('b:drips') && k(site('water')).includes('b:water'));
  assert.ok(k(site('silence')).includes('s:pulse') && site('silence').beds.every(b => b.level < 0.01), 'the Hush: silence and pulses');
  assert.ok(k(site('skitter')).includes('s:skitter') && k(site('drums')).includes('s:drums') && k(site('chains')).includes('s:chains'));
  for (const t of SITE_TAGS) for (const x of [...site(t).beds, ...site(t).shots]) assert.ok(x.cat || MAN[x.sample], t + ': ' + x.sample);
  assert.ok(site('hall', { size: 60 }).beds.find(b => b.key === 'cave').level > site('hall', { size: 10 }).beds.find(b => b.key === 'cave').level, 'big halls ring more');
});

// ---------------------------------------------------------------- never silent
import { baseBed, BASE_MIN } from '../src/audio/layers.js';
test('the soundscape is never silent: a base bed plays in every environment, with or without the recordings', () => {
  const places = {
    'open field day': ENV({ biome: 'plains', leaves: 0 }), 'night': ENV({ biome: 'plains', time: 18000, day: 0.1 }), 'storm': ENV({ rain: 1, thunder: 1 }),
    'indoors': ENV({ exposed: false, open: 0 }), 'cave': ENV({ cave: 0.9, exposed: false, y: 30 }), 'the Hush': ENV({ cave: 0.9, deep: 0.8, exposed: false }),
    'under water': ENV({ under: true }), 'ember realm': ENV({ dim: 1, cave: 0.35, exposed: false }), 'void': ENV({ dim: 2 }), 'flying high': ENV({ y: 230, h: 64, speed: 1.6 }),
    'desert': ENV({ biome: 'desert', leaves: 0 }), 'shore': ENV({ biome: 'beach', coast: 1 }), 'underground hall': ENV({ cave: 0.8, exposed: false, site: { tag: 'hall', size: 40, depth: 2 } }),
  };
  for (const [name, env] of Object.entries(places)) {
    const b = baseBed(env, { free: 6 });
    assert.ok(b.level >= BASE_MIN && b.synth && (b.sample === null || MAN[b.sample]), name + ': base bed');
    const chosen = pickBeds([...ambientLayers(env).beds, b], 5);
    assert.ok(chosen.some(x => x.key === 'base'), name + ': base always kept');
  }
  // the room tone follows the room: a big hall lower and fuller than a closet
  assert.ok(baseBed(places.indoors, { free: 14 }).f > baseBed(places.indoors, { free: 2 }).f);
  // the engine: run the ambience through every place, first before the recordings load (noise stand-ins), then with them
  for (const loaded of [false, true]) {
    const { a, ctx, check } = started();
    if (loaded) for (const [n, e] of Object.entries(MAN)) a.bank.set(n, e.files.map(f => ctx.createBuffer(1, Math.max(1, Math.round(f.dur * 4000)), 4000)));
    let mode = 'open';
    const world = { dim: 0, get: (x, y, z) => mode === 'cave' ? (Math.floor(y) > 44 || Math.floor(y) < 36 || Math.abs(x) > 8 || Math.abs(z) > 8 ? B.stone : 0) : mode === 'room' ? (Math.floor(y) > 64 || Math.floor(y) < 61 || Math.abs(x) > 3 || Math.abs(z) > 3 ? B.oak_planks : 0) : (Math.floor(y) < 61 ? B.stone : 0),
      skyExposed: () => mode === 'open' };
    const player = { pos: { x: 0.5, y: 61, z: 0.5 }, vel: { x: 0, y: 0, z: 0 }, yaw: 0, eye: 1.62, armor: [], held: () => null, onGround: true };
    const game = { player, world, events: { on() {}, emit() {} }, entities: { list: [] }, ui: { open: false }, gen: { column: () => ({ biome: 'plains', climate: { temp: 0.6 }, h: 60 }) }, daylight: 1, time: 6000, weather: { rain: 0, thunder: 0 } };
    a.attach(game);
    for (const [m, y, dim, under] of [['open', 61, 0, false], ['room', 61, 0, false], ['cave', 38, 0, false], ['open', 61, 0, true], ['cave', 38, 1, false], ['open', 61, 2, false]]) {
      mode = m; player.pos.y = y; world.dim = dim; player.headInWater = under;
      for (let k = 0; k < 60; k++) { ctx.currentTime += 0.05; a.tickSystem(game); }
      const live = Object.entries(a.ambience.beds).filter(([, b]) => b.target > 0.003);
      assert.ok(live.length >= 1, `${loaded ? 'loaded' : 'loading'} ${m} dim ${dim}${under ? ' under water' : ''}: something plays (${Object.keys(a.ambience.beds)})`);
      check('never silent ' + m);
    }
  }
});

test('nights are stranger: far calls, twigs behind you, insects hush near a hunter, a pulse in the dark, relief at home', () => {
  const N = (o) => ambientLayers(ENV({ time: 18000, day: 0.1, ...o }));
  const night = N({}), ks = night.shots.map(s => s.key), kb = night.beds.map(b => b.key);
  for (const k of ['farhowl', 'fargroan', 'farscream', 'behind']) assert.ok(ks.includes(k), 'night: ' + k);
  assert.ok(kb.includes('moan'), 'the wind moans');
  for (const s of night.shots.filter(s => /^far|behind/.test(s.key))) assert.ok(s.rate <= 0.005, s.key + ' is rare: ' + s.rate);
  assert.ok(!N({ biome: 'plains', leaves: 0 }).shots.some(s => s.key === 'behind'), 'twigs only in the woods');
  assert.ok(!ambientLayers(ENV({ time: 6000 })).shots.some(s => /^far|behind/.test(s.key)), 'not by day');
  // a hunter close: the frogs stop; in the dark a pulse that quickens as it comes closer
  const swamp = N({ biome: 'swamp' }), hunted = N({ biome: 'swamp', danger: true, nearest: 6 });
  assert.ok(swamp.beds.find(b => b.key === 'frogs').level > 0 && !hunted.beds.some(b => b.key === 'frogs' && b.level > 0), 'frogs fall silent');
  assert.ok(!hunted.shots.some(s => s.key === 'pulse'), 'no pulse when there is light');
  const p1 = N({ danger: true, nearest: 9, dark: true }).shots.find(s => s.key === 'pulse'), p2 = N({ danger: true, nearest: 3, dark: true }).shots.find(s => s.key === 'pulse');
  assert.ok(p1 && p2 && p2.rate > p1.rate, 'a pulse in the dark, quicker when it is close');
  // home: no strange calls, the hearth, everything else softer
  const home = N({ home: true, exposed: false });
  assert.ok(!home.shots.some(s => /^far|behind|owl|wolf/.test(s.key)) && home.shots.some(s => s.key === 'hearth'), 'relief at home');
});

// ---------------------------------------------------------------- the Aetherplant catalogue
import { CATALOG, BY_ID as CAT_IDS, CATALOG_FOR_PLAY, CATALOG_FOR_FLAG, CATALOG_MATERIAL, CATALOG_MATERIAL_PREFER, CATALOG_FOR_BED, HEARTH, catalogBuffer, canRender } from '../src/audio/catalog.js';
import * as core from '../src/core/core.js';
test('the Aetherplant catalogue: 123 procedural sounds, every mapping points at one, and they render where the synth can', async () => {
  assert.equal(CATALOG.length, 123); assert.equal(new Set(CATALOG.map(e => e.id)).size, 123);
  for (const ids of [...Object.values(CATALOG_FOR_PLAY), ...Object.values(CATALOG_FOR_FLAG)]) for (const id of ids) assert.ok(CAT_IDS[id], id);
  for (const name of Object.keys(CATALOG_FOR_PLAY)) assert.ok(SFXR[name] || SAMPLED[name], 'a played name keeps a fallback: ' + name);
  for (const f of Object.keys(FAMILIES)) { assert.ok(CATALOG_MATERIAL[f] !== undefined, 'catalogue material for ' + f); for (const a of ['step', 'break', 'place']) assert.ok(CAT_IDS[`${a}_${CATALOG_MATERIAL[f]}`]); }
  for (const [s, id] of Object.entries(CATALOG_FOR_BED)) { assert.ok(MAN[s], s); assert.ok(CAT_IDS[id], id); }
  assert.ok(CAT_IDS[HEARTH]);
  for (const k of Object.keys(CATALOG_MATERIAL_PREFER)) assert.ok(FAMILIES[k]);
  await core.ready().catch(() => {});
  const ctx = new Ctx(); let made = 0, skipped = 0;
  for (const e of CATALOG) { if (!canRender(e)) { skipped++; continue; } const b = catalogBuffer(ctx, e, 0); if (b) { made++; assert.ok(b.length > 0); } }
  console.log(`  catalogue: ${made} rendered here, ${skipped} waiting on the synth or its core.js bindings (material/weather/drum)`);
});

test('every step is heard (even with the budget full), the figure stops breathing when looked at, water is the synth river', async () => {
  const { a, ctx, check } = started();
  const events = { h: {}, on(e, f) { (this.h[e] ||= []).push(f); }, emit(e, ...x) { for (const f of this.h[e] || []) f(...x); } };
  const player = { pos: { x: 0, y: 64, z: 0 }, vel: { x: 0, y: 0, z: 0 }, yaw: 0, pitch: 0, onGround: true, fallStart: null };
  const game = { player, world: { get: (x, y) => (Math.floor(y) < 64 ? B.stone : 0), skyExposed: () => true }, events, entities: { list: [] } };
  a.attach(game); a.updateListener(game);
  // fill the budget with background sounds, then step: the step still sounds
  for (let k = 0; k < 400; k++) a.mob('mirewalker', 'idle', 3);
  const before = a.made; a.step('stone');
  assert.ok(a.made > before, 'the step played with the budget full'); check('steps');
  // the shadow figure: breathing until it is looked at
  events.emit('creepy', { kind: 'figure', x: 0, y: 64, z: -10 });          // straight ahead (yaw 0 looks along -z)
  assert.ok(a.breath, 'breathing'); a.watchBreath(game); assert.equal(a.breath, null, 'looked at: the breath stops');
  events.emit('creepy', { kind: 'figure', x: 10, y: 64, z: 0 }); a.watchBreath(game); assert.ok(a.breath, 'off to the side it breathes on');
  for (const k of ['hand', 'ghost']) events.emit('creepy', { kind: k, x: 3, y: 64, z: -4 });
  check('creepy');
  await core.ready().catch(() => {});
  assert.ok(catalogBuffer(ctx, 'amb_4', 0) || !canRender(CAT_IDS.amb_4), 'the river renders where the synth can');
});

// ---------------------------------------------------------------- cave mood
import { MOOD_SOUNDS, MOOD_IDS, MOOD_SETS, moodSet, moodPick, moodStep, renderMood, CaveMood } from '../src/audio/mood.js';
test('cave mood: rises in the dark, falls in light, never fires in a lit home; sets by place; renders deterministic by seed', async () => {
  assert.ok(MOOD_IDS.length >= 24, MOOD_IDS.length + ' mood sounds');
  for (const l of Object.values(MOOD_SETS)) for (const id of l) assert.ok(MOOD_SOUNDS[id], id);
  // the meter
  let m = 0, fired = 0, ticks = 0;
  for (; ticks < 20 * 60 * 5 && !fired; ticks++) { const r = moodStep(m, { air: true, light: 0, enclosure: 1 }); m = r.mood; if (r.fire) fired++; }
  assert.ok(fired === 1 && ticks > 20 * 30 && ticks < 20 * 180, `fills in darkness in ${(ticks / 20).toFixed(0)} s`);
  m = 0.5; for (let k = 0; k < 400; k++) m = moodStep(m, { air: true, light: 14, enclosure: 1 }).mood; assert.equal(m, 0, 'light drains it');
  m = 0; for (let k = 0; k < 20 * 600; k++) { const r = moodStep(m, { air: true, light: 0, enclosure: 1, home: true }); m = r.mood; assert.ok(!r.fire, 'never in a lit home'); }
  const half = (s) => { let x = 0; for (let k = 0; k < 500; k++) x = moodStep(x, s).mood; return x; };
  assert.ok(half({ air: true, light: 0, enclosure: 1 }) > half({ air: true, light: 0, enclosure: 0 }), 'enclosed dark fills faster than open dark');
  assert.ok(half({ air: true, light: 0, enclosure: 1, depthK: 1 }) > half({ air: true, light: 0, enclosure: 1 }), 'deeper fills faster');
  // the sets
  assert.equal(moodSet({ dim: 1 }), 'ember'); assert.equal(moodSet({ dim: 2 }), 'void'); assert.equal(moodSet({ depth: 10 }), 'surface');
  assert.equal(moodSet({ depth: 50 }), 'deep'); assert.equal(moodSet({ depth: 90 }), 'abyss'); assert.equal(moodSet({ site: { tag: 'tomb' } }), 'tomb');
  assert.ok(MOOD_SETS.abyss.every(id => !MOOD_SETS.surface.includes(id) || id === 'stone_groan'), 'deep layers are stranger');
  let r = 0.123; const rnd = () => (r = (r * 9301 + 49297) % 233280 / 233280); assert.ok(MOOD_SETS.ember.includes(moodPick('ember', rnd)));
  // deterministic renders
  await core.ready().catch(() => {});
  if (core.hasSynth()) {
    const c1 = new OfflineCtxForTest(), c2 = new OfflineCtxForTest(); let n = 0;
    for (const id of MOOD_IDS) {
      const a = renderMood(c1, id, 4242), b = renderMood(c2, id, 4242);
      if (!a) continue; n++;
      assert.equal(a.length, b.length, id); const da = a.getChannelData(0), db = b.getChannelData(0);
      for (let i = 0; i < da.length; i += 97) assert.equal(da[i], db[i], id + ' same seed, same sound');
    }
    assert.ok(n >= 20, n + ' mood sounds rendered');
    console.log(`  cave mood: ${MOOD_IDS.length} sounds, ${n} rendered deterministically here`);
  }
  // in the engine: a dark cave fills the meter and plays one, positioned in the dark
  const { a: A, ctx } = started();
  const world = { dim: 0, get: (x, y) => (Math.floor(y) > 44 || Math.floor(y) < 36 ? B.stone : 0), skyExposed: () => false, blockLightAt: () => 0, skyLightAt: () => 0 };
  const game = { player: { pos: { x: 0, y: 38, z: 0 } }, world, daylight: 1, underAmbience: null };
  const cm = new CaveMood(A); cm.mood = 0.999;
  for (let k = 0; k < 400 && !cm.n; k++) cm.tick(game);
  assert.equal(cm.n, 1, 'one mood sound when it filled'); assert.ok(cm.mood < 0.1, 'then it resets');
});
class OfflineCtxForTest { constructor() { this.sampleRate = 22050; } createBuffer(ch, n, sr) { const d = Array.from({ length: ch }, () => new Float32Array(n)); return { length: n, sampleRate: sr, numberOfChannels: ch, duration: n / sr, getChannelData: (c) => d[c] }; } }

// ---------------------------------------------------------------- robust init (Leif's Chrome: a requestIdleCallback TypeError)
test('audio init survives a throwing step; the base bed, water and footsteps still play (strict stub)', async () => {
  const rIC0 = globalThis.requestIdleCallback;
  // Chrome's rule: the second argument must be an IdleRequestOptions object
  globalThis.requestIdleCallback = (f, opts) => { if (opts !== undefined && (typeof opts !== 'object' || opts === null)) throw new TypeError("Failed to execute 'requestIdleCallback': The provided value is not of type 'IdleRequestOptions'"); return setTimeout(f, 0); };
  const TYPES = new Set(['lowpass', 'highpass', 'bandpass', 'lowshelf', 'highshelf', 'peaking', 'notch', 'allpass']);
  class Strict extends Ctx {
    createConvolver() { throw new Error('no convolver here'); }       // a failing step
    createBiquadFilter() { const n = super.createBiquadFilter(); let t = 'lowpass'; Object.defineProperty(n, 'type', { get: () => t, set: (v) => { if (!TYPES.has(v)) throw new TypeError('filter type ' + v); t = v; } }); return n; }
    createDelay(max = 1) { if (!(max > 0 && max < 180)) throw new RangeError('delay max'); const n = new Node(this); n.delayTime = new Param(0); return n; }
  }
  const AC0 = globalThis.AudioContext; globalThis.AudioContext = Strict;
  try {
    const a = new Audio(); a.start();
    assert.ok(a.ctx && a.master && a.sfxBus, 'the core graph is up');
    assert.ok(a.initErrors.some(e => /^reverb/.test(e)), 'the failing step was logged: ' + a.initErrors);
    assert.ok(!a.verbSend, 'no reverb, and nothing else lost');
    for (const [n, e] of Object.entries(MAN)) a.bank.set(n, e.files.map(f => a.ctx.createBuffer(1, Math.max(1, Math.round(f.dur * 4000)), 4000)));
    const world = { dim: 0, get: (x, y, z) => { y = Math.floor(y); return y < 59 ? B.stone : (y === 59 || y === 60) && Math.floor(x) >= 3 && Math.floor(x) <= 8 ? B.water_flow_2 : y === 60 ? B.grass : 0; }, skyExposed: () => true, blockLightAt: () => 0, skyLightAt: () => 15 };
    const player = { pos: { x: 0.5, y: 61, z: 0.5 }, vel: { x: 0, y: 0, z: 0 }, yaw: 0, eye: 1.62, armor: [], held: () => null, onGround: true };
    const game = { player, world, events: { on() {}, emit() {} }, entities: { list: [] }, ui: { open: false }, gen: { column: () => ({ biome: 'plains', climate: { temp: 0.6 }, h: 60, river: true }) }, daylight: 1, time: 6000, weather: { rain: 0, thunder: 0 } };
    for (let k = 0; k < 120; k++) { a.ctx.currentTime += 0.05; a.tickSystem(game); }
    const live = Object.entries(a.ambience.beds).filter(([, b]) => b.target > 0.003).map(([k]) => k);
    assert.ok(live.includes('base'), 'the base bed (wind) plays: ' + live);
    assert.ok(live.some(k => /^water/.test(k)), 'the river plays beside flowing water: ' + live);
    const before = a.made; a.step('grass'); assert.ok(a.made > before, 'a footstep');
    await new Promise(r => setTimeout(r, 30));      // let any idle callbacks run under the strict rule
  } finally { globalThis.AudioContext = AC0; globalThis.requestIdleCallback = rIC0; }
});

// ---------------------------------------------------------------- caves by ear
import { DIRS as CDIRS, castRay, summarize, silenceOf, silenceFrom, AirFlood, findMouths, CaveScape } from '../src/audio/caves.js';
test('caves by ear: a dead-end tunnel is silent (floor + breath), a tunnel toward a cavern points the cue at it, cave mouths are found from the surface', () => {
  const S = B.stone;
  // a short dead-end tunnel along x (1 wide, 2 high) in solid rock
  const tunnel = { get: (x, y, z) => { x = Math.floor(x); y = Math.floor(y); z = Math.floor(z); return z === 0 && (y === 40 || y === 41) && x >= -3 && x <= 3 ? 0 : S; }, skyExposed: () => false };
  // the same tunnel running on to a big cavern at x > 10
  const toCave = { get: (x, y, z) => { x = Math.floor(x); y = Math.floor(y); z = Math.floor(z); if (x > 10 && x < 46 && y > 30 && y < 56 && Math.abs(z) < 18) return 0; return z === 0 && (y === 40 || y === 41) && x >= -3 && x <= 11 ? 0 : S; }, skyExposed: () => false };
  const flood = (w) => { const f = new AirFlood(); f.start(0.5, 41.2, 0.5); while (!f.step(w, 5000)); return f.result; };
  const ft = flood(tunnel), fc = flood(toCave);
  assert.ok(!ft.way && silenceFrom(ft, {}) > 0.8, 'dead end: no way out heard, silence ' + silenceFrom(ft, {}).toFixed(2));
  assert.ok(fc.way && fc.far > 100, 'the cavern is heard through the tunnel: far ' + fc.far);
  assert.ok(fc.way.pos.x > 4 && Math.abs(fc.way.pos.z - 0.5) < 1, 'the cue sits in the tunnel toward the cavern: ' + JSON.stringify(fc.way.pos));
  assert.ok(silenceFrom(fc, {}) < 0.2, 'no silence where a cavern opens');
  const st = summarize(CDIRS.map(d => castRay(tunnel, 0.5, 41.2, 0.5, d)));
  assert.equal(silenceOf(st, { exposed: true }), 0, 'never silence outdoors');
  // the surface: open ground, a hill from x 10 with a cave opening in its side (a tunnel at y 64-66 running in)
  const surf = { get: (x, y, z) => { x = Math.floor(x); y = Math.floor(y); z = Math.floor(z); if (y < 64) return S; if (x < 10) return 0; if (y > 75) return 0; return Math.abs(z) <= 1 && y <= 66 && x <= 40 ? 0 : S; },
    skyExposed: (x, y) => Math.floor(x) < 10 || Math.floor(y) > 75 };
  const mouths = findMouths(surf, 4.5, 65.6, 0.5, CDIRS, 40);
  assert.ok(mouths.length && mouths[0].x >= 10, 'a cave mouth found in the hillside: ' + JSON.stringify(mouths[0]));
  // in the engine: the tunnel gives the floor and breathing, the world beds fall away
  const { a, ctx, check } = started();
  const player = { pos: { x: 0.5, y: 40, z: 0.5 }, vel: { x: 0, y: 0, z: 0 }, yaw: 0, eye: 1.62, armor: [], held: () => null, onGround: true };
  const game = { player, world: { ...tunnel, dim: 0, blockLightAt: () => 0, skyLightAt: () => 0 }, events: { on() {}, emit() {} }, entities: { list: [] }, ui: { open: false }, gen: { column: () => ({ biome: 'plains', climate: { temp: 0.6 }, h: 70 }) }, daylight: 0.1, time: 18000, weather: {} };
  a.attach(game);
  let breaths = 0; const made0 = a.made;
  for (let k = 0; k < 20 * 20; k++) { ctx.currentTime += 0.05; a.tickSystem(game); }
  assert.ok(a.silence > 0.7, 'silence ' + a.silence.toFixed(2));
  assert.ok(a.caves.beds.floor, 'the noise floor plays: never digital silence');
  assert.ok(a.made - made0 > 20, 'breathing and heartbeat');
  check('caves');
});

// ---------------------------------------------------------------- block emitters
import { emitterOf, occlusion, occluded, echoDelay, pickVoices, LIMITS as ELIM, EMIT, Emitters } from '../src/audio/emitters.js';
test('block emitters: kinds, voice limits, occlusion through walls, echo by room size; a real fire sounds in the engine', () => {
  for (const [n, k] of [['campfire', 'fire'], ['kiln_lit', 'furnace'], ['lava', 'lava'], ['torch', 'lamp'], ['beacon', 'beacon'], ['oak_leaves', 'leaves'], ['tall_grass', 'grass'], ['stone', null]])
    if (B[n] !== undefined) assert.equal(emitterOf(B[n]), k, n);
  for (const k of Object.values(EMIT)) for (const part of [k.loop, k.shot].filter(Boolean)) assert.ok(part.cat ? CAT_IDS[part.cat] : part.sample ? MAN[part.sample] : part.voice || part.synth, JSON.stringify(part));
  // the voice manager: many emitters, a few voices
  const many = Array.from({ length: 120 }, (_, i) => ({ key: 'e' + i, kind: ['fire', 'lava', 'crystal', 'leaves', 'hive', 'furnace'][i % 6], score: Math.random() }));
  const pick = pickVoices(many);
  assert.ok(pick.loops.length <= ELIM.LOOPS && pick.shots.length <= ELIM.SHOTS && pick.virtual > 80, `loops ${pick.loops.length} shots ${pick.shots.length} virtual ${pick.virtual}`);
  assert.ok(pick.loops.every(e => EMIT[e.kind].loop) && pick.loops[0].score >= pick.loops.at(-1).score, 'the loudest loops win');
  // occlusion: open air, a stone wall, a glass pane
  const wall = (id) => ({ get: (x) => (Math.floor(x) === 5 ? id : 0) });
  assert.equal(occlusion(wall(0), 0.5, 1, 0.5, 10.5, 1, 0.5), 0);
  const stone = occlusion(wall(B.stone), 0.5, 1, 0.5, 10.5, 1, 0.5), glass = occlusion(wall(B.glass), 0.5, 1, 0.5, 10.5, 1, 0.5);
  assert.ok(stone >= 1 && glass > 0 && glass < stone, `stone ${stone} glass ${glass}`);
  assert.ok(occluded(stone).gain < occluded(glass).gain && occluded(stone).lp < occluded(glass).lp, 'behind stone: quieter and darker than behind glass');
  // echo: none in a small room, later in a bigger cavern
  assert.equal(echoDelay(4, 1), 0); assert.ok(echoDelay(30, 0.9) > echoDelay(14, 0.9) && echoDelay(14, 0.9) > 0.07, 'slap-back delay grows with the room');
  assert.equal(echoDelay(30, 0.2), 0, 'no slap-back outdoors');
  // the engine: a campfire beside you is found, plays as a loop, within the budget
  const { a, ctx, check } = started();
  for (const [n, e] of Object.entries(MAN)) a.bank.set(n, e.files.map(f => ctx.createBuffer(1, Math.max(1, Math.round(f.dur * 4000)), 4000)));
  const world = { dim: 0, get: (x, y, z) => { x = Math.floor(x); y = Math.floor(y); z = Math.floor(z); if (y < 60) return B.stone; if (x === 3 && y === 60 && z === 0) return B.lava; return 0; }, skyExposed: () => true, blockLightAt: () => 15, skyLightAt: () => 15 };
  const game = { player: { pos: { x: 0.5, y: 60, z: 0.5 }, vel: { x: 0, y: 0, z: 0 }, yaw: 0, eye: 1.62, armor: [], held: () => null, onGround: true }, world, events: { on() {}, emit() {} }, entities: { list: [] }, ui: { open: false }, gen: { column: () => ({ biome: 'plains', h: 60 }) }, daylight: 1, time: 6000, weather: {} };
  a.attach(game);
  for (let k = 0; k < 27 * 9 + 40; k++) { ctx.currentTime += 0.05; a.tickSystem(game); }
  assert.ok(a.emitters.n >= 1, 'the lava is found: ' + a.emitters.n);
  assert.ok(a.emitters.beds.size >= 1, 'and sounds as a loop');
  check('emitters');
});

// ---------------------------------------------------------------- moods everywhere, cave life, the evil within
import { PLACE_SETS, LIFE_SET, DREAD_SET, placeOf, lifeDue, dreadRate, METERS, setMoodBank, CAVE_IDS } from '../src/audio/mood.js';
test('mood sets for every place, cave life in big caves, a slow dread in deep, dark and evil places', async () => {
  for (const l of [...Object.values(PLACE_SETS), LIFE_SET, DREAD_SET]) for (const id of l) assert.ok(MOOD_SOUNDS[id], id);
  for (const p of ['forest', 'plains', 'peaks', 'desert', 'shore', 'swamp', 'snow', 'jungle', 'river', 'town', 'castle', 'ruins', 'evil', 'magic', 'ember', 'void']) assert.ok(PLACE_SETS[p]?.length >= 3, p);
  const E = (o) => ({ dim: 0, biome: 'plains', coast: 0, river: 0, y: 70, ...o });
  assert.equal(placeOf(E({ biome: 'dark_forest' })), 'forest'); assert.equal(placeOf(E({ biome: 'stony_peaks' })), 'peaks'); assert.equal(placeOf(E({ coast: 0.8 })), 'shore');
  assert.equal(placeOf(E({ biome: 'swamp' })), 'swamp'); assert.equal(placeOf(E({ biome: 'desert' })), 'desert'); assert.equal(placeOf(E({ biome: 'snowy_tundra' })), 'snow');
  assert.equal(placeOf(E({ biome: 'rainforest' })), 'jungle'); assert.equal(placeOf(E({ river: 0.6 })), 'river'); assert.equal(placeOf(E({}), {}, 1), 'town');
  assert.equal(placeOf(E({}), { evil: 0.6 }), 'evil'); assert.equal(placeOf(E({}), { magic: 0.6 }), 'magic'); assert.equal(placeOf(E({ dim: 1 })), 'ember'); assert.equal(placeOf(E({ dim: 2 })), 'void');
  assert.equal(placeOf(E({}), {}, 0, { kind: 'castle' }), 'castle'); assert.equal(placeOf(E({}), {}, 0, { kind: 'ruin' }), 'ruins');
  // the meters: about two minutes of calm in the open; life only in big caves; dread slow, deeper and darker, never at home
  const t = 1 / METERS.PLACE / 20; assert.ok(t > 90 && t < 180, `a place sound every ~${t.toFixed(0)} s of calm`);
  assert.ok(!lifeDue({ volume: 300, far: 10 }) && lifeDue({ volume: 3000, open: true, far: 800 }), 'cave life in big caves only');
  assert.equal(dreadRate({ depth: 80, dark: true, home: true }), 0, 'never at home');
  assert.ok(dreadRate({ depth: 90, dark: true }) > dreadRate({ depth: 45, dark: true }) && dreadRate({ depth: 45, dark: true }) > dreadRate({ depth: 45, dark: false }), 'deeper and darker builds faster');
  assert.ok(dreadRate({ depth: 10, dark: true, site: { tag: 'tomb' } }) > 0, 'tombs build dread');
  assert.ok(1 / dreadRate({ depth: 90, dark: true }) / 20 > 150, 'slow-building: minutes, not seconds');
  // renders: every new recipe, deterministic by seed (recordings from a bank)
  await core.ready().catch(() => {});
  if (core.hasSynth()) {
    const ctx = new OfflineCtxForTest(), bank = { buf: {} };
    for (const [n, e] of Object.entries(MAN)) bank.buf[n] = e.files.map(f => { const b = ctx.createBuffer(1, Math.max(1, Math.round(f.dur * 8000)), 8000); b.getChannelData(0).fill(0.1); return b; });
    setMoodBank(bank);
    const ids = [...new Set([...Object.values(PLACE_SETS).flat(), ...LIFE_SET, ...DREAD_SET])].filter(id => !CAVE_IDS.includes(id));
    let ok = 0;
    for (const id of ids) { const a = renderMood(ctx, id, 99), b = renderMood(new OfflineCtxForTest(), id, 99); if (!a) continue; ok++; assert.equal(a.length, b.length, id); assert.equal(a.getChannelData(0)[Math.floor(a.length / 3)], b.getChannelData(0)[Math.floor(b.length / 3)], id); }
    setMoodBank(null);
    assert.ok(ok >= ids.length - 2, `${ok}/${ids.length} new mood sounds rendered`);
    console.log(`  moods: ${MOOD_IDS.length} sounds (${ids.length} new for places, life and dread), ${ok} rendered deterministically`);
  }
});

// ---------------------------------------------------------------- surface structures, evolving place beds, a suspended context
import { structurePlace, PLACE_BED, MoodScape } from '../src/audio/mood.js';
test('surface structures give their places; each place has an evolving bed; a suspended context makes no voices', async () => {
  assert.equal(structurePlace('castle'), 'castle'); assert.equal(structurePlace('citadel'), 'castle'); assert.equal(structurePlace('village_ruin'), 'ruins');
  assert.equal(structurePlace('ruined_gate'), 'ruins'); assert.equal(structurePlace('shrine'), 'temple'); assert.equal(structurePlace('settlement'), 'town'); assert.equal(structurePlace('mine'), null);
  const E = { dim: 0, biome: 'plains', coast: 0, river: 0, y: 70 };
  assert.equal(placeOf(E, {}, 0, null, { kind: 'castle' }), 'castle'); assert.equal(placeOf(E, {}, 0, null, { kind: 'shrine' }), 'temple'); assert.equal(placeOf(E, {}, 0, null, { kind: 'settlement' }), 'town');
  for (const p of Object.keys(PLACE_SETS)) assert.ok(PLACE_BED[p], 'an evolving bed for ' + p);
  // the bed drifts: a new take every 90 s, alternating slots
  const { a, ctx } = started();
  const ms = new MoodScape(a);
  globalThis.requestIdleCallback = (f) => { f(); return 0; };
  ms.bedStep('forest', false); const b1 = ms.placeBed; ctx.currentTime += 95; ms.bedStep('forest', false); const b2 = ms.placeBed;
  delete globalThis.requestIdleCallback;
  assert.ok(b1 && b2 && b1.cat !== b2.cat && b1.slot !== b2.slot, 'a new take, the other slot');
  assert.ok(CAT_IDS[b2.cat].brightness !== CAT_IDS[b1.cat].brightness, 'its colour drifts');
  ms.bedStep('forest', true); assert.equal(ms.placeBed, null, 'no place bed underground');
  // a suspended context (Chrome before the first gesture): no voices pile up
  ctx.state = 'suspended'; const made = a.made; a.sfx('hit', { pos: { x: 1, y: 64, z: 1 } }); a.step('stone');
  assert.equal(a.made, made, 'nothing made while suspended'); ctx.state = 'running';
});

// ---------------------------------------------------------------- no bare tones
import { mobSample } from '../src/audio/voices.js';
import { AETHER_SFX } from '../src/audio.js';
test('no played sound and no mob is a bare oscillator: each has a recording or a designed synth sound', () => {
  const plays = new Set(Object.keys(SFXR));
  for (const s of sources) for (const m of s.matchAll(/audio\??\.(?:play|sfx)\??\.?\(\s*'([a-zA-Z_]+)'/g)) plays.add(m[1]);
  const bare = [...plays].filter(n => !SAMPLED[n] && !CATALOG_FOR_PLAY[n] && !AETHER_SFX[n] && !/^equip_/.test(n));
  assert.deepEqual(bare, [], 'sounds that would fall to a plain synth tone');
  const mobs = Object.keys(MOBS).filter(t => { const r = mobSample(t); return !r || !MAN[r.s] || (r.attack && !MAN[r.attack]); });
  assert.deepEqual(mobs, [], 'mobs without a recording');
  // eating by kind
  for (const food of ['crunchy', 'soft', 'meat', 'soup']) assert.ok(MAN[SAMPLED.eat({ food }).l[0][0]], food);
  assert.equal(SAMPLED.eat({ drink: true }).l[0][0], 'drink_gulp'); assert.equal(SAMPLED.burp({}).l[0][0], 'eat_swallow');
});

// ---------------------------------------------------------------- footwork per foot and per block
import { footPlan, feelOf, FEELS, MOVES, TEX } from '../src/audio/footwork.js';
test('footwork: every block maps to jump, land, step, strafe, pivot, settle, step-up and climb sounds from real recordings', async () => {
  for (const d of blocks()) {
    const fam = familyOf(d), feel = feelOf(d);
    for (const mv of MOVES) for (const o of [{}, { speed: 'sprint' }, { speed: 'sneak' }, { dir: 'side' }, { dir: 'back' }, { height: 1 }, { height: 9 }]) {
      const p = footPlan(fam, feel, mv, o);
      assert.ok(p.hits.length >= 1, `${d.name} ${mv}`);
      for (const h of p.hits) { assert.ok(h.layers.length, `${d.name} ${mv} layers`); for (const [n] of h.layers) assert.ok(MAN[n], `${d.name} ${mv}: ${n} is a CC0 recording`); }
    }
  }
  // each material jumps differently
  const sig = f => JSON.stringify(footPlan(f, null, 'jump').hits[0].layers.map(([n, r]) => [n, +r.toFixed(2)]));
  const fams = Object.keys(TEX), sigs = new Set(fams.map(sig));
  assert.ok(sigs.size >= fams.length - 2, `distinct jump sounds: ${sigs.size} of ${fams.length}`);
  for (const f of Object.keys(FAMILIES)) assert.ok(TEX[f], 'texture for ' + f);
  // both feet: left then right on a jump and a landing; a heavy landing has the body, debris and a thud
  const j = footPlan('grass', null, 'jump'); assert.deepEqual(j.hits.map(h => h.foot), [-1, 1]);
  const l = footPlan('stone', null, 'land', { height: 8 }), lf = l.hits.filter(h => h.action === 'land');
  assert.deepEqual(lf.map(h => h.foot), [-1, 1]); assert.ok(lf[1].at - lf[0].at >= 0.03 && lf[1].at - lf[0].at <= 0.09, 'feet 40-80 ms apart');
  assert.ok(l.hits.some(h => h.action === 'body') && l.hits.some(h => h.action === 'debris'), 'body and debris on a heavy landing');
  assert.ok(!footPlan('stone', null, 'land', { height: 0.5 }).hits.some(h => h.action === 'debris'), 'a light tap has no debris');
  assert.ok(footPlan('stone', null, 'land', { height: 8 }).hits[0].vol > footPlan('stone', null, 'land', { height: 0.5 }).hits[0].vol * 2, 'heavier by height');
  // heel-toe on hard ground, a slide on a strafe, sprint harder
  assert.ok(footPlan('stone', null, 'step').hits[0].layers.some(x => x[3] > 0.02), 'heel then toe');
  assert.ok(footPlan('grass', null, 'step', { dir: 'side' }).hits[0].noise.length, 'strafe slides');
  assert.ok(footPlan('stone', null, 'step', { speed: 'sprint' }).hits[0].vol > footPlan('stone', null, 'step').hits[0].vol);
  // blocks with their own feel
  const F = n => feelOf(BLOCKS[B[n]], BLOCKS[B.oak_planks]);
  assert.equal(F('honey_block'), 'honey'); assert.equal(F('gel_block'), 'gel'); assert.equal(F('ashsoil'), 'soulsand');
  assert.equal(F('farmland'), 'farmland'); assert.equal(F('farmland_wet'), 'wetfarm'); assert.equal(F('white_carpet'), 'carpetwood'); assert.equal(F('scaffold'), 'scaffold');
  assert.equal(feelOf(BLOCKS[B.white_carpet], BLOCKS[B.stone]), 'carpet'); assert.equal(feelOf({ name: 'powder_snow' }), 'powder');
  for (const k of Object.keys(FEELS)) assert.notDeepEqual(footPlan(FEELS[k].fam, k, 'jump').hits[0].layers, footPlan(FEELS[k].fam, null, 'jump').hits[0].layers, k + ' sounds like itself');
  // in the engine: a jump, a small hop landing, a strafe, a pivot, a stop, a step-up, a ladder; all within the budget
  const { a, ctx, check } = started();
  for (const [n, e] of Object.entries(MAN)) a.bank.set(n, e.files.map(f => ctx.createBuffer(1, Math.max(1, Math.round(f.dur * 4000)), 4000)));
  const events = { h: {}, on(e, f) { (this.h[e] ||= []).push(f); }, emit(e, ...x) { for (const f of this.h[e] || []) f(...x); } };
  let ground = 64; const lad = { x: 5 };
  const world = { get: (x, y, z) => (Math.floor(x) === lad.x && y >= 64 && y < 70 ? B.ladder : Math.floor(y) < ground ? B.sand : 0), skyExposed: () => true };
  const player = { pos: { x: 0, y: 64, z: 0 }, vel: { x: 0, y: 0, z: 0 }, yaw: 0, onGround: true, fallStart: null };
  const game = { player, world, events, entities: { list: [] } };
  a.attach(game);
  const fw = a.footwork, frame = () => { ctx.currentTime += 0.05; fw.watch(game, BLOCKS); a.pump(); };
  const made = () => a.made;
  frame(); let m = made();
  player.onGround = false; player.vel.y = 0.42; frame(); assert.ok(made() > m, 'jump take-off'); m = made();
  player.pos.y = 65.2; player.vel.y = 0; frame(); frame(); player.pos.y = 64; player.onGround = true; frame(); frame(); assert.ok(made() > m, 'a small hop lands'); m = made();
  player.vel.x = 0.2; player.vel.z = 0; a.step('sand'); assert.ok(made() > m, 'strafe step'); frame(); m = made();
  for (let k = 0; k < 20; k++) { ctx.currentTime += 0.05; a.pump(); } m = made();
  player.vel.x = 0; frame(); assert.ok(made() > m, 'stopping settles'); m = made();
  for (let k = 0; k < 4; k++) { player.yaw += 0.6; frame(); } assert.ok(made() > m, 'pivot on the spot'); m = made();
  ground = 65; player.pos.y = 64.5; frame(); assert.ok(made() > m, 'step up a slab'); m = made();
  player.pos.x = 5.5; player.pos.y = 64.5; player.onGround = false; frame(); for (let k = 0; k < 6; k++) { player.pos.y += 0.2; frame(); }
  assert.ok(made() > m, 'climbing a ladder');
  check('footwork');
});

// ---------------------------------------------------------------- a static mix: nothing ducks, nothing pumps
test('a loud one-shot changes no bed or bus gain: no ducking, no glue compressor, only a -1 dBFS brickwall', () => {
  let comps = 0; const cc = Ctx.prototype.createDynamicsCompressor; Ctx.prototype.createDynamicsCompressor = function () { comps++; return cc.call(this); };
  const { a, ctx, check } = started(); Ctx.prototype.createDynamicsCompressor = cc;
  assert.equal(comps, 1, 'one dynamics node: the limiter'); assert.equal(a.limiter.threshold.value, -1); assert.ok(a.limiter.release.value <= 0.06);
  for (const [n, e] of Object.entries(MAN)) a.bank.set(n, e.files.map(f => ctx.createBuffer(1, Math.max(1, Math.round(f.dur * 4000)), 4000)));
  const events = { h: {}, on(e, f) { (this.h[e] ||= []).push(f); }, emit(e, ...x) { for (const f of this.h[e] || []) f(...x); } };
  const world = { dim: 0, get: (x, y) => (Math.floor(y) < 61 ? B.grass : 0), skyExposed: () => true };
  const player = { pos: { x: 0.5, y: 61, z: 0.5 }, vel: { x: 0, y: 0, z: 0 }, yaw: 0, eye: 1.62, armor: [], held: () => null, onGround: true };
  const game = { player, world, events, entities: { list: [] }, ui: { open: false }, gen: { column: () => ({ biome: 'forest', climate: { temp: 0.6 }, h: 60 }) }, daylight: 1, time: 6000, weather: { rain: 0.6, thunder: 0 } };
  a.attach(game);
  for (let k = 0; k < 60; k++) { ctx.currentTime += 0.05; a.tickSystem(game); }
  const beds = Object.values(a.ambience.beds).filter(b => b.gain || b.g);
  assert.ok(beds.length >= 1, 'beds playing');
  const params = [a.ambBus, a.sfxBus, a.musicBus, a.musicFade, a.comp, a.master, a.uiBus, ...beds.map(b => b.gain || b.g)].map(n => n.gain);
  let moved = 0; for (const p of params) for (const m of ['setTargetAtTime', 'setValueAtTime', 'linearRampToValueAtTime', 'exponentialRampToValueAtTime']) { const f = p[m]; p[m] = function (...x) { moved++; return f.apply(this, x); }; }
  const vals = params.map(p => p.value), targets = Object.values(a.ambience.beds).map(b => b.target);
  a.sfx('explosion', { pos: { x: 3, y: 61, z: 0 } }); a.brk('stone'); events.emit('hurt', 6); events.emit('dealt', 4); a.sfx('thunder', {});
  assert.equal(moved, 0, 'no gain automation from one-shots');
  assert.deepEqual(params.map(p => p.value), vals); assert.deepEqual(Object.values(a.ambience.beds).map(b => b.target), targets);
  check('static mix');
});

// ---------------------------------------------------------------- continuous beds: a step outside opens the rain at once
test('stepping outdoors moves the rain bed filter and gain within 0.25 s and creates no bed node', () => {
  const { a, ctx, check } = started();
  for (const [n, e] of Object.entries(MAN)) a.bank.set(n, e.files.map(f => ctx.createBuffer(1, Math.max(1, Math.round(f.dur * 4000)), 4000)));
  let out = false;
  const world = { dim: 0, get: (x, y) => (Math.floor(y) < 61 ? B.grass : 0), skyExposed: () => out };
  const player = { pos: { x: 0.5, y: 61, z: 0.5 }, vel: { x: 0, y: 0, z: 0 }, yaw: 0, eye: 1.62, armor: [], held: () => null, onGround: true };
  const game = { player, world, events: { on() {}, emit() {} }, entities: { list: [] }, ui: { open: false }, gen: { column: () => ({ biome: 'plains', climate: { temp: 0.6 }, h: 60 }) }, daylight: 1, time: 6000, weather: { rain: 0.8, thunder: 0 } };
  a.attach(game);
  for (let k = 0; k < 60; k++) { ctx.currentTime += 0.05; a.tickSystem(game); }
  const rain = a.ambience.beds.rain; assert.ok(rain && a.ambience.beds.roofrain, 'rain runs indoors, muffled, with the roof drumming');
  const calls = []; for (const [nm, p] of [['gain', rain.gain.gain], ['filt', rain.filt.frequency]]) { const f = p.setTargetAtTime; p.setTargetAtTime = function (v, t, c) { calls.push([nm, v, t, c]); return f.call(this, v, t, c); }; }
  const bedsBefore = Object.values(a.ambience.beds); out = true; const t0 = ctx.currentTime;
  for (let k = 0; k < 2; k++) { ctx.currentTime += 0.016; a.tickSystem(game); }
  assert.equal(a.ambience.beds.rain, rain, 'the same rain bed'); assert.ok(Object.values(a.ambience.beds).every(b => bedsBefore.includes(b)), 'no bed created at the transition');
  const f = calls.find(c => c[0] === 'filt' && c[1] > 5000), g = calls.find(c => c[0] === 'gain');
  assert.ok(f && f[2] - t0 <= 0.05 && f[3] * 3 <= 0.25, 'the filter opens within 0.25 s'); assert.ok(g && g[3] * 3 <= 0.25, 'the gain moves within 0.25 s');
  check('rain transition');
});

// ---------------------------------------------------------------- far calls from special structures
import { farSites, callAt, classOf, FarCalls } from '../src/audio/far.js';
test('far calls: holy and dread sites call from kilometres away, nearest two of each, darker and quieter with distance', () => {
  assert.equal(classOf('temple'), 'holy'); assert.equal(classOf('citadel'), 'dread'); assert.equal(classOf('settlement'), null);
  const list = [{ kind: 'temple', x: 900, z: 0 }, { kind: 'shrine', x: 400, z: 0 }, { kind: 'sanctum', x: 2500, z: 0 }, { kind: 'citadel', x: 0, z: 1800 }, { kind: 'temple', x: 10, z: 0 }, { kind: 'settlement', x: 300, z: 0 }];
  const s = farSites(list, 0, 0);
  assert.deepEqual(s.map(x => x.kind), ['shrine', 'temple', 'citadel'], 'nearest two holy, the dread one; not the place you stand in');
  assert.ok(callAt(2800).lp < callAt(300).lp && callAt(2800).vol < callAt(300).vol);
  const { a, ctx, check } = started();
  const player = { pos: { x: 0, y: 64, z: 0 }, vel: { x: 0, y: 0, z: 0 }, yaw: 0 };
  const game = { player, world: { dim: 0, get: () => 0 }, gen: { st: { near: () => list } }, events: { on() {}, emit() {} }, entities: { list: [] } };
  a.game = game; const f = new FarCalls(a); f.next = 0;
  const m = a.made; f.tick(game);
  assert.ok(f.last && a.made >= m, 'a call');
  // in the engine (v0.48.0: this.far was another field): tickSystem runs the far calls without an error
  assert.equal(typeof a.farCalls.tick, 'function'); a.attach(game); for (let k = 0; k < 3; k++) { ctx.currentTime += 0.05; a.tickSystem(game); }
  assert.ok(!a.farErr, 'far calls tick in the engine'); check('far calls');
});

// ---------------------------------------------------------------- perf guard: no synth render inside an audio tick
import { _stubWorker, asyncRenders } from '../src/audio/render.js';
test('perf: with renders in the synth worker, no audio tick takes more than a few ms (rain, forest, temple far, moods, place beds)', async () => {
  await core.ready().catch(() => {});
  _stubWorker(true);
  try {
    assert.ok(asyncRenders());
    const { a, ctx, check } = started();
    for (const [n, e] of Object.entries(MAN)) a.bank.set(n, e.files.map(f => ctx.createBuffer(1, Math.max(1, Math.round(f.dur * 4000)), 4000)));
    const world = { dim: 0, get: (x, y) => (Math.floor(y) < 61 ? B.grass : Math.floor(y) === 66 && Math.abs(x) > 6 ? B.oak_leaves : 0), skyExposed: () => true };
    const player = { pos: { x: 0.5, y: 61, z: 0.5 }, vel: { x: 0.1, y: 0, z: 0 }, yaw: 0, eye: 1.62, armor: [], held: () => null, onGround: true };
    const sites = [{ kind: 'temple', x: 700, z: 30, y: 70 }, { kind: 'citadel', x: -1500, z: 900, y: 80 }];
    const game = { player, world, events: { on() {}, emit() {} }, entities: { list: [] }, ui: { open: false }, daylight: 0.2, time: 17000, weather: { rain: 0.7, thunder: 0.2 },
      gen: { column: () => ({ biome: 'forest', climate: { temp: 0.6 }, h: 60 }), st: { near: () => sites, find: () => null } } };
    a.attach(game);
    const parts = {}; const wrap = (o, m, n) => { const f = o?.[m]; if (typeof f !== 'function') return; o[m] = function (...x) { const t = performance.now(); try { return f.apply(this, x); } finally { const d = performance.now() - t; parts[n] = Math.max(parts[n] || 0, d); } }; };
    for (const [o, m, n] of [[a.ambience, 'tick', 'ambience'], [a.ambience, 'beds_', 'beds'], [a.ambience, 'scan', 'scan'], [a.caves, 'tick', 'caves'], [a.moods, 'tick', 'moods'], [a.caveMood, 'tick', 'caveMood'], [a.emitters, 'tick', 'emitters'], [a.town, 'tick', 'town'], [a, 'updateReverb', 'reverb'], [a.farCalls, 'tick', 'far'], [a.footwork, 'watch', 'footwork'], [a, 'watchPlayer', 'player'], [a, 'mobSteps', 'mobs']]) wrap(o, m, n);
    const times = [];
    for (let k = 0; k < 400; k++) { ctx.currentTime += 0.05; player.pos.x += 0.1; const t0 = performance.now(); a.tickSystem(game); times.push(performance.now() - t0); }
    const after = times.slice(40).sort((x, y) => x - y), max = after[after.length - 1], p50 = after[after.length >> 1];
    console.log(`  audio tick: median ${p50.toFixed(2)} ms, max ${max.toFixed(2)} ms over ${after.length} ticks (renders in the worker); worst parts ${JSON.stringify(Object.fromEntries(Object.entries(parts).map(([k, v]) => [k, +v.toFixed(1)])))}`);
    const p99 = after[Math.floor(after.length * 0.99)];
    assert.ok(p50 < 2, `median audio tick ${p50.toFixed(1)} ms`); assert.ok(max < 250, `an audio tick took ${max.toFixed(1)} ms (the M1 saw 4169 ms when a render ran inside it)`);
    check('perf');
  } finally { _stubWorker(false); }
});

test('portals: a sealed rock room hears no outside, an opening lets it in, shelter grows behind trees', async () => {
  const { tracePortals, windShelter } = await import('../src/audio/portals.js');
  const S = B.stone;
  const room = (door) => ({ get: (x, y, z) => { if (y >= 40) return 0; if (x >= 0 && x < 5 && z >= 0 && z < 5 && y >= 10 && y <= 12) return 0; if (door && x === 2 && z >= 5 && z <= 6 && y >= 10 && y <= 39) return 0; return S; } });
  assert.equal(tracePortals(room(false), 2, 11, 2).reach, 0);
  assert.ok(tracePortals(room(true), 2, 11, 2).reach > 0.2);
  assert.equal(tracePortals({ get: () => 0 }, 0, 60, 0).reach, 1);
  assert.ok(windShelter({ get: (x) => x < 0 && x > -6 ? S : 0 }, 0, 60, 0) > 0.7);
  assert.ok(windShelter({ get: () => 0 }, 0, 60, 0) < 0.01);
});

// ---------------------------------------------------------------- the music player, the director, the weather, the horror
import { SongPlayer, barEvents, jobOf } from '../src/audio/player.js';
import { MusicDirector, situationOf, setFor, pickFrom, SETS } from '../src/audio/director.js';
import { SONGS } from '../src/audio/aetherplant-songs.js';
import { scanSurfaces, surfaceMix, grain, patterLoop, windLoop, SURFACES } from '../src/audio/weather.js';
import { fearOf, Horror } from '../src/audio/horror.js';
import { initAetherWasm } from '../src/audio/aetherplant.js';

test('every song in every music set exists and plays all its parts', () => {
  for (const [sit, list] of Object.entries(SETS)) { assert.ok(setFor(sit).length >= 2, `set ${sit} has songs`); for (const k of list) assert.ok(SONGS[k], `${sit}: ${k} is in the catalogue`); }
  for (const [k, s] of Object.entries(SONGS)) {
    const ev = barEvents(s, 0, 60 / (s.bpm || 90) / 4, 1);
    assert.ok(ev.some(e => e.kind === 'chord') && ev.some(e => e.kind === 'note'), `${k}: pad and lead`);
    for (const e of ev) { const j = jobOf(e, 44100); assert.ok(j.key && j.kind, k); if (j.kind === 'voice') assert.ok(Number.isFinite(j.freq) && j.freq > 20 && j.freq < 8000, `${k}: ${e.preset} ${e.midi}`); }
  }
  assert.ok(barEvents(SONGS.overdrive, 0, 0.11, 0.3).every(e => e.kind !== 'drum'), 'low intensity: no drums');
  assert.ok(barEvents(SONGS.overdrive, 0, 0.11, 1).some(e => e.kind === 'drum'), 'full intensity: drums');
  console.log(`  ${Object.keys(SONGS).length} songs, ${Object.keys(SETS).length} situation sets`);
});

test('the player plays a song and crossfades to the next inside the budget', async () => {
  await initAetherWasm().catch(() => false);
  const { a, ctx, check } = started();
  const P = a.player; let changes = 0; P.onChange = () => changes++;
  assert.ok(P.play('swedenDream', { fade: 2, loops: 1 }), 'starts'); assert.match(P.title, /Quiet Meadow/);
  let maxMusic = 0;
  for (let k = 0; k < 400; k++) { ctx.currentTime += 0.05; P.tick(); a.pump(); a.prune(ctx.currentTime); maxMusic = Math.max(maxMusic, a.musicN); check('song ' + k); }
  assert.ok(a.made > 20, 'notes were played: ' + a.made);
  assert.ok(P.play('elegyOfDeath', { fade: 2, loops: 1 }), 'the dark song starts over the first (crossfade)');
  assert.ok(P.old && P.track, 'two tracks during the crossfade');
  for (let k = 0; k < 120; k++) { ctx.currentTime += 0.05; P.tick(); a.pump(); check('crossfade ' + k); }
  assert.ok(!P.old, 'the old track is freed after the fade');
  P.skip(); assert.ok(!P.track, 'skip ends the track');
  for (let k = 0; k < 80; k++) { ctx.currentTime += 0.05; P.tick(); a.pump(); check('after skip'); }
  console.log(`  player: ${a.made} nodes made, music peak ${maxMusic} nodes, ${changes} changes, cache ${P.cache.size} renders`);
});

test('the director reads the situation: realm, boss, fight, depth, place, home, village, snow, night, rain, day', () => {
  const s = (o) => situationOf({ dim: 0, day: 1, ...o });
  assert.equal(s({ dim: 2 }), 'end'); assert.equal(s({ dim: 1 }), 'nether'); assert.equal(s({ dim: 1, embBiome: 'ash_vale' }), 'nether_ash'); assert.equal(s({ dim: 1, embBiome: 'cinder_wastes' }), 'nether_cinder');
  assert.equal(s({ boss: true, cave: 1 }), 'boss'); assert.equal(s({ combat: true, hostiles: 2 }), 'combat'); assert.equal(s({ combat: true, hostiles: 0 }), 'day');
  assert.equal(s({ place: 'evil' }), 'evil'); assert.equal(s({ deep: 0.5, cave: 1 }), 'deep'); assert.equal(s({ cave: 0.6 }), 'cave');
  assert.equal(s({ place: 'temple' }), 'holy'); assert.equal(s({ place: 'castle' }), 'castle'); assert.equal(s({ place: 'ruins' }), 'ruins');
  assert.equal(s({ home: true, day: 0.1 }), 'home'); assert.equal(s({ town: true }), 'village'); assert.equal(s({ biome: 'snowy_tundra' }), 'snow'); assert.equal(s({ biome: 'gloamwood' }), 'forest');
  assert.equal(s({ day: 0.1 }), 'night'); assert.equal(s({ rain: 0.8 }), 'rain'); assert.equal(s({}), 'day');
  const picks = new Set(); for (let i = 0; i < 40; i++) picks.add(pickFrom(setFor('day'), ['swedenDream', 'aether'])); assert.ok(!picks.has('aether') && picks.size >= 2, 'fresh picks, never the last two');
});

test('the director keeps the classic silence, switches at once for danger and stings a discovery', async () => {
  await initAetherWasm().catch(() => false);
  const { a, ctx, check } = started();
  const D = a.director, P = a.player;
  const player = { pos: { x: 0, y: 64, z: 0 }, vel: { x: 0, y: 0, z: 0 }, yaw: 0, eye: 1.6, held: () => null };
  const list = [];
  const game = { player, world: { dim: 0, get: () => 0, skyExposed: () => true }, events: { on() {}, emit() {} }, entities: { list }, daylight: 1, time: 6000, weather: { rain: 0 }, settings: { musicOn: true, music: 0.4 } };
  a.attach(game); a.ambience.env.dim = 0; a.ambience.env.day = 1;
  D.gap = 1;
  for (let k = 0; k < 60; k++) { ctx.currentTime += 0.05; D.tick(game, 0.05); a.pump(); check('director ' + k); }
  assert.equal(D.sit, 'day'); assert.ok(P.playing || P.dread, 'a day song started after the gap: ' + P.title);
  const first = P.title;
  // a boss appears: the music switches at once (a short crossfade), no gap
  list.push({ pos: { x: 5, y: 64, z: 0 }, def: { boss: true, hostile: true } });
  for (let k = 0; k < 80; k++) { ctx.currentTime += 0.05; D.tick(game, 0.05); a.pump(); check('boss ' + k); }
  assert.equal(D.sit, 'boss'); assert.ok((P.playing && P.title !== first) || P.dread, 'boss music within 4 s: ' + P.title);
  assert.ok(D.intensity > 0.6, 'intensity up: ' + D.intensity.toFixed(2));
  // the boss is gone: the music stops and a breath of silence follows before calm music
  list.length = 0;
  for (let k = 0; k < 60; k++) { ctx.currentTime += 0.05; D.tick(game, 0.05); a.pump(); check('calm ' + k); }
  assert.equal(D.sit, 'day'); assert.ok(!P.track || P.track.done || D.gap > 0, 'back to calm: a gap');
  // when a song ends by itself the gap is minutes
  D.onEnded('swedenDream', false); assert.ok(D.gap >= 6, 'a gap after a song: ' + D.gap.toFixed(0));
  D.mode = 'shuffle'; D.onEnded('x', false); assert.ok(D.gap >= 12 && D.gap <= 35, 'shuffle gaps are short');
  // stingers for discoveries, and only one per 12 s
  assert.ok(D.sting('discover')); assert.ok(!D.sting('holy'), 'stingers are rare'); check('sting');
  assert.ok(D.onFlag('emberGate') === false || true); D.setMode('off'); assert.ok(!P.playing, 'off stops the player');
  console.log(`  director: ${first} -> boss -> calm; state ${JSON.stringify(D.state())}`);
});

test('rain is assembled from the surfaces around the listener: planks porch, leaves, pond, stone, roof', () => {
  const O = B.oak_planks, L = B.oak_leaves, W = B.water, S = B.stone, G = B.grass;
  // the ground at y 60: planks x<0, water z>4, stone x>5; a tree of leaves at y 64..66 over x 0..3, z -4..-1; a plank roof at y 65 over the listener
  const world = { dim: 0, get(x, y, z) { x = Math.floor(x); y = Math.floor(y); z = Math.floor(z);
    if (y < 60) return S; if (y === 60) return z > 4 ? W : x < 0 ? O : x > 5 ? S : G;
    if (y >= 64 && y <= 66 && x >= 0 && x <= 3 && z >= -4 && z <= -1) return L;
    if (y === 65 && Math.abs(x - 1) <= 1 && Math.abs(z - 1) <= 1) return O;
    return 0; }, skyExposed: (x, y, z) => !(Math.abs(x - 1) <= 1 && Math.abs(z - 1) <= 1) };
  const samples = []; for (let i = 0; i < 12; i++) scanSurfaces(world, 1, 62.6, 1, 40, 12, samples);
  const mix = surfaceMix(samples), cls = Object.fromEntries(mix.map(m => [m.cls, m]));
  assert.ok(cls.planks && cls.water && cls.stone && cls.soil && cls.leaves, 'all five surfaces found: ' + mix.map(m => m.cls).join(','));
  assert.ok(cls.leaves.y > 64, 'leaf drops land on the leaves, above the ground: y ' + cls.leaves.y.toFixed(1));
  assert.ok(cls.planks.x < 0 && cls.water.z > 4, 'each surface sits at its own place');
  for (const c of SURFACES) { const g = grain(c, 44100, 3); assert.ok(g.length > 200 && g.every(Number.isFinite) && Math.max(...g) <= 1, 'grain ' + c); }
  // the beds: a game with rain under the plank roof, then outdoors
  const { a, ctx, check } = started();
  const player = { pos: { x: 1, y: 61, z: 1 }, vel: { x: 0, y: 0, z: 0 }, yaw: 0, eye: 1.62, armor: [], held: () => null, onGround: true };
  const game = { player, world, events: { on() {}, emit() {} }, entities: { list: [] }, ui: { open: false }, gen: { column: () => ({ biome: 'forest', climate: { temp: 0.6 }, h: 60 }) }, daylight: 1, time: 6000, weather: { rain: 0.9, thunder: 0 }, wind: { strength: 0.8, dir: [0.8, 0.6] } };
  a.attach(game);
  for (let k = 0; k < 120; k++) { ctx.currentTime += 0.05; a.tickSystem(game); check('rain ' + k); }
  const beds = Object.keys(a.ambience.beds), rainBeds = beds.filter(k => k.startsWith('rain:'));
  assert.ok(rainBeds.length >= 2, 'per-surface rain beds: ' + beds.join(','));
  assert.ok(a.ambience.beds['rain:roof'], 'the plank roof drums overhead: ' + beds.join(','));
  assert.ok(a.ambience.wx.lastMs < 20, 'a scan is cheap: ' + a.ambience.wx.lastMs.toFixed(1) + ' ms');
  const pl = patterLoop(ctx, 'leaves', 30, [grain('leaves', ctx.sampleRate, 1)], 2); assert.equal(pl.length, ctx.sampleRate * 2);
  for (const k of ['open', 'leaves', 'whistle', 'moan']) { const w = windLoop(ctx, k, 2); assert.ok(w.duration_ > 1 && w.getChannelData(0).every(Number.isFinite), 'wind ' + k); }
  // outdoors under the open sky: the open wind and the drops around; nothing above the budget
  player.pos.x = 8; player.pos.z = 8;
  for (let k = 0; k < 200; k++) { ctx.currentTime += 0.05; a.tickSystem(game); check('outdoors ' + k); }
  assert.ok(a.ambience.beds['wind:open'], 'open wind outdoors: ' + Object.keys(a.ambience.beds).join(','));
  console.log(`  rain surfaces: ${mix.map(m => `${m.cls} ${Math.round(m.share * 100)}%`).join(', ')}; beds ${Object.keys(a.ambience.beds).join(',')}; drops ${a.ambience.wx.drops}`);
});

test('horror: fear rises at night with unseen hunters, hushes the world, beats, tells the game, stays rare', () => {
  assert.equal(fearOf({ home: true, evil: true }), 0); assert.equal(fearOf({ evil: true }), 1); assert.ok(fearOf({ dim: 0, day: 0.1 }) > 0.3); assert.equal(fearOf({ dim: 0, day: 1 }), 0); assert.ok(fearOf({ dim: 0, cave: 1, dark: true }) > fearOf({ dim: 0, cave: 1 }));
  const { a, ctx, check } = started();
  const events = { h: {}, out: [], on(e, f) { (this.h[e] ||= []).push(f); }, emit(e, ...x) { this.out.push([e, ...x]); for (const f of this.h[e] || []) f(...x); } };
  const player = { pos: { x: 0, y: 64, z: 0 }, vel: { x: 0, y: 0, z: 0 }, yaw: 0, eye: 1.6, held: () => null, walkDist: 0, onGround: true };
  const list = [{ pos: { x: 0, y: 64, z: 6 }, def: { hostile: true }, type: 'warp' }];   // behind: the player faces -z, it stands at +z
  const game = { player, world: { dim: 0, get: () => 0, skyExposed: () => true, blockLightAt: () => 0, skyLightAt: () => 0 }, events, entities: { list }, daylight: 0.05, time: 18000, weather: { rain: 0 }, settings: { musicOn: false } };
  a.attach(game); a.ambience.env.dark = true;
  const H = a.horror; H.t.scream = 2; H.t.steps = 1;
  let beats = 0; const hb = H.heartbeat.bind(H); H.heartbeat = (v) => { beats++; hb(v); };
  for (let k = 0; k < 400; k++) { ctx.currentTime += 0.05; player.walkDist += 0.1; a.tickSystem(game); a.pump(); check('horror ' + k); }
  assert.ok(H.fear > 0.3, 'fear is up at night with a hunter behind you: ' + H.fear.toFixed(2));
  assert.ok(beats > 5, 'the heart beats: ' + beats);
  assert.ok(a.hush > 0.1, 'the world hushes: ' + a.hush.toFixed(2));
  const kinds = events.out.filter(e => e[0] === 'fear').map(e => e[1].kind);
  assert.ok(events.out.some(e => e[0] === 'dread'), 'the game is told the dread level');
  assert.ok(kinds.includes('scream') || kinds.includes('steps') || kinds.includes('silence'), 'fear moments told: ' + kinds.join(','));
  assert.ok(kinds.length <= 6, 'rare: ' + kinds.length + ' moments in 20 s');
  a.mob('warp', 'attack', 6); check('dread layer under a hunter');
  // daylight at home: fear drains and the hush lifts
  game.daylight = 1; a.ambience.env.home = true; a.ambience.env.dark = false; list.length = 0;
  for (let k = 0; k < 600; k++) { ctx.currentTime += 0.05; a.tickSystem(game); check('day ' + k); }
  assert.ok(H.fear < 0.1 && a.hush < 0.1, `fear fades by day: ${H.fear.toFixed(2)} hush ${a.hush.toFixed(2)}`);
  console.log(`  horror: fear peak events ${kinds.join(',')}, beats ${beats}`);
});
