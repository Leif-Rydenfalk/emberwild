// Replay a player's bug report (Ctrl+B, src/shots.js dump()) on the debian render service: the same seed and world mode,
// realm, exact pose, time of day, weather, settings, canvas size, the reported 64^3 blocks and the edits around them,
// inventory, effects and nearby mobs - so a builder sees the player's exact situation next to the player's own picture.
//   node tools/replay-report.mjs <report.json | name.dump.json[.gz] | latest> [--shot] [--out DIR] [--url URL|live]
//                                [--full] [--no-mobs] [--no-blocks] [--from http://host:8765]
//   latest     the newest report that has a dump (this machine's saves/reports, else --from / the tailnet server)
//   report.json  an index line or the sidecar tools/lastshots.mjs --reports copies (its "dump" names the dump file)
//   --shot     render it (node tools/debshot.mjs, one shot, canvas only) and write compare.jpg: player | replay
//              (without --shot: writes replay.spec.json and prints the command; mind RULES: one debshot run per 3 min)
//   --url      the build to render: default the working tree; "live" = https://play.ce-net.com/emberwild/ (has restore()
//              once this file's client half is published)
//   --full     the player's canvas pixels as the viewport (default: the player's CSS size; the canvas pixel count is
//              printed either way)
// Checks GEN_VERSION (the report's vs this tree's src/worldgen.js) and the build; terrain beyond the snapshot is this
// build's generator, so a mismatch is printed. The page side is Shots.restore() in src/shots.js.
import fs from 'fs'; import os from 'os'; import path from 'path'; import zlib from 'zlib'; import { execFileSync } from 'child_process'; import { pathToFileURL } from 'url';

const ROOT = path.resolve(new URL('..', import.meta.url).pathname);
export const LIVE = 'https://play.ce-net.com/emberwild/';
const DEF_FROM = process.env.EW_SHOTS_URL || 'http://127.0.0.1:8765';

export function treeGenVersion(root = ROOT) { try { return +/GEN_VERSION = (\d+)/.exec(fs.readFileSync(path.join(root, 'src/worldgen.js'), 'utf8'))[1]; } catch { return null; } }
export const parseDump = (buf) => JSON.parse((buf[0] === 0x1f && buf[1] === 0x8b ? zlib.gunzipSync(buf) : buf).toString('utf8'));
const parseLines = (t) => t.split('\n').map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);

