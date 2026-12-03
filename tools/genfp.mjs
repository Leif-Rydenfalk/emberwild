// The world generator's fingerprint: a hash of every source file the generator's import graph reaches (esbuild's own
// input list from the generator entry points) plus the generator wasm. It keys the generation cache (src/gencache.js):
// a release that does not touch generation keeps every cached section (keying by the build emptied the cache on every
// 20-minute release: 0 hits in 1281 lookups on Leif's M1, v0.53.134).
//   node tools/genfp.mjs                   print the fingerprint of the working tree
//   node tools/genfp.mjs --history N       the fingerprint at each of the last N commits (how often releases would miss)
import * as esbuild from 'esbuild';
import fs from 'fs'; import path from 'path'; import { createHash } from 'crypto'; import { execFileSync } from 'child_process';

const root = path.resolve(new URL('..', import.meta.url).pathname);
// what runs while a section is generated in src/worker.js (meshing and light are not part of a cached section)
export const GEN_ENTRIES = ['src/worldgen.js', 'src/chunkstore.js', 'src/blocks.js', 'src/shapes.js', 'src/orient.js', 'src/terrain/params.js',
  'src/structgen/town.js', 'src/villagers/townpiece.js', 'src/modgen.js'];
export const GEN_BINARIES = ['src/core/pkg/gen_bg.wasm'];

export async function genInputs() {
  const r = await esbuild.build({ absWorkingDir: root, entryPoints: GEN_ENTRIES, bundle: true, write: false, format: 'esm', outdir: 'out',
    alias: { three: './vendor/three.module.js' }, metafile: true, logLevel: 'silent', splitting: true });
  return [...Object.keys(r.metafile.inputs).filter(f => !f.startsWith('vendor/')).sort(), ...GEN_BINARIES];
}
export function fingerprint(files, read = (f) => fs.readFileSync(path.join(root, f))) {
  const h = createHash('sha256');
  for (const f of files) { let b; try { b = read(f); } catch { b = Buffer.from('missing'); } h.update(f + '\0'); h.update(b); h.update('\0'); }
  return h.digest('hex').slice(0, 16);
}
if (import.meta.url === 'file://' + process.argv[1]) {
  const files = await genInputs(), i = process.argv.indexOf('--history');
  if (i < 0) console.log(fingerprint(files));
  else {
    const commits = execFileSync('git', ['log', '--format=%h %s', '-n', process.argv[i + 1] || '20'], { cwd: root, encoding: 'utf8' }).trim().split('\n');
    console.log(files.length + ' generator inputs');
    for (const c of commits) { const h = c.split(' ')[0]; console.log(fingerprint(files, (f) => execFileSync('git', ['show', h + ':' + f], { cwd: root, maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'ignore'] })), c.slice(0, 70)); }
  }
}
