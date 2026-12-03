// HeadlessGame: the authoritative simulation. It borrows every gameplay method of the browser Game
// (src/main.js, loaded through hooks.js) - breaking, placing, using items, block entities, random and
// scheduled ticks, falling blocks, portals, beacons, commands - and runs them for many players:
//   - one HeadlessWorld + one Entities per realm;
//   - per-player context (player, camera pose, mouse buttons, mining/eating/bow state) is swapped
//     into the game object while that player acts, so the single-player code works unchanged;
//   - clients send their inputs (pose, buttons, clicks); the server replays them through the same
//     methods the client ran locally (prediction), and its results are the truth;
//   - mobs, drops and projectiles are split by nearest player and each share ticks with that player
//     as `game.player` (targeting, despawn distance, pickups, spawning caps all work per player).
import './hooks.js';
import * as THREE from '../../vendor/three.module.js';
import { BLOCKS, ITEMS, BY_NAME as B } from '../../src/blocks.js';
import { WorldGen, GEN_VERSION } from '../../src/worldgen.js';
import { SITE_RULES } from '../../src/siterules.js';
import { seedFromString } from '../../src/noise.js';
import { Player } from '../../src/player.js';
import { Entities, MOBS } from '../../src/entities.js';
import { SYSTEMS, BE_TYPES, BE_TICK } from '../../src/registry.js';
import { PICKUP_HOOKS } from '../../src/xporbs.js';
import { mendWithXp } from '../../src/enchant.js';
import { boxFree } from '../../src/physics.js';
import { HeadlessWorld } from './world.js';
import { nullSink } from './stubs.js';
import { ModHost, dataImporter } from '../../src/mods.js';
import { readFileSync } from 'node:fs';
import { ROOT } from './hooks.js';

const { Game } = await import('../../src/main.js');

// Mobs on the server never render: their models are bare transforms (painting skins and building rigs
// was ~a third of the entity time in the load test). Any part a behaviour asks for is an empty Object3D.
// (also iterable and empty, for code that loops over wings, tails or fins)
const part = () => Object.assign(new THREE.Object3D(), { length: 0, forEach() {}, map: () => [], filter: () => [], some: () => false, every: () => true, [Symbol.iterator]: function* () {} });
const liteModel = () => { const root = new THREE.Object3D(); return new Proxy({ root, legs: [], arms: [], parts: [] }, { get: (t, k) => (k in t ? t[k] : typeof k === 'string' && k !== 'then' ? (t[k] = part()) : undefined) }); };
if (!Entities.prototype._ewLite) {
  const spawn = Entities.prototype.spawn;
  Entities.prototype.spawn = function (type, ...a) {
    const def = MOBS[type]; if (!def || !this.game?.headless) return spawn.call(this, type, ...a);
    const m = def.model; def.model = liteModel;
    try { return spawn.call(this, type, ...a); } finally { def.model = m; }
  };
  Entities.prototype._ewLite = true;
}

class Events {
  constructor() { this.h = {}; }
  on(e, f) { (this.h[e] ||= []).push(f); }
  emit(e, ...a) { for (const f of this.h[e] || []) try { f(...a); } catch (err) { console.error(err); } }
}

// what is swapped in while one player acts
const CTX = ['player', 'camera', 'mouse', 'mining', 'useCd', 'swing', 'eating', 'bowPull', 'lootBonus', 'arrival', '_hitWall', 'keys'];
// systems that tick once per tick for the whole server (not once per player)
export const GLOBAL_SYSTEMS = new Set(['weather', 'wp7.rules', 'wp7.decor', 'kitchen', 'alchemy']);
// a system ticks per player when it says so (s.perPlayer) or its tick reads game.player
// (a system that walks the players itself - game.sessions, playersOf - is multiplayer-aware: once per tick;
// running it per player made it O(players^2): the aura system was 13% of the server at 40 players)
export const perPlayer = (s) => s.perPlayer ?? (!GLOBAL_SYSTEMS.has(s.name) && !/\.sessions\b|playersOf|forEachPlayer|allPlayers/.test(String(s.tick)) && /\.player\b/.test(String(s.tick)));
const fluidOf = d => d?.fluid || (d?.liquid ? d.name : null);
const DEATH = { fall: 'hit the ground too hard', lava: 'tried to swim in lava', drown: 'drowned', starve: 'starved', explosion: 'was blown up', void: 'fell out of the world', cactus: 'was pricked to death', arrow: 'was shot', magic: 'was struck by void magic', burn: 'burned' };
// Anti-cheat bounds for reported movement (blocks per tick); generous, latency is absorbed by `slack`
export const MOVE_LIMITS = { walk: 0.75, fly: 1.25, up: 0.62, slack: 1.2, knockTicks: 20 };
// systems that only spawn: run in the crowd-aware spawn pass (tickEntitiesSplit)
export const SPAWN_SYSTEMS = new Set(['spawns']);
const noSpawn = () => 0;
export const BE_UI = (ui) => ui === 'chest' || ui === 'kiln' || ui === 'beacon' || !!BE_TYPES[ui];

