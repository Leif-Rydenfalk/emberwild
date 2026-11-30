// Written things found in chests (letters, rolls, logs) carry a few worn words of their site's lore in
// stack.text / stack.title (structgen/contents.js). Using one reads it. A letter with no words left
// says so.
import { BY_NAME as B, ITEMS } from '../blocks.js';

const letter = ITEMS[B.faded_letter];
if (letter && !letter.onUse) letter.onUse = ({ game, stack }) => {
  // stack.text is a list of lines (structgen/contents.js) or one string (a chest's note, magic/chestlore.js): the
  // reader (src/reader.js) wraps either into pages, never one character per page
  game.ui?.loreScreen?.({ title: stack?.title || 'Faded letter', pages: stack?.text?.length ? stack.text : ['The words are worn away.'], kind: 'letter', from: stack?.title });
};
// a written book: a letter a messenger brought (realm/signs.js: stack.realm) or any book with words in it
const wbook = ITEMS[B.written_book];
if (wbook && !wbook.onUse) wbook.onUse = ({ game, stack }) => {
  const words = stack?.pages?.length ? stack.pages : stack?.text;
  game.ui?.loreScreen?.({ title: stack?.title || 'A letter', pages: words?.length ? words : ['The words are worn away.'], kind: stack?.realm ? 'letter' : undefined, realm: stack?.realm, from: stack?.realm?.from });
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
