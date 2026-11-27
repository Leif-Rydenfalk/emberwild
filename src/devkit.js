// The editor, the devtools and the Mods screen, wired into the game (one call from main.js: installDevkit(game)).
// Also: game.api (the modding API for the console and scripts), Emberwild.mod(...) for inline mods, the ⚙ glyph on
// the pause screen (Mods), and editor commands for chat: /ed, /sel x y z x y z, /fill <block>, /undo, /redo.
import { HOOKS } from './registry.js';
import { installEditor, injectStyle } from './editor/index.js';
import { installDevtools } from './devtools/index.js';
import * as Ops from './editor/ops.js';
import { BY_NAME } from './blocks.js';
import { installCheats, cheatsOn, setCheats } from './cheats.js';

let packsMod = null;
export function loadPacks(game) {
  return (packsMod ||= import('./packs/index.js')).then(m => { if (!game.packs) game.packs = new m.PackHost(game); return m; });
}
export async function openPacks(game, back) { const m = await loadPacks(game); m.packsScreen(game, back); }

export function installDevkit(game) {
  installCheats(game);   // Allow Cheats gates cheat commands (src/cheats.js)
  const ed = installEditor(game, { HOOKS });
  const dev = installDevtools(game, { HOOKS });
  Object.defineProperty(game, 'api', { configurable: true, get: () => game.mods?.api });
  if (globalThis.Emberwild) globalThis.Emberwild.game = game;
  const ui = game.ui;
  if (ui) {
    ui.modsScreen = () => modsScreen(game);
    const pause = ui.pause.bind(ui);
    ui.pause = function () {
      pause();
      const box = this.screen?.el?.querySelector('.panel');
      if (box && !box.querySelector('.ew-mods-btn')) {
        const row = document.createElement('div'); row.className = 'ew-row ew-mods-btn';
        const b = (t, tip, f) => { const x = document.createElement('button'); x.className = 'btn small'; x.textContent = t; x.title = tip; x.onclick = f; x.style.flex = '1'; row.appendChild(x); };
        b('⚙', 'Mods', () => this.modsScreen());
        if (!game.net) b(cheatsOn(game) ? '⚑ ✓' : '⚑', 'Allow cheats in this world (marks the world)', () => { setCheats(game, !cheatsOn(game)); game.saveWorld?.(); this.pause(); }); b('▧', 'Packs: textures, sounds, structures', () => openPacks(game, () => this.pause()));
        box.insertBefore(row, box.children[2] || null);
      }
    };
  }
  commands(game, ed);
  // content packs (src/packs): loaded after boot, so the boot bundle stays small; saved packs come back here
  if (typeof window !== 'undefined') setTimeout(() => loadPacks(game).then(m => { m.installDrop(game); return game.packs.restore(); }).catch(e => console.warn('EW-packs', e)), 1500);
  return { ed, dev };
}

function commands(game, ed) {
  const C = game.mods?.commands; if (!C) return;
  const say = (m) => game.ui.chat(m, 'sys');
  const need = () => { if (!ed.allowed()) { say('creative / op only'); return false; } return true; };
  C.ed = { fn: () => need() && ed.toggle(), help: 'toggle the editor (B)', mod: 'devkit' };
  C.sel = { fn: (a) => { if (!need()) return; const n = a.map(Number); if (n.length < 6 || n.some(isNaN)) return say('/sel x0 y0 z0 x1 y1 z1'); ed.sel = Ops.box(n.slice(0, 3), n.slice(3, 6)); say('⬚ ' + Ops.sizeOf(ed.sel).join('×')); }, help: 'select a box', mod: 'devkit' };
  C.fill = { fn: (a) => { if (!need()) return; const id = BY_NAME[a[0]]; if (id === undefined) return say('/fill <block>'); if (ed.sel) ed.apply(Ops.fill(ed.target, ed.sel, id), 'fill'); else say('⬚ ?'); }, help: 'fill the selection', mod: 'devkit' };
  C.undo = { fn: () => need() && ed.undo(), help: 'undo an editor change', mod: 'devkit' };
  C.redo = { fn: () => need() && ed.redo(), help: 'redo', mod: 'devkit' };
}

// ---------- the Mods screen: loaded mods, errors, on / off, add from a file, a zip or a folder, reload ----------
export function modsScreen(game) {
  const ui = game.ui, m = game.mods, $ = (t, cls, txt) => { const e = document.createElement(t); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; };
  injectStyle();
  const box = $('div', 'panel menu wide ew-mods'), list = $('div', 'mod-list');
  const btn = (glyph, tip, f) => { const b = $('button', 'btn small', glyph); b.title = tip; b.onclick = f; return b; };
  const file = $('input'); file.type = 'file'; file.accept = '.js,.mjs,.zip'; file.multiple = true; file.style.display = 'none';
  file.onchange = async () => { try { await m.addFiles([...file.files]); } catch (e) { ui.toast(e.message, 'err'); } draw(); };
  async function draw() {
    list.innerHTML = '';
    const rows = new Map();
    for (const [f, i] of m.loaded) rows.set(f, { f, i, err: i.lastError });
    for (const [f, err] of m.errors) if (!rows.has(f)) rows.set(f, { f, err });
    for (const f of m.disabled) if (!rows.has(f)) rows.set(f, { f, off: true });
    for (const f of m.local.keys()) if (!rows.has(f)) rows.set(f, { f });
    for (const f of m.offByDefault || []) if (!rows.has(f)) rows.set(f, { f, off: true });
    for (const { f, i, err, off } of rows.values()) {
      const r = $('div', 'mod-row'), on = !m.isOff(f);
      const meta = i?.meta || {};
      const head = $('div', 'ew-lib-row');
      head.append($('b', '', (meta.name || meta.id || f) + (i ? ' ' + i.version : '')),
        $('span', 'dim', i ? `${f.startsWith('local:') ? '⌂ ' : ''}${i.blocks}▣ ${i.items}✦ ${i.recipes}⚒${i.worldgen ? ' ⛰' : ''}${i.faults ? ' ✕' + i.faults : ''}` : off ? '○' : '…'),
        btn(on ? '●' : '○', on ? 'switch off' : 'switch on', async () => { await m.setEnabled(f, !on); draw(); }));
      if (f.startsWith('local:')) head.append(btn('✕', 'remove', async () => { await m.removeLocal(f); draw(); }));
      r.append(head);
      if (meta.description) r.append($('div', 'dim', meta.description));
      if (err) r.append($('div', 'err', err));
      list.appendChild(r);
    }
    if (!rows.size) list.append($('div', 'dim', 'mods/index.json · ⤒'));
  }
  const tools = $('div', 'ew-row');
  tools.append(btn('⤒', 'add a mod: .js or .zip', () => file.click()));
  if (typeof showDirectoryPicker === 'function') tools.append(btn('⌸', 'add a folder (hot reload)', async () => { try { await m.addFolder(await showDirectoryPicker()); } catch (e) { if (e?.name !== 'AbortError') ui.toast(e.message, 'err'); } draw(); }));
  tools.append(btn('⟳', 'reload all now', async () => { await m.poll(true); draw(); }), btn('✕', 'back', () => ui.pause()), file);
  box.append($('div', 'label center', '⚙'), list, tools);
  ui.show(box, { dark: true, back: () => ui.pause() });
  draw();
  const t = setInterval(() => { if (!box.isConnected) clearInterval(t); }, 2000);
}
