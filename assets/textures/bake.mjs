// Bakes licensed 16x16 pack tiles into src/texture_pack_data.js (palette + indices per tile), copies
// the used source PNGs to assets/textures/<pack>/ and writes assets/textures/manifest.json.
// No dependencies. It only READS PNG files from the downloaded pack directory (never runs anything there).
//   node assets/textures/bake.mjs <path to PixelPerfectionCE-master>
// The mapping below is "our tile name -> pack texture"; textures.js decides per tile (TILE_SOURCE) whether
// the pack tile or our procedural painter is used, and harmonises pack tiles at atlas build time.
import { inflateSync } from 'node:zlib';
import { readFileSync, writeFileSync, mkdirSync, copyFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url)), ROOT = path.resolve(HERE, '../..');
const SRC = path.resolve(process.argv[2] || '');
const BLOCK_DIR = path.join(SRC, 'assets/minecraft/textures/block');
if (!existsSync(BLOCK_DIR)) { console.error('usage: node assets/textures/bake.mjs <PixelPerfectionCE-master dir>'); process.exit(1); }

export const PACKS = {
  ppce: {
    name: 'Pixel Perfection Community Edition', author: 'XSSheep (original), Pixel Perfection CE contributors',
    url: 'https://github.com/Athemis/PixelPerfectionCE', licence: 'CC-BY-SA-4.0', licenceUrl: 'https://creativecommons.org/licenses/by-sa/4.0/',
    excluded: ['entity/banner/globe.png (listed in content_with_issues.md)'],
  },
};
const COLORS16 = ['white', 'light_gray', 'gray', 'black', 'brown', 'red', 'orange', 'yellow', 'lime', 'green', 'cyan', 'light_blue', 'blue', 'purple', 'magenta', 'pink'];
// our tile name -> pack texture (block/<name>.png). Tile names not registered yet are kept so they activate
// as soon as the importer registers them (wood doors/trapdoors, lantern, blue ice, item frame).
const WOOD_ALIAS = { pine: 'spruce', birch: 'birch', kapok: 'jungle', acacia: 'acacia', duskwood: 'dark_oak', emberheart: 'crimson', glimmerwood: 'warped' };
export const MAP = {
  ...Object.fromEntries(COLORS16.flatMap(c => [
    [`${c}_wool`, `${c}_wool`], [`${c}_fired_clay`, `${c}_terracotta`], [`${c}_glazed_tiles`, `${c}_glazed_terracotta`],
    [`${c}_plaster`, `${c}_concrete`], [`${c}_plaster_powder`, `${c}_concrete_powder`],
  ])),
  fired_clay: 'terracotta',
  door_top: 'oak_door_top', door_bottom: 'oak_door_bottom', oak_trapdoor: 'oak_trapdoor',
  ...Object.fromEntries(Object.entries(WOOD_ALIAS).flatMap(([ours, mc]) => [[`${ours}_door_top`, `${mc}_door_top`], [`${ours}_door_bottom`, `${mc}_door_bottom`], [`${ours}_trapdoor`, `${mc}_trapdoor`]])),
  ladder: 'ladder', iron_bars: 'iron_bars', iron_chain: 'chain', coal_block: 'coal_block', scaffold_side: 'scaffolding_side', scaffold_top: 'scaffolding_top',
  barrel_top: 'barrel_top', barrel_side: 'barrel_side', composter_top: 'composter_top', composter_side: 'composter_side',
  loom_top: 'loom_top', loom_side: 'loom_side', cauldron_top: 'cauldron_top', cauldron_side: 'cauldron_side',
  jukebox_top: 'jukebox_top', jukebox_side: 'jukebox_side', anvil_top: 'anvil_top', anvil_side: 'anvil',
  chipped_anvil_top: 'chipped_anvil_top', damaged_anvil_top: 'damaged_anvil_top', lectern_top: 'lectern_top', lectern_side: 'lectern_sides',
  grindstone_side: 'grindstone_side', stonecutter_top: 'stonecutter_top', stonecutter_side: 'stonecutter_side',
  lantern: 'lantern', blue_ice: 'blue_ice', item_frame: 'item_frame',
};

