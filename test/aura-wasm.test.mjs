// 1:1 parity + performance proof for Rust/WASM Home AuraField (core/src/aura.rs vs JS src/magic/field.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import * as core from '../src/core/core.js';
import * as S from './aura-scenes.mjs';
import { AuraField, NEUTRAL_FIELD } from '../src/magic/field.js';
import { EssenceMap } from '../src/magic/essence.js';
import * as OR from '../src/orient.js';

const B = S.B, Y = S.G0 + 1;

// Minimal sectioned world adapter (mirrors real src/world.js section() fast path with uniform + decoded 16^3 sections)
function makeSectionedWorld(baseFill) {
  const secs = new Map();
  const key = (cx, cy, cz) => `${cx},${cy},${cz}`;
  const getOrCreate = (cx, cy, cz) => {
    const k = key(cx, cy, cz);
    let s = secs.get(k);
    if (s) return s;
    const bx = cx << 4, by = cy << 4, bz = cz << 4;
    let first = baseFill(bx, by, bz), same = true;
    for (let ly = 0; ly < 16 && same; ly++)
      for (let lz = 0; lz < 16 && same; lz++)
        for (let lx = 0; lx < 16; lx++)
          if (baseFill(bx + lx, by + ly, bz + lz) !== first) { same = false; break; }
    if (same) {
      s = { uniform: true, id: first };
    } else {
      const data = new Uint16Array(4096);
      let i = 0;
      for (let ly = 0; ly < 16; ly++)
        for (let lz = 0; lz < 16; lz++)
          for (let lx = 0; lx < 16; lx++)
            data[i++] = baseFill(bx + lx, by + ly, bz + lz);
      s = { uniform: false, data, decode(out, off) { out.set(this.data, off); } };
    }
    secs.set(k, s);
    return s;
  };
  const w = {
    dim: 0,
    chunks: { ver: 1 },
    blockListeners: [],
    section(x, y, z) { return getOrCreate(x >> 4, y >> 4, z >> 4); },
    get(x, y, z) {
      const s = getOrCreate(x >> 4, y >> 4, z >> 4);
      const raw = s.uniform ? s.id : s.data[(x & 15) + ((z & 15) << 4) + ((y & 15) << 8)];
      return (raw >= OR.ORIENT_FIRST && raw <= OR.ORIENT_LAST && OR.BASE[raw] !== undefined) ? OR.BASE[raw] : raw;
    },
    set(x, y, z, rawId) {
      const cx = x >> 4, cy = y >> 4, cz = z >> 4;
      const old = this.get(x, y, z);
      let s = getOrCreate(cx, cy, cz);
      if (s.uniform) {
        if (s.id === rawId) return;
        const data = new Uint16Array(4096);
        data.fill(s.id);
        s = { uniform: false, data, decode(out, off) { out.set(this.data, off); } };
        secs.set(key(cx, cy, cz), s);
      }
      s.data[(x & 15) + ((z & 15) << 4) + ((y & 15) << 8)] = rawId;
      const baseId = (rawId >= OR.ORIENT_FIRST && rawId <= OR.ORIENT_LAST && OR.BASE[rawId] !== undefined) ? OR.BASE[rawId] : rawId;
      for (const fn of this.blockListeners) fn(x, y, z, old, baseId);
    },
  };
  return w;
}

function compareFields(w, pts, label, ess = null) {
  core.setMode('js');
  const Ajs = new AuraField(w);
  if (ess) Ajs.ess = ess;
  const jsOut = pts.map(([x, y, z]) => Ajs.at(x, y, z));

  core.setMode('wasm');
  const Aw = new AuraField(w);
  if (ess) Aw.ess = ess;
  const wOut = pts.map(([x, y, z]) => Aw.at(x, y, z));

  for (let i = 0; i < pts.length; i++) {
    assert.deepEqual(wOut[i], jsOut[i], `${label} pt[${i}]=(${pts[i].join(',')})`);
  }
  return wOut;
}

