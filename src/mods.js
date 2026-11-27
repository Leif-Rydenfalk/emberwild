// Mod host: the stable modding API (API_VERSION), load order, isolation and hot reload. Docs: docs/MODDING.md.
//
// Mods are ES modules. They come from mods/index.json (served by the game server, the dev server and read from
// disk by the multiplayer server) and from local files, folders or zips added on the Mods screen. A mod either
//   export const meta = { id, version, api: 1, deps: { other: '>=1.0' }, name, description };
//   export default function (api) { ... return () => { /* cleanup */ } }
//   export function worldgen(w) { ... }            // optional: runs in every chunk worker (src/modgen.js)
// or calls Emberwild.mod(meta, init, worldgen) at its top level.
//
// Every callback a mod hands the game is wrapped: an error is caught, counted and shown on the Mods screen, never
// thrown into the game; a mod that keeps failing (FAULT_LIMIT errors) is switched off. A changed file is unloaded
// (its blocks stay registered under the same ids, everything else it added is removed) and loaded again, and the
// mods that depend on it are reloaded after it. Polls every 2 s on the dev page (?dev, npm run dev); published
// builds load their frozen copy of mods/ once at boot.
import { BLOCKS, ITEMS, BY_NAME, registerBlock, registerItem, TEX } from './blocks.js';
import { addPainter } from './textures.js';
import { RECIPES, SMELT, FUEL, shaped, shapeless } from './recipes.js';
import { MOBS } from './entities.js';
import { SYSTEMS, BE_TYPES, BE_TICK, UI_SCREENS, AI, VEHICLE_TYPES, HOOKS, system as addSystem } from './registry.js';
import { SPAWNS, addSpawn } from './spawns.js';
import { loadModgen, unloadModgen } from './modgen.js';
import * as EditorOps from './editor/ops.js';
import * as THREE from '../vendor/three.module.js';
import { quadruped } from './entities.js';
import { biped } from './mobs/hostile.js';

export const API_VERSION = '1.0.0';
export const API_MAJOR = 1;
export const MOD_BLOCKS = [31800, 32299];   // mod block ids (hashed by name, probed; the same mods give the same ids everywhere)
export const MOD_ITEMS = [5000, 5999];      // mod item ids
export const FAULT_LIMIT = 25;
const EVENTS = ['tick', 'place', 'break', 'use', 'chat'];   // dispatched by main.js through host.hooks
const LS = (() => { try { return globalThis.localStorage || null; } catch { return null; } })();

export function hash(s) { let h = 0; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0; return h; }
// semver-ish: '*', '1.2.3', '>=1.2', '>1', '<=2', '<2', '^1.2' (same major), '~1.2' (same minor); space = and
export function satisfies(v, range) {
  if (!range || range === '*') return true;
  const p = (s) => String(s).replace(/^v/, '').split('.').map(n => parseInt(n, 10) || 0).concat([0, 0, 0]).slice(0, 3);
  const cmp = (a, b) => { for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] < b[i] ? -1 : 1; return 0; };
  const x = p(v);
  return String(range).trim().split(/\s+/).every(r => {
    const m = /^(>=|<=|>|<|\^|~|=)?(.+)$/.exec(r); if (!m) return false;
    const y = p(m[2]), c = cmp(x, y);
    switch (m[1]) {
      case '>=': return c >= 0; case '<=': return c <= 0; case '>': return c > 0; case '<': return c < 0;
      case '^': return c >= 0 && x[0] === y[0];
      case '~': return c >= 0 && x[0] === y[0] && x[1] === y[1];
      default: return c === 0 || (m[2].split('.').length < 3 && x.slice(0, m[2].split('.').length).join('.') === m[2]);
    }
  });
}
const depList = (meta) => !meta.deps ? [] : Array.isArray(meta.deps) ? meta.deps.map(d => [d, '*']) : Object.entries(meta.deps);
const idOfFile = (f) => String(f).replace(/^local:/, '').replace(/\.(m?js)$/, '').split('/').filter(Boolean).pop() || f;
// what crosses to the workers: no functions
function clonable(o) {
  if (typeof o === 'function') return undefined;
  if (Array.isArray(o)) return o.map(clonable);
  if (o && typeof o === 'object') { const r = {}; for (const k in o) { const v = clonable(o[k]); if (v !== undefined) r[k] = v; } return r; }
  return o;
}

// browser sources: the served mods/ folder
export const fetchSource = {
  async index() { const r = await fetch('mods/index.json', { cache: 'no-cache' }); if (!r.ok) throw new Error(r.status + ' mods/index.json'); return r.json(); },   // never eval a non-2xx body
  async read(f) { const r = await fetch('mods/' + f, { cache: 'no-cache' }); if (!r.ok) throw new Error(r.status + ' ' + f); return r.text(); },
  async asset(base, p) { const r = await fetch('mods/' + base + p, { cache: 'no-cache' }); if (!r.ok) throw new Error(r.status + ' ' + p); return new Uint8Array(await r.arrayBuffer()); },
};
export const blobImporter = (src, f) => {
  const url = URL.createObjectURL(new Blob([src + `\n//# sourceURL=mods/${f}`], { type: 'text/javascript' }));
  return import(url).finally(() => URL.revokeObjectURL(url));
};
export const dataImporter = (src) => import('data:text/javascript;charset=utf-8,' + encodeURIComponent(src));

