#!/usr/bin/env node
// A swarm of protocol-only bots (no rendering, no terrain): hundreds to thousands per process on one
// 20 Hz timer. Roles: town folk (stroll in a town), explorers (fly out across the world), miners
// (place and break in front of them), fighters (decode snapshots, chase and hit the nearest mob).
// Everyone chats now and then. Prints one JSON stats line every 5 s on stdout.
//   node swarm.mjs --port 8766 --count 500 --offset 0 --span 20000 --towns 40 --seed 7
import { WSClient } from '../lib/wsclient.js';
import * as P from '../../src/net/protocol.js';
import { inflateRawSync } from 'node:zlib';

const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d; };
const HOST = arg('host', '127.0.0.1'), PORT = +arg('port', 8766), N = +arg('count', 100), OFF = +arg('offset', 0);
const SPAN = +arg('span', 20000), TOWNS = +arg('towns', 40), JOIN_PER_S = +arg('rate', 40);
let seed = +arg('seed', 7); const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const now = () => performance.now();
// towns: fixed spots over the world (same for every swarm process with the same seed)
const towns = Array.from({ length: TOWNS }, () => [Math.round((rnd() - 0.5) * SPAN), Math.round((rnd() - 0.5) * SPAN)]);
for (let i = 0; i < OFF * 3; i++) rnd();   // processes diverge after the towns

const S = { joined: 0, arrived: 0, placed: 0, closed: 0, errors: 0, snaps: 0, edits: 0, corrections: 0, hits: 0, chat: 0, bytesIn: 0, bytesOut: 0, editLat: [], ownLat: [] };
const actAt = new Map();            // "x,y,z" -> time the miner acted (edit propagation probe)
const bots = [];
const ROLES = [['town', 0.63], ['explorer', 0.15], ['miner', 0.14], ['fighter', 0.08]];
function role(i) { let r = ((i * 2654435761) >>> 0) / 4294967296; for (const [n, p] of ROLES) { if (r < p) return n; r -= p; } return 'town'; }

