// MPServer: WebSocket front of the HeadlessGame. 20 Hz tick; per tick it applies queued client input,
// steps the simulation and sends each client what concerns it: block edits near it, its inventory /
// stats when they change, entity snapshots (10 Hz, interest radius, delta compressed), time and
// weather (1 Hz), chat. Authority: the server replays every client action through the game code; a
// client only predicts. See src/net/protocol.js for the wire format.
import http from 'node:http';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { attachWebSocket } from './ws.js';
import { HeadlessGame, BE_UI } from './game.js';
import { WorldStore } from './persist.js';
import { ITEMS } from '../../src/blocks.js';
import { RECIPES } from '../../src/recipes.js';
import { BE_TICK } from '../../src/registry.js';
import { waterlogged } from '../../src/fluids.js';
import { GEN_VERSION } from '../../src/worldgen.js';
import { PROTO, MSG, KIND, EF, MF, SnapBuilder, decodeMove, enc, dec, tally, checkConservation } from '../../src/net/protocol.js';

const TICK_MS = 50;
const NAME_RE = /^[A-Za-z0-9_\- ]{1,16}$/;
const hashToken = (t) => createHash('sha256').update('emberwild-mp:' + t).digest('hex');
const clone = (o) => (o == null ? o : JSON.parse(JSON.stringify(o)));

export class MPServer {
  constructor({ dir, name = 'world', seed = '42', mode = 'survival', host = '127.0.0.1', port = 8766, password = '', ops = [], log = console.log, autosaveTicks = 1200, entityRadius = 80, simR = 4 } = {}) {
    this.dir = dir || path.resolve('server-mp/worlds', name);
    Object.assign(this, { name, host, port, password, log, autosaveTicks, entityRadius, simR });
    this.ops = new Set(ops.map(s => s.toLowerCase()));
    this.store = new WorldStore(this.dir);
    const meta = this.store.loadMeta(), fresh = !meta;
    let modified = fresh ? new Map() : this.store.loadEdits();
    if (meta && (meta.genVersion ?? 0) !== GEN_VERSION) { log(`[mp] generator changed (${meta.genVersion} -> ${GEN_VERSION}): terrain edits dropped, players kept`); modified = new Map(); meta.be = {}; meta.schedByDim = {}; meta.worldSpawn = null; }
    this.game = new HeadlessGame({ meta: meta || { name, seed: String(seed), mode, created: Date.now() }, modified, log });
    this.game.server = this;
    this.players = this.store.loadPlayers();
    this.sessions = new Map();      // id -> session
    this.nextId = 1;
    this.entIds = new WeakMap(); this.nextEnt = 1_000_000;
    this.wlOut = [];
    this.stats = { started: Date.now(), ticks: 0, overruns: 0, maxTickMs: 0, bytesOut: 0, bytesIn: 0, rejectedMoves: 0, rejectedSyncs: 0, corrections: 0 };
    this.hookWaterlogged();
    if (fresh) this.saveSync();
  }

  // ---------- lifecycle ----------
  async start() {
    this.http = http.createServer((req, res) => this.httpRequest(req, res));
    attachWebSocket(this.http, { path: '/mp', onConnection: (c, req) => this.connect(c, req), maxPayload: 1 << 20 });
    await new Promise((ok, bad) => { this.http.once('error', bad); this.http.listen(this.port, this.host, ok); });
    this.port = this.http.address().port;
    this.running = true; this.t0 = performance.now(); this.n = 0;
    const loop = () => {
      if (!this.running) return;
      const a = performance.now();
      try { this.step(); } catch (e) { this.log('[mp] tick error', e.stack || e); }
      const ms = performance.now() - a;
      this.stats.maxTickMs = Math.max(this.stats.maxTickMs, ms); if (ms > TICK_MS) this.stats.overruns++;
      this.n++;
      let next = this.t0 + this.n * TICK_MS - performance.now();
      if (next < -1000) { this.t0 = performance.now(); this.n = 0; next = 0; }   // far behind: do not try to catch up
      this.timer = setTimeout(loop, Math.max(0, next));
    };
    this.timer = setTimeout(loop, TICK_MS);
    this.log(`[mp] ${this.name} (seed ${this.game.meta.seed}, gen v${GEN_VERSION}) on ws://${this.host}:${this.port}/mp`);
    return this;
  }
  async stop() {
    if (this.stopped) return; this.stopped = true;
    this.running = false; clearTimeout(this.timer);
    for (const s of this.sessions.values()) { s.conn.close(1001, 'server stopping'); s.conn.socket.destroy(); }
    try { this.saveSync(); } catch (e) { this.log('[mp] save on stop failed', e.message); }
    if (this.http) { this.http.closeAllConnections?.(); await new Promise(r => { const t = setTimeout(r, 2000); t.unref(); this.http.close(() => { clearTimeout(t); r(); }); }); }
    this.log('[mp] stopped, world saved');
  }
  saveSync() {
    const g = this.game;
    for (const s of this.sessions.values()) if (s.player) this.players[s.key].data = g.saveSession(s);
    const files = this.store.saveEdits(g.modified, g.dirtySecs); g.dirtySecs.clear();
    this.store.saveMeta(g.serializeMeta());
    this.store.savePlayers(this.players);
    g.saveDirty = false;
    return files;
  }
  async save() { return this.saveSync(); }

