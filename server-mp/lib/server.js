// MPServer: WebSocket front of the HeadlessGame. 20 Hz tick; per tick it applies queued client input,
// steps the simulation and sends each client what concerns it: block edits near it, its inventory /
// stats when they change, entity snapshots (10 Hz, interest radius, delta compressed), time and
// weather (1 Hz), chat. Authority: the server replays every client action through the game code; a
// client only predicts. See src/net/protocol.js for the wire format.
import http from 'node:http';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { attachWebSocket } from './ws.js';
import { worldKey, admit, revokedSet } from './grants.js';
import { HeadlessGame, BE_UI } from './game.js';
import { WorldStore } from './persist.js';
import { GenPool } from './genpool.js';
import { TerrainStore, generatorFingerprint } from './terrain-store.js';
import { backupWorld } from './backup.js';
import { sectionFrom } from '../../src/chunkstore.js';
import { hasModgen, applyModgen } from '../../src/modgen.js';
import fs from 'node:fs';
import { ITEMS, BLOCKS } from '../../src/blocks.js';
import { RECIPES } from '../../src/recipes.js';
import { BE_TICK } from '../../src/registry.js';
import { waterlogged } from '../../src/fluids.js';
import { readFileSync, existsSync } from 'node:fs';
import { ROOT } from './hooks.js';
// packs/index.json { "packs": ["my-pack.zip"] }: the zips the clients fetch (src/packs ensureServer); EW_MP_PACKS=0 lists none
function loadServerPacks(log) {
  const dir = path.join(ROOT, 'packs'), idx = path.join(dir, 'index.json');
  if (process.env.EW_MP_PACKS === '0' || !existsSync(idx)) return [];
  const out = [];
  try {
    for (const f of JSON.parse(readFileSync(idx, 'utf8')).packs || []) {
      if (typeof f !== 'string' || !/^[\w.-]+\.zip$/.test(f)) continue;
      const bytes = readFileSync(path.join(dir, f)); let h = 0x811c9dc5; for (const b of bytes) { h ^= b; h = Math.imul(h, 16777619); }
      out.push({ id: f.replace(/\.zip$/, ''), name: f.replace(/\.zip$/, ''), file: f, hash: (h >>> 0).toString(16), bytes });
    }
    if (out.length) log(`[mp] packs: ${out.map(p => p.file).join(', ')}`);
  } catch (e) { log('[mp] packs', e.message); }
  return out;
}
import { GEN_VERSION } from '../../src/worldgen.js';
import { PROTO, MSG, KIND, EF, MF, SnapBuilder, decodeMove, encodeEdits, enc, dec, tally, checkConservation, sectionHash, packSection } from '../../src/net/protocol.js';

export const PLAYER_ID0 = 0xF0000000;
// what travels with a name between worlds (as src/profile.js CARRY)
export const PROFILE_CARRY = ['inv', 'armor', 'offhand', 'xp', 'level', 'known', 'seen', 'tried', 'knownEnch', 'pot', 'knowledge', 'fx', 'sel'];   // snapshot ids of players (mobs/drops of region i use i * 2^26 + n)
export { ZJSON_MIN, packJSON } from './pack.js';
import { packJSON } from './pack.js';
import { SITE_RULES_NOW } from '../../src/siterules.js';
// which region server owns a block column: cells of `cell` blocks, spread over `count` servers
export const cellOf = (x, z, cell) => [Math.floor(x / cell), Math.floor(z / cell)];
export const ownerOf = (dim, x, z, cell, count) => { if (count <= 1) return 0; const [a, b] = cellOf(x, z, cell); const h = (Math.imul(a, 73856093) ^ Math.imul(b, 19349663) ^ Math.imul(dim + 1, 83492791)) >>> 0; return h % count; };

const TICK_MS = 50;
const NAME_RE = /^[A-Za-z0-9_\- ]{1,16}$/;
const hashToken = (t) => createHash('sha256').update('emberwild-mp:' + t).digest('hex');
const clone = (o) => (o == null ? o : JSON.parse(JSON.stringify(o)));

