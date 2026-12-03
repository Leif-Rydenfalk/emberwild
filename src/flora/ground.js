// Forest-floor blocks for tree/ground transitions (ids 588..): mulch, needle mats (plain and with a
// thin dusting of snow), dry litter and twigs. Registered after the plants, in fixed order.
import { BY_NAME } from '../blocks.js';
import { floraBlock } from './ids.js';
import { paint, px, clear, hsl } from './paint.js';
import { PLANTS } from './plants.js';

const soil = (img, r) => { for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) px(img, x, y, hsl(28 + r() * 6, 0.38, 0.27 + r() * 0.07 + (r() < 0.06 ? -0.08 : 0))); };
function mulchTop(img, r) {
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) px(img, x, y, hsl(24 + r() * 8, 0.42, 0.2 + r() * 0.06));
  const L = [[28, 0.6, 0.38], [18, 0.62, 0.34], [40, 0.55, 0.42], [75, 0.35, 0.3], [12, 0.45, 0.26]];
  for (let k = 0; k < 26; k++) {   // fallen leaves: small lit ovals
    const x = (r() * 16) | 0, y = (r() * 16) | 0, c = L[(r() * L.length) | 0], w = 1 + (r() < 0.5);
    for (let i = 0; i <= w; i++) { px(img, x + i, y, hsl(c[0], c[1], c[2] + 0.06)); px(img, x + i, y + 1, hsl(c[0], c[1], c[2] - 0.05)); }
  }
  for (let k = 0; k < 3; k++) { const x = (r() * 16) | 0, y = (r() * 16) | 0, d = r() < 0.5 ? 1 : -1; for (let i = 0; i < 4; i++) px(img, x + i, y + ((i * d) >> 1), hsl(30, 0.35, 0.22)); }
}
function needleTop(snow) {
  return (img, r) => {
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) px(img, x, y, hsl(22 + r() * 6, 0.45, 0.2 + r() * 0.05));
    for (let k = 0; k < 46; k++) {   // short needle strokes, rust to faded green
      const x = (r() * 16) | 0, y = (r() * 16) | 0, d = r() < 0.5 ? 1 : -1, q = r();
      const c = q < 0.65 ? [20 + r() * 12, 0.62, 0.36 + r() * 0.1] : q < 0.85 ? [38, 0.5, 0.45] : [140, 0.3, 0.3];
      px(img, x, y, hsl(...c)); px(img, x + d, y + 1, hsl(c[0], c[1], c[2] - 0.06));
    }
    if (snow) for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) if (r() < 0.3 + 0.2 * Math.sin(x * 0.7 + y * 0.4)) px(img, x, y, hsl(210, 0.3, 0.9 + r() * 0.08));
  };
}
const fringe = (top, rows) => (img, r) => {
  soil(img, r);
  const t = new Uint8ClampedArray(1024); top(t, r);
  for (let x = 0; x < 16; x++) { const h = rows + ((r() * 2) | 0); for (let y = 0; y < h; y++) { const i = (y * 16 + x) * 4; px(img, x, y, [t[i], t[i + 1], t[i + 2], 255]); } }
};
function carpet(kind) {
  return (img, r) => {
    clear(img);
    if (kind === 'dry') {
      for (let k = 0; k < 22; k++) { const x = (r() * 16) | 0, y = (r() * 16) | 0, c = [30 + r() * 20, 0.45, 0.45 + r() * 0.15]; px(img, x, y, hsl(...c)); px(img, x + 1, y, hsl(c[0], c[1], c[2] - 0.08)); if (r() < 0.5) px(img, x, y + 1, hsl(c[0], c[1], c[2] - 0.12)); }
    }
    for (let k = 0; k < (kind === 'dry' ? 3 : 5); k++) {   // twigs
      let x = (r() * 16) | 0, y = (r() * 16) | 0; const dx = r() < 0.5 ? 1 : -1, n = 4 + ((r() * 5) | 0);
      for (let i = 0; i < n; i++) { px(img, x, y, hsl(28, 0.4, 0.24 + (i === 0 ? 0.08 : 0))); x += dx; if (r() < 0.4) y += r() < 0.5 ? 1 : -1; if (i === 2 && r() < 0.6) px(img, x, y - 1, hsl(28, 0.4, 0.3)); }
    }
    if (kind === 'twigs') for (let k = 0; k < 4; k++) px(img, (r() * 16) | 0, (r() * 16) | 0, hsl(20 + r() * 30, 0.6, 0.4));
  };
}