function serverUI(game) {
  const base = {
    open: false, screen: null, chatOpen: false, debugOn: false, lastStats: null, hud: { style: {} },
    chat(msg, cls) { game.sessionOf(game.player)?.send({ t: 'chat', text: String(msg), cls: cls || '' }); },
    toast(msg) { game.sessionOf(game.player)?.send({ t: 'toast', text: String(msg) }); },
    hurtFlash() { const s = game.sessionOf(game.player); if (s) { const v = s.player.vel; s.send({ t: 'hurt', vel: [v.x, v.y, v.z] }); s.knock = MOVE_LIMITS.knockTicks; } },
  };
  return new Proxy(base, { get: (t, k) => (k in t ? t[k] : () => undefined), set: (t, k, v) => { t[k] = v; return true; } });
}

export class HeadlessGame {
  constructor({ meta = null, modified = new Map(), log = () => {} } = {}) {
    this.headless = true; this.THREE = THREE; this.version = 'server'; this.log = log;
    this.events = new Events();
    this.settings = { rd: 6, sens: 1, fov: 70, vol: 0, music: 0, bob: false };
    this.scene = new THREE.Scene();
    for (const k of ['audio', 'particles', 'sky', 'lod', 'post', 'renderer', 'composer', 'adv', 'perf', 'hand', 'sel', 'crack']) this[k] = nullSink();
    this.ui = serverUI(this);
    // the same mods as the clients (mods/index.json on disk; EW_MP_MODS_ON switches on listed-but-off ones): blocks get the
    // same ids, recipes, mobs, systems, commands and worldgen run here; start() awaits mods.poll() (server.js)
    const modDir = ROOT + '/mods/';
    this.mods = new ModHost(this, { headless: true, importer: dataImporter, log: (m) => log(m), enable: (process.env.EW_MP_MODS_ON || '').split(',').filter(Boolean),
      source: { index: async () => JSON.parse(readFileSync(modDir + 'index.json', 'utf8')), read: async (f) => readFileSync(modDir + f, 'utf8'), asset: async (b, p) => new Uint8Array(readFileSync(modDir + b + p)) } });
    this.modBlocks = new Map();
    this.meta = meta || { name: 'world', seed: '42', mode: 'survival', created: Date.now() };
    this.seed = seedFromString(String(this.meta.seed));
    SITE_RULES.v = this.meta.siteRules || 0;   // R112: worlds from before keep their villages (guests get the same value)
    this.gen = new WorldGen(this.seed);
    this.time = this.meta.time ?? 1000; this.ticks = this.meta.ticks ?? 0; this.daylight = 1;
    this.blockEntities = new Map(Object.entries(this.meta.be || {}));
    this.enchantSeed = this.meta.enchantSeed ?? (this.seed & 0xffff);
    this.dawnRestored = !!this.meta.dawnRestored; this.flags = this.meta.flags || {};
    this.modified = modified; this.dirtySecs = new Set();
    this.worlds = [0, 1, 2].map(d => new HeadlessWorld(this, d, modified));
    this.dims = [0, 1, 2].map(() => ({ sched: [], fallQueue: [] }));
    this.ents = [0, 1, 2].map(() => new Entities(this));
    this.world = this.worlds[0]; this.entities = this.ents[0]; this.sched = this.dims[0].sched; this.fallQueue = this.dims[0].fallQueue;
    this.systems = SYSTEMS;
    this.sessions = new Set();
    this.beLocks = new Map();        // block entity key -> session id holding its screen open
    this.camera = new THREE.PerspectiveCamera(70, 1, 0.05, 1000);
    this.keys = {}; this.mouse = { left: false, right: false };
    this.mining = null; this.useCd = 0; this.swing = 0; this.eating = 0; this.bowPull = 0;
    this.worldSpawn = this.meta.worldSpawn || this.gen.spawnPoint(0);
    this.meta.genVersion = GEN_VERSION; this.meta.worldSpawn = this.worldSpawn;
    this.parked = new Player(this); this.parked.pos.set(...this.worldSpawn); this.parked.mode = 'spectator';
    this.player = this.parked;
    this.playing = true;
    for (const w of this.worlds) w.blockListeners.push((x, y, z, old, b) => this.inDim(w.dim, () => this.onBlockChanged(x, y, z, old, b)));
    this.events.on('kill', (e) => { if (e.def.boss) this.onBossDead(e); });
    this.events.on('eat', (id) => this.player.tried?.eat.add(id));
    this.events.on('craft', (id) => { if (this.player.known && !this.player.known.has(id)) this.player.known.add(id); });
    if (!PICKUP_HOOKS.some(f => f._ewServer)) {
      const mend = (g, v) => { const p = g.player, worn = [p.held(), p.offhand?.[0], ...p.armor].filter(st => st?.ench?.rekindle && st.dmg); return worn.length ? mendWithXp(worn[(Math.random() * worn.length) | 0], v) : v; };
      mend._ewServer = true; PICKUP_HOOKS.push(mend);
    }
    for (const [d, list] of Object.entries(this.meta.schedByDim || {})) this.inDim(+d, () => { for (const [dl, x, y, z, k] of list) this.schedule(x, y, z, dl, k); });
    for (const s of this.systems) if (s.load) try { s.load(this.meta.systems?.[s.name]); } catch (e) { console.error(e); }
    this.perPlayerSystems = this.systems.filter(s => s.tick && perPlayer(s));
    this.globalSystems = this.systems.filter(s => s.tick && !perPlayer(s));
    this.genSinceTrim = 0;
    this.timing = { tick: 0, gen: 0, entities: 0, world: 0, players: 0, n: 0 };
  }
  get locked() { return true; }

