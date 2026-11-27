// Pixel UI: HUD, inventory/crafting/chest/kiln/arcane screens, title/pause/settings/death, chat, lore books.
import { ITEMS, BLOCKS, BY_NAME as B, TIERS } from './blocks.js';
import { TILE, COLS } from './textures.js';
import { matchRecipe, SMELT, FUEL, RECIPES, craftResult } from './recipes.js';
import { statDef } from './materials.js';
import { ADV, BY_ID } from './advancements.js';
import { BY_NAME } from './blocks.js';
import { ENCHANTS, ENCH_BY_KEY, rollEnchants, enchantName, anvilCombine, grind, countBookshelves, migrateStack, applyOffer, nextSeed, enchantability, sigil, roman } from './enchant.js';
import { price } from './trades.js';
import { EFFECTS } from './effects.js';
import { RULES } from './rules.js';
import { auraTip, imbue, enchantFieldAt } from './magic/aura.js';

const RUNES = 'ᚠᚢᚦᚨᚱᚲᚷᚹᚺᚾᛁᛃᛇᛈᛉᛊᛏᛒᛖᛗᛚᛜᛞᛟ';
const $ = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html !== undefined) e.innerHTML = html; return e; };
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

function sprite(rows, pal, scale = 1) {
  const c = document.createElement('canvas'); c.width = rows[0].length; c.height = rows.length;
  const g = c.getContext('2d');
  rows.forEach((r, y) => [...r].forEach((ch, x) => { if (pal[ch]) { g.fillStyle = pal[ch]; g.fillRect(x, y, 1, 1); } }));
  return c.toDataURL();
}
const HEART = ['.##.##.', '#aa#aa#', '#aaaaa#', '#aaaaa#', '.#aaa#.', '..#a#..', '...#...'];
const ICONS = {
  heart: sprite(HEART, { '#': '#300', a: '#f2203a' }), heartHalf: sprite(HEART.map(r => r.slice(0, 4) + r.slice(4).replace(/a/g, 'e')), { '#': '#300', a: '#f2203a', e: '#3a1018' }),
  heartEmpty: sprite(HEART, { '#': '#300', a: '#3a1018' }),
  food: sprite(['...##..', '..#bb#.', '.#bbbb#', '.#bbbb#', '..#bb#.', '..#w#..', '.#w#...'], { '#': '#2a1000', b: '#c8702a', w: '#f0e8d0' }),
  foodHalf: sprite(['...##..', '..#bb#.', '.#bbee#', '.#bbee#', '..#be#.', '..#w#..', '.#w#...'], { '#': '#2a1000', b: '#c8702a', e: '#3a2010', w: '#f0e8d0' }),
  foodEmpty: sprite(['...##..', '..#ee#.', '.#eeee#', '.#eeee#', '..#ee#.', '..#e#..', '.#e#...'], { '#': '#2a1000', e: '#3a2010' }),
  armor: sprite(['##...##', '#a###a#', '#aaaaa#', '#aaaaa#', '.#aaa#.', '.#aaa#.', '..###..'], { '#': '#222', a: '#d8dce8' }),
  armorEmpty: sprite(['##...##', '#.###.#', '#.....#', '#.....#', '.#...#.', '.#...#.', '..###..'], { '#': '#555' }),
  bubble: sprite(['.###.', '#aa.#', '#a..#', '#...#', '.###.'], { '#': '#2a60ff', a: '#fff' }),
  // menu glyphs drawn as pixels (font glyphs like U+26F6 are missing on many systems and showed as boxes)
  full: sprite(['###.###', '#.....#', '#.....#', '.......', '#.....#', '#.....#', '###.###'], { '#': '#f2ecdf' }),
  keys: sprite(['#########', '#.#.#.#.#', '#########', '#.#.#.#.#', '#########', '#..###..#', '#########'], { '#': '#f2ecdf' }),
  again: sprite(['#......', '###....', '#####..', '#######', '#####..', '###....', '#......'], { '#': '#f2ecdf' }),   // go on
  home: sprite(['...#...', '..###..', '.#####.', '#######', '.#...#.', '.#.#.#.', '.#.#.#.'], { '#': '#f2ecdf' }),
  keep: sprite(['.#####.', '#.....#', '#######', '#..#..#', '#.###.#', '#.....#', '#######'], { '#': '#ffb347' }),   // a kept chest
  skull: sprite(['.#####.', '#######', '#..#..#', '#..#..#', '#######', '.##.##.', '.#.#.#.'], { '#': '#f2ecdf' }),
  bin: sprite(['..###..', '#######', '.#####.', '.#.#.#.', '.#.#.#.', '.#.#.#.', '.#####.'], { '#': '#ff5a5a' }),
};
// colour-blind aids: a shape for every dye colour, so wool, dye, glass and carpet read without hue
const COLOR_SHAPES = [['light_gray', '░'], ['light_blue', '◇'], ['white', '○'], ['orange', '◐'], ['magenta', '✿'], ['yellow', '☀'], ['lime', '♣'], ['pink', '♥'],
  ['gray', '▒'], ['cyan', '≈'], ['purple', '♦'], ['blue', '▼'], ['brown', '■'], ['green', '♠'], ['red', '▲'], ['black', '●']];
export const colorShape = (name) => { for (const [c, g] of COLOR_SHAPES) if (name === c || name.startsWith(c + '_')) return g; return null; };
// durability colour: classic green -> red, or (deutan/protan palette) blue -> orange, which both read apart
export const durColor = (f, pal) => (pal && pal !== 'off' ? `hsl(${30 + f * 180},90%,55%)` : `hsl(${f * 120},90%,50%)`);
const glyph = (k) => `<img class="glyph" src="${ICONS[k]}" alt="">`;
// a fake empty-handed output marker: slots whose array is a preview (anvil, grindstone) are never watched or keyed
const PREVIEW = Object.assign(() => false, { preview: true });
const OUT = Object.assign(() => false, { output: true });   // real output slots (kiln): take only
// creative tabs: icon item name + test; the last one is the search tab
const TABS = [
  ['grass', d => d.isBlock && d.shape === 'cube'],
  ['torch', d => d.isBlock && d.shape !== 'cube'],
  ['iron_pickaxe', d => !d.isBlock && !!d.tool],
  ['iron_sword', d => !d.isBlock && (!!d.damage || !!d.armor) && !d.tool],
  ['bread', d => !!d.food],
  ['stick', d => !d.isBlock && !d.tool && !d.damage && !d.armor && !d.food],
];

// two stacks may merge only when every field besides the count matches (food profiles, potions, trims, names)
const sameExtra = (a, b) => { const { n: _a, ...x } = a, { n: _b, ...y } = b; return JSON.stringify(x) === JSON.stringify(y); };

export class UI {
  constructor(game) {
    this.game = game;
    this.root = document.getElementById('ui');
    this.iconCache = {};
    this.cursor = null;
    this.screen = null;
    this.chatOpen = false;
    this.buildHUD();
    this.cursorEl = $('div', 'cursor-stack'); document.body.appendChild(this.cursorEl);
    document.addEventListener('mousemove', e => { this.cursorEl.style.left = e.clientX - 18 + 'px'; this.cursorEl.style.top = e.clientY - 18 + 'px'; });
    // the tooltip follows the pointer (mouse or finger) and stays on screen
    const at = e => { this.mx = e.clientX; this.my = e.clientY; if (this.tooltip.style.display === 'block') this.placeTip(); };
    document.addEventListener('pointermove', at); document.addEventListener('pointerdown', at);
    this.tooltip = $('div', 'tooltip'); document.body.appendChild(this.tooltip);
    this.ledger = { dropped: 0, used: 0, made: 0 };   // items that legitimately left or entered the slots (drops, crafting)
    // Auto GUI scale follows the window (touch devices have their own fit in mobile.js)
    globalThis.addEventListener?.('resize', () => { const g = this.game; if (!g.touch && g.settings) document.documentElement.style.setProperty('--gui', this.guiScale(g.settings.gui)); });
  }
  // one soft click for every slot action, never stacked when many happen at once (shift-drag, gather)
  clickSfx(name = 'click') { const t = performance.now(); if (t - (this.lastSfx || 0) < 35) return; this.lastSfx = t; this.game.audio?.play(name); }

  // ---------- icons ----------
  icon(id, ench, tint) {
    const k = id + (ench ? 'e' : '') + (tint ? tint : '');
    if (this.iconCache[k]) return this.iconCache[k];
    const def = ITEMS[id], atlas = this.game.atlasCanvas;
    const c = document.createElement('canvas'); c.width = c.height = 32;
    const g = c.getContext('2d'); g.imageSmoothingEnabled = false;
    const tileXY = t => [(t % COLS) * TILE, Math.floor(t / COLS) * TILE];
    if (def && def.isBlock && (def.shape === 'cube' || def.shape === 'liquid' || def.shape === 'portal' || (def.shape === 'boxes' && !def.icon2d && !def.door && def.name !== 'torch' && def.name !== 'ladder' && def.name !== 'glass_pane'))) {
      const [tx, ty] = tileXY(def.tiles.top), [sx, sy] = tileXY(def.tiles.side), [fx, fy] = tileXY(def.tiles.front);
      const hgt = def.boxes ? Math.max(...def.boxes.map(b => b[4])) / 16 : 1;
      g.save(); g.setTransform(1, 0.5, -1, 0.5, 16, 2 + (1 - hgt) * 16); g.drawImage(atlas, tx, ty, 16, 16, 0, 0, 16, 16); g.restore();
      g.save(); g.setTransform(1, 0.5, 0, 1, 0, 10 + (1 - hgt) * 16); g.drawImage(atlas, fx, fy, 16, 16 * hgt, 0, 0, 16, 16 * hgt);
      g.fillStyle = 'rgba(0,0,0,0.2)'; g.fillRect(0, 0, 16, 16 * hgt); g.restore();   // = the world's face shades: front 0.8
      g.save(); g.setTransform(1, -0.5, 0, 1, 16, 18 + (1 - hgt) * 16); g.drawImage(atlas, sx, sy, 16, 16 * hgt, 0, 0, 16, 16 * hgt);
      g.fillStyle = 'rgba(0,0,0,0.38)'; g.fillRect(0, 0, 16, 16 * hgt); g.restore();   // side 0.62
    } else if (def) {
      const [ix, iy] = tileXY(def.icon);
      g.drawImage(atlas, ix, iy, 16, 16, 0, 0, 32, 32);
    }
    if (tint) {   // potion and trim colours
      g.save(); g.globalCompositeOperation = 'source-atop'; g.globalAlpha = 0.55; g.fillStyle = tint; g.fillRect(0, 0, 32, 32); g.restore();
    }
    if (ench) {
      g.globalCompositeOperation = 'source-atop'; g.fillStyle = 'rgba(180,90,255,0.35)'; g.fillRect(0, 0, 32, 32);
    }
    return (this.iconCache[k] = c.toDataURL());
  }
  clearIcons() { this.iconCache = {}; }

