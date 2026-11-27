// Written things found in chests (letters, rolls, logs) carry a few worn words of their site's lore in
// stack.text / stack.title (structgen/contents.js). Using one reads it. A letter with no words left
// says so.
import { BY_NAME as B, ITEMS } from '../blocks.js';

const letter = ITEMS[B.faded_letter];
if (letter && !letter.onUse) letter.onUse = ({ game, stack }) => {
  game.ui?.loreScreen?.({ title: stack?.title || 'Faded letter', pages: stack?.text?.length ? stack.text : ['The words are worn away.'] });
};

// a tide chart from a wreck or a drowned ruin points the way to its buried treasure
const DIRW = ['toward sunrise', 'toward the warm wind', 'toward sunset', 'toward the cold'];
const chart = ITEMS[B.tide_chart];
if (chart && !chart.onUse) chart.onUse = ({ game, stack }) => {
  const t = stack?.target, p = game.player?.pos;
  if (!t || !p) { game.ui?.loreScreen?.({ title: 'Tide chart', pages: ['The ink has run.'] }); return; }
  const a = Math.atan2(t[1] - p.z, t[0] - p.x), d = Math.hypot(t[0] - p.x, t[1] - p.z);
  const where = d < 6 ? 'here. dig.' : `${DIRW[((Math.round(a / (Math.PI / 2)) % 4) + 4) % 4]}, ${d < 40 ? 'close' : d < 200 ? 'not far' : 'far'}`;
  game.ui?.loreScreen?.({ title: 'Tide chart', pages: ['X, under the sand', where] });
};