// a report row (index line) + its dump, from a path, a dump file, or 'latest'
export async function loadReport(arg, { from = null, root = ROOT } = {}) {
  const local = path.join(root, 'saves/reports');
  const fetchBuf = async (u) => { const r = await fetch(u); if (!r.ok) throw new Error(u + ': http ' + r.status); return Buffer.from(await r.arrayBuffer()); };
  const dumpOf = async (row, near) => {
    if (!row.dump) throw new Error('this report has no dump (sent before the repro dump existed)');
    const beside = near && path.join(near, row.dump.replace(/\//g, '_').replace(/\.gz$/, ''));
    if (beside && fs.existsSync(beside)) return parseDump(fs.readFileSync(beside));
    if (!from && fs.existsSync(path.join(local, row.dump))) return parseDump(fs.readFileSync(path.join(local, row.dump)));
    return parseDump(await fetchBuf((from || DEF_FROM).replace(/\/$/, '') + '/saves/reports/' + row.dump));
  };
  if (arg === 'latest') {
    let rows;
    if (!from && fs.existsSync(path.join(local, 'index.jsonl'))) rows = parseLines(fs.readFileSync(path.join(local, 'index.jsonl'), 'utf8')).reverse();
    else rows = parseLines((await fetchBuf((from || DEF_FROM).replace(/\/$/, '') + '/api/reports?n=200')).toString());
    const row = rows.find((r) => r.dump); if (!row) throw new Error('no report with a dump yet');
    return { row, dump: await dumpOf(row, null) };
  }
  const buf = fs.readFileSync(arg);
  if (/\.dump\.json(\.gz)?$/.test(arg)) return { row: null, dump: parseDump(buf) };
  const row = JSON.parse(buf.toString('utf8'));
  return { row, dump: await dumpOf(row, path.dirname(path.resolve(arg))) };
}

// what restore() needs (kept lean: it travels inside the shot's js)
export function restorePart(d, { blocks = true } = {}) {
  const pl = d.player || {}, sv = pl.saved || {};
  return { build: { genVersion: d.build?.genVersion ?? null }, world: { dim: d.world?.dim ?? 0, time: d.world?.time ?? null },
    player: { pos: pl.pos, yaw: pl.yaw, pitch: pl.pitch, saved: { inv: sv.inv, armor: sv.armor, offhand: sv.offhand, sel: sv.sel ?? pl.sel, fx: sv.fx ?? pl.fx } },
    weather: d.weather ? { rain: d.weather.rain, thunder: d.weather.thunder, sky: d.weather.sky, clock: d.weather.clock } : null,
    blocks: blocks && d.blocks?.rle ? d.blocks : null, edits: d.edits?.mods ? { mods: d.edits.mods } : null,
    entities: { near: (d.entities?.near || []).map((e) => ({ type: e.type, pos: e.pos, yaw: e.yaw, health: e.health })) } };
}

// the debshot spec that rebuilds the report's moment
export function buildSpec(d, { full = false, mobs = true, blocks = true, after = 2500 } = {}) {
  if (!d?.player?.pos) throw new Error('dump without a player position');
  const disp = d.display || {}, dpr = disp.dpr || 1;
  const cssW = disp.cssW || disp.innerW || Math.round((disp.cw || 1600) / dpr), cssH = disp.cssH || disp.innerH || Math.round((disp.ch || 900) / dpr);
  const w = full && disp.cw ? disp.cw : cssW, h = full && disp.ch ? disp.ch : cssH;
  const [x, , z] = d.player.pos, seed = d.world?.seed ?? 7;
  const settings = { ...(d.settings || {}) }; delete settings.shots;   // the render page never sends shots anyway
  const part = restorePart(d, { blocks });
  return {
    caller: 'replay-report', seed: encodeURIComponent(String(seed)), mode: d.world?.mode || 'creative', w: Math.max(320, Math.min(3840, Math.round(w))), h: Math.max(240, Math.min(2400, Math.round(h))), settings, format: 'png',
    shots: [{ name: 'replay', x: Math.floor(x), z: Math.floor(z), h: 2, yaw: d.player.yaw, pitch: d.player.pitch, t: d.world?.time ?? undefined, rain: true, canvas: true, wait: 200, after,
      js: `return JSON.stringify(await game.shots.restore(${JSON.stringify(part)}, { mobs: ${!!mobs} }))` }],
  };
}

// compact lines about a dump (also printed by tools/lastshots.mjs --reports)
export function summarize(d, genHere = treeGenVersion()) {
  if (!d) return ['(no dump)'];
  const q = (a, p) => { if (!a?.length) return '?'; const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor(s.length * p))]; };
  const L = [], w = d.world || {}, b = d.build || {}, g = d.gpu || {}, m = d.mem || {}, pl = d.player || {}, wx = d.weather || {};
  L.push(`build ${b.ver ?? '?'} gen ${b.genVersion ?? '?'}${genHere != null && b.genVersion != null && genHere !== b.genVersion ? ` (tree ${genHere}!)` : ''} sv ${b.settingsV ?? '?'}  world "${w.name ?? '?'}" seed ${w.seed ?? '?'} ${w.mode ?? ''} dim ${w.dim ?? '?'} time ${w.time ?? '?'}  weather ${wx.state ?? '?'} rain ${wx.rain != null ? (+wx.rain).toFixed(2) : '?'}`);
  L.push(`gpu ${g.renderer ?? '?'}  units ${g.limits?.MAX_TEXTURE_IMAGE_UNITS ?? '?'} tex ${g.limits?.MAX_TEXTURE_SIZE ?? '?'}  heap ${m.heapMB ?? '?'} MB  geo ${m.geometries ?? '?'} tex ${m.textures ?? '?'} prog ${m.programs ?? '?'}  blocks ${m.blocksMB ?? '?'} MB pools ${m.poolsMB ?? '?'} MB`);
  const inv = pl.saved?.inv || [], held = pl.held;
  L.push(`pos ${(pl.pos || []).map((v) => (+v).toFixed(2)).join(',')} yaw ${pl.yaw != null ? (+pl.yaw).toFixed(3) : '?'} pitch ${pl.pitch != null ? (+pl.pitch).toFixed(3) : '?'} ${pl.flying ? 'flying ' : ''}health ${pl.health ?? '?'}  held ${held ? held.id + ' x' + (held.n ?? 1) : 'nothing'}  inv ${inv.filter(Boolean).length}/${inv.length}  fx ${Object.keys(pl.fx || {}).filter((k) => k[0] !== '_').join(',') || 'none'}`);
  const s = d.sections?.sum;
  if (s) L.push(`sections r${d.sections.r}: cols ${s.cols} (${s.ready} ready, ${s.missing} missing)  held ${s.held} sent ${s.sent} meshed ${s.meshed} visible ${s.visible} culled ${s.culled} fading ${s.fading}  slots ${s.slots} needVol ${s.needVol} standIn ${s.standIn} overrides ${s.overrides}`);
  const st = d.stream; if (st) L.push(`stream rd ${st.rd} ring ${st.rdCur} inbox ${st.inbox} out ${st.out} swapQ ${st.swapQ} groups ${st.groups} chunks ${st.chunks}/${st.cols} lv ${st.lv ? st.lv.used + '/' + st.lv.cap : '-'} workers ${st.workers}`);
  const lod = d.lod; if (lod) L.push(`lod ${lod.on ? 'on' : 'off'} ${lod.n ?? '?'} tiles, near ${lod.tiles?.length ?? 0} (${(lod.tiles || []).filter((t) => t.ready).length} ready, ${(lod.tiles || []).filter((t) => t.picked).length} picked)`);
  const f = d.perf?.frames30s || [];
  L.push(`frames 30 s: n ${f.length} p50 ${q(f, 0.5)} p95 ${q(f, 0.95)} p99 ${q(f, 0.99)} max ${f.length ? Math.max(...f) : '?'} ms  spikes ${d.perf?.spikes?.length ?? 0}  sample fps ${d.perf?.last?.fps ?? '?'} p95 ${d.perf?.last?.p95 ?? '?'}`);
  const bl = d.blocks; if (bl?.rle) { const n = bl.size ** 3, un = bl.ids?.['-1'] || 0; L.push(`blocks ${bl.size}^3 at ${bl.origin.join(',')} (${Math.round(100 * (1 - un / n))}% loaded, ${Object.keys(bl.ids || {}).length} ids)  edits ${d.edits?.cells ?? 0} cells in ${d.edits?.sections ?? 0} sections (${d.edits?.allSections ?? 0} in all)`); }
  const ents = d.entities?.near || [], by = {}; for (const e of ents) by[e.type] = (by[e.type] || 0) + 1;
  L.push(`entities ${d.entities?.n ?? 0} (${ents.length} near: ${Object.entries(by).sort((a, b2) => b2[1] - a[1]).slice(0, 6).map(([k, v]) => k + ' ' + v).join(', ') || '-'})  drops ${d.entities?.drops ?? 0}`);
  const cl = d.console || [], warn = cl.filter((l) => l.k === 'warn').length, err = cl.filter((l) => l.k === 'error').length, last = [...cl].reverse().find((l) => l.k === 'error' || l.k === 'warn');
  L.push(`console ${cl.length} lines (${warn} warn, ${err} error)${last ? '  last ' + last.k + ': ' + last.m.slice(0, 160) : ''}  dump took ${typeof d.ms === "object" ? (d.ms?.cpu ?? "?") + " ms cpu " + JSON.stringify(d.ms) : (d.ms ?? "?") + " ms"}`);
  return L;
}

