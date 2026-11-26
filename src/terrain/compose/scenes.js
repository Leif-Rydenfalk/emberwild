// Scene templates: each is a small composition with intent and one story. Relations are resolved by the
// planner against the real terrain (high ground, low ground, water, sight lines).
import { registerScene as S } from './registry.js';

S({ name: 'last_watch', storyKind: 'watchtower', weight: 1.2, story: { theme: 'last_watch', topic: 'warning', era: 'sundering', people: 'keeper' },
  anchor: 'high_point', anchorNeeds: { alt: [70, 400], slope: [0, 5] },
  parts: [
    { el: 'ruined_watchtower', rel: 'on', of: 0 },
    { el: 'plunge_pool', rel: 'below', of: 0, dist: [50, 200] },
    { el: 'trail', rel: 'leads_to', of: [1, 2] },
    { el: 'standing_stones', rel: 'near', of: 2, dist: [10, 22] },
    { el: 'cairn', rel: 'along', of: 3, count: 3 },
  ] });
S({ name: 'siege', storyKind: 'castle', weight: 1, story: { theme: 'siege', topic: 'war', people: 'reaver', era: 'sundering' }, prefer: { war: 1 },
  anchor: 'castle_ruin', anchorNeeds: { alt: [25, 200], slope: [0, 3] },
  parts: [
    { el: 'siege_camp', rel: 'below', of: 0, dist: [80, 140] },
    { el: 'battle_scar', rel: 'between', of: [0, 1] },
    { el: 'grave_field', rel: 'near', of: 1, dist: [28, 50] },
    { el: 'trail', rel: 'leads_to', of: [1, 0] },
  ] });
S({ name: 'plague_village', storyKind: 'village', weight: 1, story: { theme: 'greying', topic: 'plague', era: 'greying', people: 'hearth' }, prefer: { plague: 1 },
  anchor: 'burned_village', anchorNeeds: { slope: [0, 2], alt: [3, 120] },
  parts: [
    { el: 'plague_pit', rel: 'near', of: 0, dist: [50, 85] },
    { el: 'grey_farm', rel: 'near', of: 0, dist: [34, 60] },
    { el: 'dead_grove', rel: 'around', of: 1 },
    { el: 'grave_field', rel: 'near', of: 1, dist: [16, 30] },
    { el: 'wayshrine', rel: 'guards', of: 0, dist: [70, 110] },
    { el: 'trail', rel: 'leads_to', of: [0, 5] },
  ] });
S({ name: 'pilgrimage', storyKind: 'waystone', weight: 1, story: { theme: 'pilgrimage', topic: 'road', people: 'keeper', era: 'high_lumen' },
  anchor: 'standing_stones', anchorNeeds: { alt: [25, 260], slope: [0, 1] },
  parts: [
    { el: 'wayshrine', rel: 'near', of: 0, dist: [150, 260] },
    { el: 'trail', rel: 'leads_to', of: [0, 1] },
    { el: 'cairn', rel: 'along', of: 2, count: 5 },
    { el: 'bloom_glade', rel: 'around', of: 1 },
  ] });
S({ name: 'hermitage', storyKind: 'hermit_hut', weight: 0.8, story: { theme: 'hermit', topic: 'love', people: 'hearth' },
  anchor: 'arch', anchorNeeds: { slope: [0, 3] },
  parts: [
    { el: 'hermitage', rel: 'frames', of: 0, dist: [22, 36] },
    { el: 'high_point', rel: 'overlooks', of: 1, dist: [30, 60] },
    { el: 'bloom_glade', rel: 'around', of: 1 },
    { el: 'trail', rel: 'leads_to', of: [2, 1] },
  ] });
