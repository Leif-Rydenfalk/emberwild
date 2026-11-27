// World import UI: a glyph on the title page opens a drop zone. Drop the classic world folder (or
// pick it, or a .zip of it); runes light up while the import worker streams it into IndexedDB; then
// a new Emberwild world named after the save starts. Minimal text, by design.
// Hook (main.js): `import './mcimport.js';` - the module watches for the title screen itself.
import * as Save from './save.js';
import { GEN_VERSION } from './worldgen.js';
import { BY_NAME } from './blocks.js';
import { mergeInventories, DY } from './mcimport/level.js';
import './mcimport/recipes.js';   // recipes for the classic building blocks (signs, lanterns, chiseled bookshelf, scaffold, blue ice)

const RUNES = 'ᚠᚢᚦᚨᚱᚲᚷᚹᚺᚾᛁᛃᛇᛈᛉᛊᛏᛒᛖᛗᛚᛜᛞᛟ';
const css = `
.mci-glyph{position:absolute;right:calc(var(--gui,2)*4px);bottom:calc(var(--gui,2)*3px);font-size:1.6em;color:#ffb347;background:rgba(0,0,0,.45);border:2px solid #6a4a24;
  width:1.8em;height:1.8em;line-height:1.6em;text-align:center;cursor:pointer;text-shadow:2px 2px 0 #000;z-index:5}
.mci-glyph:hover{color:#fff;border-color:#ffb347}
.mci-panel{position:fixed;inset:0;display:flex;align-items:center;justify-content:center;background:rgba(7,6,11,.82);z-index:50;font-family:inherit;color:#e8e0d8}
.mci-zone{width:min(80vw,520px);padding:28px 20px;border:3px dashed #6a4a24;text-align:center;background:#1a120a;image-rendering:pixelated}
.mci-zone.over{border-color:#ffb347;background:#2a1a0e}
.mci-big{font-size:3em;color:#ffb347;text-shadow:3px 3px 0 #000;letter-spacing:.1em}
.mci-runes{font-size:1.7em;letter-spacing:.15em;margin:14px 0;min-height:1.4em}
.mci-runes span{color:#3a2a1a;transition:color .3s}.mci-runes span.on{color:#ffb347;text-shadow:0 0 6px #ff7a20}
.mci-row{display:flex;gap:10px;justify-content:center;margin-top:12px}
.mci-row button{font:inherit;color:#e8e0d8;background:#2a1a0e;border:2px solid #6a4a24;padding:6px 14px;cursor:pointer}
.mci-row button:hover{border-color:#ffb347}
.mci-dim{opacity:.65;font-size:.85em;margin-top:8px;min-height:1.2em}`;

let panel = null;
function addStyle() { if (document.getElementById('mci-css')) return; const s = document.createElement('style'); s.id = 'mci-css'; s.textContent = css; document.head.appendChild(s); }

function mountGlyph(el) {
  if (el.querySelector('.mci-glyph')) return;
  const g = document.createElement('div');
  g.className = 'mci-glyph'; g.textContent = 'ᛟ'; g.title = 'Bring a world';
  g.onclick = (e) => { e.stopPropagation(); open(); };
  el.appendChild(g);
}
const watch = () => { const t = document.querySelector('.title-screen'); if (t) { addStyle(); mountGlyph(t); } };
if (typeof document !== 'undefined' && typeof MutationObserver !== 'undefined') {
  new MutationObserver(watch).observe(document.body, { childList: true, subtree: true });
  watch();
}   // loaded lazily: the title may already be up

function open() {
  if (panel) return;
  addStyle();
  panel = document.createElement('div'); panel.className = 'mci-panel';
  panel.innerHTML = `<div class="mci-zone"><div class="mci-big">ᛟ</div><div class="mci-runes"></div>
    <div class="mci-row"><button data-k="dir">▣ folder</button><button data-k="zip">▤ .zip</button><button data-k="x">✕</button></div><div class="mci-dim"></div></div>`;
  const zone = panel.firstChild, runes = zone.querySelector('.mci-runes'), dim = zone.querySelector('.mci-dim');
  runes.innerHTML = [...RUNES].map(r => `<span>${r}</span>`).join('');
  const pick = (dir) => { const i = document.createElement('input'); i.type = 'file'; if (dir) i.webkitdirectory = true; else i.accept = '.zip'; i.onchange = () => start(dir ? { files: [...i.files] } : { zip: i.files[0] }, ui); i.click(); };
  zone.querySelector('[data-k=dir]').onclick = (e) => { e.stopPropagation(); pick(true); };
  zone.querySelector('[data-k=zip]').onclick = (e) => { e.stopPropagation(); pick(false); };
  zone.querySelector('[data-k=x]').onclick = (e) => { e.stopPropagation(); close(); };
  panel.onclick = (e) => { e.stopPropagation(); if (e.target === panel) close(); };
  zone.ondragover = (e) => { e.preventDefault(); zone.classList.add('over'); };
  zone.ondragleave = () => zone.classList.remove('over');
  zone.ondrop = async (e) => { e.preventDefault(); zone.classList.remove('over'); start(await dropped(e.dataTransfer), ui); };
  const ui = {
    progress(f, text) { const n = Math.round(f * RUNES.length); runes.querySelectorAll('span').forEach((s, i) => s.classList.toggle('on', i < n)); dim.textContent = text || ''; },
    error(msg) { dim.textContent = '✕ ' + msg; },
  };
  document.body.appendChild(panel);
}
function close() { panel?.remove(); panel = null; }

