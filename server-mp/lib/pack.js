// Big JSON messages (welcome, column edit sets) go as ZJSON: u8 4 + deflate-raw(JSON) (src/net/protocol.js).
import { deflateRawSync } from 'node:zlib';
import { MSG, enc } from '../../src/net/protocol.js';

export const ZJSON_MIN = 2048;   // JSON messages longer than this go deflated
export function packJSON(o) {
  const t = typeof o === 'string' ? o : enc(o);
  if (t.length < ZJSON_MIN) return t;
  const z = deflateRawSync(Buffer.from(t)), u = new Uint8Array(z.length + 1);
  u[0] = MSG.ZJSON; u.set(z, 1);
  return u;
}
