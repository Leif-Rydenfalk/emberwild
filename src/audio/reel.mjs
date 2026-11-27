// Renders a 60 s sample reel of the real sound engine to a WAV (node, no browser; the recorded samples in
// assets/sfx are decoded with ffmpeg): footsteps and block sounds per material, mob voices, UI and items,
// explosions near and far, then the same steps in an open field, a stone cave, a wooden room and a wool room
// so the acoustic reverb can be heard. Music is off (Leif). Prints peak and loudness per section.
// Run: node src/audio/reel.mjs [out.wav]   (default dist/audio-reel.wav)
import { writeFileSync, mkdirSync, readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { OfflineAudioContext, wav } from './offline.js';

const SR = 32000, HERE = dirname(fileURLToPath(import.meta.url)), SFX = resolve(HERE, '../../assets/sfx');
globalThis.AudioContext = class extends OfflineAudioContext { constructor() { super({ sampleRate: SR }); } };
const { BY_NAME: B } = await import('../blocks.js');
await import('../gameplay_blocks.js');
const { MOBS } = await import('../entities.js');
for (const m of ['hostile', 'folk', 'raiders', 'realm', 'animals']) await import(`../mobs/${m}.js`);
const { Audio } = await import('../audio.js');
const { SYSTEMS } = await import('../registry.js');
const { materialSound } = await import('./materials.js');

const out = resolve(process.argv[2] || resolve(HERE, '../../dist/audio-reel.wav'));
const a = new Audio(); a.start();
const ctx = a.ctx;
// the recorded samples, decoded by ffmpeg into the offline context
const man = JSON.parse(readFileSync(resolve(SFX, 'manifest.json')));
for (const [name, e] of Object.entries(man)) a.bank.set(name, e.files.map(f => {
  const raw = execFileSync('ffmpeg', ['-v', 'error', '-i', resolve(SFX, f.f), '-ac', '1', '-ar', String(SR), '-f', 'f32le', '-'], { maxBuffer: 64 << 20 });
  const d = new Float32Array(raw.buffer, raw.byteOffset, raw.byteLength / 4), b = ctx.createBuffer(1, d.length, SR);
  b.getChannelData(0).set(d); return b;
}));

// worlds: an open forest edge with a stream, then rooms for the reverb
const rooms = {
  open: { get: (x, y, z) => { y = Math.floor(y); return y < 60 ? B.stone : y === 60 ? (Math.floor(x) === 9 ? B.water_flow_2 : B.grass) : 0; }, sky: true },
  cave: { solid: B.stone, w: 12, h: 14 }, wood: { solid: B.oak_planks, w: 3, h: 4 }, wool: { solid: B.white_wool, w: 3, h: 4 },
};
let room = 'open';
const world = {
  dim: 0,
  get(x, y, z) { const r = rooms[room]; if (r.get) return r.get(x, y, z); x = Math.floor(x); y = Math.floor(y); z = Math.floor(z);
    return (x <= -r.w || x >= r.w || y <= 60 || y >= 60 + r.h || z <= -r.w || z >= r.w) ? r.solid : 0; },
  skyExposed: (x, y) => !!rooms[room].sky && y > 60,
};
const events = { h: {}, on(e, f) { (this.h[e] ||= []).push(f); }, emit(e, ...x) { for (const f of this.h[e] || []) f(...x); } };
const player = { pos: { x: 0.5, y: 61, z: 0.5 }, vel: { x: 0, y: 0, z: 0 }, yaw: 0, pitch: 0, eye: 1.62, armor: [null, null, null, null], held: () => null, walkDist: 0, onGround: true, level: 4 };
const game = { player, world, events, entities: { list: [] }, ui: { open: false }, gen: { column: () => ({ biome: 'forest', climate: { temp: 0.6 }, h: 60, ocean: false, river: true }) }, daylight: 1, time: 2000, weather: { rain: 0, thunder: 0 } };
game.audio = a; a.attach(game); a.updateListener(game);
const sys = SYSTEMS.find(s => s.name === 'audio');
const at = (dx, dz = -3) => ({ x: player.pos.x + dx, y: 62.5, z: player.pos.z + dz });

// ---------------------------------------------------------------- the timeline
const T = []; let t = 0.5;
const add = (dt, fn) => { T.push([t, fn]); t += dt; };
const sections = [];
const section = (name) => sections.push([name, t]);
section('footsteps');
for (const fam of ['grass', 'stone', 'planks', 'gravel', 'sand', 'snow', 'leaves', 'wool']) { for (let k = 0; k < 3; k++) add(0.4, () => materialSound(a, fam, 'step', { speed: 'walk' })); t += 0.25; }
for (let k = 0; k < 4; k++) add(0.3, () => materialSound(a, 'grass', 'step', { speed: 'sprint' }));
for (let k = 0; k < 2; k++) add(0.6, () => materialSound(a, 'stone', 'step', { speed: 'sneak' }));
section('dig, break, place');
for (const fam of ['stone', 'planks', 'dirt']) { for (let k = 0; k < 3; k++) add(0.24, () => materialSound(a, fam, 'dig', { pos: at(0.3, -2) })); add(0.45, () => materialSound(a, fam, 'break', { pos: at(0.3, -2) })); add(0.5, () => materialSound(a, fam, 'place', { pos: at(-0.4, -2) })); }
add(0.6, () => materialSound(a, 'glass', 'break', { pos: at(0.5, -2) }));
add(0.8, () => materialSound(a, 'grass', 'land', { height: 6 }));
section('mob voices');
const mobs = [['woolback', 'idle'], ['woolback', 'hurt'], ['lowhorn', 'idle'], ['cluckling', 'idle'], ['greymaw', 'idle'], ['hearthfolk', 'idle'], ['mirewalker', 'idle'], ['bone_archer', 'idle'], ['crawler', 'idle']];
mobs.forEach(([type, kind], i) => add(1.1, () => { game.entities.list = [{ type, def: MOBS[type], pos: { ...at(i % 2 ? 3 : -3, -3), y: 61 }, h: MOBS[type].h, hurt: kind === 'hurt' ? 10 : 0, dead: 0 }]; a.mob(type, kind, 4.2); }));
section('ui and items');
for (const [name, o, dt] of [['click', {}, 0.4], ['xp', { size: 12 }, 0.5], ['level', { size: 5 }, 0.9], ['equip', { material: 'iron' }, 0.6],
  ['door', { def: { door: { open: 1 } }, pos: at(1) }, 0.9], ['door', { def: { door: { open: 0 } }, pos: at(1) }, 0.7], ['chest', { pos: at(-1), def: { name: 'chest' } }, 0.8],
  ['splash', { size: 1 }, 1], ['hit', { pos: at(1, -2) }, 0.5], ['arrowhit', { pos: at(2, -8) }, 0.5], ['anvil', {}, 1], ['bell', { pos: at(6, -10) }, 1.6],
  ['explode', { pos: at(2, -6), dist: 6.3, size: 3 }, 2.6], ['explode', { pos: at(-20, -35), dist: 40, size: 3 }, 2.6]])
  add(dt, () => a.sfx(name, o));
for (const r of ['open', 'cave', 'wood', 'wool']) {
  section('room: ' + r);
  add(0.7, () => { room = r; game.time = 2000; });             // the probe settles within half a second
  for (let k = 0; k < 3; k++) add(0.45, () => materialSound(a, r === 'wood' ? 'planks' : r === 'wool' ? 'wool' : r === 'cave' ? 'stone' : 'grass', 'step', {}));
  add(0.5, () => materialSound(a, 'stone', 'break', { pos: at(0.5, -2) }));
  add(0.9, () => a.sfx('hit', { pos: at(1, -2) }));
}
const END = 60;

// ---------------------------------------------------------------- render
T.sort((x, y) => x[0] - y[0]);
let ti = 0;
const [L, R] = ctx.render(END, (now) => {
  while (ti < T.length && T[ti][0] <= now) T[ti++][1]();
  sys.tick(game);
  a.flush();
});
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, wav(L, R, SR));
const db = x => (20 * Math.log10(Math.max(1e-9, x))).toFixed(1);
sections.push(['end', END]);
console.log(`wrote ${out} (${END} s, ${SR} Hz stereo)`);
for (let i = 0; i < sections.length - 1; i++) {
  const [name, s0] = sections[i], s1 = sections[i + 1][1], i0 = Math.floor(s0 * SR), i1 = Math.min(L.length, Math.floor(s1 * SR));
  let pk = 0, sum = 0;
  for (let k = i0; k < i1; k++) { const v = Math.max(Math.abs(L[k]), Math.abs(R[k])); if (v > pk) pk = v; sum += (L[k] * L[k] + R[k] * R[k]) / 2; }
  console.log(`  ${s0.toFixed(1).padStart(5)}-${s1.toFixed(1).padEnd(5)} ${name.padEnd(18)} peak ${db(pk).padStart(6)} dBFS  rms ${db(Math.sqrt(sum / Math.max(1, i1 - i0))).padStart(6)} dBFS`);
}
console.log(`  nodes made ${a.made}, peak live ${a.peak} (budget 63), dropped voices ${a.drops}; reverb now: ${JSON.stringify(a.acoustic && { decay: +a.acoustic.decay.toFixed(2), wet: +a.acoustic.wet.toFixed(2), damp: Math.round(a.acoustic.damp) })}`);
