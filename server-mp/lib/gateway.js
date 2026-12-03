// Gateway: the scalable front of the multiplayer server. It owns the sockets, logins and the player
// registry, and hands each player to the region server (a worker thread, region-worker.js) that owns
// the cell they stand in. Region servers simulate; the gateway routes:
//   - client frames -> the player's region server (batched per event-loop turn);
//   - block edits from any region -> the clients whose view reaches them (area-of-interest grid of
//     64-block cells), as one binary EDITS batch per client per tick, and -> every other region server
//     (they keep a full copy of the edits, so terrain at their borders is right);
//   - player positions -> other players' snapshots (10 Hz, nearest 32 every time, up to 200 more at
//     2 Hz: far players are coarse) - this works across region borders because the gateway sees everyone;
//   - hand-offs: a player crossing into another server's cell is serialised by the old server and
//     attached to the new one; latency is measured from detach to the new server simulating them;
//   - chat and global state (time, weather, joins) as a small pub-sub to everyone.
// Mobs and drops near a border are seen only from the server that owns the viewer (documented limit).
import http from 'node:http';
import path from 'node:path';
import os from 'node:os';
import { Worker } from 'node:worker_threads';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { attachWebSocket } from './ws.js';
import { WorldStore } from './persist.js';
import { GEN_VERSION } from '../../src/worldgen.js';
import { PROTO, KIND, SnapBuilder, encodeEdits, enc, dec } from '../../src/net/protocol.js';
import { SITE_RULES_NOW } from '../../src/siterules.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const NAME_RE = /^[A-Za-z0-9_\- ]{1,16}$/;
const hashToken = (t) => createHash('sha256').update('emberwild-mp:' + t).digest('hex');
export const PLAYER_ID0 = 0xF0000000;
export const ownerOf = (dim, x, z, cell, count) => { if (count <= 1) return 0; const a = Math.floor(x / cell), b = Math.floor(z / cell); const h = (Math.imul(a, 73856093) ^ Math.imul(b, 19349663) ^ Math.imul(dim + 1, 83492791)) >>> 0; return h % count; };
const AOI = 64;
const ring = (n) => ({ a: new Float64Array(n), i: 0, push(v) { this.a[this.i++ % n] = v; }, q(f) { const k = Math.min(this.i, n); if (!k) return null; const s = Array.from(this.a.subarray(0, k)).sort((x, y) => x - y); return +s[Math.min(k - 1, Math.floor(f * k))].toFixed(2); } });

