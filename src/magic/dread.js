// Dread: what evil places do to you, and what you bring back (Leif: "it should be dimmer and darker and have sounds
// and hands and creepy sounds when it's evil, and it should affect your stats and the items you loot from there,
// bringing this evil and power back to make your things more powerful"). Never a number: a word on the effects
// list, the light going out of the world, whispers, dark motes, and later a bench that makes stranger things.
//
//   dread    per player, 0..1 (p.dread): rises in evil places (src/magic/polarity.js evilAt: full in about a minute
//            at a full-evil place), falls in the light, fast at a good home. Effects, all bounded, classic at 0:
//              - healing slows (the classic regen timers run slower, never stop; food gates untouched)
//              - the world dims (game.dreadDim, read by sky.js: sky light, ambient and eye adaptation; shading only)
//              - the screen edge darkens (HUD class fx-dread), a Dread effect shows in words
//              - whispers and dark motes now and then; the ambient uncanny events (ambientfx.js hands, wisps,
//                shadow figures) and the audio dread meter read the same evil through SERVICES.power
//   shadow   per player, saved in the pot (p.pot.shadow, 0..1): the dark power carried home. Grows while dread is
//            high and with kills in evil places, fades over days. Read by haunted making (haunt.js: luckier, stranger,
//            a little cursed), by polarity.js craftContext (crafted things lean dark) and by the home field (nothing:
//            the shadow is yours, not your house's).
//   loot     HOOKS.loot: chests first opened in an evil place carry it (gear, books and remains get a haunted, rarely
//            cursed, essence with dark aspects and power; a holy place blesses). What you carry raises the haunt.
// Registered as the 'dread' system. Pure logic with guarded client-only touches (document, audio, particles).
import { system, HOOKS, SERVICES } from '../registry.js';
import { ITEMS } from '../blocks.js';
import { EFFECTS } from '../effects.js';
import { hash3 } from '../noise.js';
import { evilAt, POLARITY } from './polarity.js';
import { potOf } from './power.js';
import { makeEss } from './essence.js';
import { CAP_EACH } from './whisper.js';

export const DREAD = {
  EVERY: 20,
  RISE: 20 / 1200, FALL: 20 / 900, HOME_FALL: 20 / 240,   // per check: a minute to fill at full evil, 45 s to clear, 12 s at a good home
  MIN: 0.3,                       // below this nothing is felt
  HEAL: 10,                       // regen timer ticks taken back per check at full dread (half the classic pace)
  DIM: 0.6,                       // how far the world dims at full dread (shading only)
  WHISPER: [300, 1100],           // ticks between whispers at full dread (longer when fainter)
  SHADOW_RISE: 20 / 72000, SHADOW_FALL: 20 / 480000, SHADOW_KILL: 0.01, SHADOW_MAX: 1,
  LOOT_MIN: POLARITY.EVIL_MIN, CURSE: 0.25,
  FEAR_R: 18, FEAR_RISE: 0.6, CARRY_MAX: 0.35,   // fear: monsters within FEAR_R in the dark; carried cursed things: a floor
  HEART: [14, 40], BREATH: [120, 400],           // ticks between heartbeats (terror .. unease) and breaths
  HIT: 0.5,                                       // a monster in a fully evil place hits up to x1.5
};
EFFECTS.dread ||= { glyph: 'ᛞ', color: '#4a3a6a', bad: true, noTimer: true };
EFFECTS.grace ||= { glyph: 'ᛉ', color: '#ffe8a0', good: true, noTimer: true };
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const playersOf = g => g.sessions ? [...g.sessions].map(s => s.player).filter(Boolean) : g.player ? [g.player] : [];

