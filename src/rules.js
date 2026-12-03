// WP7 rules and meta: difficulty, hardcore, the four game modes, game rules, death drops and XP, commands,
// and the accessibility options (key rebinding, invert mouse, brightness, subtitles, reduced motion).
// Pure functions are exported for node tests. install(game) wires the runtime through small wrappers
// ("soft hooks") until the matching one-line hooks land in main.js / player.js / entities.js (see README WP7).
import { BLOCKS, ITEMS, BY_NAME as B } from './blocks.js';
import { system } from './registry.js';
import { EFFECTS } from './effects.js';
import { ENCHANTS } from './enchant.js';
import { spawnXp } from './xporbs.js';
import { STATS, installStats, statsScreen } from './stats.js';

// ---------------------------------------------------------------- rules
export const RULE_DEFS = { keepInventory: true, doFireTick: true, mobGriefing: true, daylightCycle: true, doWeatherCycle: true, doMobSpawning: true, naturalRegeneration: true };
export const DIFFICULTIES = ['peaceful', 'easy', 'normal', 'hard'];
export const MODES = ['survival', 'creative', 'adventure', 'spectator'];
// game.rules is this object: other packages read rules as plain properties (game.rules.doFireTick,
// game.rules.mobGriefing), difficulty as a name ('peaceful'..'hard') and difficultyLevel as 0-3.
export class Rules {
  constructor() {
    this.r = { ...RULE_DEFS }; this.difficulty = 'normal'; this.hardcore = false; this.frozenTime = null;
    for (const k of Object.keys(RULE_DEFS)) Object.defineProperty(this, k, { get: () => this.get(k), set: v => this.set(k, v), enumerable: false });
  }
  get difficultyLevel() { return DIFFICULTIES.indexOf(this.difficulty); }
  get(k) { return k in this.r ? this.r[k] : RULE_DEFS[k]; }
  set(k, v) {
    if (!(k in RULE_DEFS)) return false;
    this.r[k] = typeof v === 'string' ? v === 'true' || v === '1' || v === 'on' : !!v;
    return true;
  }
  setDifficulty(d) { if (this.hardcore) d = 'hard'; if (!DIFFICULTIES.includes(d)) return false; this.difficulty = d; return true; }
  serialize() { return { r: this.r, difficulty: this.difficulty, hardcore: this.hardcore, frozenTime: this.frozenTime, ki: 1 }; }
  // Leif 2026-11-26: keep inventory on for now, still a setting (/gamerule keepInventory false); turned on once for older worlds
  load(o) { this.r = { ...RULE_DEFS, ...(o?.r || {}) }; if (!o?.ki) this.r.keepInventory = true; this.difficulty = o?.difficulty || 'normal'; this.hardcore = !!o?.hardcore; this.frozenTime = o?.frozenTime ?? null; if (this.hardcore) this.difficulty = 'hard'; }
}
export const RULES = new Rules();

// mob damage to the player by difficulty (genre: easy = d/2+1 capped at d, hard = 1.5x)
export function scaleMobDamage(d, diff) {
  if (diff === 'peaceful') return 0;
  if (diff === 'easy') return Math.min(d, d / 2 + 1);
  if (diff === 'hard') return d * 1.5;
  return d;
}
// starvation floor: easy stops at 10 hp, normal at 1, hard kills
export const starveFloor = diff => diff === 'hard' ? 0 : diff === 'normal' ? 1 : 10;
export const ENV_CAUSES = new Set(['fall', 'lava', 'drown', 'starve', 'explosion', 'void', 'cactus', 'burn', 'magic', 'damage', 'arrow', 'freeze']);   // freeze: frost is not a mob, difficulty must not scale it past its floor
export function modeAllows(mode, action) {
  if (mode === 'spectator') return action === 'look';
  if (mode === 'adventure') return action !== 'break' && action !== 'place';
  return true;
}
// what a death costs: with keepInventory nothing; else every stack drops and XP = min(7*level, 100) as orbs
export function deathOutcome(p, rules = RULES) {
  if (rules.get('keepInventory') || p.mode === 'creative' || p.mode === 'spectator') return { keep: true, drops: [], xp: 0 };
  const drops = [...p.inv, ...p.armor, ...(p.offhand || [])].filter(Boolean).map(s => ({ ...s }));
  return { keep: false, drops, xp: Math.min(7 * (p.level || 0), 100) };
}
export function applyDeath(p, out) {
  if (out.keep) return p;
  p.inv = p.inv.map(() => null); p.armor = p.armor.map(() => null); if (p.offhand) p.offhand = p.offhand.map(() => null);
  p.level = 0; p.xp = 0;
  return p;
}