export class MPServer {
  // region: { index, count, cell, emit(msg) } runs this as one region server behind a gateway (gateway.js)
  constructor({ dir, name = 'world', seed = '42', mode = 'survival', host = '127.0.0.1', port = 8766, password = '', ops = [], log = console.log, autosaveTicks = 1200, entityRadius = 80, simR = 4, vr = 2, region = null, genThreads = 0, lock = false, terrain = true, genFP = null, profileApi = undefined, backupDir = null, backupEveryMs = 3600_000 } = {}) {
    this.dir = dir || path.resolve('server-mp/worlds', name);
    Object.assign(this, { name, host, port, password, log, autosaveTicks, entityRadius, simR, vr, region });
    this.idBase = (region?.index || 0) * 2 ** 26; this.genThreads = genThreads;
    this.tickMs = new Float32Array(400); this.tickN = 0;
    this.nameOnly = process.env.EW_MP_NAME_ONLY === '1';
    this.profileApi = profileApi ?? process.env.EW_PROFILE_API ?? null;   // e.g. http://127.0.0.1:8765
    this.limits = { perIp: +(process.env.EW_MP_PER_IP || 4), joinsPerMin: +(process.env.EW_MP_JOINS_PER_MIN || 12), maxPlayers: +(process.env.EW_MP_MAX_PLAYERS || 16), msgsPerSec: 120 };
    this.ops = new Set(ops.map(s => s.toLowerCase()));
    this.store = new WorldStore(this.dir);
    // world.json { locked: true }: this world is never reset, reseeded or regenerated (Leif and Vivi's houses)
    this.worldFile = path.join(this.dir, 'world.json');
    this.world = (() => { try { return JSON.parse(fs.readFileSync(this.worldFile, 'utf8')); } catch { return null; } })();
    this.locked = !!this.world?.locked || (lock && !this.world);
    // a copy of the whole world folder before this server (maybe new code) touches it
    if (!region && this.store.exists()) try { const b = backupWorld(this.dir, backupDir || path.join(path.dirname(this.dir), '.backups', path.basename(this.dir)), 'start'); if (b) log(`[mp] backup ${b}`); } catch (e) { log('[mp] backup failed', e.message); }
    let meta = this.store.loadMeta(); const fresh = !meta;
    if (meta && this.locked && String(seed) !== String(meta.seed) && seed !== undefined) log(`[mp] world is locked: keeping seed ${meta.seed} (asked for ${seed})`);
    if (region && meta) meta = Object.assign({}, meta, this.store.loadWorkerMeta(region.index) || { be: {}, schedByDim: {} });
    let modified = fresh ? new Map() : this.store.loadEdits();
    if (meta && this.locked && (meta.genVersion ?? 0) !== GEN_VERSION) { log(`[mp] generator ${meta.genVersion} -> ${GEN_VERSION}: world is locked, everything stays (stored terrain is used, new land uses the new generator)`); meta.genVersion = GEN_VERSION; }
    if (meta && !this.locked && (meta.genVersion ?? 0) !== GEN_VERSION) { log(`[mp] generator changed (${meta.genVersion} -> ${GEN_VERSION}): terrain edits dropped, players kept`); modified = new Map(); meta.be = {}; meta.schedByDim = {}; meta.worldSpawn = null; }
    this.game = new HeadlessGame({ meta: meta || { name, seed: String(seed), mode, created: Date.now(), siteRules: SITE_RULES_NOW }, modified, log });
    this.game.server = this;
    this.backupDir = backupDir || path.join(path.dirname(this.dir), '.backups', path.basename(this.dir)); this.backupEveryMs = backupEveryMs; this.lastBackup = Date.now();
    if (terrain && !region) { this.genFP = genFP || generatorFingerprint(path.resolve(path.dirname(new URL(import.meta.url).pathname), '../../src'), GEN_VERSION); this.game.terrain = new TerrainStore(path.join(this.dir, 'terrain'), this.genFP); log(`[mp] terrain register: ${this.game.terrain.size} stored sections (generator ${this.genFP})`); }
    if (this.locked && !this.world?.locked) { this.world = { locked: true, since: Date.now(), seed: String(this.game.meta.seed), note: 'never reset, reseed or regenerate: stored terrain and every edit are kept for ever' }; fs.mkdirSync(this.dir, { recursive: true }); fs.writeFileSync(this.worldFile, JSON.stringify(this.world, null, 1)); }
    this.players = region ? {} : this.store.loadPlayers();
    if (region) this.game.editLog = (dim, sk, i, id) => { if (this.owns(dim, sk)) this.store.logEdit(dim, sk, i, id); };
    else this.game.editLog = (dim, sk, i, id) => this.store.logEdit(dim, sk, i, id);
    this.sessions = new Map();      // id -> session
    this.nextId = 1;
    this.entIds = new WeakMap(); this.nextEnt = 1_000_000;
    this.wlOut = [];
    this.stats = { started: Date.now(), ticks: 0, overruns: 0, maxTickMs: 0, bytesOut: 0, bytesIn: 0, rejectedMoves: 0, rejectedSyncs: 0, corrections: 0 };
    this.hookWaterlogged();
    if (fresh && !region) this.saveSync();
  }
  owns(dim, sk) { if (!this.region) return true; const [cx, , cz] = sk.split(','); return ownerOf(dim, cx * 16, cz * 16, this.region.cell, this.region.count) === this.region.index; }

  // ---------- lifecycle ----------
  async start() {
    this.packs = loadServerPacks(this.log);
    if (this.genThreads > 0) this.game.genPool = new GenPool(this.game, { threads: this.genThreads });
    if (process.env.EW_MP_MODS !== '0') try { await this.game.mods.poll(); const n = this.game.mods.loaded.size; if (n) this.log(`[mp] mods: ${[...this.game.mods.loaded.values()].map(i => i.id + ' ' + i.version).join(', ')}`); } catch (e) { this.log('[mp] mods', e.message); }
    if (!this.region) {
      this.http = http.createServer((req, res) => this.httpRequest(req, res));
      attachWebSocket(this.http, { path: '/mp', onConnection: (c, req) => this.connect(c, req), maxPayload: 1 << 20 });
      await new Promise((ok, bad) => { this.http.once('error', bad); this.http.listen(this.port, this.host, ok); });
      this.port = this.http.address().port;
    }
    this.running = true; this.t0 = performance.now(); this.n = 0;
    const loop = () => {
      if (!this.running) return;
      const a = performance.now();
      try { this.step(); } catch (e) { this.log('[mp] tick error', e.stack || e); }
      const ms = performance.now() - a;
      this.tickMs[this.tickN++ % this.tickMs.length] = ms;
      this.stats.maxTickMs = Math.max(this.stats.maxTickMs, ms); if (ms > TICK_MS) this.stats.overruns++;
      this.n++;
      let next = this.t0 + this.n * TICK_MS - performance.now();
      if (next < -1000) { this.game.lostTicks = (this.game.lostTicks || 0) + Math.min(-next, 60000) / TICK_MS; this.t0 = performance.now(); this.n = 0; next = 0; }   // far behind: do not try to catch up (growth still owes the world time: src/growth.js)
      this.timer = setTimeout(loop, Math.max(0, next));
    };
    this.timer = setTimeout(loop, TICK_MS);
    if (this.region) this.log(`[mp] region ${this.region.index + 1}/${this.region.count} up`);
    else this.log(`[mp] ${this.name} (seed ${this.game.meta.seed}, gen v${GEN_VERSION}) on ws://${this.host}:${this.port}/mp`);
    return this;
  }
  async stop() {
    if (this.stopped) return; this.stopped = true;
    this.running = false; clearTimeout(this.timer);
    for (const s of this.sessions.values()) { if (this.region) { if (s.player) this.region.emit({ t: 'left', sid: s.id, key: s.key, data: this.game.saveSession(s) }); } else { s.conn.close(1001, 'server stopping'); s.conn.socket.destroy(); } }
    try { this.saveSync(); this.game.terrain?.flush(); } catch (e) { this.log('[mp] save on stop failed', e.message); }
    await this.game.genPool?.close();
    if (this.http) { this.http.closeAllConnections?.(); await new Promise(r => { const t = setTimeout(r, 2000); t.unref(); this.http.close(() => { clearTimeout(t); r(); }); }); }
    this.log('[mp] stopped, world saved');
  }
  saveSync() {
    const g = this.game;
    if (this.region) {   // own regions, own block entities and schedules; players and meta.json belong to the gateway
      const mine = new Set([...g.dirtySecs].filter(mk => { const [d, sk] = mk.split('|'); return this.owns(+d, sk); }));
      const files = this.store.saveEdits(g.modified, mine); g.dirtySecs.clear();
      const m = g.serializeMeta();
      this.store.saveWorkerMeta(this.region.index, { be: m.be, schedByDim: m.schedByDim, systems: m.systems, flags: m.flags, dawnRestored: m.dawnRestored, enchantSeed: m.enchantSeed, growth: m.growth });
      for (const s of this.sessions.values()) if (s.player) this.region.emit({ t: 'save', key: s.key, data: g.saveSession(s) });
      g.saveDirty = false;
      return files;
    }
    for (const s of this.sessions.values()) if (s.player) { this.players[s.key].data = g.saveSession(s); if (Date.now() - (s.profileAt || 0) > 30000) { s.profileAt = Date.now(); this.saveProfile(s); } }
    const files = this.store.saveEdits(g.modified, g.dirtySecs); g.dirtySecs.clear();
    this.store.saveMeta(g.serializeMeta());
    this.store.savePlayers(this.players);
    g.saveDirty = false;
    return files;
  }
  tickStats() {
    const n = Math.min(this.tickN, this.tickMs.length), a = Array.from(this.tickMs.subarray(0, n)).sort((x, y) => x - y);
    const q = (f) => (n ? +a[Math.min(n - 1, Math.floor(f * n))].toFixed(2) : 0);
    return { p50: q(0.5), p90: q(0.9), p99: q(0.99), max: n ? +a[n - 1].toFixed(1) : 0 };
  }
  async save() { return this.saveSync(); }