export class Gateway {
  constructor({ dir, name = 'world', seed = '42', mode = 'survival', host = '127.0.0.1', port = 8766, password = '', ops = [], workers = Math.max(1, Math.min(8, os.availableParallelism() - 1)), cell = 256, simR = 3, vr = 1, log = console.log, autosaveTicks = 1200, genThreads = 1 } = {}) {
    this.dir = dir || path.resolve('server-mp/worlds', name);
    Object.assign(this, { name, seed, mode, host, port, password, log, W: workers, cell, simR, vr, autosaveTicks, genThreads });
    this.opsAll = ops.includes('*'); this.ops = new Set(ops.map(s => s.toLowerCase()));
    this.store = new WorldStore(this.dir);
    if (!this.store.exists()) this.store.saveMeta({ name, seed: String(seed), mode, created: Date.now(), genVersion: GEN_VERSION, siteRules: SITE_RULES_NOW });
    this.meta = this.store.loadMeta();
    this.players = this.store.loadPlayers();
    this.sessions = new Map(); this.nextId = 1;
    this.grid = [new Map(), new Map(), new Map()];       // AOI cell -> Set(session), per realm
    this.pgrid = [new Map(), new Map(), new Map()];      // 32-block cells for player visibility
    this.inQ = []; this.inT = [];
    this.stats = { started: Date.now(), handoffs: 0, edits: 0, editBatches: 0, bytesIn: 0, bytesOut: 0, chat: 0 };
    this.handoffMs = ring(2000); this.handoffPending = new Map();
    this.wstatus = [];
  }
  async start() {
    const ready = [];
    this.workers = [];
    for (let i = 0; i < this.W; i++) {
      const w = new Worker(path.join(HERE, 'region-worker.js'), { workerData: { index: i, count: this.W, cell: this.cell, dir: this.dir, name: this.name, simR: this.simR, vr: this.vr, autosaveTicks: this.autosaveTicks, genThreads: this.genThreads } });
      this.workers.push(w); this.inQ.push([]); this.inT.push([]);
      ready.push(new Promise((ok, bad) => { w.once('error', bad); w.on('message', (m) => { if (m.t === 'ready') { this.worldSpawn = this.worldSpawn || m.worldSpawn; ok(); } else this.fromWorker(i, m); }); }));
      w.on('error', (e) => this.log('[gw] worker', i, 'error', e.stack || e));
      w.on('exit', (c) => { if (!this.stopping) this.log('[gw] worker', i, 'exited', c); });
    }
    await Promise.all(ready);
    this.http = http.createServer((req, res) => this.httpRequest(req, res));
    attachWebSocket(this.http, { path: '/mp', onConnection: (c) => this.connect(c), maxPayload: 1 << 20 });
    await new Promise((ok, bad) => { this.http.once('error', bad); this.http.listen(this.port, this.host, ok); });
    this.port = this.http.address().port;
    this.snapTimer = setInterval(() => this.playerSnaps(), 100);
    this.statusTimer = setInterval(() => { for (const w of this.workers) w.postMessage({ t: 'status' }); }, 2000);
    this.saveTimer = setInterval(() => this.savePlayers(), 30000);
    this.log(`[gw] ${this.name} (seed ${this.meta.seed}) on ws://${this.host}:${this.port}/mp, ${this.W} region servers, cells of ${this.cell} blocks`);
    return this;
  }
  async stop() {
    if (this.stopping) return; this.stopping = true;
    clearInterval(this.snapTimer); clearInterval(this.statusTimer); clearInterval(this.saveTimer);
    for (const s of this.sessions.values()) { s.conn.close(1001, 'server stopping'); s.conn.socket.destroy(); }
    await Promise.all(this.workers.map((w, i) => new Promise(r => { const t = setTimeout(r, 10000); t.unref(); w.on('message', (m) => { if (m.t === 'stopped') { clearTimeout(t); r(); } }); w.postMessage({ t: 'stop' }); })));
    this.savePlayers();
    await Promise.all(this.workers.map(w => w.terminate()));
    if (this.http) { this.http.closeAllConnections?.(); await new Promise(r => { const t = setTimeout(r, 2000); t.unref(); this.http.close(() => { clearTimeout(t); r(); }); }); }
    this.log('[gw] stopped, world saved');
  }
  savePlayers() { try { this.store.savePlayers(this.players); } catch (e) { this.log('[gw] save players', e.message); } }

