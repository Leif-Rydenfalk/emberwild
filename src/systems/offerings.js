// Gravestone Offerings & Answered Wishes (dark fantasy folklore; docs/DARK-FANTASY-IDEAS-2026-12-05.md 4.4).
// Right-clicking a grave's Offering Bowl (src/content/relics.js) while holding a candle, torch, bread, flower,
// lumen shard, pilgrim's ash, gold or old coin leaves an offering with no menu: a soft chime sounds, a golden
// wick rises into the air, dread eases, and a bounded grace/luck/ward settles over you (once per bowl per day).
// Breaking a grave's offering bowl or gravestone in survival mode chills your flame and raises dread.
// Zero frame cost: purely event-driven + HOOKS.blockDrop. Pure helpers (offeringOf, leaveOffering, onDesecrate) tested.
import { system, HOOKS } from '../registry.js';
import { ITEMS, BY_NAME as B } from '../blocks.js';
import { potOf } from '../magic/power.js';
import { playGhost } from '../audio/ghost.js';

export const OFFER_CFG = {
  cooldown: 24000,   // one full in-game day per bowl
  chillDread: 0.25,
  chillShadow: 0.02,
};

// classify an item name into an offering tier, or null if not an offering
export function offeringOf(name = '') {
  if (!name) return null;
  if (/candle|torch|lumen_shard|pilgrim_ash|lantern/.test(name)) {
    return { kind: 'light', dreadClear: 0.45, shadowEase: 0.02, wardT: 600, luckT: 0, xp: 0, pitch: 1.45, color: 0xffe4a0, line: 'A wick rises.' };
  }
  if (/gold_nugget|gold_ingot|old_coin|keeper_token/.test(name)) {
    return { kind: 'gold', dreadClear: 0.35, shadowEase: 0.01, wardT: 900, luckT: 1800, xp: 3, pitch: 1.05, color: 0xffd060, line: 'Gold holds the light.' };
  }
  if (/bread|apple|honey|berry|flower|daisy|bluebell|poppy|rose|lily|orchid|lavender|tulip|sunflower|blossom/.test(name)) {
    return { kind: 'remembrance', dreadClear: 0.25, shadowEase: 0.01, wardT: 0, luckT: 1200, xp: 0, pitch: 1.25, color: 0xf4e4b8, line: 'Not forgotten.' };
  }
  return null;
}

export const offeringState = {
  bowls: {},        // "dim:x,y,z" -> last tick offered
  count: 0,
  toldEmpty: false,
  toldChill: false,
};

export function resetOfferings(saved = null) {
  offeringState.bowls = saved?.bowls && typeof saved.bowls === 'object' ? { ...saved.bowls } : {};
  offeringState.count = saved?.count | 0;
  offeringState.toldEmpty = !!saved?.toldEmpty;
  offeringState.toldChill = !!saved?.toldChill;
}

const bowlKey = (g, x, y, z) => ((g.world?.dim | 0) + ':' + (x | 0) + ',' + (y | 0) + ',' + (z | 0));

// attempt to leave the player's held item in the offering bowl at (x, y, z)
export function leaveOffering(g, x, y, z) {
  const p = g?.player;
  if (!p || p.dead) return null;
  const held = p.held?.() || null;
  const def = held ? ITEMS[held.id] : null;
  const offer = offeringOf(def?.name || '');
  const now = g.ticks | 0, k = bowlKey(g, x, y, z);
  const last = offeringState.bowls[k];
  if (last !== undefined && now >= last && now - last < OFFER_CFG.cooldown) {
    g.ui?.toast?.('The wick still burns here.');
    return 'cooldown';
  }
  if (!offer) {
    if (!offeringState.toldEmpty) {
      offeringState.toldEmpty = true;
      g.ui?.toast?.('Coins and a burnt-down wick. Leave a candle, bread, a flower, or gold.', 'lore');
    }
    return 'hint';
  }
  if (p.mode !== 'creative') p.consumeHeld?.(1);
  offeringState.bowls[k] = now;
  // cap persisted bowl history cleanly
  const keys = Object.keys(offeringState.bowls);
  if (keys.length > 256) delete offeringState.bowls[keys[0]];
  offeringState.count++;

  if (p.dread > 0) p.dread = +Math.max(0, p.dread - offer.dreadClear).toFixed(4);
  const pot = potOf(p);
  if (pot && pot.shadow > 0) pot.shadow = +Math.max(0, pot.shadow - offer.shadowEase).toFixed(4);
  p.fx?.add?.('grace', 1, 600);
  if (offer.wardT > 0) p.fx?.add?.('ward', 1, offer.wardT);
  if (offer.luckT > 0) p.fx?.add?.('luck', 1, offer.luckT);
  if (offer.xp > 0) p.addXp?.(offer.xp);

  const pos = { x: x + 0.5, y: y + 0.6, z: z + 0.5 };
  g.audio?.play?.('bell', { pitch: offer.pitch, pos });
  g.particles?.burst?.(pos.x, pos.y + 0.15, pos.z, offer.color, 12, 0.04);
  g.particles?.glints?.(pos.x, pos.y + 0.9, pos.z, offer.color, 4, 0.25);
  g.ui?.toast?.(offer.line, 'lore');
  g.events?.emit?.('offering', { kind: offer.kind, x, y, z, count: offeringState.count });
  return offer.kind;
}

// robbing/breaking a grave's offering bowl or gravestone chills the player in survival
export function onDesecrate(g, x, y, z, id) {
  const p = g?.player;
  if (!p || p.dead || p.mode === 'creative' || p.mode === 'spectator') return false;
  if (id !== B.offering_bowl && id !== B.gravestone) return false;
  p.dread = +Math.min(1, (p.dread || 0) + OFFER_CFG.chillDread).toFixed(4);
  const pot = potOf(p);
  if (pot) pot.shadow = +Math.min(1, (pot.shadow || 0) + OFFER_CFG.chillShadow).toFixed(4);
  const pos = { x: x + 0.5, y: y + 0.8, z: z + 0.5 };
  if (!playGhost(g, 'whisper', pos, 0.05)) g.audio?.play?.('whisper');
  g.particles?.burst?.(pos.x, pos.y, pos.z, 0x8a78b8, 10, 0.04);
  if (!offeringState.toldChill) {
    offeringState.toldChill = true;
    g.ui?.toast?.('The flame in your hand shudders. What was left for the dead remembers.', 'lore');
  }
  g.events?.emit?.('offering', { kind: 'desecrate', x, y, z });
  return true;
}

HOOKS.blockDrop.push((g, x, y, z, id) => {
  onDesecrate(g, x, y, z, id);
  return undefined;   // never overrides normal block drops
});

let hooked = null;
export const offerings = system({
  name: 'offerings',
  tick(g) {
    if (hooked === g || !g.events?.on) return;
    hooked = g;
    g.events.on('offering_bowl', (x, y, z) => leaveOffering(g, x, y, z));
  },
  save: () => ({ ...offeringState, bowls: { ...offeringState.bowls } }),
  load(o) { resetOfferings(o); },
});
