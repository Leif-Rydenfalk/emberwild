// Recipes for the classic building blocks the world-import package registers (content/imported.js). Doors,
// trapdoors, slabs, stairs, fences and gates of every wood come from the oak recipes through the materials
// family rule (recipes.js familyOutput); stripped (hewn) logs come from the axe. Loaded on the main thread with
// the import UI (src/mcimport.js); RECIPES is read live, so adding them after boot is fine.
import { shaped, RECIPES } from '../recipes.js';
import { tag } from '../materials.js';
import { BY_NAME as B } from '../blocks.js';
import { SIGNS, LANTERNS, BLUE_ICE, SHELF } from '../content/imported.js';
import { WOODS } from '../content/imported.js';

const SRC = 'import';
const once = (out) => out !== undefined && !RECIPES.some(r => r.out === out && r.src === SRC);
const S = (pat, key, out, n = 1) => { if (once(out) && Object.values(key).every(v => v !== undefined)) shaped(pat, key, out, n, SRC); };
for (const [mc, f] of Object.entries(WOODS)) if (f !== 'oak') S(['PPP', 'PPP', ' S '], { P: B[f + '_planks'], S: B.stick }, SIGNS[mc], 3);
S(['III', 'ITI', 'III'], { I: B.iron_ingot, T: B.torch }, LANTERNS.lantern);   // classic: iron nuggets around a torch
S(['III', 'ITI', 'IAI'], { I: B.iron_ingot, T: B.torch, A: B.ashsoil }, LANTERNS.soul);
S(['PPP', 'SSS', 'PPP'], { P: tag('planks'), S: B.oak_slab }, SHELF[0]);
S(['BSB', 'B B', 'B B'], { B: B.bamboo, S: B.string }, B.scaffold, 6);
S(['PPP', 'PPP', 'PPP'], { P: B.packed_ice }, BLUE_ICE);
export const IMPORT_RECIPES = RECIPES.filter(r => r.src === SRC);