  slotEl(stack, extraCls = '') {
    const s = $('div', 'slot ' + extraCls);
    this.fillSlot(s, stack);
    return s;
  }
  fillSlot(el, stack) {
    el.innerHTML = '';
    el.classList.toggle('ench', !!stack?.ench);
    el._stack = stack;
    // grid slots own their hover handlers (hover key target, drag-split, tooltip); plain slots get a tooltip here
    if (!el._grid) { el.onmouseenter = () => this.showTip(el._stack, el); el.onmouseleave = () => this.hideTip(); }
    if (!stack) return;
    const img = $('img'); img.src = ITEMS[stack.id]?.iconOf?.(stack) || this.icon(stack.id, !!stack.ench, ITEMS[stack.id]?.tintOf?.(stack)); img.draggable = false; el.appendChild(img);
    if (stack.n > 1) el.appendChild($('span', 'count', stack.n));
    else if (stack.items) el.appendChild($('span', 'count', this.bundleCount(stack)));
    const d = statDef(stack);   // per-stack material stats (durability within +-10% of the tier)
    if (d?.durability && stack.dmg) {
      const f = 1 - stack.dmg / d.durability, bar = $('div', 'dur'), fill = $('div');
      fill.style.width = f * 100 + '%'; fill.style.background = durColor(f, this.game.settings?.cbPalette); bar.appendChild(fill); el.appendChild(bar);
      if (f < 0.25) bar.classList.add('low');   // striped when nearly worn out (colour-blind aids)
    }
    if (stack.items && this.game.settings?.cbAids) {   // how full a bundle is, as a hatched bar
      const bar = $('div', 'bfill'), fill = $('div'); fill.style.width = Math.min(1, this.bundleCount(stack) / 64) * 100 + '%'; bar.appendChild(fill); el.appendChild(bar);
    }
  }
  hideTip() { this.tooltip.style.display = 'none'; }
  // classic: next to the pointer, flipped left / up when it would leave the screen
  placeTip() {
    const t = this.tooltip, W = globalThis.innerWidth || 1e4, H = globalThis.innerHeight || 1e4, w = t.offsetWidth || 0, h = t.offsetHeight || 0, pad = 4;
    let x, y;
    if (this.mx === undefined && this.tipEl) { const r = this.tipEl.getBoundingClientRect(); x = r.right + 8; y = r.top; }
    else { x = this.mx + 14; y = this.my - 18; if (x + w > W - pad) x = this.mx - 14 - w; }
    x = Math.max(pad, Math.min(x, W - w - pad)); y = Math.max(pad, Math.min(y, H - h - pad));
    t.style.left = x + 'px'; t.style.top = y + 'px';
  }
  showTip(stack, el) {
    if (!stack || this.cursor) { this.hideTip(); return; }   // nothing to read while a stack is carried (classic)
    const d = statDef(stack); if (!d) return;
    let h = `<b>${esc(d.display)}</b>`;
    if (this.game.settings?.cbAids) { const sh = colorShape(d.name); if (sh) h = `<b>${sh} ${esc(d.display)}</b>`; }
    // nothing is known before trying: each line appears only after the player has used the thing that way
    const tried = this.game.player.tried || {}, knows = (k) => tried[k]?.has?.(stack.id);
    const kn = this.game.player.knownEnch || new Set();
    if (stack.ench) for (const k in stack.ench) h += `<div class="ench-line">${kn.has(k) ? esc(enchantName(k, stack.ench[k])) : sigil(k).repeat(stack.ench[k])}</div>`;
    if (d.damage && knows('hit')) h += `<div class="dim">+${d.damage} ᛏ</div>`;
    if (d.armor && knows('wear')) h += `<div class="dim">+${d.armor.points} ᛉ</div>`;
    if (d.food && knows('eat')) h += `<div class="dim">+${d.food} ◆</div>`;
    if (d.durability && knows('wear') || d.durability && knows('hit') || d.durability && knows('dig')) h += `<div class="dim">${d.durability - (stack.dmg || 0)} / ${d.durability}</div>`;
    // what it is made of, dimly, once the thing has been tried in hand (hit, dig or wear)
    if (stack.mat?.of && (knows('hit') || knows('dig') || knows('wear'))) { const m = ITEMS[BY_NAME[stack.mat.of]]?.display; if (m) h += `<div class="dim mat">${esc(m)}</div>`; }
    // a whisper of the place it was made or mended in: a glyph, again only after the thing was used
    if ((stack.ess || stack.aura) && (knows('hit') || knows('dig') || knows('wear') || knows('eat'))) { const t = auraTip(stack); if (t) h += `<div class="dim" style="color:${t.tint}">${t.glyphs}</div>`; }
    const t = d.tipOf?.(stack); if (t) h += `<div style="color:${t.tint}">${esc(t.glyphs)}</div>`;
    if (d.mod) h += `<div class="mod">${esc(d.mod)}</div>`;
    this.tooltip.innerHTML = h; this.tooltip.style.display = 'block'; this.tipEl = el;
    this.placeTip();
  }

  // ---------- HUD ----------
  buildHUD() {
    const h = this.hud = $('div', 'hud');
    h.innerHTML = `<div class="crosshair"></div><div class="vignette"></div><div class="hurt"></div><div class="portal-fx"></div><div class="water-fx"></div>
      <div class="bossbar"><div class="bname"></div><div class="bbar"><div></div></div></div>
      <div class="adv-toasts"></div><div class="toasts"></div><div class="chapter-card"><div class="t"></div><div class="s"></div></div>
      <div class="debug"></div><div class="chat"><div class="log"></div><input class="chat-in" maxlength="200" spellcheck="false"></div>
      <div class="bottom"><div class="stats"><div class="row left"><div class="armor"></div><div class="hearts"></div></div><div class="row right"><div class="bubbles"></div><div class="foods"></div></div></div>
      <div class="xp"><div class="xpfill"></div><span class="lvl"></span></div><div class="hotbar"></div><div class="held-name"></div></div>`;
    this.root.appendChild(h);
    this.hotbar = h.querySelector('.hotbar');
    for (let i = 0; i < 9; i++) this.hotbar.appendChild($('div', 'slot'));
    this.chatLog = h.querySelector('.log'); this.chatIn = h.querySelector('.chat-in');
    this.chatIn.addEventListener('keydown', e => {
      e.stopPropagation();
      if (e.key === 'Enter') { const v = this.chatIn.value.trim(); this.closeChat(); if (v) this.game.command(v); }
      if (e.key === 'Escape') this.closeChat();
    });
  }
  refresh() {
    const p = this.game.player;
    [...this.hotbar.children].forEach((el, i) => { this.fillSlot(el, p.inv[i]); el.classList.toggle('sel', i === p.sel); });
    if (!this.offEl) { this.offEl = $('div', 'slot off-hud'); this.hotbar.parentElement.appendChild(this.offEl); }
    this.fillSlot(this.offEl, p.offhand?.[0]); this.offEl.style.visibility = p.offhand?.[0] ? 'visible' : 'hidden';
    if (this.screen?.redraw) this.screen.redraw();
    const name = this.hud.querySelector('.held-name'), s = p.inv[p.sel];
    // the name pops on every switch to a filled slot (also between two slots of the same thing), like classic
    const label = s ? (s.name || ITEMS[s.id].display) : '', key = p.sel + ':' + label;
    if (key !== this.lastHeld) { this.lastHeld = key; name.textContent = label; name.classList.remove('show'); void name.offsetWidth; if (label) name.classList.add('show'); }
  }
  // optional (off by default, as classic): a placed stack that runs out is refilled from the rest of the inventory
  refillHeld(prev) {
    const p = this.game.player;
    if (!prev || !this.game.settings?.refill || p.mode === 'creative' || p.inv[p.sel] || this.screen) return false;
    const match = s => s && s.id === prev.id && sameExtra(s, prev);
    let j = -1; for (let i = 9; i < 36 && j < 0; i++) if (match(p.inv[i])) j = i;
    for (let i = 0; i < 9 && j < 0; i++) if (i !== p.sel && match(p.inv[i])) j = i;
    if (j < 0) return false;
    p.inv[p.sel] = p.inv[j]; p.inv[j] = null; this.refresh(); return true;
  }
  // pick block: the hotbar slot that holds it, else swap it in from the main inventory, else (creative) a new one
  pickBlock(id) {
    const p = this.game.player, inv = p.inv, has = (s) => s && s.id === id && !s.ench;
    const hot = inv.findIndex((s, k) => k < 9 && has(s));
    if (hot >= 0) { p.sel = hot; this.refresh(); return 'select'; }
    // classic slot choice: the selected one if empty, else the first empty hotbar slot, else the selected one
    let t = inv[p.sel] ? inv.findIndex((s, k) => k < 9 && !s) : p.sel; if (t < 0) t = p.sel;
    const main = inv.findIndex((s, k) => k >= 9 && k < 36 && has(s));
    if (main >= 0) { [inv[t], inv[main]] = [inv[main], inv[t]]; p.sel = t; this.refresh(); this.clickSfx(); return 'swap'; }
    if (p.mode === 'creative' && ITEMS[id]) {
      if (inv[t]) { const free = inv.findIndex((s, k) => k >= 9 && k < 36 && !s); if (free >= 0) inv[free] = inv[t]; }   // keep what was there
      inv[t] = { id, n: 1, ...(ITEMS[id].durability ? { dmg: 0 } : {}) }; p.sel = t; this.refresh(); return 'new';
    }
    return null;
  }
  hudTick() {
    const p = this.game.player, h = this.hud, creative = p.mode === 'creative';
    h.querySelector('.stats').style.visibility = creative ? 'hidden' : 'visible';
    h.querySelector('.xp').style.visibility = creative ? 'hidden' : 'visible';
    const row = (n, full, half, empty, cls) => { let s = ''; for (let i = 0; i < 10; i++) { const v = n - i * 2; s += `<img class="${cls}" src="${v >= 2 ? full : v === 1 ? half : empty}">`; } return s; };
    const hk = Math.ceil(p.health) + '|' + p.food + '|' + p.armorPoints() + '|' + Math.ceil(p.air / 30) + '|' + (p.hurtTime > 0);
    if (hk !== this.lastStats) {
      this.lastStats = hk;
      h.querySelector('.hearts').innerHTML = row(Math.ceil(p.health), ICONS.heart, ICONS.heartHalf, ICONS.heartEmpty, 'h' + (p.health <= 4 ? ' low' : ''));
      h.querySelector('.foods').innerHTML = row(p.food, ICONS.food, ICONS.foodHalf, ICONS.foodEmpty, 'f');
      const ap = p.armorPoints();
      h.querySelector('.armor').innerHTML = ap ? row(ap, ICONS.armor, ICONS.armor, ICONS.armorEmpty, 'a') : '';
      const b = Math.ceil(p.air / 30);
      h.querySelector('.bubbles').innerHTML = p.headInWater || p.air < 300 ? Array.from({ length: Math.max(0, b) }, () => `<img src="${ICONS.bubble}">`).join('') : '';
    }
    const fx = p.fx ? Object.entries(p.fx.on) : [];
    const fk = fx.map(([n, e]) => n + e.level).join();
    if (fk !== this.lastFx) { this.lastFx = fk; let el = h.querySelector('.fx-row'); if (!el) { el = $('div', 'fx-row'); h.appendChild(el); } el.innerHTML = fx.map(([n, e]) => `<span style="color:${EFFECTS[n]?.color}">${EFFECTS[n]?.glyph || '?'}${e.level > 1 ? '&#8203;' + 'ᛁ'.repeat(e.level - 1) : ''}</span>`).join(''); }
    h.querySelector('.xpfill').style.width = (p.xp / p.xpNeed()) * 100 + '%';
    h.querySelector('.lvl').textContent = p.level > 0 ? p.level : '';
    h.querySelector('.water-fx').style.opacity = p.headInWater ? 1 : 0;
    h.querySelector('.portal-fx').style.opacity = Math.min(1, p.portalTime / 60);
    const boss = this.game.entities.list.find(e => (e.def.boss || (e.def.mini && e.pos.distanceTo(p.pos) < 48)) && !e.dead);
    const bb = h.querySelector('.bossbar');
    bb.style.display = boss ? 'block' : 'none';
    if (boss) { const f = boss.health / boss.def.health; bb.querySelector('.bname').textContent = boss.def.display + (this.game.settings?.cbAids ? ' ' + Math.ceil(f * 100) : ''); bb.querySelector('.bbar div').style.width = f * 100 + '%'; }
    this.applyAccess();
    this.powerCue();
    if (this.debugOn) {
      const g = this.game, pp = p.pos;
      const col = g.world.dim === 0 ? g.gen.column(Math.floor(pp.x), Math.floor(pp.z)) : null;
      h.querySelector('.debug').innerHTML = `Emberwild ${esc(g.version)} &nbsp; ${g.fps | 0} fps<br>XYZ: ${pp.x.toFixed(2)} / ${pp.y.toFixed(2)} / ${pp.z.toFixed(2)}<br>
        Chunk: ${Math.floor(pp.x / 16)}, ${Math.floor(pp.z / 16)} &nbsp; loaded ${g.world.chunks.size}<br>Realm: ${['Overworld', 'Ember Realm', 'Void Isles'][g.world.dim]} ${col ? '&nbsp; Biome: ' + col.biome : ''}<br>
        Facing: ${['south', 'east', 'north', 'west'][((Math.round(-p.yaw / (Math.PI / 2)) % 4) + 4) % 4]} &nbsp; Day ${Math.floor(g.ticks / 24000) + 1}, ${((g.time / 1000 + 6) % 24).toFixed(1)}h<br>
        Mobs: ${g.entities.list.length} &nbsp; Mods: ${g.mods.loaded.size} &nbsp; Seed: ${g.seed}<br>
        Streaming: ring ${g.world.rdCur} / ${g.world.rd} &nbsp; workers ${g.world.workers.length} &nbsp; in flight ${g.world.stats.inflight} &nbsp; upload queue ${g.world.inbox.length}<br>
        Meshed ${g.world.stats.meshed} chunks &nbsp; ${g.world.stats.meshMs.toFixed(1)} ms/chunk &nbsp; draw calls ${g.renderer.info.render.calls} &nbsp; tris ${(g.renderer.info.render.triangles / 1000) | 0}k`;
    }
  }
  // colour-blind aids: the glimmer level of the trace under the crosshair as a number (the trace only changes hue)
  powerCue() {
    const g = this.game, on = !!g.settings?.cbAids;
    let el = this.cueEl; if (!el && !on) return;
    if (!el) { el = this.cueEl = $('div', 'power-cue'); this.hud.appendChild(el); }
    let txt = '';
    if (on && this.glim) {
      const hit = g.target?.()?.hit;
      if (hit && this.glim.kindOf(hit.id) === 'trace') txt = '▮' + (this.glim.ST(g).wire.get(hit.x + ',' + hit.y + ',' + hit.z) || 0);
    } else if (on && !this.glimLoading) { this.glimLoading = true; import('./systems/parity/glimmer.js').then(m => (this.glim = m)).catch(() => {}); }
    if (el.textContent !== txt) el.textContent = txt;
  }
  // colour-blind options as body classes (style.css: hatching, deutan/protan-safe hues)
  applyAccess() {
    const s = this.game.settings || {}, k = (s.cbAids ? 'a' : '') + (s.cbPalette || 'off');
    if (k === this.accessKey || !globalThis.document?.body?.classList) return;
    this.accessKey = k; const c = document.body.classList;
    c.toggle('cb-aids', !!s.cbAids); c.toggle('cb-deut', s.cbPalette === 'deut'); c.toggle('cb-prot', s.cbPalette === 'prot');
    this.lastStats = null; this.refresh?.();
  }
  setDebug(on) { this.debugOn = on; this.hud.querySelector('.debug').style.display = on ? 'block' : 'none'; }
  hurtFlash() { const e = this.hud.querySelector('.hurt'); e.classList.remove('on'); void e.offsetWidth; e.classList.add('on'); }
  toast(msg, cls = '') {
    const t = $('div', 'toast ' + cls, esc(msg)); this.hud.querySelector('.toasts').appendChild(t);
    setTimeout(() => t.classList.add('out'), 3500); setTimeout(() => t.remove(), 4200);
  }
  chat(msg, cls = '') {
    const l = $('div', 'line ' + cls, esc(msg)); this.chatLog.appendChild(l);
    while (this.chatLog.children.length > 60) this.chatLog.firstChild.remove();
    this.chatLog.scrollTop = 1e9;
    setTimeout(() => l.classList.add('fade'), 9000);
  }
  openChat(prefix = '') {
    this.chatOpen = true; this.hud.querySelector('.chat').classList.add('open');
    this.chatIn.value = prefix; document.exitPointerLock();
    setTimeout(() => this.chatIn.focus(), 0);
  }
  closeChat() { this.chatOpen = false; this.hud.querySelector('.chat').classList.remove('open'); this.chatIn.blur(); this.game.lock(); }
  chapterCard(t, s) {
    const c = this.hud.querySelector('.chapter-card');
    c.querySelector('.t').textContent = t; c.querySelector('.s').textContent = s;
    c.classList.remove('show'); void c.offsetWidth; c.classList.add('show');
  }
  questUpdate() {}
  // a small panel slides in from the top-right corner, like a remembered milestone, then leaves
  advancementToast(a) {
    const id = BY_NAME[a.icon] ?? BY_NAME.grass;
    const head = { task: '', goal: '', challenge: '' }[a.kind];
    const t = $('div', 'adv-toast ' + a.kind, `<img src="${this.icon(id)}"><div><div class="ah">${head}</div><div class="at">${esc(a.title)}</div></div>`);
    this.hud.querySelector('.adv-toasts').appendChild(t);
    setTimeout(() => t.classList.add('out'), 5000); setTimeout(() => t.remove(), 5600);
  }
  advancementsScreen() {
    const g = this.game, adv = g.adv, box = $('div', 'panel adv-screen');
    const tree = $('div', 'adv-tree'), vis = new Set(adv.visible().map(a => a.id));
    const depth = (a) => (a.parent ? depth(BY_ID[a.parent]) + 1 : 0);
    const kids = (id) => ADV.filter(a => a.parent === id && vis.has(a.id));
    const row = (a) => {
      const earned = adv.has(a.id), el = $('div', 'adv-node ' + (earned ? 'earned ' : 'next ') + a.kind);
      el.style.marginLeft = `calc(var(--gui) * ${depth(a) * 12}px)`;
      el.innerHTML = `<img src="${this.icon(BY_NAME[a.icon] ?? BY_NAME.grass)}"><div><b>${earned ? esc(a.title) : '???'}</b>${earned ? `<div class="dim">${esc(a.desc)}</div>` : ''}</div>`;
      tree.appendChild(el);
      for (const k of kids(a.id)) row(k);
    };
    row(BY_ID.root);
    box.append(tree);
    const back = $('button', 'btn', 'Done'); back.onclick = () => this.close(); box.appendChild(back);
    this.show(box, { dark: true });
  }

