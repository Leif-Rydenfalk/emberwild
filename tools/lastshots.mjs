// The newest player screenshots (src/shots.js -> POST /api/shot -> saves/shots/), listed and copied to a local folder so a
// builder can look at what players actually saw, with the frame data next to each image.
//   node tools/lastshots.mjs [n] [--out DIR] [--grep TEXT] [--url http://host:8765] [--json]
//   node tools/lastshots.mjs --reports [n] [--all]   player bug reports (Ctrl+B / pause menu Report, saves/reports/):
//            only the ones not listed before on this machine (marker in the out folder) unless --all; prints the text,
//            tags, version, place, recent errors and spike causes, and copies each picture + full state JSON; a report
//            with a repro dump (src/shots.js dump()) also gets <name>.dump.json beside it and a compact summary (build,
//            GEN_VERSION, seed, weather, GPU, memory, sections, LOD, frame times, blocks, entities, console); replay it
//            with node tools/replay-report.mjs <that .json> --shot
//   n        how many (default 6, newest first)
//   --out    where to copy them (default $TMPDIR/ew-lastshots); each image gets its .json sidecar beside it
//   --grep   only shots whose file / browser / version / reason contains TEXT (e.g. mac, spike, v0.61)
//   --url    read from a server over HTTP instead of this machine's saves/shots (default when it is missing:
//            http://127.0.0.1:8765, the tailnet server; the gallery is <url>/shots-live/)
//   --json   print the index lines instead of the table
import fs from 'fs'; import os from 'os'; import path from 'path'; import { parseDump, summarize } from './replay-report.mjs';

const argv = process.argv.slice(2), REPORTS = argv.includes('--reports'), ALL = argv.includes('--all'), opt = (k, d) => { const i = argv.indexOf(k); if (i < 0) return d; const v = argv[i + 1]; argv.splice(i, 2); return v; };
const out = path.resolve(opt('--out', path.join(os.tmpdir(), REPORTS ? 'ew-reports' : 'ew-lastshots'))), grep = (opt('--grep', '') || '').toLowerCase();
let url = opt('--url', null); const asJson = argv.includes('--json'); const n = Math.max(1, Math.min(500, +(argv.find((a) => /^\d+$/.test(a)) || 6)));
const KIND = REPORTS ? 'reports' : 'shots', root = path.resolve(new URL('..', import.meta.url).pathname), local = path.join(root, 'saves', KIND);
if (!url && !fs.existsSync(path.join(local, 'index.jsonl'))) url = process.env.EW_SHOTS_URL || 'http://127.0.0.1:8765';

