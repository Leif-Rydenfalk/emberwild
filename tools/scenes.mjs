// Reusable scene set (tools/scenes.json) rendered through debshot, so every renderer version can be compared.
//   node tools/scenes.mjs [--only a,b,...] [--group Birds,...] [--out DIR] [--version V] [--against V] [--gap SEC] [--html-only] [url]
// Renders the scenes in batches of at most 6 debshot shots (a realm-travel shot first when the batch is in the Ember Realm
// or the Void Isles, a restore shot last that brings the shared warm page back: hand, screens, mobs, overworld), waits
// --gap seconds between batches (default 180: the render service on debian is shared, one run every ~3 minutes),
// converts each frame to JPEG q85 1600 px into docs/scenes/<version>/ (ImageMagick; a plain copy without it) and writes
//   docs/scenes/<version>/manifest.json   scenes, captions, groups, poses, debshot log lines, failures
//   docs/scenes/<version>/index.html      contact sheet by group
//   docs/scenes/<version>/compare.html    side by side with --against (default: the newest other version that has a manifest)
//   docs/scenes/index.html                every version, newest first
// --only / --group re-render some scenes into an existing version dir (the rest is kept). --html-only rebuilds the pages.
// Version: --version, else "vX.Y.Z" from the last commit subject, else the date. url as for debshot (default: working tree).
import fs from 'fs'; import path from 'path'; import { execFileSync, spawnSync } from 'child_process';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const args = process.argv.slice(2), opt = {}, rest = [];
for (let i = 0; i < args.length; i++) { const a = args[i]; if (a.startsWith('--')) { const k = a.slice(2); if (['html-only'].includes(k)) opt[k] = true; else opt[k] = args[++i]; } else rest.push(a); }
const url = rest[0];
const SET = JSON.parse(fs.readFileSync(path.join(ROOT, 'tools/scenes.json'), 'utf8'));
const sh = (c, a) => { try { return execFileSync(c, a, { cwd: ROOT, encoding: 'utf8' }).trim(); } catch { return ''; } };
let liveVer = null;
if (!opt.version && url) { try { const r = await fetch(url.replace(/\/?$/, '/') + 'version.txt', { signal: AbortSignal.timeout(15000) }); if (r.ok) liveVer = (await r.text()).trim().split(/\s/)[0] || null; } catch {} }
const version = opt.version || (liveVer && (liveVer.startsWith('v') ? liveVer : 'v' + liveVer)) || (sh('git', ['log', '-1', '--format=%s']).match(/v\d+\.\d+(\.\d+)?/) || [])[0] || new Date().toISOString().slice(0, 10);
const BASE = path.join(ROOT, 'docs/scenes'), OUT = opt.out ? path.resolve(opt.out) : path.join(BASE, version);
const TMP = path.join(process.env.TMPDIR || '/tmp', 'ew-scenes-' + process.pid);
const gap = (opt.gap != null ? +opt.gap : 180) * 1000;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// ---------- scene -> debshot shot ----------
function camOf(s) {
  if (s.target) return [s.target[0] + Math.sin(s.yaw) * s.dist, s.target[1] + Math.cos(s.yaw) * s.dist];
  return s.at;
}
function shotOf(s) {
  const [cx, cz] = camOf(s), dim = s.dim || 0, t = s.target || [cx, cz];
  const yExpr = s.y != null ? String(+s.y) : s.aboveCam != null ? `G(${cx}, ${cz}) + ${+s.aboveCam}` : `Math.max(G(${cx}, ${cz}), G(${t[0]}, ${t[1]})) + ${+(s.above ?? 20)}`;
  const js = `const p = game.player, w = game.world, dim = ${dim};
    const G = (x, z) => { x = Math.floor(x); z = Math.floor(z); if (dim === 1) return game.safeY(x, z) - 1; let h = NaN; try { h = game.gen.lodSample(dim, x, z).h; } catch {}
      if (!(h > 0)) { const tt = w.top ? w.top(x, z) : -1; h = tt > 0 ? tt : 60; } return dim === 0 ? Math.max(h, 120) : h; };
    game.hand.visible = false; try { if (game.ui?.screen && !game.ui.screen.titleScreen) game.ui.close(); } catch {}
    p.pos.set(${cx}, ${yExpr}, ${cz}); p.prev.copy(p.pos); p.vel.set(0, 0, 0); p.flying = true; p.yaw = ${+s.yaw}; p.pitch = ${+s.pitch}; game.time = ${+(s.t ?? 6000)};
    const ring = () => { const a = Math.floor(p.pos.x) >> 4, b = Math.floor(p.pos.z) >> 4; let n = 0; for (let dx = -2; dx <= 2; dx++) for (let dz = -2; dz <= 2; dz++) if (w.chunks.has(w.key(a + dx, b + dz))) n++; return n; };
    const t0 = performance.now(); while (ring() < 21 && performance.now() - t0 < ${+(SET.streamMs || 25000)}) await new Promise((r) => setTimeout(r, 250));   // the near ring streamed in (the service's own settle caps at 3 s)
    const streamMs = Math.round(performance.now() - t0);
    const fx = -Math.sin(p.yaw), fz = -Math.cos(p.yaw), rx = Math.cos(p.yaw), rz = -Math.sin(p.yaw);
    const spawn = (type, d, l) => { try { const gy = G(p.pos.x + fx * d + rx * l, p.pos.z + fz * d + rz * l) + 1; const e = game.entities.spawn(type, p.pos.x + fx * d + rx * l, gy, p.pos.z + fz * d + rz * l); if (e) e.yaw = p.yaw + Math.PI; return type; } catch (x) { return 'ERR ' + type + ' ' + x.message; } };
    const flock = (f) => { const b = game.creatures?.birds; if (!b) return 'no birds'; if (b.gpu) b.gpu.spawn(f); else b.sim.post({ t: 'spawn', f }); return 'flock ' + f.n; };
    const set = (x, y, z, n) => w.setMany([[x, y, z, game.registry?.B?.[n] ?? n]]);
    try { const Wm = await import(new URL('src/weather.js', document.baseURI).href); Wm.W.day = Math.floor(Wm.W.day / 8) * 8 + ${+(s.moon ?? 0)}; Wm.W.lastTime = game.time; } catch {}   // moon phase: 0 full .. 4 new
    ${s.dread ? `p.dread = ${+s.dread}; game.dreadDim = ${+s.dread};` : ''}
    const r = await (async () => { ${s.setup || 'return null'} })();
    const cxk = Math.floor(p.pos.x) >> 4, czk = Math.floor(p.pos.z) >> 4; let near = 0; for (let dx = -2; dx <= 2; dx++) for (let dz = -2; dz <= 2; dz++) if (w.chunks.has(w.key(cxk + dx, czk + dz))) near++;
    return JSON.stringify({ streamMs, y: Math.round(p.pos.y), ground: Math.round(G(p.pos.x, p.pos.z)), top: w.top ? w.top(Math.floor(p.pos.x), Math.floor(p.pos.z)) : null, near, chunks: w.chunks.size, r });`;
  return { name: s.name, x: cx, z: cz, h: 20, yaw: s.yaw, pitch: s.pitch, t: s.t ?? 6000, rain: !!s.rain, canvas: !s.ui, wait: 200, js, after: s.after ?? 3000 };
}
const RESTORE = { name: 'zz-restore', canvas: true, settle: false, js: "try { game.ui.close(); } catch {} game.entities.clear(); game.hand.visible = true; game.player.dread = 0; game.dreadDim = 0; if (game.world.dim !== 0) game.command('/dim overworld'); return game.world.dim" };
const travel = (dim) => ({ name: 'zz-travel', canvas: true, settle: false, after: 8000, js: `game.command('/dim ${['overworld', 'ember', 'void'][dim]}'); return game.world.dim` });

