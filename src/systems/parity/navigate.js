// Finding the way: compass (world spawn), lodestone-bound compass, echo compass (last death), sun dial (time),
// charts (classic maps: 128x128, scale 0-4, explored as you walk, copy / zoom / lock at the cartography table,
// banner marks), explorer charts from traders (they find a citadel or a manor and mark it), name plates on tagged
// mobs. The instruments draw a small dial beside the hotbar while held; no words.
import * as BAL from '../../balance.js';
import { BLOCKS, BY_NAME as B, ITEMS } from '../../blocks.js';
import { system, UI_SCREENS, HOOKS } from '../../registry.js';
import { shaped } from '../../recipes.js';
import { SPECS } from '../../structures.js';

export const MAP = BAL.PARITY.MAP;   // classic numbers live in src/balance.js
export const MAPS = {};   // id -> { x0, z0, scale, dim, locked, px: Uint8Array(size*size*3), known: Uint8Array(size*size), marks: [{x, z, c}] }
let nextMap = 1;
const isName = (s, n) => s && ITEMS[s.id]?.name === n;

// ---------------------------------------------------------------- dials
const fwd = p => ({ x: -Math.sin(p.yaw), z: -Math.cos(p.yaw) });
// needle angle (radians, 0 = straight ahead, + clockwise) toward (tx, tz); null spins
export function needle(p, tx, tz) {
  const dx = tx - p.pos.x, dz = tz - p.pos.z; if (Math.hypot(dx, dz) < 0.5) return null;
  const f = fwd(p), dot = f.x * dx + f.z * dz, cross = f.x * dz - f.z * dx;
  return Math.atan2(cross, dot);
}
export function compassTarget(g, st) {
  const p = g.player, dim = g.world.dim;
  const n = ITEMS[st.id]?.name;
  if (n === 'echo_compass') { const d = p.lastDeath; return d && d.dim === dim ? [d.x, d.z] : null; }
  if (st.lode) {
    const [x, y, z, ldim] = st.lode; if (ldim !== dim) return null;
    const b = g.world.get(x, y, z); if (b >= 0 && b !== B.lodestone) { st.lodeLost = true; return null; }   // the lodestone is gone: it spins
    return st.lodeLost ? null : [x + 0.5, z + 0.5];
  }
  if (dim !== 0) return null;
  const sp = g.worldSpawn || g.gen?.spawnPoint?.(0) || [0, 0, 0];
  return [sp[0], sp[2]];
}
export function bindLodestone({ game: g, hit, stack }) {
  if (!hit || hit.id !== B.lodestone && g.world.get(hit.x, hit.y, hit.z) !== B.lodestone) return false;
  const p = g.player, lode = [hit.x, hit.y, hit.z, g.world.dim];
  if (stack.n > 1) { stack.n--; p.give(stack.id, 1, { lode }); } else { stack.lode = lode; delete stack.lodeLost; }
  g.audio?.play?.('click'); g.ui?.refresh?.();
  return true;
}
// sun dial: 0 at sunrise, the sun's side up at noon; spins outside the overworld
export const dialAngle = (g) => (g.world.dim === 0 ? (g.time % 24000) / 24000 * Math.PI * 2 : null);