export class ModHost {
  // opts: { source: { index(), read(f), asset?(base, path) }, importer(src, file), headless, persist }
  constructor(game, opts = {}) {
    this.game = game;
    this.source = opts.source || fetchSource;
    this.importer = opts.importer || (typeof Blob === 'function' && typeof URL?.createObjectURL === 'function' ? blobImporter : dataImporter);
    this.headless = opts.headless ?? !!game?.headless;
    this.loaded = new Map(); this.errors = new Map(); this.hashes = new Map(); this.disposers = new Map();
    this.descs = new Map();            // file -> evaluated module { meta, init, worldgen, src, origin }
    this.hooks = new Proxy({ tick: [], place: [], break: [], use: [], chat: [], worldgen: [] }, { get: (t, k) => (typeof k === 'string' && !(k in t) ? (t[k] = []) : t[k]) });
    this.commands = {}; this.structures = {}; this.sounds = {}; this.provided = new Map();
    this.blockIds = {};                // stable ids by name across reloads (this session)
    this.local = new Map();            // 'local:<name>' -> { src, files?: Map(path -> Uint8Array), handle? }
    this.disabled = new Set(readJSON('ew-mods-off', [])); this.optIn = new Set(opts.enable || readJSON('ew-mods-on', [])); this.offByDefault = new Set();
    this.tripped = new Set();          // switched off this session after too many errors
    this.forwarded = new Set();        // game event names forwarded into this.hooks
    this.timer = null; this.queue = Promise.resolve(); this._capture = null;
    this.log = opts.log || ((m) => { try { game?.ui?.chat?.(m, 'sys'); } catch {} });
    const root = globalThis.Emberwild = globalThis.Emberwild || {};
    Object.assign(root, { version: API_VERSION, host: this, mod: (meta, init, worldgen) => this.define(meta, init, worldgen) });
  }
  start() {
    this.restoreLocal().finally(() => this.poll());
    // hot reload only on the dev page (?dev, or npm run dev: version meta 'dev'); a published build loads its frozen mods/ once
    const dev = typeof location !== 'undefined' && (/[?&]dev\b/.test(location.search) || globalThis.document?.querySelector?.('meta[name=ew-version]')?.content === 'dev');
    if (dev) this.timer = setInterval(() => this.poll(), 2000);
  }
  stop() { clearInterval(this.timer); for (const f of [...this.loaded.keys()].reverse()) this.unload(f); }
  // Emberwild.mod(meta, init, worldgen): while a file is being imported it describes that file; later calls
  // (the console, a script tag) load an inline mod
  define(meta, init, worldgen) {
    if (this._capture) { this._capture.push({ meta, init, worldgen }); return; }
    const f = 'inline:' + (meta?.id || 'mod' + this.loaded.size);
    this.descs.set(f, { file: f, meta: normMeta(meta, f), init, worldgen, src: null, origin: 'inline' });
    return this.enqueue(() => this.initMany([f]));
  }
  enqueue(fn) { const p = this.queue.then(fn, fn); this.queue = p.catch(() => {}); return p; }
  get api() { return (this._consoleApi ||= this.api0('console', [], { file: 'console', id: 'console', blocks: 0, recipes: 0, items: 0, faults: 0 })); }