function ashTuft(img, r) {
  clear(img);
  for (let b = 0; b < 8; b++) {
    const x0 = 1 + ((r() * 13) | 0), h = 3 + ((r() * 9) | 0), lean = (r() - 0.5) * 1.4, dead = r() < 0.35;
    for (let s = 0; s < h; s++) { const t = s / h, x = Math.round(x0 + lean * t * t * h * 0.4); px(img, x, 15 - s, dead ? hsl(34, 0.25, 0.42 + t * 0.15) : hsl(70, 0.08, 0.34 + t * 0.22)); }
  }
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) { const i = (y * 16 + x) * 4; if (!img[i + 3]) img[i + 3] = 0; }
}
// Cold charcoal (Leif: "what material does this represent? i cant tell. it should be animated if its really burning and its
// the wrong colors"): the old red dots read as embers that neither moved nor lit anything. Charred wood now is dead and
// cold: the alligator skin of a burnt trunk (raised black plates, deep cracks, a silver sheen of ash on the lit edges).
function charSide(img, r) {
  const ASH = hsl(30, 0.05, 0.36), LIT = hsl(24, 0.07, 0.21), FACE = hsl(24, 0.09, 0.15), LOW = hsl(250, 0.08, 0.11), CRACK = hsl(260, 0.15, 0.045);
  // three crevices of uneven spacing that wander a texel up and down the trunk; between them uneven plates
  const base = [0, 5 + ((r() * 2) | 0), 10 + ((r() * 2) | 0)], lines = base.map((b) => { let o = 0; return Array.from({ length: 16 }, (_, y) => { if (y % 4 === 2) o = ((r() * 3) | 0) - 1; return b + (y > 13 ? 0 : o); }); });
  for (let c = 0; c < 3; c++) {
    const cuts = new Set(); for (let y = (r() * 6) | 0; y < 16; y += 6 + ((r() * 4) | 0)) cuts.add(y);
    for (let y = 0; y < 16; y++) {
      const x0 = lines[c][y], x1 = lines[(c + 1) % 3][y] + (c === 2 ? 16 : 0), cut = cuts.has(y), under = cuts.has((y + 15) % 16);
      for (let x = x0; x < x1; x++) {
        const col = x === x0 || (cut && x < x1 - 1) ? CRACK : under ? (r() < 0.3 ? ASH : LIT) : x === x0 + 1 ? LIT : x === x1 - 1 ? LOW : r() < 0.09 ? LOW : FACE;
        px(img, (x + 16) % 16, y, col);
      }
    }
  }
}
function charTop(img, r) {
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) { const d = Math.max(Math.abs(x - 7.5), Math.abs(y - 7.5)); px(img, x, y, d > 6.6 ? hsl(25, 0.08, 0.12 + r() * 0.06) : hsl(25, 0.1, (Math.floor(d) % 2 ? 0.16 : 0.22) + r() * 0.04)); }
}
export const GROUND = {};
export function registerGround() {
  const dirtTex = 'dirt';
  const full = (name, top, side) => floraBlock(name, { tex: { top: paint(name, top), side: paint(name + '_side', side), bottom: dirtTex }, hardness: 0.6, tool: 'shovel', sound: 'gravel', drop: BY_NAME.dirt ?? 3 });
  GROUND.forest_floor = full('forest_floor', mulchTop, fringe(mulchTop, 2));
  GROUND.needle_floor = full('needle_floor', needleTop(false), fringe(needleTop(false), 2));
  GROUND.frosted_needle_floor = full('frosted_needle_floor', needleTop(true), fringe(needleTop(true), 2));
  const flat = (name, painter, o) => floraBlock(name, Object.assign({ tex: paint(name, painter), shape: 'boxes', boxes: [[0, 0, 0, 16, 1, 16]], solid: false, hardness: 0, sound: 'grass', replaceable: true }, o));
  GROUND.dry_litter = flat('dry_litter', carpet('dry'), { drop: 0 });
  GROUND.twigs = flat('twigs', carpet('twigs'), { drop: BY_NAME.stick ?? 1000, dropN: [0, 2] });
  // blight / ash land: grey dying grass and charred wood (dead snags, stumps)
  GROUND.ashen_tuft = floraBlock('ashen_tuft', { tex: paint('ashen_tuft', ashTuft), shape: 'cross', hardness: 0, sound: 'grass', anim: 1, replaceable: true, drop: BY_NAME.wheat_seeds ?? 1017, dropChance: 0.05 });
  GROUND.charred_log = floraBlock('charred_log', { tex: { top: paint('charred_log_top', charTop), side: paint('charred_log', charSide) }, hardness: 1.6, tool: 'axe', sound: 'wood', drop: BY_NAME.charcoal ?? BY_NAME.coal ?? 1001, dropN: [0, 2], family: 'charred' });
  // surface roots: bark on every face (log tops would show rings), horizontal grain; 4 bark tones
  for (const [tone, c] of [['dark', [20, 0.3, 0.2]], ['brown', [26, 0.32, 0.32]], ['pale', [60, 0.08, 0.62]], ['red', [10, 0.42, 0.3]]]) {
    GROUND['root_' + tone] = floraBlock('root_' + tone, { tex: paint('root_' + tone, rootTex(c)), hardness: 1.5, tool: 'axe', sound: 'wood', drop: BY_NAME.stick ?? 1000, dropN: [1, 3], display: 'Roots' });
  }
  Object.assign(PLANTS, GROUND);
}
// which root block suits a wood family (by its bark colour)
export function rootFor(bark) {
  if (!bark) return GROUND.root_brown;
  const [h, sat, l] = bark;
  return l > 0.55 ? GROUND.root_pale : l < 0.26 ? GROUND.root_dark : (h < 16 || h > 330) && sat > 0.3 ? GROUND.root_red : GROUND.root_brown;
}
function rootTex(c) {
  return (img, r) => {
    for (let y = 0; y < 16; y++) {
      const band = Math.sin(y * 1.3 + r() * 0.4);
      for (let x = 0; x < 16; x++) {
        const fis = (y % 5 === 0 && (x + y * 3) % 7 > 1) || (y % 5 === 3 && (x * 3 + y) % 9 === 0);
        px(img, x, y, fis ? hsl(c[0], c[1], c[2] - 0.12) : hsl(c[0] + (r() - 0.5) * 6, c[1], c[2] + band * 0.04 + (r() - 0.5) * 0.05 + (y % 5 === 1 ? 0.05 : 0)));
      }
    }
    for (let k = 0; k < 3; k++) { const x = (r() * 16) | 0, y = (r() * 16) | 0; px(img, x, y, hsl(28, 0.4, 0.22)); px(img, x + 1, y, hsl(28, 0.4, 0.16)); }   // soil specks
  };
}
