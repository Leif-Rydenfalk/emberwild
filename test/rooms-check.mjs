// Rooms with a purpose, checked on the built voxels (shared by test/rooms.test.mjs and its slow land run): from the front
// door a walker 2 high (doors and gates open, stairs and slabs are steps, ladders climb) reaches every room of the house;
// every room's purpose shows in its furniture; a lived-in house has a bed for everyone who lives there, a fire to cook and
// warm at, a table, a light and somewhere to keep things; what the house leaves to the yard (water, fuel, food growing,
// waste) is served by a yard part that was built, or by the village; nothing overlaps another room.
import assert from 'node:assert/strict';
import { BY_NAME as B, BLOCKS } from '../src/blocks.js';
import { DIRS } from '../src/structgen/core.js';

const nm = v => BLOCKS[v]?.name || '';
export const passable = v => { if (v === 0 || v === undefined || v === -1) return true; const d = BLOCKS[v]; return !!d && (d.solid === false || d.liquid || d.shape === 'cross' || !!d.gate || /door|painting|banner|carpet|ladder|torch|lantern|candle|flower|pane|chain|cot$|_cot_/.test(d.name)); };
const standable = v => { if (!v || v === -1) return false; const d = BLOCKS[v]; return !!d && d.solid !== false && !d.liquid && d.shape !== 'cross' && !/fence|_wall$/.test(d.name); };
const ladder = v => nm(v) === 'ladder';

// flood fill of standing places from a start inside a box (x0, y0, z0, x1, y1, z1)
export function walkIn(sk, start, bx) {
  const seen = new Set(), q = [start], key = (x, y, z) => x + ',' + y + ',' + z;
  const inB = (x, y, z) => x >= bx[0] && x <= bx[3] && y >= bx[1] && y <= bx[4] && z >= bx[2] && z <= bx[5];
  seen.add(key(...start));
  while (q.length) {
    const [x, y, z] = q.pop();
    for (const [a, c] of DIRS) for (const dy of [0, 1, -1]) {
      const nx = x + a, ny = y + dy, nz = z + c;
      if (!inB(nx, ny, nz)) continue;
      if (!passable(sk.get(nx, ny, nz)) || !passable(sk.get(nx, ny + 1, nz))) continue;
      const under = sk.get(nx, ny - 1, nz);
      if (!(standable(under) || ladder(under) || ladder(sk.get(nx, ny, nz)))) continue;
      if (dy === 1 && !passable(sk.get(x, y + 2, z))) continue;
      if (dy === -1 && !passable(sk.get(nx, y + 1, nz))) continue;
      const k = key(nx, ny, nz); if (seen.has(k)) continue; seen.add(k); q.push([nx, ny, nz]);
    }
    if (ladder(sk.get(x, y, z)) || ladder(sk.get(x, y - 1, z)) || ladder(sk.get(x, y + 1, z))) for (const dy of [1, -1]) {
      const ny = y + dy, k = key(x, ny, z);
      if (inB(x, ny, z) && !seen.has(k) && passable(sk.get(x, ny, z)) && passable(sk.get(x, ny + 1, z))) { seen.add(k); q.push([x, ny, z]); }
    }
  }
  return seen;
}

const FIRE = /^(campfire|smoke_oven|smoke_oven_lit|kiln|cooking_pot)$/, HEAT = /^(campfire|smoke_oven_lit)$/, LIGHT = /lantern|candle|chandelier|torch|bulb|lamp/, KEEP = /chest|barrel|pantry_shelf/, TABLE = /^(table|chair_\d)$/;
// the blocks inside a box
function scan(sk, x0, y0, z0, x1, y1, z1, re) { let n = 0; for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) for (let z = z0; z <= z1; z++) if (re.test(nm(sk.get(x, y, z)))) n++; return n; }

// d: a dwelling record (houses.js), sk: the built voxels, plan: its plan; tag: for messages
export function checkHouse(d, sk, plan, tag) {
  const rooms = d.rooms.filter(r => r.purpose);
  assert.ok(rooms.length >= 1, tag + ': rooms with a purpose');
  // no two rooms of a storey share a cell
  for (const r of rooms) for (const q of rooms) if (r !== q && r.f === q.f) assert.ok(r.x1 < q.x0 || q.x1 < r.x0 || r.z1 < q.z0 || q.z1 < r.z0, `${tag}: ${r.purpose} overlaps ${q.purpose}`);
  // every room reached on foot from the front door
  const [dx, dz] = DIRS[d.dir], top = d.y + d.floors * d.fh + 2;
  const seen = walkIn(sk, [d.door[0] - dx, d.y + 1, d.door[2] - dz], [d.x0 - 1, d.y - 14, d.z0 - 1, d.x1 + 1, top, d.z1 + 1]);
  const reached = r => { for (let x = r.x0; x <= r.x1; x++) for (let z = r.z0; z <= r.z1; z++) for (let y = r.y; y <= r.y + 2; y++) if (seen.has(x + ',' + y + ',' + z)) return true; return false; };
  for (const r of d.rooms) if (r.purpose || r.type === 'cellar') {
    if (r.type === 'cellar' && !d.living) continue;
    assert.ok(reached(r), `${tag}: the ${r.purpose || r.type} on storey ${r.f} (${r.x0},${r.z0}..${r.x1},${r.z1}) is not reached from the front door`);
  }
  if (!d.living) return { rooms: rooms.length };
  // the purpose of each room in its furniture
  const inR = (r, re) => scan(sk, r.x0, r.y + 1, r.z0, r.x1, r.y + 3, r.z1, re);
  const beds = r => { let n = 0; for (const [k, m] of plan.markers) if (m.t === 'bed') { const [x, y, z] = k.split(',').map(Number); if (x >= r.x0 && x <= r.x1 && z >= r.z0 && z <= r.z1 && y >= r.y && y <= r.y + 2) n++; } return n; };
  for (const r of rooms) {
    const what = { hearth: [FIRE], living: [FIRE], pantry: [KEEP], store: [KEEP], wash: [/cauldron|water_trough/], shrine: [/candle|flower_pot|lectern/], study: [/bookshelf|lectern/] }[r.purpose] || [];
    for (const re of what) assert.ok(inR(r, re) > 0, `${tag}: the ${r.purpose} has no ${re}`);
    if (r.purpose === 'bedroom' || r.purpose === 'living') assert.ok(beds(r) >= 1, `${tag}: the ${r.purpose} has no bed`);
  }
  // the household's needs in the house: a bed each, a fire, a table, a light, a store
  const hb = [d.x0, d.y - 12, d.z0, d.x1, top, d.z1], all = re => scan(sk, hb[0], hb[1], hb[2], hb[3], hb[4], hb[5], re);
  const n = d.household?.n ?? 1, bedsAll = rooms.reduce((t, r) => t + beds(r), 0);
  assert.ok(bedsAll >= n, `${tag}: ${bedsAll} beds for ${n} living here`);
  assert.ok(all(FIRE) > 0, tag + ': nowhere to cook');
  assert.ok(all(HEAT) > 0, tag + ': no fire for warmth');
  assert.ok(all(TABLE) > 0, tag + ': no table to eat at');
  assert.ok(all(LIGHT) > 0, tag + ': no light');
  assert.ok(all(KEEP) > 0, tag + ': nowhere to keep things');
  return { rooms: rooms.length, beds: bedsAll, n };
}
