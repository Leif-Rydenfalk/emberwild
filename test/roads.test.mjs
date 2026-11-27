// Roads drawn from the plan (src/terrain/compose/roads.js): walkable by construction, stairs facing uphill,
// the same blocks whatever order the chunks are generated in, signposts naming real places.
import test from 'node:test';
import assert from 'node:assert/strict';
import { WorldGen } from '../src/worldgen.js';
import { BLOCKS, BY_NAME as B } from '../src/blocks.js';
import '../src/content/index.js';
import { roadCentre, profileOf, signpostAt, signpostNames } from '../src/terrain/compose/roads.js';

const SEED = 42, X = 640, Z = -768, S = 128;   // trails climbing through hills (seed 42)
const passable = id => id === 0 || BLOCKS[id]?.shape === 'cross' || BLOCKS[id]?.solid === false || BLOCKS[id]?.replaceable || /snow_layer/.test(BLOCKS[id]?.name || '');   // thin snow is walked through
const canopy = id => /leaves|_log$|_wood$|stem|branch|vine|^root_|_roots$/.test(BLOCKS[id]?.name || '');
const halfH = id => { const d = BLOCKS[id]; if (!d || d.shape !== 'boxes' || !d.boxes) return 1; return /_stairs_/.test(d.name) ? 0.5 : Math.max(...d.boxes.map(b => b[4])) / 16; };

function world() {
  const g = new WorldGen(SEED), cache = new Map();
  const col = (cx, cz) => { const k = cx + ',' + cz; let d = cache.get(k); if (!d) cache.set(k, d = g.generateColumn(0, cx, cz)); return d; };
  const at = (x, y, z) => y < 0 || y > 383 ? 0 : col(x >> 4, z >> 4)[(x & 15) + ((z & 15) << 4) + (y << 8)];
  return { g, col, at };
}
function stand(at, x, z, hint, prevY) {
  let best = null;
  const hi = Math.max(hint, prevY ?? -1e9) + 8, lo = Math.min(hint, prevY ?? 1e9) - 30;
  for (let y = Math.floor(hi); y > lo; y--) {
    const id = at(x, y, z);
    if (passable(id) || canopy(id)) continue;
    const top = BLOCKS[id]?.liquid ? y + 1 : y + halfH(id), ref = prevY ?? hint;
    const free = [1, 2].every(k => { const a = at(x, Math.floor(top - 0.01) + k, z); return passable(a) || canopy(a) || BLOCKS[a]?.liquid; });
    // a stair offers two heights (its low half and its high half): a walker uses whichever connects
    if (!best || (free && (!best.free || Math.abs(top - ref) < Math.abs(best.y - ref)))) best = { y: top, y2: /_stairs_/.test(BLOCKS[id]?.name || '') ? y + 1 : top, free, water: !!BLOCKS[id]?.liquid && !!BLOCKS[at(x, y - 1, z)]?.liquid };
  }
  return best;
}

