// Enchanting and golden food content (items 33100-33109): the enchanted golden apple with its classic effects.
// Classic golden food (Leif 2026-11-28: "golden apples / golden food give classic effects"):
//   golden apple            4 food, 9.6 saturation, Regeneration II 5 s, Absorption I 2 min (balance.js + alchemy.js)
//   enchanted golden apple  4 food, 9.6 saturation, Regeneration II 20 s, Absorption IV 2 min, Resistance I 5 min,
//                           Fire Resistance 5 min; eaten even when full; found in loot; crafted the old classic way
//                           from 8 gold blocks around an apple
//   golden carrot           6 food, 14.4 saturation, no effect (balance.js)
import { registerItem as I, BY_NAME as B } from '../blocks.js';
import { HOOKS } from '../registry.js';
export const ENCHANTED_GOLDEN_APPLE_FX = [['mend', 2, 400, 1], ['absorption', 4, 2400, 1], ['ward', 1, 6000, 1], ['fire_ward', 1, 6000, 1]];
I(33100, 'enchanted_golden_apple', { icon: 'item_golden_apple', food: 4, sat: 1.2, regen: true, eatFx: ENCHANTED_GOLDEN_APPLE_FX, glint: true, rarity: 3, display: 'Enchanted Golden Apple',
  lore: 'Gold laid over an apple by an old and patient hand; the magic in it never fades.' });
HOOKS.recipes.push(({ shaped }) => {
  if (B.gold_block !== undefined && B.apple !== undefined) shaped(['GGG', 'GAG', 'GGG'], { G: B.gold_block, A: B.apple }, B.enchanted_golden_apple);
});
