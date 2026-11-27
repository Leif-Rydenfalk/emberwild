// Written things found in chests (letters, rolls, logs) carry a few worn words of their site's lore in
// stack.text / stack.title (structgen/contents.js). Using one reads it. A letter with no words left
// says so.
import { BY_NAME as B, ITEMS } from '../blocks.js';

const letter = ITEMS[B.faded_letter];
if (letter && !letter.onUse) letter.onUse = ({ game, stack }) => {
  game.ui?.loreScreen?.({ title: stack?.title || 'Faded letter', pages: stack?.text?.length ? stack.text : ['The words are worn away.'] });
};