  // ---------- browser-only parts of Game, inert here ----------
  boot() {} lock() {} applySettings() {} resize() {} render() {} frame() {} watchVersion() {} buildSelection() {} updateSelection() {} updateHand() {}
  showTitle() {} snapshot() {} saveSettings() {} stepSound() {} rebuildAtlas() {} rebuildAtlasSoon() {}
  itemMesh() { return new THREE.Object3D(); }
  input() { return { forward: 0, strafe: 0, jump: false, sneak: !!this.player.sneak, sprint: false }; }

  // Dropped items of one kind lying within a block of each other become one stack (the load test's
  // miners left thousands of single-item drops, each one running item physics every tick).
  mergeDrops() {
    const E = this.entities; if (E.drops.length < 32) return 0;
    const cells = new Map(), gone = new Set();
    for (const d of E.drops) {
      if (d.extra || d.age < 20) continue;
      const k = d.id + ':' + Math.floor(d.pos.x) + ',' + Math.floor(d.pos.y) + ',' + Math.floor(d.pos.z), o = cells.get(k);
      if (!o) { cells.set(k, d); continue; }
      const max = ITEMS[d.id]?.maxStack || 64;
      if (o.n + d.n > max) { cells.set(k, d); continue; }
      o.n += d.n; o.age = Math.min(o.age, d.age); gone.add(d); E.group.remove(d.mesh);
    }
    if (gone.size) E.drops = E.drops.filter(d => !gone.has(d));
    this.merged = (this.merged || 0) + gone.size;
    // load shedding: past the cap the oldest drops despawn early
    const cap = this.shed?.maxDrops ?? 1500;
    if (E.drops.length > cap) { E.drops.sort((a, b) => a.age - b.age); for (const d of E.drops.splice(cap)) E.group.remove(d.mesh); this.shedDrops = (this.shedDrops || 0) + 1; }
    return gone.size;
  }

  // WorldGen caches derived data per column and per cell (about 1 MB per far-apart column measured in
  // the load test) and never forgets it; a server walking over a vast world drops the big ones now and
  // then. Everything in them is deterministic and is rebuilt on demand.
  trimGen() {
    this.genSinceTrim = 0;
    const g = this.gen, before = process.memoryUsage().heapUsed;
    if (before < (this.shed?.trimHeapMB ?? 512) * 1e6) return;   // main-thread caches feed structure/settlement lookups: clearing them early costs multi-second ticks
    let n = 0;
    for (const k of Object.keys(g)) { const v = g[k]; if (v instanceof Map && v.size > 512 && k !== '_cvProvided') { n += v.size; v.clear(); } }
    if (Array.isArray(g.cache)) g.cache.fill(undefined);
    this.trims = (this.trims || 0) + 1; this.trimmed = (this.trimmed || 0) + n;
  }

  // ---------- context ----------
  sessionOf(p) { return p?._session || null; }
  enterDim(d) {
    const D = this.dims[this.world.dim]; D.fallQueue = this.fallQueue; D.sched = this.sched;
    this.world = this.worlds[d]; this.entities = this.ents[d]; this.sched = this.dims[d].sched; this.fallQueue = this.dims[d].fallQueue;
  }
  inDim(d, fn) {
    if (this.world.dim === d) return fn();
    const was = this.world.dim; this.enterDim(d);
    try { return fn(); } finally { this.enterDim(was); }
  }
  withSession(s, fn) {
    const saved = CTX.map(k => this[k]);
    CTX.forEach(k => { this[k] = s.ctx[k]; });
    this.cur = s;
    try { return this.inDim(s.dim, fn); }
    finally { CTX.forEach(k => { s.ctx[k] = this[k]; }); CTX.forEach((k, i) => { this[k] = saved[i]; }); this.cur = null; }
  }
  poseCamera(p) {
    const cam = this.camera;
    cam.position.set(p.pos.x, p.pos.y + p.eye, p.pos.z);
    cam.rotation.set(p.pitch, p.yaw, 0, 'YXZ');
    cam.updateMatrixWorld();
  }
  daylightFor(dim) {
    if (dim === 1) return 0;
    if (dim === 2) return 1;
    const a = (this.time / 24000) * Math.PI * 2, l = Math.hypot(Math.cos(a), Math.sin(a), 0.25), sy = Math.sin(a) / l;
    const t = Math.max(0, Math.min(1, (sy + 0.18) / 0.43)), day = t * t * (3 - 2 * t);
    const rain = this.weather?.rain || 0, thunder = this.weather?.thunder || 0;
    return (0.12 + day * 0.88) * (1 - (rain * 0.5 + thunder * 0.3) * 0.55);
  }

