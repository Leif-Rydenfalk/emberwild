// the ice the weather froze in this world (thinice.js walks on it): a leaf module so weather.js pulls nothing else in
export const fresh = new Set();   // 'x,y,z'
export function noteNewIce(x, y, z) { if (fresh.size >= 4000) fresh.delete(fresh.values().next().value); fresh.add(x + ',' + y + ',' + z); }
