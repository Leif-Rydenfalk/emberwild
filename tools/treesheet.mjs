// Tree contact sheet without a browser: node tools/treesheet.mjs <label> [biome ...]
// One row per biome: 6 trees (the biome's first species, several seeds) grown exactly as worldgen grows them, drawn as a
// side view (orthographic along z, nearer voxels brighter) in each block's mean tile colour. Writes _iter/tiles/<label>.png.
import { deflateSync } from 'node:zlib';
import { writeFileSync, mkdirSync } from 'node:fs';
import { installStubs, mapThree } from '../test/smoke.mjs';
installStubs(); mapThree();
await import('../src/blocks.js'); await import('../src/flora.js');
const { BLOCKS } = await import('../src/blocks.js');
const { painterFor } = await import('../src/textures.js');
const { speciesFor } = await import('../src/flora/species.js');
const { growTree } = await import('../src/flora/grow.js');
const { mulberry, seedFromString } = await import('../src/noise.js');

const [label = 'trees', ...b0] = process.argv.slice(2);
const biomes = b0.length ? b0 : ['plains', 'forest', 'birch_forest', 'taiga', 'dark_forest', 'swamp', 'savanna', 'cherry_grove', 'jungle', 'magical'];
const GREEN = [0.55, 0.95, 0.5];
const cache = new Map();
function colour(id) {
  let c = cache.get(id); if (c) return c;
  const t = BLOCKS[id]?.tex, n = typeof t === 'string' ? t : t?.side || t?.all || BLOCKS[id]?.name;
  const p = painterFor(n); c = [90, 90, 90];
  if (p) {
    const img = new Uint8ClampedArray(1024); p(img, mulberry(seedFromString(n)), 0);
    let r = 0, g = 0, b = 0, w = 0;
    for (let i = 0; i < 1024; i += 4) if (img[i + 3] > 127) { r += img[i]; g += img[i + 1]; b += img[i + 2]; w++; }
    if (w) c = [r / w, g / w, b / w];
    if (Math.max(...c) - Math.min(...c) < 8 && /leaves/.test(n)) c = c.map((v, k) => v * GREEN[k]);   // grey tiles are biome tinted
  }
  cache.set(id, c); return c;
}
const CW = 40, CH = 48, N = 6, Z = 3, W = CW * N, H = CH * biomes.length;
const buf = new Uint8ClampedArray(W * H * 3);
for (let i = 0; i < W * H; i++) buf.set([150, 172, 196], i * 3);
biomes.forEach((biome, row) => {
  for (let k = 0; k < N; k++) {
    const sp = speciesFor(7, biome, {}, k % 3), cells = new Map();
    growTree((x, y, z, id) => cells.set(`${x},${y},${z}`, [x, y, z, id]), null, 0, 0, 0, sp, mulberry(1000 + k * 77));
    const all = [...cells.values()].filter((c) => c[3] > 0).sort((a, b) => a[2] - b[2]);
    for (const [x, y, z, id] of all) {
      const px = k * CW + (CW >> 1) + x, py = row * CH + CH - 5 - y;
      if (px < k * CW || px >= (k + 1) * CW || py < row * CH || py >= (row + 1) * CH) continue;
      const sh = Math.max(0.55, Math.min(1.2, 0.9 + z * 0.045));
      buf.set(colour(id).map((v) => v * sh), (py * W + px) * 3);
    }
    for (let x = 0; x < CW; x++) buf.set([60, 70, 50], ((row * CH + CH - 4) * W + k * CW + x) * 3);
    if (!k) console.log(row, biome, sp.family, sp.shape);
  }
});
const crcT = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc = (b) => { let c = 0xffffffff; for (const v of b) c = crcT[(c ^ v) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const chunk = (t, d) => { const l = Buffer.alloc(4); l.writeUInt32BE(d.length); const body = Buffer.concat([Buffer.from(t), d]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(body)); return Buffer.concat([l, body, c]); };
const raw = Buffer.alloc(H * Z * (W * Z * 3 + 1));
for (let y = 0; y < H * Z; y++) for (let x = 0; x < W * Z; x++) { const s = (((y / Z) | 0) * W + ((x / Z) | 0)) * 3, d = y * (W * Z * 3 + 1) + 1 + x * 3; raw[d] = buf[s]; raw[d + 1] = buf[s + 1]; raw[d + 2] = buf[s + 2]; }
const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(W * Z, 0); ihdr.writeUInt32BE(H * Z, 4); ihdr[8] = 8; ihdr[9] = 2;
mkdirSync('_iter/tiles', { recursive: true });
writeFileSync(`_iter/tiles/${label}.png`, Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]));
console.log(`wrote _iter/tiles/${label}.png`);
process.exit(0);