  // ---------- players ----------
  // s: { id, name, dim, send(obj), ... } from the server; `saved` = Player.serialize() + dim
  addSession(s, saved) {
    const p = new Player(this);
    p._session = s;
    if (saved) { p.load(saved); s.dim = saved.dim ?? 0; }
    else { p.pos.set(...this.worldSpawn); p.prev.copy(p.pos); p.yaw = Math.PI; p.mode = this.meta.mode || 'survival'; s.dim = 0; }
    p.frozen = true; p.dead = !!saved?.dead && p.health <= 0;
    if (p.dead) { p.dead = false; p.health = 20; }
    s.player = p;
    s.ctx = { player: p, camera: new THREE.PerspectiveCamera(70, 1, 0.05, 1000), mouse: { left: false, right: false }, mining: null, useCd: 0, swing: 0, eating: 0, bowPull: 0, lootBonus: 0, arrival: null, _hitWall: false, keys: {} };
    s.queue = []; s.lastMoveTick = this.ticks; s.knock = 0; s.uiOpen = false; s.ui = null; s.violations = 0; s.preds = [];
    this.sessions.add(s);
    return p;
  }
  removeSession(s) {
    this.sessions.delete(s);
    for (const [k, id] of this.beLocks) if (id === s.id) this.beLocks.delete(k);
    // a stack still on the UI cursor goes back into the inventory
    if (s.cursor) { const { id, n, ...extra } = s.cursor; s.player.give(id, n, Object.keys(extra).length ? extra : null); s.cursor = null; }
  }
  saveSession(s) { return Object.assign(s.player.serialize(), { dim: s.dim, health: s.player.health, dead: s.player.dead }); }
  moveToDim(s, d) {
    if (s.dim === d) return;
    s.dim = d;
    if (this.cur === s) this.enterDim(d);
  }
  sessionsIn(d) { const out = []; for (const s of this.sessions) if (s.dim === d) out.push(s); return out; }

  // ---------- movement authority ----------
  // m = decodeMove(); returns true when accepted, else the server position wins (client is told)
  applyMove(s, m) {
    const p = s.player, w = this.world;
    p.yaw = m.yaw; p.pitch = m.pitch; p.sel = Math.max(0, Math.min(8, m.sel | 0));
    const left = !!(m.flags & 16), right = !!(m.flags & 32);
    if (this.mouse.left && !left) this.mining = null;
    if (this.mouse.right && !right) { this.eating = 0; this.bowPull = 0; }
    this.mouse.left = left && !s.uiOpen; this.mouse.right = right && !s.uiOpen;
    if (p.dead || p.frozen || s.awaitTeleport) return false;
    const dt = Math.max(1, Math.min(20, this.ticks - s.lastMoveTick)); s.lastMoveTick = this.ticks;
    const creative = p.mode === 'creative' || p.mode === 'spectator', flying = !!(m.flags & 8) && creative;
    const dx = m.x - p.pos.x, dy = m.y - p.pos.y, dz = m.z - p.pos.z, h = Math.hypot(dx, dz);
    const L = MOVE_LIMITS, kb = s.knock > 0 ? 1.5 : 0;
    const maxH = (flying ? L.fly * (m.flags & 4 ? 2 : 1) : L.walk * p.fx.speedMul()) * dt + L.slack + kb;
    const maxUp = (flying ? L.fly : L.up + (p.fx.jumpAdd?.() || 0)) * dt + L.slack + kb;
    let why = null;
    const loadedOnly = { get: (x, y, z) => Math.max(0, w.get(x, y, z)) };   // unloaded cells do not block here
    if (h > maxH) why = 'speed ' + h.toFixed(2) + '>' + maxH.toFixed(2);
    else if (dy > maxUp) why = 'rise ' + dy.toFixed(2);
    else if (p.mode !== 'spectator' && w.loadedAt(m.x, m.z, m.y) && w.loadedAt(m.x, m.z, m.y + 1.8)) {
      const e = 0.08, free = (x, y, z) => boxFree(loadedOnly, x - 0.3 + e, y + e, z - 0.3 + e, x + 0.3 - e, y + 1.75, z + 0.3 - e);
      // walking into blocks is refused; a player already wedged in (spawned in leaves, a block placed on them) may move out
      if (!free(m.x, m.y, m.z) && free(p.pos.x, p.pos.y, p.pos.z)) why = 'inside blocks';
    }
    if (why) { s.violations++; s.lastViolation = why; if (s.violations <= 3 || s.violations % 500 === 0) this.log(`[mp] move refused for ${s.name}: ${why} at ${m.x.toFixed(2)},${m.y.toFixed(2)},${m.z.toFixed(2)} (server ${p.pos.x.toFixed(2)},${p.pos.y.toFixed(2)},${p.pos.z.toFixed(2)})`); this.correct(s); return false; }
    const y0 = p.pos.y;
    // load shedding for travellers: someone moving fast (> 4 blocks/s for a few seconds) gets terrain for
    // collision only (one column ring), not the full simulation radius - fresh terrain is the costliest thing a
    // server does (0.1-0.3 s of a core per new column far from anyone), and nothing spawns at that speed anyway
    s.speed = (s.speed ?? 0) * 0.9 + (h / dt) * 0.1;
    s.simR = s.speed > 0.2 ? Math.min(1, s.server?.simR ?? 1) : (s.server?.simR ?? s.simR);
    p.prev.copy(p.pos); p.pos.set(m.x, m.y, m.z);
    p.onGround = !!(m.flags & 1); p.sneak = !!(m.flags & 2) && !flying; p.sprint = !!(m.flags & 4); p.flying = flying;
    if (p.sprint) p.exhaustion += h * 0.1;
    // fall damage from the reported path (the client's own fall damage is only a prediction)
    const feet = BLOCKS[Math.max(0, w.get(p.pos.x, p.pos.y + 0.1, p.pos.z))], body = BLOCKS[Math.max(0, w.get(p.pos.x, p.pos.y + 0.9, p.pos.z))];
    const wet = fluidOf(feet) || fluidOf(body), climb = feet?.climb || body?.climb;
    if (wet || climb || flying) p.fallStart = null;
    else if (!p.onGround && dy < 0 && p.fallStart === null) p.fallStart = y0;
    if (p.onGround) {
      if (p.fallStart !== null) { const dist = p.fallStart - p.pos.y; if (dist > 3.4 && !creative) p.hurt(Math.ceil(dist - 3), 'fall'); }
      p.fallStart = null;
    }
    if (p.fallStart !== null && p.pos.y > p.fallStart) p.fallStart = p.pos.y;
    return true;
  }
  correct(s, teleport = false) {
    const p = s.player;
    s.awaitTeleport = true;   // moves already in flight are from the old path: ignored until the client acks
    s.send({ t: 'pos', x: p.pos.x, y: p.pos.y, z: p.pos.z, yaw: teleport ? p.yaw : undefined, tp: teleport ? 1 : 0, why: s.lastViolation });
  }
  // flags the movement code would have set (water, lava, head under water), then survival stats
  survive(p) {
    const w = this.world;
    if (p.hurtTime > 0) p.hurtTime--;
    if (p.invuln > 0) p.invuln--;
    const feet = BLOCKS[Math.max(0, w.get(p.pos.x, p.pos.y + 0.1, p.pos.z))], body = BLOCKS[Math.max(0, w.get(p.pos.x, p.pos.y + 0.9, p.pos.z))];
    const head = BLOCKS[Math.max(0, w.get(p.pos.x, p.pos.y + p.eye, p.pos.z))];
    p.inWater = fluidOf(feet) === 'water' || fluidOf(body) === 'water';
    p.inLava = fluidOf(feet) === 'lava' || fluidOf(body) === 'lava';
    p.headInWater = fluidOf(head) === 'water';
    p.survival();
  }

