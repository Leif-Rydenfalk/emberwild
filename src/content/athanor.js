// The Athanor (the alchemists' slow furnace) and its elixirs: content only (block 880, set-down flasks 881-888,
// elixir items 2020-2027, painters). Imported by content/index.js so the worker registers the same ids. The
// collecting, the use action and the recipe live in src/magic/aura.js (main thread / MP server); the elixir
// table in src/magic/elixirs.js. Nothing here touches document or three.js.
import { registerBlock as R, registerItem as I, BLOCKS, BY_NAME as B } from '../blocks.js';
import { addPainter } from '../textures.js';
import { ELIXIRS, ATHANOR_ID } from '../magic/elixirs.js';

const hex = h => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16), 255];
const shade = (c, f) => [Math.min(255, c[0] * f), Math.min(255, c[1] * f), Math.min(255, c[2] * f), c[3] ?? 255];
function paint(fn) { return (img, r) => { const px = (x, y, c) => { if (x < 0 || y < 0 || x > 15 || y > 15) return; const i = (y * 16 + x) * 4; img[i] = c[0]; img[i + 1] = c[1]; img[i + 2] = c[2]; img[i + 3] = c[3] ?? 255; }; for (let i = 0; i < img.length; i++) img[i] = 0; fn(px, r); }; }
const art = (rows, pal) => paint((px, r) => rows.forEach((row, y) => [...row].forEach((ch, x) => { if (pal[ch]) px(x, y, shade(pal[ch], 0.92 + r() * 0.16)); })));
const BRASS = hex('#b8893a'), BRASS_D = hex('#7a5622'), BRASS_HI = hex('#e8c060'), GLASS = hex('#c8e0f0'), BRICK = hex('#7a4a38'), BRICK_D = hex('#4a2a22'), EMBER = hex('#ff8a30'), CORK = hex('#8a6a3a');

// brass-banded brick furnace with a glass dome on top (an alembic's elder brother)
addPainter('athanor_side', art([
  '..bbbbbbbbbbbb..', '.bHggggggggggHb.', '.bgg........ggb.', '.bg..........gb.', '.bBBBBBBBBBBBBb.', '.rrRrrrRrrrRrrr.', '.rRrrrRrrrRrrrR.', '.BBBBBBBBBBBBBB.',
  '.rrrRoooooRrrrr.', '.rrRoeeeeeoRrrr.', '.rRrooooooorrRr.', '.BBBBBBBBBBBBBB.', '.rrRrrrRrrrRrrr.', '.rRrrrRrrrRrrrR.', '.DDDDDDDDDDDDDD.', 'DDDDDDDDDDDDDDDD'],
  { b: BRASS_D, B: BRASS, H: BRASS_HI, g: GLASS, r: BRICK, R: BRICK_D, o: hex('#2a1a14'), e: EMBER, D: BRASS_D }));
addPainter('athanor_top', art([
  'DDDDDDDDDDDDDDDD', 'DBBBBBBBBBBBBBBD', 'DB............BD', 'DB..gggggggg..BD', 'DB.gGGGGGGGGg.BD', 'DB.gG......Gg.BD', 'DB.gG..HH..Gg.BD', 'DB.gG.HBBH.Gg.BD',
  'DB.gG.HBBH.Gg.BD', 'DB.gG..HH..Gg.BD', 'DB.gG......Gg.BD', 'DB.gGGGGGGGGg.BD', 'DB..gggggggg..BD', 'DB............BD', 'DBBBBBBBBBBBBBBD', 'DDDDDDDDDDDDDDDD'],
  { D: BRASS_D, B: BRASS, H: BRASS_HI, g: GLASS, G: hex('#a8c8dc') }));
addPainter('item_athanor', art([
  '', '......bb', '.....gggg', '....g....g', '....g....g', '.....gggg', '...BBBBBBBB', '...rrRrrRrr', '...rRoeeoRr', '...rrooooRr', '...BBBBBBBB', '...rrRrrRrr', '..DDDDDDDDDD'],
  { b: CORK, g: GLASS, B: BRASS, r: BRICK, R: BRICK_D, o: hex('#2a1a14'), e: EMBER, D: BRASS_D }));
const flaskRows = ['', '', '......bb', '......gg', '......gg', '.....g..g', '....gLLLLg', '...gLLLLLLg', '...gLLLLLLg', '...gLLLLLLg', '....gLLLLg', '.....gggg'];
for (const e of ELIXIRS) {
  const pal = { b: CORK, g: GLASS, L: hex(e.color) };
  addPainter('item_elixir_' + e.kind, art(flaskRows, pal));
  addPainter('set_elixir_' + e.kind, art(flaskRows.map(r => r.padEnd(16, '.')).concat(['', '', '', '']).slice(0, 16), pal));
}

R(ATHANOR_ID, 'athanor', { tex: { top: 'athanor_top', side: 'athanor_side', bottom: 'athanor_side' }, shape: 'boxes', boxes: [[1, 0, 1, 15, 14, 15], [4, 14, 4, 12, 16, 12]],
  hardness: 3.5, tool: 'pick', light: 3, icon: 'item_athanor', icon2d: true, display: 'Athanor' });
ELIXIRS.forEach((e, i) => {
  // a flask set down: small, faintly lit, radiating its kind (src/magic/emanation.js reads def.emits)
  const emits = {}; for (const k in e.asp) emits[k] = +(e.asp[k] * 0.25).toFixed(3);
  R(e.set, 'set_elixir_' + e.kind, { tex: 'set_elixir_' + e.kind, shape: 'boxes', boxes: [[5, 0, 5, 11, 9, 11]], solid: false, hardness: 0.1, sound: 'glass', light: 4,
    icon: 'item_elixir_' + e.kind, icon2d: true, drop: e.item, emits, display: e.display });
  // the elixir: drink it (a short effect), set it down while sneaking, or work it into gear at the anvil
  I(e.item, 'elixir_' + e.kind, { display: e.display, maxStack: 16, food: 1, regen: true, eatTicks: 32, eatFx: e.fx, elixir: { kind: e.kind, asp: e.asp },
    useOnBlock({ game, hit, stack }) {
      const p = game.player; if (!p?.sneak || !hit?.n) return false;
      const w = game.world, x = hit.x + hit.n[0], y = hit.y + hit.n[1], z = hit.z + hit.n[2];
      const cur = w.get(x, y, z), below = w.get(x, y - 1, z);
      if (cur < 0 || !BLOCKS[cur]?.replaceable || !BLOCKS[below]?.solid) return false;
      w.set(x, y, z, e.set); p.consumeHeld?.(1); game.audio?.place?.('glass');
      return true;
    } });
});
export const ATHANOR_BLOCK = () => B.athanor;