// a dropped folder (directory entries, recursively) or a .zip
async function dropped(dt) {
  const items = [...(dt.items || [])].map(i => i.webkitGetAsEntry?.()).filter(Boolean);
  if (items.length === 1 && items[0].isFile && /\.zip$/i.test(items[0].name)) return { zip: dt.files[0] };
  const files = [];
  const walk = async (entry, path) => {
    if (entry.isFile) { const f = await new Promise((res, rej) => entry.file(res, rej)); files.push({ path: path + entry.name, file: f }); return; }
    const rd = entry.createReader();
    for (;;) { const batch = await new Promise((res, rej) => rd.readEntries(res, rej)); if (!batch.length) break; for (const c of batch) await walk(c, path + entry.name + '/'); }
  };
  for (const it of items) await walk(it, '');
  if (!files.length && dt.files?.length) return /\.zip$/i.test(dt.files[0].name) ? { zip: dt.files[0] } : { files: [...dt.files] };
  return { entries: files };
}

async function start(src, ui) {
  const files = src.entries || (src.files ? src.files.map(f => ({ path: f.webkitRelativePath || f.name, file: f })) : null);
  const base = src.zip ? src.zip.name.replace(/\.zip$/i, '') : (files?.find(f => /(^|\/)level\.dat$/.test(f.path))?.path.split('/').slice(-2, -1)[0] || 'Imported');
  const worlds = await Save.listWorlds().catch(() => []);
  let name = base || 'Imported'; for (let k = 2; worlds.some(w => w.name === name); k++) name = base + ' ' + k;
  const w = new Worker(new URL('./mcimportworker.js', import.meta.url), { type: 'module' });
  ui.progress(0, '…');
  const t0 = performance.now();
  w.onmessage = async (e) => {
    const m = e.data;
    if (m.t === 'progress') ui.progress(m.done, `${m.chunks} · ${Math.round(m.chunks / Math.max(0.001, (performance.now() - t0) / 1000))}/s`);
    else if (m.t === 'error') { ui.error(m.msg); w.terminate(); }
    else if (m.t === 'done') {
      w.terminate();
      try { const meta = await buildWorld(name, m.r, worlds[0]); ui.progress(1, `${m.r.stats.chunks} · ${(m.r.stats.coverage * 100).toFixed(1)}%`); close(); window.game?.startWorld(meta); }
      catch (err) { ui.error(String(err.message || err)); }
    }
  };
  w.postMessage(src.zip ? { t: 'start', world: name, zip: src.zip } : { t: 'start', world: name, files });
}

// world meta (main.js startWorld / saveWorld shape) + spawn chests for what did not fit
export async function buildWorld(name, r, current) {
  const L = r.level, imp = r.imported;
  const cur = current?.player ? current.player : null;
  const merged = imp ? mergeInventories(cur, imp) : { player: null, overflow: [] };
  const dim = imp?.dim ?? 0;
  const spawn = [L.spawn[0] + 0.5, L.spawn[1] + DY[0] + 1, L.spawn[2] + 0.5];
  const player = merged.player || null;
  if (player && !imp) player.pos = spawn;
  const be = Object.assign({}, r.be);
  const edits = new Map();
  // overflow: chests in a row beside the player (stand-in for the classic ender chest too)
  const items = merged.overflow.filter(Boolean);
  if (items.length && BY_NAME.chest !== undefined) {
    const p = player ? player.pos : spawn, pd = player ? dim : 0;
    for (let c = 0; c * 27 < items.length; c++) {
      const x = Math.floor(p[0]) + 1, y = Math.floor(p[1]), z = Math.floor(p[2]) + c;
      const sk = `${pd}|${x >> 4},${y >> 4},${z >> 4}`;
      if (!edits.has(sk)) edits.set(sk, new Map());
      edits.get(sk).set((x & 15) + ((z & 15) << 4) + ((y & 15) << 8), BY_NAME.chest);
      const slots = items.slice(c * 27, c * 27 + 27); while (slots.length < 27) slots.push(null);
      be[`${pd}:${x},${y},${z}`] = { type: 'chest', items: slots };
    }
  }
  // frames and paintings: their anchor blocks go in as edits on top of the imported terrain
  for (const [d, x, y, z, a] of r.anchors || []) {
    const id = BY_NAME['decor_anchor_' + a]; if (id === undefined) continue;
    const sk = `${d}|${x >> 4},${y >> 4},${z >> 4}`;
    if (!edits.has(sk)) edits.set(sk, new Map());
    edits.get(sk).set((x & 15) + ((z & 15) << 4) + ((y & 15) << 8), id);
  }
  const meta = {
    name, seed: L.seed, mode: player?.mode || L.mode, created: Date.now(), played: Date.now(), time: L.time, ticks: L.ticks, dim,
    worldSpawn: spawn, genVersion: GEN_VERSION, be, player, flags: {},
    systems: { 'wp7.decor': { decor: r.decor, waxed: [] } },
    imported: { v: 1, from: 'classic', version: L.version, dataVersion: L.dataVersion, cols: r.cols, dy: DY, at: Date.now(),
      stats: { chunks: r.stats.chunks, coverage: r.stats.coverage, ms: r.stats.ms, chunksPerSec: r.stats.chunksPerSec, unmapped: r.stats.unmappedStates.slice(0, 50), curios: r.stats.curios } },
  };
  await Save.saveWorld(meta);
  if (edits.size) await Save.saveChunks(name, edits);
  return meta;
}
