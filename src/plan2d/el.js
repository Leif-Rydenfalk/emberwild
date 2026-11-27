// plan elements: geometry, bbox, typed params, story refs, links (see index.js)
export function bboxOf(geom) {
  if (geom.kind === 'point') return [geom.x, geom.z, geom.x, geom.z];
  if (geom.kind === 'circle') return [geom.x - geom.r, geom.z - geom.r, geom.x + geom.r, geom.z + geom.r];
  let x0 = 1e9, z0 = 1e9, x1 = -1e9, z1 = -1e9;
  for (const [x, z] of geom.pts) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (z < z0) z0 = z; if (z > z1) z1 = z; }
  const w = geom.w || 0;
  return [x0 - w, z0 - w, x1 + w, z1 + w];
}
// make an element (bbox from geometry); ids are stable strings: layer:type:key
export function element(layer, type, key, geom, params = {}, story = null, links = []) {
  return { id: layer + ':' + type + ':' + key, layer, type, geom, bbox: bboxOf(geom), params, story, links };
}

