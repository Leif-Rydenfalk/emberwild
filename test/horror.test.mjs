// The horror layer (src/audio/horror.js): fear at night and in evil places, the hush, the heartbeat, the rare moments
// told to the game, the dread power's hooks. Run: node test/run.mjs test/horror.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import '../src/gameplay_blocks.js';
import '../src/entities.js';
import '../src/mobs/hostile.js';
import '../src/mobs/folk.js';
import '../src/mobs/realm.js';
import '../src/mobs/animals.js';
import { Audio, BUDGET } from '../src/audio.js';
import { fearOf } from '../src/audio/horror.js';
import './fakeaudio.mjs';

function started() {
  const a = new Audio(); a.start();
  const ctx = a.ctx;
  const check = (what) => { assert.ok(a.liveNodes() <= BUDGET, `${what}: ${a.liveNodes()} live nodes`); assert.equal(ctx.created, a.made, `${what}: every node is accounted`); };
  return { a, ctx, check };
}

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
  for (let k = 0; k < 160; k++) { ctx.currentTime += 0.075; player.walkDist += 0.15; a.tickSystem(game); a.pump(); check('horror ' + k); }
  assert.ok(H.fear > 0.3, 'fear is up at night with a hunter behind you: ' + H.fear.toFixed(2));
  assert.ok(beats > 5, 'the heart beats: ' + beats);
  assert.ok(a.hush > 0.1, 'the world hushes: ' + a.hush.toFixed(2));
  const kinds = events.out.filter(e => e[0] === 'fear').map(e => e[1].kind);
  assert.ok(events.out.some(e => e[0] === 'dread'), 'the game is told the dread level');
  assert.ok(kinds.includes('scream') || kinds.includes('steps') || kinds.includes('silence'), 'fear moments told: ' + kinds.join(','));
  assert.ok(kinds.length <= 6, 'rare: ' + kinds.length + ' moments in 12 s');
  a.mob('warp', 'attack', 6); check('dread layer under a hunter'); ctx.currentTime += 2; a.prune(ctx.currentTime);
  assert.ok(a.fear('heart', 0.7) && a.fear('breath', 0.4), 'the dread power plays its heart and breath here (audio.fear)'); check('fear');
  events.emit('creepy', { kind: 'whisper', x: 1, y: 64, z: 3, dread: 0.5 }); check('creepy whisper'); assert.ok(events.out.some(e => e[0] === 'fear' && e[1].kind === 'whisper'), 'a creepy whisper is a fear moment too');
  // daylight at home: fear drains and the hush lifts
  game.daylight = 1; a.ambience.env.home = true; a.ambience.env.dark = false; list.length = 0;
  for (let k = 0; k < 260; k++) { ctx.currentTime += 0.1; a.tickSystem(game); check('day ' + k); }   // 13 s of day: fear lingers (a 13 s time constant), then it is gone
  assert.ok(H.fear < 0.16 && a.hush < 0.16, `fear fades by day: ${H.fear.toFixed(2)} hush ${a.hush.toFixed(2)}`);
  console.log(`  horror: fear peak events ${kinds.join(',')}, beats ${beats}`);
});