  // ---------- screens ----------
  get open() { return !!this.screen; }
  // hand a stack back to the player with every field it carries (enchantments, damage, names, food profiles, trims)
  giveBack(st) {
    if (!st || !(st.n > 0)) return;
    const { id, n, ...extra } = st, left = this.game.player.give(id, n, Object.keys(extra).length ? extra : null);
    if (left) this.dropOut(st, left);
  }
  // every item that leaves the slots for the world goes through here, so the watchdog knows the drop was meant
  dropOut(st, k = st.n) {
    if (!st || !(k > 0)) return;
    const things = st.items ? this.bundleCount(st) : k;   // a bundle counts as what it holds
    this.game.dropStack({ ...st, n: k }); this.lostOk = (this.lostOk || 0) + things; this.ledger.dropped += things;
  }
  close() {
    if (!this.screen) return;
    this.drag = null; this.shiftDrag = false; this.hoverSlot = null; this.lastClick = null;   // a drag must never outlive its screen
    if (this.cursor) { const c = this.cursor; this.cursor = null; this.giveBack(c); }
    this.screen.onClose?.();
    this.screen.el.remove(); this.screen = null; this.watchArrs = null; this.hideTip(); this.drawCursor();
    if (this.game.playing) this.game.lock();
  }
  // Esc: one step back (options -> pause), otherwise close; the death and title screens stay
  escape() {
    const s = this.screen; if (!s || s.death || s.titleScreen) return false;
    if (s.back) s.back(); else this.close();
    return true;
  }
  show(el, opts = {}) {
    const arrs = this.buildArrs; this.buildArrs = null;   // the new screen's slots (built before the old one closes)
    if (this.screen) this.close();
    const wrap = $('div', 'screen-wrap' + (opts.dark ? ' dark' : '')); wrap.appendChild(el);
    // a click outside the panel throws the carried stack (right: one), like classic
    wrap.addEventListener('mousedown', (e) => {
      if (e.target !== wrap || !this.cursor || opts.titleScreen) return;
      e.preventDefault();
      this.watch('drop:outside', () => { const c = this.cursor, k = e.button === 2 ? 1 : c.n; this.dropOut(c, k); c.n -= k; if (c.n <= 0) this.cursor = null; });
      this.clickSfx('pop'); this.drawCursor();
    });
    wrap.addEventListener('contextmenu', (e) => e.preventDefault());
    this.root.appendChild(wrap);
    this.screen = { el: wrap, ...opts };
    this.watchArrs = arrs; this.bindSlotKeys();   // hover keys work from the first frame, not only after a click
    document.exitPointerLock?.();
    return this.screen;
  }
  bindSlotKeys() {
    if (this._slotKeys) return; this._slotKeys = true;
    addEventListener('mouseup', () => { this.shiftDrag = false; if (this.drag) this.finishDrag(); });
    addEventListener('keydown', (e) => {
      if (!this.screen || this.chatOpen || e.target?.tagName === 'INPUT') return;
      if (this.screen.paletteKey?.(e)) { e.preventDefault?.(); return; }
      const h = this.hoverSlot; if (!h) return;
      if (this.slotKey(h, e)) e.preventDefault?.();
    });
  }
  // keys over the hovered slot: 1-9 swap with that hotbar slot, F with the offhand, Q drops one (Ctrl+Q the stack)
  slotKey(h, e) {
    const p = this.game.player, code = e.code;
    if (h.filter?.preview || this.cursor) return false;   // classic: keys act on slots only with an empty hand
    const swapWith = (arr, j, label) => this.watch('key:' + label, () => {
      if (!arr || (arr === h.arr && j === h.i)) return false;
      const a = h.arr[h.i], b = arr[j];
      if (!a && !b) return false;
      if (b && h.filter && !h.filter(b, h.i)) return false;   // armour slot, fuel slot, output slot: only what fits there
      h.arr[h.i] = b; arr[j] = a; h.onChange?.(); this.afterChange(); return true;
    });
    if (/^Digit[1-9]$/.test(code)) return swapWith(p.inv, +code.slice(5) - 1, code.slice(5));
    if (code === 'KeyF') return swapWith(p.offhand, 0, 'F');
    if (code === 'KeyQ' && h.arr[h.i]) return this.watch('key:Q', () => {
      const st = h.arr[h.i], k = e.ctrlKey ? st.n : 1; this.dropOut(st, k); st.n -= k; if (st.n <= 0) h.arr[h.i] = null;
      h.onChange?.(); this.afterChange(); return true;
    });
    return false;
  }
  afterChange() { this.clickSfx(); this.refresh(); this.drawCursor(); }
  drawCursor() {
    this.bindSlotKeys();
    this.cursorEl._grid = true;   // the carried stack never shows a tooltip of its own
    this.fillSlot(this.cursorEl, this.cursor);
    this.cursorEl.style.display = this.cursor ? 'block' : 'none';
    // the tooltip always describes what is under the pointer now (and hides while a stack is carried)
    const h = this.hoverSlot;
    if (this.cursor) this.hideTip(); else if (h && this.screen) { if (h.arr[h.i]) this.showTip(h.arr[h.i], h.el); else this.hideTip(); }
  }

