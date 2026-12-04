// Shared LOD tile grid constants (kept separate from src/lodworker.js so main.js doesn't bundle the worker).
export const N = 64;                       // cells per tile edge
export const TREE_CELL = 4;                // tiles with cells up to this many blocks carry their trees as sprites
export const T = N + 3;                    // texels per edge: 1-cell apron before, 2 after
export const PV = 4;                       // preview: one exact sample per PV texels (17 x 17 of 67 x 67)