// ---------------------------------------------------------------- command helpers
export function parseCoord(s, base) {
  if (s === undefined) return NaN;
  if (s.startsWith('~')) return Math.floor(base) + (s.length > 1 ? +s.slice(1) : 0);
  return Math.floor(+s);
}
export function parseXYZ(a, i, pos) { return [parseCoord(a[i], pos.x), parseCoord(a[i + 1], pos.y), parseCoord(a[i + 2], pos.z)]; }
export const FILL_MAX = 32768;
// returns the number of voxels set, or -1 when the box is too large
export function fillBox(world, [x0, y0, z0], [x1, y1, z1], id, mode = 'replace') {
  const [ax, bx] = [Math.min(x0, x1), Math.max(x0, x1)], [ay, by] = [Math.min(y0, y1), Math.max(y0, y1)], [az, bz] = [Math.min(z0, z1), Math.max(z0, z1)];
  if ((bx - ax + 1) * (by - ay + 1) * (bz - az + 1) > FILL_MAX) return -1;
  const list = [];
  for (let y = ay; y <= by; y++) for (let z = az; z <= bz; z++) for (let x = ax; x <= bx; x++) {
    const cur = world.get(x, y, z); if (cur < 0) continue;
    const edge = x === ax || x === bx || y === ay || y === by || z === az || z === bz;
    if (mode === 'keep' && cur !== 0) continue;
    if (mode === 'hollow') { list.push([x, y, z, edge ? id : 0]); continue; }
    if (mode === 'outline' && !edge) continue;
    list.push([x, y, z, id]);
  }
  world.setMany(list);
  return list.length;
}
// nearest structure of `kind` using near(dim, x0, z0, x1, z1) -> [{type|kind, x, z}], growing rings to `radius`
export function locate(near, dim, x, z, kind, radius = 4000) {
  let best = null, bd = Infinity;
  for (let r = 256; r <= radius && !best; r *= 2) {
    for (const s of near(dim, x - r, z - r, x + r, z + r)) {
      if ((s.kind || s.type) !== kind) continue;
      const d = Math.hypot(s.x - x, s.z - z); if (d < bd) { bd = d; best = s; }
    }
  }
  return best ? { x: Math.round(best.x), z: Math.round(best.z), y: best.y, dist: Math.round(bd) } : null;
}
export function findId(n) {
  if (!n) return undefined;
  n = n.toLowerCase();
  return B[n] ?? B[n + '_0'] ?? Object.values(ITEMS).find(d => d.display?.toLowerCase() === n.replace(/_/g, ' '))?.id;
}