test('roads are walkable: steps of at most 1 (1.5 across a diagonal), 2 blocks of headroom, no open water', () => {
  const { g, at } = world();
  let cells = 0, bad = [];
  for (const e of g.plan.query('routes', X, Z, X + S, Z + S)) {
    if (e.type === 'junction') continue;
    const r = e.params.legacy; let prev = null;
    for (let u = 2; u < r.len - 2; u += 0.5) {
      const p = roadCentre(r, u), x = Math.round(p[0]), z = Math.round(p[1]);
      if (prev && x === prev.x && z === prev.z) continue;
      if (x < X || z < Z || x >= X + S || z >= Z + S || (r.footA && u < r.footA * 0.85) || (r.footB && r.len - u < r.footB * 0.85)) { prev = null; continue; }
      const P = profileOf(g, r), c = g.col(x, z), s = stand(at, x, z, Math.max(c.h, c.water), prev ? prev.y : P.P[Math.min(P.n - 1, Math.round(u))] + 1);   // start on the road, not on the hill above a tunnel
      if (!s) { prev = null; continue; }
      cells++;
      if (s.water) bad.push(`open water ${x},${z}`);
      if (!s.free) bad.push(`headroom ${x},${s.y},${z}`);
      if (prev && (x !== prev.x || z !== prev.z)) { const diag = Math.abs(x - prev.x) === 1 && Math.abs(z - prev.z) === 1, st = Math.min(...[s.y, s.y2].flatMap(a => [prev.y, prev.y2].map(b => Math.abs(a - b)))); if (st > (diag ? 1.5 : 1)) bad.push(`step ${st} ${x},${s.y},${z}`); }
      prev = Object.assign(s, { x, z });
    }
  }
  assert.ok(cells > 60, `traced ${cells} road cells`);
  // mountain trails, seed 42: the old drawing had 4-14% of cells with steps > 1 and 5-8% without headroom; what is
  // left is where two roads cross at different heights or two switchback legs pass within a block (next: real junctions)
  assert.ok(bad.length <= Math.ceil(cells * 0.05), `walkability: ${bad.length} of ${cells}: ${bad.slice(0, 6).join(' | ')}`);
});

test('path stairs face uphill along the road', () => {
  const { g, col } = world();
  let n = 0, wrong = 0;
  const DIR = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  for (let cx = X >> 4; cx < (X + S) >> 4; cx++) for (let cz = Z >> 4; cz < (Z + S) >> 4; cz++) {
    const d = col(cx, cz);
    for (let i = 0; i < d.length; i++) {
      const m = /^(dirt|gravel|cobble)_path_stairs_([0-3])$/.exec(BLOCKS[d[i]]?.name || '');
      if (!m) continue;
      n++;
      const x = cx * 16 + (i & 15), z = cz * 16 + ((i >> 4) & 15), [dx, dz] = DIR[+m[2]];
      // the high side looks where the road profile rises
      for (const e of g.plan.query('routes', x - 3, z - 3, x + 3, z + 3)) {
        if (e.type === 'junction') continue;
        const r = e.params.legacy, P = profileOf(g, r);
        let bu = 0, bd = 1e9; for (let u = 0; u < r.len; u++) { const p = roadCentre(r, u), dd = Math.hypot(p[0] - x, p[1] - z); if (dd < bd) { bd = dd; bu = u; } }
        if (bd > r.w + 1.5) continue;
        const a = roadCentre(r, Math.max(0, bu - 2)), b = roadCentre(r, Math.min(r.len, bu + 2)), rise = P.P[Math.min(P.n - 1, bu + 2)] - P.P[Math.max(0, bu - 2)];
        const tx = (b[0] - a[0]) * Math.sign(rise), tz = (b[1] - a[1]) * Math.sign(rise);
        if (rise !== 0 && dx * tx + dz * tz < 0) wrong++;
        break;
      }
    }
  }
  assert.ok(n > 0, 'some path stairs on this climb');
  assert.ok(wrong <= n * 0.05, `${wrong} of ${n} stairs face downhill`);
});

test('roads are the same whatever order chunks are generated in', () => {
  const cx = (X + 40) >> 4, cz = (Z + 40) >> 4;
  const a = new WorldGen(SEED).generateColumn(0, cx, cz);
  const g = new WorldGen(SEED);
  for (let i = 2; i >= -2; i--) for (let j = -2; j <= 2; j++) if (i || j) g.generateColumn(0, cx + i, cz + j);
  const b = g.generateColumn(0, cx, cz);
  let n = 0; for (let k = 0; k < a.length; k++) if (a[k] !== b[k]) n++;
  assert.equal(n, 0, 'blocks differing by generation order');
});

test('signposts at junctions name the places their roads lead to', () => {
  const g = new WorldGen(SEED);
  let found = null;
  for (const e of g.plan.query('routes', -2048, -2048, 2048, 2048, 'junction')) { const sp = signpostAt(g, e.params.node); if (sp) { found = sp; break; } }
  assert.ok(found, 'a junction with a signpost');
  const names = signpostNames(g, found.node), lore = g.loreAt(found.x, 0, found.z);
  assert.ok(names.length >= 1 && names.every(n => typeof n === 'string' && n.length > 1), `names ${names}`);
  assert.equal(lore.title, 'Signpost');
  assert.ok(B.road_signpost && B.dirt_path_stairs_0 && B.cobble_path_slab, 'road blocks registered');
});

