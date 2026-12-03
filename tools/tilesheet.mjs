// Texture contact sheet without a browser: node tools/tilesheet.mjs <label> [name ...]
// Each block is painted exactly as the atlas does (painterFor(name#k), seed from the name) and shown as a 3x3 tiling
// of variant 0 (so visible repetition shows) plus all its variants in a row. Writes _iter/tiles/<label>.png (x3 zoom).
import { deflateSync } from 'node:zlib';
import { writeFileSync, mkdirSync } from 'node:fs';
import { installStubs, mapThree } from '../test/smoke.mjs';
installStubs(); mapThree();
const { painterFor, registerTextureVariants, variantsOf } = await import('../src/textures.js');
const { mulberry, seedFromString } = await import('../src/noise.js');
await import('../src/blocks.js'); await import('../src/flora.js');   // registers the content and flora painters
const [label = 'sheet', ...names0] = process.argv.slice(2);
const names = names0.length ? names0 : ['stone', 'dirt', 'sand', 'oak_log', 'birch_log', 'pine_log', 'snow_block', 'ice', 'moss_block', 'grass_top', 'grass_side', 'tall_grass', 'iron_ore', 'gold_ore', 'coal_ore'];
const Z = 3, W = 16 * 3 + 6 + 16 * 8;
const rows = names.length, H = rows * (16 * 3 + 2);
const buf = new Uint8ClampedArray(W * H * 4); for (let i = 0; i < buf.length; i += 4) { buf[i] = 28; buf[i + 1] = 28; buf[i + 2] = 34; buf[i + 3] = 255; }
const paint = (n, k) => { const img = new Uint8ClampedArray(1024).fill(255); const p = painterFor(k ? `${n}#${k}` : n); if (!p) return null; p(img, mulberry(seedFromString(k ? `${n}#${k}` : n)), k); return img; };
const blit = (img, ox, oy) => { for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) { const s = (y * 16 + x) * 4, d = ((oy + y) * W + ox + x) * 4; const a = img[s + 3] / 255; for (let c = 0; c < 3; c++) buf[d + c] = img[s + c] * a + buf[d + c] * (1 - a); } };
names.forEach((n, r) => {
  const t0 = paint(n, 0); if (!t0) { console.log('no painter', n); return; }
  for (let ty = 0; ty < 3; ty++) for (let tx = 0; tx < 3; tx++) blit(t0, tx * 16, r * 50 + ty * 16);
  for (let k = 0; k < 8; k++) { const t = paint(n, k); if (t) blit(t, 54 + k * 16, r * 50 + 16); }
});
const out = new Uint8Array((W * Z * 4 + 1) * H * Z); let o = 0;
for (let y = 0; y < H * Z; y++) { out[o++] = 0; for (let x = 0; x < W * Z; x++) { const s = (((y / Z) | 0) * W + ((x / Z) | 0)) * 4; out[o++] = buf[s]; out[o++] = buf[s + 1]; out[o++] = buf[s + 2]; out[o++] = 255; } }
const crcT = new Int32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c; });
const crc = b => { let c = -1; for (const v of b) c = crcT[(c ^ v) & 255] ^ (c >>> 8); return (c ^ -1) >>> 0; };
const chunk = (t, d) => { const b = Buffer.alloc(12 + d.length); b.writeUInt32BE(d.length, 0); b.write(t, 4); Buffer.from(d).copy(b, 8); b.writeUInt32BE(crc(b.subarray(4, 8 + d.length)), 8 + d.length); return b; };
const ih = Buffer.alloc(13); ih.writeUInt32BE(W * Z, 0); ih.writeUInt32BE(H * Z, 4); ih[8] = 8; ih[9] = 6;
mkdirSync('_iter/tiles', { recursive: true });
writeFileSync(`_iter/tiles/${label}.png`, Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ih), chunk('IDAT', deflateSync(out)), chunk('IEND', [])]));
console.log('wrote _iter/tiles/' + label + '.png', names.join(' '));