  // ---------- sources ----------
  async list() {
    let list;
    try { list = await this.source.index(); } catch (e) {
      // no usable index this time (non-2xx, bad JSON): keep the mods already running instead of unloading them all
      if (!this._indexWarned) { this._indexWarned = true; console.warn('[mods] index unavailable, keeping loaded mods:', e?.message || e); }
      return this._lastList || [...this.local.keys()];
    }
    this._indexWarned = false;
    if (!list || typeof list !== 'object') list = { mods: [] };
    const files = [];
    this.offByDefault = new Set();
    // "mods" stays a plain list of file names forever (published loaders read it); new-format entries
    // ({ file, enabled }) live under "entries"
    const entries = [...(list.mods || (Array.isArray(list) ? list : [])), ...(list.entries || [])];
    for (const e of entries) {
      const f = typeof e === 'string' ? e : e?.file; if (!f || typeof f !== 'string' || files.includes(f)) continue;
      if (typeof e === 'object' && e.enabled === false) this.offByDefault.add(f);   // listed but off until switched on (Mods screen)
      files.push(f);
    }
    for (const f of list.disabled || []) { const i = files.indexOf(f); if (i >= 0) files.splice(i, 1); }
    return (this._lastList = files.concat([...this.local.keys()]));
  }
  async read(f) {
    const l = this.local.get(f);
    if (l) { if (l.handle) l.src = await readHandle(l.handle, l.entry || 'mod.js').catch(() => l.src); return l.src; }
    return this.source.read(f);
  }
  poll(force) { return this.enqueue(() => this.poll0(force)); }
  async poll0(force) {
    const all = await this.list(), files = all.filter(f => !this.isOff(f));
    for (const f of [...this.loaded.keys()]) if (!files.includes(f) && !f.startsWith('inline:')) { this.unload(f); this.descs.delete(f); this.hashes.delete(f); }
    const changed = [];
    for (const f of files) {
      try {
        const src = await this.read(f), h = hash(src);
        if (!force && this.hashes.get(f) === h && (this.loaded.has(f) || this.errors.has(f))) continue;
        this.hashes.set(f, h);
        const d = await this.evaluate(f, src);
        if (this.disabled.has(d.meta.id)) continue;
        this.descs.set(f, d); changed.push(f);
      } catch (e) { this.fail(f, e); }
    }
    if (changed.length) await this.initMany(changed);
    return changed;
  }
  async evaluate(f, src) {
    const cap = [];
    this._capture = cap;
    let mod;
    try { mod = await this.importer(src, f); } finally { this._capture = null; }
    const c = cap[0] || {};
    const meta = normMeta(Object.assign({ version: mod.version != null ? String(mod.version) : undefined }, mod.meta || {}, c.meta || {}), f);
    return { file: f, src, origin: f.startsWith('local:') ? 'local' : 'server', meta, init: c.init || mod.default || mod.register, worldgen: c.worldgen || mod.worldgen || meta.worldgen || null };
  }