// Leif: "paths can never just be floating up in the air" and "they must follow the mountain and terrain"
test('no road block hangs in the air; bridges stand on supports; roads hug the ground', async () => {
  const { roadAt } = await import('../src/terrain/compose/roads.js');
  const solid = id => id && BLOCKS[id] && !BLOCKS[id].liquid && BLOCKS[id].shape !== 'cross' && BLOCKS[id].solid !== false;
  const t = { cells: 0, floating: 0, missing: 0, bridges: 0, unsupported: 0, off: 0, centre: 0, steep: 0 }, bad = [];
  for (const [seed, X0, Z0] of [[42, 1500, -2300], [7, 300, -600], [1234, -900, 700]]) {
    const g = new WorldGen(seed), runs = new Map();
    for (let cx = X0 >> 4; cx < (X0 + 96) >> 4; cx++) for (let cz = Z0 >> 4; cz < (Z0 + 96) >> 4; cz++) {
      const d = g.generateColumn(0, cx, cz);
      for (let lz = 0; lz < 16; lz++) for (let lx = 0; lx < 16; lx++) {
        const x = cx * 16 + lx, z = cz * 16 + lz, ra = roadAt(g, x, z);
        if (!ra || ra.zone !== 'road' || g.col(x, z).settle > 0.3) continue;
        if ((ra.r.footA && ra.u < ra.r.footA * 0.85) || (ra.r.footB && ra.r.len - ra.u < ra.r.footB * 0.85)) continue;
        const base = Math.floor(ra.P), I = y => lx + (lz << 4) + (y << 8);
        if (ra.prof.bridge[ra.ui]) { const b = runs.get(ra.r.id) || { n: 0, sup: 0 }; runs.set(ra.r.id, b); b.n++; let y = base - 1; const wl = g.col(x, z).water; if (wl > g.col(x, z).h) y = Math.max(base, wl + 1) - 1; if (solid(d[I(y)])) b.sup++; continue; }
        t.cells++;
        // the centre of the road follows the ground (its edges are benched into a cross-slope: cut uphill, filled downhill)
        // where the ground itself climbs more than a block per block, a path cannot hug it and keep every step <= 1:
        // it cuts its staircase in (walkability wins); those stretches are counted apart
        const G = ra.prof.G, steep = Math.abs(G[Math.min(G.length - 1, ra.ui + 2)] - G[Math.max(0, ra.ui - 2)]) / 4 > 1;
        if (!ra.prof.tunnel[ra.ui] && ra.dd < 0.6) { if (steep) t.steep++; else { t.centre++; if (Math.abs(base - g.col(x, z).h) > 2) t.off++; } }
        let y = Math.min(380, base + 1); while (y > base - 3 && !solid(d[I(y)])) y--;
        if (y <= base - 3) { t.missing++; bad.push(`missing ${seed} ${x},${base},${z}`); continue; }
        if (!solid(d[I(y - 1)])) { t.floating++; bad.push(`floating ${seed} ${x},${y},${z}`); }
      }
    }
    for (const b of runs.values()) { t.bridges++; if (!b.sup) t.unsupported++; }
  }
  assert.ok(t.cells > 200, `sampled ${t.cells} road cells`);
  assert.equal(t.floating + t.missing, 0, `road blocks without support: ${bad.slice(0, 6).join(' | ')}`);
  assert.equal(t.unsupported, 0, `bridges without supports: ${t.unsupported} of ${t.bridges}`);
  assert.ok(t.off <= t.centre * 0.03, `road centres more than 2 blocks off the ground: ${t.off} of ${t.centre} (plus ${t.steep} on ground steeper than 1:1)`);
});
