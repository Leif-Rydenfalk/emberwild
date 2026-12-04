// Strict 1:1 parity + speed benchmark for Rust/WASM fluids simulation (core/src/fluids.rs vs JS src/fluids.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import { FakeWorld, fakeGame } from './fakeworld.mjs';
import { BY_NAME as B, BLOCKS } from '../src/blocks.js';
import '../src/content/fluids.js';
import * as OR from '../src/orient.js';
import * as core from '../src/core/core.js';
import { Fluids, flowVector, waterlogged, setWaterlogged, fluidOf, levelOf } from '../src/fluids.js';

const ok = await core.ready();
assert.ok(ok && core.hasFluids(), 'core_bg.wasm with fluids kernels must load');

const Y = 64;

function mulberry(a) {
  return () => {
    a = (a + 0x6D2B79F5) | 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Sectioned world mirroring src/world.js section() fast path
function makeSectionedWorld(baseFill, dim = 0) {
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
  return {
    dim,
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
}

function runScenario(mode, build, settleTicks = 20000, dim = 0, sectioned = false) {
  core.setMode(mode);
  waterlogged.clear();
  const fill = (x, y, z) => (y <= Y ? B.stone : 0);
  const w = sectioned ? makeSectionedWorld(fill, dim) : new FakeWorld({ fill, dim });
  const g = fakeGame(w, { systems: [Fluids] });
  const box = build(w, g);
  g.settle(settleTicks);
  const cells = [];
  for (let y = box.y0; y <= box.y1; y++)
    for (let z = box.z0; z <= box.z1; z++)
      for (let x = box.x0; x <= box.x1; x++)
        cells.push(w.get(x, y, z));
  const vecs = [];
  for (let y = box.y0; y <= box.y1; y++)
    for (let z = box.z0; z <= box.z1; z++)
      for (let x = box.x0; x <= box.x1; x++) {
        const v = flowVector(g, x, y, z);
        if (v) vecs.push([x, y, z, v.x, v.z, v.down, v.fluid, v.level, v.id]);
      }
  return { cells, vecs, drops: g.entities.dropped };
}

test('fluids-wasm: 1:1 exact parity across flat spread, cliff waterfall, slope finding, infinite pool, lava products, bubble columns, plants, and chaotic terrain', () => {
  const scenarios = [
    ['flat-water-7', (w) => {
      w.set(0, Y + 1, 0, B.water);
      return { x0: -9, x1: 9, y0: Y, y1: Y + 2, z0: -9, z1: 9 };
    }, 5000, 0, false],
    ['cliff-waterfall-drain', (w, g) => {
      for (let x = -4; x <= 0; x++) for (let z = -4; z <= 4; z++) for (let y = Y + 1; y <= Y + 6; y++) w.set(x, y, z, B.stone);
      w.set(-2, Y + 7, 0, B.water);
      g.settle(5000);
      w.set(-2, Y + 7, 0, 0); // drain after settling!
      return { x0: -6, x1: 10, y0: Y, y1: Y + 8, z0: -8, z1: 8 };
    }, 5000, 0, true],
    ['slope-holes-and-plants', (w) => {
      w.set(3, Y, 0, 0); w.set(3, Y - 1, 0, 0);
      w.set(-2, Y, 2, 0);
      w.set(1, Y + 1, 0, B.red_flower);
      w.set(2, Y + 1, 0, B.torch);
      w.set(0, Y + 1, 0, B.water);
      return { x0: -8, x1: 8, y0: Y - 2, y1: Y + 2, z0: -8, z1: 8 };
    }, 5000, 0, true],
    ['infinite-pool-and-bubbles', (w) => {
      for (let x = -1; x <= 3; x++) for (const z of [-1, 1]) w.set(x, Y + 1, z, B.stone);
      w.set(-1, Y + 1, 0, B.stone); w.set(3, Y + 1, 0, B.stone);
      w.set(0, Y + 1, 0, B.water); w.set(2, Y + 1, 0, B.water);
      w.set(1, Y, 0, B.ashsoil);
      w.set(5, Y, 0, B.magma_rock); w.set(5, Y + 1, 0, B.water);
      return { x0: -2, x1: 7, y0: Y, y1: Y + 3, z0: -3, z1: 3 };
    }, 5000, 0, false],
    ['lava-overworld-and-products', (w, g) => {
      for (let x = -1; x <= 6; x++) for (const z of [-1, 1]) w.set(x, Y + 1, z, B.stone);
      w.set(-1, Y + 1, 0, B.stone); w.set(6, Y + 1, 0, B.stone);
      w.set(0, Y + 1, 0, B.lava);
      g.settle(15000);
      w.set(5, Y + 1, 0, B.water);
      // Basalt generator nearby
      w.set(0, Y, 5, B.ashsoil); w.set(1, Y + 1, 5, B.packed_ice); w.set(0, Y + 1, 5, B.lava);
      // Lava falling on water -> stone
      w.set(4, Y + 1, 5, B.water); w.set(4, Y + 3, 5, B.lava);
      return { x0: -3, x1: 8, y0: Y, y1: Y + 4, z0: -3, z1: 8 };
    }, 20000, 0, true],
    ['lava-ember-dim1', (w) => {
      w.set(0, Y + 1, 0, B.lava);
      w.set(4, Y, 0, 0); // slope hole
      return { x0: -8, x1: 8, y0: Y - 1, y1: Y + 2, z0: -8, z1: 8 };
    }, 20000, 1, true],
    ['chaotic-multi-fluid-terraces', (w) => {
      const r = mulberry(1337);
      // Build stepped terraces, holes, pillars, flowers, water & lava sources
      for (let x = -8; x <= 8; x++) {
        for (let z = -8; z <= 8; z++) {
          const h = Y + ((Math.abs(x) < 4 && Math.abs(z) < 4) ? 3 : (Math.abs(x) < 7 && Math.abs(z) < 7) ? 1 : 0);
          for (let y = Y + 1; y <= h; y++) w.set(x, y, z, B.stone);
          if (r() < 0.08) w.set(x, h, z, 0); // random hole
          else if (r() < 0.08) w.set(x, h + 1, z, B.red_flower);
        }
      }
      w.set(0, Y + 4, 0, B.water);
      w.set(2, Y + 4, 2, B.water);
      w.set(-3, Y + 4, -2, B.lava);
      return { x0: -12, x1: 12, y0: Y - 1, y1: Y + 5, z0: -12, z1: 12 };
    }, 25000, 0, true],
  ];

  for (const [name, build, ticks, dim, sectioned] of scenarios) {
    const js = runScenario('js', build, ticks, dim, sectioned);
    const wm = runScenario('wasm', build, ticks, dim, sectioned);
    assert.deepEqual(wm.cells, js.cells, `${name}: voxel cells mismatch`);
    assert.deepEqual(wm.vecs, js.vecs, `${name}: flowVector mismatch`);
    assert.deepEqual(wm.drops, js.drops, `${name}: washed-away drops mismatch`);
  }
});

test('fluids-wasm: waterlogging & dynamic unloaded-boundary fallback match JS 1:1', () => {
  // Dynamic unloaded boundary
  for (const mode of ['js', 'wasm']) {
    core.setMode(mode);
    waterlogged.clear();
    let edge = 3;
    const w = FakeWorld.flat(B.stone, Y, { loaded: (x) => x < edge });
    const g = fakeGame(w, { systems: [Fluids] });
    w.set(0, Y + 1, 0, B.water);
    g.run(200);
    assert.equal(levelOf(w.get(2, Y + 1, 0)), 2, `${mode} stopped at edge`);
    edge = 100;
    g.run(400);
    assert.equal(levelOf(w.get(5, Y + 1, 0)), 5, `${mode} resumed after load`);
  }

  // Waterlogging fallback
  const stair = BLOCKS.find(d => d && d.stairs)?.id;
  for (const mode of ['js', 'wasm']) {
    core.setMode(mode);
    waterlogged.clear();
    const w = FakeWorld.flat(B.stone, Y);
    const g = fakeGame(w, { systems: [Fluids] });
    w.set(0, Y + 1, 0, stair);
    assert.ok(setWaterlogged(g, 0, Y + 1, 0, true));
    g.settle();
    assert.equal(fluidOf(w.get(1, Y + 1, 0)), 'water');
    assert.equal(levelOf(w.get(1, Y + 1, 0)), 1);
  }
  waterlogged.clear();
});

test('fluids-wasm: waterfall + multi-cascade settle benchmark (JS vs Rust/WASM)', () => {
  const buildBench = (w) => {
    // 4 stepped terraced plateaus with 16 water sources pouring down + draining
    for (let k = 0; k < 4; k++) {
      const bx = k * 20;
      for (let x = bx - 5; x <= bx + 5; x++) {
        for (let z = -5; z <= 5; z++) {
          const h = Y + (Math.abs(x - bx) <= 2 && Math.abs(z) <= 2 ? 4 : 2);
          for (let y = Y + 1; y <= h; y++) w.set(x, y, z, B.stone);
        }
      }
      w.set(bx, Y + 5, 0, B.water);
      w.set(bx + 2, Y + 5, 2, B.water);
      w.set(bx - 2, Y + 5, -2, B.water);
      w.set(bx + 4, Y + 2, 0, 0); // slope hole
    }
  };

  const runOnce = (mode) => {
    core.setMode(mode);
    waterlogged.clear();
    const w = makeSectionedWorld((x, y) => (y <= Y ? B.stone : 0), 0);
    const g = fakeGame(w, { systems: [Fluids] });
    const t0 = performance.now();
    buildBench(w);
    g.settle(50000);
    // Drain all sources and settle again
    for (let k = 0; k < 4; k++) {
      const bx = k * 20;
      w.set(bx, Y + 5, 0, 0);
      w.set(bx + 2, Y + 5, 2, 0);
      w.set(bx - 2, Y + 5, -2, 0);
    }
    g.settle(50000);
    const dt = performance.now() - t0;
    let chk = 0;
    for (let x = -12; x <= 72; x += 2) for (let z = -12; z <= 12; z += 2) for (let y = Y; y <= Y + 5; y++) chk = (chk * 31 + w.get(x, y, z)) | 0;
    return { dt, chk };
  };

  // Warmup
  runOnce('js'); runOnce('wasm');
  let jsMs = 0, wmMs = 0, chkJs = 0, chkWm = 0;
  for (let i = 0; i < 3; i++) {
    const rj = runOnce('js'); jsMs += rj.dt; chkJs = rj.chk;
    const rw = runOnce('wasm'); wmMs += rw.dt; chkWm = rw.chk;
  }
  const speedup = jsMs / Math.max(wmMs, 0.001);
  console.log(`fluids-wasm bench (3x full 4-terrace flood+drain settle): JS=${jsMs.toFixed(2)}ms WASM=${wmMs.toFixed(2)}ms speedup=${speedup.toFixed(2)}x`);
  assert.equal(chkWm, chkJs, 'benchmark checksum mismatch');
  assert.ok(wmMs < jsMs, `expected WASM (${wmMs.toFixed(2)}ms) faster than JS (${jsMs.toFixed(2)}ms)`);
});
