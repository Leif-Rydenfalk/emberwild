// Building gallery / parameter sweep: every building type (or the ones asked for) built by its grammar from
// derived parameters, rendered isometric, tiled into one labelled contact sheet.
//   node bench/structgen-gallery.mjs                         all types, wealth 0.2 / 0.5 / 0.85, a city
//   node bench/structgen-gallery.mjs --types smithy,inn --wealth 0,0.25,0.5,0.75,1 --cls town --group north
//   node bench/structgen-gallery.mjs --tune stoneAt=0.4,0.6,0.8 --types townhouse   (sweeps a TUNE knob)
//   options: --door D (3 default; 2 faces the camera), --out DIR (default bench/out), --S pixels per block (3), --seed N, --ruined, --name FILE
import fs from 'node:fs';
import '../src/gameplay_blocks.js';
import { render } from './structgen-iso.mjs';
import { writePNG } from './png.mjs';
import { VoxelSink } from '../src/structgen/sim.js';
import { fakeTerrain } from '../src/structgen/terrain.js';
import { Plan, Rand } from '../src/structgen/core.js';
import { makePalette } from '../src/structgen/palette.js';
import { surfaceFor } from '../src/structgen/arch.js';
import { TYPES, TYPE_NAMES, TUNE, setTune, derive, plotSize } from '../src/structgen/params.js';
import { buildType } from '../src/structgen/buildings.js';

const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i < 0 ? d : (process.argv[i + 1] ?? true); };
const types = arg('types') ? arg('types').split(',') : TYPE_NAMES;
const wealths = String(arg('wealth', '0.2,0.5,0.85')).split(',').map(Number);
const cls = arg('cls', 'city'), group = arg('group', 'temperate'), S = +arg('S', 3), seed = +arg('seed', 7), out = arg('out', 'bench/out'), living = !process.argv.includes('--ruined');
const tune = arg('tune') ? arg('tune').split('=') : null;   // key=v1,v2,...
const sweep = tune ? tune[1].split(',').map(Number).map(v => ({ label: tune[0] + '=' + v, set: () => setTune({ [tune[0]]: v }), wealth: 0.5 })) : wealths.map(w => ({ label: 'w' + w, set: () => {}, wealth: w }));
const base = { ...TUNE };
fs.mkdirSync(out, { recursive: true });
const BIOME = { temperate: 'plains', birch: 'meadow', north: 'pine_taiga', dark: 'dark_forest', desert: 'desert', savanna: 'savanna', jungle: 'rainforest', wet: 'swamp' }[group] || 'plains';