  httpRequest(req, res) {
    const url = new URL(req.url, 'http://x');
    if (url.pathname === '/status' || url.pathname === '/') {
      res.writeHead(200, { 'content-type': 'application/json', 'access-control-allow-origin': '*' });
      res.end(JSON.stringify(this.status())); return;
    }
    // content packs the server asks clients to use (packs/index.json): served as they are, data only
    const pk = /^\/packs\/([^/]+)$/.exec(url.pathname), hit = pk && (this.packs || []).find(p => p.file === decodeURIComponent(pk[1]));
    if (hit) { res.writeHead(200, { 'content-type': 'application/zip', 'access-control-allow-origin': '*', 'content-length': hit.bytes.length }); res.end(hit.bytes); return; }
    res.writeHead(404); res.end();
  }
  status() {
    const g = this.game, T = g.timing, mem = process.memoryUsage();
    return { world: this.name, seed: g.meta.seed, genVersion: GEN_VERSION, proto: PROTO, ticks: g.ticks, time: g.time, uptimeS: Math.round((Date.now() - this.stats.started) / 1000),
      tickMsAvg: T.n ? +(T.tick / T.n).toFixed(2) : 0, tick: this.tickStats(), maxTickMs: +this.stats.maxTickMs.toFixed(1), overruns: this.stats.overruns,
      rssMB: +(mem.rss / 1e6).toFixed(1), heapMB: +(mem.heapUsed / 1e6).toFixed(1),
      sections: g.worlds.map(w => w.sections), entities: g.ents.map(e => e.list.length + e.drops.length + e.projectiles.length), edits: g.modified.size,
      players: [...this.sessions.values()].filter(s => s.player).map(s => ({ name: s.name, dim: s.dim, pos: s.player.pos.toArray().map(v => +v.toFixed(1)), health: s.player.health, rttMs: s.rtt ?? null, kbIn: +(s.conn.bytesIn / 1024).toFixed(1), kbOut: +(s.conn.bytesOut / 1024).toFixed(1), violations: s.violations, lastViolation: s.lastViolation || null })) };
  }