  // small loose things can be tied together into one slot
  bundleable(st) {
    const d = st && ITEMS[st.id];
    if (!d || st.ench || d.durability || d.name === 'gathered_bundle' || d.bundle || d.ui) return false;
    return (d.isBlock && (d.shape === 'cross' || /flower|sapling|mushroom|fern|grass|reeds/.test(d.name))) || /seeds|petal|stick|feather|string|flint|bone|sugar|wheat|herb/.test(d.name);
  }
  bundleCount(b) { return (b.items || []).reduce((a, x) => a + x.n, 0); }
  isBundle(x) { return !!x && ((BY_NAME.gathered_bundle !== undefined && x.id === BY_NAME.gathered_bundle) || !!ITEMS[x.id]?.bundle); }   // dyed bundles (def.bundle) too
  // put up to the bundle's room (64 things in all) of a loose stack into it; returns how many went in
  bundlePut(b, st) {
    b.items ||= [];
    const room = 64 - this.bundleCount(b), k = Math.min(room, st.n); if (k <= 0) return 0;
    const same = b.items.find(x => x.id === st.id); if (same) same.n += k; else b.items.push({ id: st.id, n: k });
    st.n -= k; return k;
  }
  // pour bundle `from` into bundle `to` (all of it, or only its last stack); emptied stacks leave `from`
  bundleMerge(to, from, one = false) {
    let moved = 0; const list = from.items || [];
    for (let j = list.length - 1; j >= 0; j--) {
      moved += this.bundlePut(to, list[j]);
      if (!list[j].n) list.splice(j, 1);
      if (one || this.bundleCount(to) >= 64) break;
    }
    return moved;
  }
  // returns true if the click was a bundle action. A bundle's tie is not an item: the watchdog counts only
  // what is inside, so a bundle that empties may vanish while every thing in it is conserved.
  bundleClick(arr, i, e) {
    const s = arr[i], c = this.cursor;
    if (BY_NAME.gathered_bundle === undefined) return false;
    const isB = (x) => this.isBundle(x), p = this.game.player;
    const roomy = (b, not) => b && b !== not && isB(b) && this.bundleCount(b) < 64;
    if (e.shiftKey && !c && s && arr === p.inv && this.screen?.own) {
      // shift on a bundle: pour it into the first other bundle in the inventory with room
      if (isB(s)) {
        const to = p.inv.find(b => roomy(b, s)); if (!to) return false;
        this.bundleMerge(to, s); if (!this.bundleCount(s)) arr[i] = null;
        return true;
      }
      // shift on a loose small thing: into a bundle with room (setting, on by default)
      if (this.bundleable(s) && this.game.settings?.bundleAuto !== false) {
        const to = p.inv.find(b => roomy(b)); if (!to) return false;
        this.bundlePut(to, s); if (s.n <= 0) arr[i] = null;
        return true;
      }
      return false;
    }
    if (e.shiftKey) return false;
    if (isB(c) && isB(s)) {
      // held bundle onto a bundle: left pours everything (up to 64), right moves one stack
      if (!this.bundleMerge(s, c, e.button === 2)) return true;
      if (!this.bundleCount(c)) this.cursor = null;
      return true;
    }
    if (e.button === 0 && c && s && this.bundleable(c) && (isB(s) || (this.bundleable(s) && s.id !== c.id))) {
      if (!isB(s)) arr[i] = { id: BY_NAME.gathered_bundle, n: 1, items: [{ id: s.id, n: s.n }] };
      this.bundlePut(arr[i], c); if (c.n <= 0) this.cursor = null;
      return true;
    }
    if (e.button === 0 && isB(c) && s && this.bundleable(s)) { this.bundlePut(c, s); if (s.n <= 0) arr[i] = null; return true; }
    if (e.button === 2 && isB(s) && !c) {          // take the last stack back out
      const last = (s.items || []).pop(); if (last) this.cursor = last;
      if (!s.items?.length) arr[i] = null;
      return true;
    }
    return false;
  }
  // Generic slot click on container arr[i]. filter(stack, i) restricts what goes in.
  // item watchdog: counts every item in open slots + cursor around each click; a drop without a craft is
  // restored on the spot and reported to the server (Leif lost 6 wool on 2026-11-26 and we could not see why)
  countItems(extra = []) {
    let n = 0; const add = (s) => { if (s) n += s.items ? s.items.reduce((a, x) => a + x.n, 0) : s.n; };   // a bundle counts as its contents
    const p = this.game.player; for (const s of p.inv) add(s); for (const s of p.armor || []) add(s); for (const s of p.offhand || []) add(s);
    for (const arr of new Set([...(this.watchArrs || []), ...extra])) if (arr !== p.inv && arr !== p.armor && arr !== p.offhand) for (const s of arr) add(s);
    add(this.cursor); return n;
  }
  // every slot mutation runs inside watch(); meant losses (drops, crafting inputs) are declared through this.lostOk
  watch(label, fn, extra = []) {
    const p = this.game.player, arrs = [p.inv, p.armor, p.offhand, ...(this.watchArrs || []), ...extra].filter((a, k, all) => a && all.indexOf(a) === k);
    const before = this.countItems(extra), copies = arrs.map(a => JSON.parse(JSON.stringify(a))), cur = this.cursor ? JSON.parse(JSON.stringify(this.cursor)) : null;
    const snap = JSON.stringify({ inv: p.inv, cursor: this.cursor });
    const outer = this.lostOk || 0; this.lostOk = 0;
    let r;
    try { r = fn(); } finally {
      const ok = this.lostOk; this.lostOk = outer + ok;
      const after = this.countItems(extra);
      if (after < before - ok && !this.crafting) {
        arrs.forEach((a, k) => { for (let i = 0; i < a.length; i++) a[i] = copies[k][i]; });   // undo: nothing may vanish
        this.cursor = cur; this.lostOk = outer; this.refresh(); this.drawCursor(); this.screen?.redraw?.();
        this.itemLoss = (this.itemLoss || 0) + 1;
        globalThis.fetch?.('/api/errors', { method: 'POST', body: JSON.stringify({ t: Date.now(), kind: 'item-loss', label, before, after, ok, ver: this.game.version, snap }), keepalive: true })?.catch?.(() => {});
        console.log('EW-ERROR item-loss', label, before, '->', after);
      }
    }
    return r;
  }
  clickSlot(arr, i, e, filter, onChange) { return this.watch('click:' + (e.button === 2 ? 'right' : 'left') + (e.shiftKey ? '+shift' : ''), () => this._clickSlot(arr, i, e, filter, onChange), filter?.preview ? [] : [arr]); }   // the clicked array is always watched
  _clickSlot(arr, i, e, filter, onChange) {
    if (filter?.preview) return;
    if (!filter && this.bundleClick(arr, i, e)) { this.clickSfx(); onChange?.(); this.refresh(); this.drawCursor(); return; }
    const s = arr[i], c = this.cursor, fits = st => !filter || filter(st, i);
    const same = (a, b) => a && b && a.id === b.id && !a.ench && !b.ench && !a.dmg && !b.dmg && sameExtra(a, b);
    const max = st => ITEMS[st.id].maxStack || 64;
    if (e.shiftKey && s && this.screen) {
      const p = this.game.player;
      if (this.screen.quickMove) this.screen.quickMove(arr, i);
      else if (arr === p.inv) this.invQuickMove(arr, i, arr, i, false);   // screens without slots of their own (trading, beacon)
      onChange?.(); this.afterChange(); return;
    }
    if (c && !fits(c)) {
      // nothing goes in (output slots, wrong item): the slot's stack may still join the one carried, like classic
      if (!same(s, c) || c.n + s.n > max(c)) return;
      c.n += s.n; arr[i] = null;
    } else if (e.button === 2) {
      if (!c) { if (!s) return; const k = Math.ceil(s.n / 2); this.cursor = { ...s, n: k }; s.n -= k; if (!s.n) arr[i] = null; }
      else if (!s) { arr[i] = { ...c, n: 1 }; c.n--; }
      else if (same(s, c)) { if (s.n >= max(s)) return; s.n++; c.n--; }
      else { arr[i] = c; this.cursor = s; }   // classic: right-click on a different stack swaps them
      if (this.cursor && this.cursor.n <= 0) this.cursor = null;
    } else {
      if (!c) { if (!s) return; this.cursor = s; arr[i] = null; }
      else if (!s) { arr[i] = c; this.cursor = null; }
      else if (same(s, c)) { const k = Math.min(c.n, max(s) - s.n); if (k <= 0) return; s.n += k; c.n -= k; if (!c.n) this.cursor = null; }
      else { arr[i] = c; this.cursor = s; }
    }
    this.clickSfx();
    onChange?.(); this.refresh(); this.drawCursor();
  }
  grid(arr, start, n, cols, filter, onChange, cls = '') {
    const g = $('div', 'grid ' + cls); g.style.gridTemplateColumns = `repeat(${cols}, var(--slot))`;
    if (!filter?.preview) (this.buildArrs ||= new Set()).add(arr);   // previews (anvil result) are not items yet
    const els = [];
    for (let k = 0; k < n; k++) {
      const i = start + k, el = $('div', 'slot');
      el._grid = true; this.fillSlot(el, arr[i]);
      const slot = { arr, i, filter, onChange, el };
      el.onmousedown = (e) => {
        e.preventDefault?.();
        if (filter?.preview) return;
        const p = this.game.player;
        if (e.button === 1) { if (p.mode === 'creative' && arr[i] && !this.cursor) { this.cursor = { ...arr[i], n: ITEMS[arr[i].id].maxStack || 64 }; this.drawCursor(); } return; }
        const now = performance.now();
        // double-click: gather every matching stack onto the cursor (shift: move them all)
        if (e.button === 0 && this.lastClick && this.lastClick.arr === arr && this.lastClick.i === i && now - this.lastClick.t < 300 && this.cursor) {
          this.lastClick = null;
          this.watch('gather', () => this.gather(this.cursor, e.shiftKey));
          onChange?.(); this.afterChange(); return;
        }
        this.lastClick = { arr, i, t: now };
        // a carried stack may become a drag-split; touch taps (synthetic, no mouseup follows) place at once
        if (this.cursor && !e.shiftKey && (e.button === 0 || e.button === 2) && e.isTrusted) { this.drag = { button: e.button, stack: this.cursor, total: this.cursor.n, slots: [slot] }; return; }
        if (e.shiftKey && e.button === 0) this.shiftDrag = true;
        this.clickSlot(arr, i, e, filter, onChange);
      };
      el.onmouseenter = (e) => {
        this.hoverSlot = slot;
        const d = this.drag;
        if (d && d.stack === this.cursor && !d.slots.some(s => s.arr === arr && s.i === i) && d.slots.length < d.total) {
          const st = arr[i], c = d.stack;
          if ((!filter || filter(c, i)) && (!st || (st.id === c.id && !st.ench && !c.ench && !st.dmg && sameExtra(st, c)))) { d.slots.push(slot); this.previewDrag(); }
        }
        if (this.shiftDrag && (e?.buttons & 1) && arr[i]) this.clickSlot(arr, i, { shiftKey: true, button: 0 }, filter, onChange);
        if (!this.drag) this.showTip(arr[i], el);
      };
      el.onmouseleave = () => { if (this.hoverSlot === slot) this.hoverSlot = null; this.hideTip(); };
      // wheel: scroll items one by one toward the other side
      el.onwheel = (e) => { e.preventDefault?.(); if (filter?.preview || this.cursor || !e.deltaY) return; this.watch('wheel', () => this.wheelSlot(slot)); };
      el.oncontextmenu = e => e.preventDefault();
      g.appendChild(el); els.push([el, i]);
    }
    g.redraw = () => els.forEach(([el, i]) => this.fillSlot(el, arr[i]));
    return g;
  }
  wheelSlot({ arr, i, onChange }) {
    const st = arr[i]; if (!st || !this.screen?.quickMove) return;
    const tmp = [{ ...st, n: 1 }]; this.screen.quickMove(tmp, 0, arr, i);
    if (tmp[0] && tmp[0].n > 0) return;   // nowhere to go
    st.n--; if (!st.n) arr[i] = null;
    onChange?.(); this.afterChange();
  }
  // classic drag-split: left spreads the held stack evenly over the slots dragged across, right drops one in each
  previewDrag() { const d = this.drag; d.slots.forEach(s => s.el.classList.add('drag-over')); }
  finishDrag() { return this.watch('drag', () => this._finishDrag(), (this.drag?.slots || []).map(s => s.arr).filter(a => !a.preview)); }
  _finishDrag() {
    const d = this.drag; this.drag = null;
    (globalThis.document?.querySelectorAll?.(".drag-over") || []).forEach(el => el.classList.remove('drag-over'));
    if (!d || d.stack !== this.cursor) return;   // the screen closed or the stack changed hands meanwhile
    if (d.slots.length <= 1) { const s = d.slots[0]; this.clickSlot(s.arr, s.i, { button: d.button, shiftKey: false }, s.filter, s.onChange); return; }
    const c = d.stack, max = ITEMS[c.id].maxStack || 64;
    const per = d.button === 2 ? 1 : Math.max(1, Math.floor(c.n / d.slots.length));
    for (const s of d.slots) {
      if (c.n <= 0) break;
      if (s.filter && !s.filter(c, s.i)) continue;
      const st = s.arr[s.i];
      if (st && !(st.id === c.id && !st.ench && !c.ench && !st.dmg && sameExtra(st, c))) continue;   // changed meanwhile
      const room = st ? max - st.n : max, k = Math.min(per, room, c.n);
      if (k <= 0) continue;
      if (st) st.n += k; else s.arr[s.i] = { ...c, n: k };
      c.n -= k; s.onChange?.();
    }
    if (c.n <= 0) this.cursor = null;
    this.clickSfx(); this.refresh(); this.drawCursor();
  }
  // pull every stack of the cursor's kind from the open screen's slots onto the cursor (or quick-move them all)
  gather(c, move) {
    if (!c) return;
    if (this.isBundle(c)) {   // a bundle on the hand pulls in every other bundle's contents (up to 64)
      for (const arr of [...(this.screen?.pools || []), this.game.player.inv]) for (let i = 0; i < arr.length && this.bundleCount(c) < 64; i++) {
        const b = arr[i]; if (!b || b === c || !this.isBundle(b)) continue;
        this.bundleMerge(c, b); if (!this.bundleCount(b)) arr[i] = null;
      }
      return;
    }
    const max = ITEMS[c.id].maxStack || 64;
    const p = this.game.player, pools = [...(this.screen?.pools || []), p.inv];
    for (const arr of pools) for (let i = 0; i < arr.length && c.n < max; i++) {
      const st = arr[i]; if (!st || st.id !== c.id || st.ench || c.ench || st.dmg || !sameExtra(st, c)) continue;
      const k = Math.min(max - c.n, st.n); c.n += k; st.n -= k; if (!st.n) arr[i] = null;
    }
    if (move && this.screen?.quickMove) { const tmp = [c]; this.screen.quickMove(tmp, 0, p.inv, 0); this.cursor = tmp[0] && tmp[0].n > 0 ? tmp[0] : null; }
  }
  playerInvSection(redraws) {
    const p = this.game.player, sec = $('div', 'inv-main');
    const main = this.grid(p.inv, 9, 27, 9), hot = this.grid(p.inv, 0, 9, 9, null, null, 'hot');
    sec.append($('div', 'label', 'Inventory'), main, hot);
    redraws.push(main.redraw, hot.redraw);
    return sec;
  }
  moveInto(stack, arr, from, to, mergeOnly = false) {
    const max = ITEMS[stack.id].maxStack || 64;
    for (let i = from; i < to && stack.n; i++) { const s = arr[i]; if (s && s !== stack && s.id === stack.id && !s.ench && !stack.ench && !s.dmg && sameExtra(s, stack) && s.n < max) { const k = Math.min(stack.n, max - s.n); s.n += k; stack.n -= k; } }
    if (!mergeOnly) for (let i = from; i < to && stack.n; i++) if (!arr[i]) { arr[i] = { ...stack }; stack.n = 0; }
    return stack.n;
  }

