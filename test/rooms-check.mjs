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

// a village's yards (structgen/village.js villageYards): no part on another house, a lane or another part; every part's way
// in reached on foot from its own house's door (over its paths, the lanes and the door paths); nothing in a part floats;
// returns what each yard serves
export function checkVillageYards(plan, sk, tag, walk, standOn) {
  const yards = plan.villageYards || [], parts = [], served = {};
  const homes = (plan.dwellings || []).filter(d => d.x0 !== undefined);
  for (const y of yards) for (const m of y.mods) parts.push([y, m]);
  for (const [y, m] of parts) {
    const t = `${tag}: ${m.name} at ${m.x0},${m.z0}`;
    for (const d of homes) assert.ok(m.x0 > d.x1 || m.x1 < d.x0 || m.z0 > d.z1 || m.z1 < d.z0, `${t} stands on a house`);
    for (const [y2, n] of parts) if (n !== m) assert.ok(m.x0 > n.x1 || m.x1 < n.x0 || m.z0 > n.z1 || m.z1 < n.z0, `${t} overlaps ${n.name}`);
    for (let x = m.x0; x <= m.x1; x++) for (let z = m.z0; z <= m.z1; z++) { const k = y.k(x, z); assert.ok(k < 0 || !y.ext[k], `${t} lies on a lane`); }
    // nothing floats: every block over the part's ground rests on something that does
    for (let x = m.x0; x <= m.x1; x++) for (let z = m.z0; z <= m.z1; z++) for (let q = m.y + 1; q <= m.y + 4; q++) {
      const v = sk.get(x, q, z); if (!v || v === -1) continue;
      let ok = false; for (let r = q - 1; r >= m.y; r--) { const u = sk.get(x, r, z); if (!u || u === -1) break; if (r === m.y || standOn(u)) { ok = true; break; } }
      if (!ok) for (const [a, c] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const u = sk.get(x + a, q, z + c); if (u && u !== -1 && BLOCKS[u]?.solid) ok = true; }   // a roof slab on its walls
      assert.ok(ok, `${t}: ${nm(v)} floats at ${x},${q},${z}`);
    }
  }
  for (const y of yards) {
    const h = y.o.house, [dx, dz] = DIRS[h.door], dX = dx ? (dx > 0 ? h.x1 : h.x0) : (h.x0 + h.x1) >> 1, dZ = dz ? (dz > 0 ? h.z1 : h.z0) : (h.z0 + h.z1) >> 1;
    const seen = walk(sk, y.o.living ? [dX, h.y + 1, dZ] : [y.start.x, y.start.h + 1, y.start.z], 30);
    const reached = (x, z, y0) => { for (let q = y0 - 2; q <= y0 + 3; q++) if (seen.has(x + ',' + q + ',' + z)) return true; return false; };
    for (const m of y.mods) assert.ok(reached(m.gate[0], m.gate[1], m.y + 1), `${tag}: the ${m.name} of the house at ${h.x0},${h.z0} is not reached on foot from its door`);
    for (const [k, v] of Object.entries(y.serves || {})) served[k] = (served[k] || 0) + v.length;
  }
  return { yards: yards.length, parts: parts.length, served };
}