  // ---------- actions (clicks) ----------
  // ev: { a, yaw?, pitch?, all?, ... } queued by the server in arrival order
  act(s, ev) {
    const p = s.player;
    if (typeof ev.yaw === 'number' && Number.isFinite(ev.yaw)) p.yaw = ev.yaw;
    if (typeof ev.pitch === 'number' && Number.isFinite(ev.pitch)) p.pitch = Math.max(-Math.PI / 2, Math.min(Math.PI / 2, ev.pitch));
    if (Number.isInteger(ev.sel)) p.sel = Math.max(0, Math.min(8, ev.sel));
    if (typeof ev.sneak === 'boolean') p.sneak = ev.sneak;
    this.poseCamera(p);
    if (p.dead || s.uiOpen) return;
    switch (ev.a) {
      case 'ld': this.mouse.left = true; this.attackOrMine(true); break;
      case 'rd': this.mouse.right = true; this.withOthers(s, () => this.use(true)); break;
      case 'mid': this.pickBlock(); break;
      case 'drop': this.dropHeld(!!ev.all); break;
      case 'rel': if (this.bowPull > 0) this.releaseBow(); this.mouse.right = false; this.eating = 0; break;
    }
  }

  // Other players stand in for entities while `use` runs, so nobody places a block inside someone
  // else. They are marked dead: target() skips them (no PvP, no feeding a player), the overlap test does not.
  withOthers(s, fn) {
    const E = this.entities, others = [];
    for (const o of this.sessions) if (o !== s && o.dim === s.dim && !o.player.dead) others.push({ pos: o.player.pos, w: 0.6, h: 1.8, dead: 1, def: {}, proxy: true });
    if (!others.length) return fn();
    E.list.push(...others);
    try { return fn(); } finally { E.list = E.list.filter(e => !e.proxy); }
  }

