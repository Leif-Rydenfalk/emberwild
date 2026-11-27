// A headless client for tests and the soak: joins, moves, clicks, keeps the edits and entities it is
// told about, acknowledges position corrections. Uses node's built-in WebSocket.
import * as P from '../../src/net/protocol.js';
import { inflateRawSync } from 'node:zlib';

export class Bot {
  constructor(url, name, { token = 'bot-token-' + name, pass = '' } = {}) {
    Object.assign(this, { url, name, token, pass });
    this.msgs = []; this.counts = {}; this.edits = new Map(); this.snap = new Map(); this.waiters = [];
    this.bytesIn = 0; this.bytesOut = 0; this.seq = 0; this.pos = null; this.corrections = 0; this.inv = null; this.st = null; this.cols = {};
  }
  join() {
    return new Promise((ok, bad) => {
      const ws = this.ws = new WebSocket(this.url); ws.binaryType = 'arraybuffer';
      const t = setTimeout(() => { if (!this.welcome) { this.close(); bad(new Error(this.name + ': no welcome within 15 s')); } }, 15000); t.unref?.();
      ws.onopen = () => this.send({ t: 'join', proto: P.PROTO, name: this.name, token: this.token, pass: this.pass, rd: 6 });
      ws.onerror = (e) => bad(new Error('ws error ' + (e.message || '')));
      ws.onclose = () => { this.closed = true; if (!this.welcome) bad(new Error(this.err || 'closed')); };
      ws.onmessage = (e) => {
        let m;
        if (typeof e.data !== 'string') {
          const u8 = new Uint8Array(e.data); this.bytesIn += u8.byteLength;
          if (u8[0] === P.MSG.SNAP) { this.counts.snap = (this.counts.snap || 0) + 1; P.decodeSnap(u8, this.snap); this.poke(); return; }
          if (u8[0] === P.MSG.EDITS) { const r = P.decodeEdits(u8); m = { t: 'edits', dim: r.dim, list: r.list }; }
          else if (u8[0] === P.MSG.ZJSON) m = P.dec(inflateRawSync(u8.subarray(1)).toString());
          else return;
        } else { this.bytesIn += e.data.length; m = P.dec(e.data); }
        if (!m) return;
        this.counts[m.t] = (this.counts[m.t] || 0) + 1;
        this.msgs.push(m); if (this.msgs.length > 500) this.msgs.shift();
        if (m.t === 'welcome') { this.welcome = m; this.pos = m.player.pos.slice(); this.dim = m.dim; ok(this); }
        if (m.t === 'err') this.err = m.why;
        if (m.t === 'edits' || m.t === 'set') for (let i = 0; i + 3 < m.list.length; i += 4) this.edits.set(m.list[i] + ',' + m.list[i + 1] + ',' + m.list[i + 2], m.list[i + 3]);
        if (m.t === 'cols') for (const [k, secs] of Object.entries(m.cols)) { this.cols[k] = secs; for (const [sk, a] of Object.entries(secs)) for (let i = 0; i + 1 < a.length; i += 2) this.edits.set(P.worldPos(sk, a[i]).join(','), a[i + 1]); }
        if (m.t === 'pos') { this.pos = [m.x, m.y, m.z]; if (!m.tp) this.corrections++; this.lastPos = m; this.send({ t: 'ack' }); }
        if (m.t === 'inv') this.inv = m;
        if (m.t === 'st') this.st = m;
        this.poke();
      };
    });
  }
  poke() { for (const w of [...this.waiters]) if (w.f()) { this.waiters.splice(this.waiters.indexOf(w), 1); clearTimeout(w.timer); w.ok(); } }
  waitFor(f, ms = 5000, what = 'condition') {
    if (f()) return Promise.resolve();
    return new Promise((ok, bad) => { const w = { f, ok }; this.waiters.push(w); w.timer = setTimeout(() => { const i = this.waiters.indexOf(w); if (i >= 0) { this.waiters.splice(i, 1); bad(new Error(`${this.name}: timed out waiting for ${what}`)); } }, ms); w.timer.unref?.(); });
  }
  send(o) { if (this.ws?.readyState !== 1) return; const d = typeof o === 'string' || o instanceof Uint8Array ? o : P.enc(o); this.bytesOut += d.length ?? d.byteLength; this.ws.send(d); }
  move(x, y, z, { yaw = 0, pitch = 0, flags = P.MF.ground, sel = 0 } = {}) { this.pos = [x, y, z]; this.send(P.encodeMove({ seq: ++this.seq, x, y, z, yaw, pitch, flags, sel })); }
  act(a, extra = {}) { this.send({ t: 'act', a, ...extra }); }
  // closing drops every pending waitFor timer too, so a failed test never keeps the process alive
  close() { for (const w of this.waiters) clearTimeout(w.timer); this.waiters.length = 0; try { this.ws.close(); } catch {} }
  entities(kind) { let n = 0; for (const s of this.snap.values()) if (kind === undefined || s.kind === kind) n++; return n; }
}