function batches(list) {
  const out = [];
  for (const dim of [0, 1, 2]) {
    const ds = list.filter((s) => (s.dim || 0) === dim), per = dim ? 4 : 5;
    for (let i = 0; i < ds.length; i += per) out.push({ dim, scenes: ds.slice(i, i + per) });
  }
  return out;
}

async function runBatch(b, k, n) {
  const spec = { seed: SET.seed, mode: SET.mode, w: SET.w, h: SET.h, settings: SET.settings, shots: [...(b.dim ? [travel(b.dim)] : []), ...b.scenes.map(shotOf), RESTORE] };
  const dir = path.join(TMP, 'b' + k); fs.mkdirSync(dir, { recursive: true });
  const specPath = path.join(dir, 'spec.json'); fs.writeFileSync(specPath, JSON.stringify(spec));
  let log = '';
  for (let tries = 0; tries < 5; tries++) {
    console.log(`batch ${k + 1}/${n}: ${b.scenes.map((s) => s.name).join(', ')}${tries ? ' (retry ' + tries + ')' : ''}`);
    const r = spawnSync('node', ['tools/debshot.mjs', specPath, dir, ...(url ? [url] : [])], { cwd: ROOT, encoding: 'utf8', timeout: 8 * 60e3 });
    log = (r.stdout || '') + (r.stderr || '') + (r.error ? '\nerror ' + r.error.message : '');
    if (!/not reachable|busy|BUSY|ETIMEDOUT/.test(log)) break;
    console.log('  render service busy or unreachable; waiting 150 s'); await sleep(150e3);
  }
  fs.writeFileSync(path.join(dir, 'debshot.log'), log);
  const lines = log.split('\n').map((l) => l.replace(/^\s+/, ''));
  for (const l of lines) if (/^(js|fail|error|PAGEERROR|UNCAUGHT)\b/.test(l)) console.log('  ' + l.slice(0, 300));
  return b.scenes.map((s) => {
    const src = ['jpg', 'png', 'webp'].map((e) => path.join(dir, s.name + '.' + e)).find((f) => fs.existsSync(f));
    const info = lines.filter((l) => l.startsWith(`js ${s.name} `) || l.startsWith(`shot ${s.name} `) || l.startsWith(`fail ${s.name} `)).map((l) => l.slice(0, 300));
    if (!src) { console.log(`  ${s.name}: MISSING`); return { name: s.name, ok: false, log: info.length ? info : lines.slice(-5) }; }
    const dst = path.join(OUT, s.name + '.jpg');
    const cv = spawnSync('convert', [src, '-resize', '1600x>', '-quality', '85', dst]);
    if (cv.status !== 0) fs.copyFileSync(src, dst);
    console.log(`  ${s.name}: ${Math.round(fs.statSync(dst).size / 1024)} KB`);
    return { name: s.name, ok: true, log: info };
  });
}

