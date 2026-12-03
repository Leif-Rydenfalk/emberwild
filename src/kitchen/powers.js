// Food powers: what a meal's soul does to you (Leif 2026-11-29: "more food effects, and evil and good. Powerful").
// Never a number on screen: the words on the effects list, the dread dimming the world, whispers, the light.
//   good     Well Fed (hunger drains slower), Comfort (warmth: cold and slowness gone), Nourishment (no drain), and
//            the dishes' own named effects (src/kitchen/menu.js): mend, might, ward, night sight, swiftness, luck ...
//   evil     a dark meal (cursed ingredients: The Deep, cursed places, dread magic) gives more power and asks a price:
//            your shadow grows (src/magic/dread.js addShadow: what you carry home from evil, the polarity toward the
//            dark), dread comes over you, Craving starts (hunger drains faster, whispers) and when it runs out
//            without another dark meal the withdrawal takes you (weakness, slowness, hunger). The more shadow you
//            carry, the stronger dark food works on you.
//   holy     a blessed meal lifts shadow and dread off you and gives Blessed: dread falls fast, the undead and the
//            evil hit you softer, monsters spawn less around you, at a shrine or a holy place your wounds close,
//            at the second level the undead near you burn in your light. Food cooked at a holy place is blessed,
//            at an evil place it is tainted (sanctify, read by pot.js).
//   feasts   a feast served at the table reaches the pets, followers and folk around it (shareFeast).
// Pure logic with guarded touches (audio, particles, entities); node tests drive it with plain objects.
import { sip } from '../drinks.js';
import { EFFECTS, isUndead } from '../effects.js';
import { EFFECT_NAMES, EFFECT_WHAT } from '../effectsview.js';
import { HOOKS, SERVICES } from '../registry.js';
import { ITEMS, BY_NAME as B } from '../blocks.js';
import { addShadow, shadowOf } from '../magic/dread.js';
import { potOf } from '../magic/power.js';
import { evilAt, POLARITY } from '../magic/polarity.js';
import { soulOfProps, eatProps, eatsProps } from '../itemprops.js';   // blessed / cursed as properties of any food (Leif 2026-11-30)

export const POWERS = {
  SHADOW: 0.02, DREAD: 0.12, CLEANSE: 0.04, CALM: 0.3,      // per tier: shadow added / taken, dread added / taken
  CRAVE: 2400, CRAVE_EX: 0.5, WITHDRAW: 900,                // craving ticks per tier, extra exhaustion, withdrawal ticks
  SATED: 0.35, BLESS: 3600, DARK_BOOST: 0.5,                // drain cut per level, blessed ticks per tier, shadow for +1 level
  HURT: 0.15, SPAWN: 0.6, SPAWN_R: 24, BURN_R: 6, SHRINE_EVERY: 40, FEAST_R: 10,
};
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;

// ---------------------------------------------------------------- the effects (registered once)
Object.assign(EFFECTS, {
  sated: EFFECTS.sated || { glyph: 'ᛟ', color: '#e8b860' },                       // hunger drains slower
  blessed: EFFECTS.blessed || { glyph: 'ᛝ', color: '#fff0b0' },                   // the light walks with you
  craving: EFFECTS.craving || { glyph: 'ᚲ', color: '#6a1a3a', bad: true },        // the hunger for more
});
Object.assign(EFFECT_NAMES, { sated: EFFECT_NAMES.sated || 'Well Fed', blessed: EFFECT_NAMES.blessed || 'Blessed', craving: EFFECT_NAMES.craving || 'Craving' });
Object.assign(EFFECT_WHAT, {
  sated: EFFECT_WHAT.sated || 'hunger drains slower',
  blessed: EFFECT_WHAT.blessed || 'the dark falls away; the dead and the wicked strike softer',
  craving: EFFECT_WHAT.craving || 'the dark meal wants more: hunger drains faster, voices',
});

