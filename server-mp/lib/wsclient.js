// Tiny WebSocket client on node:net for load bots (thousands per process): handshake, masked frames,
// text/binary, ping -> pong. No per-message promises or event objects; callbacks only.
import net from 'node:net';
import { randomBytes } from 'node:crypto';

const MASKS = randomBytes(4096); let mi = 0;
export class WSClient {
  constructor(host, port, path, { onOpen, onMessage, onClose } = {}) {
    Object.assign(this, { onOpen, onMessage, onClose });
    this.open = false; this.buf = null; this.bytesIn = 0; this.bytesOut = 0;
    const key = randomBytes(16).toString('base64');
    const s = this.sock = net.connect(port, host);
    s.setNoDelay(true);
    let shook = false;
    s.on('connect', () => s.write(`GET ${path} HTTP/1.1\r\nHost: ${host}:${port}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: ${key}\r\nSec-WebSocket-Version: 13\r\n\r\n`));
    s.on('data', (d) => {
      this.bytesIn += d.length;
      this.buf = this.buf ? Buffer.concat([this.buf, d]) : d;
      if (!shook) {
        const e = this.buf.indexOf('\r\n\r\n'); if (e < 0) return;
        if (!/^HTTP\/1.1 101/.test(this.buf.subarray(0, 12).toString())) { s.destroy(); return; }
        shook = true; this.buf = this.buf.subarray(e + 4); this.open = true; this.onOpen?.();
      }
      this.parse();
    });
    s.on('close', () => { const was = this.open; this.open = false; if (was || shook) this.onClose?.(); else this.onClose?.(); });
    s.on('error', () => {});
  }
  parse() {
    let b = this.buf;
    while (b && b.length >= 2) {
      const op = b[0] & 15; let len = b[1] & 127, o = 2;
      if (len === 126) { if (b.length < 4) break; len = b.readUInt16BE(2); o = 4; } else if (len === 127) { if (b.length < 10) break; len = b.readUInt32BE(6); o = 10; }
      if (b.length < o + len) break;
      const p = b.subarray(o, o + len); b = b.subarray(o + len);
      if (op === 1) this.onMessage?.(p.toString('utf8'), false);
      else if (op === 2) this.onMessage?.(new Uint8Array(p.buffer, p.byteOffset, p.length), true);
      else if (op === 9) this.frame(10, p);
      else if (op === 8) { this.sock.end(); this.open = false; }
    }
    this.buf = b && b.length ? b : null;
  }
  frame(op, payload) {
    if (this.sock.destroyed) return;
    const n = payload.length, hl = n < 126 ? 2 : 4, f = Buffer.allocUnsafe(hl + 4 + n);
    f[0] = 0x80 | op;
    if (n < 126) f[1] = 0x80 | n; else { f[1] = 0x80 | 126; f.writeUInt16BE(n, 2); }
    if (mi > 4092) mi = 0;
    const m0 = MASKS[mi], m1 = MASKS[mi + 1], m2 = MASKS[mi + 2], m3 = MASKS[mi + 3]; mi += 4;
    f[hl] = m0; f[hl + 1] = m1; f[hl + 2] = m2; f[hl + 3] = m3;
    const M = [m0, m1, m2, m3];
    for (let i = 0; i < n; i++) f[hl + 4 + i] = payload[i] ^ M[i & 3];
    this.sock.write(f); this.bytesOut += f.length;
  }
  send(d) { if (!this.open) return; if (typeof d === 'string') this.frame(1, Buffer.from(d)); else this.frame(2, d); }
  close() { try { this.frame(8, Buffer.from([3, 232])); this.sock.end(); setTimeout(() => this.sock.destroy(), 500).unref(); } catch {} this.open = false; }
}
