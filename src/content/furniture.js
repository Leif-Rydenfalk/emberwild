// Cozy furniture (blocks 34300-34306), architecture pass slice 2 (2026-12-03). Content only; imported by content/index.js
// so the worker registers the same ids. Who places them: src/structgen/interior.js (houses, halls, kitchens); who sits on
// them: the folk (src/villagers/rest.js reads FURNITURE_IDS, the seat's top is 0.5).
//   chair_0..3  a seat of planks with a back and four legs; the number is the side the back is on (the stairs' dir:
//               0 +x, 1 -x, 2 +z, 3 -z), so the sitter faces the opposite way. One item (chair_0) for all four.
//   stool       a seat with no back
//   table       a thin top on four legs; things stand on it
import { registerBlock as R } from '../blocks.js';

export const FURNITURE_IDS = { chair: 34300, stool: 34304, table: 34305 };
const LEGS = [[1, 0, 1, 3, 6, 3], [13, 0, 1, 15, 6, 3], [1, 0, 13, 3, 6, 15], [13, 0, 13, 15, 6, 15]];
const SEAT = [1, 6, 1, 15, 8, 15];
const BACK = [[13, 8, 1, 15, 16, 15], [1, 8, 1, 3, 16, 15], [1, 8, 13, 15, 16, 15], [1, 8, 1, 15, 16, 3]];
for (let d = 0; d < 4; d++) R(34300 + d, 'chair_' + d, { tex: 'oak_planks', shape: 'boxes', boxes: [...LEGS, SEAT, BACK[d]], hardness: 1, tool: 'axe', sound: 'wood', orient: false, drop: 34300, hidden: d > 0, display: 'Chair' });
R(34304, 'stool', { tex: 'oak_planks', shape: 'boxes', boxes: [...LEGS, SEAT], hardness: 1, tool: 'axe', sound: 'wood', orient: false, display: 'Stool' });
R(34305, 'table', { tex: 'oak_planks', shape: 'boxes', boxes: [[0, 13, 0, 16, 16, 16], [1, 0, 1, 3, 13, 3], [13, 0, 1, 15, 13, 3], [1, 0, 13, 3, 13, 15], [13, 0, 13, 15, 13, 15]], hardness: 1, tool: 'axe', sound: 'wood', orient: false, display: 'Table' });
