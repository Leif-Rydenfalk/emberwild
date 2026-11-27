// Hot-reloading mod host. Polls mods/index.json; when a listed file changes it unloads the old
// version (removes its hooks, recipes and commands) and imports the new one, while you play.
import { BLOCKS, ITEMS, BY_NAME, registerBlock, registerItem, TEX } from './blocks.js';
import { addPainter } from './textures.js';
import { RECIPES, SMELT, FUEL, shaped, shapeless } from './recipes.js';
import { MOBS } from './entities.js';

export class ModHost {
  constructor(game) {
    this.game = game;
    this.loaded = new Map(); this.errors = new Map(); this.hashes = new Map(); this.disposers = new Map();
    this.hooks = { tick: [], place: [], break: [], use: [], chat: [], worldgen: [] };
    this.commands = {}; this.structures = {};
    this.nextBlock = 300; this.nextItem = 5000;   // 2100-3999 belong to imported-world blocks
    this.blockIds = {};               // stable ids by name across reloads
    this.timer = null;
  }
  start() { this.poll(); // every 2 s while developing mods (?dev), every 30 s otherwise: Leif's link from China is slow and lossy
    this.timer = setInterval(() => this.poll(), /[?&]dev\b/.test(location.search) ? 2000 : 30000); }
  async poll(force) {
    let list;
    try { list = await (await fetch('mods/index.json', { cache: 'no-cache' })).json(); } catch { return; }
    const files = list.mods || list;
    for (const f of [...this.loaded.keys()]) if (!files.includes(f)) this.unload(f);
    for (const f of files) {
      try {
        const src = await (await fetch('mods/' + f, { cache: 'no-cache' })).text();
        const h = hash(src);
        if (!force && this.hashes.get(f) === h) continue;
        this.hashes.set(f, h);
        await this.load(f, src);
      } catch (e) { this.errors.set(f, String(e)); }
    }
  }
  unload(f) {
    const d = this.disposers.get(f);
    if (d) for (const fn of d) try { fn(); } catch (e) { console.warn(e); }
    this.disposers.delete(f); this.loaded.delete(f);
  }
  async load(f, src) {
    const wasLoaded = this.loaded.has(f);
    this.unload(f);
    const url = URL.createObjectURL(new Blob([src + `\n//# sourceURL=mods/${f}`], { type: 'text/javascript' }));
    const disp = []; this.disposers.set(f, disp);
    const info = { version: 1, at: Date.now(), blocks: 0, recipes: 0 };
    try {
      const mod = await import(url);
      const api = this.api(f, disp, info);
      const ret = await (mod.default || mod.register)(api);
      if (typeof ret === 'function') disp.push(ret);
      info.version = mod.version || 1;
      this.loaded.set(f, info); this.errors.delete(f);
      if (info.blocks) { this.game.rebuildAtlas(); this.game.world.remeshAll(); }
      this.game.ui.chat(`[mods] ${wasLoaded ? 'reloaded' : 'loaded'} ${f}`, 'sys');
    } catch (e) {
      console.error(e);
      this.errors.set(f, e.message || String(e));
      this.game.ui.toast(`Mod ${f} failed: ${e.message}`, 'err');
    } finally { URL.revokeObjectURL(url); }
  }
  api(f, disp, info) {
    const g = this.game, host = this;
    const on = (ev, fn) => { host.hooks[ev].push(fn); disp.push(() => { const a = host.hooks[ev]; const i = a.indexOf(fn); if (i >= 0) a.splice(i, 1); }); };
    return {
      THREE: g.THREE, game: g, B: BY_NAME,
      // block({ name, texture: painter | {top,side,bottom}, light, hardness, ... }) -> id
      block(o) {
        const name = o.name;
        let id = host.blockIds[name] ?? BY_NAME[name];
        if (id === undefined || id < 300) id = host.blockIds[name] = id ?? host.nextBlock++;
        const texNames = {};
        if (typeof o.texture === 'function') { addPainter(name, wrapPainter(o.texture)); texNames.t = name; }
        else if (o.texture && typeof o.texture === 'object') for (const k of ['top', 'side', 'bottom', 'front']) if (o.texture[k]) {
          const tn = typeof o.texture[k] === 'string' ? o.texture[k] : name + '_' + k;
          if (typeof o.texture[k] === 'function') addPainter(tn, wrapPainter(o.texture[k]));
          texNames[k] = tn;
        }
        const opts = Object.assign({}, o, { tex: texNames.t || (Object.keys(texNames).length ? texNames : o.tex || 'stone'), mod: f });
        delete opts.texture; delete opts.name; delete opts.onUse; delete opts.onBreak; delete opts.onPlace;
        registerBlock(id, name, opts);
        BLOCKS[id].onUse = o.onUse; BLOCKS[id].onBreak = o.onBreak; BLOCKS[id].onPlace = o.onPlace;
        g.world.worker.postMessage({ t: 'register', def: { id, name, opts } });
        g.modBlocks.set(id, { id, name, opts });
        info.blocks++;
        return id;
      },
      item(o) {
        const name = o.name;
        let id = host.blockIds[name] ?? BY_NAME[name];
        if (id === undefined || id < 1000) id = host.blockIds[name] = id ?? host.nextItem++;
        if (typeof o.texture === 'function') addPainter('item_' + name, wrapPainter(o.texture));
        const opts = Object.assign({}, o, { mod: f }); delete opts.texture; delete opts.onUse;
        registerItem(id, name, opts);
        ITEMS[id].onUse = o.onUse;
        g.rebuildAtlasSoon();
        return id;
      },
      shaped(pattern, key, out, n = 1) { shaped(pattern, key, out, n, f); info.recipes++; disp.push(() => removeRecipes(f)); },
      shapeless(ins, out, n = 1) { shapeless(ins, out, n, f); info.recipes++; disp.push(() => removeRecipes(f)); },
      smelt(input, output) { SMELT[input] = output; disp.push(() => delete SMELT[input]); },
      fuel(id, items) { FUEL[id] = items; disp.push(() => delete FUEL[id]); },
      on,
      command(name, fn, help = '') { host.commands[name] = { fn, help, mod: f }; disp.push(() => delete host.commands[name]); },
      structure(name, fn) { host.structures[name] = fn; disp.push(() => delete host.structures[name]); },
      mob(name, def) { MOBS[name] = def; disp.push(() => delete MOBS[name]); },
      spawn(type, x, y, z) { return g.entities.spawn(type, x, y, z); },
      get: (x, y, z) => g.world.get(x, y, z),
      set: (x, y, z, b) => g.world.set(x, y, z, b),
      setMany: (list) => g.world.setMany(list),
      player: g.player,
      give: (id, n = 1) => g.player.give(id, n),
      toast: (m) => g.ui.toast(m, 'mod'),
      chat: (m) => g.ui.chat(m),
      sound: (n) => g.audio.play(n),
      particles: g.particles,
      onDispose: (fn) => disp.push(fn),
    };
  }
}
function removeRecipes(src) { for (let i = RECIPES.length - 1; i >= 0; i--) if (RECIPES[i].src === src) RECIPES.splice(i, 1); }
// mod painters get px(x, y, [r,g,b,a]) and a seeded rng
function wrapPainter(fn) {
  return (img, r) => {
    const px = (x, y, c) => { if (x < 0 || y < 0 || x > 15 || y > 15) return; const i = (y * 16 + x) * 4; img[i] = c[0]; img[i + 1] = c[1]; img[i + 2] = c[2]; img[i + 3] = c[3] ?? 255; };
    fn(px, r);
  };
}
function hash(s) { let h = 0; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0; return h; }