// ---------- pages ----------
const CSS = `:root{--bg:#f4f1ea;--fg:#1d1b18;--mut:#6b655c;--card:#fff;--line:#ddd6c8}
@media (prefers-color-scheme:dark){:root{--bg:#141311;--fg:#ece7dd;--mut:#9a9387;--card:#1d1b18;--line:#2e2b26}}
body{margin:0;background:var(--bg);color:var(--fg);font:15px/1.45 system-ui,sans-serif}main{max-width:1500px;margin:0 auto;padding:16px}
h1{font-size:22px;margin:8px 0}h2{font-size:17px;margin:26px 0 8px;border-bottom:1px solid var(--line);padding-bottom:4px}
.mut{color:var(--mut)}a{color:inherit}.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(320px,1fr));gap:12px}
figure{margin:0;background:var(--card);border:1px solid var(--line);border-radius:6px;overflow:hidden}figure img{width:100%;display:block;aspect-ratio:16/9;object-fit:cover;background:#000}
figcaption{padding:6px 9px;font-size:13px}figcaption b{font-weight:600}.pair{display:grid;grid-template-columns:1fr 1fr;gap:8px}.pair.r3{grid-template-columns:1fr 1fr 1fr}.ref img{object-fit:contain}
.pair figure img{aspect-ratio:16/9}.row{margin:0 0 18px}.miss{display:grid;place-items:center;aspect-ratio:16/9;color:var(--mut);background:var(--card)}
@media (max-width:640px){.pair{grid-template-columns:1fr}}`;
const page = (title, body) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title><style>${CSS}</style></head><body><main>${body}</main></body></html>\n`;
const manifestOf = (dir) => { try { return JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8')); } catch { return null; } };
function versions() {
  if (!fs.existsSync(BASE)) return [];
  return fs.readdirSync(BASE).map((d) => ({ d, m: manifestOf(path.join(BASE, d)) })).filter((v) => v.m).sort((a, b) => (b.m.updated || '').localeCompare(a.m.updated || ''));
}
function writePages(man) {
  const byName = Object.fromEntries(SET.scenes.map((s) => [s.name, s]));
  const groups = SET.groups.filter((g) => man.scenes.some((s) => byName[s.name]?.group === g));
  const sheet = groups.map((g) => `<h2>${esc(g)}</h2><div class="grid">${man.scenes.filter((s) => byName[s.name]?.group === g).map((s) => s.ok
    ? `<figure><a href="${s.name}.jpg"><img loading="lazy" src="${s.name}.jpg" alt="${esc(byName[s.name].caption)}"></a><figcaption><b>${esc(s.name)}</b> <span class="mut">${esc(byName[s.name].caption)}</span></figcaption></figure>`
    : `<figure><div class="miss">failed</div><figcaption><b>${esc(s.name)}</b> <span class="mut">${esc((s.log || []).join(' ').slice(0, 160))}</span></figcaption></figure>`).join('')}</div>`).join('');
  fs.writeFileSync(path.join(OUT, 'index.html'), page(`Scenes ${man.version}`, `<h1>Emberwild scenes · ${esc(man.version)}</h1><p class="mut">${esc(man.updated)} · seed ${SET.seed} · ${man.scenes.filter((s) => s.ok).length}/${man.scenes.length} rendered · <a href="compare.html">compare</a> · <a href="../index.html">all versions</a></p>${sheet}`));
  const others = versions().filter((v) => path.join(BASE, v.d) !== OUT);
  const prev = opt.against ? others.find((v) => v.d === opt.against || v.m.version === opt.against) : others[0];
  const cmp = prev ? groups.map((g) => `<h2>${esc(g)}</h2>${man.scenes.filter((s) => byName[s.name]?.group === g).map((s) => {
    const p = prev.m.scenes.find((q) => q.name === s.name && q.ok), img = (src, lab) => `<figure>${src ? `<a href="${src}"><img loading="lazy" src="${src}" alt=""></a>` : '<div class="miss">not in this version</div>'}<figcaption>${esc(lab)}</figcaption></figure>`;
    const ref = byName[s.name].ref, refFig = ref ? `<figure class="ref"><a href="../../../${ref}"><img loading="lazy" src="../../../${ref}" alt=""></a><figcaption>reference · ${esc(path.basename(ref))}</figcaption></figure>` : '';
    return `<div class="row"><div class="mut">${esc(s.name)} · ${esc(byName[s.name].caption)}</div><div class="pair${ref ? ' r3' : ''}">${refFig}${img(p ? `../${prev.d}/${s.name}.jpg` : null, `${prev.m.version} · ${prev.m.updated.slice(0, 10)}`)}${img(s.ok ? `${s.name}.jpg` : null, `${man.version} · ${man.updated.slice(0, 10)}`)}</div></div>`; }).join('')}`).join('')
    : '';
  const refRows = groups.flatMap((g) => man.scenes.filter((s) => byName[s.name]?.group === g && byName[s.name].ref)).map((s) => `<div class="row"><div class="mut">${esc(s.name)} · ${esc(byName[s.name].caption)}</div><div class="pair"><figure class="ref"><img loading="lazy" src="../../../${byName[s.name].ref}" alt=""><figcaption>reference</figcaption></figure><figure>${s.ok ? `<img loading="lazy" src="${s.name}.jpg" alt="">` : '<div class="miss">failed</div>'}<figcaption>${esc(man.version)}</figcaption></figure></div></div>`).join('');
  const cmpBody = cmp || ('<p class="mut">No earlier version with a manifest in docs/scenes yet; references only.</p>' + refRows);
  fs.writeFileSync(path.join(OUT, 'compare.html'), page(`Compare ${man.version}`, `<h1>${esc(prev ? prev.m.version : '?')} → ${esc(man.version)}</h1><p class="mut"><a href="index.html">contact sheet</a> · <a href="../index.html">all versions</a></p>${cmpBody}`));
  if (OUT.startsWith(BASE + path.sep)) {
    const vs = versions();
    fs.writeFileSync(path.join(BASE, 'index.html'), page('Emberwild scenes', `<h1>Emberwild scene set, by version</h1><p class="mut">Rendered with <code>node tools/scenes.mjs</code> from tools/scenes.json (seed ${SET.seed}).</p><ul>${vs.map((v) => `<li><a href="${v.d}/index.html">${esc(v.m.version)}</a> · ${esc(v.m.updated.slice(0, 16).replace('T', ' '))} · ${v.m.scenes.filter((s) => s.ok).length} scenes · <a href="${v.d}/compare.html">compare</a></li>`).join('')}</ul>`));
  }
}

// ---------- main ----------
fs.mkdirSync(OUT, { recursive: true });
const only = opt.only ? new Set(opt.only.split(',')) : null, grp = opt.group ? new Set(opt.group.split(',')) : null;
const unknown = only ? [...only].filter((n) => !SET.scenes.some((s) => s.name === n)) : [];
if (unknown.length) { console.error('unknown scenes: ' + unknown.join(', ') + '\nscenes: ' + SET.scenes.map((s) => s.name).join(', ')); process.exit(2); }
const want = SET.scenes.filter((s) => (!only || only.has(s.name)) && (!grp || grp.has(s.group)));
const old = manifestOf(OUT);
const man = { version, updated: new Date().toISOString(), seed: SET.seed, url: url || 'working tree', commit: sh('git', ['rev-parse', '--short', 'HEAD']), scenes: old?.scenes || [] };
if (!opt['html-only']) {
  const bs = batches(want);
  for (let k = 0; k < bs.length; k++) {
    if (k) { console.log(`waiting ${gap / 1000} s (shared render service)`); await sleep(gap); }
    for (const r of await runBatch(bs[k], k, bs.length)) { const i = man.scenes.findIndex((s) => s.name === r.name); if (i >= 0) man.scenes[i] = r; else man.scenes.push(r); }
    man.scenes.sort((a, b) => SET.scenes.findIndex((s) => s.name === a.name) - SET.scenes.findIndex((s) => s.name === b.name));
    fs.writeFileSync(path.join(OUT, 'manifest.json'), JSON.stringify(man, null, 1));
    writePages(man);
  }
  fs.rmSync(TMP, { recursive: true, force: true });
} else if (old) writePages(old);
console.log(`scenes: ${man.scenes.filter((s) => s.ok).length}/${man.scenes.length} in ${path.relative(ROOT, OUT)} (index.html, compare.html)`);