test('aura-wasm: 1:1 exact parity across all room, shrine, garden, porch, cave, closet, buried, and negative-coord scenes', async () => {
  await core.ready();
  assert.ok(core.hasAura(), 'aura WASM exports loaded');

  // 1. Open neutral ground
  const wOpen = S.flatWorld();
  const openRes = compareFields(wOpen, [[0, Y, 0], [-17, Y, 23], [0, Y + 12, 0]], 'open');
  assert.equal(openRes[0], NEUTRAL_FIELD);

  // 2. Cozy enclosed room + gradient outward
  const wCozy = S.flatWorld();
  const cAt = S.room(wCozy, 0, 0); S.cozy(wCozy, 0, 0);
  compareFields(wCozy, [cAt, [0, Y, 0], [3, Y, 0], [6, Y, 0], [9, Y, 0], [12, Y, 0], [16, Y, 0], [-5, Y + 2, -4]], 'cozy-room');

  // 3. Bone shrine + twin cozy/bone room
  const wBone = S.flatWorld();
  const bAt = S.room(wBone, -24, 18, { wall: B.cobblestone, floor: B.cobblestone, roof: B.cobblestone });
  S.boneShrine(wBone, -24, 18);
  compareFields(wBone, [bAt, [-24, Y + 2, 18], [-20, Y, 18], [-30, Y, 14]], 'bone-shrine');

  const wTwin = S.flatWorld();
  const tAt = S.room(wTwin, 0, 0); S.cozy(wTwin, 0, 0); S.boneShrine(wTwin, 0, 0);
  const twinOut = compareFields(wTwin, [tAt, [2, Y + 1, -2]], 'twin-room');
  assert.ok(twinOut[0].twin > 0, 'twin room produces twin > 0');

  // 4. Open garden vs roofed garden + wealth hall
  const wGarden = S.flatWorld(); S.garden(wGarden, 0, 0); S.wealthHall(wGarden, 16, -12);
  compareFields(wGarden, [[0, Y, 0], [4, Y, 4], [16, Y, -12], [12, Y + 1, -12]], 'garden+wealth');

  // 5. Porch (partial roof -> 0 < enclosure <= 0.35)
  const wPorch = S.flatWorld();
  for (let x = -2; x <= 2; x++) for (let z = -2; z <= 2; z++) wPorch.set(x, Y + 4, z, B.oak_planks);
  wPorch.set(0, Y, 0, B.bookshelf);
  const porchOut = compareFields(wPorch, [[0, Y + 1, 0], [1, Y + 1, 0], [-1, Y + 1, 1]], 'porch');
  assert.ok(porchOut[0].enclosure > 0 && porchOut[0].enclosure <= 0.35, `porch enclosure=${porchOut[0].enclosure}`);

  // 6. Large covered cave/hall (visits >= 512 -> enclosure === 0.5)
  const wCave = S.flatWorld();
  for (let x = -10; x <= 10; x++) for (let z = -10; z <= 10; z++) {
    wCave.set(x, Y + 5, z, B.stone);
    if (Math.abs(x) === 10 || Math.abs(z) === 10) for (let y = Y; y <= Y + 4; y++) wCave.set(x, y, z, B.stone);
  }
  wCave.set(0, Y, 0, B.candle);
  const caveOut = compareFields(wCave, [[0, Y + 1, 0]], 'large-cave');
  assert.equal(caveOut[0].enclosure, 0.5, 'large covered space enclosure = 0.5');

  // 7. Tiny 2-voxel closet (visits < 4 -> enclosure === 0.3) and solid-buried start (enclosure === 0)
  // Note: AuraField cell (0, 16, 0) has centre (qx, qy, qz) = (2, 66, 2)
  const wTiny = S.flatWorld();
  for (let x = 1; x <= 3; x++) for (let z = 1; z <= 3; z++) for (let y = 64; y <= 68; y++) wTiny.set(x, y, z, B.oak_planks);
  wTiny.set(2, 65, 2, 0); wTiny.set(2, 66, 2, 0); // 2-air-voxel pocket right at cell centre
  wTiny.set(4, 65, 2, B.candle);
  const tinyOut = compareFields(wTiny, [[2, 66, 2]], 'tiny-closet');
  assert.equal(tinyOut[0].enclosure, 0.3, 'tiny closet enclosure = 0.3');

  const wBuried = S.flatWorld();
  for (let x = 0; x <= 4; x++) for (let z = 0; z <= 4; z++) for (let y = 62; y <= 70; y++) wBuried.set(x, y, z, B.stone);
  wBuried.set(4, 66, 2, B.gold_block);
  const buriedOut = compareFields(wBuried, [[2, 66, 2]], 'solid-buried');
  assert.equal(buriedOut[0].enclosure, 0, 'buried enclosure = 0');

  // 8. Placed custom EssenceMap fallback parity
  const wEss = S.flatWorld();
  wEss.set(1, Y, 0, B.bookshelf);
  const ess = new EssenceMap();
  ess.set(0, 1, Y, 0, { a: { life: 0.4, warmth: 0.3 }, t: 5 });
  compareFields(wEss, [[0, Y, 0], [16, Y, 0]], 'essence-map-fallback', ess);
});

