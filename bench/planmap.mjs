// Render an area of the 2D world plan (src/plan2d) to a PNG for review.
//   node bench/planmap.mjs [--seed 42] [--x X --z Z] [--size 4096] [--px 512] [--layers terrain,states,...] [--out plan.png]
// x/z: top-left corner (default: centred on spawn). Layers: terrain states|cultures trunk routes pois burgs valley labels.
import fs from 'fs';
import zlib from 'zlib';
import { WorldGen } from '../src/worldgen.js';
import { renderPlan } from '../src/plan2d/render.js';
import { burgContract, envOf } from '../src/plan2d/index.js';
const argv = process.argv.slice(2), opt = (k, d) => { const i = argv.indexOf('--' + k); return i >= 0 ? argv[i + 1] : d; };
const seed = +opt('seed', 42), size = +opt('size', 4096), px = +opt('px', 512), out = opt('out', 'plan.png');
const x = opt('x') !== undefined ? +opt('x') : -size / 2, z = opt('z') !== undefined ? +opt('z') : -size / 2;
const g = new WorldGen(seed), t = performance.now();
// the settlement layouts (structgen/layout2d.js) as the plan's 'layout' sub-layer, when that planner is present
try { const { layout2d } = await import('../src/structgen/layout2d.js'); g.plan.sublayer('layout', (plan, b) => { const B = burgContract(plan, b); return B ? layout2d(B, envOf(plan)) : null; }); } catch (e) { console.log('no settlement layout:', e.message); }
const img = renderPlan(g, { x, z, size, px, layers: opt('layers') ? opt('layers').split(',') : undefined });
const raw = Buffer.alloc((px * 3 + 1) * px);
for (let y = 0; y < px; y++) { raw[y * (px * 3 + 1)] = 0; Buffer.from(img.rgb.buffer, y * px * 3, px * 3).copy(raw, y * (px * 3 + 1) + 1); }
const crc = (b) => { let c = ~0; for (const v of b) { c ^= v; for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1)); } return ~c >>> 0; };
const chunk = (ty, d) => { const l = Buffer.alloc(4); l.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(ty), d]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([l, td, c]); };
const ih = Buffer.alloc(13); ih.writeUInt32BE(px, 0); ih.writeUInt32BE(px, 4); ih[8] = 8; ih[9] = 2;
fs.writeFileSync(out, Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ih), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]));
console.log(`plan map ${out}: (${x},${z}) ${size} blocks at ${px}px in ${((performance.now() - t) / 1000).toFixed(1)} s`, JSON.stringify(img.legend));
