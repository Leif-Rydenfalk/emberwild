// Pixel UI: HUD, inventory/crafting/chest/kiln/arcane screens, title/pause/settings/death, chat, lore books.
import { ITEMS, BLOCKS, BY_NAME as B, TIERS } from './blocks.js';
import { TILE, COLS } from './textures.js';
import { matchRecipe, SMELT, FUEL } from './recipes.js';
import { ADV, BY_ID } from './advancements.js';
import { BY_NAME } from './blocks.js';
import { ENCHANTS, rollEnchants, enchantName, anvilCombine, grind } from './enchant.js';
import { price } from './trades.js';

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
};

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
    this.tooltip = $('div', 'tooltip'); document.body.appendChild(this.tooltip);
  }

  // ---------- icons ----------
  icon(id, ench) {
    const k = id + (ench ? 'e' : '');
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
      g.fillStyle = 'rgba(0,0,0,0.25)'; g.fillRect(0, 0, 16, 16 * hgt); g.restore();
      g.save(); g.setTransform(1, -0.5, 0, 1, 16, 18 + (1 - hgt) * 16); g.drawImage(atlas, sx, sy, 16, 16 * hgt, 0, 0, 16, 16 * hgt);
      g.fillStyle = 'rgba(0,0,0,0.45)'; g.fillRect(0, 0, 16, 16 * hgt); g.restore();
    } else if (def) {
      const [ix, iy] = tileXY(def.icon);
      g.drawImage(atlas, ix, iy, 16, 16, 0, 0, 32, 32);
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
    if (!stack) return;
    const img = $('img'); img.src = this.icon(stack.id, !!stack.ench); img.draggable = false; el.appendChild(img);
    if (stack.n > 1) el.appendChild($('span', 'count', stack.n));
    const d = ITEMS[stack.id];
    if (d?.durability && stack.dmg) {
      const f = 1 - stack.dmg / d.durability, bar = $('div', 'dur'), fill = $('div');
      fill.style.width = f * 100 + '%'; fill.style.background = `hsl(${f * 120},90%,50%)`; bar.appendChild(fill); el.appendChild(bar);
    }
    el.onmouseenter = () => this.showTip(stack, el);
    el.onmouseleave = () => (this.tooltip.style.display = 'none');
  }
  showTip(stack, el) {
    if (!stack) return;
    const d = ITEMS[stack.id];
    let h = `<b>${esc(d.display)}</b>`;
    if (stack.ench) for (const k in stack.ench) h += `<div class="ench-line">${esc(enchantName(k, stack.ench[k]))}</div>`;
    if (d.damage) h += `<div class="dim">+${d.damage} attack damage</div>`;
    if (d.armor) h += `<div class="dim">+${d.armor.points} armor</div>`;
    if (d.food) h += `<div class="dim">Restores ${d.food} hunger</div>`;
    if (d.durability) h += `<div class="dim">Durability ${d.durability - (stack.dmg || 0)} / ${d.durability}</div>`;
    if (d.mod) h += `<div class="mod">${esc(d.mod)}</div>`;
    this.tooltip.innerHTML = h; this.tooltip.style.display = 'block';
    const r = el.getBoundingClientRect(); this.tooltip.style.left = r.right + 8 + 'px'; this.tooltip.style.top = r.top + 'px';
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
    const label = s ? ITEMS[s.id].display : '';
    if (label !== this.lastHeld) { this.lastHeld = label; name.textContent = label; name.classList.remove('show'); void name.offsetWidth; if (label) name.classList.add('show'); }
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
    h.querySelector('.xpfill').style.width = (p.xp / p.xpNeed()) * 100 + '%';
    h.querySelector('.lvl').textContent = p.level > 0 ? p.level : '';
    h.querySelector('.water-fx').style.opacity = p.headInWater ? 1 : 0;
    h.querySelector('.portal-fx').style.opacity = Math.min(1, p.portalTime / 60);
    const boss = this.game.entities.list.find(e => e.def.boss && !e.dead);
    const bb = h.querySelector('.bossbar');
    bb.style.display = boss && this.game.world.dim === 2 ? 'block' : 'none';
    if (boss) { bb.querySelector('.bname').textContent = boss.def.display; bb.querySelector('.bbar div').style.width = (boss.health / boss.def.health) * 100 + '%'; }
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
  close() {
    if (!this.screen) return;
    if (this.cursor) { const left = this.game.player.give(this.cursor.id, this.cursor.n, this.cursor.ench ? { ench: this.cursor.ench, dmg: this.cursor.dmg } : null); if (left) this.game.dropStack({ ...this.cursor, n: left }); this.cursor = null; }
    this.screen.onClose?.();
    this.screen.el.remove(); this.screen = null; this.tooltip.style.display = 'none'; this.drawCursor();
    if (this.game.playing) this.game.lock();
  }
  show(el, opts = {}) {
    if (this.screen) this.close();
    const wrap = $('div', 'screen-wrap' + (opts.dark ? ' dark' : '')); wrap.appendChild(el);
    this.root.appendChild(wrap);
    this.screen = { el: wrap, ...opts };
    document.exitPointerLock();
    return this.screen;
  }
  drawCursor() {
    this.fillSlot(this.cursorEl, this.cursor);
    this.cursorEl.onmouseenter = null;
    this.cursorEl.style.display = this.cursor ? 'block' : 'none';
  }

  // Generic slot click on container arr[i]. filter(stack) restricts what goes in.
  clickSlot(arr, i, e, filter, onChange) {
    const s = arr[i], c = this.cursor;
    const same = (a, b) => a && b && a.id === b.id && !a.ench && !b.ench && !a.dmg && !b.dmg;
    const max = st => ITEMS[st.id].maxStack || 64;
    if (e.shiftKey && s && this.screen?.quickMove) { this.screen.quickMove(arr, i); onChange?.(); this.refresh(); return; }
    if (e.button === 2) {
      if (!c && s) { const k = Math.ceil(s.n / 2); this.cursor = { ...s, n: k }; s.n -= k; if (!s.n) arr[i] = null; }
      else if (c && (!filter || filter(c))) {
        if (!s) { arr[i] = { ...c, n: 1 }; c.n--; }
        else if (same(s, c) && s.n < max(s)) { s.n++; c.n--; }
        if (c.n <= 0) this.cursor = null;
      }
    } else {
      if (!c) { this.cursor = s; arr[i] = null; }
      else if (filter && !filter(c)) return;
      else if (!s) { arr[i] = c; this.cursor = null; }
      else if (same(s, c)) { const k = Math.min(c.n, max(s) - s.n); s.n += k; c.n -= k; if (!c.n) this.cursor = null; }
      else { arr[i] = c; this.cursor = s; }
    }
    this.game.audio.play('click');
    onChange?.(); this.refresh(); this.drawCursor();
  }
  grid(arr, start, n, cols, filter, onChange, cls = '') {
    const g = $('div', 'grid ' + cls); g.style.gridTemplateColumns = `repeat(${cols}, var(--slot))`;
    const els = [];
    for (let k = 0; k < n; k++) {
      const i = start + k, el = this.slotEl(arr[i]);
      el.onmousedown = (e) => { e.preventDefault(); this.clickSlot(arr, i, e, filter, onChange); };
      el.oncontextmenu = e => e.preventDefault();
      g.appendChild(el); els.push([el, i]);
    }
    g.redraw = () => els.forEach(([el, i]) => this.fillSlot(el, arr[i]));
    return g;
  }
  playerInvSection(redraws) {
    const p = this.game.player, sec = $('div', 'inv-main');
    const main = this.grid(p.inv, 9, 27, 9), hot = this.grid(p.inv, 0, 9, 9, null, null, 'hot');
    sec.append($('div', 'label', 'Inventory'), main, hot);
    redraws.push(main.redraw, hot.redraw);
    return sec;
  }
  moveInto(stack, arr, from, to) {
    const max = ITEMS[stack.id].maxStack || 64;
    for (let i = from; i < to && stack.n; i++) { const s = arr[i]; if (s && s.id === stack.id && !s.ench && !stack.ench && s.n < max) { const k = Math.min(stack.n, max - s.n); s.n += k; stack.n -= k; } }
    for (let i = from; i < to && stack.n; i++) if (!arr[i]) { arr[i] = { ...stack }; stack.n = 0; }
    return stack.n;
  }

  craftingScreen(size, title) {
    const p = this.game.player, w = size, grid = new Array(w * w).fill(null), out = [null];
    const panel = $('div', 'panel'), redraws = [];
    const top = $('div', 'craft-row');
    const recompute = () => { const r = matchRecipe(grid.map(s => s?.id || 0), w); out[0] = r ? { id: r.out, n: r.n } : null; outEl.redraw(); };
    const g = this.grid(grid, 0, w * w, w, null, recompute);
    const outEl = $('div', 'grid out'); const oslot = this.slotEl(null, 'big'); outEl.appendChild(oslot);
    outEl.redraw = () => this.fillSlot(oslot, out[0]);
    const take = (e) => {
      if (!out[0]) return;
      const craftOnce = () => {
        const res = out[0]; if (!res) return false;
        for (let i = 0; i < grid.length; i++) if (grid[i]) { grid[i].n--; if (!grid[i].n) grid[i] = null; }
        this.game.events.emit('craft', res.id, res.n);
        return res;
      };
      if (e.shiftKey) {
        let guard = 64;
        while (out[0] && guard--) { const r = { ...out[0] }; craftOnce(); const left = p.give(r.id, r.n); if (left) { this.game.dropStack({ id: r.id, n: left }); } recompute(); }
      } else {
        const r = out[0];
        if (this.cursor && (this.cursor.id !== r.id || this.cursor.n + r.n > (ITEMS[r.id].maxStack || 64))) return;
        craftOnce();
        if (this.cursor) this.cursor.n += r.n; else this.cursor = { id: r.id, n: r.n, ...(ITEMS[r.id].durability ? { dmg: 0 } : {}) };
        recompute();
      }
      this.game.audio.play('click'); g.redraw(); this.refresh(); this.drawCursor();
    };
    oslot.onmousedown = (e) => { e.preventDefault(); take(e); };
    top.append(g, $('div', 'arrow', '&#10140;'), outEl);
    redraws.push(g.redraw, outEl.redraw);
    let armorSec = null;
    if (size === 2) {
      armorSec = this.grid(p.armor, 0, 4, 1, null, null, 'armor-col');
      const filt = (slot) => (s) => ITEMS[s.id].armor?.slot === slot;
      [...armorSec.children].forEach((el, k) => { el.classList.add('armor-slot'); el.onmousedown = (e) => { e.preventDefault(); this.clickSlot(p.armor, k, e, filt(k)); armorSec.redraw(); this.lastStats = null; }; });
      redraws.push(armorSec.redraw);
      const off = this.grid(p.offhand, 0, 1, 1, null, null, 'offhand');
      redraws.push(off.redraw); armorSec.appendChild(off);
    }
    const head = $('div', 'craft-head');
    if (armorSec) { const pv = $('div', 'avatar'); pv.innerHTML = `<div class="av-head"></div><div class="av-body"></div><div class="av-legs"></div>`; head.append(armorSec, pv); }
    const craftBox = $('div', 'craft-box'); craftBox.append($('div', 'label', title), top); head.appendChild(craftBox);
    panel.append(head, this.playerInvSection(redraws));
    if (size === 2 && p.mode === 'creative') {
      const b = $('button', 'btn small', 'Creative items'); b.onclick = () => this.creativeScreen(); panel.appendChild(b);
    }
    const scr = this.show(panel);
    scr.redraw = () => redraws.forEach(f => f());
    scr.quickMove = (arr, i) => {
      const s = arr[i]; if (!s) return;
      if (arr === p.inv) {
        const a = ITEMS[s.id].armor;
        if (a && size === 2 && !p.armor[a.slot]) { p.armor[a.slot] = s; arr[i] = null; this.lastStats = null; return; }
        const left = i < 9 ? this.moveInto(s, p.inv, 9, 36) : this.moveInto(s, p.inv, 0, 9);
        if (!left) arr[i] = null;
      } else { const left = this.moveInto(s, p.inv, 0, 36); if (!left) arr[i] = null; if (arr === grid) recompute(); }
    };
    scr.onClose = () => { for (const s of grid) if (s) { const left = p.give(s.id, s.n, s.ench ? { ench: s.ench } : null); if (left) this.game.dropStack({ ...s, n: left }); } };
  }
  inventory() { this.craftingScreen(2, 'Crafting'); }

  chestScreen(contents, title = 'Chest') {
    const panel = $('div', 'panel'), redraws = [];
    const g = this.grid(contents, 0, contents.length, 9);
    redraws.push(g.redraw);
    panel.append($('div', 'label', title), g, this.playerInvSection(redraws));
    const scr = this.show(panel);
    scr.redraw = () => redraws.forEach(f => f());
    scr.quickMove = (arr, i) => { const s = arr[i]; const left = arr === contents ? this.moveInto(s, this.game.player.inv, 0, 36) : this.moveInto(s, contents, 0, contents.length); if (!left) arr[i] = null; };
    this.game.audio.play('chest');
  }

  kilnScreen(k) {
    const panel = $('div', 'panel'), redraws = [], p = this.game.player;
    const slots = k.slots;
    const inG = this.grid(slots, 0, 1, 1), fuelG = this.grid(slots, 1, 1, 1, s => FUEL[s.id] !== undefined), outG = this.grid(slots, 2, 1, 1, () => false);
    const flame = $('div', 'flame'), prog = $('div', 'prog');
    const mid = $('div', 'kiln-mid');
    const col = $('div', 'kiln-col'); col.append(inG, flame, fuelG);
    mid.append(col, prog, outG);
    redraws.push(inG.redraw, fuelG.redraw, outG.redraw, () => {
      flame.style.setProperty('--f', k.burnMax ? k.burn / k.burnMax : 0);
      prog.style.setProperty('--p', k.progress / 200);
    });
    panel.append($('div', 'label', 'Kiln'), mid, this.playerInvSection(redraws));
    const scr = this.show(panel);
    scr.redraw = () => redraws.forEach(f => f());
    scr.tick = scr.redraw;
    scr.quickMove = (arr, i) => {
      const s = arr[i]; let left;
      if (arr === slots) left = this.moveInto(s, p.inv, 0, 36);
      else if (SMELT[s.id] !== undefined) left = this.moveInto(s, slots, 0, 1);
      else if (FUEL[s.id] !== undefined) left = this.moveInto(s, slots, 1, 2);
      else left = s.n;
      if (!left) arr[i] = null;
    };
  }

  enchantScreen(bookshelves) {
    const panel = $('div', 'panel'), redraws = [], p = this.game.player, g = this.game;
    const slots = [null, null];
    let offers = [];
    const opts = $('div', 'ench-opts');
    const reroll = () => {
      offers = slots[0] && !slots[0].ench ? rollEnchants(slots[0].id, bookshelves, g.enchantSeed) : [];
      opts.innerHTML = '';
      offers.forEach((o, k) => {
        const can = p.mode === 'creative' || (p.level >= o.level && (slots[1]?.n || 0) >= k + 1);
        const b = $('button', 'ench-btn' + (can ? '' : ' off'), `<span class="glyphs">${o.glyphs}</span><span class="en">${esc(enchantName(o.key, o.lvl))}?</span><span class="cost">${o.level}</span>`);
        b.onclick = () => {
          if (!can) return;
          if (ITEMS[slots[0].id].name === 'book') slots[0] = { id: BY_NAME.enchanted_book, n: 1 };
          slots[0].ench = { [o.key]: o.lvl };
          if (o.bonus) slots[0].ench[o.bonus.key] = o.bonus.lvl;
          if (p.mode !== 'creative') { p.level -= k + 1; slots[1].n -= k + 1; if (!slots[1].n) slots[1] = null; }
          g.enchantSeed = (g.enchantSeed * 1103515245 + 12345) & 0x7fffffff;
          g.audio.play('enchant'); g.events.emit('flag', 'enchanted');
          reroll(); scr.redraw(); this.refresh();
        };
        opts.appendChild(b);
      });
      if (!offers.length) opts.innerHTML = `<div class="dim">Place a tool, weapon or armor and azurite.<br>Bookshelves nearby: ${bookshelves}</div>`;
    };
    const itemG = this.grid(slots, 0, 1, 1, s => ITEMS[s.id].name === 'book' || ENCHANTS.some(e => e.applies(ITEMS[s.id])), reroll);
    const lapG = this.grid(slots, 1, 1, 1, s => s.id === B.azurite, reroll);
    const row = $('div', 'ench-row'); const left = $('div', 'ench-left'); left.append(itemG, lapG); row.append(left, opts);
    redraws.push(itemG.redraw, lapG.redraw);
    panel.append($('div', 'label', 'Arcane Table'), row, this.playerInvSection(redraws));
    const scr = this.show(panel);
    scr.redraw = () => redraws.forEach(f => f());
    scr.quickMove = (arr, i) => { const s = arr[i]; let l; if (arr === slots) l = this.moveInto(s, p.inv, 0, 36); else if (s.id === B.azurite) l = this.moveInto(s, slots, 1, 2); else l = this.moveInto(s, slots, 0, 1); if (!l) arr[i] = null; reroll(); };
    scr.onClose = () => { for (const s of slots) if (s) { const l = p.give(s.id, s.n, s.ench ? { ench: s.ench, dmg: s.dmg } : null); if (l) g.dropStack({ ...s, n: l }); } };
    reroll();
  }

  // two inputs and a name; the price is in levels and only shows as a number
  anvilScreen() {
    const g = this.game, p = g.player, panel = $('div', 'panel'), redraws = [];
    const slots = [null, null], out = [null];
    let res = null;
    const name = $('input', 'anvil-name'); name.maxLength = 30; name.addEventListener('keydown', e => e.stopPropagation());
    const cost = $('div', 'anvil-cost');
    const recompute = () => {
      res = slots[0] ? anvilCombine(slots[0], slots[1], name.value === (slots[0].name || '') ? undefined : name.value, p.mode === 'creative') : null;
      out[0] = res && !res.tooExpensive && (p.level >= res.cost || p.mode === 'creative') ? res.result : null;
      cost.textContent = res ? (res.tooExpensive ? 'X' : res.cost) : '';
      cost.className = 'anvil-cost' + (res && (res.tooExpensive || (p.level < res.cost && p.mode !== 'creative')) ? ' bad' : '');
      outG.redraw();
    };
    name.oninput = recompute;
    const a = this.grid(slots, 0, 1, 1, null, () => { if (slots[0] && !name.value) name.value = slots[0].name || ''; recompute(); });
    const b = this.grid(slots, 1, 1, 1, null, recompute);
    const outG = this.grid(out, 0, 1, 1, () => false);
    [...outG.children][0].onmousedown = (e) => {
      e.preventDefault(); if (!out[0] || this.cursor) return;
      this.cursor = out[0];
      if (p.mode !== 'creative') p.level -= res.cost;
      slots[0] = null;
      if (slots[1]) { slots[1].n -= res.use; if (slots[1].n <= 0) slots[1] = null; }
      name.value = ''; g.audio.play('enchant'); g.events.emit('anvil');
      a.redraw(); b.redraw(); recompute(); this.drawCursor(); this.refresh();
    };
    const row = $('div', 'craft-row'); row.append(a, $('div', 'arrow', '+'), b, $('div', 'arrow', '&#10140;'), outG, cost);
    redraws.push(a.redraw, b.redraw, outG.redraw);
    panel.append(name, row, this.playerInvSection(redraws));
    const scr = this.show(panel);
    scr.redraw = () => redraws.forEach(f => f());
    scr.quickMove = (arr, i) => { const st = arr[i]; const l = arr === slots ? this.moveInto(st, p.inv, 0, 36) : this.moveInto(st, slots, slots[0] ? 1 : 0, 2); if (!l) arr[i] = null; recompute(); };
    scr.onClose = () => { for (const st of slots) if (st) { const l = p.give(st.id, st.n, st.ench || st.dmg || st.name ? { ench: st.ench, dmg: st.dmg, name: st.name, work: st.work, m: st.m } : null); if (l) g.dropStack({ ...st, n: l }); } };
  }
  grindstoneScreen() {
    const g = this.game, p = g.player, panel = $('div', 'panel'), redraws = [];
    const slots = [null], out = [null];
    let res = null;
    const recompute = () => { res = grind(slots[0]); out[0] = res?.result || null; outG.redraw(); };
    const inG = this.grid(slots, 0, 1, 1, s => !!s.ench, recompute);
    const outG = this.grid(out, 0, 1, 1, () => false);
    [...outG.children][0].onmousedown = (e) => {
      e.preventDefault(); if (!out[0] || this.cursor) return;
      this.cursor = out[0]; slots[0] = null; p.addXp(res.xp); g.audio.play('kiln');
      inG.redraw(); recompute(); this.drawCursor(); this.refresh();
    };
    const row = $('div', 'craft-row'); row.append(inG, $('div', 'arrow', '&#10140;'), outG);
    redraws.push(inG.redraw, outG.redraw);
    panel.append(row, this.playerInvSection(redraws));
    const scr = this.show(panel);
    scr.redraw = () => redraws.forEach(f => f());
    scr.onClose = () => { if (slots[0]) { const st = slots[0]; const l = p.give(st.id, st.n, { ench: st.ench, dmg: st.dmg, name: st.name, work: st.work }); if (l) g.dropStack(st); } };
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
        row.append(this.slotEl({ id: o.give.id, n: cost }), $('div', 'arrow', out ? '&#10006;' : '&#10140;'), this.slotEl(o.take));
        row.onclick = () => {
          if (out || p.count(o.give.id) < cost) { g.audio.play('click'); return; }
          p.take(o.give.id, cost);
          const left = p.give(o.take.id, o.take.n, o.take.ench ? { ench: o.take.ench } : null);
          if (left) g.dropStack({ ...o.take, n: left });
          o.uses++; v.xp = (v.xp || 0) + o.xp; v.rep = (v.rep || 0) + 1; p.addXp(Math.ceil(o.xp / 3));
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

  creativeScreen() {
    const panel = $('div', 'panel wide'), p = this.game.player, redraws = [];
    const search = $('input', 'search'); search.placeholder = 'Search items...';
    const list = $('div', 'grid creative'); list.style.gridTemplateColumns = 'repeat(9, var(--slot))';
    const fill = () => {
      list.innerHTML = '';
      const q = search.value.toLowerCase();
      for (const id in ITEMS) {
        const d = ITEMS[id]; if (!d || d.hidden || +id === 0 || d.name === 'water' || d.name === 'lava' || d.name.endsWith('portal')) continue;
        if (q && !d.display.toLowerCase().includes(q)) continue;
        const el = this.slotEl({ id: +id, n: 1 });
        el.onmousedown = (e) => { e.preventDefault(); this.cursor = { id: +id, n: e.shiftKey ? (d.maxStack || 64) : 1, ...(d.durability ? { dmg: 0 } : {}) }; this.drawCursor(); };
        list.appendChild(el);
      }
    };
    search.addEventListener('keydown', e => e.stopPropagation());
    search.oninput = fill; fill();
    const trash = $('div', 'slot trash', '&#10006;'); trash.onmousedown = () => { this.cursor = null; this.drawCursor(); };
    panel.append($('div', 'label', 'Creative'), search, list, $('div', 'label', 'Hotbar &amp; inventory (drop on X to delete)'), trash, this.playerInvSection(redraws));
    const scr = this.show(panel);
    scr.redraw = () => redraws.forEach(f => f());
    setTimeout(() => search.focus(), 0);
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
  title(worlds, onPlay) {
    this.hud.style.display = 'none';
    const el = $('div', 'title-screen quiet');
    el.innerHTML = `<div class="logo">EMBERWILD</div>`;
    el.onclick = () => onPlay(worlds[0] || { name: 'Emberwild', seed: String((Math.random() * 1e9) | 0), mode: 'survival', isNew: true });
    this.show(el, { dark: true, titleScreen: true });
  }
  pause() {
    const box = $('div', 'panel menu');
    const b = (t, f, cls = '') => { const x = $('button', 'btn ' + cls, t); x.onclick = f; box.appendChild(x); return x; };
    b('Return', () => this.close());
    b('Options', () => this.settings(() => this.pause()));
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
    this.show(box, { dark: true });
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
    slider('Render Distance', 'rd', 3, 16, 1, v => v + ' chunks');
    slider('FOV', 'fov', 50, 110, 1);
    slider('Mouse Sensitivity', 'sens', 0.2, 3, 0.05, v => Math.round(v * 100) + '%');
    slider('Sound', 'vol', 0, 1, 0.05, v => Math.round(v * 100) + '%');
    slider('Music', 'music', 0, 1, 0.05, v => Math.round(v * 100) + '%');
    slider('Vibrance', 'vibrance', 0.8, 1.8, 0.05, v => Math.round(v * 100) + '%');
    slider('Bloom (glow)', 'bloom', 0, 1.5, 0.05, v => Math.round(v * 100) + '%');
    slider('GUI Scale', 'gui', 1, 4, 1);
    const tog = (label, key) => { const x = $('button', 'btn', ''); const u = () => (x.textContent = `${label}: ${s[key] ? 'ON' : 'OFF'}`); x.onclick = () => { s[key] = !s[key]; u(); g.applySettings(); }; u(); box.appendChild(x); };
    tog('View Bobbing', 'bob'); tog('Clouds', 'clouds');
    const done = $('button', 'btn', 'Done'); done.onclick = () => { g.saveSettings(); back(); }; box.appendChild(done);
    this.show(box, { dark: true });
  }
  death(cause, score) {
    const box = $('div', 'death');
    box.innerHTML = `<div class="dt">You Perished</div><div class="ds">${esc(cause)}</div><div class="ds">Score: <b>${score}</b></div>`;
    const r = $('button', 'btn', 'Respawn'); r.onclick = () => { this.close(); this.game.respawn(); };
    const q = $('button', 'btn', 'Title Screen'); q.onclick = () => this.game.quitToTitle();
    box.append(r, q);
    this.show(box, { dark: true, death: true });
  }
}