// ---------------------------------------------------------------- souls of things and dishes
export const soulOfItem = (id, pr = null) => soulOfProps(pr) || ITEMS[id]?.soul || null;
// the soul of a pot from what went in and the recipe: { pol, tier } or null. Cursed things outweigh holy ones a little.
export function soulOfItems(groups, recipeSoul = null) {
  let evil = 0, holy = 0;
  for (const g of groups || []) { const sl = soulOfItem(g.id, g.pr); if (!sl) continue; const w = sl.tier * Math.min(2, g.n); if (sl.pol < 0) evil += w; else holy += w; }
  if (recipeSoul) { if (recipeSoul.pol < 0) evil += recipeSoul.tier * 2; else holy += recipeSoul.tier * 2; }
  const net = holy - evil * 1.2;
  if (Math.abs(net) < 0.5) return null;
  const tier = clamp(Math.max(recipeSoul?.tier || 0, Math.round(Math.abs(net) / 2)), 1, 3);
  return { pol: net > 0 ? 1 : -1, tier };
}
// the place a pot cooked at blesses or taints what comes out (place: { evil, holy } from polarity.evilAt)
export function sanctify(prof, place) {
  if (!prof || !place) return prof;
  const ev = place.evil || 0, ho = place.holy || 0;
  if (ho >= POLARITY.HOLY_MIN && !(prof.soul?.pol < 0 && prof.soul.tier >= 2)) {
    const t = prof.soul?.pol > 0 ? Math.min(3, prof.soul.tier + 1) : 1;
    return { ...prof, soul: { pol: 1, tier: t }, blessed: true };
  }
  if (ev >= POLARITY.EVIL_MIN) {
    const t = prof.soul?.pol < 0 ? Math.min(3, prof.soul.tier + 1) : prof.soul?.pol > 0 ? 0 : 1;
    if (!t) return { ...prof, soul: null };           // the dark place cancels a blessing
    return { ...prof, soul: { pol: -1, tier: t }, tainted: true };
  }
  return prof;
}
// effects of a dish on someone who carries this much shadow: the dark feeds dark food (one level up, at most 3)
export function scaledEffects(effects, soul, shadow) {
  if (!(soul?.pol < 0) || !(shadow >= POWERS.DARK_BOOST)) return effects || [];
  return (effects || []).map(e => EFFECTS[e.key]?.bad ? e : { ...e, level: Math.min(3, (e.level || 1) + 1) });
}

// ---------------------------------------------------------------- eating a soul
// p: the player ({ fx, pot, dread }); soul { pol, tier }. Returns what happened (for tests and the event).
export function applySoul(p, soul, game = null) {
  if (!p || !soul || !soul.tier) return null;
  const t = clamp(soul.tier | 0, 1, 3);
  if (soul.pol < 0) {
    addShadow(p, POWERS.SHADOW * t);
    p.dread = clamp((p.dread || 0) + POWERS.DREAD * t, 0, 1);
    const pot = potOf(p); if (pot) pot.dark = (pot.dark || 0) + t;          // how many dark meals: the craving lasts longer
    const habit = 1 + Math.min(2, (pot?.dark || 0) / 20);
    p.fx?.add?.('craving', t, Math.round(POWERS.CRAVE * t * habit));
    p._kCrave = Math.max(p._kCrave || 0, t);
    if (p.fx?.on?.blessed) p.fx.remove('blessed');                         // the light leaves
    game?.events?.emit?.('creepy', { kind: 'meal', x: p.pos?.x, y: p.pos?.y, z: p.pos?.z, dread: p.dread });
    return { kind: 'evil', tier: t, shadow: shadowOf(p) };
  }
  const pot = potOf(p);
  const sh = shadowOf(p);
  if (pot) pot.shadow = +clamp((pot.shadow || 0) - POWERS.CLEANSE * t, 0, 1).toFixed(4);
  p.dread = clamp((p.dread || 0) - POWERS.CALM * t, 0, 1);
  if (p.fx?.on?.craving) { p.fx.remove('craving'); p._kCrave = 0; }          // the hunger for the dark is eased
  p.fx?.add?.('blessed', Math.min(2, t), POWERS.BLESS * t);
  if (sh > 0.6) p.fx?.add?.('hunger', 1, 200);                              // the light stings a dark soul, but it cleans
  return { kind: 'holy', tier: t, shadow: shadowOf(p) };
}