const parse = (text) => text.split('\n').map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
let rows;
if (url) rows = parse(await (await fetch(url.replace(/\/$/, '') + '/api/' + KIND + '?n=' + (grep || REPORTS ? 500 : n))).text());
else { rows = []; for (const f of ['index.jsonl', 'index.1.jsonl']) { const p = path.join(local, f); if (fs.existsSync(p)) rows.push(...parse(fs.readFileSync(p, 'utf8')).reverse()); } }
if (grep) rows = rows.filter((r) => `${r.file} ${r.uas} ${r.m?.ver} ${r.m?.reason} ${r.m?.text} ${(r.m?.tags || []).join(' ')}`.toLowerCase().includes(grep));
const marker = path.join(out, '.seen'), seen = REPORTS && !ALL ? +(fs.existsSync(marker) ? fs.readFileSync(marker, 'utf8') : 0) : 0;
if (seen) rows = rows.filter((r) => r.st > seen);
rows = rows.slice(0, REPORTS && !ALL && !argv.find((a) => /^\d+$/.test(a)) ? 500 : n);
if (!rows.length) { console.log((REPORTS ? (seen ? 'no new reports since ' + new Date(seen).toISOString() + ' (--all for every one)' : 'no reports yet') : 'no player shots yet') + (url ? ' on ' + url : ' in ' + local)); process.exit(0); }
fs.mkdirSync(out, { recursive: true });
if (REPORTS && !ALL) fs.writeFileSync(marker, String(Math.max(seen, ...rows.map((r) => r.st))));   // --all never moves the marker
for (const r of rows) {
  if (!r.file) { const j = path.join(out, `${r.st}-${r.uas}.json`); fs.writeFileSync(j, JSON.stringify(r, null, 1) + '\n'); r.local = j + ' (no picture)'; continue; }
  const name = r.file.replace(/\//g, '_'), dst = path.join(out, name);
  if (!fs.existsSync(dst)) {
    if (url) { const res = await fetch(url.replace(/\/$/, '') + '/saves/' + KIND + '/' + r.file); if (!res.ok) { console.error('missing ' + r.file); continue; } fs.writeFileSync(dst, Buffer.from(await res.arrayBuffer())); }
    else if (fs.existsSync(path.join(local, r.file))) fs.copyFileSync(path.join(local, r.file), dst); else { console.error('missing ' + r.file); continue; }
  }
  fs.writeFileSync(dst.replace(/\.(webp|jpg)$/, '.json'), JSON.stringify(r, null, 1) + '\n');
  r.local = dst;
}
// the repro dumps (reports): decompressed beside the picture
for (const r of rows) {
  if (!r.dump) continue;
  const dst = path.join(out, r.dump.replace(/\//g, '_').replace(/\.gz$/, ''));
  try {
    if (!fs.existsSync(dst)) {
      let buf; if (url) { const res = await fetch(url.replace(/\/$/, '') + '/saves/' + KIND + '/' + r.dump); if (!res.ok) throw new Error('http ' + res.status); buf = Buffer.from(await res.arrayBuffer()); } else buf = fs.readFileSync(path.join(local, r.dump));
      fs.writeFileSync(dst, JSON.stringify(parseDump(buf)));
    }
    r.dumpLocal = dst; r.dumpData = JSON.parse(fs.readFileSync(dst, 'utf8'));
  } catch (e) { console.error('dump ' + r.dump + ': ' + e.message); }
}
if (asJson) { for (const r of rows) console.log(JSON.stringify(r)); process.exit(0); }
for (const r of rows) {
  const m = r.m || {}, when = new Date(r.st).toISOString().replace('T', ' ').slice(0, 19);
  console.log(`${when}Z  ${(m.reason || '?').padEnd(6)} ${String(m.ver || '').padEnd(10)} ${r.uas.padEnd(15)} fps ${m.fps ?? '?'} p95 ${m.p95 ?? '?'} tier ${m.tier ?? '-'} pos ${(m.pos || []).join(',')}${m.spike ? `  spike ${m.spike.ms} ms (${(m.spike.top || []).map((x) => x.join(' ')).join(', ')})` : ''}`);
  if (REPORTS) {
    console.log(`   [${(m.tags || []).join(', ') || 'no tags'}] ${m.text || '(no text)'}`);
    const st = m.state || {}; if (st.errors?.length) console.log('   errors: ' + st.errors.slice(-4).map((e) => e.kind + ' ' + e.msg).join(' | ').slice(0, 400));
    if (st.spikes?.length) console.log('   spikes: ' + st.spikes.slice(-3).map((s) => `${s.ms} ms (${(s.top || []).map((x) => x.join(' ')).join(', ')})`).join('; '));
    if (r.dumpData) { for (const l of summarize(r.dumpData)) console.log('   ' + l); console.log(`   dump ${r.dumpLocal} (${Math.round((r.dumpBytes || 0) / 1024)} KB gz)   replay: node tools/replay-report.mjs ${r.local && !r.local.endsWith('(no picture)') ? r.local.replace(/\.(webp|jpg)$/, '.json') : r.local?.replace(' (no picture)', '')} --shot`); }
    else if (r.dump) console.log('   dump ' + r.dump + ' (not fetched)');
  }
  const c = m.ctx; if (c) console.log(`   ctx seed ${c.seed ?? '?'} gen ${c.gen ?? '?'} build ${c.build ?? '?'} gpu ${c.gpu ?? '?'} heap ${c.heapMB ?? '?'} MB geo ${c.geo ?? '?'} tex ${c.tex ?? '?'} prog ${c.prog ?? '?'} ring ${c.ring ?? '?'} inbox ${c.inbox ?? '?'}${c.sec ? ` secs ${c.sec.held} held ${c.sec.meshed} meshed ${c.sec.visible} vis ${c.sec.culled} culled ${c.sec.fading} fading (${c.sec.ready}/${c.sec.cols} cols ready)` : ''}`);
  console.log('   ' + (r.local || '(not copied)'));
}
console.log(`${rows.length} ${REPORTS ? 'report' : 'shot'}(s) in ${out}${url ? '   gallery: ' + url.replace(/\/$/, '') + '/shots-live/' : ''}`);
