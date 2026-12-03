// Cold (Leif v0.53.112: "if you don't have a torch or armor and shelter when it's raining you should get cold and freeze").
// Standing in open rain builds chill; a roof over you, armour on your body, or a dry torch in hand (or a fire beside you) each slow
// it and shelter stops it. A torch does not keep you warm in the rain: it hisses. At full chill you take frost damage and move slower.
// damage is OFF (2026-12-03 review: ignores biome and dimension, glass/leaf roofs do not shelter, a campfire does not warm,
// no warning before the hurt): the chill still builds and a torch still hisses; turn damage on once those are fixed
export const COLD = { damage: false, max: 600, gainPerTick: 1, armourRelief: 0.2, torchRelief: 0.5, warmRelief: 1, coolPerTick: 3, damageEvery: 60, slowAt: 0.5 };
// ctx: { raining, sheltered, torchHeld, nearFire, armourPieces, tick } -> { chill, hurt, hiss }
export function coldStep(chill, ctx) {
  const c = COLD;
  if (!ctx.raining || ctx.sheltered || ctx.nearFire) return { chill: Math.max(0, chill - c.coolPerTick), hurt: false, hiss: false };
  const hiss = !!ctx.torchHeld;   // a torch in the open rain: smoke and a hiss, no warmth
  const rate = c.gainPerTick * (1 - Math.min(0.8, (ctx.armourPieces || 0) * c.armourRelief));
  const next = Math.min(c.max, chill + rate);
  return { chill: next, hurt: c.damage && next >= c.max && (ctx.tick | 0) % c.damageEvery === 0, hiss };
}
export const coldSlow = chill => (chill / COLD.max >= COLD.slowAt ? 1 - 0.3 * ((chill / COLD.max - COLD.slowAt) / (1 - COLD.slowAt)) : 1);