// ---------------------------------------------------------------- every tick, per player
// sated and craving bend the exhaustion the player gathered since the last tick; craving ends in withdrawal
export function tickPowers(game, p, rng = Math.random) {
  if (!p?.fx) return;
  const fx = p.fx, ex = p.exhaustion;
  if (typeof ex === 'number') {
    const prev = p._kEx ?? ex, d = ex - prev;
    if (d > 0) {
      let k = 1;
      const sat = fx.level('sated'); if (sat) k *= 1 - POWERS.SATED * Math.min(2, sat);
      const cr = fx.level('craving'); if (cr) k *= 1 + POWERS.CRAVE_EX * cr;
      if (k !== 1) p.exhaustion = prev + d * k;
    }
    p._kEx = p.exhaustion;
  }
  // craving: whispers now and then; when it runs out unfed, withdrawal
  const cr = fx.level('craving');
  if (cr) {
    p._kCrave = Math.max(p._kCrave || 0, cr);
    if (rng() < 0.0015 * cr) whisper(game, p, rng);
  } else if (p._kCrave) {
    const t = p._kCrave; p._kCrave = 0;
    fx.add('weakness', t, POWERS.WITHDRAW); fx.add('slow', 1, POWERS.WITHDRAW / 2); fx.add('hunger', t, POWERS.WITHDRAW);
    whisper(game, p, rng);
  }
  // blessed: dread falls away fast; at a shrine wounds close; at the second level the undead near you burn
  const bl = fx.level('blessed');
  if (bl) {
    if (p.dread > 0) p.dread = Math.max(0, p.dread - 0.004 * bl);
    const now = game?.ticks | 0;
    if (now % POWERS.SHRINE_EVERY === 0 && game?.world && p.pos) {
      try { const e = evilAt(game, p.pos.x, p.pos.y, p.pos.z, true); if (e.holy >= POLARITY.HOLY_MIN) { fx.add('mend', 1, POWERS.SHRINE_EVERY + 20); fx.add('grace', 1, POWERS.SHRINE_EVERY * 2); } } catch { /* no field */ }
      if (bl >= 2) burnUndead(game, p);
    }
  }
}
function whisper(game, p, rng) {
  if (!game || !p?.pos) return;
  const a = (p.yaw || 0) + (rng() - 0.5) * 1.6, r = 3 + rng() * 4, at = [p.pos.x + Math.sin(a) * r, p.pos.y + 1, p.pos.z + Math.cos(a) * r];
  try { if (game.audio?.ambience?.whisper) game.audio.ambience.whisper([at[0] - 0.5, at[1] - 1, at[2] - 0.5]); else game.audio?.play?.('whisper'); } catch { /* no audio */ }
  game.events?.emit?.('creepy', { kind: 'whisper', x: at[0], y: at[1], z: at[2], dread: p.dread || 0 });
  if (game.particles?.spark) for (let i = 0; i < 3; i++) game.particles.spark(at[0] + (rng() - 0.5), at[1] + rng() * 0.6, at[2] + (rng() - 0.5), 0x1a0c2a);
}
export function burnUndead(game, p) {
  const list = game?.entities?.list; if (!list || !p?.pos) return 0;
  let n = 0;
  for (const e of list) {
    if (e.dead || !e.fx || !e.pos || !(isUndead(e.def) || (e.evilK || 0) > 0.3)) continue;
    const d = Math.hypot(e.pos.x - p.pos.x, e.pos.y - p.pos.y, e.pos.z - p.pos.z); if (d > POWERS.BURN_R) continue;
    if (isUndead(e.def)) e.fx.instant('heal', 1, 0.25); else e.fx.add('weakness', 1, 60);   // heal harms the undead
    game.particles?.spark?.(e.pos.x, e.pos.y + 1, e.pos.z, 0xfff0b0); n++;
  }
  return n;
}

// ---------------------------------------------------------------- hooks: the light protects, the dark draws
const playersOf = g => g?.sessions ? [...g.sessions].map(s => s.player).filter(Boolean) : g?.player ? [g.player] : [];
export function hurtFilter(p, amount, cause, from, attacker) {
  const bl = p?.fx?.level?.('blessed'); if (!bl || !attacker) return undefined;
  if (isUndead(attacker.def) || (attacker.evilK || 0) > 0.2 || attacker.def?.evil) return amount * (1 - POWERS.HURT * bl);
  return undefined;
}
export function spawnFilter(g, x, y, z) {
  let m = 1;
  for (const p of playersOf(g)) {
    if (!p?.pos || !p.fx) continue;
    const dx = p.pos.x - x, dz = p.pos.z - z; if (dx * dx + dz * dz > POWERS.SPAWN_R * POWERS.SPAWN_R) continue;
    const bl = p.fx.level('blessed'), cr = p.fx.level('craving');
    if (bl) m *= POWERS.SPAWN ** bl; else if (cr) m *= 1 + 0.15 * cr;    // the craving draws them
  }
  return m;
}
let hooked = false;
export function installPowers() {
  if (hooked) return; hooked = true;
  HOOKS.playerHurt.push(hurtFilter);
  HOOKS.spawnMul.push(spawnFilter);
}