// commands: name -> (args, game, say). Registered into game.mods.commands (checked before main.js built-ins)
export const COMMANDS = {
  gamemode(a, g, say) {
    const m = MODES.find(x => x.startsWith((a[0] || '').toLowerCase())) || (a[0] === '0' ? 'survival' : a[0] === '1' ? 'creative' : a[0] === '2' ? 'adventure' : a[0] === '3' ? 'spectator' : null);
    if (!m) return say('◇ ' + MODES.join(' · '));
    if (RULES.hardcore && g.meta?.hardcoreDead && m !== 'spectator') return say('☠');
    setMode(g, m); say('◇ ' + m);
  },
  difficulty(a, g, say) { if (a[0] && !RULES.setDifficulty(a[0].toLowerCase())) return say('◇ ' + DIFFICULTIES.join(' · ')); say('◇ ' + RULES.difficulty + (RULES.hardcore ? ' ☠' : '')); },
  gamerule(a, g, say) {
    if (!a[0]) return say(Object.keys(RULE_DEFS).map(k => `${k}=${RULES.get(k)}`).join('  '));
    if (!(a[0] in RULE_DEFS)) return say('? ' + Object.keys(RULE_DEFS).join(' · '));
    if (a[1] !== undefined) { RULES.set(a[0], a[1]); if (a[0] === 'daylightCycle') RULES.frozenTime = RULES.get('daylightCycle') ? null : g.time; }
    say(`${a[0]} = ${RULES.get(a[0])}`);
  },
  effect(a, g, say) {
    const p = g.player;
    if (a[0] === 'clear') { p.fx.clear(); return say('✓'); }
    if (!EFFECTS[a[0]]) return say('◇ ' + Object.keys(EFFECTS).join(' · ') + ' · clear');
    p.fx.add(a[0], Math.max(1, Math.min(10, +(a[2] || 1))), Math.max(1, +(a[1] || 30)) * 20); say(EFFECTS[a[0]].glyph + ' ✓');
  },
  enchant(a, g, say) {
    const s = g.player.held(); if (!s) return say('✕');
    const e = ENCHANTS.find(x => x.key === a[0] || x.name.toLowerCase().replace(/\s/g, '') === (a[0] || '').toLowerCase());
    if (!e) return say('◇ ' + ENCHANTS.map(x => x.key).join(' · '));
    s.ench = { ...(s.ench || {}), [e.key]: Math.max(1, Math.min(e.max, +(a[1] || 1))) }; g.ui?.refresh(); say('✦ ' + e.name);
  },
  weather(a, g, say) {
    const st = (a[0] || '').toLowerCase();
    if (!['clear', 'rain', 'thunder'].includes(st)) return say('◇ clear · rain · thunder');
    const ws = g.weather || g.systems?.find(s => /weather/.test(s.name));
    if (ws?.set) ws.set(st, +(a[1] || 0) * 20 || undefined, g); else if (g.sky?.setWeather) g.sky.setWeather(st); else return say('✕');
    say('☁ ' + st);
  },
  setblock(a, g, say) {
    const [x, y, z] = parseXYZ(a, 0, g.player.pos), id = findId(a[3]);
    if ([x, y, z].some(isNaN) || id === undefined || !BLOCKS[id]) return say('/setblock x y z block');
    g.world.set(x, y, z, id); say('✓');
  },
  fill(a, g, say) {
    const p = g.player.pos, id = findId(a[6]);
    if (id === undefined || !BLOCKS[id]) return say('/fill x1 y1 z1 x2 y2 z2 block [replace|keep|hollow|outline]');
    const n = fillBox(g.world, parseXYZ(a, 0, p), parseXYZ(a, 3, p), id, a[7] || 'replace');
    say(n < 0 ? '✕ > ' + FILL_MAX : '✓ ' + n);
  },
  locate(a, g, say) {
    const st = g.gen?.st; if (!st?.near) return say('✕');
    if (!a[0]) return say('◇ settlement · ruin · watchtower · vault · ember_hall · bastion · …');
    const p = g.player.pos, r = locate(st.near.bind(st), g.world.dim, Math.floor(p.x), Math.floor(p.z), a[0]);
    say(r ? `⌖ ${r.x} ${r.y ?? '~'} ${r.z}  (${r.dist})` : '✕');
  },
  clear(a, g, say) {
    const p = g.player, id = a[0] ? findId(a[0]) : null; let n = 0;
    for (let i = 0; i < p.inv.length; i++) if (p.inv[i] && (id == null || p.inv[i].id === id)) { n += p.inv[i].n; p.inv[i] = null; }
    if (id == null) { p.armor = p.armor.map(() => null); if (p.offhand) p.offhand[0] = null; }
    g.ui?.refresh(); say('✓ ' + n);
  },
  summon(a, g, say) {
    const rel = a.length >= 4, pos = rel ? parseXYZ(a, 1, g.player.pos) : [g.player.pos.x + 2, g.player.pos.y, g.player.pos.z];
    if (pos.some(isNaN)) return say('/summon mob [x y z]');
    const e = g.entities.spawn(a[0], pos[0] + (rel ? 0.5 : 0), pos[1], pos[2] + (rel ? 0.5 : 0));
    say(e ? '✓' : '?');
  },
  options(a, g) { optionsScreen(g); },
  stats(a, g) { statsScreen(g); },
};
export function setMode(g, m) {
  const p = g.player; p.mode = m;
  if (m === 'spectator') p.flying = true; else if (m !== 'creative') p.flying = false;
  if (g.meta) g.meta.mode = m;
  g.ui && (g.ui.lastStats = null); g.ui?.refresh?.();
}