  // ---------- connections ----------
  connect(conn) {
    // public safety: a few connections per address, a cap on players, joins rate-limited per address
    const ip = conn.remote || '?', now = Date.now();
    let perIp = 0; for (const o of this.sessions.values()) if (o.conn.remote === ip) perIp++;
    const jr = (this.joinRate ||= new Map()), jk = ip + '|' + Math.floor(now / 60000);
    jr.set(jk, (jr.get(jk) || 0) + 1); if (jr.size > 5000) jr.clear();
    if (perIp >= this.limits.perIp || jr.get(jk) > this.limits.joinsPerMin) { conn.send(enc({ t: 'err', why: 'too many connections from your address' })); conn.close(4008, 'rate'); return; }
    const s = { id: this.nextId++, conn, name: null, dim: 0, base: new Map(), joinedAt: Date.now(), server: this, sentCols: new Set() };
    s.send = (o) => { if (conn.open) conn.send(typeof o === 'string' || o instanceof Uint8Array ? o : enc(o)); };
    s.sendBig = (o) => s.send(packJSON(o));
    this.sessions.set(s.id, s);
    const deadline = setTimeout(() => { if (!s.player) conn.close(4000, 'join timeout'); }, 10000); deadline.unref?.();
    s.rate = { t: 0, n: 0 };
    conn.on('message', (data, bin) => {
      try {
        // flood guard: past ~120 messages a second (moves are 20) the connection is closed
        const sec = Math.floor(Date.now() / 1000); if (s.rate.t !== sec) { s.rate.t = sec; s.rate.n = 0; }
        if (++s.rate.n > this.limits.msgsPerSec) { if (s.rate.n === this.limits.msgsPerSec + 1) { this.log(`[mp] flood from ${s.name || conn.remote}`); conn.close(4009, 'flood'); } return; }
        if (bin) { if (s.player) { const m = decodeMove(data); if (m && s.queue.length < 256) s.queue.push({ mv: m }); } return; }
        const m = dec(data); if (!m) return;
        if (!s.player) { if (m.t === 'join' && !s.joining) { s.joining = true; this.join(s, m).catch(e => { this.log('[mp] join', e.stack || e); s.conn.close(4001, 'join failed'); }); } return; }
        this.message(s, m);
      } catch (e) { this.log('[mp] message error', s.name, e.stack || e); }
    });
    conn.on('close', () => this.leave(s));
  }
  async join(s, m) {
    const fail = (why) => { s.send({ t: 'err', why }); s.conn.close(4001, why); };
    if (m.proto !== PROTO) return fail(`protocol ${m.proto} != server ${PROTO}; reload the page`);
    // clients generate the terrain: their generator must be this one (a stale page is told to reload)
    if (m.gen !== undefined && m.gen !== GEN_VERSION) return fail(`your game is a different version (terrain v${m.gen}, server v${GEN_VERSION}): reload the page`);
    if (this.password && String(m.pass || '').trim().toLowerCase() !== String(this.password).toLowerCase()) return fail('wrong invite code');
    // one world per process for now; the join names it so a multi-world host can route by it later
    if (m.world && String(m.world) !== this.name) return fail(`no world "${String(m.world).slice(0, 40)}" here (this is ${this.name})`);
    if ([...this.sessions.values()].filter(o => o.player).length >= this.limits.maxPlayers) return fail('the world is full');
    const name = String(m.name || '').trim(), token = String(m.token || '');
    if (!NAME_RE.test(name)) return fail('name: 1-16 letters, digits, space, _ or -');
    if (token.length < 8 || token.length > 128) return fail('bad token');
    const key = name.toLowerCase(), th = hashToken(token);
    let rec = this.players[key];
    // EW_MP_NAME_ONLY=1: the name is the identity (no claim by token; whoever types the name is that player)
    if (rec && rec.tokenHash && rec.tokenHash !== th && !this.nameOnly) return fail(`the name ${name} belongs to someone else on this server`);
    // player grants (lib/grants.js): operator needs a grant in name-only mode; a name claimed by a grant is its owner's
    this.grantKey ||= worldKey(this.dir);
    const adm = admit({ world: this.name, key: this.grantKey, ops: this.ops, nameOnly: this.nameOnly, now: Math.floor(Date.now() / 1000), firstPlayer: !rec && Object.keys(this.players).length === 0, name, rec, grant: m.grant ? String(m.grant) : null, revoked: revokedSet(this.dir) });
    if (!adm.ok) return fail(adm.why);
    if (rec && this.nameOnly) rec.tokenHash = th;
    if (rec && !rec.tokenHash) rec.tokenHash = th;   // a name reserved by the host (no token yet) is claimed by its first join
    if (!rec) rec = this.players[key] = { name, tokenHash: th, created: Date.now(), data: null };
    // a new player may bring the inventory they carry in their own single-player world (checked stacks only)
    if (!rec.data && m.carry && typeof m.carry === 'object') rec.carry = this.cleanCarry(m.carry);
    for (const o of this.sessions.values()) if (o !== s && o.key === key) { o.send({ t: 'err', why: 'you joined from somewhere else' }); o.conn.close(4002, 'replaced'); this.leave(o); }
    if (adm.claim) Object.assign(rec, adm.claim);
    const op = adm.op;
    rec.op = op || rec.op;
    // the name's profile (server profiles, src/profile.js): what a player carries follows the name into this world
    const prof = await this.loadProfile(name);
    if (!s.conn.open) return;
    let data = rec.data;
    if (prof?.player) { data = Object.assign(data ? { ...data } : this.freshPlayerData(), Object.fromEntries(PROFILE_CARRY.filter(k => prof.player[k] !== undefined).map(k => [k, clone(prof.player[k])]))); rec.carry = null; }
    this.attach(s, { name, key, op, rd: m.rd, data, carry: rec.carry });
    rec.carry = null; s.profileAt = Date.now();
    this.broadcast({ t: 'chat', text: `${name} joined`, cls: 'sys' }, s);
    this.log(`[mp] + ${name} (${s.conn.remote})`);
  }
  // ---------- profiles (Rust server /api/profile, versioned) ----------
  async loadProfile(name) {
    if (!this.profileApi) return null;
    try {
      const r = await fetch(`${this.profileApi}/api/profile?name=${encodeURIComponent(name)}`, { signal: AbortSignal.timeout(3000), cache: 'no-store' });
      return r.ok ? await r.json() : null;
    } catch (e) { this.log('[mp] profile unreachable', e.message); return null; }
  }
  saveProfile(s) {
    if (!this.profileApi || !s.player) return;
    const ser = s.player.serialize(), player = {}; for (const k of PROFILE_CARRY) if (ser[k] !== undefined) player[k] = ser[k];
    const body = JSON.stringify({ v: 1, name: s.name, at: Date.now(), player, settings: null, lastWorld: 'mp:' + this.name });
    if (body === s.lastProfile) return; s.lastProfile = body;
    fetch(`${this.profileApi}/api/profile?name=${encodeURIComponent(s.name)}`, { method: 'POST', body, signal: AbortSignal.timeout(5000) }).catch(e => this.log('[mp] profile save', e.message));
  }
  freshPlayerData() { const p = new (this.game.parked.constructor)(this.game); p.pos.set(...this.game.worldSpawn); p.yaw = Math.PI; p.mode = this.game.meta.mode || 'survival'; return p.serialize(); }
  // stacks a joining player carries in: real item ids, sane counts, the right slot counts; anything else is dropped
  cleanCarry(c) {
    const ok = (st) => st && typeof st === 'object' && ITEMS[st.id] && Number.isInteger(st.n) && st.n > 0 && st.n <= (ITEMS[st.id].maxStack || 64) && JSON.stringify(st).length < 4096 ? clone(st) : null;
    const arr = (a, n) => Array.from({ length: n }, (_, i) => ok(Array.isArray(a) ? a[i] : null));
    return { inv: arr(c.inv, 36), armor: arr(c.armor, 4), offhand: arr(c.offhand, 1) };
  }
  // a player enters this server: a fresh join, or (region mode) a hand-off from a neighbouring region
  attach(s, { name, key, op, rd, data, handoff = false, players = null, carry = null }) {
    s.name = name; s.key = key; s.op = !!op; s.rd = Math.max(2, Math.min(32, rd | 0 || 8)); s.simR = this.simR; s.vr = this.vr;
    const g = this.game, p = g.addSession(s, data);
    if (carry && !data) { for (let i = 0; i < 36; i++) p.inv[i] = carry.inv[i] ?? null; for (let i = 0; i < 4; i++) p.armor[i] = carry.armor[i] ?? null; p.offhand[0] = carry.offhand[0] ?? null; this.log(`[mp] ${name} brought ${carry.inv.filter(Boolean).length} stacks`); }
    s.teleportOnArrive = !handoff; s.handoff = handoff; s.attachedAt = Date.now();
    s.lastInvSig = ''; s.lastStatSig = '';
    // a hand-off is simulated at once: sections still generating only mean no collision checks and no
    // mob spawns there for a moment (the client keeps walking; nothing to wait for)
    if (handoff) { p.frozen = false; s.handoff = false; s.lastMoveTick = g.ticks - 20; this.arrived(s); return p; }
    // a returning player plays at once where they left: the client has its own terrain, the server's loads around
    // them in the background (no collision checks or spawns in a section until it is there)
    if (data) { p.frozen = false; s.teleportOnArrive = false; s.lastMoveTick = g.ticks - 20; s.arrivePending = true; }
    s.sendBig({ t: 'welcome', id: s.id, world: this.name, seed: g.meta.seed, siteRules: g.meta.siteRules || 0, genVersion: GEN_VERSION, op: s.op, dim: s.dim, time: g.time, ticks: g.ticks,
      player: p.serialize(), health: p.health, weather: this.weatherState(), flags: g.flags, dawnRestored: g.dawnRestored, worldSpawn: g.worldSpawn,
      mods: g.mods.manifest?.() || [], packs: (this.packs || []).map(({ id, name, file, hash }) => ({ id, name, file, hash })), wl: [...waterlogged], players: players || [...this.sessions.values()].filter(o => o.player && o !== s).map(o => o.name) });
    if (s.arrivePending) { s.arrivePending = false; g.correct(s, true); }   // "you are here": the same place as in the welcome
    return p;
  }
  leave(s) {
    if (!this.sessions.has(s.id)) return;
    this.sessions.delete(s.id);
    if (!s.player) return;
    this.game.removeSession(s);
    this.saveProfile(s);
    if (this.region) { this.region.emit({ t: 'left', sid: s.id, key: s.key, data: this.game.saveSession(s) }); return; }
    this.players[s.key].data = this.game.saveSession(s);
    try { this.store.savePlayers(this.players); } catch (e) { this.log('[mp] save players', e.message); }
    this.broadcast({ t: 'chat', text: `${s.name} left`, cls: 'sys' });
    this.log(`[mp] - ${s.name}`);
  }
  broadcast(o, except, filter) { const t = enc(o); if (this.region && !filter) { this.region.emit({ t: 'bcast', d: t, except: except?.id }); return; } for (const s of this.sessions.values()) if (s.player && s !== except && (!filter || filter(s))) s.send(t); }
  broadcastChat(text) { this.broadcast({ t: 'chat', text, cls: 'sys' }); }

