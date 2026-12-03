// Cozy and Warm (Leif: "when you're inside you feel cozy and heal faster; when you're close to fire too, and warm"),
// souls ("the more monsters you have killed, the better the loot you collect. You collect dead souls"), and one
// luck for loot and making: lootLuck(game, { depth, underground, place }) ("the further down you find something,
// and if it's underground, it should have better effects"). Classic numbers stay the base: regeneration keeps the
// classic food gates (only its pace changes), XP is untouched, loot tables are untouched (luck adds rolls on top).
import { BLOCKS, BY_NAME as B } from '../../blocks.js';
import { system, SERVICES, HOOKS } from '../../registry.js';
import { EFFECTS } from '../../effects.js';
import { rollBonus, strengthOf } from './haunt.js';
import { setLootLuck } from '../../structures.js';
import { auraOf } from '../../magic/aura.js';

// ---------------------------------------------------------------- cozy and warm
export const COMFORT = { every: 20, cozyLight: 8, warmR: 4, lavaR: 7, cozy: 1.5, warm: 1.5, both: 2, homeCozy: 0.25 };
EFFECTS.cozy ||= { glyph: 'ᚹ', color: '#e8c890', good: true, noTimer: true };
EFFECTS.warm ||= { glyph: 'ᚲ', color: '#f0a060', good: true, noTimer: true };
const WARMTH = /^(fire|fire_\d|pale_flame|campfire|soul_campfire|kiln_lit|blast_kiln_lit|smoke_oven_lit|.*hearth.*|.*fireplace.*|torch|lantern|.*_lantern)$/;
const HOT = /^(fire|fire_\d|pale_flame|campfire|kiln_lit|blast_kiln_lit|smoke_oven_lit|.*hearth.*|.*fireplace.*)$/;   // real heat (a torch only lights)
export function comfortAt(world, x, y, z) {
  const get = (a, b, c) => world.get(a, b, c), X = Math.floor(x), Y = Math.floor(y), Z = Math.floor(z);
  let warm = false, light = false;
  for (let dy = -2; dy <= 3 && !warm; dy++) for (let dz = -COMFORT.lavaR; dz <= COMFORT.lavaR && !warm; dz++) for (let dx = -COMFORT.lavaR; dx <= COMFORT.lavaR; dx++) {
    const b = get(X + dx, Y + dy, Z + dz); if (!(b > 0)) continue;
    const n = BLOCKS[b]?.name || '', d2 = dx * dx + dz * dz;
    if (d2 <= COMFORT.warmR * COMFORT.warmR && HOT.test(n)) { warm = true; break; }
    if ((n === 'lava' || BLOCKS[b]?.fluid === 'lava') && d2 >= 4) { warm = true; break; }   // lava warms at a distance (not in it)
    if (d2 <= 25 && (WARMTH.test(n) || (BLOCKS[b]?.light || 0) >= 10)) light = true;
  }
  const roofed = world.skyExposed ? !world.skyExposed(x, y + 1.7, z) : false;
  const bl = world.blockLightAt ? world.blockLightAt(X, Y + 1, Z) : -1;
  const cozy = roofed && (bl >= COMFORT.cozyLight || (bl < 0 && light));
  return { cozy, warm };
}
// extra regeneration ticks a comfort state adds, inside the classic gates (food >= 18 and hurt; the player's own timers)
export function comfortRegen(p, st) {
  const mul = st.cozy && st.warm ? COMFORT.both : st.cozy ? COMFORT.cozy * (1 + (st.home || 0) * COMFORT.homeCozy) : st.warm ? COMFORT.warm : 1;
  if (mul <= 1 || !(p.food >= 18) || !(p.health < 20) || p.dead) return 0;
  const extra = (mul - 1) * COMFORT.every;   // per check, in timer ticks
  p.regenTimer = (p.regenTimer || 0) + extra;
  return extra;
}
function warmUp(p) { p.frozenT = 0; p.freeze = 0; p.wet = 0; if (p.fx?.on?.chill) delete p.fx.on.chill; }   // warmth ends cold and dries you

// ---------------------------------------------------------------- souls
export const SOULS = { perXp: 1, elite: 5, boss: 50, mini: 15, steps: [0, 25, 100, 300, 1000, 3000], scale: 600, evil: 1 };   // evil: x2 souls at a full-evil place
export const soulsFor = e => { const d = e?.def; if (!d || !d.hostile) return 0; let s = Math.max(1, (d.xp || 5) * SOULS.perXp); if (e.elite) s *= SOULS.elite; if (d.boss || e.boss) s *= SOULS.boss; else if (d.mini) s *= SOULS.mini; return Math.round(s); };
export const soulLuck = souls => 1 - Math.exp(-(souls || 0) / SOULS.scale);   // 0..1, slow at first, never quite full
export const soulStep = souls => { let k = 0; for (let i = 0; i < SOULS.steps.length; i++) if ((souls || 0) >= SOULS.steps[i]) k = i; return k; };
export const STATE = { souls: 0 };

