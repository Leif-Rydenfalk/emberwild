// Content packs: classic (Java) resource packs and our own packs, loaded live (no reload). Docs: docs/MODDING.md §10.
//   resource pack  pack.mcmeta + assets/minecraft/textures/block|item/*.png (any resolution: box-filtered to 16x16,
//                  animated strips give their first frame) + assets/minecraft/sounds/**.ogg (mapped to our sample
//                  families); lang/, models/, shaders/, entity textures and everything else are ignored
//   Emberwild pack pack.json { format: 'emberwild-pack', id, name, author, licence, url, version } +
//                  textures/<our tile name>.png, sounds/<sample name>[_n].ogg|wav, structures/*.json|nbt|schem,
//                  lore/*.json ({ title, text: [...] }), mods/*.js (handed to the Mods screen switched off)
// Only data files are read from a pack (PNG, OGG, WAV, JSON, mcmeta, NBT, schem, txt); nothing in a pack runs, and
// its scripts load only as mods you switch on yourself. Packs stack in order (a later pack wins), can be switched
// on and off, are kept in IndexedDB and come back next session. In multiplayer the server lists the packs it wants
// (packs/index.json next to mods/) and serves them; the client fetches and adds the ones it lacks.
import { setTileOverrides, setBakedPack, bakedTiles, loadTexturePack, PACK_SOURCES } from '../textures.js';
import { TEX } from '../blocks.js';
import { decodePNG, toTile } from './png.js';
import { mcTileTargets, mcSoundTarget, coverage } from './mcmap.js';
import { LORE } from '../story.js';

export const PACK_FORMAT = 'emberwild-pack';
const DATA = /\.(png|ogg|wav|json|mcmeta|nbt|schem|txt|md)$/i;
const LICENCE_FILE = /(^|\/)(licen[cs]e|copying|credits|readme)(\.(txt|md))?$/i;
export function fnv(u8) { let h = 0x811c9dc5; for (let i = 0; i < u8.length; i++) { h ^= u8[i]; h = Math.imul(h, 16777619); } return (h >>> 0).toString(16); }
const dec = new TextDecoder();
const text = (u8) => dec.decode(u8).replace(/^﻿/, '');
const plain = (d) => (typeof d === 'string' ? d : Array.isArray(d) ? d.map(plain).join('') : d && typeof d === 'object' ? (d.text || '') + (d.extra ? plain(d.extra) : '') : '').replace(/§./g, '');

