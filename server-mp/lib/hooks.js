// Node module hooks that let the browser game modules load headless (no DOM, no WebGL, no audio):
//  - the import-map alias `three` resolves to vendor/three.module.js (as index.html does in the browser);
//  - src/main.js gets its last line (`window.game = new Game();`) swapped for `export { Game };` so the
//    server can borrow Game's gameplay methods (breakBlock, use, block entities, random/scheduled ticks...)
//    without constructing the browser game;
//  - the render/UI/audio modules main.js imports (ui, audio, sky, lod, post, perf, world, postprocessing)
//    resolve to a stub (server-mp/lib/stubs.js). Nothing in src/ is edited.
import { registerHooks } from 'node:module';
import { pathToFileURL, fileURLToPath } from 'node:url';
import path from 'node:path';
import fs from 'node:fs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const ROOT = path.resolve(HERE, '../..');
const THREE_URL = pathToFileURL(path.join(ROOT, 'vendor/three.module.js')).href;
const STUB_URL = pathToFileURL(path.join(HERE, 'stubs.js')).href;
const STUB_PREFIX = STUB_URL + '?of=';
const MAIN_URL = pathToFileURL(path.join(ROOT, 'src/main.js')).href;
const STUBBED = new Set(['./ui.js', './audio.js', './sky.js', './lod.js', './post.js', './perf.js', './world.js',
  '../vendor/jsm/postprocessing/EffectComposer.js', '../vendor/jsm/postprocessing/RenderPass.js', '../vendor/jsm/postprocessing/UnrealBloomPass.js']);

// same export names as the real module (builders add exports all the time), all bound to Stub
export function exportNames(src) {
  const names = new Set();
  for (const m of src.matchAll(/^export\s+(?:async\s+)?(?:class|function\*?|const|let|var)\s+([A-Za-z_$][\w$]*)/gm)) names.add(m[1]);
  for (const m of src.matchAll(/^export\s+(?:const|let|var)\s+([^;=]+=[^;]*?)(?:;|$)/gm)) for (const part of m[1].split(',')) { const n = part.trim().match(/^([A-Za-z_$][\w$]*)\s*=/); if (n) names.add(n[1]); }
  for (const m of src.matchAll(/^export\s*\{([^}]*)\}/gm)) for (const part of m[1].split(',')) { const n = part.trim().split(/\s+as\s+/).pop().trim(); if (n) names.add(n); }
  names.delete('default');
  return [...names];
}
function stubSource(realUrl) {
  let src = '';
  try { src = fs.readFileSync(fileURLToPath(realUrl), 'utf8'); } catch {}
  const names = exportNames(src);
  return `import { Stub } from ${JSON.stringify(STUB_URL)};\n` + names.map(n => `export const ${n} = Stub;`).join('\n') + '\nexport default Stub;\n';
}

// Mob models, decor and kitchen paint textures on <canvas> at spawn time; the server gets canvases
// that accept every drawing call and draw nothing (the meshes are never rendered).
function fakeDocument() {
  if (globalThis.document) return;
  const sink = () => new Proxy(function () {}, { get: (t, k) => (k === Symbol.toPrimitive ? () => 0 : k === 'then' ? undefined : k === 'data' ? new Uint8ClampedArray(4) : sink()), apply: () => sink(), set: () => true });
  const el = (tag) => ({ tagName: String(tag).toUpperCase(), width: 16, height: 16, style: {}, classList: { add() {}, remove() {}, toggle() {} }, children: [],
    getContext: () => sink(), appendChild(c) { return c; }, remove() {}, addEventListener() {}, setAttribute() {}, toDataURL: () => '', querySelector: () => null });
  globalThis.ImageData ||= class ImageData { constructor(data, w, h) { this.data = data; this.width = w; this.height = h ?? (data.length / 4 / w); } };
  globalThis.document = { headless: true, createElement: el, getElementById: () => null, querySelector: () => null, body: el('body'), head: el('head'), addEventListener() {} };
}

let installed = false;
export function install() {
  if (installed) return; installed = true;
  fakeDocument();
  registerHooks({
    resolve(spec, ctx, next) {
      if (spec === 'three') return { url: THREE_URL, shortCircuit: true };
      if (ctx.parentURL === MAIN_URL && STUBBED.has(spec)) return { url: STUB_PREFIX + encodeURIComponent(new URL(spec, MAIN_URL).href), shortCircuit: true };
      return next(spec, ctx);
    },
    load(url, ctx, next) {
      if (url.startsWith(STUB_PREFIX)) return { format: 'module', shortCircuit: true, source: stubSource(decodeURIComponent(url.slice(STUB_PREFIX.length))) };
      const r = next(url, ctx);
      if (url === MAIN_URL) {
        let src = String(r.source);
        const m = /window\.game\s*=\s*new Game\(/.exec(src);
        if (!m) throw new Error('hooks.js: main.js no longer boots with window.game = new Game(...)');
        // drop the browser boot block (e.g. `if (wantsReset(...)) ... else { ... window.game = new Game(...); ... }`)
        const before = src.slice(0, m.index);
        const resetIdx = before.lastIndexOf('\nif (wantsReset(');
        let cut = resetIdx !== -1 ? resetIdx + 1 : before.lastIndexOf('\n') + 1;
        if (resetIdx === -1) {
          // walk back to the start of the top-level statement after the previous top-level `}`
          const prevClose = before.lastIndexOf('\n}\n');
          if (prevClose !== -1) {
            const after = before.slice(prevClose + 3);
            const topStmt = after.search(/^[^\s/]/m);
            if (topStmt !== -1) cut = prevClose + 3 + topStmt;
          }
        }
        src = src.slice(0, cut) + 'export { Game };\n';
        return { ...r, source: src };
      }
      return r;
    },
  });
}
install();