  // how many of this stack the inventory can still take (the way player.give fills it)
  roomFor(st) {
    const max = ITEMS[st.id]?.maxStack || 64, { id, n, ...extra } = st, plain = !Object.keys(extra).length && max > 1;
    let room = 0; for (let i = 0; i < 36; i++) { const s = this.game.player.inv[i]; if (!s) room += max; else if (plain && s.id === id && !s.ench && s.n < max) room += max - s.n; }
    return room;
  }
  // shift-click from the player's own slots (no container): armour to its slot, a shield to the offhand,
  // otherwise between hotbar and main inventory
  invQuickMove(arr, i, src = arr, si = i, armour = true) {
    const p = this.game.player, s = arr[i]; if (!s) return;
    const d = ITEMS[s.id];
    if (armour && src === p.inv) {
      if (d.armor && !p.armor[d.armor.slot]) { p.armor[d.armor.slot] = s; arr[i] = null; this.lastStats = null; return; }
      if (/shield|totem/.test(d.name) && p.offhand && !p.offhand[0]) { p.offhand[0] = s; arr[i] = null; return; }
    }
    const left = src === p.inv ? (si < 9 ? this.moveInto(s, p.inv, 9, 36) : this.moveInto(s, p.inv, 0, 9)) : this.toInv(s);
    if (!left) arr[i] = null;
    if (src === p.armor) this.lastStats = null;
  }
  // into the player's inventory from a container: main inventory first, then the hotbar (merging first everywhere)
  toInv(s) {
    const p = this.game.player; this.moveInto(s, p.inv, 0, 36, true);
    if (s.n) this.moveInto(s, p.inv, 9, 36); if (s.n) this.moveInto(s, p.inv, 0, 9);
    return s.n;
  }

  craftingScreen(size, title) {
    const p = this.game.player, w = size, grid = new Array(w * w).fill(null), out = [null];
    const panel = $('div', 'panel'), redraws = [];
    const top = $('div', 'craft-row');
    const recompute = () => { out[0] = craftResult(grid, w); outEl.redraw(); };   // crafted gear carries its material (stack.mat)
    const g = this.grid(grid, 0, w * w, w, null, recompute);
    const outEl = $('div', 'grid out'); const oslot = this.slotEl(null, 'big'); outEl.appendChild(oslot);
    outEl.redraw = () => this.fillSlot(oslot, out[0]);
    const craftOnce = () => {
      const res = out[0]; if (!res) return null;
      let used = 0;
      for (let i = 0; i < grid.length; i++) if (grid[i]) { grid[i].n--; used++; if (!grid[i].n) grid[i] = null; }
      this.lostOk = (this.lostOk || 0) + used; this.ledger.used += used; this.ledger.made += res.n;
      this.game.events?.emit('craft', res.id, res.n);
      return { ...res, ...(ITEMS[res.id].durability && res.dmg === undefined ? { dmg: 0 } : {}) };
    };
    // the result slot: a click takes one craft onto the hand, shift crafts as many as the inventory can hold
    const take = (e) => this.watch('craft' + (e.shiftKey ? '+shift' : ''), () => {
      if (!out[0]) return;
      if (e.shiftKey) {
        let guard = 64;
        while (out[0] && guard-- && this.roomFor(out[0]) >= out[0].n) { this.giveBack(craftOnce()); recompute(); }
      } else {
        const r = out[0];
        if (this.cursor && (this.cursor.id !== r.id || !sameExtra(this.cursor, { ...r, ...(ITEMS[r.id].durability ? { dmg: 0 } : {}) }) || this.cursor.n + r.n > (ITEMS[r.id].maxStack || 64))) return;
        const made = craftOnce();
        if (this.cursor) this.cursor.n += made.n; else this.cursor = made;
        recompute();
      }
      this.clickSfx(); g.redraw(); this.refresh(); this.drawCursor();
    });
    oslot.onmousedown = (e) => { e.preventDefault?.(); if (e.button !== 1) take(e); };
    top.append(g, $('div', 'arrow', '&#10140;'), outEl);
    redraws.push(g.redraw, outEl.redraw);
    let armorSec = null;
    if (size === 2) {
      // each armour slot takes only its own piece (also for drags, number keys and shift-clicks)
      armorSec = this.grid(p.armor, 0, 4, 1, (s, k) => ITEMS[s.id].armor?.slot === k, () => { this.lastStats = null; }, 'armor-col');
      [...armorSec.children].forEach(el => el.classList.add('armor-slot'));
      redraws.push(armorSec.redraw);
      const off = this.grid(p.offhand, 0, 1, 1, null, null, 'offhand');
      redraws.push(off.redraw); armorSec.appendChild(off);
    }
    const head = $('div', 'craft-head');
    if (armorSec) { const pv = $('div', 'avatar'); pv.innerHTML = `<div class="av-head"></div><div class="av-body"></div><div class="av-legs"></div>`; head.append(armorSec, pv); }
    const craftBox = $('div', 'craft-box'); craftBox.append($('div', 'label', title), top); head.appendChild(craftBox);
    // recipe book: only what you have crafted yourself appears; a click lays it out from your inventory
    const bookBtn = $('div', 'slot book-btn'); bookBtn.appendChild(Object.assign($('img'), { src: this.icon(BY_NAME.book) }));
    const book = $('div', 'recipe-book hidden');
    const fits = (r) => r.shapeless ? r.shapeless.length <= w * w : r.pattern.length <= w && Math.max(...r.pattern.map(x => x.length)) <= w;
    const drawBook = () => {
      book.innerHTML = '';
      const known = p.known || new Set(), seen = new Set();
      for (const r of RECIPES) {
        if (!known.has(r.out) || seen.has(r.out + ':' + (r.pattern || r.shapeless).join()) || !fits(r)) continue;
        seen.add(r.out + ':' + (r.pattern || r.shapeless).join());
        const el = this.slotEl({ id: r.out, n: r.n });
        el.classList.toggle('cant', !this.canLayOut(r, w));
        el.onmousedown = (e) => { e.preventDefault(); this.watch('book', () => this.layOut(r, grid, w)); recompute(); g.redraw(); this.refresh(); this.clickSfx(); };
        book.appendChild(el);
      }
    };
    bookBtn.onmousedown = (e) => { e.preventDefault(); book.classList.toggle('hidden'); drawBook(); this.clickSfx(); };
    head.appendChild(bookBtn);
    panel.append(head, book, this.playerInvSection(redraws));
    if (size === 2 && p.mode === 'creative') {   // back to the creative tabs
      const b = $('div', 'slot book-btn creative-btn'); b.appendChild(Object.assign($('img'), { src: this.icon(BY_NAME.grass ?? 1) }));
      b.onmousedown = (e) => { e.preventDefault(); this.creativeScreen(); }; head.appendChild(b);
    }
    const scr = this.show(panel);
    scr.redraw = () => redraws.forEach(f => f());
    scr.quickMove = (arr, i, src = arr, si = i) => {
      const s = arr[i]; if (!s) return;
      if (src === p.inv) this.invQuickMove(arr, i, src, si, size === 2);
      else { const left = this.toInv(s); if (!left) arr[i] = null; if (src === grid) recompute(); if (src === p.armor) this.lastStats = null; }
    };
    scr.own = size === 2;   // the player's own inventory (bundle shortcuts)
    scr.onClose = () => { for (let i = 0; i < grid.length; i++) { const s = grid[i]; grid[i] = null; this.giveBack(s); } };
  }
  inventory() { if (this.game.player.mode === 'creative') this.creativeScreen(); else this.craftingScreen(2, 'Crafting'); }
  // first id of each key that the player actually holds enough of; null when the recipe cannot be laid out
  recipePlan(r, w) {
    const inv = this.game.player.inv, have = {};
    for (const s of inv) if (s && !s.ench) have[s.id] = (have[s.id] || 0) + s.n;
    const need = [];
    if (r.shapeless) r.shapeless.forEach((k, i) => need.push([i % w, Math.floor(i / w), k]));
    else r.pattern.forEach((row, y) => [...row].forEach((ch, x) => { if (ch !== ' ') need.push([x, y, r.key[ch]]); }));
    const plan = [];
    for (const [x, y, k] of need) {
      const opts = Array.isArray(k) ? k : [k];
      const id = opts.find(o => (have[o] || 0) > 0);
      if (id === undefined) return null;
      have[id]--; plan.push([x, y, id]);
    }
    return plan;
  }
  canLayOut(r, w) { return !!this.recipePlan(r, w); }
  layOut(r, grid, w) {
    const p = this.game.player;
    for (let i = 0; i < grid.length; i++) if (grid[i]) { const st = grid[i]; grid[i] = null; this.giveBack(st); }
    const plan = this.recipePlan(r, w); if (!plan) return;
    for (const [x, y, id] of plan) { p.take(id, 1); const i = y * w + x; if (grid[i]) grid[i].n++; else grid[i] = { id, n: 1 }; }
  }