  httpRequest(req, res) {
    const url = new URL(req.url, 'http://x');
    if (url.pathname === '/status' || url.pathname === '/') {
      res.writeHead(200, { 'content-type': 'application/json', 'access-control-allow-origin': '*' });
      res.end(JSON.stringify(this.status())); return;
    }
    res.writeHead(404); res.end();
  }
  status() {
    const g = this.game, T = g.timing, mem = process.memoryUsage();
    return { world: this.name, seed: g.meta.seed, genVersion: GEN_VERSION, proto: PROTO, ticks: g.ticks, time: g.time, uptimeS: Math.round((Date.now() - this.stats.started) / 1000),
      tickMsAvg: T.n ? +(T.tick / T.n).toFixed(2) : 0, maxTickMs: +this.stats.maxTickMs.toFixed(1), overruns: this.stats.overruns,
      rssMB: +(mem.rss / 1e6).toFixed(1), heapMB: +(mem.heapUsed / 1e6).toFixed(1),
      sections: g.worlds.map(w => w.sections), entities: g.ents.map(e => e.list.length + e.drops.length + e.projectiles.length), edits: g.modified.size,
      players: [...this.sessions.values()].filter(s => s.player).map(s => ({ name: s.name, dim: s.dim, pos: s.player.pos.toArray().map(v => +v.toFixed(1)), health: s.player.health, rttMs: s.rtt ?? null, kbIn: +(s.conn.bytesIn / 1024).toFixed(1), kbOut: +(s.conn.bytesOut / 1024).toFixed(1), violations: s.violations, lastViolation: s.lastViolation || null })) };
  }

