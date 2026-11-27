// The guarded valley (first region composition): worldgen shapes the land and hands out slots; this file
// documents the slot set structgen expects for it and offers a synthetic valley for tests and renders.
//   dark_castle   on the overlook at the valley head, facing down the valley (winding approach)
//   valley_gate   across the valley mouth, facing out of it, span = half the mouth's width
//   village_ruin  along the river on the valley floor (river: [[x, z], ...])
//   mine_mouth    in a valley side, facing into the valley (an adit to the workings)
// A synthetic valley: floor along +x rising gently, steep sides, a mountain at the head (x > 260).
export function valleyTerrain(o = {}) {
  const floor = o.floor ?? 110, cache = new Map();
  const ground = (x, z) => {
    const k = x * 65536 + z; let v = cache.get(k); if (v !== undefined) return v;
    const side = Math.max(0, Math.abs(z) - 28), head = Math.max(0, x - 230);
    let h = floor + x * 0.04 + side * side * 0.035 + Math.min(70, head * 0.6) + Math.sin(x * 0.05) * 1.5;
    if (Math.abs(z) < 3 && x < 230) h -= 2;   // the river bed
    v = Math.floor(h); if (cache.size > 300000) cache.clear(); cache.set(k, v); return v;
  };
  const water = (x, z) => (Math.abs(z) < 3 && x < 230 ? ground(x, z) + 1 : -1);
  return { ground, water, biome: () => o.biome || 'pine_taiga' };
}
export function valleySlots(T) {
  return [
    { kind: 'dark_castle', x: 300, z: 0, facing: 1, id: 11001, dark: true },
    { kind: 'valley_gate', x: 20, z: 0, facing: 1, span: 34, id: 11002 },
    { kind: 'village_ruin', x: 130, z: 14, id: 11003, river: [[60, 0], [200, 0]] },
    { kind: 'mine_mouth', x: 190, z: -36, y: T.ground(190, -36) + 1, facing: 2, id: 11004 },
  ];
}