  // one chest (27 slots) or a double chest: stores = [left, right], each the 27 slots of its own block entity
  chestScreen(contents, title = 'Chest') {
    const stores = Array.isArray(contents[0]) ? contents : [contents];
    const panel = $('div', 'panel' + (stores.length > 1 ? ' double-chest' : '')), redraws = [];
    const gs = stores.map(arr => this.grid(arr, 0, arr.length, 9, null, null, 'chest-part'));
    redraws.push(...gs.map(g => g.redraw));
    panel.append($('div', 'label', title), ...gs, this.playerInvSection(redraws));
    const scr = this.show(panel);
    scr.redraw = () => redraws.forEach(f => f());
    scr.pools = stores;   // double-click gathers from the chest too
    // into the chest: top up matching stacks in both halves first, then the first free slot (left half first)
    const intoChest = (s) => { for (const a of stores) this.moveInto(s, a, 0, a.length, true); for (const a of stores) if (s.n) this.moveInto(s, a, 0, a.length); return s.n; };
    scr.quickMove = (arr, i, src = arr) => { const s = arr[i]; if (!s) return; const left = stores.includes(src) ? this.toInv(s) : intoChest(s); if (!left) arr[i] = null; };
    this.game.audio.play('chest');
  }

  kilnScreen(k) {
    const panel = $('div', 'panel'), redraws = [], p = this.game.player;
    const slots = k.slots;
    const inG = this.grid(slots, 0, 1, 1), fuelG = this.grid(slots, 1, 1, 1, s => FUEL[s.id] !== undefined), outG = this.grid(slots, 2, 1, 1, OUT, () => payXp());
    // stored smelting XP is paid out as the output is taken (share of the stack taken)
    let had = slots[2]?.n || 0;
    const payXp = () => { const now = slots[2]?.n || 0; if (now < had && k.xp) { const x = now ? Math.floor(k.xp * (had - now) / had) : k.xp; if (x > 0) { (this.game.xpOrbs ? this.game.xpOrbs(x) : p.addXp(x)); k.xp -= x; } } had = now; };
    const flame = $('div', 'flame'), prog = $('div', 'prog');
    const mid = $('div', 'kiln-mid');
    const col = $('div', 'kiln-col'); col.append(inG, flame, fuelG);
    mid.append(col, prog, outG);
    // fuel left as a flame that burns down, cooking as an arrow that fills; both glow while the kiln works
    const gauges = () => {
      if ((slots[2]?.n || 0) > had) had = slots[2].n;
      const f = k.burnMax ? Math.max(0, Math.min(1, k.burn / k.burnMax)) : 0, pr = Math.max(0, Math.min(1, k.progress / 200));
      flame.style.setProperty('--f', f); prog.style.setProperty('--p', pr);
      flame.classList.toggle('lit', f > 0); prog.classList.toggle('lit', pr > 0);
    };
    redraws.push(inG.redraw, fuelG.redraw, outG.redraw, gauges);
    panel.append($('div', 'label', 'Kiln'), mid, this.playerInvSection(redraws));
    const scr = this.show(panel);
    scr.redraw = () => redraws.forEach(f => f());
    // per frame: the gauges move; the slots are redrawn only when the kiln changed them (keeps hover and tooltips)
    let sig = '';
    scr.tick = () => { gauges(); const n = JSON.stringify(slots); if (n !== sig) { sig = n; inG.redraw(); fuelG.redraw(); outG.redraw(); } };
    scr.quickMove = (arr, i, src = arr, si = i) => {
      const s = arr[i]; if (!s) return; let left;
      if (src === slots) { left = this.toInv(s); if (!left) arr[i] = null; if (si === 2) payXp(); return; }
      if (SMELT[s.id] !== undefined) left = this.moveInto(s, slots, 0, 1);
      else if (FUEL[s.id] !== undefined) left = this.moveInto(s, slots, 1, 2);
      else return this.invQuickMove(arr, i, src, si, false);   // neither: hotbar <-> main, like classic
      if (!left) arr[i] = null;
    };
  }

  enchantScreen(bookshelves) {
    const panel = $('div', 'panel'), redraws = [], p = this.game.player, g = this.game;
    // classic ring count (2 away, two high, open space between); main.js passes its own count as a fallback
    const hit = g.target?.()?.hit;
    if (hit && g.world && ITEMS[g.world.get(hit.x, hit.y, hit.z)]?.ui === 'enchant')
      bookshelves = countBookshelves((x, y, z) => g.world.get(x, y, z), hit.x, hit.y, hit.z, id => id === B.bookshelf, id => id === 0 || !!BLOCKS[id]?.replaceable);
    const slots = [null, null];
    let offers = [];
    const opts = $('div', 'ench-opts');
    const lapIcon = this.icon(B.azurite);
    const reroll = () => {
      if (slots[0]) migrateStack(slots[0]);
      // the stack (its material sets enchantability) and the place's aura field (home-aura builder)
      const field = hit && g.aura?.at ? enchantFieldAt(g, hit.x, hit.y + 1, hit.z) : null;   // the field and the base around the table
      offers = slots[0] && !slots[0].ench ? rollEnchants(slots[0], bookshelves, g.enchantSeed, field) : [];
      opts.innerHTML = '';
      for (let k = 0; k < 3; k++) {
        const o = offers.find(x => x.slot === k);
        if (!o) { opts.appendChild($('div', 'ench-btn off', '<span class="glyphs">&nbsp;</span>')); continue; }
        const can = p.mode === 'creative' || (p.level >= o.level && (slots[1]?.n || 0) >= o.cost);
        const lap = `<img src="${lapIcon}" style="height:1em;image-rendering:pixelated;vertical-align:middle">`.repeat(o.cost);
        const b = $('button', 'ench-btn' + (can ? '' : ' off'), `<span class="glyphs">${o.glyphs}</span><span class="en"></span><span class="lap">${lap}</span><span class="cost">${o.level}</span>`);
        // the classic clue: one of the enchantments that will come, named only if this player has met it
        const h = o.hint, known = p.knownEnch?.has(h.key);
        const clue = `${sigil(h.key)} ${known ? esc(enchantName(h.key, h.lvl)) : '???' + (ENCH_BY_KEY[h.key]?.max > 1 ? ' ' + roman(h.lvl) : '')} ?`;
        const en = b.querySelector('.en');
        b.onmouseenter = () => { en.innerHTML = clue; }; b.onmouseleave = () => { en.innerHTML = ''; };
        b.onclick = () => {
          if (!can || !slots[0]) return;
          slots[0] = applyOffer(slots[0], o, BY_NAME.enchanted_book);
          if (p.mode !== 'creative') { p.level -= o.cost; slots[1].n -= o.cost; if (!slots[1].n) slots[1] = null; }
          g.enchantSeed = nextSeed(g.enchantSeed);
          for (const ek in slots[0].ench) p.knownEnch?.add(ek);
          g.audio.play('enchant'); g.events.emit('flag', 'enchanted');
          reroll(); scr.redraw(); this.refresh();
        };
        opts.appendChild(b);
      }
    };
    const itemG = this.grid(slots, 0, 1, 1, s => enchantability(ITEMS[s.id]) > 0 || ITEMS[s.id].name === 'enchanted_book', reroll);
    const lapG = this.grid(slots, 1, 1, 1, s => s.id === B.azurite, reroll);
    const shelf = $('div', 'dim', `<img src="${this.icon(B.bookshelf)}" style="height:1.4em;image-rendering:pixelated;vertical-align:middle"> ${bookshelves}`);
    const row = $('div', 'ench-row'); const left = $('div', 'ench-left'); left.append(itemG, lapG); row.append(left, opts);
    redraws.push(itemG.redraw, lapG.redraw);
    panel.append(shelf, row, this.playerInvSection(redraws));
    const scr = this.show(panel);
    scr.redraw = () => redraws.forEach(f => f());
    scr.quickMove = (arr, i, src = arr) => {
      const s = arr[i]; if (!s) return; let l;
      if (src === slots) l = this.toInv(s);
      else if (s.id === B.azurite) l = this.moveInto(s, slots, 1, 2);
      else if (enchantability(ITEMS[s.id]) > 0 || ITEMS[s.id].name === 'enchanted_book') { if (slots[0]) return; slots[0] = { ...s, n: 1 }; s.n--; l = s.n; }   // one item at a time
      else return this.invQuickMove(arr, i, src, i, false);
      if (!l) arr[i] = null; reroll();
    };
    scr.onClose = () => { for (const s of slots) this.giveBack(s); };
    reroll();
  }