// ---------------------------------------------------------------- charts
export function newMap(g, x, z, scale = 0, dim = g.world.dim) {
  const k = MAP.size << scale, id = nextMap++;
  MAPS[id] = { x0: Math.floor(x / k) * k, z0: Math.floor(z / k) * k, scale, dim, locked: false, px: new Uint8Array(MAP.size * MAP.size * 3), known: new Uint8Array(MAP.size * MAP.size), marks: [] };
  return id;
}
const tileColor = (() => {
  const cache = new Map(); let ctx = null;
  return (g, t) => {
    if (cache.has(t)) return cache.get(t);
    let c = [((t * 97) % 160) + 60, ((t * 57) % 160) + 60, ((t * 31) % 120) + 40];
    try {
      ctx ||= g.atlasCanvas?.getContext?.('2d');
      if (ctx) { const d = ctx.getImageData((t % 32) * 16, Math.floor(t / 32) * 16, 16, 16).data; let r = 0, gg = 0, b = 0, n = 0; for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 100) { r += d[i]; gg += d[i + 1]; b += d[i + 2]; n++; } if (n) c = [r / n, gg / n, b / n]; }
    } catch { /* no atlas (tests): stable fallback colours */ }
    cache.set(t, c); return c;
  };
})();
const WATER = [52, 86, 190];
// the colour of one map pixel from the loaded world (null when not loaded)
export function sampleWorld(g, x, z) {
  const w = g.world, t = w.top(x, z); if (t === -1 || !(t > -1e9)) return null;
  let y = t, liquid = 0;
  while (liquid < 32) { const b = w.get(x, y, z); if (b > 0 && BLOCKS[b]?.liquid) { liquid++; y--; } else break; }   // a top that counts liquids
  const top = y; for (let k = 1; liquid < 32; k++) { const b = w.get(x, t + k, z); if (b > 0 && BLOCKS[b]?.liquid) liquid++; else break; }   // liquid above the solid top
  if (liquid) { const f = Math.max(0.55, 1 - liquid * 0.05); return { c: WATER.map(v => v * f), h: t + liquid, water: true }; }
  const b = w.get(x, top, z), d = BLOCKS[b > 0 ? b : 0];
  let c = tileColor(g, d.tiles?.top ?? 0);
  if (d.tint) c = [c[0] * 0.55, c[1] * 0.85, c[2] * 0.45];
  return { c, h: t };
}
// explore: a few pixels a tick inside the circle around the player
export function exploreMap(g, m, n = MAP.perTick, rnd = Math.random) {
  if (m.locked || m.dim !== g.world.dim) return 0;
  const p = g.player, k = 1 << m.scale, S = MAP.size;
  const cx = (p.pos.x - m.x0) / k, cz = (p.pos.z - m.z0) / k, R = Math.min(64, 128 / k + 16);
  if (cx < -R || cz < -R || cx > S + R || cz > S + R) return 0;
  let done = 0;
  for (let i = 0; i < n; i++) {
    const a = rnd() * Math.PI * 2, r = Math.sqrt(rnd()) * R, px = Math.floor(cx + Math.cos(a) * r), pz = Math.floor(cz + Math.sin(a) * r);
    if (px < 0 || pz < 0 || px >= S || pz >= S) continue;
    const x = m.x0 + px * k + (k >> 1), z = m.z0 + pz * k + (k >> 1), s = sampleWorld(g, x, z); if (!s) continue;
    const north = pz > 0 ? sampleWorld(g, x, z - k) : null, shade = s.water ? 1 : !north ? 1 : s.h > north.h ? 1.12 : s.h < north.h ? 0.82 : 1;
    const o = (pz * S + px) * 3; m.px[o] = Math.min(255, s.c[0] * shade); m.px[o + 1] = Math.min(255, s.c[1] * shade); m.px[o + 2] = Math.min(255, s.c[2] * shade);
    m.known[pz * S + px] = 1; done++;
  }
  return done;
}
// explorer charts: the shape of land and sea from the world generator, drawn a strip at a time
export function sketchMap(g, m, rows = 2) {
  const S = MAP.size, k = 1 << m.scale; if (!g.gen?.col) { m.sketch = S; return; }
  for (let r = 0; r < rows && (m.sketch ?? 0) < S; r++, m.sketch = (m.sketch ?? 0) + 1) {
    const pz = m.sketch ?? 0;
    for (let px = 0; px < S; px++) {
      if (m.known[pz * S + px]) continue;
      const c = g.gen.col(m.x0 + px * k, m.z0 + pz * k), sea = c.water > c.h, o = (pz * S + px) * 3;
      const col = sea ? [96, 120, 170] : [196, 176, 132];
      m.px[o] = col[0]; m.px[o + 1] = col[1]; m.px[o + 2] = col[2]; m.known[pz * S + px] = 2;
    }
  }
}
export const CHART_FOR = { tide: 'citadel', wild: 'manor' };
export function findSite(g, type, x, z, cells = 2) {
  const st = g.gen?.st, cell = SPECS[type]?.cell || 5000, gx0 = Math.floor(x / cell), gz0 = Math.floor(z / cell);
  let best = null, bd = Infinity;
  for (let gx = gx0 - cells; gx <= gx0 + cells; gx++) for (let gz = gz0 - cells; gz <= gz0 + cells; gz++) {
    let s = null; try { s = st?._cell?.(type, gx, gz); } catch { s = null; }
    if (s) { const d = (s.x - x) ** 2 + (s.z - z) ** 2; if (d < bd) { bd = d; best = s; } }
  }
  return best && { x: Math.round(best.x), z: Math.round(best.z) };
}
export function openExplorer(g, st) {
  const p = g.player, kind = ITEMS[st.id]?.chart, type = CHART_FOR[kind];
  if (st.map || !type) return false;
  const s = findSite(g, type, p.pos.x, p.pos.z) || { x: Math.round(p.pos.x + 900), z: Math.round(p.pos.z) };
  const id = newMap(g, s.x - 64 * 2 + 1, s.z - 64 * 2 + 1, 1, 0), m = MAPS[id];
  m.x0 = s.x - 128; m.z0 = s.z - 128;   // centred on the place
  m.marks.push({ x: s.x, z: s.z, c: 'x' }); m.sketch = 0;
  st.map = id;
  return true;
}
export function fillBlank(g, stack) {
  const p = g.player, id = newMap(g, p.pos.x, p.pos.z, 0);
  if (p.mode !== 'creative') { if (stack.n > 1) { stack.n--; } else p.inv[p.sel] = null; }
  const left = p.give(B.drawn_chart, 1, { map: id });
  if (left && !g.stash?.([{ id: B.drawn_chart, n: 1, map: id }])) g.entities.dropItem(B.drawn_chart, 1, p.pos.x, p.pos.y + 1, p.pos.z, { map: id });
  g.audio?.play?.('page'); g.ui?.refresh?.();
  return id;
}
// banner marks: use a chart on a banner
export function markBanner({ game: g, hit, stack }) {
  const m = MAPS[stack.map]; if (!m || !hit) return false;
  const n = BLOCKS[g.world.get(hit.x, hit.y, hit.z)]?.name || ''; const c = /^banner_([a-z_]+)_[xz]$/.exec(n)?.[1] || (/banner/.test(n) ? 'white' : null);
  if (!c) return false;
  const i = m.marks.findIndex(k => k.x === hit.x && k.z === hit.z);
  if (i >= 0) m.marks.splice(i, 1); else m.marks.push({ x: hit.x, z: hit.z, c });
  g.audio?.play?.('click'); return true;
}
// cartography table operations: [chart, other] -> result stacks (null: nothing)
// other packages add table operations (a, b) -> { out, op } | null (src/realm/maps.js joins torn maps); tried in both slot orders first
export const CARTO_OPS = [];
export function cartography(g, a, b) {
  if (a && b) for (const op of CARTO_OPS) { const r = op(g, a, b) || op(g, b, a); if (r) return r; }
  const m = a && MAPS[a.map]; if (!m || !b) return null;
  const bn = ITEMS[b.id]?.name;
  if (bn === 'paper' && m.scale < MAP.maxScale && !m.locked) { const id = newMap(g, m.x0 + (MAP.size << m.scale) / 2, m.z0 + (MAP.size << m.scale) / 2, m.scale + 1, m.dim); return { out: [{ id: a.id, n: 1, map: id }], op: 'zoom' }; }
  if (bn === 'chart') return { out: [{ id: a.id, n: 2, map: a.map }], op: 'copy' };
  if (bn === 'glass_pane' && !m.locked) { const id = nextMap++; MAPS[id] = { ...m, px: m.px.slice(), known: m.known.slice(), marks: m.marks.map(k => ({ ...k })), locked: true }; return { out: [{ id: a.id, n: 1, map: id }], op: 'lock' }; }
  return null;
}