// ---------------------------------------------------------------- options
export const ACTIONS = { forward: 'KeyW', back: 'KeyS', left: 'KeyA', right: 'KeyD', jump: 'Space', sneak: 'ShiftLeft', sprint: 'ControlLeft', inventory: 'KeyE', drop: 'KeyQ', swap: 'KeyF', chat: 'KeyT', advancements: 'KeyL', stats: 'KeyJ' };
export const ACTION_GLYPH = { forward: '↑', back: '↓', left: '←', right: '→', jump: '⤒', sneak: '⤓', sprint: '»', inventory: '▦', drop: '⇩', swap: '⇄', chat: '✎', advancements: 'ᛟ', stats: '⌛' };
export const OPTION_DEFAULTS = { keymap: {}, invertY: false, brightness: 1, subtitles: false, reducedMotion: false };
// physical code -> code the game should see; vacated defaults map to null (swallowed)
export function remapTable(keymap) {
  const t = {}, custom = new Set();
  for (const [act, def] of Object.entries(ACTIONS)) { const c = keymap?.[act]; if (c && c !== def) { t[c] = def; custom.add(c); } }
  for (const [act, def] of Object.entries(ACTIONS)) { const c = keymap?.[act]; if (c && c !== def && !custom.has(def)) t[def] = null; }
  return t;
}
const SUB_GLYPH = { hurt: '✶', hit: '✕', crit: '✷', explode: '✺', door: '▯', pop: '·', xp: '✧', level: '✦', eat: '◔', burp: '◕', splash: '≈', swim: '∿', fuse: '⁂', portal: '◎', travel: '◉', bow: '➶', arrowhit: '➵', chest: '▣', kiln: '♨', shoot: '✹', boss: '☠', teleport: '⌁', ignite: '✲', enchant: 'ᛉ', chapter: 'ᛟ' };
let opts = null, listenersOn = false, subEl = null;
function options(g) { g.settings.wp7 = Object.assign({}, OPTION_DEFAULTS, g.settings.wp7 || {}); return (opts = g.settings.wp7); }
export function applyOptions(g) {
  const o = options(g);
  try { g.renderer.domElement.style.filter = o.brightness !== 1 ? `brightness(${o.brightness})` : ''; } catch {}
  if (o.reducedMotion) g.settings.bob = false;
  if (typeof document !== 'undefined') {
    document.body.classList.toggle('reduced-motion', !!o.reducedMotion);
    if (!document.getElementById('wp7-style')) { const s = document.createElement('style'); s.id = 'wp7-style'; s.textContent = '.reduced-motion *{animation:none!important;transition:none!important}#wp7-subs{position:fixed;right:12px;bottom:90px;display:flex;flex-direction:column;align-items:flex-end;gap:2px;pointer-events:none;font:20px var(--font,monospace);color:#fff;text-shadow:0 0 3px #000;z-index:20}#wp7-subs span{background:#0008;padding:0 6px;transition:opacity .6s}'; document.head.appendChild(s); }
  }
  if (!listenersOn && typeof addEventListener === 'function') { listenersOn = true; bindOptionListeners(g); }
}
function bindOptionListeners(g) {
  const mine = new WeakSet();
  const typing = e => /INPUT|TEXTAREA/.test(e.target?.tagName || '');
  for (const type of ['keydown', 'keyup']) addEventListener(type, (e) => {
    if (mine.has(e) || typing(e) || !opts) return;
    if (type === 'keydown' && e.code === remapCode('stats') && g.locked && !g.ui.open && !g.ui.chatOpen) { statsScreen(g); e.stopImmediatePropagation(); return; }
    const t = remapTable(opts.keymap); if (!(e.code in t)) return;
    e.stopImmediatePropagation();
    if (t[e.code] === null) return;
    const ev = new KeyboardEvent(type, { code: t[e.code], key: e.key, repeat: e.repeat, shiftKey: e.shiftKey, ctrlKey: e.ctrlKey, bubbles: true, cancelable: true });
    mine.add(ev); dispatchEvent(ev);
  }, true);
  addEventListener('mousemove', (e) => {
    if (mine.has(e) || !opts?.invertY || !g.locked) return;
    e.stopImmediatePropagation();
    const ev = new MouseEvent('mousemove', { movementX: e.movementX, movementY: -e.movementY, clientX: e.clientX, clientY: e.clientY, buttons: e.buttons, bubbles: true });
    mine.add(ev); dispatchEvent(ev);
  }, true);
  function remapCode(act) { return opts.keymap?.[act] || ACTIONS[act]; }
}
function subtitle(glyph) {
  if (!opts?.subtitles || typeof document === 'undefined') return;
  if (!subEl) { subEl = document.createElement('div'); subEl.id = 'wp7-subs'; document.body.appendChild(subEl); }
  const s = document.createElement('span'); s.textContent = glyph; subEl.appendChild(s);
  while (subEl.children.length > 5) subEl.firstChild.remove();
  setTimeout(() => (s.style.opacity = '0'), 1400); setTimeout(() => s.remove(), 2100);
}
export function optionsScreen(g) {
  const o = options(g), ui = g.ui, box = document.createElement('div'); box.className = 'panel menu wide';
  const btn = (html, f) => { const b = document.createElement('button'); b.className = 'btn'; b.innerHTML = html; b.onclick = f; box.appendChild(b); return b; };
  const draw = () => {
    box.innerHTML = '';
    const keys = document.createElement('div'); keys.style.cssText = 'display:grid;grid-template-columns:repeat(4,1fr);gap:4px';
    for (const act of Object.keys(ACTIONS)) {
      const b = document.createElement('button'); b.className = 'btn small'; b.textContent = `${ACTION_GLYPH[act]} ${(o.keymap[act] || ACTIONS[act]).replace(/^Key|^Digit/, '')}`;
      b.onclick = () => {
        b.textContent = `${ACTION_GLYPH[act]} …`;
        const f = (e) => { e.preventDefault(); e.stopImmediatePropagation(); removeEventListener('keydown', f, true); if (e.code !== 'Escape') o.keymap[act] = e.code; if (o.keymap[act] === ACTIONS[act]) delete o.keymap[act]; g.saveSettings?.(); draw(); };
        addEventListener('keydown', f, true);
      };
      keys.appendChild(b);
    }
    box.appendChild(keys);
    btn(`⇅ ${o.invertY ? '✓' : '✕'}`, () => { o.invertY = !o.invertY; draw(); });
    btn(`◐ ${o.subtitles ? '✓' : '✕'}`, () => { o.subtitles = !o.subtitles; draw(); });
    btn(`≋ ${o.reducedMotion ? '✓' : '✕'}`, () => { o.reducedMotion = !o.reducedMotion; applyOptions(g); draw(); });
    const row = document.createElement('div'); row.className = 'opt'; const lab = document.createElement('span'); lab.textContent = `☀ ${Math.round(o.brightness * 100)}%`;
    const inp = document.createElement('input'); inp.type = 'range'; inp.min = 0.6; inp.max = 1.6; inp.step = 0.05; inp.value = o.brightness;
    inp.oninput = () => { o.brightness = +inp.value; lab.textContent = `☀ ${Math.round(o.brightness * 100)}%`; applyOptions(g); };
    row.append(lab, inp); box.appendChild(row);
    btn('↺', () => { Object.assign(o, structuredClone(OPTION_DEFAULTS)); applyOptions(g); draw(); });
    btn('&#10003;', () => { g.saveSettings?.(); ui.close(); });
  };
  draw();
  ui.show(box, { dark: true });
}

