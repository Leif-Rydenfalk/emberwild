// Boot smoke (npm run smoke): the browser boot without a browser, in a few seconds.
// 1. stubs just enough DOM (canvas 2d, storage, location, timers) and imports every module src/main.js imports,
//    in the same order (three's post-processing addons are skipped: they need the import map)
// 2. runs the registry steps of the Game constructor: applyNames, registerLogSmelting, finalizeRecipes,
//    registerTextureVariants, registerOrientations, then paints the whole atlas into a fake canvas
// 3. checks registries: every name maps to a def with that name (an id collision overwrites a def), block ids
//    inside their ranges, atlas tiles within the atlas, recipe outputs and inputs that exist
// 4. starts src/worker.js in a worker thread (its own module realm, like the browser), generates the first
//    ring around spawn and meshes it, and compares the worker's block/texture tables with the main thread's
// Fails (exit 1) on any exception, collision or mismatch. Options: --seed S, --ring R (default 1 = 3x3 columns),
// --inject collision|painter (self-test: the smoke must fail), --dist DIR (also load the built chunks), --dist-only DIR (only that).
import fs from 'fs';
import path from 'path';
import { Worker } from 'worker_threads';
import * as nodeModule from 'node:module';
import { pathToFileURL } from 'url';

const root = path.resolve(new URL('..', import.meta.url).pathname);
const argv = process.argv.slice(2), opt = (k, d) => { const i = argv.indexOf('--' + k); return i >= 0 ? argv[i + 1] : d; };
const seed = opt('seed', '42'), ring = +opt('ring', 1);
let T0 = performance.now(); const errors = [], notes = [];
const lap = (what) => notes.push(`${what} ${Math.round(performance.now() - T0)} ms`);
const fail = (msg) => { errors.push(msg); };
process.on('uncaughtException', (e) => fail('uncaught: ' + (e?.stack || e)));
process.on('unhandledRejection', (e) => fail('unhandled rejection: ' + (e?.stack || e)));

// ---------- 1. browser stubs ----------
export function installStubs(g = globalThis) {
  const noop = () => {};
  const ctx2d = () => new Proxy({ canvas: null }, { get(t, k) {
    if (k in t) return t[k];
    if (k === 'createImageData') return (w, h) => ({ width: w.width || w, height: w.height || h, data: new Uint8ClampedArray((w.width || w) * (w.height || h) * 4) });
    if (k === 'getImageData') return (x, y, w, h) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) });
    if (k === 'measureText') return () => ({ width: 8 });
    if (k === 'createLinearGradient' || k === 'createRadialGradient' || k === 'createPattern') return () => ({ addColorStop: noop });
    return noop;
  }, set(t, k, v) { t[k] = v; return true; } });
  const el = (tag) => {
    const e = { tagName: String(tag).toUpperCase(), style: { setProperty: noop }, dataset: {}, children: [], childNodes: [], classList: { add: noop, remove: noop, toggle: noop, contains: () => false },
      width: 300, height: 150, appendChild(c) { this.children.push(c); return c; }, append: noop, prepend: noop, remove: noop, removeChild: noop, insertBefore: (c) => c, replaceChildren: noop,
      addEventListener: noop, removeEventListener: noop, setAttribute: noop, getAttribute: () => null, removeAttribute: noop, querySelector: () => el('div'), querySelectorAll: () => [],
      getBoundingClientRect: () => ({ x: 0, y: 0, left: 0, top: 0, width: 300, height: 150, right: 300, bottom: 150 }), focus: noop, blur: noop, click: noop,
      toDataURL: () => 'data:,', textContent: '', innerHTML: '', value: '', cloneNode() { return el(tag); } };
    if (e.tagName === 'CANVAS') { const c = ctx2d(); e.getContext = () => c; }
    return e;
  };
  const doc = { createElement: el, createElementNS: (_, t) => el(t), createTextNode: (t) => ({ textContent: t }), createDocumentFragment: () => el('fragment'),
    getElementById: () => el('div'), querySelector: (s) => (/meta/.test(s) ? null : el('div')), querySelectorAll: () => [], addEventListener: noop, removeEventListener: noop,
    body: el('body'), head: el('head'), documentElement: el('html'), fonts: { load: async () => [], ready: Promise.resolve(), add: noop }, hidden: false, visibilityState: 'visible', exitPointerLock: noop };
  const store = () => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), clear: () => m.clear(), key: (i) => [...m.keys()][i] ?? null, get length() { return m.size; } }; };
  const define = (k, v) => { try { if (g[k] === undefined) Object.defineProperty(g, k, { value: v, writable: true, configurable: true }); } catch {} };
  define('window', g); define('self', g); define('document', doc);
  define('location', { search: '', pathname: '/emberwild/', href: 'http://localhost/emberwild/', origin: 'http://localhost', host: 'localhost', protocol: 'http:', reload: noop });
  define('localStorage', store()); define('sessionStorage', store());
  define('requestAnimationFrame', () => 0); define('cancelAnimationFrame', noop);
  define('addEventListener', noop); define('removeEventListener', noop); define('dispatchEvent', noop);
  define('innerWidth', 1280); define('innerHeight', 720); define('devicePixelRatio', 1);
  define('matchMedia', () => ({ matches: false, addEventListener: noop, addListener: noop }));
  define('Image', class { constructor() { this.onload = null; } set src(v) {} });
  define('HTMLCanvasElement', class {}); define('OffscreenCanvas', class { constructor(w, h) { Object.assign(this, el('canvas'), { width: w, height: h }); } });
  define('getComputedStyle', () => ({ getPropertyValue: () => '' }));
  define('indexedDB', undefined);
  define('Worker', class { constructor() { this.onmessage = null; } postMessage() {} terminate() {} addEventListener() {} });
}