// ---------------------------------------------------------------- HUD (browser only)
let hud = null;
function hudEl() {
  if (hud || typeof document === 'undefined' || typeof document.body?.append !== 'function' || typeof document.createElement !== 'function') return hud;
  const dial = document.createElement('canvas'); dial.width = dial.height = 32;
  dial.style.cssText = 'position:fixed;left:calc(50% + var(--gui,2) * 96px);bottom:calc(var(--gui,2) * 4px);width:calc(var(--gui,2) * 20px);height:calc(var(--gui,2) * 20px);image-rendering:pixelated;pointer-events:none;display:none;z-index:5';
  const map = document.createElement('canvas'); map.width = map.height = MAP.size;
  map.style.cssText = 'position:fixed;right:calc(var(--gui,2) * 6px);bottom:calc(var(--gui,2) * 28px);width:calc(var(--gui,2) * 96px);height:calc(var(--gui,2) * 96px);image-rendering:pixelated;pointer-events:none;display:none;z-index:5;border:calc(var(--gui,2) * 3px) solid #8a6a3a;background:#e8dcb8;box-shadow:0 2px 8px #0008';
  document.body.append(dial, map);
  return (hud = { dial, map, img: null });
}
function drawDial(cv, angle, kind, t) {
  const x = cv.getContext('2d'); x.clearRect(0, 0, 32, 32);
  x.fillStyle = '#3a2a1a'; x.beginPath(); x.arc(16, 16, 15, 0, 7); x.fill();
  if (kind === 'clock') {
    const a = angle ?? t * 0.37;
    x.save(); x.translate(16, 16); x.rotate(a); x.fillStyle = '#e8c040'; x.beginPath(); x.arc(0, 0, 12, Math.PI, 0); x.fill(); x.fillStyle = '#1a2450'; x.beginPath(); x.arc(0, 0, 12, 0, Math.PI); x.fill(); x.fillStyle = '#f8f0c0'; x.fillRect(-2, -10, 4, 4); x.fillStyle = '#d8d8f0'; x.fillRect(-2, 6, 4, 4); x.restore();
    x.strokeStyle = '#8a6a3a'; x.lineWidth = 2; x.beginPath(); x.moveTo(16, 1); x.lineTo(16, 6); x.stroke();
    return;
  }
  x.fillStyle = kind === 'echo' ? '#20303a' : '#c8b890'; x.beginPath(); x.arc(16, 16, 12, 0, 7); x.fill();
  const a = angle ?? (t * 0.9 + Math.sin(t * 2.3) * 2);
  x.save(); x.translate(16, 16); x.rotate(a);
  x.fillStyle = kind === 'echo' ? '#40d0c0' : '#c03020'; x.beginPath(); x.moveTo(0, -11); x.lineTo(3, 0); x.lineTo(-3, 0); x.fill();
  x.fillStyle = '#e0e0e8'; x.beginPath(); x.moveTo(0, 11); x.lineTo(3, 0); x.lineTo(-3, 0); x.fill(); x.restore();
}
function drawMap(h, g, m) {
  const cv = h.map, x = cv.getContext('2d'), S = MAP.size;
  if (!h.img) h.img = x.createImageData(S, S);
  const d = h.img.data;
  for (let i = 0, j = 0; i < S * S; i++, j += 3) { const k = m.known[i]; d[i * 4] = k ? m.px[j] : 232; d[i * 4 + 1] = k ? m.px[j + 1] : 220; d[i * 4 + 2] = k ? m.px[j + 2] : 184; d[i * 4 + 3] = 255; }
  x.putImageData(h.img, 0, 0);
  const k = 1 << m.scale, p = g.player;
  for (const mk of m.marks) { const px = (mk.x - m.x0) / k, pz = (mk.z - m.z0) / k; if (px < 0 || pz < 0 || px >= S || pz >= S) continue; if (mk.c === 'x') { x.strokeStyle = '#b02010'; x.lineWidth = 2; x.beginPath(); x.moveTo(px - 3, pz - 3); x.lineTo(px + 3, pz + 3); x.moveTo(px + 3, pz - 3); x.lineTo(px - 3, pz + 3); x.stroke(); } else { x.fillStyle = BANNER_HEX[mk.c] || '#eee'; x.fillRect(px - 2, pz - 3, 4, 6); x.fillStyle = '#3a2a1a'; x.fillRect(px - 1, pz + 3, 1, 2); } }
  if (m.dim === g.world.dim) {
    let px = (p.pos.x - m.x0) / k, pz = (p.pos.z - m.z0) / k; const out = px < 0 || pz < 0 || px >= S || pz >= S;
    px = Math.max(1, Math.min(S - 2, px)); pz = Math.max(1, Math.min(S - 2, pz));
    x.save(); x.translate(px, pz); if (!out) x.rotate(-p.yaw); x.fillStyle = '#fff'; x.strokeStyle = '#000'; x.lineWidth = 0.6; x.beginPath();
    if (out) x.arc(0, 0, 2, 0, 7); else { x.moveTo(0, -4); x.lineTo(3, 3); x.lineTo(0, 1.5); x.lineTo(-3, 3); x.closePath(); }
    x.fill(); x.stroke(); x.restore();
  }
}
const BANNER_HEX = { white: '#eef0f0', red: '#b02e26', blue: '#3c44aa', gold: '#e8c040', green: '#5e7c16', black: '#1f1f25', yellow: '#f8d03d', purple: '#8932b8' };
function instrumentOf(st) {
  const n = st && ITEMS[st.id]?.name;
  if (n === 'compass') return 'compass'; if (n === 'echo_compass') return 'echo'; if (n === 'sun_dial') return 'clock';
  return null;
}
function tickHud(g) {
  const h = hudEl(); if (!h) return;
  const p = g.player, hands = [p.held(), p.offhand?.[0]], off = g.ui?.open || !g.playing;
  const ins = hands.find(instrumentOf), chart = hands.find(s => s && MAPS[s.map]);
  h.dial.style.display = ins && !off ? 'block' : 'none';
  if (ins && !off) { const k = instrumentOf(ins), t = g.ticks / 20; if (k === 'clock') drawDial(h.dial, dialAngle(g), k, t); else { const tg = compassTarget(g, ins); drawDial(h.dial, tg ? needle(p, tg[0], tg[1]) : null, k, t); } }
  h.map.style.display = chart && !off ? 'block' : 'none';
  if (chart && !off && g.ticks % 4 === 0) drawMap(h, g, MAPS[chart.map]);
}

