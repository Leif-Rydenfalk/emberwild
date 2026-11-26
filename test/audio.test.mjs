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
import { ARCHETYPES, MOB_VOICES, voiceOf } from '../src/audio/voices.js';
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
  createBuffer(ch, n) { const d = Array.from({ length: ch }, () => new Float32Array(n)); return { length: n, getChannelData: (c) => d[c] }; }
  createGain() { const n = new Node(this); n.gain = new Param(1); return n; }
  createBiquadFilter() { const n = new Node(this); n.type = 'lowpass'; n.frequency = new Param(350); n.Q = new Param(1); n.gain = new Param(0); return n; }
  createOscillator() { const n = new Src(this); n.type = 'sine'; n.frequency = new Param(440); n.detune = new Param(0); return n; }
  createBufferSource() { const n = new Src(this); n.buffer = null; n.loop = false; n.playbackRate = new Param(1); return n; }
  createPanner() { const n = new Node(this); for (const k of ['positionX', 'positionY', 'positionZ']) n[k] = new Param(); return n; }
  createDynamicsCompressor() { const n = new Node(this); for (const k of ['threshold', 'knee', 'ratio', 'attack', 'release']) n[k] = new Param(); return n; }
  createConvolver() { return new Node(this); }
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