  // ---------- client messages ----------
  message(s, m) {
    const g = this.game;
    switch (m.t) {
      case 'act': if (typeof m.a === 'string' && s.queue.length < 64) s.queue.push(m); break;
      case 'ack': s.queue.push({ ack: 1 }); break;   // in order with the moves around it
      case 'ping': s.send({ t: 'pong', c: m.c, tick: g.ticks }); if (typeof m.rtt === 'number') s.rtt = Math.round(m.rtt); break;
      case 'need': this.sendColumns(s, m); break;
      case 'sechash': this.checkSections(s, m); break;
      case 'pred': if (Array.isArray(m.list) && s.preds.length < 256) s.preds.push({ due: g.ticks + 10, dim: m.dim, list: m.list.slice(0, 4096) }); break;
      case 'ui': if (m.open) s.uiOpen = true; else if (!s.ui) s.uiOpen = false; break;
      case 'sync': this.sync(s, m); break;
      case 'chat': this.chat(s, String(m.text || '').slice(0, 256)); break;
      case 'respawn': if (s.player.dead) g.withSession(s, () => g.respawn()); break;
      // the in-game editor (src/editor): operators only, at most 16384 blocks a message, ids the server knows
      case 'wedit': {
        if (!s.op) { s.send({ t: 'chat', text: 'Only operators can use the editor here.', cls: 'sys' }); break; }
        const w = g.worlds[m.dim | 0], L = Array.isArray(m.list) ? m.list : [];
        if (!w || L.length > 4 * 16384 || L.length % 4) break;
        const list = [];
        for (let i = 0; i < L.length; i += 4) { const [x, y, z, b] = [L[i], L[i + 1], L[i + 2], L[i + 3]]; if ([x, y, z, b].every(Number.isInteger) && (b === 0 || ITEMS[b]?.isBlock || BLOCKS[b])) list.push([x, y, z, b]); }
        if (list.length) w.setMany(list);
        break;
      }
    }
  }
  sendColumns(s, m) {
    const w = this.game.worlds[m.dim | 0]; if (!w || !Array.isArray(m.cols)) return;
    const out = {};
    for (const c of m.cols.slice(0, 1024)) {
      if (!Array.isArray(c)) continue; const [cx, cz] = c;
      const ed = w.editsForColumn(cx | 0, cz | 0);
      out[cx + ',' + cz] = ed;
    }
    s.sendBig({ t: 'cols', dim: w.dim, cols: out });
  }
  // the client generated these sections itself: send back only the ones whose content differs from ours (the
  // stored terrain of a locked world made by an older generator, or anything else that drifted), whole
  checkSections(s, m) {
    const g = this.game, w = g.worlds[m.dim | 0]; if (!w || !Array.isArray(m.list)) return;
    const out = [];
    for (const e of m.list.slice(0, 2048)) {
      if (!Array.isArray(e)) continue;
      const [sk, h] = e; if (typeof sk !== 'string' || !/^-?\d+,-?\d+,-?\d+$/.test(sk)) continue;
      const [cx, cy, cz] = sk.split(',').map(Number);
      let get = null;
      const sec = w.chunks.get(cx + ',' + cz)?.secs.get(cy);
      if (sec) get = (i) => sec.get(i);
      else {
        const base = g.terrain?.get(w.dim, sk); if (!base) continue;   // never generated here: the client's own generator is the truth
        const ed = g.modified.get(w.dim + '|' + sk); if (ed instanceof Map) for (const [i, id] of ed) base.set(i, id);
        get = (i) => base.get(i);
      }
      if (sectionHash(get) !== (h >>> 0)) out.push([sk, packSection(get)]);
    }
    this.stats.sectionsChecked = (this.stats.sectionsChecked || 0) + m.list.length; this.stats.sectionsSent = (this.stats.sectionsSent || 0) + out.length;
    s.sendBig({ t: 'secfix', dim: w.dim, n: m.list.length, list: out });
  }
  chat(s, text) {
    if (!text) return;
    if (!text.startsWith('/')) { const now = Date.now(); if (now - (s.chatT || 0) < 700) return; s.chatT = now; this.broadcast({ t: 'chat', text: `<${s.name}> ${text}` }); return; }
    const [cmd, ...a] = text.slice(1).split(/\s+/), g = this.game, say = (t) => s.send({ t: 'chat', text: t, cls: 'sys' });
    if (cmd === 'who' || cmd === 'list') return say('Online: ' + [...this.sessions.values()].filter(o => o.player).map(o => o.name).join(', '));
    if (cmd === 'seed') return say('Seed: ' + g.meta.seed);
    if (!s.op) return say('Only operators can use /' + cmd + ' here. Try /who or /seed.');
    // /surface x z: stand on the ground at x z (load tests spread bots over the world with it)
    if (cmd === 'surface') { const x = +a[0], z = +a[1]; if (![x, z].every(Number.isFinite)) return say('/surface x z'); const h = g.gen.lodSample(s.dim, x, z).h; g.withSession(s, () => { const p = s.player; p.pos.set(Math.floor(x) + 0.5, Math.ceil(Math.max(h, g.gen.lodSample(s.dim, x, z).water ?? h)) + 1, Math.floor(z) + 0.5); p.prev.copy(p.pos); p.vel.set(0, 0, 0); p.frozen = true; }); return; }
    if (cmd === 'save') { const n = this.saveSync(); return say(`Saved (${n} regions).`); }
    if (cmd === 'kick') { const o = [...this.sessions.values()].find(o => o.key === String(a.join(' ')).toLowerCase()); if (o) { o.send({ t: 'err', why: 'kicked by ' + s.name }); o.conn.close(4003, 'kicked'); } return say(o ? 'Kicked ' + o.name : 'No such player'); }
    if (cmd === 'op') { const k = a.join(' ').toLowerCase(); if (this.players[k]) { this.players[k].op = true; for (const o of this.sessions.values()) if (o.key === k) o.op = true; } return say('Op: ' + k); }
    g.withSession(s, () => g.command(text));
  }
  // inventory (and an open block entity) from a closed or changed screen
  sync(s, m) {
    const g = this.game, p = s.player, A = (x, n) => Array.isArray(x) && x.length === n;
    const ui = s.ui, be = ui ? g.blockEntities.get(ui.k) : null;
    let ok = A(m.inv, 36) && A(m.armor, 4) && A(m.offhand, 1), why = ok ? '' : 'shape';
    const stacks = [...(m.inv || []), ...(m.armor || []), ...(m.offhand || []), m.cursor, ...(m.dropped || [])];
    if (ok) for (const st of stacks) if (st != null && !(typeof st === 'object' && ITEMS[st.id] && Number.isInteger(st.n) && st.n > 0 && st.n <= (ITEMS[st.id].maxStack || 64))) { ok = false; why = 'stack ' + JSON.stringify(st).slice(0, 80); break; }
    if (ok && m.be && (!ui || m.be.k !== ui.k || !be)) { ok = false; why = 'block entity not open'; }
    if (ok && p.mode !== 'creative') {
      const before = tally(p.inv, p.armor, p.offhand, s.cursor, be);
      const after = tally(m.inv, m.armor, m.offhand, m.cursor, m.be?.data, m.dropped);
      const crafts = (Array.isArray(m.crafts) ? m.crafts : []).slice(0, 512).filter(c => Array.isArray(c));
      const r = checkConservation(before, after, crafts, RECIPES);
      ok = r.ok; why = r.why;
      if (ok) for (const [id] of crafts) p.known?.add(id);
    }
    if (ok) {
      g.saveDirty = true;
      for (let i = 0; i < 36; i++) p.inv[i] = clone(m.inv[i]);
      for (let i = 0; i < 4; i++) p.armor[i] = clone(m.armor[i]);
      p.offhand[0] = clone(m.offhand[0]);
      s.cursor = clone(m.cursor) || null;
      if (m.be && be) { const tick = !!BE_TICK[be.type] || be.type === 'kiln'; for (const [k, v] of Object.entries(m.be.data || {})) if (k !== 'type' && !(tick && typeof v === 'number')) be[k] = clone(v); }
      if (m.dropped?.length) g.withSession(s, () => { g.poseCamera(p); for (const st of m.dropped) g.dropStack(clone(st)); });
    } else { this.stats.rejectedSyncs++; s.send({ t: 'toast', text: 'The server kept your previous inventory.' }); this.log(`[mp] sync rejected for ${s.name}: ${why}`); }
    if (m.close) {
      if (s.cursor) { const { id, n, ...extra } = s.cursor; const left = p.give(id, n, Object.keys(extra).length ? extra : null); if (left) g.withSession(s, () => g.dropStack({ ...s.cursor, n: left })); s.cursor = null; }
      if (ui) g.beLocks.delete(ui.k);
      s.ui = null; s.uiOpen = false;
    }
    s.send({ t: 'inv', inv: p.inv, armor: p.armor, offhand: p.offhand, ok, why: ok ? undefined : why });
    if (be) s.send({ t: 'be', k: ui.k, be });
    s.lastInvSig = JSON.stringify([p.inv, p.armor, p.offhand]);
  }

