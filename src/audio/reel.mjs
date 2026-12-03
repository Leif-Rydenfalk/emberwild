// Renders a 60 s sample reel of the real sound engine to a WAV (node, no browser; the recorded samples in
// assets/sfx are decoded with ffmpeg): footsteps and block sounds per material, mob voices, UI and items,
// explosions near and far, then the same steps in an open field, a stone cave, a wooden room and a wool room
// so the acoustic reverb can be heard. Music is off (Leif). Prints peak and loudness per section.
// Run: node src/audio/reel.mjs [--town|--world|--water|--callers|--magic [--showcase]] [out.wav]   (default dist/audio-reel.wav, or dist/audio-reel-town.wav with --town:
// walking up to a town from outside, its market at noon, the tavern at night, a raid, then a fallen town)
import { writeFileSync, mkdirSync, readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { OfflineAudioContext, wav } from './offline.js';

const SOLO = (process.argv.find(a => a.startsWith('--solo=')) || '').slice(7) || null;
const SR = 32000, HERE = dirname(fileURLToPath(import.meta.url)), SFX = resolve(HERE, '../../assets/sfx');
globalThis.AudioContext = class extends OfflineAudioContext { constructor() { super({ sampleRate: SR }); } };
const { BY_NAME: B } = await import('../blocks.js');
await import('../gameplay_blocks.js');
const { MOBS } = await import('../entities.js');
for (const m of ['hostile', 'folk', 'raiders', 'realm', 'animals']) await import(`../mobs/${m}.js`);
const { Audio, BUS } = await import('../audio.js');
if (process.argv.includes('--magic')) { const core = await import('../core/core.js'); await core.ready().catch(() => {}); }
const ARC = await import('./arcana.js');   // the Aetherplant synth (catalogue sounds, birds, moods) in node
if (SOLO) for (const k of Object.keys(BUS)) if (k !== SOLO) BUS[k] = 0;   // measure one bus alone
const { SYSTEMS } = await import('../registry.js');
const { materialSound } = await import('./materials.js');

const BLOCKS = process.argv.includes('--blocks');   // --blocks: dig ticks, a break and a place per material, then the doors (audio/materials.js)
const WATER = process.argv.includes('--water'), CALLERS = process.argv.includes('--callers');   // --callers: a sky castle's choir from 450 blocks to arrival (audio/callers.js)
const UI = process.argv.includes('--ui');   // --ui: the interface and moment sounds (audio/moments.js), the title ambience first
const MAGIC = process.argv.includes('--magic');   // --magic: a magic grove (glow lichen, glowcaps, lumen stones, a strong magic field) at dawn, day and night; REEL_TRACE=1 logs every sound start
// --villager: one villager close by in a small hamlet (greetings, trades, talk, hurt, whispers), for Leif 2026-11-30
// "his voice sounds like many villagers stacked together"; --wild: alone far from any town, day to night, the sparse
// wild calls (audio/layers.js wild shots); both seed Math.random so a before and an after hear the same timeline
const VILLAGER = process.argv.includes('--villager'), WILD = process.argv.includes('--wild');
// --space (Leif 2026-11-30..12-01): walking along a canal (the water stays where it is), a storm (rain over the wind), ghosts passing, an evil castle's rooms
const SPACE = process.argv.includes('--space');
if (VILLAGER || WILD || SPACE) { let sd = 0x2f6e2b1; Math.random = () => ((sd = (Math.imul(sd, 1664525) + 1013904223) >>> 0) / 4294967296); }
const TOWN = process.argv.includes('--town'), WORLD = process.argv.includes('--world'), args = process.argv.slice(2).filter(a => !a.startsWith('--'));
const out = resolve(args[0] || resolve(HERE, UI ? '../../dist/audio-reel-ui.wav' : CALLERS ? '../../dist/audio-reel-callers.wav' : TOWN ? '../../dist/audio-reel-town.wav' : WORLD ? '../../dist/audio-reel-world.wav' : MAGIC ? '../../dist/audio-reel-magic.wav' : WATER ? '../../dist/audio-reel-water.wav' : '../../dist/audio-reel.wav'));
const { FOLK_STATE } = await import('../mobs/folk.js');
const { siteCaller } = await import('./callers.js');
const a = new Audio(); a.start();
const ctx = a.ctx;
// the recorded samples, decoded by ffmpeg into the offline context
const man = JSON.parse(readFileSync(resolve(SFX, 'manifest.json')));
for (const [name, e] of Object.entries(man)) a.bank.set(name, e.files.map(f => {
  const raw = execFileSync('ffmpeg', ['-v', 'error', '-i', resolve(SFX, f.f), '-ac', '1', '-ar', String(SR), '-f', 'f32le', '-'], { maxBuffer: 64 << 20 });
  const d = new Float32Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength)), b = ctx.createBuffer(1, d.length, SR);   // an aligned copy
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
const sections = []; let raiding = false;
const section = (name) => sections.push([name, t]);
if (SPACE) { spaceReel(); } else if (VILLAGER) { villagerReel(); } else if (WILD) { wildReel(); } else if (BLOCKS) { blocksReel(); } else if (UI) { uiReel(); } else if (CALLERS) { callersReel(); } else if (TOWN) { townReel(); } else if (WORLD) { worldReel(); } else if (MAGIC) { magicReel(); } else if (WATER) { waterReel(); } else {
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
}
const END = UI || BLOCKS || VILLAGER || WILD || SPACE ? Math.ceil(t + 1) : CALLERS ? 66 : 60;

function uiReel() {
  // the title (its ambience loop), then every interface sound, the big moments one by one, and a goal earned in a fight
  const s = (name, o = {}) => () => a.sfx(name, o);
  section('title ambience'); add(0, () => { game.ui.screen = { titleScreen: true }; }); for (let k = 0; k < 24; k++) add(0.5, () => a.moments.tick(game));
  add(0, () => { game.ui.screen = null; a.moments.tick(game); }); add(1.5, () => {});
  section('hover, click, toggle'); for (let k = 0; k < 4; k++) add(0.22, s('ui_hover')); t += 0.2; for (let k = 0; k < 4; k++) add(0.38, s('ui_click'));
  add(0.45, s('ui_toggle', { on: true })); add(0.6, s('ui_toggle', { on: false }));
  section('slots, open, close'); for (const f of ['ores', 'gems', 'food', 'papers']) { add(0.3, s('slot_pick', { family: f })); add(0.4, s('slot_place', { family: f })); }
  add(0.7, s('ui_open')); add(0.9, s('ui_close'));
  section('pages, book, letter'); for (let k = 0; k < 3; k++) add(0.55, s('page')); t += 0.3; add(2.2, s('book_open')); add(2.6, s('letter'));
  section('toasts'); add(1.3, s('toast')); add(1.8, s('toast'));
  section('level-ups'); add(1.8, s('level', { size: 3 })); add(3.6, s('level', { size: 5 }));
  section('adv task'); add(3.4, s('adv_task'));
  section('adv goal'); add(4.6, s('adv_goal'));
  section('adv challenge'); add(6.2, s('adv_challenge'));
  section('works tier 0, 3'); add(3.6, s('tier', { tier: 0 })); add(4.8, s('tier', { tier: 3 }));
  section('pledge'); add(5.4, s('pledge'));
  section('unpledge'); add(4.2, s('unpledge'));
  section('kingdom'); add(7.4, s('kingdom'));
  section('first warlord omen'); add(7.4, s('omen'));
  section('story chapter'); add(6, s('chapter'));
  section('goal mid-fight'); add(0, () => { a.combat(); a.sfx('adv_goal', {}); });
  for (let k = 0; k < 10; k++) add(0.45, () => { materialSound(a, 'grass', 'step', { speed: 'walk' }); if (k % 3 === 1) { game.entities.list = [{ type: 'mirewalker', def: MOBS.mirewalker, pos: { ...at(2, -3), y: 61 }, h: MOBS.mirewalker.h, hurt: 0, dead: 0 }]; a.mob('mirewalker', 'attack', 3.5); a.combat(); } });
  t += 2;
}
function waterReel() {
  // brook -> river -> lake -> sea shore -> surf -> under water
  let mode = 'brook';
  const W = B.water_flow_2, still = B.water;
  rooms.water = { get: (x, y, z) => { x = Math.floor(x); y = Math.floor(y); z = Math.floor(z); if (y < 57) return B.stone;
    if (mode === 'brook') return (y === 59 || y === 60) && x >= 4 && x <= 5 ? W : y <= 60 ? B.grass : 0;
    if (mode === 'river') return y >= 56 && y <= 60 && x >= 4 && x <= 14 ? W : y <= 60 ? B.grass : 0;
    if (mode === 'lake' || mode === 'shore' || mode === 'surf') return y <= 60 && x >= 3 ? still : y <= 60 ? B.sand : 0;
    return y <= 66 ? still : 0; }, sky: true };
  const col = { brook: { river: false }, river: { river: true }, lake: {}, shore: { ocean: false }, surf: {} };
  game.gen.column = () => ({ biome: mode === 'shore' || mode === 'surf' ? 'beach' : 'river', climate: { temp: 0.6 }, h: 60, river: mode === 'river', ocean: mode === 'shore' || mode === 'surf' });
  const set = (m) => () => { mode = m; room = 'water'; player.pos.y = m === 'under' ? 62 : 61; player.headInWater = m === 'under'; player.inWater = m === 'under'; game.time = 4000; };
  const walk = (n, fam) => { for (let k = 0; k < n; k++) add(0.5, () => materialSound(a, fam, 'step', {})); };
  section('brook'); add(0, set('brook')); walk(20, 'grass');
  section('river'); add(0, set('river')); walk(20, 'grass');
  section('lake'); add(0, set('lake')); walk(18, 'sand');
  section('sea shore'); add(0, set('shore')); for (let k = 0; k < 18; k++) add(0.5, () => { a.ambience.env.coast = 0.5; });
  section('surf'); add(0, set('surf')); for (let k = 0; k < 14; k++) add(0.5, () => { a.ambience.env.coast = 0.9; });
  section('under water'); add(0, set('under')); for (let k = 0; k < 14; k++) add(0.5, () => { if (k % 3 === 0) a.sfx('swim', {}); });
  add(0, () => {}); void col;
}
function worldReel() {
  let biome = 'forest';
  game.gen.column = () => ({ biome, climate: { temp: biome === 'desert' ? 0.95 : 0.6 }, h: 60, ocean: false, river: false });
  const set = (b, time, o = {}) => () => { biome = b; game.time = time; room = o.room || 'open'; player.pos.y = o.y ?? 61; player.vel = o.vel || { x: 0, y: 0, z: 0 }; player.flying = !!o.fly; game.underAmbience = o.site || null; game.weather = o.weather || { rain: 0, thunder: 0 }; world.dim = o.dim || 0; };
  const walk = (n, fam) => { for (let k = 0; k < n; k++) add(0.5, () => materialSound(a, fam, 'step', {})); };
  section('forest dawn'); add(0, set('forest', 23200)); walk(14, 'grass');
  section('forest day, rain'); add(0, set('forest', 4000, { weather: { rain: 1, thunder: 0 } })); walk(12, 'leaves');
  section('swamp night'); add(0, set('swamp', 17000)); walk(12, 'mud');
  section('desert'); add(0, set('desert', 5000)); walk(10, 'sand');
  section('flying fast'); add(0, set('plains', 5000, { y: 110, vel: { x: 1.8, y: 0, z: 0 }, fly: true })); for (let k = 0; k < 16; k++) add(0.5, () => { room = k % 6 < 2 ? 'wood' : 'open'; });
  section('cave, the Hush'); add(0, set('plains', 5000, { room: 'cave', y: 40 })); walk(8, 'stone'); add(0, set('plains', 5000, { room: 'cave', y: 20, site: { kind: 'hush', tag: 'silence', size: 30, depth: 3, lit: false } })); walk(8, 'duskstone');
  section('ember realm'); add(0, set('ember', 5000, { room: 'cave', dim: 1 })); walk(10, 'cinder');
}
function blocksReel() {
  // mining: four light dig ticks while holding, the break, a pause, the place; one material after the other
  const P = at(0.4, -2);
  for (const fam of ['stone', 'cinder', 'gravel', 'dirt', 'grass', 'sand', 'planks', 'wood', 'leaves', 'glass', 'wool', 'snow', 'metal']) {
    section(fam);
    for (let k = 0; k < 4; k++) add(0.26, () => materialSound(a, fam, 'dig', { pos: P, bus: 'player' }));
    add(0.75, () => materialSound(a, fam, 'break', { pos: P, bus: 'player' }));
    add(0.9, () => materialSound(a, fam, 'place', { pos: P, bus: 'player' }));
  }
  section('doors'); for (const open of [1, 0, 1, 0]) add(0.8, () => a.sfx('door', { def: { door: { open } }, pos: at(1) }));
}
function magicReel() {
  // a magic grove: grass with glow lichen, glowcaps and lumen stones scattered round you, a strong magic field
  // (the same grove as before the arcana remake, for a before/after; sections now cross the field's three characters)
  const glow = [B.glow_lichen, B.glowcap, B.lumen_block, B.glowmoss_block].filter(Boolean);
  rooms.grove = { get: (x, y, z) => { x = Math.floor(x); y = Math.floor(y); z = Math.floor(z); if (y < 60) return B.stone; if (y === 60) return B.grass;
    if (y === 61 && ((x * 7 + z * 13) & 7) === 0 && Math.hypot(x, z) > 2) return glow[((x * 3 + z) & 3) % glow.length]; return 0; }, sky: true };
  let biome = 'veilwood';
  game.gen.column = () => ({ biome, climate: { temp: 0.6 }, h: 60, ocean: false, river: false });
  game.ambientFx = { env: { magic: 0.85 } };
  const set = (b, time, fx) => () => { biome = b; game.time = time; room = 'grove'; Object.assign(game.ambientFx.env, fx); };
  const walk = (n) => { for (let k = 0; k < n; k++) add(0.5, () => { player.pos.x += 0.15; }); };
  // the magic soundscape by the field's character (audio/arcana.js); --showcase shortens its hush (25-90 s) to hear more in a minute
  if (process.argv.includes('--showcase')) { ARC.GAP[0] = 3; ARC.GAP[1] = 7; }
  add(0, () => { a.arcanaScape.wait = 1.5; });
  section('grove, eerie dawn'); add(0, set('veilwood', 23200, { magic: 0.85, evil: 0, polarity: 0 })); walk(40);
  section('dark field, night'); add(0, set('veilwood', 17000, { magic: 0.8, evil: 0.6, polarity: -9 })); walk(40);
  section('holy field, day'); add(0, set('gloamwood', 5000, { magic: 0.8, evil: 0, polarity: 9 })); walk(39);
}
function callersReel() {
  // a sky castle at the origin; you stand 450 blocks out, then behind a hill, walk up, arrive, fight, and come back later
  const site = { kind: 'sky_castle', x: 0, z: 0, y: 61, r: 58 };
  rooms.hill = { get: (x, y) => (Math.floor(y) < 60 || (x > 100 && x < 170 && y < 150) ? B.stone : 0), sky: true };
  game.gen.st = { near: () => [site], find: () => null }; game.meta = {};
  const S = a.callerSys, c = siteCaller(site); S.buffer(game, c); while (S.stepJob(1e4));   // the loop ready before the reel starts
  const walk = (x0, x1, dur) => { const n = Math.round(dur / 0.5); for (let k = 0; k < n; k++) add(0.5, () => { player.pos.x = x0 + (x1 - x0) * (k / n); }); };
  section('far whisper, 450'); add(0, () => { room = 'open'; player.pos.x = 450; player.yaw = Math.PI / 2; }); walk(450, 445, 8);
  section('behind a hill, 400'); add(0, () => { room = 'hill'; }); walk(400, 395, 8);
  section('approach 300 -> 70'); add(0, () => { room = 'open'; }); walk(300, 70, 16);
  section('arrival, bloom'); walk(70, 10, 6); walk(10, 0, 10);
  section('combat'); for (let k = 0; k < 6; k++) add(1, () => a.combat());
  section('visited, later'); add(0, () => { S.bloom.set(c.id, a.now() - 100); player.pos.x = 120; }); walk(120, 110, 10);
}
function villagerReel() {
  // a hamlet of six round a bell; one librarian two blocks off (the 101631-490 report: a lone librarian by a lectern)
  const town = { id: 'town:hamlet', bell: [0, 61, 0], r: 20, folk: [], vx: { prosperity: 0.5, econ: { state: 'thriving', pop: 6, prosperity: 0.5, b: [] } } };
  FOLK_STATE.settlements[town.id] = town;
  const rec = { seed: 1583542298, act: { name: 'wander' }, prof: 'librarian', n: { food: 0.8, rest: 0.8, safety: 0.9, company: 0.6 } };
  const e = { type: 'hearthfolk', def: MOBS.hearthfolk || { folk: true }, pos: { x: 2.5, y: 61, z: -2 }, h: 1.7, w: 0.6, attackAnim: 0, folk: rec, age: 0 };
  game.entities.list = [e]; game.time = 5000;
  const idle = (n, gap) => { for (let k = 0; k < n; k++) add(gap, () => { e.attackAnim = k % 2 ? 0 : 4; a.mob('hearthfolk', 'idle', 3); }); };
  section('greetings'); idle(8, 1.4);
  section('trading'); add(0, () => { rec.act.name = 'trade'; }); for (let k = 0; k < 4; k++) add(1.8, () => { game.events.emit('trade', e); if (k === 0) a.mob('villager', 'idle', 1); });
  section('talking, happy'); add(0, () => { rec.act.name = 'socialize'; }); for (let k = 0; k < 24; k++) add(0.5, () => { if (Math.random() < 0.05) a.mob('hearthfolk', 'idle', 3); });
  section('whispers'); for (let k = 0; k < 4; k++) add(1.5, () => game.events.emit('folk', 'whisper', rec, e));
  section('hurt'); add(0, () => { rec.act.name = 'wander'; }); for (let k = 0; k < 4; k++) add(1.3, () => a.mob('hearthfolk', 'hurt', 3));
  section('alone, wandering'); add(0, () => { delete FOLK_STATE.settlements[town.id]; e.pos.x = 4; }); for (let k = 0; k < 24; k++) add(0.5, () => { e.pos.x += 0.05; });
}
function spaceReel() {
  let biome = 'forest';
  game.gen.column = () => ({ biome, climate: { temp: 0.6 }, h: 60, ocean: false, river: false });
  // a canal along x at z = 4 (still water), a stone room for the castle
  rooms.canal = { get: (x, y, z) => { y = Math.floor(y); z = Math.floor(z); return y < 60 ? B.stone : y === 60 ? (z >= 3 && z <= 5 ? B.water : B.grass) : 0; }, sky: true };
  const walk = (n, dx, fam = 'grass') => { for (let k = 0; k < n; k++) add(0.5, () => { player.pos.x += dx; if (k % 2 === 0) materialSound(a, fam, 'step', { vol: 0.4 }); }); };
  section('canal, walking past'); add(0, () => { room = 'canal'; game.time = 5000; player.pos.x = -20; player.pos.z = 0.5; player.yaw = -Math.PI / 2; }); walk(44, 1);
  section('storm on open land'); add(0, () => { room = 'open'; biome = 'plains'; game.weather = { rain: 1, thunder: 0.3 }; game.wind = { strength: 1.1, dir: [1, 0.3] }; }); walk(36, 0.1);
  section('ghosts at night'); add(0, () => { game.weather = { rain: 0, thunder: 0 }; game.wind = { strength: 0.4, dir: [1, 0] }; game.time = 18000; game.daylight = 0.1; biome = 'forest'; });
  for (let k = 0; k < 3; k++) { add(0, () => game.events.emit('creepy', { kind: 'ghost', x: player.pos.x, y: player.pos.y, z: player.pos.z })); add(7, () => {}); }
  section('evil castle room (showcase)'); add(0, () => { room = 'cave'; a.moods.surface = { kind: 'dark_castle', dark: true, y: 61 }; a.moods.stAt = 1e12; });
  for (let k = 0; k < 6; k++) { add(0, () => { a.moods.roomAt = 0; }); add(5, () => {}); }
}
function wildReel() {
  // alone, far from any town or person, from day to deep night; the wild must not be silent (Leif 2026-11-30)
  let biome = 'forest';
  game.gen.column = () => ({ biome, climate: { temp: /taiga/.test(biome) ? 0.2 : 0.6 }, h: 60, ocean: false, river: false });
  const set = (b, time) => () => { biome = b; game.time = time; room = 'open'; game.daylight = time > 13000 && time < 23000 ? 0.1 : 1; };
  const walk = (n, fam) => { for (let k = 0; k < n; k++) add(0.5, () => { player.pos.x += 0.12; if (k % 2 === 0) materialSound(a, fam, 'step', { vol: 0.5 }); }); };
  section('forest, day'); add(0, set('forest', 5000)); walk(60, 'grass');
  section('meadow, dusk'); add(0, set('meadow', 12400)); walk(50, 'grass');
  section('forest, night'); add(0, set('forest', 18000)); walk(60, 'leaves');
  section('taiga, night'); add(0, set('pine_taiga', 19000)); walk(50, 'snow');
}
function townReel() {
  const bld = (role, x, z) => ({ role, box: { x0: x, y0: 60, z0: z, x1: x + 6, y1: 66, z1: z + 6 }, ruined: false });
  const roles = [bld('smithy', 8, -4), bld('market', -6, -6), bld('tavern', 4, 14), bld('windmill', 24, 18), bld('chapel', -22, 2), bld('barn', 30, -12), bld('weaver', 6, -20), bld('guard_tower', -38, 0), bld('well', 2, 2)];
  const town = { id: 'town:reel', bell: [0, 61, 0], r: 48, folk: [], vx: { prosperity: 0.8, econ: { state: 'thriving', pop: 60, prosperity: 0.8, b: roles } } };
  FOLK_STATE.settlements[town.id] = town;
  game.raids = { active: (id) => id === town.id && raiding };
  const walk = (x0, z0, x1, z1, dur) => { const n = Math.round(dur / 0.5); for (let k = 0; k < n; k++) add(0.5, () => { const f = k / n; player.pos.x = x0 + (x1 - x0) * f; player.pos.z = z0 + (z1 - z0) * f; if (k % 1 === 0) materialSound(a, 'grass', 'step', {}); }); };
  section('outside the walls'); add(0, () => { game.time = 5000; player.pos.x = 190; }); walk(190, 0, 70, 0, 11);
  section('in the market, noon'); add(0, () => { game.time = 5800; }); walk(40, 0, -10, -2, 15);
  section('evening, tavern'); add(0, () => { game.time = 14000; player.pos.x = 3; player.pos.z = 10; }); walk(3, 10, 5, 12, 10);
  section('raid'); add(0, () => { raiding = true; game.time = 7000; }); walk(0, 0, -8, 4, 10);
  section('fallen town'); add(0, () => { raiding = false; town.vx.econ.state = 'fallen'; town.vx.econ.pop = 0; for (const b of roles) b.ruined = true; }); walk(0, 0, 10, 6, 13);
}
// ---------------------------------------------------------------- render
if (process.env.REEL_TRACE) {   // every voice start with who started it (the caller two frames up), for finding a sound by its timing
  const who = () => (new Error().stack.split('\n').slice(3, 6).map(l => (l.match(/at (\S+) .*?([\w-]+\.m?js):(\d+)/) || []).slice(1).join('@')).join(' < '));
  if (a.arcanaScape) { const o = a.arcanaScape.play.bind(a.arcanaScape); a.arcanaScape.play = (name, ...x) => { console.log('TRACE', ctx.currentTime.toFixed(2), 'arcana', name, JSON.stringify(game.ambientFx?.env || {})); return o(name, ...x); }; }
  for (const fn of ['voice', 'playCatalog', 'sfx', 'play', 'speakAt']) { const o = a[fn]?.bind(a); if (!o) continue; a[fn] = (...x) => { const r = o(...x); console.log('TRACE', ctx.currentTime.toFixed(2), fn, typeof x[0] === 'string' ? x[0] : '', who()); return r; }; }
}
T.sort((x, y) => x[0] - y[0]);
let ti = 0;
const [L, R] = ctx.render(END, (now) => {
  while (ti < T.length && T[ti][0] <= now) T[ti++][1]();
  sys.tick(game);
  a.flush();
  if (process.env.REEL_DEBUG && Math.abs(now % 3) < 0.05) console.log(now.toFixed(1), Object.entries(a.ambience.beds).filter(([, b]) => b.target > 0.002).map(([k, b]) => k + ':' + b.target.toFixed(3)).join(' '), '| town', [...a.town.beds.keys()].join(' '), '| callers', [...a.callerSys.voices.values()].map(v => v.c.kind + ' g' + (v.g || 0).toFixed(3) + ' lp' + Math.round(v.lp || 0)).join(' '));
});
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, wav(L, R, SR));
const db = x => (20 * Math.log10(Math.max(1e-9, x))).toFixed(1);
sections.push(['end', END]);
console.log(`wrote ${out} (${END} s, ${SR} Hz stereo)${SOLO ? ' solo ' + SOLO : ''}`);
{ let pk = 0, sum = 0; for (let k = 0; k < L.length; k++) { const v = Math.max(Math.abs(L[k]), Math.abs(R[k])); if (v > pk) pk = v; sum += (L[k] * L[k] + R[k] * R[k]) / 2; }
  console.log(`  OVERALL peak ${db(pk)} dBFS  rms ${db(Math.sqrt(sum / L.length))} dBFS`); }
for (let i = 0; i < sections.length - 1; i++) {
  const [name, s0] = sections[i], s1 = sections[i + 1][1], i0 = Math.floor(s0 * SR), i1 = Math.min(L.length, Math.floor(s1 * SR));
  let pk = 0, sum = 0;
  for (let k = i0; k < i1; k++) { const v = Math.max(Math.abs(L[k]), Math.abs(R[k])); if (v > pk) pk = v; sum += (L[k] * L[k] + R[k] * R[k]) / 2; }
  console.log(`  ${s0.toFixed(1).padStart(5)}-${s1.toFixed(1).padEnd(5)} ${name.padEnd(18)} peak ${db(pk).padStart(6)} dBFS  rms ${db(Math.sqrt(sum / Math.max(1, i1 - i0))).padStart(6)} dBFS`);
}
console.log(`  nodes made ${a.made}, peak live ${a.peak} (budget 63), dropped voices ${a.drops}; reverb now: ${JSON.stringify(a.acoustic && { decay: +a.acoustic.decay.toFixed(2), wet: +a.acoustic.wet.toFixed(2), damp: Math.round(a.acoustic.damp) })}`);