// ---- the meter
// one step of a player's dread from the place's evil and holy, and from fear (monsters near in the dark; pure)
export function dreadStep(d, { evil = 0, holy = 0, home = 0, fear = 0 } = {}) {
  d = clamp(d || 0, 0, 1);
  const rise = Math.max(evil, DREAD.FEAR_RISE * fear);
  if (rise >= 0.1) return clamp(d + DREAD.RISE * rise, 0, 1);
  return clamp(d - DREAD.FALL - (home > 0.1 || holy > 0.2 ? DREAD.HOME_FALL * Math.max(home, holy) : 0), 0, 1);
}
// fear of the unknown: hostiles close by in the dark (pure): -> 0..1 from the nearest and the count
export function fearOf(hostiles, p, light = 15) {
  if (!p?.pos || !hostiles?.length) return 0;
  const darkK = light < 0 ? 0.7 : clamp(1 - light / 10, 0, 1); if (darkK <= 0) return 0;
  let f = 0;
  for (const e of hostiles) {
    if (e.dead || !e.def?.hostile) continue;
    const d = Math.hypot(e.pos.x - p.pos.x, e.pos.y - p.pos.y, e.pos.z - p.pos.z); if (d > DREAD.FEAR_R) continue;
    f += (1 - d / DREAD.FEAR_R) * (e.def.boss ? 2 : e.elite ? 1.4 : 1) * (1 + (e.evilK || 0));
  }
  return +clamp(f * darkK, 0, 1).toFixed(3);
}
// the cursed and haunted things you carry weigh on you: a floor under dread, small
export function carriedDread(stacks) {
  let f = 0;
  for (const s of stacks || []) if (s?.ess && (s.ess.o === 'cursed' || s.ess.o === 'haunted')) f += (s.ess.o === 'cursed' ? 0.12 : 0.04) * (1 + (s.ess.t | 0)) / 2;
  return clamp(f, 0, DREAD.CARRY_MAX);
}
export const dreadLevel = d => d >= 0.85 ? 3 : d >= 0.55 ? 2 : d >= DREAD.MIN ? 1 : 0;
// the shadow carried: grows while dread is high (the evil seeps in), fades slowly anywhere else
export function shadowStep(s, d) {
  s = clamp(s || 0, 0, DREAD.SHADOW_MAX);
  return d > 0.5 ? clamp(s + DREAD.SHADOW_RISE * (d - 0.5) * 2, 0, DREAD.SHADOW_MAX) : clamp(s - DREAD.SHADOW_FALL, 0, DREAD.SHADOW_MAX);
}
export const shadowOf = p => clamp(p?.pot?.shadow || 0, 0, 1);
export function addShadow(p, amount) { const pot = potOf(p); if (!pot || !(amount > 0)) return 0; pot.shadow = +clamp((pot.shadow || 0) + amount, 0, DREAD.SHADOW_MAX).toFixed(4); return pot.shadow; }
// slower healing: the classic regen timer counts up every tick; dread takes some of it back (never all)
export function healDrag(p, d) {
  if (!(d >= DREAD.MIN) || !(p.regenTimer > 0)) return 0;
  const k = Math.min(p.regenTimer, Math.round(DREAD.HEAL * d));
  p.regenTimer -= k; return k;
}

// ---- loot: what a chest first opened in an evil (or holy) place carries
const gearOf = d => !!d && !d.isBlock && (!!d.durability || !!d.armor);
const REMAINS_RE = /bone|skull|head$|feather|hide|scale|membrane|tear|silk|string|fang|claw|tooth/;
export function markLoot(items, { evil = 0, holy = 0 }, seed = 0) {
  if (!Array.isArray(items)) return 0;
  let n = 0;
  items.forEach((st, i) => {
    if (!st) return;
    const d = ITEMS[st.id]; if (!d) return;
    const u = k => hash3(seed | 0, i, st.id | 0, 7001 + k);
    const gear = gearOf(d), book = !!st.book || /book|tome|folio|scroll/.test(d.name), remains = REMAINS_RE.test(d.name);
    if (!gear && !book && !remains) return;
    const e = st.ess && typeof st.ess === 'object' ? st.ess : { v: 1, o: null, t: 0, a: {} };
    if (evil >= DREAD.LOOT_MIN) {
      const cursed = evil >= 0.7 && u(0) < DREAD.CURSE * evil;
      const t = Math.max(e.t | 0, evil >= 0.75 ? 3 : evil >= 0.5 ? 2 : 1), s = CAP_EACH * (0.4 + 0.6 * evil);
      const a = { ...(e.a || {}) }; a.dark = Math.max(a.dark || 0, s); a.decay = Math.max(a.decay || 0, s * 0.5); if (cursed) a.frailty = Math.max(a.frailty || 0, s * 0.3);
      const p = gear ? Math.max(e.p || 0, Math.round(Math.min(1, 0.2 + 0.6 * evil) * 20) / 20) : e.p;
      st.ess = { ...makeEss(cursed ? 'cursed' : 'haunted', t, a, e.q, { p }), ...(e.f ? { f: e.f } : {}), ...(e.d ? { d: e.d } : {}), ...(e.k ? { k: e.k } : {}), ...(e.i ? { i: e.i } : {}), pol: -1, ...(e.w ? { w: e.w } : {}), ...(e.from ? { from: e.from } : {}) };
      if (gear && !st.ess.d?.includes('shadow_tempered') && u(1) < 0.5 * evil) st.ess.d = [...(st.ess.d || []), 'shadow_tempered'].slice(0, 3);
      n++;
    } else if (holy >= POLARITY.HOLY_MIN) {
      const t = Math.max(e.t | 0, holy >= 0.75 ? 3 : holy >= 0.5 ? 2 : 1), s = CAP_EACH * (0.4 + 0.6 * holy);
      const a = { ...(e.a || {}) }; a.light = Math.max(a.light || 0, s); a.ward = Math.max(a.ward || 0, s * 0.5);
      const p = gear ? Math.max(e.p || 0, Math.round(Math.min(1, 0.15 + 0.5 * holy) * 20) / 20) : e.p;
      st.ess = { ...makeEss('blessed', t, a, e.q, { p }), ...(e.f ? { f: e.f } : {}), ...(e.d ? { d: e.d } : {}), ...(e.k ? { k: e.k } : {}), ...(e.i ? { i: e.i } : {}), pol: 1 };
      if (gear && !st.ess.d?.includes('hearth_made') && u(1) < 0.4 * holy) st.ess.d = [...(st.ess.d || []), 'hearth_made'].slice(0, 3);
      n++;
    }
  });
  return n;
}
HOOKS.loot.push((game, be, x, y, z) => {
  if (!Array.isArray(be?.items)) return;
  const e = evilAt(game, x, y, z);
  if (e.evil < DREAD.LOOT_MIN && e.holy < POLARITY.HOLY_MIN) return;
  markLoot(be.items, e, hash3(x, y, z, (game.seed | 0) + 6011) * 1e9 | 0);
});