class LoadBot {
  constructor(i) {
    this.i = i; this.name = 'lb' + i; this.role = role(i); this.state = 'join'; this.t = 0; this.seq = 0; this.yaw = rnd() * 6.28;
    const town = towns[i % towns.length];
    this.home = this.role === 'explorer' ? [Math.round((rnd() - 0.5) * SPAN), Math.round((rnd() - 0.5) * SPAN)] : [town[0] + Math.round((rnd() - 0.5) * 48), town[1] + Math.round((rnd() - 0.5) * 48)];
    this.snap = this.role === 'fighter' ? new Map() : null;
    this.ws = new WSClient(HOST, PORT, '/mp', {
      onOpen: () => this.ws.send(JSON.stringify({ t: 'join', proto: P.PROTO, name: this.name, token: 'load-token-' + this.name, rd: 6 })),
      onMessage: (d, bin) => this.msg(d, bin),
      onClose: () => { S.closed++; this.state = 'closed'; },
    });
  }
  send(o) { this.ws.send(typeof o === 'string' || o instanceof Uint8Array ? o : JSON.stringify(o)); }
  msg(d, bin) {
    let m;
    if (bin) {
      const k = d[0];
      if (k === P.MSG.SNAP) { S.snaps++; if (this.snap) try { P.decodeSnap(d, this.snap); } catch { this.snap.clear(); } return; }
      if (k === P.MSG.EDITS) {
        S.edits++;
        const r = P.decodeEdits(d), t = now();
        for (let j = 0; j < r.list.length; j += 4) {
          const key = r.list[j] + ',' + r.list[j + 1] + ',' + r.list[j + 2];
          if (this.role === 'miner' && this.actT && Math.abs(r.list[j] - this.pos[0]) < 6 && Math.abs(r.list[j + 2] - this.pos[2]) < 6) { if (!actAt.has(key)) { actAt.set(key, this.actT); S.ownLat.push(t - this.actT); } continue; }
          const a = actAt.get(key); if (a) S.editLat.push(t - a);
        }
        return;
      }
      if (k === P.MSG.ZJSON) m = P.dec(inflateRawSync(d.subarray(1)).toString()); else return;
    } else m = P.dec(d);
    if (!m) return;
    if (m.t === 'welcome') { S.joined++; this.pos = m.player.pos.slice(); this.state = 'spawn'; }
    else if (m.t === 'pos') {
      this.pos = [m.x, m.y, m.z]; this.send('{"t":"ack"}');
      if (m.tp) { if (this.state === 'spawn') { this.state = 'going'; const mode = this.role === 'explorer' ? 'creative' : 'survival'; this.send({ t: 'chat', text: '/gamemode ' + mode }); if (this.role === 'miner') this.send({ t: 'chat', text: '/give stone 64' }); this.send({ t: 'chat', text: `/surface ${this.home[0]} ${this.home[1]}` }); } else if (this.state === 'going') { this.state = 'live'; this.ground = m.y; S.arrived++; } }
      else { S.corrections++; this.bumped = true; }
    } else if (m.t === 'err') { S.errors++; }
  }
  tick() {
    if (this.state !== 'live' || !this.ws.open) return;
    this.t++;
    const [x, y, z] = this.pos;
    let nx = x, ny = y, nz = z, flags = P.MF.ground, pitch = 0;
    if (this.role === 'explorer') {
      flags = P.MF.fly;
      if (this.bumped || y < this.ground + 24) ny = y + 0.5;
      else { nx = x + Math.sin(this.yaw) * 0.55; nz = z + Math.cos(this.yaw) * 0.55; }
      if (this.t % 400 === 0) this.yaw += (rnd() - 0.5) * 2;
    } else if (this.role === 'town') {
      const a = this.t / 60 + this.i; if (!this.bumped) { nx = this.home[0] + 0.5 + Math.sin(a) * 3; nz = this.home[1] + 0.5 + Math.cos(a) * 3; }
      if (Math.hypot(nx - x, nz - z) > 0.25) { const k = 0.25 / Math.hypot(nx - x, nz - z); nx = x + (nx - x) * k; nz = z + (nz - z) * k; }
      this.yaw = Math.atan2(-(nx - x), -(nz - z));
      if (this.bumped && this.t % 40 === 0) this.bumped = false;
    } else if (this.role === 'miner') {
      pitch = Math.atan2(-1.62, 2);
      if (this.t % 20 === 0) { this.actT = now(); this.send({ t: 'act', a: this.t % 40 ? 'rd' : 'ld', yaw: this.yaw, pitch, sel: 0 }); S.placed++; }
      if (this.t % 200 === 0) this.yaw += 1.1;
    } else if (this.role === 'fighter' && this.snap) {
      let best = null, bd = 1e9;
      for (const s of this.snap.values()) if (s.kind === P.KIND.mob && !(s.flags & P.EF.dead)) { const d = (s.x - x) ** 2 + (s.z - z) ** 2; if (d < bd) { bd = d; best = s; } }
      if (best && bd < 24 * 24) {
        const dx = best.x - x, dz = best.z - z, d = Math.sqrt(bd);
        this.yaw = Math.atan2(-dx, -dz); pitch = Math.atan2(best.y + 0.9 - (y + 1.62), d);
        if (d > 2.5 && !this.bumped) { nx = x + dx / d * 0.2; nz = z + dz / d * 0.2; }
        if (d < 3.5 && this.t % 10 === 0) { this.send({ t: 'act', a: 'ld', yaw: this.yaw, pitch, sel: 0 }); S.hits++; }
      }
      if (this.bumped && this.t % 40 === 0) this.bumped = false;
    }
    if (this.t % 2400 === (this.i % 2400)) { this.send({ t: 'chat', text: 'hello from ' + this.name }); S.chat++; }
    this.pos = [nx, ny, nz];
    this.send(P.encodeMove({ seq: ++this.seq, x: nx, y: ny, z: nz, yaw: this.yaw, pitch, flags, sel: 0 }));
  }
}

let made = 0;
const joinT = setInterval(() => { for (let k = 0; k < Math.max(1, JOIN_PER_S / 10) && made < N; k++) bots.push(new LoadBot(OFF + made++)); if (made >= N) clearInterval(joinT); }, 100);
setInterval(() => { for (const b of bots) b.tick(); }, 50);
const q = (a, f) => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y); return +s[Math.min(s.length - 1, Math.floor(f * s.length))].toFixed(1); };
setInterval(() => {
  let bi = 0, bo = 0; for (const b of bots) { bi += b.ws.bytesIn; bo += b.ws.bytesOut; }
  const cpu = process.cpuUsage();
  process.stdout.write(JSON.stringify({ t: Date.now(), bots: bots.length, joined: S.joined, arrived: S.arrived, closed: S.closed, errors: S.errors, snaps: S.snaps, edits: S.edits, corrections: S.corrections, placed: S.placed, hits: S.hits, chat: S.chat,
    bytesIn: bi, bytesOut: bo, editLat: { n: S.editLat.length, p50: q(S.editLat, 0.5), p99: q(S.editLat, 0.99) }, ownLat: { n: S.ownLat.length, p50: q(S.ownLat, 0.5), p99: q(S.ownLat, 0.99) },
    cpuS: +((cpu.user + cpu.system) / 1e6).toFixed(2), rssMB: +(process.memoryUsage().rss / 1e6).toFixed(0) }) + '\n');
  S.editLat = []; S.ownLat = [];
  if (actAt.size > 20000) actAt.clear();
}, 5000);
process.on('SIGTERM', () => { for (const b of bots) b.ws.close(); setTimeout(() => process.exit(0), 300); });
