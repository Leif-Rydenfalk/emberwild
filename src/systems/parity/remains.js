// Remains (Leif: "each bone has a stat. Each bone comes from somewhere and is special and contains stats"): bones,
// skulls, hides, feathers, scales, membranes, tears and silk dropped by a mob carry an individual record of where
// they came from (the mob kind, its individual traits from e.ind, the place and depth, the realm, how it died) and
// stats derived from it (power, polarity light / dark, soul weight, quality, an aspect), as stack essence (stack.ess,
// kept per unit by src/magic/essence.js units: never averaged). Crafting passes the aspects on (aura.js craftedEss)
// along with the souls / haunted luck; bone meal from strong bones grows more. Words only for the mystical part:
// ess.w ('restless, old, heavy with souls') and ess.from ('from a bone archer in the deep').
import { ITEMS, BY_NAME as B, BLOCKS } from '../../blocks.js';
import { system } from '../../registry.js';
import { CAP_EACH } from '../../magic/whisper.js';
import { soulsFor } from './souls.js';

export const REMAINS = new Set(['bone', 'feather', 'leather', 'rabbit_hide', 'tide_scale', 'dusk_membrane', 'night_membrane', 'hush_echo', 'gel_ball', 'ink_sac', 'scute', 'wail_tear', 'string', 'ash_skull', 'mirewalker_head', 'bone_archer_skull', 'bloomer_head', 'crawler_head', 'spiral_conch', 'gust_core']);
const SEA = 120;
// the record and its stats for remains of `e` (pure; ctx: { y, dim, biome, structure, cause })
export function remainsOf(e, ctx = {}) {
  const d = e.def || {}, ind = e.ind || {}, depth = Math.max(0, SEA - (ctx.y ?? e.pos?.y ?? SEA));
  const dark = !!(d.undead || d.hostile && !d.animal), deep = depth > 60, realm = ctx.dim === 1 ? 'ember' : ctx.dim === 2 ? 'void' : null;
  const souls = soulsFor(e), old = ind.age === 'old', young = ind.age === 'young', scarred = (ind.scars || []).length > 0;
  let power = Math.min(3, (d.xp || 2) / 10 + (e.elite ? 1 : 0) + (d.boss ? 2 : d.mini ? 1 : 0) + Math.min(1, depth / 200) + (realm ? 0.5 : 0) + (old ? 0.3 : 0) + (ind.stats?.health ? Math.max(0, ind.stats.health - 1) : 0));
  const t = power >= 2 ? 3 : power >= 1.1 ? 2 : power >= 0.45 ? 1 : 0;
  const pol = dark ? -1 : 1, s = CAP_EACH * (0.3 + 0.7 * t / 3);
  const a = {};
  if (dark) { a.dark = +(s).toFixed(4); if (d.undead) a.decay = +(s * 0.5).toFixed(4); } else { a.life = +(s).toFixed(4); }
  if (realm === 'ember') a.warmth = +(s * 0.6).toFixed(4); if (realm === 'void') a.levity = +(s * 0.6).toFixed(4);
  if (deep) a.lore = +(s * 0.4).toFixed(4);
  const words = [dark ? (d.undead ? 'restless' : 'grim') : 'wild', old ? 'old' : young ? 'young' : null, scarred ? 'scarred' : null, e.elite ? 'proud' : null,
    souls >= 30 ? 'heavy with souls' : souls >= 8 ? 'touched by souls' : null, ctx.cause === 'burn' ? 'scorched' : null].filter(Boolean);
  const where = realm === 'ember' ? 'in the Ember Realm' : realm === 'void' ? 'in the Void' : ctx.structure ? `in the ${String(ctx.structure).replace(/_/g, ' ')}` : depth > 200 ? 'in the deep' : depth > 40 ? 'under ground' : ctx.biome ? `in the ${String(ctx.biome).replace(/_/g, ' ')}` : null;
  const who = (e.tag || d.display || e.type || 'creature').toLowerCase();
  return { v: 1, o: 'remains', t, a, q: +(Math.min(1, power / 3)).toFixed(3), pol, soul: souls, w: words.join(', '), from: `from ${/^[aeiou]/.test(who) ? 'an' : 'a'} ${who}${where ? ' ' + where : ''}`,
    src: { mob: e.type, elite: !!e.elite, age: ind.age || null, traits: ind.traits || [], scars: ind.scars || [], depth: Math.round(depth), realm, cause: ctx.cause || 'slain' } };
}
// mark the remains a kill just dropped (the drops spawned at the mob a moment ago)
export function markDrops(g, e) {
  const E = g.entities, now = g.ticks || 0; if (!E?.drops) return 0;
  let ctx = { y: e.pos.y, dim: g.world?.dim | 0, cause: e.burn > 0 ? 'burn' : e.playerHitAt !== undefined && now - e.playerHitAt <= 100 ? 'slain' : 'died' };
  try { ctx.biome = g.gen?.column?.(Math.floor(e.pos.x), Math.floor(e.pos.z))?.biome; const st = g.gen?.structureAt?.(ctx.dim, e.pos.x, e.pos.z); ctx.structure = st ? (typeof st === 'string' ? st : st.kind || st.type) : null; } catch { /* no generator in tests */ }
  let ess = null, n = 0;
  for (let i = E.drops.length - 1; i >= 0 && i >= E.drops.length - 12; i--) {
    const d = E.drops[i]; if (!d || (d.age || 0) > 2 || Math.hypot(d.pos.x - e.pos.x, d.pos.z - e.pos.z) > 1.5) continue;
    if (!REMAINS.has(ITEMS[d.id]?.name)) continue;
    ess ||= remainsOf(e, ctx);
    d.extra = { ...(d.extra || {}), ess }; n++;
  }
  return n;
}
// strong bone meal grows more: one more growth step from tier 2 up, two from tier 3
let wrapped = false;
function wrapBoneMeal(applyBoneMeal) {
  const d = ITEMS[B.bone_meal]; if (!d || wrapped || !d.onUse) return; wrapped = true;
  const o = d.onUse;
  d.onUse = (args) => { const st = args.stack, t = st?.ess?.o === 'remains' || st?.ess?.t ? st.ess.t | 0 : 0, hit = args.hit; const r = o(args); if (r && hit && t >= 2) for (let k = 0; k < t - 1; k++) applyBoneMeal(args.game, hit.x, hit.y, hit.z); return r; };
}
let installed = null;
system({
  name: 'parity_remains',
  tick(g) {
    if (installed === g) return; installed = g;
    g.events?.on?.('kill', e => { if (e?.pos) markDrops(g, e); });
    import('../../farming.js').then(m => wrapBoneMeal(m.applyBoneMeal)).catch(() => {});
  },
});
export { BLOCKS };