async function main() {
  const argv = process.argv.slice(2), has = (k) => { const i = argv.indexOf(k); if (i >= 0) argv.splice(i, 1); return i >= 0; };
  const opt = (k, def) => { const i = argv.indexOf(k); if (i < 0) return def; const v = argv[i + 1]; argv.splice(i, 2); return v; };
  const SHOT = has('--shot'), FULL = has('--full'), NOMOBS = has('--no-mobs'), NOBLOCKS = has('--no-blocks');
  let url = opt('--url', 'local'); if (url === 'live') url = LIVE;
  const from = opt('--from', null), outArg = opt('--out', null), arg = argv[0];
  if (!arg) { console.error('usage: node tools/replay-report.mjs <report.json|name.dump.json[.gz]|latest> [--shot] [--out DIR] [--url URL|live] [--full] [--no-mobs] [--no-blocks]'); process.exit(2); }
  const { row, dump } = await loadReport(arg, { from });
  const name = row?.file ? row.file.replace(/\//g, '_').replace(/\.(webp|jpg)$/, '') : row?.dump ? row.dump.replace(/\//g, '_').replace(/\.dump\.json(\.gz)?$/, '') : path.basename(arg).replace(/\.dump\.json(\.gz)?$/, '');
  const out = path.resolve(outArg || path.join(os.tmpdir(), 'ew-replay', name)); fs.mkdirSync(out, { recursive: true });
  if (row?.m?.text != null) console.log(`report ${new Date(row.st).toISOString()}  [${(row.m.tags || []).join(', ')}] ${row.m.text || '(no text)'}`);
  for (const l of summarize(dump)) console.log('  ' + l);
  const gh = treeGenVersion(), gr = dump.build?.genVersion;
  if (url === 'local' && gh != null && gr != null && gh !== gr) console.log(`  WARNING GEN_VERSION: report ${gr}, this tree ${gh}: terrain beyond the ${dump.blocks?.size ?? 0}^3 snapshot will differ`);
  if (dump.world?.imported) console.log('  NOTE: an imported world: only the snapshot and the edits are the player\'s terrain');
  let spec = buildSpec(dump, { full: FULL, mobs: !NOMOBS, blocks: !NOBLOCKS });
  if (JSON.stringify(spec).length > 3.5e6) { console.log('  NOTE: the block snapshot would push the spec past the render service\'s 4 MB: replaying without it (edits still go)'); spec = buildSpec(dump, { full: FULL, mobs: !NOMOBS, blocks: false }); }
  const specPath = path.join(out, 'replay.spec.json'); fs.writeFileSync(specPath, JSON.stringify(spec));
  fs.writeFileSync(path.join(out, 'dump.json'), JSON.stringify(dump, null, 1));
  console.log(`  viewport ${spec.w}x${spec.h} (player canvas ${dump.display?.cw}x${dump.display?.ch} at dpr ${dump.display?.dpr}${FULL ? '' : '; --full for the canvas size'})  spec ${(fs.statSync(specPath).size / 1024).toFixed(0)} KB`);
  // the player's picture
  let player = null;
  if (row?.file) {
    const dst = path.join(out, 'player.' + row.file.split('.').pop()), loc = path.join(ROOT, 'saves/reports', row.file);
    try { if (!from && fs.existsSync(loc)) fs.copyFileSync(loc, dst); else { const r = await fetch((from || DEF_FROM).replace(/\/$/, '') + '/saves/reports/' + row.file); if (r.ok) fs.writeFileSync(dst, Buffer.from(await r.arrayBuffer())); } if (fs.existsSync(dst)) player = dst; } catch {}
  }
  if (!SHOT) { console.log(`  spec ${specPath}\n  render: node tools/debshot.mjs ${specPath} ${out}${url !== 'local' ? ' ' + url : ''}   (or add --shot)${player ? '\n  player ' + player : ''}`); return; }
  console.log('  rendering on debian (one shot) ...');
  try { execFileSync('node', [path.join(ROOT, 'tools/debshot.mjs'), specPath, out, ...(url !== 'local' ? [url] : [])], { stdio: 'inherit', timeout: 8 * 60 * 1000 }); }
  catch (e) { console.error('  debshot failed: ' + (e.message || e).toString().slice(0, 300) + ' (busy? try again in a few minutes)'); process.exit(1); }
  const shot = ['replay.png', 'replay.jpg', 'replay.webp'].map((f) => path.join(out, f)).find((f) => fs.existsSync(f));
  if (shot && player) {
    const cmp = path.join(out, 'compare.jpg');
    try { execFileSync('convert', [player, '-resize', 'x720', shot, '-resize', 'x720', '+append', '-quality', '90', cmp]); console.log('  compare (player | replay) ' + cmp); } catch (e) { console.log('  (no compare image: ' + String(e.message).slice(0, 120) + ')'); }
  }
  console.log(`  replay ${shot || '(no picture)'}${player ? '\n  player ' + player : ''}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) main().catch((e) => { console.error('replay-report: ' + (e.message || e)); process.exit(1); });