  // ---------- clients ----------
  connect(conn) {
    const s = { id: this.nextId++, conn, worker: -1, pos: null, dim: 0, pbase: new Map(), coarse: new Set(), chatT: 0, cellK: null, pcellK: null };
    this.sessions.set(s.id, s);
    const deadline = setTimeout(() => { if (!s.key) conn.close(4000, 'join timeout'); }, 10000); deadline.unref?.();
    conn.on('message', (d, bin) => {
      try {
        if (!s.key) { if (!bin) { const m = dec(d); if (m?.t === 'join') this.join(s, m); } return; }
        if (!bin && d.includes('"chat"')) { const m = dec(d); if (m?.t === 'chat' && this.chat(s, String(m.text || '').slice(0, 256))) return; }
        this.toWorker(s.worker, s.id, bin ? d.slice() : d);
      } catch (e) { this.log('[gw] message', e.stack || e); }
    });
    conn.on('close', () => this.leave(s));
  }
  join(s, m) {
    const fail = (why) => { s.conn.send(enc({ t: 'err', why })); s.conn.close(4001, why); };
    if (m.proto !== PROTO) return fail(`protocol ${m.proto} != server ${PROTO}; reload the page`);
    if (this.password && m.pass !== this.password) return fail('wrong server password');
    const name = String(m.name || '').trim(), token = String(m.token || '');
    if (!NAME_RE.test(name)) return fail('name: 1-16 letters, digits, space, _ or -');
    if (token.length < 8 || token.length > 128) return fail('bad token');
    const key = name.toLowerCase(), th = hashToken(token);
    let rec = this.players[key];
    if (rec && rec.tokenHash !== th) return fail(`the name ${name} belongs to someone else on this server`);
    for (const o of this.sessions.values()) if (o !== s && o.key === key) { o.conn.send(enc({ t: 'err', why: 'you joined from somewhere else' })); o.conn.close(4002, 'replaced'); this.leave(o); }
    if (!rec) rec = this.players[key] = { name, tokenHash: th, created: Date.now(), data: null };
    const op = this.opsAll || this.ops.has(key) || rec.op === true || (this.ops.size === 0 && Object.keys(this.players).length === 1);
    rec.op = op || rec.op;
    s.key = key; s.name = name; s.rd = Math.max(2, Math.min(32, m.rd | 0 || 8));
    const d = rec.data, pos = d?.pos || this.worldSpawn;
    s.dim = d?.dim || 0; s.pos = { x: pos[0], y: pos[1], z: pos[2], yaw: 0, pitch: 0, flags: 0, hp: 20 };
    s.worker = ownerOf(s.dim, pos[0], pos[2], this.cell, this.W);
    this.workers[s.worker].postMessage({ t: 'attach', sid: s.id, info: { name, key, op, rd: s.rd, data: d, players: this.onlineNames(50, s) } });
    this.place(s);
    this.broadcast(enc({ t: 'chat', text: `${name} joined`, cls: 'sys' }), s);
  }
  onlineNames(n, except) { const out = []; for (const o of this.sessions.values()) { if (o.key && o !== except) out.push(o.name); if (out.length >= n) break; } return out; }
  leave(s) {
    if (!this.sessions.has(s.id)) return;
    this.sessions.delete(s.id);
    this.unplace(s);
    if (!s.key) return;
    this.flushIn();
    if (s.worker >= 0) this.workers[s.worker].postMessage({ t: 'gone', sid: s.id });
    this.broadcast(enc({ t: 'chat', text: `${s.name} left`, cls: 'sys' }));
  }
  chat(s, text) {
    if (!text) return true;
    const say = (t) => s.conn.send(enc({ t: 'chat', text: t, cls: 'sys' }));
    if (!text.startsWith('/')) {
      const now = Date.now(); if (now - s.chatT < 1000) { say('One message a second, please.'); return true; }
      s.chatT = now; this.stats.chat++;
      this.broadcast(enc({ t: 'chat', text: `<${s.name}> ${text}` })); return true;
    }
    const [cmd, ...a] = text.slice(1).split(/\s+/);
    if (cmd === 'who' || cmd === 'list') { const n = [...this.sessions.values()].filter(o => o.key); say(`Online (${n.length}): ` + n.slice(0, 60).map(o => o.name).join(', ') + (n.length > 60 ? ' ...' : '')); return true; }
    const op = this.players[s.key]?.op || this.opsAll;
    if (cmd === 'kick' && op) { const o = [...this.sessions.values()].find(o => o.key === a.join(' ').toLowerCase()); if (o) { o.conn.send(enc({ t: 'err', why: 'kicked by ' + s.name })); o.conn.close(4003, 'kicked'); } say(o ? 'Kicked ' + o.name : 'No such player'); return true; }
    if (cmd === 'op' && op) { const k = a.join(' ').toLowerCase(); if (this.players[k]) this.players[k].op = true; say('Op: ' + k); return true; }
    return false;   // game commands run on the player's region server
  }
  broadcast(d, except) { for (const o of this.sessions.values()) if (o.key && o !== except && o.conn.open) o.conn.send(d); }
  toWorker(i, sid, d) {
    if (i < 0) return;
    const q = this.inQ[i]; q.push(sid, d);
    if (typeof d !== 'string') this.inT[i].push(d.buffer);
    if (!this.inScheduled) { this.inScheduled = true; setImmediate(() => this.flushIn()); }
  }
  flushIn() {
    this.inScheduled = false;
    for (let i = 0; i < this.workers.length; i++) { if (!this.inQ[i].length) continue; this.workers[i].postMessage({ t: 'in', items: this.inQ[i] }, this.inT[i]); this.inQ[i] = []; this.inT[i] = []; }
  }