// ---------------------------------------------------------------- soft hooks (runtime wrappers)
let installed = null;
function wrap(obj, name, f) { const orig = obj[name]; if (typeof orig !== 'function' || orig.wp7) return; const w = function (...a) { return f.call(this, orig, ...a); }; w.wp7 = true; obj[name] = w; }
export function install(g) {
  if (installed !== g) {
    installed = g;
    g.rules = RULES; g.optionsScreen = () => optionsScreen(g); g.statsScreen = () => statsScreen(g);
    installStats(g);
    for (const [k, f] of Object.entries(COMMANDS)) g.mods.commands[k] = { fn: (a, game) => f(a, game, m => game.ui.chat(m, 'sys')), wp7: true };
    // death: drops and XP when keepInventory is off; hardcore ends in spectating
    wrap(g, 'onDeath', function (orig, cause) {
      const p = this.player, out = deathOutcome(p);
      if (!out.keep) {
        // classic drops become a pile at the death spot: nothing despawns (src/pile.js); a glyph points back to it
        const at = this.stash ? this.stash(out.drops, p.pos) : null;
        if (at && this.meta) this.meta.deathPile = { dim: this.world?.dim ?? 0, x: at[0], y: at[1], z: at[2] };
        if (!at) for (const s of out.drops) this.entities.dropItem(s.id, s.n, p.pos.x + (Math.random() - 0.5), p.pos.y + 0.8, p.pos.z + (Math.random() - 0.5), s.ench || s.dmg || s.banner ? { ench: s.ench, dmg: s.dmg, banner: s.banner } : null);
        spawnXp(this, p.pos.x, p.pos.y + 0.5, p.pos.z, out.xp);
        applyDeath(p, out);
      }
      this.events.emit('death', cause);
      const r = orig.call(this, cause);
      if (RULES.hardcore) { this.meta && (this.meta.hardcoreDead = true); setMode(this, 'spectator'); }
      return r;
    });
    // XP: block and kill XP become orbs at the source
    wrap(g, 'breakBlock', function (orig, x, y, z, survival) { this._xpAt = [x + 0.5, y + 0.5, z + 0.5]; try { return orig.call(this, x, y, z, survival); } finally { this._xpAt = null; } });
    wrap(g.entities, 'kill', function (orig, e) { g._xpAt = [e.pos.x, e.pos.y + 0.5, e.pos.z]; try { return orig.call(this, e); } finally { g._xpAt = null; } });
    wrap(g.entities, 'damage', function (orig, e, amount, ...rest) { const r = orig.call(this, e, amount, ...rest); if (r) g.events.emit('dealt', amount); return r; });
    // modes: adventure cannot break or place, spectator only looks
    wrap(g, 'attackOrMine', function (orig, click) {
      const m = this.player.mode;
      if (m === 'spectator') return;
      if (m === 'adventure') { const { ent } = this.target(); if (!ent) { this.mining = null; return; } }
      return orig.call(this, click);
    });
    wrap(g, 'use', function (orig, click) {
      const m = this.player.mode;
      if (m === 'spectator') return;
      if (m === 'adventure') {
        const s = this.player.held(), d = s && ITEMS[s.id], { hit } = this.target();
        const interactive = hit && (hit.def.ui || hit.def.door || hit.def.onUse);
        if (!interactive && d && (d.isBlock || d.places) && !d.food) return;
      }
      return orig.call(this, click);
    });
    if (g.mods?.hooks?.place) g.mods.hooks.place.push(() => (g.player.mode === 'adventure' || g.player.mode === 'spectator' ? false : undefined));
    // subtitles
    if (g.audio) {
      wrap(g.audio, 'play', function (orig, name, ...a) { if (SUB_GLYPH[name]) subtitle(SUB_GLYPH[name]); return orig.call(this, name, ...a); });
      wrap(g.audio, 'mob', function (orig, type, kind, dist = 4) { if (dist < 16) subtitle(kind === 'death' ? '☠' : kind === 'hurt' ? '✶' : '♪'); return orig.call(this, type, kind, dist); });
    }
    applyOptions(g);
  }
  // per player instance (a new Player is made for every world)
  const p = g.player;
  if (p && !p.wp7) {
    p.wp7 = true;
    wrap(p, 'hurt', function (orig, amount, cause = 'damage', from, ...rest) {
      if (this.mode === 'spectator') return false;
      if (!ENV_CAUSES.has(cause)) amount = scaleMobDamage(amount, RULES.difficulty);
      if (cause === 'starve' && this.health - amount < starveFloor(RULES.difficulty)) return false;
      if (amount <= 0) return false;
      const before = this.health, r = orig.call(this, amount, cause, from, ...rest);
      if (r) g.events.emit('hurt', Math.max(0, before - Math.max(0, this.health)));
      return r;
    });
    wrap(p, 'addXp', function (orig, n) { g.events.emit('xp', n); if (g._xpAt && n > 0) { spawnXp(g, ...g._xpAt, n); return; } return orig.call(this, n); });
  }
}