  // ---------- Game overrides that touch the browser ----------
  onDeath(cause) {
    const p = this.player, s = this.sessionOf(p); p.dead = true;
    if (!s) return;
    s.send({ t: 'dead', cause });
    s.server?.broadcastChat(`${s.name} ${DEATH[cause] || 'was slain by ' + cause}`);
  }
  respawn() {
    const p = this.player, s = this.sessionOf(p); if (!s) return;
    Object.assign(p, { dead: false, health: 20, food: 20, saturation: 5, air: 300, fallStart: null });
    p.vel.set(0, 0, 0);
    const sp = p.spawn || this.gen.spawnPoint(0);
    this.moveToDim(s, 0);
    p.pos.set(...sp); p.prev.copy(p.pos); p.frozen = true; s.teleportOnArrive = true;
  }
  travel(portal, forceDim) {
    const p = this.player, s = this.sessionOf(p), from = s ? s.dim : this.world.dim;
    let to, x = p.pos.x, z = p.pos.z;
    if (forceDim !== undefined) to = forceDim;
    else if (portal === B.ember_portal) { to = from === 1 ? 0 : 1; if (to === 1) { x /= 8; z /= 8; } else { x *= 8; z *= 8; } }
    else to = from === 2 ? 0 : 2;
    if (to === 2) [x, , z] = this.gen.spawnPoint(2);
    if (from === 2 && to === 0 && portal) { const sp = p.spawn || this.gen.spawnPoint(0); x = sp[0]; z = sp[2]; }
    if (s) this.moveToDim(s, to);
    p.pos.set(Math.floor(x) + 0.5, 100, Math.floor(z) + 0.5); p.prev.copy(p.pos); p.vel.set(0, 0, 0);
    p.frozen = true; p.portalCooldown = 1;
    this.arrival = { portal, to, fromVoid: from === 2 };
    this.events.emit('flag', 'visited' + to);
    if (s) { s.teleportOnArrive = true; s.send({ t: 'travel', portal: portal ?? null, to, x: p.pos.x, z: p.pos.z }); }
  }
  sleep(x, y, z) {
    const p = this.player, s = this.sessionOf(p);
    if (this.world.dim !== 0) { this.entities.explode(x + 0.5, y + 0.5, z + 0.5, 4); return; }
    p.spawn = [x + 0.5, y + 1, z + 0.5];
    if (this.daylight > 0.4) return;
    if (this.entities.list.some(e => e.def.hostile && e.pos.distanceTo(p.pos) < 8 && !e.dead)) { this.ui.toast('Not now.'); return; }
    if (s) s.sleptAt = this.ticks;
    // the night passes when everyone in the overworld has lain down within the last 5 seconds
    const ow = this.sessionsIn(0);
    if (ow.every(o => o.sleptAt && this.ticks - o.sleptAt < 100)) { this.time = 0; this.events.emit('sleep'); for (const o of ow) o.sleptAt = 0; }
    else this.ui.toast('Waiting for the others to sleep...');
  }
  openBlockUI(def, x, y, z) {
    const s = this.sessionOf(this.player); if (!s) return;
    if (def.ui === 'bed') return this.sleep(x, y, z);
    if (!BE_UI(def.ui)) return;                     // crafting, enchanting, lore...: the client opens those itself
    const k = this.beKey(x, y, z), holder = this.beLocks.get(k);
    if (holder !== undefined && holder !== s.id) { this.ui.toast('Someone else is using that.'); return; }
    const fresh = !this.blockEntities.has(k), type = def.ui;
    const be = this.blockEntity(x, y, z, type);
    if (type === 'chest') this.events.emit('chest', k, fresh && be.items?.some(Boolean));
    this.beLocks.set(k, s.id); s.ui = { k, type }; s.uiOpen = true;
    s.send({ t: 'open', ui: def.ui, k, x, y, z, be });
  }
  // block entities with a screen open are frozen (no smelting under someone's cursor)
  tickBlockEntities() {
    if (!this.beLocks.size) return Game.prototype.tickBlockEntities.call(this);
    const held = [];
    for (const k of this.beLocks.keys()) { const be = this.blockEntities.get(k); if (be) { held.push([k, be]); this.blockEntities.delete(k); } }
    try { Game.prototype.tickBlockEntities.call(this); } finally { for (const [k, be] of held) this.blockEntities.set(k, be); }
  }
  async saveWorld() { await this.server?.save(); }
  async quitToTitle() {}
  startWorld() {}

