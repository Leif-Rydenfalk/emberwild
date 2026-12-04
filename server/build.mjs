// Build (npm run build): esbuild bundle with shared content-hashed chunks, the wasm core, gzip copies.
//   node server/build.mjs                  -> dist/ (what the dev page and tools use)
//   node server/build.mjs --out DIR        -> DIR (npm run iter builds straight into _iter/$V/dist, so two builders
//                                             building at once never mix each other's chunks in dist/)
// Same output as the old one-line build; gzip runs in-process, in parallel, at level 9.
import * as esbuild from 'esbuild';
import fs from 'fs';
import path from 'path';
import zlib from 'zlib';
import { promisify } from 'util';
import { genInputs, fingerprint } from '../tools/genfp.mjs';

const root = path.resolve(new URL('..', import.meta.url).pathname);
const i = process.argv.indexOf('--out'), out = path.resolve(root, i > 0 ? process.argv[i + 1] : 'dist');
const t0 = performance.now();
fs.mkdirSync(path.join(out, 'pkg'), { recursive: true });
for (const f of fs.readdirSync(out)) if (f.startsWith('chunk-')) fs.rmSync(path.join(out, f));   // stale hashed chunks
// the generator's fingerprint keys the generation cache (tools/genfp.mjs, src/world.js init)
const GENFP = fingerprint(await genInputs());
const r = await esbuild.build({
  define: { __EW_GENFP__: JSON.stringify(GENFP) },
  absWorkingDir: root,
  entryPoints: ['src/main.js', 'src/worker.js', 'src/backupworker.js', 'src/lodworker.js', 'src/mcimportworker.js', 'src/synthworker.js', 'src/sitesworker.js', 'src/mobpaintworker.js', 'src/audio/acousticsworker.js', 'vendor/three.module.js'].filter(f => fs.existsSync(path.join(root, f))),
  bundle: true, splitting: true, format: 'esm', minify: true, sourcemap: true, target: 'es2022',
  alias: { three: './vendor/three.module.js' }, outdir: out, entryNames: '[name]', chunkNames: 'chunk-[hash]', logLevel: 'warning', metafile: true,
});
const t1 = performance.now();
fs.copyFileSync(path.join(root, 'src/core/pkg/core_bg.wasm'), path.join(out, 'pkg/core_bg.wasm'));
if (fs.existsSync(path.join(root, 'src/core/pkg/gen_bg.wasm'))) fs.copyFileSync(path.join(root, 'src/core/pkg/gen_bg.wasm'), path.join(out, 'pkg/gen_bg.wasm'));   // world generator kernels (src/core/genwasm.js, ?gencore=1)
const gz = promisify(zlib.gzip);
const br = promisify(zlib.brotliCompress);
const brOpts = { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 6 } };
const targets = [...Object.keys(r.metafile.outputs).filter(f => f.endsWith('.js')).map(f => path.join(root, f)), path.join(out, 'pkg/core_bg.wasm'), ...(fs.existsSync(path.join(out, 'pkg/gen_bg.wasm')) ? [path.join(out, 'pkg/gen_bg.wasm')] : []), path.join(root, 'style.css')];
let bytes = 0, brBytes = 0;
await Promise.all(targets.map(async (f) => {
  const raw = fs.readFileSync(f);
  const [z, b] = await Promise.all([gz(raw, { level: 9 }), br(raw, brOpts)]);
  bytes += z.length; brBytes += b.length;
  fs.writeFileSync(f + '.gz', z);
  fs.writeFileSync(f + '.br', b);
}));
// building elsewhere (a release): bring along the extra files people drop into dist/ (e.g. the audio reel),
// as the old copy of the whole dist/ did, but never stale chunks or other builds' outputs
const own = /^(chunk-|main\.|worker\.|backupworker\.|lodworker\.|mcimportworker\.|synthworker\.|sitesworker\.|mobpaintworker\.|acousticsworker\.|three\.module\.|pkg$)/;
const distDir = path.join(root, 'dist');
if (out !== distDir && fs.existsSync(distDir)) for (const f of fs.readdirSync(distDir)) if (!own.test(f) && !/\.(wav|map)$/.test(f)) fs.cpSync(path.join(distDir, f), path.join(out, f), { recursive: true, preserveTimestamps: true });
// modulepreload for every transitive static chunk main.js imports + preload core/gen wasm binaries:
// the browser fetches the entire static boot graph and WASM in parallel on the first round trip
// instead of chained waterfalls (slow mobile links, plain http/1.1); npm run iter puts this into index.html
{
  const mainOut = Object.keys(r.metafile.outputs).find(k => /(^|\/)main\.js$/.test(k));
  const seen = new Set([mainOut]), q = [mainOut], imps = [];
  while (q.length) {
    const cur = q.shift();
    for (const m of r.metafile.outputs[cur]?.imports || []) {
      if (m.kind === 'import-statement' && !seen.has(m.path)) {
        seen.add(m.path); q.push(m.path); imps.push(path.basename(m.path));
      }
    }
  }
  const lines = imps.map(f => `<link rel="modulepreload" href="dist/${f}">`);
  lines.push('<link rel="preload" href="dist/pkg/core_bg.wasm" as="fetch" crossorigin>');
  if (fs.existsSync(path.join(out, 'pkg/gen_bg.wasm'))) lines.push('<link rel="preload" href="dist/pkg/gen_bg.wasm" as="fetch" crossorigin>');
  fs.writeFileSync(path.join(out, 'preload.html'), lines.join('\n') + '\n');
}
console.log(`build: ${Object.keys(r.metafile.outputs).length} files in ${path.relative(root, out) || '.'}, esbuild ${Math.round(t1 - t0)} ms, compress ${Math.round(performance.now() - t1)} ms, ${Math.round(bytes / 1024)} KB gz / ${Math.round(brBytes / 1024)} KB br`);