// ---------------------------------------------------------------- luck for loot and making
export const LUCK = { deep: 400, deepW: 0.4, under: 0.12, haunted: 0.25, evil: 0.2, home: 0.2, souls: 0.35, sea: 120 };
// game, { depth: blocks below sea level (or y), underground: bool, place: 'haunted' | 'evil' | 'holy' | null, field } -> 0..1
export function lootLuck(game, o = {}) {
  const depth = o.depth ?? (o.y !== undefined ? LUCK.sea - o.y : 0);
  const d = Math.max(0, Math.min(1, depth / LUCK.deep)), deep = LUCK.deepW * d * d * (3 - 2 * d);   // smoothstep toward the deep layers
  const parts = [deep, o.underground ? LUCK.under : 0, o.place === 'haunted' ? LUCK.haunted : o.place === 'evil' ? LUCK.evil : 0,
    LUCK.home * Math.min(1, (o.field?.dark || 0) * 0.5 + (o.field?.power || 0) * 0.5), LUCK.souls * soulLuck(o.souls ?? STATE.souls)];
  let keep = 1; for (const t of parts) keep *= 1 - Math.max(0, Math.min(0.9, t));
  return +(1 - keep).toFixed(4);
}
// bonus effects on a found stack (gear only): the luck is the haunt strength of rollBonus
export function luckyLoot(st, luck, rnd = Math.random) { return rollBonus(st, luck, false, rnd); }
SERVICES.lootLuck = lootLuck; SERVICES.luckyLoot = luckyLoot; SERVICES.soulLuck = () => soulLuck(STATE.souls);

// ---------------------------------------------------------------- HUD glyph (browser only): darker / brighter in steps, no numbers
let hud = null, shown = -1;
function soulHud(g) {
  if (typeof document === 'undefined' || typeof document.createElement !== 'function' || typeof document.body?.append !== 'function') return;
  if (!hud) { hud = document.createElement('div'); hud.style.cssText = 'position:fixed;left:calc(50% - var(--gui,2) * 100px);bottom:calc(var(--gui,2) * 26px);width:calc(var(--gui,2) * 8px);height:calc(var(--gui,2) * 8px);border-radius:50%;pointer-events:none;z-index:5;transition:all 1s'; document.body.append(hud); }
  const k = soulStep(STATE.souls); if (k === shown) return; shown = k;
  hud.style.display = k ? 'block' : 'none';
  hud.style.background = `radial-gradient(circle, rgba(200,220,255,${0.25 + k * 0.12}) 0%, rgba(90,70,160,${0.15 + k * 0.1}) 60%, transparent 70%)`;
  hud.style.boxShadow = `0 0 ${4 + k * 4}px rgba(160,150,255,${0.2 + k * 0.1})`;
}

let installed = null;
system({
  name: 'parity_souls',
  tick(g) {
    const p = g.player; if (!p) return;
    if (installed !== g) {
      installed = g;
      // chests: the structures lane asks once, on first open (depth, underground, place kind, evil / haunted)
      setLootLuck?.(o => { let field = null; try { field = auraOf(g).at(g.player.pos.x, g.player.pos.y + 1, g.player.pos.z); } catch { field = null; }
        return lootLuck(g, { ...o, field, place: o.evil ? 'evil' : /haunt|plague|battlefield|burned|crypt|grave/.test(String(o.place || '')) || o.haunted ? 'haunted' : o.place }); });
      g.events?.on?.('kill', e => {
        const credit = e?.playerHitAt !== undefined && (g.ticks ?? 0) - e.playerHitAt <= 100; if (!credit) return;
        let s = soulsFor(e); if (!s) return;
        // a kill in an evil place frees a heavier soul and leaves its shadow on you (src/magic/dread.js)
        let ev = 0; try { ev = SERVICES.power?.evilAt?.(g, e.pos.x, e.pos.y, e.pos.z).evil || 0; } catch { ev = 0; }
        if (ev > 0) { s = Math.round(s * (1 + SOULS.evil * ev)); SERVICES.dread?.onEvilKill?.(g, g.player, e); }
        STATE.souls += s;
        g.particles?.burst?.(e.pos.x, e.pos.y + (e.h || 1.6) * 0.6, e.pos.z, 0xc8d8ff, 6, 0.04);   // a faint wisp
        g.audio?.play?.('whisper');
      });
    }
    if ((g.ticks || 0) % COMFORT.every === 0) {
      const st = comfortAt(g.world, p.pos.x, p.pos.y, p.pos.z);
      if (st.cozy) p.fx?.add?.('cozy', 1, COMFORT.every * 2); if (st.warm) { p.fx?.add?.('warm', 1, COMFORT.every * 2); warmUp(p); }
      comfortRegen(p, st);
    }
    soulHud(g);
  },
  save() { return { souls: STATE.souls }; },
  load(o) { STATE.souls = o?.souls || 0; shown = -1; },
});
// souls make crafted things luckier too: the haunted-making strength takes them in
HOOKS.soulCraft = [(H) => strengthOf(H, 0.5 * soulLuck(STATE.souls))];
export { B };