  // ---------- the tick ----------
  tick() {
    const t0 = performance.now();
    this.ticks++;
    this.time = (this.time + 1) % 24000;
    this.growthTick();   // the one world clock growth and scheduled ticks run on (src/growth.js; clients never advance it)
    let tw = 0, te = 0, tp = 0;
    for (let d = 0; d < 3; d++) {
      const ss = this.sessionsIn(d);
      if (!ss.length && !(d === 0)) continue;
      this.enterDim(d);
      this.daylight = this.daylightFor(d);
      const w = this.world;
      // terrain around every player in this realm (time-boxed; nearest sections first)
      let a = performance.now();
      const frozen = ss.reduce((n, s) => n + (s.player.frozen ? 1 : 0), 0);
      if (this.ticks % 10 === 0 || (frozen && (frozen !== w._frozenN || this.ticks % 3 === 0))) w.want(ss.map(s => ({ x: s.player.pos.x, y: s.player.pos.y, z: s.player.pos.z, r: s.simR ?? 4, vr: s.vr ?? 2, urgent: s.player.frozen })));   // frozen (joining, teleported) players first
      w._frozenN = frozen;
      w.load(frozen ? (this.shed?.genFrozenMs ?? 30) : (this.shed?.genMs ?? 12));
      tw += performance.now() - a; a = performance.now();
      // A: each player's moves, clicks and held buttons (full entity lists: anyone in reach can be hit)
      for (const s of ss) this.withSession(s, () => this.tickPlayer(s));
      tp += performance.now() - a; a = performance.now();
      if (this.ticks % 10 === d) this.mergeDrops();
      if (this.ticks % 200 === 17) this.trimGen();
      // B: entities split by nearest player, ticked with that player as game.player
      if (ss.length) this.tickEntitiesSplit(ss);
      te += performance.now() - a; a = performance.now();
      // C: the realm itself
      if (ss.length) {
        const lead = ss[this.ticks % ss.length];
        this.withSession(lead, () => {
          this.tickBlockEntities();
          this.tickFalling();
          this.tickSchedule();
          for (const sys of this.globalSystems) if (sys.name !== 'weather') try { sys.tick(this); } catch (e) { console.error(e); }
          if (d === 2 && this.ticks % 20 === 0) this.checkBoss();
        });
        // random ticks around every player (load shedding: a region running over its tick budget random-ticks every
        // 2nd, then every 4th tick). Growth by world time (src/growth.js): each column pays the rounds it owes by the
        // world clock once, whichever player's ring reaches it first, so a shed tick delays growth instead of losing it
        const every = this.shedLevel >= 2 ? 4 : this.shedLevel >= 1 ? 2 : 1;
        if (this.ticks % every === 0) for (const s of ss) this.withSession(s, () => this.randomTicks(1.5 * every));   // the same random-tick time a second as unshed
      }
      if (d === 0) {   // the weather clock runs once per tick, in the overworld
        const lead = ss[this.ticks % Math.max(1, ss.length)];
        const run = () => { for (const sys of this.globalSystems) if (sys.name === 'weather') try { sys.tick(this); } catch (e) { console.error(e); } };
        if (lead) this.withSession(lead, run); else run();
      }
      tw += performance.now() - a;
    }
    this.enterDim(0);
    const T = this.timing, ms = performance.now() - t0; T.n++; T.tick += ms;
    this.tickEma = (this.tickEma ?? ms) * 0.95 + ms * 0.05;   // shed above 35 ms average, recover below 20
    this.shedLevel = this.tickEma > 45 ? 2 : this.tickEma > 35 ? Math.max(1, this.shedLevel | 0) : this.tickEma < 20 ? 0 : (this.shedLevel | 0); T.world += tw; T.entities += te; T.players += tp;
  }
  tickPlayer(s) {
    const p = this.player;
    // moves and clicks in the order they were sent (a click between two moves acts at that pose)
    const q = s.queue.splice(0);
    if (s.knock > 0) s.knock--;
    this.poseCamera(p);
    if (p.frozen) {
      const w = this.world, cx = Math.floor(p.pos.x) >> 4, cz = Math.floor(p.pos.z) >> 4;
      let have = 0; for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) if (w.chunks.has((cx + dx) + ',' + (cz + dz))) have++;
      if (have >= 9 && w.loadedAt(p.pos.x, p.pos.z, p.pos.y)) {
        p.frozen = false;
        if (s.handoff) { s.handoff = false; s.awaitTeleport = false; s.lastMoveTick = this.ticks - 20; this.server?.arrived?.(s); }   // crossed into this region: no teleport, the client keeps walking
        else { this.onArrive(); s.teleportOnArrive = false; this.correct(s, true); if (s.attachedAt && !s.placedLogged) { s.placedLogged = true; this.log?.(`[mp] ${s.name} placed ${Date.now() - s.attachedAt} ms after joining (server terrain around them ready)`); } }   // join, respawn, portal, /tp: the client goes where the server put it
      }
      for (const ev of q) if (ev.ack) s.awaitTeleport = false;
      return;
    }
    for (const ev of q) { if (ev.mv) this.applyMove(s, ev.mv); else if (ev.ack) { s.awaitTeleport = false; s.lastMoveTick = this.ticks; } else this.act(s, ev); }
    if (!p.dead && !s.uiOpen) {
      if (this.mouse.left) this.attackOrMine(false);
      if (this.mouse.right) this.withOthers(s, () => this.use(false));
    }
    if (this.useCd > 0) this.useCd--;
    if (this.swing > 0) this.swing--;
    this.tickEating();
    if (this.bowPull > 0) this.bowPull++;
    if (!p.dead) { this.survive(p); this.tickPortal(); this.tickTraps(); if (this.ticks % 80 === 3) this.tickBeacons(); }
  }
  tickEntitiesSplit(ss) {
    const E = this.entities, groups = new Map(ss.map(s => [s, { list: [], drops: [], projectiles: [], vehicles: [] }]));
    // nearest player through a 32-block grid (linear scan only for things far from everyone)
    const G = new Map(), C = 32, ck = (x, z) => (Math.floor(x / C) * 73856093) ^ (Math.floor(z / C) * 19349663);
    for (const s of ss) { const k = ck(s.player.pos.x, s.player.pos.z); let a = G.get(k); if (!a) G.set(k, a = []); a.push(s); }
    const near2 = new WeakMap();
    const nearest = (pos, o) => {
      let best = null, bd = Infinity;
      for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) for (const s of G.get(ck(pos.x + dx * C, pos.z + dz * C)) || []) { const q = s.player.pos, dd = (q.x - pos.x) ** 2 + (q.y - pos.y) ** 2 + (q.z - pos.z) ** 2; if (dd < bd) { bd = dd; best = s; } }
      if (!best) for (const s of ss) { const q = s.player.pos, dd = (q.x - pos.x) ** 2 + (q.y - pos.y) ** 2 + (q.z - pos.z) ** 2; if (dd < bd) { bd = dd; best = s; } }
      if (o) near2.set(o, bd);
      return best;
    };
    // load shedding: what is far from every player (> 48 blocks) ticks every 4th tick only
    const idle = { list: [], drops: [] }, coarse = this.shed?.coarseR2 ?? 48 * 48;
    for (const e of E.list) { const s = nearest(e.pos, e); if (near2.get(e) > coarse && (this.ticks + e.id) % 4 !== 0 && !e.def?.boss) idle.list.push(e); else groups.get(s).list.push(e); }
    for (const d of E.drops) { const s = nearest(d.pos, d); if (near2.get(d) > coarse && this.ticks % 4 !== 0) idle.drops.push(d); else groups.get(s).drops.push(d); }
    for (const v of E.vehicles || []) groups.get(v.pos ? nearest(v.pos) : ss[0]).vehicles.push(v);
    for (const pr of E.projectiles) { const o = pr.owner?._session; groups.get(o && groups.has(o) ? o : nearest(pr.pos)).projectiles.push(pr); }
    const out = { list: [], drops: [], projectiles: [], vehicles: [] };
    for (const s of ss) {
      const g = groups.get(s);
      let kept = [];
      if (s.uiOpen || s.player.dead || s.player.frozen) { kept = g.drops; g.drops = []; }   // no pickups while a screen is open
      E.list = g.list; E.drops = g.drops; E.projectiles = g.projectiles; E.vehicles = g.vehicles;
      if (!s.player.frozen) this.withSession(s, () => {
        E.spawning = noSpawn;   // spawning runs below, against everything near the player (caps see crowds)
        try { E.tick(); } catch (e) { this.tickErrors = (this.tickErrors || 0) + 1; if (this.tickErrors < 5 || this.tickErrors % 1000 === 0) this.log?.('[mp] entity tick error', e.stack || e); }
        for (const sys of this.perPlayerSystems) if (!SPAWN_SYSTEMS.has(sys.name)) try { sys.tick(this); } catch (e) { console.error(e); }
        if (this.ticks % 40 === 7) this.tickCages();
      });
      out.list.push(...E.list); out.drops.push(...E.drops, ...kept); out.projectiles.push(...E.projectiles); out.vehicles.push(...E.vehicles);
    }
    out.list.push(...idle.list); out.drops.push(...idle.drops);
    delete E.spawning;
    // spawning per player, seeing every mob within 64 blocks (not only the ones nearest to them), so
    // ten players in a town do not each fill their own mob cap there
    {
      const C = 64, grid = new Map(), key = (x, z) => Math.floor(x / C) + ',' + Math.floor(z / C);
      for (const e of out.list) { const k = key(e.pos.x, e.pos.z); let a = grid.get(k); if (!a) grid.set(k, a = []); a.push(e); }
      const spawners = this.perPlayerSystems.filter(x => SPAWN_SYSTEMS.has(x.name));
      for (const s of ss) {
        if (s.player.frozen || s.player.dead) continue;
        const p = s.player.pos, near = [], cx = Math.floor(p.x / C), cz = Math.floor(p.z / C);
        for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) for (const e of grid.get((cx + dx) + ',' + (cz + dz)) || []) near.push(e);
        const n0 = near.length;
        E.list = near;
        this.withSession(s, () => {
          E._spT = s.spT || 0; E.spawnTimer = s.spawnTimer || 0;   // each player keeps their own spawn rhythm
          try { E.spawning(); for (const sys of spawners) sys.tick(this); } catch (e) { this.log?.('[mp] spawn error', e.message); }
          s.spT = E._spT; s.spawnTimer = E.spawnTimer;
        });
        for (let i = n0; i < E.list.length; i++) out.list.push(E.list[i]);
      }
      E.list = out.list;
    }
  }

  // ---------- save ----------
  serializeMeta() {
    const schedByDim = {};
    for (let d = 0; d < 3; d++) { const h = d === this.world.dim ? this.sched : this.dims[d].sched; schedByDim[d] = h.map(e => [e[0] - this.schedNow(), e[1], e[2], e[3], e[4]]); }
    return Object.assign(this.meta, { played: Date.now(), time: this.time, ticks: this.ticks, genVersion: GEN_VERSION,
      systems: Object.fromEntries(this.systems.filter(s => s.save).map(s => { try { return [s.name, s.save()]; } catch { return [s.name, null]; } })),
      schedByDim, be: Object.fromEntries(this.blockEntities), enchantSeed: this.enchantSeed, dawnRestored: this.dawnRestored, flags: this.flags });
  }
}
Object.setPrototypeOf(HeadlessGame.prototype, Game.prototype);
// the getter on Game.prototype reads document.pointerLockElement
Object.defineProperty(HeadlessGame.prototype, 'locked', { get() { return true; } });
