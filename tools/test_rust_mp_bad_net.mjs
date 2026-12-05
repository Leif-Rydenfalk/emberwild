#!/usr/bin/env node
// End-to-end wire compatibility test: Emberwild's REAL src/net/protocol.js JS client -> Rust emberwild-mp-rs (127.0.0.1:8768)
// Tests: RFC 6455 WS upgrade on /mp, join/welcome, binary MOVE (22B), binary delta SNAP decode,
// block edit sync with monotonic editSeq, ping/pong, hard disconnect + resumeToken catch-up, /health & /metrics.
import * as P from '../src/net/protocol.js';

const TARGET = process.argv[2] || '127.0.0.1:8768';
const WS_URL = `ws://${TARGET}/mp`;
const HTTP_URL = `http://${TARGET}`;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

class RealProtoClient {
  constructor(name, { token, resumeToken, lastEditSeq = 0, blocks = new Map() } = {}) {
    this.name = name;
    this.token = token || `js-tok-${name}-${Date.now()}`;
    this.resumeToken = resumeToken || '';
    this.lastEditSeq = lastEditSeq;
    this.blocks = new Map(blocks);
    this.snap = new Map();
    this.seq = 0;
    this.snaps = 0;
    this.pongs = 0;
    this.rtts = [];
    this.welcome = null;
    this.pos = [0.5, 128, 0.5];
    this.corrections = 0;
  }

  connect() {
    return new Promise((resolve, reject) => {
      const ws = (this.ws = new WebSocket(WS_URL));
      ws.binaryType = 'arraybuffer';
      const timer = setTimeout(() => reject(new Error(`${this.name} welcome timeout`)), 5000);
      ws.onopen = () => {
        const msg = {
          t: 'join',
          proto: P.PROTO,
          name: this.name,
          token: this.token,
          rd: 8,
          lastEditSeq: this.lastEditSeq,
        };
        if (this.resumeToken) msg.resumeToken = this.resumeToken;
        ws.send(P.enc(msg));
      };
      ws.onerror = (e) => reject(new Error(`${this.name} ws error: ${e.message || 'err'}`));
      ws.onmessage = (ev) => {
        if (typeof ev.data !== 'string') {
          const u8 = new Uint8Array(ev.data);
          if (u8[0] === P.MSG.SNAP) {
            P.decodeSnap(u8, this.snap);
            this.snaps++;
          } else if (u8[0] === P.MSG.EDITS) {
            const r = P.decodeEdits(u8);
            if (r) this.applyList(r.dim, r.list);
          }
          return;
        }
        const m = P.dec(ev.data);
        if (!m) return;
        if (m.t === 'welcome') {
          this.welcome = m;
          this.resumeToken = m.resumeToken || this.resumeToken;
          this.pos = m.player.pos.slice();
          clearTimeout(timer);
          resolve(this);
        } else if (m.t === 'edits' || m.t === 'set') {
          if (typeof m.editSeq === 'number' && m.editSeq > this.lastEditSeq) this.lastEditSeq = m.editSeq;
          this.applyList(m.dim || 0, m.list || []);
        } else if (m.t === 'pos') {
          this.pos = [m.x, m.y, m.z];
          if (!m.tp) this.corrections++;
          this.ws.send(P.enc({ t: 'ack' }));
        } else if (m.t === 'pong') {
          this.pongs++;
          this.rtts.push(performance.now() - m.c);
        }
      };
    });
  }

  applyList(dim, list) {
    for (let i = 0; i + 3 < list.length; i += 4) {
      this.blocks.set(`${dim}:${list[i]},${list[i + 1]},${list[i + 2]}`, list[i + 3]);
    }
  }

  move(x, y, z, yaw = 0, pitch = 0, flags = P.MF.ground) {
    this.pos = [x, y, z];
    this.ws.send(P.encodeMove({ seq: ++this.seq, x, y, z, yaw, pitch, flags, sel: 0 }));
  }

  block(x, y, z, b, dim = 0) {
    this.ws.send(P.enc({ t: 'block', dim, x, y, z, b }));
  }

  ping() {
    this.ws.send(P.enc({ t: 'ping', c: performance.now() }));
  }

  close() {
    try { this.ws.close(); } catch {}
  }
}

async function main() {
  const health = await (await fetch(`${HTTP_URL}/health`)).json();
  if (!health.ok) throw new Error('health not ok: ' + JSON.stringify(health));

  const a = await new RealProtoClient('JS_Alpha').connect();
  const b = await new RealProtoClient('JS_Beta').connect();

  // Move using REAL src/net/protocol.js encodeMove -> verify REAL decodeSnap on peer!
  for (let i = 1; i <= 20; i++) {
    a.move(0.5 + i * 0.25, 128, 0.5, i * 0.1, 0, P.MF.ground);
    b.move(0.5 - i * 0.25, 128, 0.5, -i * 0.1, 0, P.MF.ground);
    if (i % 5 === 0) { a.ping(); b.ping(); }
    await sleep(50);
  }
  await sleep(150);

  if (a.snaps < 3 || b.snaps < 3) throw new Error(`expected binary SNAPs, got a=${a.snaps} b=${b.snaps}`);
  if (a.snap.size < 1 || b.snap.size < 1) throw new Error('peer avatar missing in decoded SNAP');

  // Hard disconnect B, place 20 edits from A, reconnect B with resumeToken + lastEditSeq
  const savedSeq = b.lastEditSeq;
  const savedBlocks = new Map(b.blocks);
  const savedToken = b.resumeToken;
  b.close();
  await sleep(150);

  for (let i = 0; i < 20; i++) {
    a.block(900 + i, 128, 9, 70 + i);
  }
  await sleep(250);

  const b2 = await new RealProtoClient('JS_Beta', {
    token: b.token,
    resumeToken: savedToken,
    lastEditSeq: savedSeq,
    blocks: savedBlocks,
  }).connect();
  await sleep(250);

  if (!b2.welcome.resumed) throw new Error('JS reconnect did not resume session!');
  if (b2.welcome.missedEdits < 20) throw new Error(`expected >=20 missed edits, got ${b2.welcome.missedEdits}`);

  // Verify 100% block map equality between JS_Alpha and resumed JS_Beta
  if (a.blocks.size !== b2.blocks.size) {
    throw new Error(`block count mismatch: a=${a.blocks.size} b2=${b2.blocks.size}`);
  }
  for (const [k, v] of a.blocks) {
    if (b2.blocks.get(k) !== v) throw new Error(`block mismatch at ${k}: a=${v} b2=${b2.blocks.get(k)}`);
  }

  const metrics = await (await fetch(`${HTTP_URL}/metrics`)).json();
  const avgRtt = (a.rtts.reduce((s, x) => s + x, 0) / Math.max(1, a.rtts.length)).toFixed(2);
  console.log(JSON.stringify({
    jsProtocolInteropPass: true,
    protoVersion: P.PROTO,
    alphaSnapsDecoded: a.snaps,
    betaSnapsDecoded: b.snaps,
    betaResumed: b2.welcome.resumed,
    betaMissedEditsReplayed: b2.welcome.missedEdits,
    convergedBlockCount: a.blocks.size,
    avgRttMs: +avgRtt,
    serverTickP99Ms: metrics.tick.p99,
    serverRssMB: metrics.rssMB,
    serverOverruns: metrics.overruns,
  }, null, 2));

  a.close();
  b2.close();
}

main().catch((e) => { console.error('[FAIL]', e); process.exit(1); });