S({ name: 'felled_wood', storyKind: 'lone_house', weight: 1, story: { theme: 'felled_wood', people: 'root', era: 'sundering', topic: 'war' }, prefer: { war: 1 },
  biomes: ['forest', 'dark_forest', 'elderwood', 'gloamwood', 'veilwood', 'riparian_forest', 'rainforest', 'birch_forest', 'pine_taiga', 'ash_field', 'blighted_woods'],
  anchor: 'felled_giant', anchorNeeds: { slope: [0, 2] },
  parts: [
    { el: 'stump', rel: 'near', of: 0, dist: [14, 34] }, { el: 'stump', rel: 'near', of: 0, dist: [14, 34] }, { el: 'stump', rel: 'near', of: 0, dist: [20, 44] }, { el: 'stump', rel: 'near', of: 0, dist: [20, 44] },
    { el: 'fallen_giant', rel: 'near', of: 0, dist: [20, 36] },
    { el: 'battle_scar', rel: 'near', of: 0, dist: [30, 50] },
    { el: 'root_cellar', rel: 'hides', of: 0, dist: [9, 16] },
  ] });
S({ name: 'aqueduct', storyKind: 'ruin_hall', weight: 0.9, story: { theme: 'aqueduct', people: 'keeper', era: 'high_lumen', topic: 'road' },
  anchor: 'aqueduct_span', anchorNeeds: { slope: [0, 3] }, anchorFacing: true,
  parts: [
    { el: 'aqueduct_span', rel: 'continue', of: 0, dist: [25, 26] },
    { el: 'aqueduct_span', rel: 'continue', of: 1, dist: [25, 26] },
    { el: 'aqueduct_span', rel: 'continue', of: 2, dist: [25, 26], optional: 0.6 },
    { el: 'ruined_watchtower', rel: 'continue', of: 2, dist: [50, 80] },
    { el: 'trail', rel: 'leads_to', of: [0, 4] },
  ] });
S({ name: 'frozen_crypt', storyKind: 'dungeon', weight: 1, story: { theme: 'frozen_crypt', people: 'bell_thrones', era: 'sundering', topic: 'war' },
  biomes: ['snowy_tundra', 'snowy_peaks', 'pine_taiga'],
  anchor: 'frozen_crypt', anchorNeeds: {},
  parts: [
    { el: 'grave_field', rel: 'near', of: 0, dist: [12, 26] },
    { el: 'battle_scar', rel: 'near', of: 0, dist: [34, 60] },
    { el: 'cairn', rel: 'near', of: 0, dist: [4, 8] },
  ] });
S({ name: 'collapsed_hall', storyKind: 'ruin_hall', weight: 0.9, story: { theme: 'collapsed_hall', people: 'keeper', era: 'dimming' },
  anchor: 'collapsed_hall', anchorNeeds: {},
  parts: [
    { el: 'boulders', rel: 'near', of: 0, dist: [24, 34] },
    { el: 'cairn', rel: 'near', of: 0, dist: [10, 16] },
    { el: 'wayshrine', rel: 'near', of: 0, dist: [70, 130] },
    { el: 'trail', rel: 'leads_to', of: [3, 0] },
  ] });
S({ name: 'drowned_shrine', storyKind: 'sunken', weight: 0.8, story: { theme: 'flood', people: 'tide', topic: 'warning' },
  anchor: 'water_edge', anchorNeeds: { slope: [0, 3] },
  parts: [
    { el: 'sunken_shrine', rel: 'in', of: 0, dist: [10, 40] },
    { el: 'boulders', rel: 'near', of: 0, dist: [6, 16] },
    { el: 'cairn', rel: 'near', of: 0, dist: [3, 8] },
  ] });
S({ name: 'war_crossing', storyKind: 'watchtower', weight: 0.9, story: { theme: 'crossing', topic: 'war', people: 'reaver', era: 'sundering' }, prefer: { war: 1 },
  anchor: 'broken_bridge', anchorNeeds: { river: true },
  parts: [
    { el: 'battle_scar', rel: 'near', of: 0, dist: [28, 50] },
    { el: 'battle_scar', rel: 'near', of: 0, dist: [28, 50] },
    { el: 'grave_field', rel: 'near', of: 0, dist: [40, 70] },
    { el: 'cairn', rel: 'near', of: 0, dist: [12, 20] },
  ] });
