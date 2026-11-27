// Mob art pass: every mob with a look in src/mobs/art/species gets its painted, atlas-skinned box model and its
// animation (imported by src/main.js after all the mob packages, so it sees every def). A def keeps its old builder
// as def.legacyModel. Model contract kept for the other systems: root, head, legs, arms, wings, body, heads (the
// triad), lid (pale shell), bolt (reavers), collar (wolves, cats; src/pets), saddle and packs (horses, donkeys,
// mules, llamas, pigs), rods (lampwraith), and root.children[0] carrying the dyed wool of a sheep (src/animals.js).
// Variants: def.model(seed) picks a look from the seed (src/entities.js spawn passes one and keeps it as e.skin;
// e.skin persists with the animal), m.reskin(seed, outfit) changes it in place (folk professions: src/mobs/folk.js).
import { MOBS, RENDER_HOOKS } from '../../entities.js';
import { MobBatch } from './batch.js';
import { instance, warm, variantOf } from './rig.js';
import { animate } from './anim.js';
import { stats } from './atlas.js';
import ANIMALS from './species/animals.js';
import MONSTERS from './species/monsters.js';
import PEOPLE, { OUTFIT } from './species/people.js';

export const SPECIES = Object.assign({}, ANIMALS, MONSTERS, PEOPLE);
export { OUTFIT, stats as atlasStats, variantOf };
export const outfitOf = prof => (prof && OUTFIT[prof] ? prof : '');

export function artModel(id, seed = (Math.random() * 2 ** 31) | 0, outfit = '') {
  const sp = SPECIES[id]; if (!sp) return null;
  const m = instance(sp, seed, outfit);
  const P = m.parts;
  if (P.collar) m.collar = P.collar;
  if (P.saddle) m.saddle = P.saddle;
  if (P.packs) m.packs = P.packs;
  if (P.lid) m.lid = P.lid;
  if (P.ring) m.rods = Object.keys(P).filter(k => /^rod\d/.test(k)).map(k => P[k]);
  m.anim = (e, t, g, a) => animate(e, m, t, g, a);
  return m;
}
export function install(mobs = MOBS) {
  let n = 0;
  for (const id in SPECIES) {
    const d = mobs[id]; if (!d || d.artModel) continue;
    d.legacyModel = d.model;
    d.model = (seed, outfit) => artModel(id, seed, outfit);
    d.artModel = true; n++;
  }
  return n;
}
export const covered = () => Object.keys(MOBS).filter(k => MOBS[k].artModel);
export const missing = () => Object.keys(MOBS).filter(k => typeof MOBS[k].model === 'function' && !MOBS[k].artModel);
export { warm };
// ?noart keeps the old builders (before/after proof, bisecting)
let noart = false; try { noart = new URLSearchParams(globalThis.location?.search || '').has('noart'); } catch {}
if (!noart) install();
// instanced drawing of the art mobs (batch.js); ?nobatch draws each mob on its own
let nobatch = false; try { nobatch = new URLSearchParams(globalThis.location?.search || '').has('nobatch'); } catch {}
if (!noart && !nobatch) RENDER_HOOKS.mobBatch = group => new MobBatch(group);