test('aura-wasm: sectioned world (with oriented blocks & live edits) matches JS 1:1', async () => {
  await core.ready();
  const w = makeSectionedWorld((x, y) => (y < S.G0 - 3 ? B.stone : y < S.G0 ? B.dirt : y === S.G0 ? B.grass : 0));
  const at = S.room(w, 12, -12);
  S.cozy(w, 12, -12);
  // Also place an oriented block if available
  const stairId = B.oak_stairs !== undefined && OR.ORIENT_FIRST <= OR.ORIENT_LAST ? OR.ORIENT_FIRST : B.oak_planks;
  w.set(13, Y, -11, stairId);

  const pts = [at, [12, Y + 2, -12], [16, Y, -12], [8, Y, -16], [20, Y, -12], [40, Y, 40]];
  compareFields(w, pts, 'sectioned-initial');

  // Live mutations: add emitter, punch roof hole, restore roof, mine emitter
  core.setMode('js');
  const Ajs = new AuraField(w);
  core.setMode('wasm');
  const Aw = new AuraField(w);

  const checkAll = tag => {
    for (const [x, y, z] of pts) {
      core.setMode('js'); const rj = Ajs.at(x, y, z);
      core.setMode('wasm'); const rw = Aw.at(x, y, z);
      assert.deepEqual(rw, rj, `live-edit(${tag}) at ${x},${y},${z}`);
    }
  };
  checkAll('before');

  w.set(12, Y, -11, B.spawner_cage);
  Ajs.invalidate(12, Y, -11, 0, B.spawner_cage); Aw.invalidate(12, Y, -11, 0, B.spawner_cage);
  checkAll('add-spawner');

  // Punch hole in roof -> enclosure drops to porch/open
  w.set(12, S.G0 + 5, -12, 0);
  Ajs.invalidate(12, S.G0 + 5, -12, B.oak_planks, 0); Aw.invalidate(12, S.G0 + 5, -12, B.oak_planks, 0);
  checkAll('roof-hole');

  // Restore roof & remove spawner
  w.set(12, S.G0 + 5, -12, B.oak_planks);
  Ajs.invalidate(12, S.G0 + 5, -12, 0, B.oak_planks); Aw.invalidate(12, S.G0 + 5, -12, 0, B.oak_planks);
  w.set(12, Y, -11, 0);
  Ajs.invalidate(12, Y, -11, B.spawner_cage, 0); Aw.invalidate(12, Y, -11, B.spawner_cage, 0);
  checkAll('restored');
});

test('aura-wasm: cold AuraField.at benchmark (sectioned world: JS vs Rust/WASM)', async () => {
  await core.ready();
  const w = makeSectionedWorld((x, y) => (y < S.G0 - 3 ? B.stone : y < S.G0 ? B.dirt : y === S.G0 ? B.grass : 0));
  // Build a realistic village/homestead grid: cozy rooms, bone shrines, gardens, wealth halls, open fields
  const pts = [];
  for (let gx = 0; gx < 5; gx++) {
    for (let gz = 0; gz < 5; gz++) {
      const cx = gx * 24, cz = gz * 24;
      const kind = (gx * 5 + gz) % 5;
      if (kind === 0) { S.room(w, cx, cz); S.cozy(w, cx, cz); }
      else if (kind === 1) { S.room(w, cx, cz, { wall: B.cobblestone, floor: B.cobblestone, roof: B.cobblestone }); S.boneShrine(w, cx, cz); }
      else if (kind === 2) { S.garden(w, cx, cz); }
      else if (kind === 3) { S.wealthHall(w, cx, cz); }
      // kind === 4: open neutral terrain
      pts.push([cx, Y, cz], [cx + 4, Y, cz], [cx, Y + 4, cz + 4]);
    }
  }

  // Verify 1:1 parity across all 75 benchmark points first
  compareFields(w, pts, 'bench-75pts');

  const ITERS = 10;
  // Warmup
  core.setMode('js'); { const a = new AuraField(w); for (const p of pts) a.at(...p); }
  core.setMode('wasm'); { const a = new AuraField(w); for (const p of pts) a.at(...p); }

  core.setMode('js');
  const tJs0 = performance.now();
  let sumJs = 0;
  for (let it = 0; it < ITERS; it++) {
    const a = new AuraField(w);
    for (const [x, y, z] of pts) sumJs += a.at(x, y, z).mag;
  }
  const dtJs = performance.now() - tJs0;

  core.setMode('wasm');
  const tW0 = performance.now();
  let sumW = 0;
  for (let it = 0; it < ITERS; it++) {
    const a = new AuraField(w);
    for (const [x, y, z] of pts) sumW += a.at(x, y, z).mag;
  }
  const dtW = performance.now() - tW0;

  const speedup = dtJs / Math.max(dtW, 0.001);
  console.log(`aura-wasm bench (${ITERS * pts.length} cold AuraField.at): JS=${dtJs.toFixed(2)}ms WASM=${dtW.toFixed(2)}ms speedup=${speedup.toFixed(2)}x`);
  assert.ok(Math.abs(sumJs - sumW) < 1e-9, `checksum mismatch js=${sumJs} wasm=${sumW}`);
  assert.ok(dtW < dtJs, `expected WASM (${dtW.toFixed(2)}ms) faster than JS (${dtJs.toFixed(2)}ms)`);
});