system({
  name: 'wp7.rules',
  tick(g) {
    install(g);
    const p = g.player, d = RULES.difficulty;
    if (!RULES.get('daylightCycle')) { RULES.frozenTime ??= g.time; g.time = RULES.frozenTime; } else RULES.frozenTime = null;
    if (!RULES.get('doMobSpawning') && g.entities) g.entities.spawnTimer = 0;
    if (d === 'peaceful' && g.entities) {
      for (const e of [...g.entities.list]) if (e.def.hostile && !e.def.boss) g.entities.remove(e);
      if (g.ticks % 20 === 0 && !p.dead) { if (p.health < 20) p.health = Math.min(20, p.health + 1); if (p.food < 20) p.food = Math.min(20, p.food + 1); }
    }
    if (!RULES.get('naturalRegeneration') && p.health > 0) p.regenTimer = 0;
    if (p.mode === 'spectator') { p.flying = true; p.invuln = Math.max(p.invuln, 2); p.air = 300; }
  },
  save() { return RULES.serialize(); },
  load(o) {
    RULES.load(o);
    try { if (!o && typeof location !== 'undefined' && new URLSearchParams(location.search).has('hardcore')) { RULES.hardcore = true; RULES.difficulty = 'hard'; } } catch {}
    if (!o && RULES.newHardcore) { RULES.hardcore = true; RULES.difficulty = 'hard'; }   // the skull on the title screen (ui.js title)
    RULES.newHardcore = false;
  },
});
void STATS;
