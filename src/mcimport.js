// World import UI: a glyph on the title page opens a drop zone. Drop the classic world folder (or
// pick it, or a .zip of it); runes light up while the import worker streams it into IndexedDB; then
// a new Emberwild world named after the save starts. Minimal text, by design.
// Hook (main.js): `import './mcimport.js';` - the module watches for the title screen itself.
import * as Save from './save.js';
import { GEN_VERSION } from './worldgen.js';
import { BY_NAME } from './blocks.js';
import { addToPile } from './pile.js';   // import overflow goes into one pile
import { mergeInventories, DY } from './mcimport/level.js';
import { getJob, fingerprint } from './mcimport/store.js';
import { readStructure, placeList, placedBlockEntities, structureStats, turnedSize } from './mcimport/structure.js';
import { raycast } from './physics.js';
import './mcimport/recipes.js';   // recipes for the classic building blocks (signs, lanterns, chiseled bookshelf, scaffold, blue ice)

const RUNES = 'ᚠᚢᚦᚨᚱᚲᚷᚹᚺᚾᛁᛃᛇᛈᛉᛊᛏᛒᛖᛗᛚᛜᛞᛟ';
const css = `
.mci-glyph{position:absolute;right:calc(var(--gui,2)*4px);bottom:calc(var(--gui,2)*3px);font-size:1.6em;color:#ffb347;background:rgba(0,0,0,.45);border:2px solid #6a4a24;
  width:1.8em;height:1.8em;line-height:1.6em;text-align:center;cursor:pointer;text-shadow:2px 2px 0 #000;z-index:5}
.mci-glyph:hover{color:#fff;border-color:#ffb347}
.mci-panel{position:fixed;inset:0;display:flex;align-items:center;justify-content:center;background:rgba(7,6,11,.82);z-index:50;font-family:var(--font,monospace);color:#e8e0d8}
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
function addStyle() { if (document.getElementById('mci-css')) return; const s = document.createElement('style'); s.id = 'mci-css'; s.textContent = css + css2; document.head.appendChild(s); }
const css2 = `
.mci-area{display:flex;gap:6px;justify-content:center;margin-top:10px}
.mci-area button{font:inherit;color:#c8b8a8;background:#140e08;border:2px solid #3a2a1a;padding:3px 10px;cursor:pointer}
.mci-area button.on{color:#ffb347;border-color:#ffb347}
.mci-list{text-align:left;max-height:30vh;overflow:auto;margin:10px auto 0;width:max-content;max-width:90%;font-size:.85em;line-height:1.5}
.mci-list .bad{color:#e07060}.mci-list .num{opacity:.6;margin-left:8px}
.mci-hint{position:fixed;left:50%;bottom:calc(var(--gui,2)*28px);transform:translateX(-50%);background:rgba(20,14,10,.88);border:2px solid #6a4a24;color:#f0d8b0;
  padding:6px 12px;font:14px var(--font,monospace);z-index:40;pointer-events:none;white-space:nowrap}
.mci-hint b{color:#ffb347}`;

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
  watch();   // loaded lazily: the title may already be up
  // drop anywhere on the game: a structure file pastes into the open world, a world (.zip or folder) opens the panel
  addEventListener('dragover', (e) => { if (!panel) e.preventDefault(); });
  addEventListener('drop', async (e) => {
    if (panel) return;
    e.preventDefault();
    const src = await dropped(e.dataTransfer);
    if (src.structure) return startPaste(src.structure);
    open(); panel.start(src);
  });
}
const STRUCT = /\.(nbt|schem|schematic|litematic)$/i;
const AREAS = [['∞', Infinity], ['◎ 1024', 1024], ['◎ 256', 256]];

function open() {
  if (panel) return;
  addStyle();
  panel = document.createElement('div'); panel.className = 'mci-panel';
  panel.innerHTML = `<div class="mci-zone"><div class="mci-big">ᛟ</div><div class="mci-runes"></div>
    <div class="mci-row"><button data-k="dir">▣ folder</button><button data-k="zip">▤ .zip</button><button data-k="nbt" title=".nbt .schem .schematic .litematic">▦ build</button><button data-k="x">✕</button></div>
    <div class="mci-area">${AREAS.map(([t], i) => `<button data-a="${i}" class="${i ? '' : 'on'}" title="${i ? 'only around the player' : 'everything'}">${t}</button>`).join('')}</div>
    <div class="mci-dim"></div><div class="mci-list"></div></div>`;
  const zone = panel.firstChild, runes = zone.querySelector('.mci-runes'), dim = zone.querySelector('.mci-dim'), list = zone.querySelector('.mci-list');
  runes.innerHTML = [...RUNES].map(r => `<span>${r}</span>`).join('');
  let area = Infinity;
  zone.querySelectorAll('[data-a]').forEach(b => b.onclick = (e) => { e.stopPropagation(); area = AREAS[+b.dataset.a][1]; zone.querySelectorAll('[data-a]').forEach(x => x.classList.toggle('on', x === b)); });
  const go = (src) => { if (src.structure) { close(); return startPaste(src.structure); } start(src, ui, area); };
  const pick = (kind) => { const i = document.createElement('input'); i.type = 'file'; if (kind === 'dir') i.webkitdirectory = true; else i.accept = kind === 'zip' ? '.zip' : '.nbt,.schem,.schematic,.litematic'; i.onchange = () => go(kind === 'dir' ? { files: [...i.files] } : kind === 'zip' ? { zip: i.files[0] } : { structure: i.files[0] }); i.click(); };
  for (const k of ['dir', 'zip', 'nbt']) zone.querySelector(`[data-k=${k}]`).onclick = (e) => { e.stopPropagation(); pick(k); };
  zone.querySelector('[data-k=x]').onclick = (e) => { e.stopPropagation(); close(); };
  panel.onclick = (e) => { e.stopPropagation(); if (e.target === panel) close(); };
  zone.ondragover = (e) => { e.preventDefault(); zone.classList.add('over'); };
  zone.ondragleave = () => zone.classList.remove('over');
  zone.ondrop = async (e) => { e.preventDefault(); e.stopPropagation(); zone.classList.remove('over'); go(await dropped(e.dataTransfer)); };
  const ui = {
    progress(f, text) { const n = Math.round(f * RUNES.length); runes.querySelectorAll('span').forEach((s, i) => s.classList.toggle('on', i < n)); dim.textContent = text || ''; },
    error(msg) { dim.textContent = '✕ ' + msg; },
    // after the import: coverage, and every classic block that had no Emberwild equivalent (kept as foreign blocks)
    summary(r, onGo) {
      const st = r.stats;
      dim.textContent = `${st.chunks} ▦ · ${(st.coverage * 100).toFixed(2)}% · ${(st.ms / 1000).toFixed(1)} s · ${Math.round(st.chunksPerSec)}/s`;
      list.innerHTML = st.unmappedStates.length ? st.unmappedStates.slice(0, 40).map(([n, c]) => `<div><span class="bad">✕</span> ${esc(n.replace(/^minecraft:/, ''))}<span class="num">×${c}</span></div>`).join('') : '<div>✓</div>';
      const b = document.createElement('button'); b.textContent = '▶'; b.className = 'mci-go'; b.onclick = (e) => { e.stopPropagation(); onGo(); };
      const row = document.createElement('div'); row.className = 'mci-row'; row.appendChild(b); zone.appendChild(row);
    },
  };
  panel.start = (src) => go(src);
  document.body.appendChild(panel);
}
function close() { panel?.remove(); panel = null; }
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// a dropped folder (directory entries, recursively), a .zip, or a structure file
async function dropped(dt) {
  const items = [...(dt.items || [])].map(i => i.webkitGetAsEntry?.()).filter(Boolean);
  if (dt.files?.length === 1 && STRUCT.test(dt.files[0].name)) return { structure: dt.files[0] };
  if (items.length === 1 && items[0].isFile && /\.zip$/i.test(items[0].name)) return { zip: dt.files[0] };
  const files = [];
  const walk = async (entry, path) => {
    if (entry.isFile) { const f = await new Promise((res, rej) => entry.file(res, rej)); files.push({ path: path + entry.name, file: f }); return; }
    const rd = entry.createReader();
    for (;;) { const batch = await new Promise((res, rej) => rd.readEntries(res, rej)); if (!batch.length) break; for (const c of batch) await walk(c, path + entry.name + '/'); }
  };
  for (const it of items) await walk(it, '');
  if (!files.length && dt.files?.length) return /\.zip$/i.test(dt.files[0].name) ? { zip: dt.files[0] } : { files: [...dt.files].map(f => ({ path: f.webkitRelativePath || f.name, file: f })) };
  return { entries: files };
}

async function start(src, ui, radius = Infinity) {
  const files = src.entries || (src.files ? src.files.map(f => f.file ? f : ({ path: f.webkitRelativePath || f.name, file: f })) : null);
  const fp = fingerprint(src.zip ? { zip: src.zip } : { files });
  const worlds = await Save.listWorlds().catch(() => []);
  // an interrupted import of the same source picks up where it stopped (same world name, same area)
  const job = await getJob(fp).catch(() => null);
  let name;
  if (job && job.radius === radius && !worlds.some(w => w.name === job.world)) name = job.world;
  else {
    const base = src.zip ? src.zip.name.replace(/\.zip$/i, '') : (files?.find(f => /(^|\/)level\.dat$/.test(f.path))?.path.split('/').slice(-2, -1)[0] || 'Imported');
    name = base || 'Imported'; for (let k = 2; worlds.some(w => w.name === name); k++) name = base + ' ' + k;
  }
  const w = new Worker(new URL('./mcimportworker.js', import.meta.url), { type: 'module' });
  ui.progress(0, '…');
  const t0 = performance.now();
  let resumed = 0;
  w.onmessage = async (e) => {
    const m = e.data;
    if (m.t === 'resume') resumed = m.regions;
    else if (m.t === 'progress') ui.progress(m.done, `${resumed ? '↻ ' : ''}${m.chunks} ▦ · ${Math.round(m.chunks / Math.max(0.001, (performance.now() - t0) / 1000))}/s`);
    else if (m.t === 'error') { ui.error(m.msg); w.terminate(); }
    else if (m.t === 'done') {
      w.terminate();
      try {
        const meta = await buildWorld(name, m.r, worlds[0]);
        ui.progress(1);
        ui.summary(m.r, () => { close(); window.game?.startWorld(meta); });
      } catch (err) { ui.error(String(err.message || err)); }
    }
  };
  w.postMessage(src.zip ? { t: 'start', world: name, zip: src.zip, fp, radius } : { t: 'start', world: name, files, fp, radius });
}

// ---------- structures: paste a building into the open world ----------
// R turns it, M mirrors it, [ and ] raise and lower it, Enter places it, Esc cancels. The ghost box shows where.
// Each pasted file is also kept as a named structure: `/structure <name>` places it again.
let pasting = null;
export async function startPaste(file) {
  const g = window.game;
  if (!g?.playing || !g.world) { open(); panel.querySelector('.mci-dim').textContent = '✕ open a world first'; return; }
  let S;
  try { S = readStructure(new Uint8Array(await file.arrayBuffer()), file.name); }
  catch (err) { g.ui?.toast?.('✕ ' + (err.message || err)); return; }
  const name = S.name.replace(/\s+/g, '_').toLowerCase();
  if (g.mods?.structures) g.mods.structures[name] = (set, x, y, z) => { for (const [a, b, c, d] of placeList(S, x, y, z)) set(a, b, c, d); };
  pasting?.cancel();
  const T = g.THREE, box = new T.Box3(), helper = new T.Box3Helper(box, 0xffb347);
  g.scene.add(helper);
  addStyle();
  const hint = document.createElement('div'); hint.className = 'mci-hint'; document.body.appendChild(hint);
  const st = { rot: 0, mirror: false, dy: 0, origin: null, done: false };
  const stats = structureStats(S);
  const draw = () => {
    if (st.done) return;
    const cam = g.camera, dir = new T.Vector3(0, 0, -1).applyQuaternion(cam.quaternion);
    const hit = raycast(g.world, cam.position, dir, 64, d => !d.liquid);
    const [sx, sy, sz] = turnedSize(S, st.rot);
    if (hit) st.origin = [hit.x + (hit.n?.[0] || 0) - (sx >> 1), hit.y + (hit.n?.[1] || 0) + st.dy, hit.z + (hit.n?.[2] || 0) - (sz >> 1)];
    if (st.origin) { box.min.set(st.origin[0], st.origin[1], st.origin[2]); box.max.set(st.origin[0] + sx, st.origin[1] + sy, st.origin[2] + sz); }
    hint.innerHTML = `▦ <b>${esc(S.name)}</b> ${sx}×${sy}×${sz} · ${(stats.coverage * 100).toFixed(1)}% · <b>R</b> ⟳ ${st.rot * 90}° · <b>M</b> ⇋${st.mirror ? '·' : ''} · <b>[ ]</b> ↕ · <b>⏎</b> · <b>Esc</b>`;
    requestAnimationFrame(draw);
  };
  const cancel = () => { st.done = true; g.scene.remove(helper); hint.remove(); removeEventListener('keydown', key, true); pasting = null; };
  const key = (e) => {
    const k = e.key.toLowerCase();
    if (k === 'r') st.rot = (st.rot + (e.shiftKey ? 3 : 1)) & 3;
    else if (k === 'm') st.mirror = !st.mirror;
    else if (k === '[') st.dy--;
    else if (k === ']') st.dy++;
    else if (k === 'escape') cancel();
    else if (k === 'enter') { if (st.origin) place(g, S, st.origin, st.rot, st.mirror); cancel(); }
    else return;
    e.preventDefault(); e.stopPropagation();
  };
  addEventListener('keydown', key, true);
  pasting = { cancel };
  requestAnimationFrame(draw);
}
// set the blocks a frame-budget at a time; then chests, signs, banners and pots
export function place(g, S, [ox, oy, oz], rot = 0, mirror = false) {
  const list = placeList(S, ox, oy, oz, { rot, mirror });
  const dim = g.world.dim;
  const bes = placedBlockEntities(S, dim, ox, oy, oz, { rot, mirror });
  let i = 0;
  const step = () => {
    const t0 = performance.now();
    while (i < list.length && performance.now() - t0 < 8) { g.world.setMany(list.slice(i, i + 2048)); i += 2048; }
    if (i < list.length) return requestAnimationFrame(step);
    const decor = g.systems?.find(s => s.name === 'wp7.decor'), saved = decor?.save?.();
    for (const [k, rec, kind] of bes) {
      if (kind === 'be') g.blockEntities.set(k, rec);
      else if (saved) saved.decor.push([k, rec]);
    }
    if (saved) decor.load(saved);
    g.ui?.toast?.(`▦ ${S.name} · ${list.length}`);
    g.saveDirty = true;
  };
  step();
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
  // overflow: one pile beside the player holding everything (src/pile.js; Leif 2026-11-27); chests when there is no pile
  const items = merged.overflow.filter(Boolean);
  if (items.length && BY_NAME.pile !== undefined) {
    const p = player ? player.pos : spawn, pd = player ? dim : 0;
    const x = Math.floor(p[0]) + 1, y = Math.floor(p[1]), z = Math.floor(p[2]);
    const sk = `${pd}|${x >> 4},${y >> 4},${z >> 4}`;
    if (!edits.has(sk)) edits.set(sk, new Map());
    edits.get(sk).set((x & 15) + ((z & 15) << 4) + ((y & 15) << 8), BY_NAME.pile);
    const pile = { type: 'pile', items: [] }; addToPile(pile, items);
    be[`${pd}:${x},${y},${z}`] = pile;
  } else if (items.length && BY_NAME.chest !== undefined) {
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
    imported: { v: 1, from: 'classic', version: L.version, dataVersion: L.dataVersion, cols: r.cols, edges: r.edges || [], coarse: r.coarse || null, dy: DY, at: Date.now(), area: r.area,
      stats: { chunks: r.stats.chunks, coverage: r.stats.coverage, ms: r.stats.ms, chunksPerSec: r.stats.chunksPerSec, unmapped: r.stats.unmappedStates.slice(0, 50), curios: r.stats.curios } },
  };
  await Save.saveWorld(meta);
  if (edits.size) await Save.saveChunks(name, edits);
  return meta;
}