// ---- felt (client only)
let styled = false;
function hud(on, level) {
  if (typeof document === 'undefined' || typeof document.querySelector !== 'function') return;
  const h = document.querySelector('.hud'); if (!h?.classList) return;
  if (!styled) {
    styled = true;
    const st = document.createElement('style');
    st.textContent = '.hud.fx-dread .vignette{background:radial-gradient(ellipse at center,transparent 45%,rgba(6,2,14,.62));animation:gloompulse 5s ease-in-out infinite}.hud.fx-dread-3 .vignette{background:radial-gradient(ellipse at center,transparent 32%,rgba(4,0,10,.8))}';
    document.head?.appendChild(st);
  }
  h.classList.toggle('fx-dread', !!on); h.classList.toggle('fx-dread-3', !!on && level >= 3);
}
function whisper(g, p, d, rng) {
  // behind you, a little to one side (forward is (-sin yaw, -cos yaw)): the unseen is where you are not looking
  const x = p.pos.x, y = p.pos.y, z = p.pos.z, a = (p.yaw || 0) + (rng() - 0.5) * 1.6, r = 3 + rng() * 5;
  const at = [x + Math.sin(a) * r, y + 0.5 + rng(), z + Math.cos(a) * r];
  try { if (g.audio?.ambience?.whisper) g.audio.ambience.whisper([at[0] - 0.5, at[1] - 1, at[2] - 0.5]); else g.audio?.play?.('whisper'); } catch { /* no audio */ }
  g.events?.emit?.('creepy', { kind: 'whisper', x: at[0], y: at[1], z: at[2], dread: d });
  if (g.particles?.spark) for (let i = 0, n = 2 + Math.floor(d * 4); i < n; i++) g.particles.spark(at[0] + (rng() - 0.5) * 2, y + rng() * 0.6, at[2] + (rng() - 0.5) * 2, 0x1a0c2a);
}

// the body: a heartbeat (two low thumps) that quickens with fear, a slow breath now and then; synthesized here so
// it works today, the ambience builder's samples can take over through audio.fear(kind, k) when it exists
function heartbeat(g, k) {
  const au = g.audio; if (!au?.ctx) return;
  if (typeof au.fear === 'function') { au.fear('heart', k); return; }
  if (!au.tone) return;
  const t = au.ctx.currentTime + 0.02, v = 0.03 + 0.05 * k;
  au.tone(t, 52, 0.12, v, 'sine', -20); au.tone(t + 0.17, 44, 0.16, v * 0.8, 'sine', -16);
}
function breath(g, k) {
  const au = g.audio; if (!au?.ctx) return;
  if (typeof au.fear === 'function') { au.fear('breath', k); return; }
  if (au.ambience?.whisper) au.ambience.whisper(null);   // the closest thing to a breath at your ear
}

