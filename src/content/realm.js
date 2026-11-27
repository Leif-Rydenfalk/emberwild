// Lore & realms content: the classic realm roles that had no block or item yet (ids 29200-29205, the range
// lead gave this package). Worker-safe: no three.js, no document. The behaviour lives in src/mobs/realm_folk.js.
//   29200 ember_fungus    crimson-fungus role: grows on ember turf in the Emberwood; cinder boars breed on it
//   29201 glimmer_fungus  warped-fungus role: the cold Hush-light fungus of the Glimmerwood; boars shun it
//   29202 iron_nugget    29203 gold_nugget (9 <-> 1 ingot, classic)
//   29204 ember_charge   fire-charge role (blast powder + ember dust + coal -> 3)
//   29205 glimmer_arrow  spectral-arrow role (4 sunshard dust + arrow -> 2)
import { registerBlock as R, registerItem as I, BY_NAME as B } from '../blocks.js';
import { addPainter } from '../textures.js';

const hex = h => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16), 255];
const shade = (c, f) => [Math.min(255, c[0] * f), Math.min(255, c[1] * f), Math.min(255, c[2] * f), c[3] ?? 255];
function paint(fn) { return (img, r) => { const px = (x, y, c) => { if (x < 0 || y < 0 || x > 15 || y > 15) return; const i = (y * 16 + x) * 4; img[i] = c[0]; img[i + 1] = c[1]; img[i + 2] = c[2]; img[i + 3] = c[3] ?? 255; }; for (let i = 0; i < img.length; i++) img[i] = 0; fn(px, r); }; }
const art = (rows, pal) => paint((px, r) => rows.forEach((row, y) => [...row].forEach((ch, x) => { if (pal[ch]) px(x, y, shade(pal[ch], 0.92 + r() * 0.16)); })));

// a squat cap on a short stem, pixel art in the calm style
const FUNGUS = ['', '', '', '.....cccccc', '....cCCCCCCc', '...cCChCCChCc', '...cCCCCCCCCc', '....cccCCccc', '.......ss', '.......ss', '......sss', '.......ss', '......ssss', '.....s.ss.s'];
addPainter('ember_fungus', art(FUNGUS, { c: hex('#7a1a14'), C: hex('#b8321e'), h: hex('#f0a050'), s: hex('#c89a6a') }));
addPainter('glimmer_fungus', art(FUNGUS, { c: hex('#0e5a50'), C: hex('#1c8a78'), h: hex('#ff9a3a'), s: hex('#b8c8a0') }));
addPainter('item_iron_nugget', art(['', '', '', '', '', '......ii', '.....iIIi', '....iIIIIi', '....iIIIIi', '.....iiii'], { i: hex('#8a8a90'), I: hex('#d8d8dc') }));
addPainter('item_gold_nugget', art(['', '', '', '', '', '......gg', '.....gGGg', '....gGGGGg', '....gGhGGg', '.....gggg'], { g: hex('#b8862a'), G: hex('#f0c84a'), h: hex('#fff0a0') }));
addPainter('item_ember_charge', art(['', '', '', '.....oooo', '....oOyyOo', '...oOyYYyOo', '...oyYkkYyo', '...oyYkkYyo', '...oOyYYyOo', '....oOyyOo', '.....oooo'], { o: hex('#3a1a10'), O: hex('#a83a14'), y: hex('#e8781e'), Y: hex('#ffc040'), k: hex('#1a1210') }));
addPainter('item_glimmer_arrow', art(['', '...........ggg', '..........gYYg', '.........gYYg', '........sYg', '.......s', '......s', '.....s', '....s', '..fs', '.ff', 'ff'], { g: hex('#c8a030'), Y: hex('#fff0a0'), s: hex('#8a6a3a'), f: hex('#e8e8e8') }));

R(29200, 'ember_fungus', { orient: false, shape: 'cross', hardness: 0, sound: 'grass', replaceable: false, display: 'Ember Fungus', icon2d: true, onlyOn: ['ember_turf', 'glimmer_turf', 'ashsoil', 'cinderstone'] });
R(29201, 'glimmer_fungus', { orient: false, shape: 'cross', hardness: 0, sound: 'grass', replaceable: false, display: 'Glimmer Fungus', icon2d: true, onlyOn: ['ember_turf', 'glimmer_turf', 'ashsoil', 'cinderstone'], repelsBoars: true });
I(29202, 'iron_nugget', { display: 'Iron Nugget' });
I(29203, 'gold_nugget', { display: 'Gold Nugget' });
I(29204, 'ember_charge', { display: 'Ember Charge', ignites: true });
I(29205, 'glimmer_arrow', { display: 'Glimmer Arrow', ammo: 'arrow', glowTicks: 200 });

// recipes once recipes.js has evaluated (main thread only; the worker never needs them)
let done = false;
export function registerRealmRecipes(m) {
  if (done || !m?.shaped) return false;
  done = true;
  const { shaped, shapeless } = m, src = 'realm';
  const nine = id => Array(9).fill(id);
  if (B.iron_nugget !== undefined) { shapeless(nine(B.iron_nugget), B.iron_ingot, 1, src); shapeless([B.iron_ingot], B.iron_nugget, 9, src); }
  if (B.gold_nugget !== undefined) { shapeless(nine(B.gold_nugget), B.gold_ingot, 1, src); shapeless([B.gold_ingot], B.gold_nugget, 9, src); }
  if (B.blast_powder !== undefined && B.ember_dust !== undefined) shapeless([B.blast_powder, B.ember_dust, B.coal], B.ember_charge, 3, src);
  if (B.sunshard_dust !== undefined) shaped([' D ', 'DAD', ' D '], { D: B.sunshard_dust, A: B.arrow }, B.glimmer_arrow, 2, src);
  // two pale shells around a chest make a travel chest (the classic shulker-box recipe); the tide-shard
  // recipe in systems/parity/build.js stays as a second way
  const box = B.plain_travel_chest;
  if (box !== undefined) for (const shell of [B.pale_husk, B.travel_shell]) if (shell !== undefined) shaped(['S', 'C', 'S'], { S: shell, C: B.chest }, box, 1, src);
  return true;
}
if (typeof document !== 'undefined') queueMicrotask(() => import('../recipes.js').then(registerRealmRecipes).catch(e => console.error('realm recipes', e)));