  // ---------- connections ----------
  connect(conn) {
    const s = { id: this.nextId++, conn, name: null, dim: 0, base: new Map(), joinedAt: Date.now(), server: this, sentCols: new Set() };
    s.send = (o) => { if (conn.open) conn.send(typeof o === 'string' || o instanceof Uint8Array ? o : enc(o)); };
    this.sessions.set(s.id, s);
    const deadline = setTimeout(() => { if (!s.player) conn.close(4000, 'join timeout'); }, 10000); deadline.unref?.();
    conn.on('message', (data, bin) => {
      try {
        if (bin) { if (s.player) { const m = decodeMove(data); if (m && s.queue.length < 256) s.queue.push({ mv: m }); } return; }
        const m = dec(data); if (!m) return;
        if (!s.player) { if (m.t === 'join') this.join(s, m); return; }
        this.message(s, m);
      } catch (e) { this.log('[mp] message error', s.name, e.stack || e); }
    });
    conn.on('close', () => this.leave(s));
  }
  join(s, m) {
    const fail = (why) => { s.send({ t: 'err', why }); s.conn.close(4001, why); };
    if (m.proto !== PROTO) return fail(`protocol ${m.proto} != server ${PROTO}; reload the page`);
    if (this.password && m.pass !== this.password) return fail('wrong server password');
    const name = String(m.name || '').trim(), token = String(m.token || '');
    if (!NAME_RE.test(name)) return fail('name: 1-16 letters, digits, space, _ or -');
    if (token.length < 8 || token.length > 128) return fail('bad token');
    const key = name.toLowerCase(), th = hashToken(token);
    let rec = this.players[key];
    if (rec && rec.tokenHash !== th) return fail(`the name ${name} belongs to someone else on this server`);
    if (!rec) rec = this.players[key] = { name, tokenHash: th, created: Date.now(), data: null };
    for (const o of this.sessions.values()) if (o !== s && o.key === key) { o.send({ t: 'err', why: 'you joined from somewhere else' }); o.conn.close(4002, 'replaced'); this.leave(o); }
    s.name = name; s.key = key; s.op = this.ops.has(key) || rec.op === true || (this.ops.size === 0 && Object.keys(this.players).length === 1);
    rec.op = s.op || rec.op; s.rd = Math.max(2, Math.min(32, m.rd | 0 || 8)); s.simR = this.simR;
    const g = this.game, p = g.addSession(s, rec.data);
    s.teleportOnArrive = true;
    s.lastInvSig = ''; s.lastStatSig = '';
    s.send({ t: 'welcome', id: s.id, world: this.name, seed: g.meta.seed, genVersion: GEN_VERSION, op: s.op, dim: s.dim, time: g.time, ticks: g.ticks,
      player: p.serialize(), health: p.health, weather: this.weatherState(), flags: g.flags, dawnRestored: g.dawnRestored, worldSpawn: g.worldSpawn,
      wl: [...waterlogged], players: [...this.sessions.values()].filter(o => o.player && o !== s).map(o => o.name) });
    this.broadcast({ t: 'chat', text: `${name} joined`, cls: 'sys' }, s);
    this.log(`[mp] + ${name} (${s.conn.remote})`);
  }
  leave(s) {
    if (!this.sessions.has(s.id)) return;
    this.sessions.delete(s.id);
    if (!s.player) return;
    this.game.removeSession(s);
    this.players[s.key].data = this.game.saveSession(s);
    try { this.store.savePlayers(this.players); } catch (e) { this.log('[mp] save players', e.message); }
    this.broadcast({ t: 'chat', text: `${s.name} left`, cls: 'sys' });
    this.log(`[mp] - ${s.name}`);
  }
  broadcast(o, except, filter) { const t = enc(o); for (const s of this.sessions.values()) if (s.player && s !== except && (!filter || filter(s))) s.send(t); }
  broadcastChat(text) { this.broadcast({ t: 'chat', text, cls: 'sys' }); }

