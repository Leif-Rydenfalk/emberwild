// Emberwild lore: one import for everything (pure data + helpers, no DOM). See README "World (lore)".
export * as world from './world.js';
export * as magic from './magic.js';
export * as bosses from './bosses.js';
export { SIGNS, KINDS, STORIES, ALIAS, canonicalKind, storyFor, templateCount } from './stories.js';
export { MARKS, BY_PLACE, BY_ERA, BY_PEOPLE, BY_TOPIC, SECRETS, CULTURES, DIRS, nameOf, placeOf, titleOf, fullNameOf, fragmentFor, secretFor, wear, allFragments, fragmentCount, rngOf, mulberry } from './fragments.js';