// ---------------------------------------------------------------- feasts at the table
// the pets, followers and folk near a served feast share its good (not its curse: the dark feast makes them fierce)
export function shareFeast(game, x, y, z, prof, f = {}) {
  const list = game?.entities?.list; if (!list || !prof) return 0;
  const owner = game.player, R = POWERS.FEAST_R; let n = 0;
  const good = (prof.effects || []).filter(e => !EFFECTS[e.key]?.bad && !EFFECTS[e.key]?.instant);
  for (const e of list) {
    if (e.dead || !e.pos) continue;
    const d = Math.hypot(e.pos.x - x - 0.5, e.pos.y - y, e.pos.z - z - 0.5); if (d > R) continue;
    const ours = e.tamed || e.follower || e.follow || e.squad || (e.owner && (e.owner === 'player' || e.owner === game.pets?.ownerKey || e.owner === owner?.pid || typeof e.owner === 'string'));
    if (e.folk) {
      const v = e.folk; if (v.n) { v.n.food = 1; v.n.comfort = clamp((v.n.comfort || 0) + 0.3, 0, 1); v.n.company = clamp((v.n.company || 0) + 0.2, 0, 1); }
      v.feasted = game.ticks | 0; n++;
    } else if (!ours) continue;
    if (e.fx) for (const ef of good) e.fx.add(ef.key, ef.level || 1, ef.ticks);
    if (!e.folk) n++;
    game.particles?.spark?.(e.pos.x, e.pos.y + 1.2, e.pos.z, prof.soul?.pol < 0 ? 0x5a1030 : 0xffd890);
  }
  game.events?.emit?.('feast', { x, y, z, name: f.name, shared: n, soul: prof.soul || null });
  return n;
}

// a drink goes to the head a little (src/drinks.js): told before it does, and never harm
function drank(game, p) {
  const s = sip(p, game.ticks | 0);
  if (s === 'warn') game.ui?.toast?.('The drink is warming you. One more so soon and your head will swim.');
  else if (s === 'tipsy') { p.fx?.add?.('nausea', 1, 240); game.ui?.toast?.('Your head swims. Wait a while before the next.'); }
}
// ---------------------------------------------------------------- plain foods (no profile on the stack)
// main.js rolls their eatFx; their soul, cures and returned bottle are applied here from the 'eat' event
// pr: the properties of the item eaten (blessed bread is bread with { blessed: 1 }: its soul and effects come from there)
export function onEatItem(game, id, pr = null) {
  const d = ITEMS[id], p = game?.player; if (!d || !p) return null;
  if (d.drink) drank(game, p);
  if (d.returns && p.mode !== 'creative') { const fl = typeof d.returns === 'string' ? B[d.returns] : B.glass_flask; if (fl !== undefined && p.give?.(fl, 1) > 0) game.entities?.dropItem?.(fl, 1, p.pos.x, p.pos.y + 1, p.pos.z); }
  if (d.menuCures && p.fx?.on) for (const c of d.menuCures) if (p.fx.on[c]) p.fx.remove(c);
  if (eatsProps(pr)) return eatProps(p, pr, applySoul, game);   // a soul (blessed / cursed) or effects (rotten: nausea, hunger)
  return d.soul ? applySoul(p, d.soul, game) : null;
}

// for other packages (the kingdom builder, beacons, villagers): how a player stands with the light and the dark of food
SERVICES.food = { ...(SERVICES.food || {}), applySoul, sanctify, soulOfItems, shareFeast, blessed: p => p?.fx?.level?.('blessed') || 0, craving: p => p?.fx?.level?.('craving') || 0 };