  // two inputs and a name; the price is in levels and only shows as a number (X: too expensive)
  anvilScreen() {
    const g = this.game, p = g.player, panel = $('div', 'panel'), redraws = [];
    const slots = [null, null], out = [null];
    let res = null;
    const name = $('input', 'anvil-name'); name.maxLength = 30; name.addEventListener('keydown', e => { if (e.key !== 'Escape') e.stopPropagation(); });   // Esc still closes
    const cost = $('div', 'anvil-cost');
    const recompute = () => {
      for (const s of slots) migrateStack(s);
      res = slots[0] ? anvilCombine(slots[0], slots[1], name.value === (slots[0].name || '') ? undefined : name.value, p.mode === 'creative') : null;
      out[0] = res && !res.tooExpensive && (p.level >= res.cost || p.mode === 'creative') ? res.result : null;
      cost.textContent = res ? (res.tooExpensive ? '✕' : res.cost) : '';
      cost.className = 'anvil-cost' + (res && (res.tooExpensive || (p.level < res.cost && p.mode !== 'creative')) ? ' bad' : '');
      outG.redraw();
    };
    name.oninput = recompute;
    const a = this.grid(slots, 0, 1, 1, null, () => { if (slots[0] && !name.value) name.value = slots[0].name || ''; recompute(); });
    const b = this.grid(slots, 1, 1, 1, null, recompute);
    const outG = this.grid(out, 0, 1, 1, PREVIEW);
    // the result is taken onto the hand (shift: straight into the inventory); inputs are used up
    [...outG.children][0].onmousedown = (e) => {
      e.preventDefault?.(); if (!out[0] || e.button === 1 || this.cursor || (e.shiftKey && this.roomFor(out[0]) < out[0].n)) return;
      this.watch('anvil', () => {
        const r = out[0], mended = (r.dmg ?? 0) < (slots[0]?.dmg ?? 0), used = (slots[0]?.n || 0) + (slots[1] ? Math.min(slots[1].n, res.use || 0) : 0);
        this.lostOk = (this.lostOk || 0) + used; this.ledger.used += used; this.ledger.made += r.n;
        if (p.mode !== 'creative') p.level -= res.cost;
        slots[0] = null;
        if (slots[1]) { slots[1].n -= res.use; if (slots[1].n <= 0) slots[1] = null; }
        out[0] = null;
        if (mended && g.aura?.at) imbue(r, g.aura.at(p.pos.x, p.pos.y + 1, p.pos.z), 0.5);   // mended here: takes a little of the place
        if (e.shiftKey) this.giveBack(r); else this.cursor = r;
      });
      name.value = ''; g.audio.play('enchant'); g.events.emit('anvil');
      a.redraw(); b.redraw(); recompute(); this.drawCursor(); this.refresh();
    };
    const row = $('div', 'craft-row'); row.append(a, $('div', 'arrow', '+'), b, $('div', 'arrow', '&#10140;'), outG, cost);
    redraws.push(a.redraw, b.redraw, outG.redraw);
    panel.append(name, row, this.playerInvSection(redraws));
    const scr = this.show(panel);
    scr.redraw = () => redraws.forEach(f => f());
    scr.quickMove = (arr, i, src = arr) => { const st = arr[i]; if (!st) return; const l = src === slots ? this.toInv(st) : this.moveInto(st, slots, slots[0] ? 1 : 0, 2); if (!l) arr[i] = null; recompute(); };
    scr.onClose = () => { for (const st of slots) this.giveBack(st); };
  }
  // two of the same (merge + repair) or one: every enchantment but curses comes off, some experience comes back
  grindstoneScreen() {
    const g = this.game, p = g.player, panel = $('div', 'panel'), redraws = [];
    const slots = [null, null], out = [null];
    let res = null;
    const recompute = () => { for (const s of slots) migrateStack(s); res = slots[0] || slots[1] ? grind(slots[0], slots[1]) : null; out[0] = res?.result || null; outG.redraw(); };
    const ok = s => !!s.ench || !!ITEMS[s.id]?.durability;
    const inA = this.grid(slots, 0, 1, 1, ok, recompute), inB = this.grid(slots, 1, 1, 1, ok, recompute);
    const outG = this.grid(out, 0, 1, 1, PREVIEW);
    [...outG.children][0].onmousedown = (e) => {
      e.preventDefault?.(); if (!out[0] || e.button === 1 || this.cursor || (e.shiftKey && this.roomFor(out[0]) < out[0].n)) return;
      this.watch('grind', () => {
        const r = out[0]; let used = 0;
        for (let k = 0; k < 2; k++) if (slots[k]) { slots[k].n -= 1; used++; if (slots[k].n <= 0) slots[k] = null; }
        this.lostOk = (this.lostOk || 0) + used; this.ledger.used += used; this.ledger.made += r.n;
        out[0] = null;
        if (e.shiftKey) this.giveBack(r); else this.cursor = r;
      });
      if (res.xp) (this.game.xpOrbs ? this.game.xpOrbs(res.xp) : p.addXp(res.xp));
      g.audio.play('kiln'); g.events.emit('grind');
      inA.redraw(); inB.redraw(); recompute(); this.drawCursor(); this.refresh();
    };
    const col = $('div', 'ench-left'); col.style.flexDirection = 'column'; col.append(inA, inB);
    const row = $('div', 'craft-row'); row.append(col, $('div', 'arrow', '&#10140;'), outG);
    redraws.push(inA.redraw, inB.redraw, outG.redraw);
    panel.append(row, this.playerInvSection(redraws));
    const scr = this.show(panel);
    scr.redraw = () => redraws.forEach(f => f());
    scr.quickMove = (arr, i, src = arr) => { const st = arr[i]; if (!st) return; const l = src === slots ? this.toInv(st) : ok(st) ? this.moveInto(st, slots, slots[0] ? 1 : 0, 2) : st.n; if (!l) arr[i] = null; recompute(); };
    scr.onClose = () => { for (const st of slots) this.giveBack(st); };
  }
  // no words from the folk: just what they want and what they give
  tradeScreen(v) {
    const g = this.game, p = g.player, panel = $('div', 'panel trade'), redraws = [];
    const list = $('div', 'trade-list');
    const draw = () => {
      list.innerHTML = '';
      v.offers.forEach((o) => {
        const cost = price(o, v.rep || 0), out = o.uses >= o.max;
        const row = $('div', 'trade-row' + (out ? ' out' : ''));
        row.append(this.slotEl({ id: o.give.id, n: cost }), ...(o.give2 ? [this.slotEl(o.give2)] : []), $('div', 'arrow', out ? '&#10006;' : '&#10140;'), this.slotEl(o.take));
        row.onclick = () => {
          if (out || p.count(o.give.id) < cost || (o.give2 && p.count(o.give2.id) < o.give2.n)) { g.audio.play('click'); return; }
          p.take(o.give.id, cost); if (o.give2) p.take(o.give2.id, o.give2.n);
          const ench = o.take.ench ?? o.ench;   // offers keep the enchantment on the item (or on the offer, older saves)
          this.giveBack(migrateStack({ ...o.take, ...(ench ? { ench: { ...ench } } : {}) }));
          o.uses++; v.xp = (v.xp || 0) + o.xp; v.rep = (v.rep || 0) + 1; { const tx = 3 + Math.floor(Math.random() * 4); this.game.xpOrbs ? this.game.xpOrbs(tx) : p.addXp(tx); }   // classic: 3-6 XP per trade
          g.events.emit('trade', v, o);
          g.entities.villagerLevel?.(v);
          g.audio.play('pop'); draw(); this.refresh();
        };
        list.appendChild(row);
      });
      const bar = $('div', 'trade-xp'), fill = $('div'); fill.style.width = Math.min(100, ((v.xp || 0) / ([10, 70, 150, 250, 250][v.tier] || 250)) * 100) + '%'; bar.appendChild(fill); list.prepend(bar);
    };
    draw();
    panel.append(list, this.playerInvSection(redraws));
    const scr = this.show(panel);
    scr.redraw = () => { redraws.forEach(f => f()); };
    g.audio.mob('villager', 'idle', 1);
  }

  // powers as glyphs; one ingot or gem pays for the choice
  beaconScreen(be, lv) {
    const g = this.game, p = g.player, panel = $('div', 'panel beacon-ui'), redraws = [];
    const pay = [null];
    const tiers = [['swift', 'haste'], ['ward', 'leap'], ['might'], ['mend']];
    let pick = be.primary, pick2 = be.secondary;
    const rows = $('div', 'beacon-rows');
    const draw = () => {
      rows.innerHTML = '';
      tiers.forEach((list, i) => {
        const row = $('div', 'beacon-row' + (i < lv ? '' : ' off'));
        for (const n of list) {
          const b = $('button', 'beacon-fx' + ((i < 3 ? pick : pick2) === n ? ' on' : ''), EFFECTS[n].glyph);
          b.style.color = EFFECTS[n].color;
          b.onclick = () => { if (i >= lv) return; if (i < 3) pick = n; else pick2 = n; g.audio.play('click'); draw(); };
          row.appendChild(b);
        }
        if (i === 3 && pick && lv >= 4) { const b = $('button', 'beacon-fx' + (pick2 === pick ? ' on' : ''), EFFECTS[pick].glyph + EFFECTS[pick].glyph); b.style.color = EFFECTS[pick].color; b.onclick = () => { pick2 = pick; draw(); }; row.appendChild(b); }
        rows.appendChild(row);
      });
    };
    const payG = this.grid(pay, 0, 1, 1, s => [BY_NAME.iron_ingot, BY_NAME.gold_ingot, BY_NAME.skycrystal, BY_NAME.lumen_shard].includes(s.id));
    const ok = $('button', 'btn small', '&#10003;');
    ok.onclick = () => {
      if (!pay[0] || !pick) { g.audio.play('click'); return; }
      pay[0].n--; if (!pay[0].n) pay[0] = null;
      be.primary = pick; be.secondary = lv >= 4 ? pick2 : null;
      g.audio.play('enchant'); g.tickBeacons(); this.close();
    };
    draw(); redraws.push(payG.redraw);
    const foot = $('div', 'craft-row'); foot.append(payG, ok);
    panel.append(rows, foot, this.playerInvSection(redraws));
    const scr = this.show(panel);
    scr.redraw = () => redraws.forEach(f => f());
    scr.onClose = () => this.giveBack(pay[0]);
  }

  // creative: icon tabs by kind, a search tab, the survival inventory tab; no words
  creativeScreen() {
    const panel = $('div', 'panel wide creative-ui'), p = this.game.player, redraws = [];
    const search = $('input', 'search'); search.placeholder = '⌕'; search.spellcheck = false;
    const list = $('div', 'grid creative'); list.style.gridTemplateColumns = 'repeat(9, var(--slot))';
    const tabs = $('div', 'ctabs');
    const all = Object.keys(ITEMS).map(Number).filter(id => { const d = ITEMS[id]; return d && !d.hidden && id !== 0 && d.name !== 'water' && d.name !== 'lava' && !d.name.endsWith('portal'); });
    this.creativeTab ??= 0;
    const tabEls = [];
    const fill = () => {
      list.innerHTML = '';
      const q = search.value.trim().toLowerCase(), t = this.creativeTab, test = TABS[t]?.[1];
      tabEls.forEach((el, k) => el.classList.toggle('on', k === t));
      for (const id of all) {
        const d = ITEMS[id];
        if (q ? !(d.display.toLowerCase().includes(q) || d.name.includes(q)) : test && !test(d)) continue;
        const el = this.slotEl({ id, n: 1 });
        el.onmousedown = (e) => {
          e.preventDefault?.();
          const max = d.maxStack || 64, c = this.cursor;
          // classic: a click with a stack in hand throws it away, unless it is the same thing (then one more)
          if (c && !e.shiftKey) { if (c.id === id && !c.ench && e.button !== 2) c.n = Math.min(max, c.n + 1); else this.cursor = null; }
          else if (e.shiftKey) { this.cursor = null; this.moveInto({ id, n: max, ...(d.durability ? { dmg: 0 } : {}) }, p.inv, 0, 36); this.refresh(); }   // a full stack straight into the inventory
          else this.cursor = { id, n: e.button === 1 ? max : 1, ...(d.durability ? { dmg: 0 } : {}) };
          this.clickSfx(); this.drawCursor(); this.hideTip();
        };
        const enter = el.onmouseenter; el.onmouseenter = () => { this.paletteHover = id; enter(); };
        const leave = el.onmouseleave; el.onmouseleave = () => { if (this.paletteHover === id) this.paletteHover = null; leave(); };
        list.appendChild(el);
      }
    };
    const tab = (iconId, onPick) => { const el = $('div', 'slot ctab'); el._grid = true; el.appendChild(Object.assign($('img'), { src: this.icon(iconId) })); el.onmousedown = (e) => { e.preventDefault?.(); onPick(); this.clickSfx(); }; tabs.appendChild(el); return el; };
    TABS.forEach(([n], k) => tabEls.push(tab(BY_NAME[n] ?? 1, () => { this.creativeTab = k; search.value = ''; fill(); })));
    tabEls.push(tab(BY_NAME.book ?? 1, () => { this.creativeTab = TABS.length; fill(); setTimeout(() => search.focus?.(), 0); }));   // search: everything
    tab(BY_NAME.chest ?? 1, () => this.craftingScreen(2, 'Crafting')).classList.add('inv-tab');   // armour, offhand, crafting
    search.addEventListener('keydown', e => { if (e.key !== 'Escape') e.stopPropagation(); });   // Esc still closes
    search.oninput = () => { if (search.value) { this.creativeTab = TABS.length; } fill(); };
    fill();
    const trash = $('div', 'slot trash', glyph('bin'));
    trash._grid = true;
    trash.onmousedown = (e) => { e.preventDefault?.(); if (e.shiftKey && !this.cursor) { for (let i = 0; i < 36; i++) p.inv[i] = null; this.refresh(); } this.cursor = null; this.clickSfx(); this.drawCursor(); };   // shift: clear all
    const foot = $('div', 'creative-foot'); foot.append(this.playerInvSection(redraws), trash);
    panel.append(tabs, search, list, foot);
    const scr = this.show(panel);
    scr.own = true;
    scr.redraw = () => redraws.forEach(f => f());
    scr.quickMove = (arr, i, src = arr, si = i) => this.invQuickMove(arr, i, src, si, true);
    // number keys over a palette item put a full stack in that hotbar slot
    scr.paletteKey = (e) => {
      const id = this.paletteHover; if (id == null || !/^Digit[1-9]$/.test(e.code)) return false;
      const d = ITEMS[id]; p.inv[+e.code.slice(5) - 1] = { id, n: d.maxStack || 64, ...(d.durability ? { dmg: 0 } : {}) }; this.afterChange(); return true;
    };
    scr.onClose = () => { this.paletteHover = null; };
  }

