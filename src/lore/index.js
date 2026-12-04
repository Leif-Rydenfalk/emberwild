// Emberwild lore: one import for everything (pure data + helpers, no DOM). See README "World (lore)".
// world.js, magic.js and bosses.js are reference text nothing generates from: they load on demand
// (await loadWorld() etc. resolve to the module namespace) so they stay out of the boot download.
export const loadWorld = () => import('./world.js');
export const loadMagic = () => import('./magic.js');
export const loadBosses = () => import('./bosses.js');
export const loadChronicle = () => import('./chronicle.js');   // Rust-generated dynasties/relics/ruins, on demand
export { SIGNS, KINDS, STORIES, ALIAS, canonicalKind, storyFor, templateCount } from './stories.js';
export { MARKS, BY_PLACE, BY_ERA, BY_PEOPLE, BY_TOPIC, SECRETS, CULTURES, DIRS, nameOf, placeOf, titleOf, fullNameOf, fragmentFor, secretFor, wear, allFragments, fragmentCount, rngOf, mulberry } from './fragments.js';
// Lore v2 (the Saga of the Rekindling): the deeper layer that binds every system into one history
export * as saga from './saga.js';
import { SECRETS as _SECRETS } from './fragments.js';
import { GILDED_SECRET as _GILDED } from './saga.js';
Object.assign(_SECRETS, _GILDED);