// ---------- registry checks ----------
export function fingerprint(B) {
  const blocks = []; for (let i = 0; i < B.BLOCKS.length; i++) if (B.BLOCKS[i]) blocks.push(i + ':' + B.BLOCKS[i].name);
  return { blocks: blocks.length, blockSig: hash(blocks.join('|')), tex: B.TEX.names.length, texSig: hash(B.TEX.names.join('|')) };
}
function hash(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return (h >>> 0).toString(16); }

// the browser's import map: bare 'three' (used by vendor/jsm addons) is vendor/three.module.js
export function mapThree() {
  const three = pathToFileURL(path.join(root, 'vendor/three.module.js')).href;
  if (nodeModule.registerHooks) {
    nodeModule.registerHooks({ resolve: (spec, ctx, next) => (spec === 'three' ? { url: three, shortCircuit: true } : next(spec, ctx)) });
  } else if (nodeModule.register) {
    const src = `export async function resolve(s, c, n) { return s === 'three' ? { url: ${JSON.stringify(three)}, shortCircuit: true } : n(s, c); }`;
    nodeModule.register('data:text/javascript,' + encodeURIComponent(src));
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname)) {
  installStubs(); mapThree();
  const distOnly = argv.includes('--dist-only');
  // the full smoke is a heavy job: wait for the machine-wide test queue (test/lock.mjs); --dist-only is light
  if (!distOnly) { await (await import('./lock.mjs')).acquire(`npm run smoke in ${root}`, { maxMin: 10 }); T0 = performance.now(); }
  if (!distOnly) {
  // ---------- 2. main.js's imports, in order ----------
  const mainSrc = fs.readFileSync(path.join(root, 'src/main.js'), 'utf8');
  const specs = [...mainSrc.matchAll(/^import\s+(?:[^'";]*?\s+from\s+)?['"]([^'"]+)['"]/gm)].map(m => m[1]).filter(s => s.startsWith('.'));
  for (const s of specs) {
    try { await import(path.join(root, 'src', s)); } catch (e) { fail(`import ${s}: ${e?.stack || e}`); }
  }
  lap(`imported ${specs.length} modules`);
  const B = await import(path.join(root, 'src/blocks.js'));
  const T = await import(path.join(root, 'src/textures.js'));
  const R = await import(path.join(root, 'src/recipes.js'));
  const O = await import(path.join(root, 'src/orient.js'));
  const N = await import(path.join(root, 'src/names.js'));
  // self-test: --inject collision|painter must make the smoke fail
  const inject = opt('inject', null);
  if (inject === 'collision') B.registerBlock(1, 'smoke_dupe_of_stone');
  if (inject === 'painter') T.addPainter('stone', () => { throw new Error('injected painter crash'); });
  const step = (name, fn) => { try { fn(); } catch (e) { fail(`${name}: ${e?.stack || e}`); } };
  step('applyNames', () => N.applyNames());
  step('registerLogSmelting', () => R.registerLogSmelting());
  step('finalizeRecipes', () => R.finalizeRecipes(true));
  step('registerTextureVariants', () => T.registerTextureVariants());
  step('registerOrientations', () => O.registerOrientations());
  lap('registries');
  // ---------- 4. worker: first ring + meshes (runs in its thread while the atlas paints here) ----------
  const { WorldGen } = await import(path.join(root, 'src/worldgen.js'));
  const sp = new WorldGen(seed).spawnPoint(0), scx = Math.floor(sp[0] / 16), scz = Math.floor(sp[2] / 16), scy = Math.floor(sp[1] / 16);
  const blocksUrl = pathToFileURL(path.join(root, 'src/blocks.js')).href;
  const workerUrl = pathToFileURL(path.join(root, 'src/worker.js')).href;
  const shim = `
    import { parentPort } from 'worker_threads';
    globalThis.self = globalThis; globalThis.onmessage = null; globalThis.postMessage = (m) => parentPort.postMessage(m);
    parentPort.on('message', async (d) => {
      if (d.t === 'fingerprint') { const B = await import(${JSON.stringify(blocksUrl)}); parentPort.postMessage({ t: 'fp', fp: (${fingerprint.toString()})(B) }); return; }
      globalThis.onmessage?.({ data: d });
    });
    function hash(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return (h >>> 0).toString(16); }
    await import(${JSON.stringify(workerUrl)});
    parentPort.postMessage({ t: 'ready' });`;
  const w = new Worker(new URL('data:text/javascript,' + encodeURIComponent(shim)));
  const want = new Set(), got = { mesh: 0, tris: 0 }, list = [scy - 2, scy - 1, scy, scy + 1, scy + 2].filter(y => y >= -4);
  let wfp = null;
  const done = new Promise((resolve) => {
    const timer = setTimeout(() => { fail(`worker: first ring not meshed after ${(+process.env.SMOKE_WORKER_MS || 15000) / 1000} s (${got.mesh}/${want.size} columns)`); resolve(); }, (+process.env.SMOKE_WORKER_MS || 15000));
    w.on('error', (e) => { fail('worker crashed: ' + (e?.stack || e)); clearTimeout(timer); resolve(); });
    w.on('message', (m) => {
      if (m.t === 'ready') {
        w.postMessage({ t: 'init', seed, extraBlocks: [], core: 'wasm', lv: true, share: false });
        w.postMessage({ t: 'dim', dim: 0 });
        for (let dx = -ring; dx <= ring; dx++) for (let dz = -ring; dz <= ring; dz++) {
          want.add((scx + dx) + ',' + (scz + dz));
          w.postMessage({ t: 'load', dim: 0, cx: scx + dx, cz: scz + dz, p: dx * dx + dz * dz, gen: 1, list, data: [], remesh: [], geo: [], force: true, vol: list, tint: true });
        }
      } else if (m.t === 'core') notes.push(`worker core: ${m.wasm ? 'wasm' : 'js'}`);
      else if (m.t === 'error') fail(`worker error at ${m.cx},${m.cy},${m.cz}: ${m.msg}`);
      else if (m.t === 'mesh') {
        if (want.has(m.cx + ',' + m.cz)) { want.delete(m.cx + ',' + m.cz); got.mesh++; const idx = m.mesh?.index || m.mesh?.opaque?.index; got.tris += idx ? idx.length / 3 : 0; }
        if (!want.size) w.postMessage({ t: 'fingerprint' });
      } else if (m.t === 'fp') { wfp = m.fp; clearTimeout(timer); resolve(); }
    });
  });
  // atlas: paint every tile; a painter that throws names itself here
  step('buildAtlas', () => {
    const canvas = document.createElement('canvas');
    try { T.buildAtlas(canvas); } catch (e) {
      // find the tile: repaint one tile at a time with a one-name TEX
      const names = B.TEX.names.slice(); let bad = null;
      for (const n of names) { const saved = B.TEX.names.splice(0); B.TEX.names.push(n); try { T.buildAtlas(document.createElement('canvas')); } catch { bad = n; } B.TEX.names.splice(0, B.TEX.names.length, ...saved); if (bad) break; }
      throw new Error(`painter for tile '${bad}' threw: ${e?.stack || e}`);
    }
  });
  lap('atlas painted');
  // ---------- 3. registry checks ----------
  const capacity = T.COLS * (T.atlasRows ? T.atlasRows() : T.ATLAS_ROWS);
  if (B.TEX.names.length > capacity) fail(`atlas overflow: ${B.TEX.names.length} tiles > ${capacity}`);
  const dupTex = B.TEX.names.filter((n, i) => B.TEX.index[n] !== i); if (dupTex.length) fail(`texture index mismatch: ${dupTex.slice(0, 5)}`);
  for (const [name, id] of Object.entries(B.BY_NAME)) {
    const d = B.ITEMS[id];
    if (!d) fail(`'${name}' -> id ${id} has no def`);
    else if (d.name !== name && !d.alias && !(d.aliases || []).includes(name)) fail(`id collision: id ${id} is '${d.name}' but '${name}' was registered with it too`);
  }
  for (let i = 0; i < B.BLOCKS.length; i++) {
    const d = B.BLOCKS[i]; if (!d) continue;
    if (d.id !== i) fail(`BLOCKS[${i}] holds '${d.name}' with id ${d.id}`);
    for (const f of ['top', 'bottom', 'side', 'front']) if (d.tiles && !(d.tiles[f] >= 0 && d.tiles[f] < B.TEX.names.length)) { fail(`block '${d.name}' ${f} tile ${d.tiles[f]} outside the atlas`); break; }
  }
  for (const id of Object.keys(B.ITEMS)) { const d = B.ITEMS[id]; if (!(d.icon >= 0 && d.icon < B.TEX.names.length)) fail(`item '${d.name}' icon ${d.icon} outside the atlas`); }
  let badRecipes = 0;
  for (const r of R.RECIPES) {
    const ids = [r.out?.[0] ?? r.out?.id ?? r.out, ...(r.in || r.ingredients || []).flat(2).filter(x => typeof x === 'number')];
    if (ids.some(x => typeof x === 'number' && x > 0 && !B.ITEMS[x])) { if (badRecipes++ < 5) fail(`recipe with an unknown id: ${JSON.stringify(r).slice(0, 160)}`); }
  }
  const mainFp = fingerprint(B);
  lap(`checked ${mainFp.blocks} blocks, ${Object.keys(B.ITEMS).length} items, ${mainFp.tex} tiles, ${R.RECIPES.length} recipes`);

  await done;
  await w.terminate();
  lap(`worker meshed ${got.mesh} columns around spawn ${sp.map(Math.round)}`);
  if (wfp) {
    if (wfp.blockSig !== mainFp.blockSig) notes.push(`note: worker knows ${wfp.blocks} blocks, main ${mainFp.blocks} (main-only packages register more)`);
    if (wfp.texSig !== mainFp.texSig) {
      // tile ids must agree for every tile the worker knows: the worker's list must be a prefix of main's
      if (wfp.tex > mainFp.tex) fail(`worker has more texture tiles (${wfp.tex}) than main (${mainFp.tex})`);
      else notes.push(`note: worker ${wfp.tex} tiles, main ${mainFp.tex}`);
    }
  }
  // ---------- 6. mods: everything in mods/index.json (listed-but-off ones too) loads through the mod host ----------
  try {
    const { ModHost, dataImporter } = await import(path.join(root, 'src/mods.js'));
    const MG = await import(path.join(root, 'src/modgen.js'));
    const { Section } = await import(path.join(root, 'src/chunkstore.js'));
    const modDir = path.join(root, 'mods') + '/', idx = JSON.parse(fs.readFileSync(modDir + 'index.json', 'utf8'));
    const all = [...(idx.mods || []), ...(idx.entries || [])].map(e => typeof e === 'string' ? e : e.file);
    const fake = { headless: true, gen: new WorldGen(seed), events: { on() {} }, ui: { chat() {}, toast() {} }, world: { get: () => 0, set() {}, setMany() {} } };
    const host = new ModHost(fake, { headless: true, importer: dataImporter, enable: all, log: () => {},
      source: { index: async () => idx, read: async (f) => fs.readFileSync(modDir + f, 'utf8'), asset: async (b, p) => new Uint8Array(fs.readFileSync(modDir + b + p)) } });
    await host.poll();
    for (const [f, e] of host.errors) fail(`mod ${f}: ${e}`);
    for (const f of all) if (!host.loaded.has(f)) fail(`mod ${f} did not load`);
    T.buildAtlas(document.createElement('canvas'));
    for (const d of B.BLOCKS) if (d?.mod && !(d.tiles.side >= 0 && d.tiles.side < B.TEX.names.length)) fail(`mod block ${d.name}: tile outside the atlas`);
    await new Promise(r => setTimeout(r, 50));   // worldgen exports load asynchronously
    let mg = 0; for (const e of MG.MODGEN.values()) mg += e.features.length + e.structures.length;
    const sec = new Section(1); MG.applyModgen(sec, 0, scx, 0, scz, fake.gen);
    if (MG.MODGEN_STATS.errors) fail('mod worldgen: ' + MG.MODGEN_STATS.lastError);
    lap(`mods: ${[...host.loaded.values()].map(i => `${i.id} ${i.version} (${i.blocks} blocks, ${i.recipes} recipes)`).join(', ')}; ${mg} worldgen features`);
  } catch (e) { fail('mods: ' + (e?.stack || e)); }
  }
  // ---------- 5. --dist DIR: the built bundle (publish runs this on the new build before switching) ----------
  const distDir = opt('dist', null) || opt('dist-only', null);
  if (distDir) {
    const dir = path.resolve(distDir), js = fs.readdirSync(dir).filter(f => f.endsWith('.js'));
    for (const f of js) for (const m of fs.readFileSync(path.join(dir, f), 'utf8').matchAll(/["'](\.\/chunk-[A-Z0-9]+\.js)["']/g)) if (!fs.existsSync(path.join(dir, m[1]))) fail(`${f} imports missing ${m[1]}`);
    for (const f of ['main.js', 'worker.js', 'lodworker.js']) if (!js.includes(f)) fail(`dist has no ${f}`);
    if (!fs.existsSync(path.join(dir, 'pkg/core_bg.wasm'))) fail('dist has no pkg/core_bg.wasm');
    for (const f of js.filter(f => f.startsWith('chunk-'))) { try { await import(pathToFileURL(path.join(dir, f)).href); } catch (e) { fail(`dist/${f} does not load: ${e?.stack || e}`); } }
    lap(`dist checked: ${js.length} modules`);
  }
  const ms = Math.round(performance.now() - T0);
  for (const n of notes) console.log('  ' + n);
  if (errors.length) { console.log(`SMOKE FAIL (${errors.length}) in ${ms} ms`); for (const e of errors.slice(0, 30)) console.log('  - ' + String(e).split('\n').slice(0, 6).join('\n    ')); process.exit(1); }
  console.log(`SMOKE OK in ${ms} ms`);
  process.exit(0);
}