// ---------------------------------------------------------------- name plates (render hook)
const PLATES_ON = false;   // name plates off (Leif)
function plates(g) {
  const T = g.THREE; if (!T || typeof document === 'undefined') return;
  for (const e of g.entities.list) {
    if (!e.tag || !e.mesh) continue;
    if (!PLATES_ON) { if (e._plate) e._plate.s.visible = false; continue; }
    if (e._plate?.text !== e.tag) {
      if (e._plate) e.mesh.remove(e._plate.s);
      const c = document.createElement('canvas'), x = c.getContext('2d'); x.font = '28px Monocraft, monospace'; const w = Math.ceil(x.measureText(e.tag).width) + 16; c.width = w; c.height = 40;
      x.fillStyle = '#0008'; x.fillRect(0, 0, w, 40); x.font = '28px Monocraft, monospace'; x.fillStyle = '#fff'; x.textBaseline = 'middle'; x.fillText(e.tag, 8, 21);
      const tx = new T.CanvasTexture(c); tx.magFilter = T.NearestFilter;
      const s = new T.Sprite(new T.SpriteMaterial({ map: tx, depthTest: false, transparent: true }));
      const sc = e.mesh.scale.x || 1; s.scale.set(w / 40 * 0.3 / sc, 0.3 / sc, 1); s.position.y = ((e.h || 1) + 0.35) / sc; s.renderOrder = 10;
      e.mesh.add(s); e._plate = { s, text: e.tag };
    }
    e._plate.s.visible = false;   // no floating name plates over people, mobs or bosses (Leif: looks low quality); names stay on the entity
  }
}
HOOKS.render.push(plates);

