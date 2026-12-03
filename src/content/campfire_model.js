// The campfire (R164; Leif: "we need things around it"): a ring of eight fieldstones, a bed of coals, and two pairs of
// crossed logs. Boxes in 1/16 units; the flames are not painted on, src/flamefield.js draws them.
export const CAMPFIRE_BOXES = [
  // the stone ring
  [5, 0, 0, 11, 3, 3], [5, 0, 13, 11, 4, 16], [0, 0, 5, 3, 4, 11], [13, 0, 5, 16, 3, 11],
  [1, 0, 1, 5, 3, 5], [11, 0, 1, 15, 2, 5], [1, 0, 11, 5, 2, 15], [11, 0, 11, 15, 3, 15],
  // coals
  [4, 0, 4, 12, 1, 12],
  // logs, crossed
  [2, 1, 4, 14, 4, 7], [2, 1, 9, 14, 4, 12], [4, 4, 2, 7, 7, 14], [9, 4, 2, 12, 7, 14],
];
