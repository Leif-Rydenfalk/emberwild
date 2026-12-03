// Cold (Leif v0.53.112: "we need a freezing effect. if you don't have a torch or armor and shelter when it's raining like this
// you should get cold and freeze"). Out in rain or snow (the overworld, by biome) with nothing over your head builds chill; armour
// and a torch in hand slow it (the torch hisses). Any block overhead (stone, glass, leaves) shelters you; a fire, campfire or lava beside you warms.
// It never hurts without warning: frost creeps in from the screen edges, a line says you are cold, another says you are freezing,
// and only COLD.grace ticks after that does frost bite, never below COLD.floor health. Peaceful never hurts.
import { BLOCKS } from '../blocks.js';

export const COLD = { damage: true, max: 600, gainPerTick: 1, armourRelief: 0.2, torchRelief: 0.5, warnAt: 0.35, coolPerTick: 3, grace: 200, damageEvery: 80, floor: 6, slowAt: 0.5, roofScan: 64, quiet: { cold: 400, freezing: 200 } };   // quiet: ticks before the same line is said again (patchy cover)
export const COLD_MSG = { cold: 'You are getting cold. Find a roof or a fire.', freezing: 'You are freezing. Roof or fire, now.' };

// state: { chill, full (ticks spent at full chill), warned (0 none, 1 cold, 2 freezing), since: ticks since each line was said }
// ctx: { wet, sheltered, nearFire, torchHeld, armourPieces, tick, health, peaceful } -> { state, hurt, hiss, warn: null | 'cold' | 'freezing' }
export function coldStep(state, ctx) {
  const c = COLD, s = { chill: state?.chill || 0, full: state?.full || 0, warned: state?.warned || 0, since: { cold: (state?.since?.cold ?? 1e9) + 1, freezing: (state?.since?.freezing ?? 1e9) + 1 } };
  if (!ctx.wet || ctx.sheltered || ctx.nearFire) {
    s.chill = Math.max(0, s.chill - c.coolPerTick); s.full = 0; s.warned = 0;   // any relief: the warnings are given again before frost may bite again
    return { state: s, hurt: false, hiss: false, warn: null };
  }
  const rate = c.gainPerTick * (1 - Math.min(0.8, (ctx.armourPieces || 0) * c.armourRelief)) * (ctx.torchHeld ? 1 - c.torchRelief : 1);
  s.chill = Math.min(c.max, s.chill + rate);
  let warn = null, hurt = false;
  if (s.warned < 1 && s.chill >= c.max * c.warnAt) { s.warned = 1; warn = 'cold'; }
  if (s.chill >= c.max) {
    if (s.warned < 2) { s.warned = 2; warn = 'freezing'; s.full = 0; }
    s.full++;
    hurt = c.damage && !ctx.peaceful && s.full > c.grace && (ctx.health ?? 20) > c.floor && (ctx.tick | 0) % c.damageEvery === 0;
  } else s.full = 0;
  // patchy cover resets the warnings at every gap: the same line is not repeated straight away (freezing's quiet is no
  // longer than the grace, so frost never bites long after the last time it was said)
  if (warn) { if (s.since[warn] <= c.quiet[warn]) warn = null; else s.since[warn] = 0; }
  return { state: s, hurt, hiss: !!ctx.torchHeld, warn };   // a torch in the open rain smokes and hisses, and still keeps some of the cold off
}
export const coldSlow = chill => (chill / COLD.max > COLD.slowAt ? 1 - 0.3 * ((chill / COLD.max - COLD.slowAt) / (1 - COLD.slowAt)) : 1);

// anything over the head keeps the rain off: a solid block (glass and leaves too), not only an opaque one
export function shelteredAt(world, x, y, z) {
  const X = Math.floor(x), Y = Math.floor(y), Z = Math.floor(z);
  if (world.skyExposed && !world.skyExposed(X, Y, Z)) return true;
  for (let dy = 0; dy < COLD.roofScan; dy++) { const id = world.get(X, Y + dy, Z); if (id > 0 && BLOCKS[id]?.solid) return true; }
  return false;
}

// ---------------------------------------------------------------- frost on the screen edges (browser only): pixel crystals
let frost = null, shownK = -1;
export function frostOverlay(k) {
  const q = Math.round(Math.max(0, Math.min(1, k)) * 20) / 20;
  if (q === shownK) return;
  if (!frost) {
    if (!q || typeof document === 'undefined' || typeof document.createElement !== 'function' || typeof document.body?.append !== 'function') return;
    frost = document.createElement('canvas'); frost.width = 160; frost.height = 90; frost.className = 'frost';
    frost.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;pointer-events:none;z-index:4;image-rendering:pixelated;transition:opacity 0.5s';
    const g = frost.getContext?.('2d');
    if (g) {
      let a = 0x2f6b; const rnd = () => ((a = (Math.imul(a, 48271) >>> 0) % 0x7fffffff) / 0x7fffffff);
      for (let y = 0; y < 90; y++) for (let x = 0; x < 160; x++) {
        const edge = Math.min(x, 159 - x, (y) * 1.4, (89 - y) * 1.4) / 34;   // 0 at the rim, 1 where the frost ends
        if (edge >= 1) continue;
        const n = rnd(), body = (1 - edge) ** 2 * (0.35 + 0.65 * n);
        if (n < (1 - edge) * 0.9) { g.fillStyle = `rgba(${n < 0.08 ? '235,248,255' : '160,200,232'},${Math.min(0.9, body + (n < 0.08 ? 0.35 : 0)).toFixed(2)})`; g.fillRect(x, y, 1, 1); }
      }
    }
    document.body.append(frost);
  }
  shownK = q; frost.style.opacity = String(q); frost.style.display = q ? 'block' : 'none';
}
