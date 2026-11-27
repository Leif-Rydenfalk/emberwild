// Structure library: saved clips (IndexedDB, this browser), the structures mods register (api.structure) and
// files you import (.json Emberwild structures, classic .nbt structure files, .schem schematics). From the panel a
// structure goes onto the editor clipboard (the paste tool shows its ghost), is exported in any of the three
// formats, or deleted.
import { toJSON, fromJSON, toStructureNBT, toSchem, readStructureFile, gzip } from './formats.js';
import { copy, sizeOf } from './ops.js';

const mem = new Map();
let dbp = null;
function db() {
  if (!globalThis.indexedDB) return Promise.reject(new Error('no IndexedDB'));
  return (dbp ||= new Promise((ok, bad) => { const r = indexedDB.open('ew-structures', 1); r.onupgradeneeded = () => r.result.createObjectStore('s'); r.onsuccess = () => ok(r.result); r.onerror = () => bad(r.error); }));
}
const run = (mode, f) => db().then(d => new Promise((ok, bad) => { const t = d.transaction('s', mode), r = f(t.objectStore('s')); t.oncomplete = () => ok(r?.result); t.onerror = () => bad(t.error); }));
export async function listSaved() {
  try {
    const d = await db();
    return await new Promise((ok, bad) => { const out = [], c = d.transaction('s').objectStore('s').openCursor(); c.onsuccess = () => { const cur = c.result; if (cur) { out.push(cur.value); cur.continue(); } else ok(out); }; c.onerror = () => bad(c.error); });
  } catch { return [...mem.values()]; }
}
export async function saveStructure(json) { mem.set(json.name, json); await run('readwrite', s => s.put(json, json.name)).catch(() => {}); return json; }
export async function deleteStructure(name) { mem.delete(name); await run('readwrite', s => s.delete(name)).catch(() => {}); }

// a mod's builder function(set, x, y, z, game) run at the origin -> a clip (origin = the builder's origin)
export function clipFromBuilder(fn, game) {
  const m = new Map();
  fn((x, y, z, b) => m.set(Math.floor(x) + ',' + Math.floor(y) + ',' + Math.floor(z), b), 0, 0, 0, game);
  if (!m.size) return null;
  let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
  for (const k of m.keys()) { const [x, y, z] = k.split(',').map(Number); x0 = Math.min(x0, x); y0 = Math.min(y0, y); z0 = Math.min(z0, z); x1 = Math.max(x1, x); y1 = Math.max(y1, y); z1 = Math.max(z1, z); }
  const w = { getRaw: (x, y, z) => m.get(x + ',' + y + ',' + z) ?? -1, get: (x, y, z) => m.get(x + ',' + y + ',' + z) ?? -1 };
  return copy(w, { x0, y0, z0, x1, y1, z1 }, [0, 0, 0]);
}
function download(name, bytes, type) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([bytes], { type })); a.download = name;
  document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}
export async function exportClip(clip, name, fmt) {
  const safe = String(name || 'structure').replace(/[^\w.-]+/g, '_');
  if (fmt === 'json') return download(safe + '.json', JSON.stringify(toJSON(clip, { name })), 'application/json');
  const raw = fmt === 'schem' ? await toSchem(clip) : await toStructureNBT(clip);
  download(safe + (fmt === 'schem' ? '.schem' : '.nbt'), await gzip(raw), 'application/octet-stream');
}

const $ = (t, cls, txt) => { const e = document.createElement(t); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; };
const btn = (glyph, tip, f) => { const b = $('button', 'btn small', glyph); b.title = tip; b.onclick = f; return b; };

export async function openLibrary(ed) {
  const g = ed.g, ui = g.ui, box = $('div', 'panel menu wide ew-lib');
  const head = $('div', 'ew-row');
  const file = $('input'); file.type = 'file'; file.accept = '.json,.nbt,.schem,.schematic'; file.multiple = true; file.style.display = 'none';
  file.onchange = async () => {
    for (const f of file.files) {
      try {
        const clip = await readStructureFile(f.name, new Uint8Array(await f.arrayBuffer()));
        const name = f.name.replace(/\.\w+$/, '');
        await saveStructure(toJSON(clip, { name }));
        if (clip.missing?.length) ui.toast(`${name}: ${clip.missing.length} unknown blocks -> air`, 'err');
      } catch (e) { ui.toast(f.name + ': ' + e.message, 'err'); }
    }
    draw();
  };
  head.append(btn('⤒', 'import .json / .nbt / .schem', () => file.click()), btn('⤓', 'save the clipboard or the selection', () => saveToLibrary(ed, draw)), btn('✕', 'close', () => ui.close()), file);
  const list = $('div', 'ew-lib-list');
  box.append($('div', 'label center', '▤'), head, list);
  async function draw() {
    list.innerHTML = '';
    const saved = await listSaved();
    for (const s of saved.sort((a, b) => (b.created || 0) - (a.created || 0))) {
      const r = $('div', 'ew-lib-row'); r.append($('b', '', s.name), $('span', 'dim', s.size.join('×')));
      r.append(btn('⎘', 'to the clipboard (paste tool)', () => { ed.setClip(fromJSON(s)); ui.close(); }),
        btn('{}', 'export .json', () => exportClip(fromJSON(s), s.name, 'json')), btn('◫', 'export .nbt', () => exportClip(fromJSON(s), s.name, 'nbt')), btn('▦', 'export .schem', () => exportClip(fromJSON(s), s.name, 'schem')),
        btn('✕', 'delete', async () => { await deleteStructure(s.name); draw(); }));
      list.appendChild(r);
    }
    for (const [name, fn] of Object.entries(g.mods?.structures || {})) {
      const r = $('div', 'ew-lib-row'); r.append($('b', '', name), $('span', 'dim', '⚙ ' + (fn.mod || '')));
      r.append(btn('⎘', 'to the clipboard (paste tool)', async () => { const c = fn.clip ? await fn.clip() : clipFromBuilder(fn, g); if (c) { ed.setClip(c); ui.close(); } }));
      list.appendChild(r);
    }
    if (!list.children.length) list.appendChild($('div', 'dim', '·'));
  }
  ui.show(box, {});
  draw();
}
// name the clipboard (or a copy of the selection) and keep it in the library
export function saveToLibrary(ed, after) {
  const g = ed.g, ui = g.ui;
  const clip = ed.clip || (ed.sel && copy(ed.target, ed.sel, [ed.sel.x0, ed.sel.y0, ed.sel.z0]));
  if (!clip) { ui.toast('⬚ ?', 'err'); return; }
  const box = $('div', 'panel menu'), name = $('input'); name.placeholder = '…'; name.value = 'structure ' + new Date().toISOString().slice(5, 16).replace('T', ' ');
  name.addEventListener('keydown', e => { if (e.key !== 'Escape') e.stopPropagation(); if (e.key === 'Enter') ok.click(); });
  const ok = btn('⤓', 'save', async () => { await saveStructure(toJSON(clip, { name: name.value.trim() || 'structure', author: g.net ? undefined : 'local' })); ui.toast('⤓ ' + sizeOf({ x0: 0, y0: 0, z0: 0, x1: clip.w - 1, y1: clip.h - 1, z1: clip.d - 1 }).join('×')); if (after) openLibrary(ed); else ui.close(); });
  box.append($('div', 'label center', '⤓'), name, ok);
  ui.show(box, {});
  setTimeout(() => name.focus(), 30);
}