  // ---------- load order ----------
  // init these files (and reload what depends on them), dependencies first
  async initMany(files) {
    const want = new Set(files);
    for (let grew = true; grew;) {   // dependents of a reloaded mod reload after it
      grew = false;
      for (const [f, info] of this.loaded) if (!want.has(f) && depList(info.meta).some(([id]) => [...want].some(w => this.descs.get(w)?.meta.id === id))) { want.add(f); grew = true; }
    }
    const order = this.order([...want]);
    for (const f of [...order].reverse()) if (this.loaded.has(f)) this.unload(f);
    for (const f of order) await this.init(f);
  }
  order(files) {
    const byId = new Map(files.map(f => [this.descs.get(f)?.meta.id, f])), out = [], seen = new Set(), stack = new Set();
    const visit = (f) => {
      if (seen.has(f)) return; if (stack.has(f)) throw new Error('dependency cycle at ' + f);
      stack.add(f);
      const d = this.descs.get(f);
      for (const [id] of depList(d?.meta || {})) { const g = byId.get(id); if (g) visit(g); }
      for (const id of [].concat(d?.meta.after || [])) { const g = byId.get(id); if (g) visit(g); }
      stack.delete(f); seen.add(f); out.push(f);
    };
    for (const f of files) try { visit(f); } catch (e) { this.fail(f, e); }
    return out;
  }
  byId(id) { for (const [f, i] of this.loaded) if (i.meta.id === id) return { file: f, info: i }; return null; }
  async init(f) {
    const d = this.descs.get(f); if (!d) return;
    const meta = d.meta, wasLoaded = !!this.loadedOnce?.has(f);
    // the API this mod was written for, and its dependencies
    try {
      if ((parseInt(meta.api, 10) || 1) > API_MAJOR) throw new Error(`needs modding API ${meta.api}, the game has ${API_VERSION}`);
      for (const [id, range] of depList(meta)) {
        if (id === 'emberwild') { if (!satisfies(API_VERSION, range)) throw new Error(`needs Emberwild API ${range}`); continue; }
        const dep = this.byId(id);
        if (!dep) throw new Error(`needs mod ${id}${range !== '*' ? ' ' + range : ''}`);
        if (!satisfies(dep.info.version, range)) throw new Error(`needs ${id} ${range}, found ${dep.info.version}`);
      }
      if (typeof d.init !== 'function' && !d.worldgen) throw new Error('no default export, register() or Emberwild.mod(meta, init)');
    } catch (e) { this.fail(f, e); return; }
    const disp = []; this.disposers.set(f, disp);
    const info = { file: f, id: meta.id, version: meta.version, meta, origin: d.origin, at: Date.now(), blocks: 0, items: 0, recipes: 0, faults: 0, textures: 0, worldgen: !!d.worldgen };
    try {
      const api = this.api0(f, disp, info);
      const ret = typeof d.init === 'function' ? await d.init(api) : undefined;
      if (typeof ret === 'function') disp.push(ret);
      if (d.worldgen && d.src) this.sendWorldgen(f, d.src, disp);
      this.loaded.set(f, info); this.errors.delete(f);
      (this.loadedOnce ||= new Set()).add(f);
      if (!this.headless && (info.blocks || info.textures)) { try { this.game.rebuildAtlas?.(); this.game.world?.remeshAll?.(); } catch (e) { console.warn(e); } }
      else if (!this.headless && info.items) this.game.rebuildAtlasSoon?.();
      this.log(`[mods] ${wasLoaded ? 'reloaded' : 'loaded'} ${meta.id} ${meta.version}`);
    } catch (e) {
      for (const fn of disp.reverse()) try { fn(); } catch {}
      this.disposers.delete(f);
      this.fail(f, e);
    }
  }
  sendWorldgen(f, src, disp) {
    const g = this.game;
    if (this.headless) { loadModgen(f, src, () => g.gen, this.importer).catch(e => this.fail(f, e)); disp.push(() => unloadModgen(f)); return; }
    const w = g.world?.worker; if (!w) return;
    w.postMessage({ t: 'modgen', key: f, src }); disp.push(() => w.postMessage({ t: 'modgen', key: f, src: null }));
    // the main thread keeps a copy too (not applied here): devtools list its features and find its structures
    loadModgen(f, src, () => g.gen, this.importer).catch(() => {}); disp.push(() => unloadModgen(f));
  }
  unload(f) {
    const d = this.disposers.get(f);
    if (d) for (const fn of [...d].reverse()) try { fn(); } catch (e) { console.warn(e); }
    this.disposers.delete(f); this.loaded.delete(f);
  }
  fail(f, e) {
    const msg = e?.message || String(e);
    console.error('[mods]', f, e);
    this.errors.set(f, msg);
    try { this.game?.ui?.toast?.(`Mod ${idOfFile(f)}: ${msg}`, 'err'); } catch {}
  }
  // an error inside a mod callback: counted, shown, never thrown into the game
  fault(info, e, where) {
    info.faults++; info.lastError = `${where}: ${e?.message || e}`;
    this.errors.set(info.file, info.lastError);
    if (info.faults <= 3) console.error(`[mod ${info.id}] ${where}`, e);   // the first few in full; all are counted
    const now = Date.now();
    if (!this.headless && now - (info.toastAt || 0) > 5000) { info.toastAt = now; try { this.game.ui?.toast?.(`Mod ${info.id}: ${info.lastError}`, 'err'); } catch {} }
    if (info.faults >= FAULT_LIMIT && !info.dead) {
      info.dead = true; this.tripped.add(info.file);
      setTimeout(() => { this.unload(info.file); this.log(`[mods] ${info.id} switched off after ${info.faults} errors`); }, 0);
    }
  }
  guard(info, fn, where) {
    if (typeof fn !== 'function') return fn;
    const host = this;
    const g = function (...a) { if (info.dead) return undefined; try { return fn.apply(this, a); } catch (e) { host.fault(info, e, where); return undefined; } };
    g.__mod = info.id;
    return g;
  }
  isOff(f) { return this.disabled.has(f) || this.tripped.has(f) || (this.offByDefault?.has(f) && !this.optIn.has(f)); }
  setEnabled(key, on) {
    if (on) { this.disabled.delete(key); this.tripped.delete(key); this.optIn.add(key); } else { this.disabled.add(key); this.optIn.delete(key); if (this.loaded.has(key)) this.unload(key); }
    writeJSON('ew-mods-off', [...this.disabled]); writeJSON('ew-mods-on', [...this.optIn]);
    return this.poll(true);
  }
  // what the server and the client compare in multiplayer
  manifest() { return [...this.loaded.values()].filter(i => i.origin !== 'local').map(i => ({ id: i.id, version: i.version, hash: this.hashes.get(i.file) ?? 0 })); }
  compare(remote = []) {
    const mine = new Map(this.manifest().map(m => [m.id, m])), out = [];
    for (const r of remote) { const m = mine.get(r.id); if (!m) out.push(`server has ${r.id} ${r.version}`); else if (m.hash !== r.hash) out.push(`${r.id}: server ${r.version}, here ${m.version}${m.version === r.version ? ' (edited)' : ''}`); mine.delete(r.id); }
    for (const m of mine.values()) out.push(`only here: ${m.id}`);
    return out;
  }

  // ---------- local mods (Mods screen) ----------
  async addLocal(name, src, extra = {}) {
    const key = 'local:' + name;
    this.local.set(key, { src, ...extra });
    if (!extra.handle) await idbPut(key, { src, files: extra.files ? [...extra.files] : null, entry: extra.entry });
    await this.poll();
    return key;
  }
  async removeLocal(key) { this.local.delete(key); await idbDel(key); this.unload(key); this.descs.delete(key); this.hashes.delete(key); this.errors.delete(key); }
  async restoreLocal() {
    const all = await idbAll().catch(() => []);
    for (const [k, v] of all) if (!this.local.has(k)) this.local.set(k, { src: v.src, files: v.files ? new Map(v.files) : null, entry: v.entry });
  }
  // a .js file, a .zip (mod.json or the first .js at its root is the entry; PNGs are assets) or a folder
  async addFiles(fileList) {
    const out = [];
    for (const file of fileList) {
      if (/\.zip$/i.test(file.name)) {
        const { zipEntries } = await import('./mcimport/zip.js');
        const ents = await zipEntries(file), files = new Map();
        for (const e of ents) if (!e.path.endsWith('/')) files.set(e.path.replace(/^[^/]+\/(?=.*\/|mod\.js$|.*\.js$)/, ''), await e.read());
        const entry = pickEntry(files);
        if (!entry) { this.fail(file.name, new Error('no .js in the zip')); continue; }
        out.push(await this.addLocal(file.name.replace(/\.zip$/i, ''), new TextDecoder().decode(files.get(entry)), { files, entry }));
      } else if (/\.m?js$/i.test(file.name)) out.push(await this.addLocal(file.name, await file.text()));
    }
    return out;
  }
  // a folder picked with the File System Access API: watched for hot reload with the rest
  async addFolder(handle) {
    const files = new Map();
    for await (const [n, h] of handle.entries()) if (h.kind === 'file' && /\.m?js$|mod\.json$/i.test(n)) files.set(n, new Uint8Array(await (await h.getFile()).arrayBuffer()));
    const entry = pickEntry(files); if (!entry) throw new Error('no .js in that folder');
    return this.addLocal(handle.name, new TextDecoder().decode(files.get(entry)), { handle, entry, files });
  }