  // ---------- client messages ----------
  message(s, m) {
    const g = this.game;
    switch (m.t) {
      case 'act': if (typeof m.a === 'string' && s.queue.length < 64) s.queue.push(m); break;
      case 'ack': s.queue.push({ ack: 1 }); break;   // in order with the moves around it
      case 'ping': s.send({ t: 'pong', c: m.c, tick: g.ticks }); if (typeof m.rtt === 'number') s.rtt = Math.round(m.rtt); break;
      case 'need': this.sendColumns(s, m); break;
      case 'pred': if (Array.isArray(m.list) && s.preds.length < 256) s.preds.push({ due: g.ticks + 10, dim: m.dim, list: m.list.slice(0, 4096) }); break;
      case 'ui': if (m.open) s.uiOpen = true; else if (!s.ui) s.uiOpen = false; break;
      case 'sync': this.sync(s, m); break;
      case 'chat': this.chat(s, String(m.text || '').slice(0, 256)); break;
      case 'respawn': if (s.player.dead) g.withSession(s, () => g.respawn()); break;
    }
  }
  sendColumns(s, m) {
    const w = this.game.worlds[m.dim | 0]; if (!w || !Array.isArray(m.cols)) return;
    const out = {};
    for (const c of m.cols.slice(0, 1024)) { if (!Array.isArray(c)) continue; const [cx, cz] = c; out[cx + ',' + cz] = w.editsForColumn(cx | 0, cz | 0); }
    s.send({ t: 'cols', dim: w.dim, cols: out });
  }
  chat(s, text) {
    if (!text) return;
    if (!text.startsWith('/')) { this.broadcast({ t: 'chat', text: `<${s.name}> ${text}` }); return; }
    const [cmd, ...a] = text.slice(1).split(/\s+/), g = this.game, say = (t) => s.send({ t: 'chat', text: t, cls: 'sys' });
    if (cmd === 'who' || cmd === 'list') return say('Online: ' + [...this.sessions.values()].filter(o => o.player).map(o => o.name).join(', '));
    if (cmd === 'seed') return say('Seed: ' + g.meta.seed);
    if (!s.op) return say('Only operators can use /' + cmd + ' here. Try /who or /seed.');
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
    const g = this.game;
    g.tick();
    this.stats.ticks++;
    // block edits: everyone in the realm whose view reaches them
    for (const w of g.worlds) {
      if (!w.outbox.length) continue;
      const list = w.outbox; w.outbox = [];
      for (const s of this.sessions.values()) {
        if (!s.player || s.dim !== w.dim) continue;
        const R = (s.rd + 2) * 16, px = s.player.pos.x, pz = s.player.pos.z, flat = [];
        for (const [x, y, z, b] of list) if (Math.abs(x - px) <= R && Math.abs(z - pz) <= R) flat.push(x, y, z, b);
        if (flat.length) s.send({ t: 'edits', dim: w.dim, list: flat });
      }
    }
    if (this.wlOut.length) { this.broadcast({ t: 'wl', cells: this.wlOut }); this.wlOut = []; }
    const snap = g.ticks % 2 === 0, states = snap ? this.entityStates() : null;
    for (const s of this.sessions.values()) {
      if (!s.player) continue;
      this.checkPreds(s);
      if (g.ticks % 2 === 1) this.pushPlayer(s);
      if (snap) this.sendSnap(s, states[s.dim]);
    }
    if (g.ticks % 20 === 0) this.broadcast({ t: 'time', time: g.time, ticks: g.ticks, weather: this.weatherState(), dawn: g.dawnRestored });
    if (g.ticks % this.autosaveTicks === 0 && (g.saveDirty || this.sessions.size)) { const a = performance.now(); this.saveSync(); this.log(`[mp] autosave ${(performance.now() - a).toFixed(0)} ms`); }
  }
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
  entId(o) { let id = this.entIds.get(o); if (!id) this.entIds.set(o, id = this.nextEnt++); return id; }
  // every visible thing per realm, as snapshot records
  entityStates() {
    const g = this.game, out = [[], [], []];
    for (let d = 0; d < 3; d++) {
      const E = g.ents[d], a = out[d];
      for (const e of E.list) a.push({ id: e.id, kind: KIND.mob, type: e.type, x: e.pos.x, y: e.pos.y, z: e.pos.z, yaw: e.yaw, pitch: 0, hp: e.health,
        flags: (e.hurt > 0 ? EF.hurt : 0) | (e.dead ? EF.dead : 0) | (e.onGround ? EF.ground : 0) | (e.age < 0 ? EF.baby : 0) | (e.burn > 0 ? EF.burning : 0) | (e.attackAnim > 0 ? EF.swing : 0) | (e.ai?.fuse > 0 ? EF.fuse : 0) });
      for (const dr of E.drops) a.push({ id: this.entId(dr), kind: KIND.drop, type: String(dr.id), x: dr.pos.x, y: dr.pos.y, z: dr.pos.z, yaw: 0, hp: 0, flags: 0, n: Math.min(255, dr.n) });
      for (const pr of E.projectiles) { const v = pr.vel; a.push({ id: this.entId(pr), kind: KIND.proj, type: pr.kind, x: pr.pos.x, y: pr.pos.y, z: pr.pos.z, yaw: Math.atan2(-v.x, -v.z), pitch: Math.atan2(v.y, Math.hypot(v.x, v.z)), hp: 0, flags: pr.stuck ? EF.ground : 0 }); }
    }
    for (const s of this.sessions.values()) {
      if (!s.player) continue;
      const p = s.player, c = s.ctx;
      out[s.dim].push({ id: 2_000_000 + s.id, kind: KIND.player, type: s.name, x: p.pos.x, y: p.pos.y, z: p.pos.z, yaw: p.yaw, pitch: p.pitch, hp: p.health,
        flags: (p.hurtTime > 0 ? EF.hurt : 0) | (p.dead ? EF.dead : 0) | (p.onGround ? EF.ground : 0) | (p.sneak ? EF.sneak : 0) | (c.swing > 0 ? EF.swing : 0) | (p.burnT > 0 ? EF.burning : 0), self: s });
    }
    return out;
  }
  sendSnap(s, list) {
    const b = new SnapBuilder(this.game.ticks, s.base), seen = new Set(), p = s.player.pos, R2 = this.entityRadius ** 2, PR2 = (s.rd * 16) ** 2;
    for (const e of list) {
      if (e.self === s) continue;
      const d2 = (e.x - p.x) ** 2 + (e.z - p.z) ** 2;
      if (d2 > (e.kind === KIND.player ? PR2 : R2) || Math.abs(e.y - p.y) > 96) continue;
      seen.add(e.id); b.put(e);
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