// ---- minimal PNG decoder (8-bit and palette PNGs, all filter types) ----
function decodePNG(buf) {
  let p = 8, w = 0, h = 0, depth = 0, ctype = 0, pal = null, trns = null; const idat = [];
  while (p < buf.length) {
    const len = buf.readUInt32BE(p), type = buf.toString('ascii', p + 4, p + 8), d = buf.subarray(p + 8, p + 8 + len);
    if (type === 'IHDR') { w = d.readUInt32BE(0); h = d.readUInt32BE(4); depth = d[8]; ctype = d[9]; if (d[12]) throw new Error('interlaced PNG'); }
    else if (type === 'PLTE') pal = d; else if (type === 'tRNS') trns = d; else if (type === 'IDAT') idat.push(d);
    p += 12 + len;
  }
  const ch = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[ctype], bpp = Math.max(1, (ch * depth) >> 3), stride = (w * ch * depth + 7) >> 3;
  const raw = inflateSync(Buffer.concat(idat)), out = new Uint8Array(stride * h);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (stride + 1)], line = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1)), o = y * stride;
    for (let x = 0; x < stride; x++) {
      const a = x >= bpp ? out[o + x - bpp] : 0, b = y ? out[o - stride + x] : 0, c = x >= bpp && y ? out[o - stride + x - bpp] : 0;
      const pa = Math.abs(b - c), pb = Math.abs(a - c), pc = Math.abs(a + b - 2 * c);
      out[o + x] = (line[x] + [0, a, b, (a + b) >> 1, pa <= pb && pa <= pc ? a : pb <= pc ? b : c][f]) & 255;
    }
  }
  const rgba = new Uint8Array(w * h * 4), sample = (y, i) => depth === 8 ? out[y * stride + i] : (out[y * stride + ((i * depth) >> 3)] >> (8 - depth - ((i * depth) & 7))) & ((1 << depth) - 1);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const k = (y * w + x) * 4;
    if (ctype === 3) { const v = sample(y, x); rgba[k] = pal[v * 3]; rgba[k + 1] = pal[v * 3 + 1]; rgba[k + 2] = pal[v * 3 + 2]; rgba[k + 3] = trns && v < trns.length ? trns[v] : 255; }
    else if (ctype === 0 || ctype === 4) { const g = sample(y, x * ch); rgba[k] = rgba[k + 1] = rgba[k + 2] = depth === 8 ? g : g * 255 / ((1 << depth) - 1); rgba[k + 3] = ctype === 4 ? out[y * stride + x * 2 + 1] : 255; }
    else { const i = y * stride + x * ch; rgba[k] = out[i]; rgba[k + 1] = out[i + 1]; rgba[k + 2] = out[i + 2]; rgba[k + 3] = ctype === 6 ? out[i + 3] : 255; }
  }
  return { w, h, rgba };
}

const tiles = {}, manifest = { packs: PACKS, tiles: {} }, missing = [];
mkdirSync(path.join(HERE, 'ppce'), { recursive: true });
for (const [ours, mc] of Object.entries(MAP)) {
  const f = path.join(BLOCK_DIR, mc + '.png');
  if (!existsSync(f)) { missing.push(`${ours} <- ${mc}`); continue; }
  const { w, h, rgba } = decodePNG(readFileSync(f));
  if (w !== 16 || h % 16) { missing.push(`${ours} <- ${mc} (${w}x${h})`); continue; }
  // first 16x16 frame (animated strips keep frame 0); palette + one index byte per pixel
  const palette = [], idx = new Uint8Array(256), key = new Map();
  for (let i = 0; i < 256; i++) {
    const k = (rgba[i * 4] << 24 | rgba[i * 4 + 1] << 16 | rgba[i * 4 + 2] << 8 | rgba[i * 4 + 3]) >>> 0;
    if (!key.has(k)) { key.set(k, palette.length); palette.push(k.toString(16).padStart(8, '0')); }
    idx[i] = key.get(k);
  }
  if (palette.length > 256) { missing.push(`${ours} <- ${mc} (too many colours)`); continue; }
  tiles[ours] = { s: 'ppce', p: palette.join(''), i: Buffer.from(idx).toString('base64') };
  copyFileSync(f, path.join(HERE, 'ppce', mc + '.png'));
  manifest.tiles[ours] = { pack: 'ppce', file: `ppce/${mc}.png`, source: `assets/minecraft/textures/block/${mc}.png`, licence: PACKS.ppce.licence };
}
const js = `// GENERATED by assets/textures/bake.mjs - do not edit. Licensed pack tiles (see assets/textures/LICENSES.md).
// Each tile: s = pack id, p = palette (rrggbbaa hex, concatenated), i = base64 of 256 palette indices.
// CC-BY-SA-4.0 tiles (pack 'ppce'): attribution in LICENSES.md; share-alike applies to these tiles.
export const PACK_SOURCES = ${JSON.stringify(Object.fromEntries(Object.entries(PACKS).map(([k, v]) => [k, { name: v.name, author: v.author, url: v.url, licence: v.licence }])))};
export const PACK_TILES = ${JSON.stringify(tiles)};
`;
writeFileSync(path.join(ROOT, 'src/texture_pack_data.js'), js);
writeFileSync(path.join(HERE, 'manifest.json'), JSON.stringify(manifest, null, 1));
console.log('baked', Object.keys(tiles).length, 'tiles,', (js.length / 1024).toFixed(1), 'KB; missing:', missing.length ? '\n  ' + missing.join('\n  ') : 'none');
