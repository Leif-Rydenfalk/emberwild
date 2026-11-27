// Minimal RFC 6455 WebSocket server on node:http (no dependencies): handshake, masked client frames,
// text/binary messages, fragmentation, ping/pong, close, a payload cap and write backpressure stats.
// Node 24 ships a WebSocket *client* (globalThis.WebSocket) but no server; this is the server half.
import { createHash } from 'node:crypto';
import { EventEmitter } from 'node:events';

const GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
const OP = { cont: 0, text: 1, bin: 2, close: 8, ping: 9, pong: 10 };

export class WSConn extends EventEmitter {
  constructor(socket, req, { maxPayload = 1 << 20 } = {}) {
    super();
    this.socket = socket; this.req = req; this.maxPayload = maxPayload;
    this.open = true; this.buf = Buffer.alloc(0); this.frag = null; this.fragOp = 0;
    this.bytesIn = 0; this.bytesOut = 0; this.msgsIn = 0; this.msgsOut = 0;
    // behind a proxy on this machine (the Rust static server, tailscale serve/funnel) the client is in X-Forwarded-For
    const peer = req.socket.remoteAddress || '', local = /^(::ffff:)?127\.|^::1$/.test(peer);
    const xff = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
    this.remote = local && xff ? xff : peer;
    this.viaProxy = local;
    socket.setNoDelay(true);
    socket.on('data', (d) => { this.bytesIn += d.length; this.buf = this.buf.length ? Buffer.concat([this.buf, d]) : d; try { this.parse(); } catch (e) { this.fail(1002, e.message); } });
    socket.on('close', () => this.closed(1006));
    socket.on('error', () => this.closed(1006));
  }
  get bufferedAmount() { return this.socket.writableLength; }
  // many small frames in one tick: cork, send them all, uncork -> one writev instead of one syscall each
  cork() { if (!this.socket.destroyed) this.socket.cork(); }
  uncork() { if (!this.socket.destroyed) this.socket.uncork(); }
  parse() {
    while (this.buf.length >= 2) {
      const b0 = this.buf[0], b1 = this.buf[1], fin = !!(b0 & 0x80), op = b0 & 0x0f, masked = !!(b1 & 0x80);
      if (b0 & 0x70) throw new Error('reserved bits');
      let len = b1 & 0x7f, o = 2;
      if (len === 126) { if (this.buf.length < 4) return; len = this.buf.readUInt16BE(2); o = 4; }
      else if (len === 127) { if (this.buf.length < 10) return; const hi = this.buf.readUInt32BE(2); if (hi) throw new Error('frame too large'); len = this.buf.readUInt32BE(6); o = 10; }
      if (!masked) throw new Error('client frames must be masked');
      if (len > this.maxPayload) throw new Error('payload too large');
      if (this.buf.length < o + 4 + len) return;
      const mask = this.buf.subarray(o, o + 4); o += 4;
      const data = Buffer.from(this.buf.subarray(o, o + len));
      for (let i = 0; i < len; i++) data[i] ^= mask[i & 3];
      this.buf = this.buf.subarray(o + len);
      if (op >= 8) {                                          // control frames: never fragmented
        if (!fin || len > 125) throw new Error('bad control frame');
        if (op === OP.close) { const code = len >= 2 ? data.readUInt16BE(0) : 1005; this.frame(OP.close, data.subarray(0, 2)); this.socket.end(); setTimeout(() => this.socket.destroy(), 200).unref(); this.closed(code); return; }
        if (op === OP.ping) this.frame(OP.pong, data);
        continue;
      }
      if (op === OP.cont) { if (!this.frag) throw new Error('unexpected continuation'); this.frag.push(data); }
      else { if (this.frag) throw new Error('interleaved message'); this.frag = [data]; this.fragOp = op; }
      const total = this.frag.reduce((a, b) => a + b.length, 0);
      if (total > this.maxPayload) throw new Error('message too large');
      if (fin) {
        const msg = this.frag.length === 1 ? this.frag[0] : Buffer.concat(this.frag), isBin = this.fragOp === OP.bin;
        this.frag = null; this.msgsIn++;
        this.emit('message', isBin ? new Uint8Array(msg.buffer, msg.byteOffset, msg.length) : msg.toString('utf8'), isBin);
      }
    }
  }
  frame(op, payload) {
    if (this.socket.destroyed) return;
    const n = payload.length;
    const head = n < 126 ? Buffer.from([0x80 | op, n]) : n < 65536 ? Buffer.from([0x80 | op, 126, n >> 8, n & 255]) : (() => { const h = Buffer.alloc(10); h[0] = 0x80 | op; h[1] = 127; h.writeUInt32BE(0, 2); h.writeUInt32BE(n, 6); return h; })();
    this.socket.write(Buffer.concat([head, payload]));
    this.bytesOut += head.length + n;
  }
  send(data) {
    if (!this.open) return false;
    if (typeof data === 'string') this.frame(OP.text, Buffer.from(data, 'utf8'));
    else this.frame(OP.bin, Buffer.from(data.buffer, data.byteOffset, data.byteLength));
    this.msgsOut++;
    return true;
  }
  close(code = 1000, reason = '') {
    if (!this.open) return;
    const r = Buffer.from(String(reason).slice(0, 100)), p = Buffer.alloc(2 + r.length); p.writeUInt16BE(code, 0); r.copy(p, 2);
    this.frame(OP.close, p);
    this.socket.end();
    setTimeout(() => this.socket.destroy(), 1000).unref();
    this.closed(code, reason);
  }
  fail(code, why) { this.close(code, why); }
  closed(code, reason = '') { if (!this.open) return; this.open = false; this.emit('close', code, reason); }
}

// Accepts upgrades on `path`; calls onConnection(conn, req) for each.
export function attachWebSocket(server, { path = '/mp', onConnection, maxPayload } = {}) {
  server.on('upgrade', (req, socket) => {
    const url = new URL(req.url, 'http://x');
    const key = req.headers['sec-websocket-key'];
    // '/mp' directly, or '/' when a proxy mounted us at /mp and stripped the prefix (tailscale serve --set-path)
    const okPath = url.pathname === path || url.pathname === path + '/' || url.pathname === '/';
    if (!okPath || String(req.headers.upgrade).toLowerCase() !== 'websocket' || !key || req.headers['sec-websocket-version'] !== '13') {
      socket.end('HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n'); return;
    }
    const accept = createHash('sha1').update(key + GUID).digest('base64');
    socket.write(['HTTP/1.1 101 Switching Protocols', 'Upgrade: websocket', 'Connection: Upgrade', `Sec-WebSocket-Accept: ${accept}`, '', ''].join('\r\n'));
    onConnection(new WSConn(socket, req, { maxPayload }), req);
  });
}