  // ---------- per tick ----------
  step() {
    const g = this.game, R = this.region;
    if (!R) for (const s of this.sessions.values()) s.conn.cork?.();
    try { this.stepInner(); } finally { if (!R) for (const s of this.sessions.values()) s.conn.uncork?.(); }
  }
  stepInner() {
    const g = this.game, R = this.region;
    try { g.tick(); } catch (e) { this.stats.tickErrors = (this.stats.tickErrors || 0) + 1; if (this.stats.tickErrors < 5 || this.stats.tickErrors % 1000 === 0) this.log('[mp] tick error', e.stack || e); }   // a broken behaviour must not silence the network
    this.stats.ticks++;
    // block edits of this tick: one binary batch per realm (region mode: the gateway routes them)
    for (const w of g.worlds) {
      if (!w.outbox.length) continue;
      const list = w.outbox; w.outbox = [];
      if (R) { const flat = []; for (const e of list) flat.push(e[0], e[1], e[2], e[3]); R.emit({ t: 'edits', dim: w.dim, list: flat }); continue; }
      for (const s of this.sessions.values()) {
        if (!s.player || s.dim !== w.dim) continue;
        const RR = (s.rd + 2) * 16, px = s.player.pos.x, pz = s.player.pos.z, flat = [];
        for (const [x, y, z, b] of list) if (Math.abs(x - px) <= RR && Math.abs(z - pz) <= RR) flat.push(x, y, z, b);
        if (flat.length) s.send(encodeEdits(w.dim, flat));
      }
    }
    if (this.wlOut.length) { this.broadcast({ t: 'wl', cells: this.wlOut }); this.wlOut = []; }
    const snap = g.ticks % 2 === 0, grid = snap ? this.entityGrid() : null;
    for (const s of this.sessions.values()) {
      if (!s.player) continue;
      this.checkPreds(s);
      if (g.ticks % 2 === 1) this.pushPlayer(s);
      if (snap) this.sendSnap(s, grid[s.dim]);
    }
    if (R) {
      if (g.ticks % 2 === 0 && this.sessions.size) {   // where everyone is: the gateway does player-to-player visibility
        const pos = [];
        for (const s of this.sessions.values()) { if (!s.player) continue; const p = s.player, c = s.ctx; pos.push(s.id, s.dim, +p.pos.x.toFixed(3), +p.pos.y.toFixed(3), +p.pos.z.toFixed(3), +p.yaw.toFixed(3), +p.pitch.toFixed(3), (p.hurtTime > 0 ? EF.hurt : 0) | (p.dead ? EF.dead : 0) | (p.onGround ? EF.ground : 0) | (p.sneak ? EF.sneak : 0) | (c.swing > 0 ? EF.swing : 0) | (p.burnT > 0 ? EF.burning : 0), +p.health.toFixed(1)); }
        R.emit({ t: 'pos', list: pos });
      }
      if (g.ticks % 10 === 5) this.checkHandoffs();
      if (g.ticks % 20 === 0 && R.index === 0) R.emit({ t: 'time', time: g.time, ticks: g.ticks, weather: this.weatherState(), dawn: g.dawnRestored });
    } else if (g.ticks % 20 === 0) this.broadcast({ t: 'time', time: g.time, ticks: g.ticks, weather: this.weatherState(), dawn: g.dawnRestored });
    if (g.ticks % 20 === 10) { this.store.flushLog(); g.terrain?.flush(); }
    if (!R && Date.now() - this.lastBackup > this.backupEveryMs) { this.lastBackup = Date.now(); try { this.saveSync(); const b = backupWorld(this.dir, this.backupDir, 'hourly'); if (b) this.log(`[mp] backup ${b}`); } catch (e) { this.log('[mp] backup failed', e.message); } }
    if (g.ticks % this.autosaveTicks === 0 && (g.saveDirty || this.sessions.size)) { const a = performance.now(); this.saveSync(); this.log(`[mp] autosave ${(performance.now() - a).toFixed(0)} ms`); }
  }
  // region mode: a player more than 4 blocks into a cell another server owns moves there
  checkHandoffs() {
    const R = this.region, g = this.game;
    for (const s of [...this.sessions.values()]) {
      const p = s.player; if (!p || p.frozen || p.dead || s.uiOpen) continue;
      const to = ownerOf(s.dim, p.pos.x, p.pos.z, R.cell, R.count);
      if (to === R.index) continue;
      const ok = [[4, 0], [-4, 0], [0, 4], [0, -4]].every(([dx, dz]) => ownerOf(s.dim, p.pos.x + dx, p.pos.z + dz, R.cell, R.count) === to);
      if (!ok) continue;
      // the client forgets this server's mobs and drops; the next server sends its own
      const b = new SnapBuilder(g.ticks, s.base); b.prune(new Set()); if (b.n) s.send(b.finish());
      this.sessions.delete(s.id);
      g.removeSession(s);
      R.emit({ t: 'handoff', sid: s.id, to, at: Date.now(), info: { name: s.name, key: s.key, op: s.op, rd: s.rd, data: g.saveSession(s), lastInvSig: s.lastInvSig, lastStatSig: s.lastStatSig } });
    }
  }
  arrived(s) { if (this.region && s.attachedAt) this.region.emit({ t: 'arrived', sid: s.id, at: Date.now() }); }
  // the gateway relays edits applied by other region servers
  remoteEdits(dim, flat) { const w = this.game.worlds[dim]; if (!w) return; const list = []; for (let i = 0; i + 3 < flat.length; i += 4) list.push([flat[i], flat[i + 1], flat[i + 2], flat[i + 3]]); w.setMany(list, { remote: true }); }
  weatherState() { const ws = this.game.systems.find(s => s.name === 'weather'); try { return ws?.save?.() || null; } catch { return null; } }
  pushPlayer(s) {
    const p = s.player;
    if (!s.uiOpen) {
      const inv = JSON.stringify([p.inv, p.armor, p.offhand]);
      if (inv !== s.lastInvSig) { s.lastInvSig = inv; s.send({ t: 'inv', inv: p.inv, armor: p.armor, offhand: p.offhand }); }
    }
    const st = { h: +p.health.toFixed(2), f: p.food, s: +p.saturation.toFixed(2), a: p.air, xp: +p.xp.toFixed(2), lv: p.level, mode: p.mode, dead: p.dead ? 1 : 0, fx: p.fx.serialize?.(), spawn: p.spawn, burn: p.burnT > 0 ? 1 : 0 };
    const sig = JSON.stringify(st);
    if (sig !== s.lastStatSig) { s.lastStatSig = sig; s.send(Object.assign({ t: 'st' }, st)); }
  }
  // the client's own predicted edits, checked once the server has acted on the same input
  checkPreds(s) {
    if (!s.preds.length || s.preds[0].due > this.game.ticks) return;
    const fix = [];
    while (s.preds.length && s.preds[0].due <= this.game.ticks) {
      const pr = s.preds.shift(); if (pr.dim !== s.dim) continue;
      const w = this.game.worlds[pr.dim];
      for (const e of pr.list) { if (!Array.isArray(e)) continue; const [x, y, z, b] = e, cur = w.get(x, y, z); if (cur >= 0 && cur !== b) fix.push(x | 0, y | 0, z | 0, cur); }
    }
    if (fix.length) { this.stats.corrections += fix.length / 4; s.send({ t: 'set', dim: s.dim, list: fix }); }
  }
  entId(o) { let id = this.entIds.get(o); if (!id) this.entIds.set(o, id = this.idBase + this.nextEnt++); return id; }
  // every visible thing per realm as snapshot records, in a 32-block grid for the per-client queries
  entityGrid() {
    const g = this.game, out = [new Map(), new Map(), new Map()], C = 32;
    const put = (d, e) => { const k = Math.floor(e.x / C) + ',' + Math.floor(e.z / C); let a = out[d].get(k); if (!a) out[d].set(k, a = []); a.push(e); };
    for (let d = 0; d < 3; d++) {
      const E = g.ents[d];
      if (!E.list.length && !E.drops.length && !E.projectiles.length && !this.sessions.size) continue;
      for (const e of E.list) put(d, { id: this.idBase + e.id, kind: KIND.mob, type: e.type, x: e.pos.x, y: e.pos.y, z: e.pos.z, yaw: e.yaw, pitch: 0, hp: e.health,
        flags: (e.hurt > 0 ? EF.hurt : 0) | (e.dead ? EF.dead : 0) | (e.onGround ? EF.ground : 0) | (e.age < 0 ? EF.baby : 0) | (e.burn > 0 ? EF.burning : 0) | (e.attackAnim > 0 ? EF.swing : 0) | (e.ai?.fuse > 0 ? EF.fuse : 0) });
      for (const dr of E.drops) put(d, { id: this.entId(dr), kind: KIND.drop, type: String(dr.id), x: dr.pos.x, y: dr.pos.y, z: dr.pos.z, yaw: 0, hp: 0, flags: 0, n: Math.min(255, dr.n) });
      for (const pr of E.projectiles) { const v = pr.vel; put(d, { id: this.entId(pr), kind: KIND.proj, type: pr.kind, x: pr.pos.x, y: pr.pos.y, z: pr.pos.z, yaw: Math.atan2(-v.x, -v.z), pitch: Math.atan2(v.y, Math.hypot(v.x, v.z)), hp: 0, flags: pr.stuck ? EF.ground : 0 }); }
    }
    if (!this.region) for (const s of this.sessions.values()) {   // players (region mode: the gateway sends players)
      if (!s.player) continue;
      const p = s.player, c = s.ctx;
      put(s.dim, { id: PLAYER_ID0 + s.id, kind: KIND.player, type: s.name, x: p.pos.x, y: p.pos.y, z: p.pos.z, yaw: p.yaw, pitch: p.pitch, hp: p.health,
        flags: (p.hurtTime > 0 ? EF.hurt : 0) | (p.dead ? EF.dead : 0) | (p.onGround ? EF.ground : 0) | (p.sneak ? EF.sneak : 0) | (c.swing > 0 ? EF.swing : 0) | (p.burnT > 0 ? EF.burning : 0), self: s });
    }
    return out;
  }
  sendSnap(s, grid) {
    const b = new SnapBuilder(this.game.ticks, s.base), seen = new Set(), p = s.player.pos, R = this.entityRadius, R2 = R * R, PR = Math.min(s.rd * 16, 256), PR2 = PR * PR, C = 32;
    const reach = Math.ceil(Math.max(R, this.region ? 0 : PR) / C), cx = Math.floor(p.x / C), cz = Math.floor(p.z / C);
    for (let dz = -reach; dz <= reach; dz++) for (let dx = -reach; dx <= reach; dx++) {
      const a = grid.get((cx + dx) + ',' + (cz + dz)); if (!a) continue;
      for (const e of a) {
        if (e.self === s) continue;
        const d2 = (e.x - p.x) ** 2 + (e.z - p.z) ** 2;
        if (d2 > (e.kind === KIND.player ? PR2 : R2) || Math.abs(e.y - p.y) > 96) continue;
        seen.add(e.id); b.put(e);
      }
    }
    b.prune(seen);
    if (b.n) s.send(b.finish());
  }
  hookWaterlogged() {
    const S = waterlogged; if (S._mpHooked) return; S._mpHooked = true;
    const add = S.add.bind(S), del = S.delete.bind(S);
    S.add = (k) => { if (!S.has(k)) this.wlOut.push([k, 1]); return add(k); };
    S.delete = (k) => { if (S.has(k)) this.wlOut.push([k, 0]); return del(k); };
  }
}
