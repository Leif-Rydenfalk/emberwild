// One region server in a worker thread (gateway.js starts one per core). It runs a full MPServer in
// region mode: it simulates the players standing in the cells it owns (cells of `cell` blocks spread
// over the servers by hash), their mobs, drops, block ticks and edits, and saves its own regions.
// Everything to and from clients goes through the gateway, batched once per tick:
//   in:  attach (join or hand-off), in (client frames), gone, edits (applied elsewhere), settime, stop, status
//   out: out (frames for clients), edits, pos, handoff, arrived, left, save, bcast, time, close, log, status
import { parentPort, workerData } from 'node:worker_threads';
import { MPServer, packJSON } from './server.js';
import { decodeMove, dec } from '../../src/net/protocol.js';
import { W as WEATHER } from '../../src/weather.js';

const { index, count, cell, dir, name, simR, vr, autosaveTicks, genThreads = 1 } = workerData;
let frames = [], msgs = [], scheduled = false;
const transfer = [];
function flush() {
  scheduled = false;
  if (!frames.length && !msgs.length) return;
  parentPort.postMessage({ t: 'batch', frames, msgs }, transfer.splice(0));
  frames = []; msgs = [];
}
const soon = () => { if (!scheduled) { scheduled = true; setImmediate(flush); } };
const emit = (m) => { msgs.push(m); soon(); };
const log = (...a) => emit({ t: 'log', msg: a.join(' ') });

const srv = new MPServer({ dir, name, simR, vr, autosaveTicks, log, genThreads, region: { index, count, cell, emit } });
const step = srv.step.bind(srv);
srv.step = () => { step(); flush(); };

function session(sid) {
  const conn = { open: true, bytesIn: 0, bytesOut: 0, remote: 'gateway', socket: { destroy() {} },
    send(d) { if (!conn.open) return; if (d instanceof Uint8Array) { if (d.byteOffset || d.byteLength !== d.buffer.byteLength) d = d.slice(); transfer.push(d.buffer); conn.bytesOut += d.byteLength; } else conn.bytesOut += d.length; frames.push(sid, d); soon(); },
    close(code, why) { emit({ t: 'close', sid, code, why }); } };
  const s = { id: sid, conn, name: null, dim: 0, base: new Map(), joinedAt: Date.now(), server: srv, sentCols: new Set() };
  s.send = (o) => conn.send(typeof o === 'string' || o instanceof Uint8Array ? o : JSON.stringify(o));
  s.sendBig = (o) => s.send(packJSON(o));
  return s;
}

parentPort.on('message', async (m) => {
  try {
    switch (m.t) {
      case 'attach': {
        const s = session(m.sid); srv.sessions.set(m.sid, s);
        srv.attach(s, m.info);
        if (m.info.handoff) { s.lastInvSig = m.info.lastInvSig || ''; s.lastStatSig = m.info.lastStatSig || ''; }
        break;
      }
      case 'in': {
        for (let i = 0; i < m.items.length; i += 2) {
          const s = srv.sessions.get(m.items[i]), d = m.items[i + 1]; if (!s?.player) continue;
          if (typeof d !== 'string') { s.conn.bytesIn += d.byteLength; const mv = decodeMove(d); if (mv && s.queue.length < 256) s.queue.push({ mv }); continue; }
          s.conn.bytesIn += d.length;
          const o = dec(d); if (o) srv.message(s, o);
        }
        break;
      }
      case 'gone': { const s = srv.sessions.get(m.sid); if (s) { s.conn.open = false; srv.leave(s); } break; }
      case 'edits': srv.remoteEdits(m.dim, m.list); break;
      case 'settime': {
        srv.game.time = m.time; srv.game.dawnRestored = !!m.dawn;
        if (m.weather?.clock) { if (WEATHER.clock) WEATHER.clock.load(m.weather.clock); else WEATHER.pending = m.weather.clock; }
        break;
      }
      case 'status': {
        const g = srv.game, T = g.timing;
        emit({ t: 'status', index, s: { players: srv.sessions.size, frozen: [...srv.sessions.values()].filter(x => x.player?.frozen).length, tick: srv.tickStats(), tickMsAvg: T.n ? +(T.tick / T.n).toFixed(2) : 0,
          parts: T.n ? { world: +(T.world / T.n).toFixed(2), players: +(T.players / T.n).toFixed(2), entities: +(T.entities / T.n).toFixed(2) } : null,
          overruns: srv.stats.overruns, maxTickMs: +srv.stats.maxTickMs.toFixed(1), sections: g.worlds.map(w => w.sections), queued: g.worlds.map(w => w.queue.length),
          entities: g.ents.map(e => e.list.length + e.drops.length + e.projectiles.length), ent0: { mobs: g.ents[0].list.length, drops: g.ents[0].drops.length, proj: g.ents[0].projectiles.length, merged: g.merged || 0, topDrops: Object.entries(g.ents[0].drops.reduce((m, d) => (m[d.id] = (m[d.id] || 0) + d.n, m), {})).sort((a, b) => b[1] - a[1]).slice(0, 4), topMobs: Object.entries(g.ents[0].list.reduce((m, e) => (m[e.type] = (m[e.type] || 0) + 1, m), {})).sort((a, b) => b[1] - a[1]).slice(0, 5) }, edits: g.modified.size, sched: g.sched.length, fallQ: g.fallQueue.length, be: g.blockEntities.size, heapMB: +(process.memoryUsage().heapUsed / 1e6).toFixed(1), gen: g.genPool?.stats(), trims: g.trims || 0, shed: g.shedLevel | 0, violations: [...srv.sessions.values()].reduce((a, x) => a + (x.violations || 0), 0) } });
        T.n = T.tick = T.world = T.players = T.entities = 0;
        break;
      }
      case 'stop': await srv.stop(); flush(); parentPort.postMessage({ t: 'stopped', index }); break;
    }
  } catch (e) { log('[mp] worker', index, m.t, e.stack || e); }
});

await srv.start();
parentPort.postMessage({ t: 'ready', index, worldSpawn: srv.game.worldSpawn, seed: srv.game.meta.seed });
