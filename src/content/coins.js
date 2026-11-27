// Coins (ids 32500-32599; 32500-32501 used): copper is common in our worlds, so a copper coin is the small change
// of the folk (trades take and give it, chests hold a few); a gold coin is the rare one. Minted from nuggets in
// the crafting grid (3 nuggets -> 4 coins, 4 coins -> 3 nuggets; recipes in src/recipes.js addCoins). Items only.
import { registerItem as I } from '../blocks.js';
import { addPainter } from '../textures.js';

// a small struck disc: rim, a darker field, a raised mark, a highlight
function coin(base, dark, lite) {
  return (img, r) => {
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
      const i = (y * 16 + x) * 4, d = Math.hypot(x - 7.5, y - 7.5);
      if (d > 6.2) { img[i + 3] = 0; continue; }
      const rim = d > 5, mark = (Math.abs(x - 7.5) < 1 && Math.abs(y - 7.5) < 3) || (Math.abs(y - 7.5) < 1 && Math.abs(x - 7.5) < 3);
      const c = rim ? base : mark ? lite : dark, f = 0.9 + r() * 0.15 + (x + y < 11 ? 0.08 : 0);
      img[i] = Math.min(255, c[0] * f); img[i + 1] = Math.min(255, c[1] * f); img[i + 2] = Math.min(255, c[2] * f); img[i + 3] = 255;
    }
  };
}
export const COINS = [
  [32500, 'copper_coin', 'copper_nugget', 'Copper Coin', coin([200, 112, 70], [168, 88, 52], [236, 160, 112])],
  [32501, 'gold_coin', 'gold_nugget', 'Gold Coin', coin([236, 196, 72], [196, 150, 40], [255, 232, 140])],
];
for (const [id, name, , display, paint] of COINS) { addPainter('item_' + name, paint); I(id, name, { icon: 'item_' + name, display, orient: false, coin: true }); }