// ---------------------------------------------------------------- install
if (B.compass !== undefined) ITEMS[B.compass].useOnBlock = bindLodestone;
if (B.chart !== undefined) ITEMS[B.chart].onUse = ({ game, stack }) => fillBlank(game, stack);
if (B.drawn_chart !== undefined) { ITEMS[B.drawn_chart].useOnBlock = markBanner; ITEMS[B.drawn_chart].onUse = () => {}; }
for (const n of ['tide_chart', 'wild_chart']) if (B[n] !== undefined) { ITEMS[B[n]].onUse = ({ game, stack }) => { openExplorer(game, stack); }; ITEMS[B[n]].useOnBlock = markBanner; }
const dust = B.glimmer_dust ?? B.azurite;
if (B.compass !== undefined) shaped([' I ', 'IDI', ' I '], { I: B.iron_ingot, D: dust }, B.compass, 1, 'parity');
if (B.sun_dial !== undefined) shaped([' G ', 'GDG', ' G '], { G: B.gold_ingot, D: dust }, B.sun_dial, 1, 'parity');
if (B.chart !== undefined && B.paper !== undefined) shaped(['PPP', 'PCP', 'PPP'], { P: B.paper, C: B.compass }, B.chart, 1, 'parity');
if (B.lodestone !== undefined && B.carved_stone_bricks !== undefined) shaped(['SSS', 'SIS', 'SSS'], { S: B.carved_stone_bricks, I: B.iron_block }, B.lodestone, 1, 'parity');
if (B.echo_compass !== undefined && B.hush_shard !== undefined) shaped(['HHH', 'HCH', 'HHH'], { H: B.hush_shard, C: B.compass }, B.echo_compass, 1, 'parity');