// files: Map(path -> Uint8Array) from a zip or a folder -> the pack's data (no side effects)
export function readPack(files, fallbackName = 'pack') {
  // a zip often wraps everything in one folder: find the root by its pack.mcmeta / pack.json
  let root = '';
  for (const p of files.keys()) { const m = /^(.*?)(pack\.mcmeta|pack\.json)$/.exec(p); if (m && (root === '' || m[1].length < root.length)) root = m[1]; }
  const F = new Map(); let scripts = 0;
  for (const [p, d] of files) {
    if (root && !p.startsWith(root)) continue;
    const q = p.slice(root.length);
    if (/\.m?js$/i.test(q) && /^mods\//.test(q)) { F.set(q, d); scripts++; continue; }
    if (DATA.test(q) || LICENCE_FILE.test(q)) F.set(q, d);
  }
  const pack = { name: fallbackName, author: '', licence: '', url: '', version: '', description: '', kind: 'emberwild', tiles: {}, sounds: {}, structures: [], lore: [], mods: [], stats: { tiles: 0, unmapped: [], sounds: 0, ignored: files.size - F.size } };
  const lic = [...F.keys()].find(p => LICENCE_FILE.test(p) && !p.includes('/'));
  if (F.has('pack.json')) {
    const j = JSON.parse(text(F.get('pack.json')));
    if (j.format && j.format !== PACK_FORMAT) throw new Error('pack.json: format ' + j.format);
    Object.assign(pack, { id: j.id, name: j.name || fallbackName, author: j.author || '', licence: j.licence || j.license || '', url: j.url || '', version: String(j.version ?? ''), description: j.description || '' });
  } else if (F.has('pack.mcmeta')) {
    pack.kind = 'resource';
    let j = {}; try { j = JSON.parse(text(F.get('pack.mcmeta'))); } catch {}
    pack.description = plain(j.pack?.description || ''); pack.format = j.pack?.pack_format;
    pack.author = j.pack?.author || ''; pack.licence = j.pack?.license || j.pack?.licence || '';
  } else throw new Error('not a pack: no pack.mcmeta or pack.json');
  if (!pack.licence && lic) pack.licence = text(F.get(lic)).split(/\r?\n/).map(s => s.trim()).find(Boolean)?.slice(0, 80) || '';
  pack.id = String(pack.id || pack.name).toLowerCase().replace(/[^\w.-]+/g, '_');
  const tile = (name, bytes) => { try { pack.tiles[name] = toTile(decodePNG(bytes)); pack.stats.tiles++; } catch (e) { pack.stats.unmapped.push(name + ' (' + e.message + ')'); } };
  for (const [p, d] of F) {
    let m;
    if (pack.kind === 'resource') {
      if ((m = /^assets\/minecraft\/textures\/(block|blocks|item|items)\/([\w-]+)\.png$/.exec(p))) {
        const kind = m[1].startsWith('block') ? 'block' : 'item', targets = mcTileTargets(kind, m[2]);
        if (!targets.length) { pack.stats.unmapped.push(m[2]); continue; }
        let img; try { img = toTile(decodePNG(d)); } catch (e) { pack.stats.unmapped.push(m[2] + ' (' + e.message + ')'); continue; }
        if (kind === 'block') img = tinted(m[2], img, F);
        for (const t of targets) { pack.tiles[t] = img; pack.stats.tiles++; }
      } else if ((m = /^assets\/minecraft\/sounds\/(.+\.ogg)$/i.exec(p))) {
        const s = mcSoundTarget(m[1]); if (s) { (pack.sounds[s] ||= []).push(d); pack.stats.sounds++; }
      }
    } else {
      if ((m = /^textures\/(?:.*\/)?([\w#-]+)\.png$/.exec(p))) tile(m[1], d);
      else if ((m = /^sounds\/(?:.*\/)?([a-z_]+?)(?:_\d+)?\.(ogg|wav)$/i.exec(p))) { (pack.sounds[m[1]] ||= []).push(d); pack.stats.sounds++; }
      else if ((m = /^structures\/(?:.*\/)?([^/]+)\.(json|nbt|schem)$/i.exec(p))) pack.structures.push({ name: m[1], file: p, bytes: d });
      else if (/^lore\/.*\.json$/i.test(p)) { try { const j = JSON.parse(text(d)); for (const e of [].concat(j)) if (e?.title && Array.isArray(e.text)) pack.lore.push({ title: String(e.title), text: e.text.map(String) }); } catch {} }
      else if (/^mods\/[^/]+\.m?js$/i.test(p)) pack.mods.push({ file: p, src: text(d) });
    }
  }
  if (pack.kind === 'resource' && scripts) pack.stats.ignored += scripts;
  pack.stats.coverage = coverage(new Set(Object.keys(pack.tiles)));   // how many of our block tiles got pack art
  return pack;
}

// classic grass, leaves and vines are grey in the pack and coloured by the biome at render time; ours are painted in
// colour (the engine's tint is relative to the painted colour), so they get the classic default tint here, and the
// grass side gets its overlay laid on
const GRASS = [145, 189, 89], FOLIAGE = [119, 171, 47];
const TINT = { grass_block_top: GRASS, short_grass: GRASS, grass: GRASS, tall_grass_top: GRASS, tall_grass_bottom: GRASS, fern: GRASS, large_fern_top: GRASS, large_fern_bottom: GRASS, sugar_cane: GRASS, vine: FOLIAGE, lily_pad: [32, 128, 48],
  oak_leaves: FOLIAGE, jungle_leaves: FOLIAGE, acacia_leaves: FOLIAGE, dark_oak_leaves: FOLIAGE, mangrove_leaves: [146, 199, 37], spruce_leaves: [97, 153, 97], birch_leaves: [128, 167, 85] };
function tinted(name, img, F) {
  const mul = (t, c) => { const o = new Uint8ClampedArray(t); for (let i = 0; i < 1024; i += 4) for (let k = 0; k < 3; k++) o[i + k] = t[i + k] * c[k] / 255; return o; };
  if (TINT[name]) return mul(img, TINT[name]);
  if (name === 'grass_block_side') {
    const ov = F.get('assets/minecraft/textures/block/grass_block_side_overlay.png'); if (!ov) return img;
    let o; try { o = mul(toTile(decodePNG(ov)), GRASS); } catch { return img; }
    const out = new Uint8ClampedArray(img);
    for (let i = 0; i < 1024; i += 4) if (o[i + 3] > 127) { out[i] = o[i]; out[i + 1] = o[i + 1]; out[i + 2] = o[i + 2]; out[i + 3] = 255; }
    return out;
  }
  return img;
}

// ---------- the host: a stack of packs, applied live ----------
export class PackHost {
  constructor(game) {
    this.g = game; this.packs = []; this.baked = true; this.applied = { sounds: {}, lore: [], structures: [] };
    try { this.baked = localStorage.getItem('ew-pack-baked') !== '0'; } catch {}
  }
  // add a pack from a zip / file list / folder files; returns the pack
  async add(files, name, { enabled = true, source = null, hash = null, persist = true } = {}) {
    const p = readPack(files, name);
    const old = this.packs.findIndex(x => x.id === p.id); if (old >= 0) this.packs.splice(old, 1);
    Object.assign(p, { enabled, source, hash, order: this.packs.length, added: Date.now() });
    p.files = files;
    this.packs.push(p);
    if (persist) await idbPut(p.id, { id: p.id, name, enabled, order: p.order, source, hash, files: [...files].filter(([q]) => DATA.test(q) || /\.m?js$/i.test(q) || LICENCE_FILE.test(q)) });
    await this.apply();
    return p;
  }
  async addZip(bytes, name, opts) {
    const { zipEntries } = await import('../mcimport/zip.js');
    const files = new Map();
    for (const e of await zipEntries(bytes)) if (!e.path.endsWith('/') && (DATA.test(e.path) || /\.m?js$/i.test(e.path) || LICENCE_FILE.test(e.path))) files.set(e.path, await e.read());
    return this.add(files, name.replace(/\.zip$/i, ''), { hash: fnv(bytes instanceof Uint8Array ? bytes : new Uint8Array(await bytes.arrayBuffer())), ...opts });
  }
  // File objects (a .zip, or every file of a folder with webkitRelativePath)
  async addFileList(list) {
    const zips = [...list].filter(f => /\.zip$/i.test(f.name)), loose = [...list].filter(f => !/\.zip$/i.test(f.name));
    const out = [];
    for (const z of zips) out.push(await this.addZip(new Uint8Array(await z.arrayBuffer()), z.name));
    if (loose.length) {
      const files = new Map(); let name = 'pack';
      for (const f of loose) { const p = f.webkitRelativePath || f.relPath || f.name; name = p.split('/')[0] || name; if (DATA.test(p) || /\.m?js$/i.test(p) || LICENCE_FILE.test(p)) files.set(p, new Uint8Array(await f.arrayBuffer())); }
      out.push(await this.add(files, name));
    }
    return out;
  }
  async remove(id) { const i = this.packs.findIndex(p => p.id === id); if (i >= 0) this.packs.splice(i, 1); await idbDel(id); this.renumber(); await this.apply(); }
  async setEnabled(id, on) { const p = this.packs.find(x => x.id === id); if (!p) return; p.enabled = on; await this.save(p); await this.apply(); }
  async move(id, d) { const i = this.packs.findIndex(p => p.id === id), j = i + d; if (i < 0 || j < 0 || j >= this.packs.length) return; [this.packs[i], this.packs[j]] = [this.packs[j], this.packs[i]]; this.renumber(); for (const p of this.packs) await this.save(p); await this.apply(); }
  async setBaked(on) { this.baked = on; try { localStorage.setItem('ew-pack-baked', on ? '1' : '0'); } catch {} await this.apply(); }
  renumber() { this.packs.forEach((p, i) => (p.order = i)); }
  async save(p) { const r = await idbGet(p.id).catch(() => null); if (r) await idbPut(p.id, { ...r, enabled: p.enabled, order: p.order }); }
  async restore() {
    const all = await idbAll().catch(() => []);
    for (const [, r] of all.sort((a, b) => (a[1].order ?? 0) - (b[1].order ?? 0))) {
      try { const p = readPack(new Map(r.files), r.name); Object.assign(p, { enabled: r.enabled !== false, source: r.source, hash: r.hash, order: this.packs.length, files: new Map(r.files) }); this.packs.push(p); }
      catch (e) { console.warn('pack', r.id, e); }
    }
    await this.apply();
  }
  // the merged result of every enabled pack, lowest first: tiles into the atlas, sounds into the bank, structures,
  // lore and mods into their registries
  merged() {
    const tiles = {}, sounds = {}, structures = [], lore = [], mods = [];
    for (const p of this.packs) if (p.enabled) { Object.assign(tiles, p.tiles); Object.assign(sounds, p.sounds); structures.push(...p.structures.map(s => ({ ...s, pack: p.id }))); lore.push(...p.lore); mods.push(...p.mods.map(m => ({ ...m, pack: p.id }))); }
    return { tiles, sounds, structures, lore, mods };
  }
  async apply() {
    const g = this.g, M = this.merged();
    await loadTexturePack().catch(() => {});
    setBakedPack(this.baked);
    setTileOverrides(M.tiles);
    try { if (g.atlasCanvas) g.rebuildAtlas?.(); } catch (e) { console.warn('packs atlas', e); }
    // lore tablets: removed and added again so switching a pack off takes its tablets away
    for (const e of this.applied.lore) { const i = LORE.indexOf(e); if (i >= 0) LORE.splice(i, 1); }
    this.applied.lore = M.lore.map(e => ({ ...e, pack: true })); LORE.push(...this.applied.lore);
    // structures: listed with the mods' structures (editor library, /structure name)
    const S = g.mods?.structures;
    if (S) {
      for (const k of this.applied.structures) delete S[k];
      this.applied.structures = [];
      for (const s of M.structures) {
        const key = s.name;
        let clip = null;
        const fn = (set, x, y, z) => { if (!clip) return; let i = 0; for (let dy = 0; dy < clip.h; dy++) for (let dz = 0; dz < clip.d; dz++) for (let dx = 0; dx < clip.w; dx++) { const v = clip.data[i++]; if (v > 0) set(x - clip.ox + dx, y - clip.oy + dy, z - clip.oz + dz, v); } };
        fn.mod = '▧ ' + s.pack; fn.clip = async () => (clip ||= await (await import('../editor/formats.js')).readStructureFile(s.file, s.bytes));
        fn.clip().catch(() => {});
        S[key] = fn; this.applied.structures.push(key);
      }
    }
    // scripts: offered on the Mods screen, switched off until you switch them on
    const mh = g.mods;
    if (mh?.local) for (const m of M.mods) {
      const key = 'local:' + m.pack + '/' + m.file.split('/').pop();
      if (!mh.local.has(key)) { if (!mh.optIn?.has(key)) mh.disabled.add(key); mh.local.set(key, { src: m.src }); }
    }
    this.applySounds(M.sounds);
    return M;
  }
  applySounds(sounds) {
    const A = this.g.audio, bank = A?.bank;
    if (!bank?.set) return;
    if (!A.ctx) { clearTimeout(this.sndT); this.sndT = setTimeout(() => this.applySounds(sounds), 3000); return; }
    for (const [n, was] of Object.entries(this.applied.sounds)) { if (was) bank.buf[n] = was; else delete bank.buf[n]; }
    this.applied.sounds = {};
    for (const [n, list] of Object.entries(sounds)) {
      this.applied.sounds[n] = bank.buf[n] || null;
      Promise.all(list.map(u => A.ctx.decodeAudioData(u.slice().buffer).catch(() => null))).then(b => { const ok = b.filter(Boolean); if (ok.length && n in this.applied.sounds) bank.set(n, ok); });
    }
  }
  // multiplayer: the packs the server lists (welcome.packs [{ id, name, file, hash }]); fetch and add the missing ones
  async ensureServer(list, httpBase) {
    const have = new Set(this.packs.map(p => p.hash).filter(Boolean)), got = [];
    for (const r of list || []) {
      if (have.has(r.hash)) { const p = this.packs.find(x => x.hash === r.hash); if (p && !p.enabled) await this.setEnabled(p.id, true); continue; }
      try {
        const res = await fetch(httpBase.replace(/\/$/, '') + '/packs/' + encodeURIComponent(r.file)); if (!res.ok) throw new Error(res.status);
        const bytes = new Uint8Array(await res.arrayBuffer());
        got.push((await this.addZip(bytes, r.name || r.file, { source: httpBase })).name);
      } catch (e) { this.g.ui?.toast?.(`▧ ${r.name || r.file}: ${e.message}`, 'err'); }
    }
    return got;
  }
  rows() {
    const src = Object.values(PACK_SOURCES)[0];
    return [{ id: '(baked)', name: src?.name || 'Pixel Perfection CE', author: src?.author || '', licence: src?.licence || 'CC-BY-SA-4.0', enabled: this.baked, baked: true, stats: { tiles: bakedTiles().length, sounds: 0 } }, ...this.packs];
  }
}

// ---------- the Packs screen and drag and drop ----------
export function packsScreen(game, back) {
  const H = game.packs, ui = game.ui, $ = (t, cls, txt) => { const e = document.createElement(t); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; };
  const btn = (glyph, tip, f) => { const b = $('button', 'btn small', glyph); b.title = tip; b.onclick = f; return b; };
  const box = $('div', 'panel menu wide ew-packs'), list = $('div', 'mod-list');
  const zip = $('input'); zip.type = 'file'; zip.accept = '.zip'; zip.multiple = true; zip.style.display = 'none';
  const dir = $('input'); dir.type = 'file'; dir.webkitdirectory = true; dir.style.display = 'none';
  const take = async (files) => { try { const ps = await H.addFileList(files); for (const p of ps) ui.toast(`▧ ${p.name} · ${p.stats.coverage?.pct ?? 0}% · ${p.stats.tiles} ▦ ${p.stats.sounds} ♪`); } catch (e) { ui.toast(e.message, 'err'); } draw(); };
  zip.onchange = () => take(zip.files); dir.onchange = () => take(dir.files);
  function draw() {
    list.innerHTML = '';
    const rows = H.rows();
    rows.forEach((p, i) => {
      const r = $('div', 'mod-row'), head = $('div', 'ew-lib-row');
      head.append($('b', '', p.name), $('span', 'dim', `${p.kind === 'resource' ? '◫' : p.baked ? '▣' : '▧'} ${p.stats.coverage ? p.stats.coverage.covered + '/' + p.stats.coverage.total + ' ' : ''}${p.stats.tiles}▦${p.stats.sounds ? ' ' + p.stats.sounds + '♪' : ''}${p.structures?.length ? ' ' + p.structures.length + '⌂' : ''}${p.mods?.length ? ' ' + p.mods.length + '⚙' : ''}`));
      if (!p.baked) head.append(btn('↑', 'lower priority', async () => { await H.move(p.id, -1); draw(); }), btn('↓', 'higher priority (wins)', async () => { await H.move(p.id, 1); draw(); }));
      head.append(btn(p.enabled ? '●' : '○', p.enabled ? 'switch off' : 'switch on', async () => { if (p.baked) await H.setBaked(!p.enabled); else await H.setEnabled(p.id, !p.enabled); draw(); }));
      if (!p.baked) head.append(btn('✕', 'remove', async () => { await H.remove(p.id); draw(); }));
      r.append(head, $('div', 'dim', [p.author && '✎ ' + p.author, p.licence && '© ' + p.licence, p.description].filter(Boolean).join(' · ') || '·'));
      if (p.stats.unmapped?.length) { const u = $('div', 'dim', `· ${p.stats.unmapped.length} unmapped`); u.title = p.stats.unmapped.slice(0, 60).join(', '); r.append(u); }
      list.appendChild(r);
    });
  }
  const tools = $('div', 'ew-row');
  tools.append(btn('⤒', 'add a pack (.zip)', () => zip.click()), btn('⌸', 'add a pack folder', () => dir.click()), btn('✕', 'back', () => (back ? back() : ui.close())), zip, dir);
  box.append($('div', 'label center', '▧'), list, $('div', 'dim', '⇣ .zip / folder'), tools);
  ui.show(box, { dark: true, back: back || undefined });
  draw();
}
// drop a .zip or a folder anywhere on the game: a pack (a zip holding a .js but no pack.mcmeta / pack.json goes to the Mods screen)
export function installDrop(game) {
  if (typeof addEventListener !== 'function') return;
  addEventListener('dragover', (e) => { if (e.dataTransfer?.types?.includes('Files')) e.preventDefault(); });
  addEventListener('drop', async (e) => {
    if (!e.dataTransfer?.files?.length) return;
    e.preventDefault();
    const items = [...(e.dataTransfer.items || [])].map(i => i.webkitGetAsEntry?.()).filter(Boolean), files = [];
    const walk = async (en, pre = '') => {
      if (en.isFile) { const f = await new Promise((ok, bad) => en.file(ok, bad)); f.relPath = pre + en.name; files.push(f); }
      else if (en.isDirectory) { const r = en.createReader(); let batch; do { batch = await new Promise((ok, bad) => r.readEntries(ok, bad)); for (const c of batch) await walk(c, pre + en.name + '/'); } while (batch.length); }
    };
    if (items.length) for (const en of items) await walk(en); else files.push(...e.dataTransfer.files);
    const mods = files.filter(f => /\.m?js$/i.test(f.name) && !f.relPath?.includes('/'));
    try {
      if (mods.length) await game.mods?.addFiles?.(mods);
      const rest = files.filter(f => !mods.includes(f));
      if (rest.length) { const ps = await game.packs.addFileList(rest); for (const p of ps) game.ui.toast(`▧ ${p.name} · ${p.stats.coverage?.pct ?? 0}% · ${p.stats.tiles} ▦ ${p.stats.sounds} ♪`); }
    } catch (err) { game.ui.toast(err.message, 'err'); }
  });
}

// ---------- IndexedDB ----------
let dbp = null;
function db() {
  if (!globalThis.indexedDB) return Promise.reject(new Error('no IndexedDB'));
  return (dbp ||= new Promise((ok, bad) => { const r = indexedDB.open('ew-packs', 1); r.onupgradeneeded = () => r.result.createObjectStore('p'); r.onsuccess = () => ok(r.result); r.onerror = () => bad(r.error); }));
}
const tx = (mode, f) => db().then(d => new Promise((ok, bad) => { const t = d.transaction('p', mode), r = f(t.objectStore('p')); t.oncomplete = () => ok(r?.result); t.onerror = () => bad(t.error); }));
const idbPut = (k, v) => tx('readwrite', s => s.put(v, k)).catch(() => {});
const idbDel = (k) => tx('readwrite', s => s.delete(k)).catch(() => {});
const idbGet = (k) => tx('readonly', s => s.get(k));
async function idbAll() { const d = await db(); return new Promise((ok, bad) => { const out = [], c = d.transaction('p').objectStore('p').openCursor(); c.onsuccess = () => { const cur = c.result; if (cur) { out.push([cur.key, cur.value]); cur.continue(); } else ok(out); }; c.onerror = () => bad(c.error); }); }