// ---- the system
const timers = new WeakMap();
const fearTimers = { heart: 0, breath: 0 };
export const DreadSystem = system({
  name: 'dread',
  tick(g) {
    const t = g.ticks | 0; if (t % DREAD.EVERY !== 0) return;
    const ps = playersOf(g), client = typeof document !== 'undefined';
    let shown = 0;
    for (const p of ps) {
      if (!p?.pos || p.dead || p.mode === 'creative') { if (p) p.dread = 0; continue; }
      const e = evilAt(g, p.pos.x, p.pos.y, p.pos.z, true);   // soft: a cold spot is asked again (round 5)
      let home = 0; try { home = e.field && e.field.good > 0.2 ? e.field.good * (0.5 + 0.5 * (e.field.enclosure || 0)) : 0; } catch { home = 0; }
      let light = 15; try { const v = g.world.blockLightAt?.(Math.floor(p.pos.x), Math.floor(p.pos.y + 1), Math.floor(p.pos.z)); if (typeof v === 'number') light = v < 0 ? -1 : Math.max(v, g.world.skyExposed?.(p.pos.x, p.pos.y + 1.6, p.pos.z) ? 15 * Math.max(0, Math.min(1, ((g.time ?? 6000) % 24000) < 12500 ? 1 : 0)) : 0); } catch { light = 15; }
      const fear = p.fear = fearOf(g.entities?.list, p, light);
      const floor = carriedDread([...(p.inv || []), ...(p.armor || []), ...(p.offhand || [])]);
      const d = p.dread = +Math.max(floor, dreadStep(p.dread, { evil: e.evil, holy: e.holy, home, fear })).toFixed(4);
      const pot = potOf(p); if (pot) pot.shadow = +shadowStep(pot.shadow, d).toFixed(4);
      const lvl = dreadLevel(d);
      if (lvl) { p.fx?.add?.('dread', lvl, DREAD.EVERY * 2); healDrag(p, d); }
      if (e.holy >= POLARITY.HOLY_MIN && d < DREAD.MIN) p.fx?.add?.('grace', 1, DREAD.EVERY * 2);
      if (p === g.player) {
        shown = lvl;
        g.dreadDim = +(DREAD.DIM * Math.max(0, d - 0.15) / 0.85).toFixed(3);   // sky.js reads it (shading only)
        // fear: the body (heartbeat, breath), the camera (main.js tremble), the grade (post.js colour drains)
        const terror = clamp(0.6 * fear + 0.4 * Math.max(0, d - DREAD.MIN) / (1 - DREAD.MIN), 0, 1);
        g.fear = { level: terror, shake: +(fear * (0.4 + 0.6 * d)).toFixed(3), dread: d };
        if (g.post) g.post.fear = +(0.5 * terror + 0.5 * Math.max(0, d - 0.2)).toFixed(3);
        if (client && terror > 0.12) {
          fearTimers.heart -= DREAD.EVERY; fearTimers.breath -= DREAD.EVERY;
          if (fearTimers.heart <= 0) { heartbeat(g, terror); fearTimers.heart = DREAD.HEART[1] - (DREAD.HEART[1] - DREAD.HEART[0]) * terror; }
          if (fearTimers.breath <= 0 && d >= DREAD.MIN) { breath(g, terror); fearTimers.breath = DREAD.BREATH[1] - (DREAD.BREATH[1] - DREAD.BREATH[0]) * terror + Math.random() * 100; }
        }
        if (client && lvl) {
          let tm = timers.get(p); if (tm === undefined) { tm = DREAD.WHISPER[1]; timers.set(p, tm); }
          tm -= DREAD.EVERY;
          if (tm <= 0) { const rng = Math.random; whisper(g, p, d, rng); tm = DREAD.WHISPER[0] + (DREAD.WHISPER[1] - DREAD.WHISPER[0]) * (1 - d) + rng() * 300; }
          timers.set(p, tm);
        }
      }
    }
    if (client) hud(shown > 0, shown);
  },
});
// monsters in evil places hit harder (e.evilK from aura.js bold(); bounded, x1.5 at a fully evil place, never a boss' own scaling twice)
HOOKS.playerHurt.push((p, amount, cause, from, attacker) => {
  const k = attacker?.evilK; if (!(k > 0) || !(amount > 0)) return undefined;
  return amount * (1 + DREAD.HIT * Math.min(1, k));
});
// kills in evil places feed the shadow (souls.js multiplies the souls themselves)
export function onEvilKill(g, p, e) {
  if (!p || !e?.pos) return 0;
  const ev = evilAt(g, e.pos.x, e.pos.y, e.pos.z).evil; if (ev < 0.1) return 0;
  return addShadow(p, DREAD.SHADOW_KILL * ev * (e.def?.boss ? 10 : e.elite ? 3 : 1));
}
export const dreadOf = p => clamp(p?.dread || 0, 0, 1);
SERVICES.dread = { onEvilKill, dreadOf, shadowOf, addShadow, markLoot, DREAD };
