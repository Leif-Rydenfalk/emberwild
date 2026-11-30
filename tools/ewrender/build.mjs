// ew-render's bundle step, run on debian (never on ops-1): the mirrored working tree -> builds/<hash>/.
//   node build.mjs <mirror> <buildsDir>      prints {"hash","dir","ms","cached"} as one JSON line
// <hash> is a stat hash of every file the game loads (path, size, mtime: rsync -a keeps mtimes), so an unchanged
// tree costs one directory walk (~20 ms) and reuses the build. A changed tree costs one esbuild run (the same
// options as server/build.mjs, minus gzip, sourcemaps and the dist/ extras a release needs; keep them in step).
// The daemon runs this under `flock <mirror>.lock`, the same lock every client rsync takes, so a build never
// sees half a sync.
import fs from 'fs'; import path from 'path'; import crypto from 'crypto'; import { createRequire } from 'module';

const [mirror, builds] = process.argv.slice(2).map((p) => path.resolve(p));
const t0 = performance.now();
const h = crypto.createHash('sha1');
const walk = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
  const f = path.join(d, e.name);
  if (e.isDirectory()) walk(f); else { const s = fs.statSync(f); h.update(`${path.relative(mirror, f)}\0${s.size}\0${Math.floor(s.mtimeMs)}\n`); }
} };
for (const top of ['index.html', 'style.css', 'aetherplant.html', 'src', 'vendor', 'mods']) { const f = path.join(mirror, top); if (!fs.existsSync(f)) continue; if (fs.statSync(f).isDirectory()) walk(f); else { const s = fs.statSync(f); h.update(`${top}\0${s.size}\0${Math.floor(s.mtimeMs)}\n`); } }
const hash = h.digest('hex').slice(0, 12), dir = path.join(builds, hash);
const done = (cached) => { const real = fs.realpathSync(dir); console.log(JSON.stringify({ hash: path.basename(real), dir: real, ms: Math.round(performance.now() - t0), cached })); process.exit(0); };
if (fs.existsSync(path.join(dir, 'index.html'))) done(true);

const require = createRequire(path.join(path.dirname(new URL(import.meta.url).pathname), 'package.json'));
const esbuild = require('esbuild');
const tmp = dir + '.tmp-' + process.pid; fs.rmSync(tmp, { recursive: true, force: true }); fs.mkdirSync(path.join(tmp, 'dist', 'pkg'), { recursive: true });
const r = await esbuild.build({
  absWorkingDir: mirror,
  entryPoints: ['src/main.js', 'src/worker.js', 'src/backupworker.js', 'src/lodworker.js', 'src/mcimportworker.js', 'src/synthworker.js', 'src/sitesworker.js', 'src/mobpaintworker.js', 'src/audio/acousticsworker.js', 'vendor/three.module.js'].filter((f) => fs.existsSync(path.join(mirror, f))),
  bundle: true, splitting: true, format: 'esm', minify: true, sourcemap: false, target: 'es2022',
  alias: { three: './vendor/three.module.js' }, outdir: path.join(tmp, 'dist'), entryNames: '[name]', chunkNames: 'chunk-[hash]', logLevel: 'warning', metafile: true,
});
for (const w of ['core_bg.wasm', 'gen_bg.wasm']) { const f = path.join(mirror, 'src/core/pkg', w); if (fs.existsSync(f)) fs.copyFileSync(f, path.join(tmp, 'dist/pkg', w)); }
// index.html as `npm run iter` writes it: no importmap, the bundle instead of src/main.js, modulepreload for main's chunks
const mainOut = Object.keys(r.metafile.outputs).find((k) => /(^|\/)main\.js$/.test(k));
const pre = (r.metafile.outputs[mainOut]?.imports || []).filter((m) => m.kind === 'import-statement').map((m) => `<link rel="modulepreload" href="dist/${path.basename(m.path)}">`).join('\n');
// game.version keys the IndexedDB generation cache (world.js): name it after the worker bundle (the generator) so a
// change to UI or render code keeps the cached terrain, and a generator change starts a new cache
const wh = crypto.createHash('sha1'); const wOut = Object.keys(r.metafile.outputs).find((k) => /(^|\/)worker\.js$/.test(k));
for (const f of [wOut, ...(r.metafile.outputs[wOut]?.imports || []).map((m) => m.path)].filter(Boolean)) { try { wh.update(fs.readFileSync(path.resolve(mirror, f))); } catch { wh.update(f); } }
const gen = wh.digest('hex').slice(0, 10);
const html = fs.readFileSync(path.join(mirror, 'index.html'), 'utf8')
  .replace(/<script type="importmap">.*<\/script>/, '').replace('src="src/main.js"', `src="dist/main.js?v=${hash}"`)
  .replace('content="dev"', `content="render-g${gen}"`).replace('href="style.css"', `href="style.css?v=${hash}"`).replace('</title>', '</title>\n' + pre);
fs.writeFileSync(path.join(tmp, 'index.html'), html);
fs.copyFileSync(path.join(mirror, 'style.css'), path.join(tmp, 'style.css'));
// the bundle really changed? An edit outside the bundle's graph (a test, a doc, a comment esbuild drops) gives the same
// output: point this source hash at the existing build, so the warm page keeps running instead of reloading
const oh = crypto.createHash('sha1');
const owalk = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) { const f = path.join(d, e.name); if (e.isDirectory()) owalk(f); else oh.update(path.relative(tmp, f) + '\0').update(fs.readFileSync(f)); } };
owalk(path.join(tmp, 'dist')); oh.update(fs.readFileSync(path.join(mirror, 'index.html'))).update(fs.readFileSync(path.join(mirror, 'style.css')));
const outHash = oh.digest('hex');
for (const d of fs.readdirSync(builds)) {
  if (!/^[0-9a-f]{12}$/.test(d) || fs.lstatSync(path.join(builds, d)).isSymbolicLink()) continue;
  try { if (fs.readFileSync(path.join(builds, d, 'out.hash'), 'utf8') === outHash) { fs.rmSync(tmp, { recursive: true, force: true }); fs.symlinkSync(d, dir); fs.utimesSync(path.join(builds, d), new Date(), new Date()); console.log(JSON.stringify({ hash: d, dir: path.join(builds, d), ms: Math.round(performance.now() - t0), cached: true, sameOutput: hash })); process.exit(0); } } catch {}
}
fs.writeFileSync(path.join(tmp, 'out.hash'), outHash);
fs.renameSync(tmp, dir);
// keep the 2 newest builds (the page may still be on the one before)
const all = fs.readdirSync(builds).filter((d) => /^[0-9a-f]{12}$/.test(d) && !fs.lstatSync(path.join(builds, d)).isSymbolicLink()).map((d) => [d, fs.statSync(path.join(builds, d)).mtimeMs]).sort((a, b) => b[1] - a[1]);
for (const [d] of all.slice(2)) fs.rmSync(path.join(builds, d), { recursive: true, force: true });
for (const d of fs.readdirSync(builds)) { const f = path.join(builds, d); try { if (fs.lstatSync(f).isSymbolicLink() && !fs.existsSync(f)) fs.rmSync(f); } catch {} }   // aliases of removed builds
for (const d of fs.readdirSync(builds)) if (d.includes('.tmp-') && Date.now() - fs.statSync(path.join(builds, d)).mtimeMs > 600e3) fs.rmSync(path.join(builds, d), { recursive: true, force: true });
done(false);