UI_SCREENS.cartography = (g) => {
  const ui = g.ui, slots = [null, null], out = [null], redraws = [];
  const box = document.createElement('div'); box.className = 'panel';
  const row = document.createElement('div'); row.className = 'craft-row';
  const update = () => { const r = cartography(g, slots[0], slots[1]); out[0] = r ? { ...r.out[0] } : null; outG.redraw(); };
  const a = ui.grid(slots, 0, 1, 1, null, update), b = ui.grid(slots, 1, 1, 1, null, update);
  const outG = ui.grid(out, 0, 1, 1, { preview: true });
  // the result goes into the inventory; one chart and one paper / blank chart / pane are used (watchdog ledger)
  [...outG.children][0].onmousedown = (e) => {
    e.preventDefault?.(); if (!out[0] || ui.cursor) return;
    const r = cartography(g, slots[0], slots[1]); if (!r) return;
    ui.watch('cartography', () => {
      const made = r.out.reduce((t, st) => t + st.n, 0);
      ui.lostOk = (ui.lostOk || 0) + 2; ui.ledger.used += 2; ui.ledger.made += made;
      for (const k of [0, 1]) { slots[k].n--; if (slots[k].n <= 0) slots[k] = null; }
      for (const st of r.out) ui.giveBack(st);
    });
    g.audio?.play?.('page'); a.redraw(); b.redraw(); update(); ui.refresh();
  };
  const plus = document.createElement('div'); plus.className = 'arrow'; plus.textContent = '+';
  const arrow = document.createElement('div'); arrow.className = 'arrow'; arrow.innerHTML = '&#10140;';
  row.append(a, plus, b, arrow, outG); box.append(row, ui.playerInvSection(redraws));
  redraws.push(a.redraw, b.redraw, update);
  const scr = ui.show(box); scr.redraw = () => redraws.forEach(f => f());
  scr.onClose = () => { for (const s of slots) if (s) ui.giveBack(s); };
};

let installed = null, seenDead = false, savedDeath = null;
system({
  name: 'parity_navigate',
  tick(g) {
    if (installed !== g) { installed = g; if (B.cartography_table !== undefined && !BLOCKS[B.cartography_table].ui) BLOCKS[B.cartography_table].ui = 'cartography'; for (const d of BLOCKS) if (d?.orientBase === B.cartography_table) d.ui = 'cartography'; }
    const p = g.player; if (!p) return;
    if (savedDeath) { p.lastDeath = savedDeath; savedDeath = null; }
    if (p.dead && !seenDead) p.lastDeath = { x: p.pos.x, y: p.pos.y, z: p.pos.z, dim: g.world.dim };
    seenDead = p.dead;
    for (const st of [p.held(), p.offhand?.[0]]) {
      if (!st) continue;
      if (ITEMS[st.id]?.chart && !st.map) openExplorer(g, st);
      const m = MAPS[st.map]; if (!m) continue;
      if (m.sketch !== undefined && m.sketch < MAP.size) sketchMap(g, m);
      exploreMap(g, m);
    }
    tickHud(g);
  },
  save() {
    const b64 = a => { if (typeof Buffer !== 'undefined') return Buffer.from(a).toString('base64'); let t = ''; for (let i = 0; i < a.length; i += 8192) t += String.fromCharCode.apply(null, a.subarray(i, i + 8192)); return btoa(t); };
    return { next: nextMap, maps: Object.fromEntries(Object.entries(MAPS).map(([k, m]) => [k, { ...m, px: b64(m.px), known: b64(m.known) }])), death: installed?.player?.lastDeath || null };
  },
  load(o) {
    const un = s => { const b = typeof Buffer !== 'undefined' ? Buffer.from(s, 'base64') : Uint8Array.from(atob(s), c => c.charCodeAt(0)); return new Uint8Array(b); };
    for (const k in MAPS) delete MAPS[k];
    nextMap = o?.next || 1;
    for (const [k, m] of Object.entries(o?.maps || {})) MAPS[k] = { ...m, px: un(m.px), known: un(m.known) };
    savedDeath = o?.death || null;
  },
});