  // ---------- area of interest ----------
  place(s) {
    if (!s.pos) return;
    const k = s.dim + ':' + Math.floor(s.pos.x / AOI) + ',' + Math.floor(s.pos.z / AOI);
    if (k !== s.cellK) { this.unplace(s); const g = this.grid[s.dim]; let set = g.get(k); if (!set) g.set(k, set = new Set()); set.add(s); s.cellK = k; s.cellDim = s.dim; }
    const pk = Math.floor(s.pos.x / 32) + ',' + Math.floor(s.pos.z / 32);
    if (pk !== s.pcellK || s.pcellDim !== s.dim) { this.unplaceP(s); const g = this.pgrid[s.dim]; let a = g.get(pk); if (!a) g.set(pk, a = new Set()); a.add(s); s.pcellK = pk; s.pcellDim = s.dim; }
  }
  unplace(s) { if (s.cellK) { const set = this.grid[s.cellDim].get(s.cellK); if (set) { set.delete(s); if (!set.size) this.grid[s.cellDim].delete(s.cellK); } s.cellK = null; } this.unplaceP(s); }
  unplaceP(s) { if (s.pcellK) { const g = this.pgrid[s.pcellDim], a = g.get(s.pcellK); if (a) { a.delete(s); if (!a.size) g.delete(s.pcellK); } s.pcellK = null; } }
  routeEdits(dim, list, from) {
    this.stats.edits += list.length / 4; this.stats.editBatches++;
    for (let i = 0; i < this.workers.length; i++) if (i !== from) this.workers[i].postMessage({ t: 'edits', dim, list });
    // per client: every edit within (its view + 2 chunks)
    const per = new Map(), g = this.grid[dim], seenCell = new Map();
    for (let i = 0; i + 3 < list.length; i += 4) {
      const x = list[i], z = list[i + 2], cx = Math.floor(x / AOI), cz = Math.floor(z / AOI), ck = cx + ',' + cz;
      let near = seenCell.get(ck);
      if (!near) {   // clients in AOI cells up to 34 chunks away (the largest view), filtered per client below
        near = [];
        for (let dz = -9; dz <= 9; dz++) for (let dx = -9; dx <= 9; dx++) { const set = g.get(dim + ':' + (cx + dx) + ',' + (cz + dz)); if (set) for (const s of set) near.push(s); }
        seenCell.set(ck, near);
      }
      for (const s of near) {
        const R = (s.rd + 2) * 16;
        if (Math.abs(x - s.pos.x) > R || Math.abs(z - s.pos.z) > R) continue;
        let a = per.get(s); if (!a) per.set(s, a = []); a.push(x, list[i + 1], z, list[i + 3]);
      }
    }
    for (const [s, a] of per) if (s.conn.open) s.conn.send(encodeEdits(dim, a));
  }
  // other players: nearest 32 every 100 ms, up to 200 more within view every 500 ms
  playerSnaps() {
    this.snapRound = (this.snapRound || 0) + 1;
    const coarseRound = this.snapRound % 5 === 0, C = 32;
    for (const s of this.sessions.values()) {
      if (!s.key || !s.pos || !s.conn.open) continue;
      const R = Math.min(s.rd * 16, 192), r = Math.ceil(R / C), cx = Math.floor(s.pos.x / C), cz = Math.floor(s.pos.z / C), g = this.pgrid[s.dim], near = [];
      for (let dz = -r; dz <= r; dz++) for (let dx = -r; dx <= r; dx++) {
        const a = g.get((cx + dx) + ',' + (cz + dz)); if (!a) continue;
        for (const o of a) { if (o === s) continue; const d2 = (o.pos.x - s.pos.x) ** 2 + (o.pos.z - s.pos.z) ** 2; if (d2 <= R * R && Math.abs(o.pos.y - s.pos.y) < 128) near.push([d2, o]); }
      }
      if (!near.length && !s.pbase.size) continue;
      near.sort((a, b) => a[0] - b[0]);
      const b = new SnapBuilder(0, s.pbase), seen = new Set();
      const rec = (o) => ({ id: PLAYER_ID0 + o.id, kind: KIND.player, type: o.name, x: o.pos.x, y: o.pos.y, z: o.pos.z, yaw: o.pos.yaw, pitch: o.pos.pitch, hp: o.pos.hp, flags: o.pos.flags });
      for (let i = 0; i < near.length && i < 232; i++) {
        const o = near[i][1], id = PLAYER_ID0 + o.id;
        if (i < 32 || coarseRound) { b.put(rec(o)); seen.add(id); }
        else if (s.pbase.has(id)) seen.add(id);   // coarse: keep until its next turn
      }
      b.prune(seen);
      if (b.n) s.conn.send(b.finish());
    }
  }

