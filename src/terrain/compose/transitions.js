// Generic joins: every element rim has an edge class; where belts meet open land or each other the first
// matching rule picks the transition. Rules are about classes, never about specific element pairs.
import { registerTransition, TRANSITIONS } from './registry.js';

const T = registerTransition;
// two belts overlapping: mixed classes
T({ when: (a, b) => (a === 'ash' && b === 'litter') || (b === 'ash' && a === 'litter'), kind: 'charred', mix: ['scorched_earth', 'ashsoil', 'leaf_litter', 'coarse'] });
T({ when: (a, b) => (a === 'ash' && b === 'bloom') || (b === 'ash' && a === 'bloom'), kind: 'regrowth', mix: ['scorched_earth', 'grass', 'grass', 'withered_grass'] });
T({ when: (a, b) => (a === 'shingle' && b === 'talus') || (b === 'shingle' && a === 'talus'), kind: 'scree_beach', mix: ['gravel', 'cobblestone', 'gravel', 'sand'] });
T({ when: (a, b) => (a === 'rubble' && (b === 'overgrowth' || b === 'litter')) || (b === 'rubble' && (a === 'overgrowth' || a === 'litter')), kind: 'reclaimed', mix: ['mossy_cobblestone', 'moss_block', 'grass', 'leaf_litter'] });
T({ when: (a, b) => (a === 'bones' || b === 'bones') && (a === 'mud' || b === 'mud'), kind: 'plague_mire', mix: ['mud', 'blighted_soil', 'mud', 'ancient_bone_block'] });
// a single class meeting open land
T({ when: a => a === 'talus', kind: 'talus', mix: ['gravel', 'cobblestone', 'stone', 'gravel', null] });
T({ when: a => a === 'rubble', kind: 'rubble', mix: ['cobblestone', 'mossy_cobblestone', 'gravel', null, null] });
T({ when: a => a === 'overgrowth', kind: 'overgrowth', mix: ['moss_block', 'grass', 'leaf_litter', null] });
T({ when: a => a === 'ash', kind: 'ash', mix: ['scorched_earth', 'ashsoil', 'gravel', 'withered_grass', null] });
T({ when: a => a === 'shingle', kind: 'shingle', mix: ['gravel', 'sand', 'gravel', null] });
T({ when: a => a === 'litter', kind: 'litter', mix: ['leaf_litter', 'moss_block', null, null] });
T({ when: a => a === 'mud', kind: 'mud', mix: ['mud', 'blighted_soil', null] });
T({ when: a => a === 'bones', kind: 'bones', mix: ['blighted_soil', 'withered_grass', 'gravel', null] });
T({ when: a => a === 'path', kind: 'path', mix: ['trodden_path', 'gravel', 'trodden_path', 'coarse'] });
T({ when: a => a === 'glow', kind: 'glow', mix: ['glowmoss_block', 'deep_moss', null] });
T({ when: () => true, kind: 'soft', mix: [null] });

export function resolveTransition(a, b) { for (const t of TRANSITIONS) if (t.when(a, b)) return t; return null; }
