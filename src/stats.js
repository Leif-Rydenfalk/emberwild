// WP7 statistics: counters fed by game events (mine, place, kill, death, eat, pickup, smelt, chest) and by
// per-tick movement, saved with the world, shown on a glyph screen (icons and numbers, no words).
import { ITEMS, BY_NAME as B } from './blocks.js';
import { system } from './registry.js';

export class Stats {
  constructor() { this.c = {}; this.mined = {}; this.placed = {}; this.killed = {}; this.used = {}; }
  add(k, n = 1) { this.c[k] = (this.c[k] || 0) + n; }
  bump(map, k, n = 1) { this[map][k] = (this[map][k] || 0) + n; }
  get(k) { return this.c[k] || 0; }
  serialize() { return { c: this.c, mined: this.mined, placed: this.placed, killed: this.killed, used: this.used }; }
  load(o) { Object.assign(this, { c: {}, mined: {}, placed: {}, killed: {}, used: {} }, o || {}); }
  // movement from one tick: dx,dy,dz in blocks, state flags
  move(d, st) {
    const h = Math.hypot(d.x, d.z);
    if (h > 5 || Math.abs(d.y) > 10) return;   // teleports and portals are not travel
    if (st.flying) this.add('fly', h); else if (st.swim) this.add('swim', h); else if (st.climb && d.y > 0) this.add('climb', d.y);
    else if (st.sprint) this.add('sprint', h); else if (st.sneak) this.add('sneak', h); else if (st.onGround) this.add('walk', h);
    if (d.y < 0 && !st.onGround) this.add('fall', -d.y);
  }
}
export const STATS = new Stats();
// glyph rows for the screen: [glyph, key, format]
export const ROWS = [
  ['⌛', 'time', v => fmtTime(v)], ['☠', 'deaths'], ['⚔', 'kills'], ['✶', 'damageTaken', v => (v / 2).toFixed(1) + '♥'], ['✦', 'damageDealt', v => (v / 2).toFixed(1) + '♥'],
  ['⛏', 'minedTotal'], ['▦', 'placedTotal'], ['◔', 'eaten'], ['✧', 'xp'], ['▣', 'chests'], ['⚘', 'pickups'], ['♨', 'smelted'],
  ['ᚱ', 'walk', km], ['ᛖ', 'sprint', km], ['≈', 'swim', km], ['ᛉ', 'fly', km], ['⇣', 'fall', km], ['ᛃ', 'jumps'],
];
function km(v) { return v >= 1000 ? (v / 1000).toFixed(2) + ' km' : v.toFixed(0) + ' m'; }
export function fmtTime(ticks) { const s = Math.floor(ticks / 20), h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60; return h ? `${h}h ${m}m` : `${m}m ${s % 60}s`; }
export function top(map, n = 8) { return Object.entries(map).sort((a, b) => b[1] - a[1]).slice(0, n).map(([k, v]) => [isNaN(+k) ? k : +k, v]); }

// ---------------------------------------------------------------- runtime
let hooked = null, last = null, wasGround = true;
function hook(game) {
  if (hooked === game) return; hooked = game;
  const S = STATS, ev = game.events;
  ev.on('mine', (id) => { if (id > 0) { S.add('minedTotal'); S.bump('mined', id); } });
  ev.on('kill', (e) => { S.add('kills'); S.bump('killed', e.type); });
  ev.on('eat', (id) => { S.add('eaten'); S.bump('used', id); });
  ev.on('pickup', (id, n) => S.add('pickups', n));
  ev.on('smelt', (id, n) => S.add('smelted', n || 1));
  ev.on('chest', () => S.add('chests'));
  ev.on('death', () => S.add('deaths'));          // emitted by rules.js
  ev.on('hurt', (amt) => S.add('damageTaken', amt));
  ev.on('xp', (n) => S.add('xp', n));
  ev.on('dealt', (amt) => S.add('damageDealt', amt));
  game.mods?.hooks?.place?.push((x, y, z, id) => { S.add('placedTotal'); S.bump('placed', id); });
  if (game.mods?.commands) game.mods.commands.stats = { fn: () => statsScreen(game) };
}
system({
  name: 'wp7.stats',
  tick(game) {
    if (hooked !== game) hook(game);
    const p = game.player; if (!p || p.dead) { last = null; return; }
    STATS.add('time');
    const pos = p.pos;
    if (last) STATS.move({ x: pos.x - last.x, y: pos.y - last.y, z: pos.z - last.z }, { flying: p.flying, swim: p.inWater, sprint: p.sprint, sneak: p.sneak, onGround: p.onGround, climb: false });
    if (wasGround && !p.onGround && p.vel.y > 0.3 && !p.flying && !p.inWater) STATS.add('jumps');
    wasGround = p.onGround; last = { x: pos.x, y: pos.y, z: pos.z };
  },
  save() { return STATS.serialize(); },
  load(o) { STATS.load(o); last = null; },
});
export function installStats(game) { hook(game); }

export function statsScreen(game) {
  const ui = game.ui, box = document.createElement('div'); box.className = 'panel wide';
  const grid = document.createElement('div'); grid.style.cssText = 'display:grid;grid-template-columns:repeat(3,1fr);gap:calc(var(--gui,2)*3px) calc(var(--gui,2)*8px);margin-bottom:calc(var(--gui,2)*6px)';
  for (const [g, k, f] of ROWS) { const v = STATS.get(k), d = document.createElement('div'); d.innerHTML = `<span style="opacity:.7;display:inline-block;width:2em;text-align:center">${g}</span><b>${f ? f(v) : Math.round(v)}</b>`; grid.appendChild(d); }
  box.appendChild(grid);
  const strip = (glyph, map, iconOf) => {
    const row = document.createElement('div'); row.style.cssText = 'display:flex;flex-wrap:wrap;gap:calc(var(--gui,2)*4px);align-items:center;margin:calc(var(--gui,2)*2px) 0';
    row.innerHTML = `<span style="opacity:.7;width:2em;text-align:center">${glyph}</span>`;
    for (const [k, v] of top(map)) { const c = document.createElement('span'); const ic = iconOf(k); c.innerHTML = (ic ? `<img src="${ic}" style="width:calc(var(--gui,2)*12px);vertical-align:middle;image-rendering:pixelated">` : '◉') + ` ${v}`; c.title = ITEMS[k]?.display || String(k); row.appendChild(c); }
    box.appendChild(row);
  };
  strip('⛏', STATS.mined, id => ITEMS[id] ? ui.icon(id) : null);
  strip('▦', STATS.placed, id => ITEMS[id] ? ui.icon(id) : null);
  strip('⚔', STATS.killed, () => null);
  const ok = document.createElement('button'); ok.className = 'btn'; ok.innerHTML = '&#10003;'; ok.onclick = () => ui.close(); box.appendChild(ok);
  ui.show(box, { dark: true });
}
void B;