const tiles = [];
for (const t of types) {
  if (!TYPES[t]) { console.log('no such type', t); continue; }
  for (const sw of sweep) {
    setTune(base); sw.set();
    const T = fakeTerrain({ base: 100, amp: 0, seed: 1 });
    T.biome = () => BIOME;
    const site = { type: 'settlement', kind: 'settlement', x: 0, z: 0, y: 100, id: seed };
    const plan = new Plan(site, T), rng = new Rand(seed * 31 + t.length, 1, seed);
    const story = { living, severity: living ? 0 : 0.6, age: living ? 'pristine' : 'weathered', flags: {}, heraldry: 1 };
    const P = makePalette(rng.sub(1), BIOME, story, {});
    const p = derive(t, { cls, wealth: sw.wealth, ward: 'residential', wardWealth: 0, core: sw.wealth > 0.6, group, edge: 0.3 }, rng.sub(2));
    const ps = plotSize(p, cls), front = ps.front, deep = ps.deep;
    const bw = p.gableFront ? p.d : p.w, bd = p.gableFront ? p.w : p.d, x0 = -(front >> 1), z0 = 0;
    const bx0 = x0 + ((front - bw) >> 1);
    const plot = { x0, z0, x1: x0 + front - 1, z1: z0 + deep - 1, b: [bx0, z0, bx0 + bw - 1, z0 + bd - 1], door: +arg('door', 3), index: 0 };   // --door 2 faces the viewer
    buildType(plan, plot, p, { P, biome: BIOME, story, rng: rng.sub(3), seed: P.seed, surf: surfaceFor(group), y: 100, T });
    const sink = new VoxelSink(T), bb = plan.bb;
    for (let cx = Math.floor(bb.x0 / 16); cx <= Math.floor(bb.x1 / 16); cx++) for (let cz = Math.floor(bb.z0 / 16); cz <= Math.floor(bb.z1 / 16); cz++) plan.emit(sink, cx * 16, bb.y0, cz * 16, cx * 16 + 15, bb.y1, cz * 16 + 15);
    const pad = 3, img = render((x, y, z) => sink.get(x, y, z), { x0: bb.x0 - pad, x1: bb.x1 + pad, z0: bb.z0 - pad, z1: bb.z1 + pad, y0: 97, y1: Math.min(bb.y1, 160) }, null, { S });
    const desc = `${t} ${sw.label} ${p.style}/${p.roofMat} ${p.floors}f`;
    tiles.push({ img, label: [t, `${sw.label} ${p.style}/${p.roofMat} ${p.floors}f`] });
    console.log(desc, `${p.w}x${p.d}`, p.roof, p.jetty ? 'jetty' : '', p.dormers ? 'dormers' + p.dormers : '', p.balcony ? 'balcony' : '', p.sign ? 'sign' : '', p.awning ? 'awning' : '', p.tower ? 'tower' : '', p.yard.join('+'));
  }
}
setTune(base);
// contact sheet: rows of tiles, a label above each (a 3x5 pixel font)
const FONT = { a: '25755', b: '6d6d6', c: '74447', d: '6d5d6', e: '74647', f: '74644', g: '74557', h: '55755', i: '72227', j: '11157', k: '55655', l: '44447', m: '57755', n: '75555', o: '75557', p: '75744', q: '75711', r: '75655', s: '74717', t: '72222', u: '55557', v: '55552', w: '55775', x: '55255', y: '55222', z: '71247', '0': '75557', '1': '26227', '2': '71747', '3': '71717', '4': '55711', '5': '74717', '6': '74757', '7': '71111', '8': '75757', '9': '75711', '.': '00002', '=': '07070', '/': '11244', '_': '00007', ' ': '00000', '+': '02720', '-': '00700' };
const cols = Math.max(1, sweep.length === 1 ? 8 : sweep.length), cw = Math.max(...tiles.map(t => t.img.w)), lh = 26;
const rowsH = []; for (let i = 0; i < tiles.length; i += cols) rowsH.push(Math.max(...tiles.slice(i, i + cols).map(t => t.img.h)) + lh);
const W = cols * cw, Hh = rowsH.reduce((a, b) => a + b, 0), sheet = new Uint8ClampedArray(W * Hh * 4);
for (let k = 0; k < sheet.length; k += 4) { sheet[k] = 22; sheet[k + 1] = 24; sheet[k + 2] = 30; sheet[k + 3] = 255; }
let oy = 0;
tiles.forEach((t, i) => {
  const c = i % cols; if (c === 0 && i) oy += rowsH[i / cols - 1];
  const ox = c * cw;
  // label
  t.label.forEach((line, ln) => [...line.toLowerCase()].forEach((ch, n) => { const f = FONT[ch] || FONT[' ']; if (4 + n * 8 + 8 > cw) return; for (let r = 0; r < 5; r++) { const bits = parseInt(f[r], 16); for (let q = 0; q < 3; q++) if (bits & (4 >> q)) for (let a = 0; a < 2; a++) for (let b2 = 0; b2 < 2; b2++) { const x = ox + 4 + n * 8 + q * 2 + a, y = oy + 2 + ln * 12 + r * 2 + b2; if (x < W) { const k = (y * W + x) * 4; sheet[k] = ln ? 170 : 240; sheet[k + 1] = ln ? 170 : 225; sheet[k + 2] = ln ? 160 : 180; } } } }));
  for (let y = 0; y < t.img.h; y++) for (let x = 0; x < t.img.w; x++) { const s = (y * t.img.w + x) * 4, d = ((oy + lh + y) * W + ox + x) * 4; sheet[d] = t.img.data[s]; sheet[d + 1] = t.img.data[s + 1]; sheet[d + 2] = t.img.data[s + 2]; }
});
const name = arg('name', tune ? `sweep_${tune[0]}` : types.length === TYPE_NAMES.length ? `gallery_${cls}_${group}` : `gallery_${types.join('-')}`);
writePNG(`${out}/${name}.png`, W, Hh, sheet);
console.log(tiles.length, 'tiles ->', `${out}/${name}.png`, `${W}x${Hh}`);