  // ---------- region servers ----------
  fromWorker(i, m) {
    if (m.t === 'batch') {
      const f = m.frames, corked = new Set();
      for (let k = 0; k < f.length; k += 2) { const s = this.sessions.get(f[k]); if (s?.conn.open && s.worker === i) { if (!corked.has(s)) { corked.add(s); s.conn.cork(); } s.conn.send(f[k + 1]); } }
      for (const x of m.msgs) this.fromWorker(i, x);
      for (const s of corked) s.conn.uncork();
      return;
    }
    switch (m.t) {
      case 'edits': this.routeEdits(m.dim, m.list, i); break;
      case 'pos': {
        const L = m.list;
        for (let k = 0; k < L.length; k += 9) {
          const s = this.sessions.get(L[k]); if (!s || s.worker !== i) continue;
          s.dim = L[k + 1]; s.pos = { x: L[k + 2], y: L[k + 3], z: L[k + 4], yaw: L[k + 5], pitch: L[k + 6], flags: L[k + 7], hp: L[k + 8] };
          this.place(s);
        }
        break;
      }
      case 'handoff': {
        const s = this.sessions.get(m.sid);
        if (!s) break;
        s.worker = m.to; this.stats.handoffs++; this.handoffPending.set(m.sid, m.at);
        this.workers[m.to].postMessage({ t: 'attach', sid: m.sid, info: { ...m.info, handoff: true } });
        if (this.players[m.info.key]) this.players[m.info.key].data = m.info.data;
        break;
      }
      case 'arrived': { const t0 = this.handoffPending.get(m.sid); if (t0) { this.handoffMs.push(m.at - t0); this.handoffPending.delete(m.sid); } break; }
      case 'left': case 'save': if (this.players[m.key]) this.players[m.key].data = m.data; break;
      case 'bcast': for (const o of this.sessions.values()) if (o.key && o.id !== m.except && o.conn.open) o.conn.send(m.d); break;
      case 'time': {
        const d = enc({ t: 'time', time: m.time, ticks: m.ticks, weather: m.weather, dawn: m.dawn });
        this.broadcast(d);
        for (let k = 1; k < this.workers.length; k++) this.workers[k].postMessage({ t: 'settime', time: m.time, weather: m.weather, dawn: m.dawn });
        break;
      }
      case 'close': { const s = this.sessions.get(m.sid); if (s) s.conn.close(m.code || 4000, m.why || ''); break; }
      case 'status': this.wstatus[m.index] = m.s; break;
      case 'log': this.log(m.msg); break;
    }
  }
  httpRequest(req, res) {
    const url = new URL(req.url, 'http://x');
    if (url.pathname === '/status' || url.pathname === '/') { res.writeHead(200, { 'content-type': 'application/json', 'access-control-allow-origin': '*' }); res.end(JSON.stringify(this.status())); return; }
    res.writeHead(404); res.end();
  }
  status() {
    const mem = process.memoryUsage();
    let bin = 0, bout = 0, n = 0; for (const s of this.sessions.values()) if (s.key) { n++; bin += s.conn.bytesIn; bout += s.conn.bytesOut; }
    return { world: this.name, seed: this.meta.seed, mode: 'gateway', regions: this.W, cell: this.cell, players: n, uptimeS: Math.round((Date.now() - this.stats.started) / 1000),
      rssMB: +(mem.rss / 1e6).toFixed(1), kbIn: +(bin / 1024).toFixed(1), kbOut: +(bout / 1024).toFixed(1),
      handoffs: this.stats.handoffs, handoffMs: { p50: this.handoffMs.q(0.5), p99: this.handoffMs.q(0.99) }, edits: this.stats.edits, chat: this.stats.chat, workers: this.wstatus };
  }
}