  // ---------- the API a mod gets ----------
  api0(f, disp, info) {
    const g = this.game, host = this, meta = info.meta || { id: info.id };
    const G = (fn, where) => host.guard(info, fn, where);
    const undo = (fn) => disp.push(fn);
    const on = (ev, fn) => {
      const list = host.hooks[ev], w = G(fn, 'on ' + ev);
      if (!EVENTS.includes(ev) && !host.forwarded.has(ev) && g.events?.on) { host.forwarded.add(ev); g.events.on(ev, (...a) => { for (const h of host.hooks[ev]) h(...a); }); }
      list.push(w); undo(() => { const i = list.indexOf(w); if (i >= 0) list.splice(i, 1); });
      return () => { const i = list.indexOf(w); if (i >= 0) list.splice(i, 1); };
    };
    const assetBase = f.includes('/') ? f.slice(0, f.lastIndexOf('/') + 1) : '';
    const asset = async (p) => {
      const l = host.local.get(f);
      if (l?.files?.has(p)) return l.files.get(p);
      if (l?.handle) return readHandleBytes(l.handle, p);
      if (!host.source.asset) throw new Error('no assets here');
      return host.source.asset(assetBase, p);
    };
    const texNames = (name, t) => {
      const out = {};
      const one = (tn, v) => {
        if (typeof v === 'string') return v;
        if (typeof v === 'function') { addPainter(tn, wrapPainter(G(v, 'texture ' + tn))); info.textures++; return tn; }
        if (v && v.data && v.width) { addPainter(tn, imagePainter(v)); info.textures++; return tn; }
        return null;
      };
      if (typeof t === 'function' || typeof t === 'string' || (t && t.data)) { out.t = one(name, t); return out; }
      if (t && typeof t === 'object') for (const k of ['top', 'side', 'bottom', 'front']) if (t[k]) out[k] = one(name + '_' + k, t[k]);
      return out;
    };
    const api = {
      version: API_VERSION, meta, id: meta.id,
      THREE: g.THREE, game: g, B: BY_NAME, BLOCKS, ITEMS,
      idOf: (name) => BY_NAME[name],
      // ---- content ----
      block(o) {
        const name = o.name; if (!name) throw new Error('block needs a name');
        const id = host.allocate(name, MOD_BLOCKS, o.override);
        const tn = texNames(name, o.texture);
        const opts = Object.assign({ orient: false }, o, { tex: tn.t || (Object.keys(tn).length ? tn : o.tex || 'stone'), mod: meta.id });
        for (const k of ['texture', 'name', 'onUse', 'onBreak', 'onPlace', 'override']) delete opts[k];
        registerBlock(id, name, opts);
        BLOCKS[id].onUse = G(o.onUse, name + '.onUse'); BLOCKS[id].onBreak = G(o.onBreak, name + '.onBreak'); BLOCKS[id].onPlace = G(o.onPlace, name + '.onPlace');
        const wire = clonable(opts);
        g.world?.worker?.postMessage?.({ t: 'register', def: { id, name, opts: wire }, texNames: [...TEX.names] });
        g.modBlocks?.set(id, { id, name, opts: wire });
        info.blocks++;
        return id;
      },
      item(o) {
        const name = o.name; if (!name) throw new Error('item needs a name');
        const id = host.allocate(name, MOD_ITEMS, o.override);
        if (typeof o.texture === 'function') { addPainter('item_' + name, wrapPainter(G(o.texture, 'texture ' + name))); info.textures++; }
        else if (o.texture?.data) { addPainter('item_' + name, imagePainter(o.texture)); info.textures++; }
        const opts = Object.assign({}, o, { mod: meta.id }); delete opts.texture; delete opts.onUse; delete opts.override;
        if (typeof o.texture === 'string') opts.icon = o.texture;
        registerItem(id, name, opts);
        ITEMS[id].onUse = G(o.onUse, name + '.onUse');
        info.items++;
        return id;
      },
      texture(name, painter) { addPainter(name, typeof painter === 'function' ? wrapPainter(G(painter, 'texture ' + name)) : imagePainter(painter)); info.textures++; return name; },
      // a PNG from the mod's folder / zip (or any URL) as { width, height, data } for texture:
      async image(p) {
        if (host.headless || typeof createImageBitmap !== 'function') return { width: 16, height: 16, data: new Uint8ClampedArray(1024).fill(160) };
        const bytes = /^(https?:|data:|blob:)/.test(p) ? new Uint8Array(await (await fetch(p)).arrayBuffer()) : await asset(p);
        const bmp = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
        const c = typeof OffscreenCanvas === 'function' ? new OffscreenCanvas(bmp.width, bmp.height) : Object.assign(document.createElement('canvas'), { width: bmp.width, height: bmp.height });
        const x = c.getContext('2d'); x.drawImage(bmp, 0, 0);
        return x.getImageData(0, 0, bmp.width, bmp.height);
      },
      asset,
      // ---- recipes ----
      shaped(pattern, key, out, n = 1) { shaped(pattern, key, out, n, f); info.recipes++; undo(() => removeRecipes(f)); },
      shapeless(ins, out, n = 1) { shapeless(ins, out, n, f); info.recipes++; undo(() => removeRecipes(f)); },
      smelt(input, output) { const was = SMELT[input]; SMELT[input] = output; undo(() => { if (was === undefined) delete SMELT[input]; else SMELT[input] = was; }); },
      fuel(id, items) { const was = FUEL[id]; FUEL[id] = items; undo(() => { if (was === undefined) delete FUEL[id]; else FUEL[id] = was; }); },
      get recipe() { return { shaped: api.shaped, shapeless: api.shapeless, smelt: api.smelt, fuel: api.fuel }; },
      // ---- mobs and AI ----
      // def: the MOBS shape (src/entities.js): display, w, h, health, speed, ai, dims, drops, xp, model() -> THREE.Object3D;
      // ai may be a function (entities, e, ctx); spawn: { dim: 'overworld', cat: 'creature', w, n: [1, 3], biomes }
      mob(name, def) {
        const d = { display: name, w: 0.8, h: 1.6, health: 10, speed: 0.06, ai: 'passive', dims: [0], drops: [], xp: 1, ...def };
        if (typeof d.ai === 'function') { const k = meta.id + ':' + name; AI[k] = G(d.ai, name + '.ai'); d.ai = k; undo(() => delete AI[k]); }
        if (typeof d.model === 'function') d.model = G(d.model, name + '.model');
        const was = MOBS[name]; MOBS[name] = d; undo(() => { if (was) MOBS[name] = was; else delete MOBS[name]; });
        for (const sp of [].concat(def.spawn || [])) api.spawnRule(sp.dim || 'overworld', sp.cat || 'creature', { type: name, w: 10, n: [1, 2], ...sp });
        return name;
      },
      ai(name, fn) { AI[name] = G(fn, 'ai ' + name); undo(() => delete AI[name]); return name; },
      spawnRule(dim, cat, entry) { const e = addSpawn(dim, cat, { ...entry }); undo(() => { const a = SPAWNS[dim]?.[cat]; const i = a ? a.indexOf(e) : -1; if (i >= 0) a.splice(i, 1); }); return e; },
      spawn(type, x, y, z) { return g.entities?.spawn(type, x, y, z); },
      models: MODELS,
      // ---- systems and engine hooks (src/registry.js) ----
      system(def) {
        const s = { ...def, name: meta.id + ':' + (def.name || 'system'), mod: meta.id };
        for (const k of Object.keys(s)) if (typeof s[k] === 'function') s[k] = G(s[k], s.name + '.' + k);
        addSystem(s); undo(() => { const i = SYSTEMS.indexOf(s); if (i >= 0) SYSTEMS.splice(i, 1); });
        return s;
      },
      blockEntity(type, { create, tick } = {}) {
        if (create) { BE_TYPES[type] = G(create, type + '.create'); undo(() => delete BE_TYPES[type]); }
        if (tick) { BE_TICK[type] = G(tick, type + '.tick'); undo(() => delete BE_TICK[type]); }
      },
      screen(name, fn) { UI_SCREENS[name] = G(fn, 'screen ' + name); undo(() => delete UI_SCREENS[name]); },
      hook(name, fn) {
        const list = HOOKS[name]; if (!list) throw new Error(`no hook ${name} (hooks: ${Object.keys(HOOKS).join(', ')})`);
        const w = G(fn, 'hook ' + name); list.push(w); undo(() => { const i = list.indexOf(w); if (i >= 0) list.splice(i, 1); });
      },
      vehicle(kind, def) { VEHICLE_TYPES[kind] = def; undo(() => delete VEHICLE_TYPES[kind]); },
      on,
      emit: (ev, ...a) => { for (const h of host.hooks[ev]) h(...a); },
      command(name, fn, help = '', { cheat = false } = {}) { host.commands[name] = { fn: G(fn, '/' + name), help, mod: meta.id, cheat /* needs Allow Cheats (src/cheats.js) */ }; undo(() => { if (host.commands[name]?.mod === meta.id) delete host.commands[name]; }); },
      // a structure: a builder fn(set, x, y, z, game), or a saved structure (src/editor/formats.js JSON, or a clip)
      structure(name, fn) {
        const s = typeof fn === 'function' ? G(fn, 'structure ' + name) : structureFn(fn);
        host.structures[name] = s; s.mod = meta.id;
        undo(() => { if (host.structures[name] === s) delete host.structures[name]; });
      },
      // ---- sound ----
      // sound(name, { wave: 'square', freq: 440, to: 220, dur: 0.2, vol: 0.3 }) registers; play(name) plays it or a built-in
      sound(name, def) { if (def === undefined) return api.play(name); host.sounds[name] = def; undo(() => delete host.sounds[name]); },
      play(name, pos) { const d = host.sounds[name]; if (d) return synth(g.audio, d); try { g.audio?.play?.(name, pos); } catch {} },
      // ---- world, player, feedback ----
      get: (x, y, z) => g.world.get(x, y, z),
      set: (x, y, z, b) => g.world.set(x, y, z, b),
      setMany: (list) => g.world.setMany(list),
      get player() { return g.player; },
      give: (id, n = 1) => g.player?.give(id, n),
      toast: (m) => g.ui?.toast?.(m, 'mod'),
      chat: (m) => g.ui?.chat?.(m),
      get particles() { return g.particles; },
      ui: {
        show: (el, opts) => g.ui?.show?.(el, opts), close: () => g.ui?.close?.(),
        panel(title) { const el = document.createElement('div'); el.className = 'panel menu'; if (title) { const t = document.createElement('div'); t.className = 'label center'; t.textContent = title; el.appendChild(t); } return el; },
        button(label, fn) { const b = document.createElement('button'); b.className = 'btn'; b.textContent = label; b.onclick = G(fn, 'button'); return b; },
      },
      editor: { ops: EditorOps, get session() { return g.editor || null; } },
      store: modStore(meta.id),
      provide(obj) { host.provided.set(meta.id, obj); undo(() => host.provided.delete(meta.id)); },
      require(id) { if (!host.byId(id)) throw new Error('mod ' + id + ' is not loaded'); return host.provided.get(id); },
      onDispose: (fn) => undo(fn),
      log: (...a) => console.log(`[${meta.id}]`, ...a),
    };
    return api;   // the API before v1 (mods/builders-kit.js) used the same names: still supported
  }
  // a stable id for a mod block / item by name: hashed into the range, probed past taken ids
  allocate(name, [lo, hi], override) {
    const have = this.blockIds[name] ?? BY_NAME[name];
    if (have !== undefined) {
      if (this.blockIds[name] !== undefined || (have >= lo && have <= hi)) return (this.blockIds[name] = have);
      if (override) return have;   // replace a game block / item in place (its id stays)
      throw new Error(`the name ${name} is taken by the game; choose another (or override: true to replace it)`);
    }
    const n = hi - lo + 1; let i = ((hash(name) % n) + n) % n;
    for (let k = 0; k < n; k++, i = (i + 1) % n) if (!ITEMS[lo + i]) return (this.blockIds[name] = lo + i);
    throw new Error('mod id range full');
  }
}
function normMeta(m = {}, f) { const meta = { ...m }; meta.id = String(meta.id || idOfFile(f)); meta.version = String(meta.version ?? '1.0.0'); meta.api = meta.api ?? 1; return meta; }
function pickEntry(files) {
  if (files.has('mod.json')) { try { const j = JSON.parse(new TextDecoder().decode(files.get('mod.json'))); if (j.main && files.has(j.main)) return j.main; } catch {} }
  if (files.has('mod.js')) return 'mod.js';
  return [...files.keys()].find(p => /\.m?js$/i.test(p) && !p.includes('/')) || [...files.keys()].find(p => /\.m?js$/i.test(p)) || null;
}
async function readHandle(h, p) { return new TextDecoder().decode(await readHandleBytes(h, p)); }
async function readHandleBytes(h, p) { let d = h; const parts = p.split('/'); for (const s of parts.slice(0, -1)) d = await d.getDirectoryHandle(s); return new Uint8Array(await (await (await d.getFileHandle(parts.at(-1))).getFile()).arrayBuffer()); }
function removeRecipes(src) { for (let i = RECIPES.length - 1; i >= 0; i--) if (RECIPES[i].src === src) RECIPES.splice(i, 1); }
// mod painters get px(x, y, [r, g, b, a]) and a seeded rng
export function wrapPainter(fn) {
  return (img, r) => {
    const px = (x, y, c) => { x |= 0; y |= 0; if (x < 0 || y < 0 || x > 15 || y > 15) return; const i = (y * 16 + x) * 4; img[i] = c[0]; img[i + 1] = c[1]; img[i + 2] = c[2]; img[i + 3] = c[3] ?? 255; };
    fn(px, r);
  };
}
// an image ({ width, height, data }) scaled to the 16x16 tile, nearest neighbour
export function imagePainter(im) {
  return (img) => { for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) { const sx = Math.floor(x * im.width / 16), sy = Math.floor(y * im.height / 16), j = (sy * im.width + sx) * 4, i = (y * 16 + x) * 4; for (let k = 0; k < 4; k++) img[i + k] = im.data[j + k]; } };
}
function structureFn(s) {
  let clip = null;
  const get = async () => clip || (clip = s && s.data instanceof Int32Array ? s : (await import('./editor/formats.js')).fromJSON(s));
  const fn = (set, x, y, z) => { if (!clip) return; let i = 0; for (let dy = 0; dy < clip.h; dy++) for (let dz = 0; dz < clip.d; dz++) for (let dx = 0; dx < clip.w; dx++) { const v = clip.data[i++]; if (v > 0) set(x - clip.ox + dx, y - clip.oy + dy, z - clip.oz + dz, v); } };
  get().catch(e => console.warn('structure', e));
  fn.clip = get;
  return fn;
}
function synth(audio, d) {
  const ctx = audio?.ctx; if (!ctx) return;
  const o = ctx.createOscillator(), v = ctx.createGain(), t = ctx.currentTime, dur = d.dur ?? 0.2;
  o.type = d.wave || 'square'; o.frequency.setValueAtTime(d.freq ?? 440, t); if (d.to) o.frequency.exponentialRampToValueAtTime(Math.max(1, d.to), t + dur);
  v.gain.setValueAtTime((d.vol ?? 0.25) * (audio.game?.settings?.vol ?? 0.7), t); v.gain.exponentialRampToValueAtTime(0.001, t + dur);
  o.connect(v); v.connect(audio.master || ctx.destination); o.start(t); o.stop(t + dur + 0.02);
}
// model builders for api.mob(..., { model }): biped / quadruped take the options the game's own mobs use
// (src/mobs/hostile.js biped, src/entities.js quadruped); box(o) is one coloured block with a face.
// A model is { root: THREE.Object3D, head, legs: [], arms: [] } (legs and arms swing as it walks)
const MODELS = {
  biped: (o) => biped(o),
  quadruped: (o) => quadruped(o),
  box(o = {}) {
    const S = (o.s || 1) / 16, w = o.w || 10, h = o.h || 10, d = o.d || 10;
    const g = new THREE.Group(), mat = new THREE.MeshLambertMaterial({ color: o.color || '#888', emissive: o.glow ? o.color : '#000', emissiveIntensity: o.glow ? 0.6 : 0 });
    const body = new THREE.Mesh(new THREE.BoxGeometry(w * S, h * S, d * S), mat); body.position.y = h * S / 2; g.add(body);
    if (o.eye !== false) for (const sx of [-1, 1]) { const e = new THREE.Mesh(new THREE.BoxGeometry(1.6 * S, 1.6 * S, 0.4 * S), new THREE.MeshBasicMaterial({ color: o.eye || '#111' })); e.position.set(sx * w * S * 0.22, h * S * 0.68, -d * S / 2 - 0.2 * S); g.add(e); }
    return { root: g, head: null, legs: [], arms: [], body };
  },
};
function modStore(id) {
  const mem = new Map(), k = (n) => `ew-mod:${id}:${n}`;
  return {
    get(n, d) { try { const v = LS ? LS.getItem(k(n)) : mem.get(n); return v == null ? d : JSON.parse(v); } catch { return d; } },
    set(n, v) { const s = JSON.stringify(v); try { if (LS) LS.setItem(k(n), s); else mem.set(n, s); } catch {} },
  };
}
function readJSON(k, d) { try { return JSON.parse(LS?.getItem(k) || 'null') ?? d; } catch { return d; } }
function writeJSON(k, v) { try { LS?.setItem(k, JSON.stringify(v)); } catch {} }
// ---------- a tiny IndexedDB store for local mods ----------
let dbp = null;
function db() {
  if (!globalThis.indexedDB) return Promise.reject(new Error('no IndexedDB'));
  return (dbp ||= new Promise((ok, bad) => { const r = indexedDB.open('ew-mods', 1); r.onupgradeneeded = () => r.result.createObjectStore('local'); r.onsuccess = () => ok(r.result); r.onerror = () => bad(r.error); }));
}
const tx = (mode, f) => db().then(d => new Promise((ok, bad) => { const t = d.transaction('local', mode), s = t.objectStore('local'); const r = f(s); t.oncomplete = () => ok(r?.result); t.onerror = () => bad(t.error); }));
const idbPut = (k, v) => tx('readwrite', s => s.put(v, k)).catch(() => {});
const idbDel = (k) => tx('readwrite', s => s.delete(k)).catch(() => {});
async function idbAll() {
  const d = await db();
  return new Promise((ok, bad) => { const out = [], c = d.transaction('local').objectStore('local').openCursor(); c.onsuccess = () => { const cur = c.result; if (cur) { out.push([cur.key, cur.value]); cur.continue(); } else ok(out); }; c.onerror = () => bad(c.error); });
}