  loreScreen(L, key) {
    L = { title: L?.title || 'Inscription', text: L?.pages || L?.text || ['The words are worn away.'] };
    const panel = $('div', 'panel book');
    let page = 0;
    const body = $('div', 'page'), nav = $('div', 'book-nav');
    const draw = () => {
      body.innerHTML = `<div class="book-title">${esc(L.title)}</div><p>${esc(L.text[page])}</p><div class="pg">${page + 1} / ${L.text.length}</div>`;
      prev.disabled = page === 0; next.textContent = page === L.text.length - 1 ? 'Close' : 'Next';
    };
    const prev = $('button', 'btn small', 'Back'), next = $('button', 'btn small', 'Next');
    prev.onclick = () => { page--; draw(); this.game.audio.play('click'); };
    next.onclick = () => { if (page === L.text.length - 1) this.close(); else { page++; draw(); this.game.audio.play('click'); } };
    nav.append(prev, next); panel.append(body, nav);
    this.show(panel); draw();
    this.game.events.emit('lore', key);
  }

  // ---------- menus ----------
  // the name, nothing else; a click continues the last world (or quietly begins one)
  // classic front page: tiled block texture, the glowing name on top, plain pixel text, click to enter
  title(worlds, onPlay) {
    this.hud.style.display = 'none';
    const el = $('div', 'title-screen classic');
    const atlas = this.game.atlasCanvas, t = document.createElement('canvas'); t.width = t.height = 64;
    const g = t.getContext('2d'); g.imageSmoothingEnabled = false;
    const tile = (BY_NAME.cobblestone ?? 4), tx = (tile % COLS) * TILE, ty = Math.floor(tile / COLS) * TILE;
    g.drawImage(atlas, tx, ty, 16, 16, 0, 0, 64, 64); g.fillStyle = 'rgba(0,0,0,0.55)'; g.fillRect(0, 0, 64, 64);
    el.style.backgroundImage = `url(${t.toDataURL()})`;
    el.innerHTML = `<div class="logo">EMBERWILD</div><div class="title-hint">${esc(worlds[0]?.name || 'New World')}</div><div class="title-ver">${esc(this.game.version)}</div>`;
    // a new world may be begun hardcore: one life, hard, the end is spectating (a skull, lit when on)
    let hard = false;
    if (!worlds[0]) {
      const hc = $('div', 'title-hardcore', glyph('skull'));
      hc.onclick = (e) => { e.stopPropagation?.(); hard = !hard; hc.classList.toggle('on', hard); this.clickSfx(); };
      el.appendChild(hc);
    }
    el.onclick = () => {
      const w = worlds[0] || { name: 'Emberwild', seed: String((Math.random() * 1e9) | 0), mode: 'survival', isNew: true };
      if (w.isNew && hard) { w.hardcore = true; RULES.newHardcore = true; }   // rules.js load() picks it up for the fresh world
      onPlay(w);
    };
    this.show(el, { dark: true, titleScreen: true });
  }
  pause() {
    const box = $('div', 'panel menu');
    const b = (t, f, cls = '') => { const x = $('button', 'btn ' + cls, t); x.onclick = f; box.appendChild(x); return x; };
    b('Return', () => this.close());
    b('Options', () => this.settings(() => this.pause()));
    b(glyph('full'), () => { this.game.toggleFullscreen(); }, 'glyph-btn');
    b('Leave', () => this.game.quitToTitle());
    this.show(box, { dark: true, pause: true });
  }
  modsScreen() {
    const box = $('div', 'panel menu wide'), m = this.game.mods;
    box.appendChild($('div', 'label center', 'Mods (hot reload)'));
    const list = $('div', 'mod-list');
    const draw = () => {
      list.innerHTML = '';
      for (const [f, info] of m.loaded) list.appendChild($('div', 'mod-row', `<b>${esc(f)}</b> <span class="dim">v${info.version} &middot; loaded ${new Date(info.at).toLocaleTimeString()} &middot; ${info.blocks} blocks, ${info.recipes} recipes</span>${info.error ? `<div class="err">${esc(info.error)}</div>` : ''}`));
      for (const [f, err] of m.errors) list.appendChild($('div', 'mod-row', `<b>${esc(f)}</b><div class="err">${esc(err)}</div>`));
      if (!m.loaded.size && !m.errors.size) list.innerHTML = '<div class="dim">No mods in /mods/index.json</div>';
    };
    draw();
    box.append(list, $('div', 'dim', 'Drop a .js file into mods/ and list it in mods/index.json. Changes are picked up within 2 seconds while you play.'));
    const r = $('button', 'btn', 'Reload all now'); r.onclick = async () => { await m.poll(true); draw(); };
    const back = $('button', 'btn', 'Done'); back.onclick = () => this.pause();
    box.append(r, back);
    this.show(box, { dark: true, back: () => this.pause() });
  }
  settings(back) {
    const g = this.game, s = g.settings;
    const box = $('div', 'panel menu wide');
    box.appendChild($('div', 'label center', 'Options'));
    const slider = (label, key, min, max, step, fmt) => {
      const row = $('div', 'opt'); const lab = $('span', '', ''); const inp = $('input'); inp.type = 'range'; inp.min = min; inp.max = max; inp.step = step; inp.value = s[key];
      const upd = () => (lab.textContent = `${label}: ${fmt ? fmt(+inp.value) : inp.value}`);
      inp.oninput = () => { s[key] = +inp.value; upd(); g.applySettings(); };
      upd(); row.append(lab, inp); box.appendChild(row);
    };
    slider('Resolution', 'scale', 0.5, 2, 0.25, v => Math.round(v * 100) + '%');
    slider('Render Distance', 'rd', 3, 16, 1, v => v + ' chunks');
    slider('FOV', 'fov', 50, 110, 1);
    slider('Mouse Sensitivity', 'sens', 0.2, 3, 0.05, v => Math.round(v * 100) + '%');
    slider('Sound', 'vol', 0, 1, 0.05, v => Math.round(v * 100) + '%');
    slider('Music', 'music', 0, 1, 0.05, v => Math.round(v * 100) + '%');
    // classic brightness steps by name (World.BRIGHTNESS); the engine reads settings.brightness every frame
    if (typeof s.brightness !== 'number') s.brightness = 0.3;
    const BR = g.world?.constructor?.BRIGHTNESS || [['Moody', 0], ['Dim', 0.3], ['Normal', 0.55], ['Bright', 1]];
    slider('Brightness', 'brightness', 0, 1, 0.05, v => BR.reduce((a, b) => (Math.abs(b[1] - v) < Math.abs(a[1] - v) ? b : a))[0]);
    slider('Vibrance', 'vibrance', 0.8, 1.8, 0.05, v => Math.round(v * 100) + '%');
    { const looks = ['classic', 'warm', 'cold'], x = $('button', 'btn', ''); const u = () => (x.textContent = `Look: ${(s.look || 'classic')[0].toUpperCase() + (s.look || 'classic').slice(1)}`);
      x.onclick = () => { s.look = looks[(looks.indexOf(s.look || 'classic') + 1) % looks.length]; u(); g.applySettings(); }; u(); box.appendChild(x); }   // colour grade preset (post.js LOOKS)
    slider('Bloom (glow)', 'bloom', 0, 1.5, 0.05, v => Math.round(v * 100) + '%');
    // classic steps: Auto (0: the largest whole scale that fits the window) and 1..the largest that fits
    slider('GUI Scale', 'gui', 0, g.touch ? 4 : this.maxGui(), g.touch ? 0.5 : 1, v => v || '~');
    const tog = (label, key, def = false) => { const x = $('button', 'btn', ''); const on = () => (s[key] ?? def); const u = () => (x.textContent = `${label}: ${on() ? 'ON' : 'OFF'}`); x.onclick = () => { s[key] = !on(); u(); g.applySettings(); this.applyAccess(); this.clickSfx(); }; u(); box.appendChild(x); };
    if (!g.mobile) {   // desktop frame cap (main.js frameCap / perf.js FramePacer); mobile has its own slider
      const C = [30, 45, 60, 0], x = $('button', 'btn', ''), cur = () => s.fpsCap ?? 45;
      const u = () => (x.textContent = `Frame Cap: ${cur() ? cur() + ' fps' : 'OFF'}`);
      x.onclick = () => { s.fpsCap = C[(C.indexOf(cur()) + 1) % C.length]; u(); g.applySettings(); this.clickSfx(); }; u(); box.appendChild(x);
    }
    tog('View Bobbing', 'bob'); tog('Clouds', 'clouds');
    tog('Hotbar Refill', 'refill', false);      // classic has none: off unless chosen
    tog('Bundle Pickup', 'bundleAuto', true);   // shift-click small things into a bundle with room
    tog('Colour Aids', 'cbAids', false);   // shapes and patterns wherever colour alone carries meaning
    { const P = [['off', 'Classic'], ['deut', 'Deutan'], ['prot', 'Protan']], x = $('button', 'btn', '');
      const u = () => (x.textContent = `Palette: ${(P.find(q => q[0] === (s.cbPalette || 'off')) || P[0])[1]}`);
      x.onclick = () => { const i = P.findIndex(q => q[0] === (s.cbPalette || 'off')); s.cbPalette = P[(i + 1) % P.length][0]; u(); this.applyAccess(); this.clickSfx(); };
      u(); box.appendChild(x); }
    // world rule (saved with the world, same as /gamerule keepInventory): Leif 2026-11-26 wants it on for now
    if (g.playing) {
      const x = $('button', 'btn glyph-label', ''), u = () => (x.innerHTML = `${glyph('keep')} Keep Inventory: ${RULES.get('keepInventory') ? 'ON' : 'OFF'}`);
      x.onclick = () => { RULES.set('keepInventory', !RULES.get('keepInventory')); g.saveDirty = true; u(); this.clickSfx(); }; u(); box.appendChild(x);
    }
    g.mobileOptions?.(slider, tog);   // mobile hook: touch look, frame cap, post, aim
    if (g.optionsScreen) { const k = $('button', 'btn glyph-btn', glyph('keys')); k.onclick = () => g.optionsScreen(); box.appendChild(k); }
    const leave = () => { g.saveSettings(); back(); };
    const done = $('button', 'btn', 'Done'); done.onclick = leave; box.appendChild(done);
    this.show(box, { dark: true, back: leave });   // Esc saves and steps back, like Done
  }
  // minimal: the cause, the score, two glyph buttons that wake after a second (no accidental respawn mid-click)
  death(cause, score) {
    const box = $('div', 'death');
    box.innerHTML = `<div class="dt">You Perished</div><div class="ds">${esc(cause)}</div><div class="ds score">${score | 0}</div>`;
    const r = $('button', 'btn glyph-btn', glyph('again')); r.onclick = () => { this.close(); this.game.respawn(); };
    const q = $('button', 'btn glyph-btn', glyph('home')); q.onclick = () => this.game.quitToTitle();
    r.disabled = q.disabled = true; setTimeout(() => { r.disabled = q.disabled = false; }, 1000);
    box.append(r, q);
    this.show(box, { dark: true, death: true });
  }
  // the largest whole GUI scale that still fits the window (classic: 320 x 240 per step)
  maxGui() { return Math.max(1, Math.min(6, Math.floor(Math.min((globalThis.innerWidth || 1280) / 320, (globalThis.innerHeight || 720) / 240)))); }
  guiScale(v) { return v ? Math.min(v, this.maxGui()) : this.maxGui(); }

}
