// Deterministic world generation for the three realms. Runs in the worker.
import { Simplex, hash3 } from './noise.js';
import { BY_NAME as B } from './blocks.js';

export const CW = 16, CH = 128, SEA = 62;
export const idx = (x, y, z) => x + (z << 4) + (y << 8);
export const DIMS = ['overworld', 'ember', 'void'];

export class WorldGen {
  constructor(seed) {
    this.seed = seed;
    this.n = [0, 1, 2, 3, 4, 5, 6, 7, 8].map(k => new Simplex(seed + k * 7919));
    this.hcache = new Map();
  }

  // ---------- overworld ----------
  column(x, z) {
    const key = x * 73856093 ^ z * 19349663;
    let c = this.hcache.get(key);
    if (c && c.x === x && c.z === z) return c;
    const [n0, n1, n2, n3, n4] = this.n;
    const cont = n0.fbm2(x / 700, z / 700, 4);
    const hills = n1.fbm2(x / 140, z / 140, 4);
    const ridge = 1 - Math.abs(n2.fbm2(x / 260, z / 260, 4));
    const mMask = Math.max(0, n3.fbm2(x / 500, z / 500, 2) - 0.05) * 1.8;
    const temp = n4.fbm2(x / 520 + 400, z / 520, 2), humid = n4.fbm2(x / 450 - 900, z / 450 + 300, 2);
    let h = 66 + cont * 22 + hills * 7 + mMask * ridge * ridge * 46;
    if (cont < -0.28) h -= (-0.28 - cont) * 40;
    h = Math.max(4, Math.min(CH - 6, Math.round(h)));
    let biome = 'plains';
    if (temp > 0.32 && humid < 0.05) biome = 'desert';
    else if (temp < -0.3) biome = 'snow';
    else if (temp < -0.08) biome = 'pine';
    else if (humid > 0.18) biome = temp > 0.12 ? 'birch' : 'forest';
    if (h > 98 && biome !== 'desert') biome = 'snow';
    c = { x, z, h, biome, ocean: h < SEA - 2 };
    if (this.hcache.size > 20000) this.hcache.clear();
    this.hcache.set(key, c);
    return c;
  }

  genOverworld(cx, cz) {
    const d = new Uint16Array(CW * CW * CH);
    const [, , , , , n5, n6, n7] = this.n;
    const ox = cx * CW, oz = cz * CW;
    for (let z = 0; z < CW; z++) for (let x = 0; x < CW; x++) {
      const wx = ox + x, wz = oz + z;
      const col = this.column(wx, wz);
      const h = col.h, bio = col.biome;
      const beach = h <= SEA + 1 && h >= SEA - 3 && bio !== 'snow';
      const top = bio === 'desert' || beach ? B.sand : bio === 'snow' ? B.snowy_grass : B.grass;
      const under = bio === 'desert' || beach ? B.sand : B.dirt;
      for (let y = 0; y < CH; y++) {
        let b = 0;
        if (y === 0 || (y < 4 && hash3(wx, y, wz, this.seed) < 0.5 - y * 0.12)) b = B.bedrock;
        else if (y < h - 4) b = bio === 'desert' && y > h - 8 ? B.sandstone : B.stone;
        else if (y < h) b = col.ocean ? (h < SEA - 12 ? B.gravel : B.sand) : under;
        else if (y === h) b = col.ocean ? (h < SEA - 12 ? B.gravel : B.sand) : top;
        else if (y <= SEA) b = (y === SEA && bio === 'snow') ? B.ice : B.water;
        if (b === B.stone || ((b === under || b === top) && y > 4 && !col.ocean && y < h + 1)) {
          // caves: spaghetti tunnels + cheese caverns
          const s1 = n5.n3(wx / 48, y / 32, wz / 48), s2 = n6.n3(wx / 48 + 50, y / 32, wz / 48 - 50);
          let cave = (s1 * s1 + s2 * s2) < 0.006;
          if (!cave && y < 48) cave = n7.fbm3(wx / 70, y / 40, wz / 70, 2) > 0.42;
          if (cave && !(y >= h - 1 && h <= SEA + 1)) b = y <= 10 ? B.lava : 0;
        }
        if (b === B.stone) b = this.ore(wx, y, wz);
        d[idx(x, y, z)] = b;
      }
      // plants
      if (!col.ocean && h + 1 < CH) {
        const r = hash3(wx, 7, wz, this.seed);
        const above = idx(x, h + 1, z), surf = d[idx(x, h, z)];
        if (surf === B.grass) {
          if (r < 0.12) d[above] = B.tall_grass;
          else if (r < 0.135) d[above] = B.red_flower;
          else if (r < 0.15) d[above] = B.yellow_flower;
          else if (r < 0.1515 && bio === 'plains') d[above] = B.pumpkin;
        } else if (surf === B.sand && bio === 'desert' && r < 0.006) {
          const ch = 1 + ((r * 1000) | 0) % 3;
          for (let k = 1; k <= ch && h + k < CH; k++) d[idx(x, h + k, z)] = B.cactus;
        } else if (surf === B.sand && beach && r < 0.03 && this.nearWater(wx, wz)) {
          for (let k = 1; k <= 3; k++) d[idx(x, h + k, z)] = B.reeds;
        }
      }
    }
    this.trees(d, cx, cz);
    this.shrines(d, cx, cz);
    return d;
  }
  nearWater(x, z) {
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (this.column(x + dx, z + dz).h < SEA) return true;
    return false;
  }
  ore(x, y, z) {
    const s = this.seed;
    const cl = (k, p, size = 1) => hash3(x >> size, y >> size, z >> size, s + k) < p && hash3(x, y, z, s + k * 3) < 0.7;
    if (y < 16 && cl(11, 0.010)) return B.skycrystal_ore;
    if (y < 32 && cl(12, 0.012)) return B.azurite_ore;
    if (y < 32 && cl(13, 0.014)) return B.gold_ore;
    if (y < 64 && cl(14, 0.04)) return B.iron_ore;
    if (cl(15, 0.07)) return B.coal_ore;
    if (y < 60 && cl(16, 0.03, 2)) return hash3(x, y, z, s + 99) < 0.5 ? B.gravel : B.dirt;
    return B.stone;
  }
  trees(d, cx, cz) {
    const ox = cx * CW, oz = cz * CW;
    for (let z = -3; z < CW + 3; z++) for (let x = -3; x < CW + 3; x++) {
      const wx = ox + x, wz = oz + z;
      const col = this.column(wx, wz);
      if (col.ocean || col.biome === 'desert' || col.h <= SEA) continue;
      const dens = { forest: 0.045, birch: 0.04, pine: 0.035, plains: 0.004, snow: 0.01 }[col.biome];
      const r = hash3(wx, 3, wz, this.seed + 5);
      if (r > dens) continue;
      const kind = col.biome === 'pine' || col.biome === 'snow' ? 'pine' : col.biome === 'birch' ? 'birch' : (r < dens * 0.15 ? 'birch' : 'oak');
      const big = kind === 'oak' && r < dens * 0.25;
      this.tree(d, x, col.h + 1, z, kind, hash3(wx, 9, wz, this.seed), big);
    }
  }
  tree(d, x, y, z, kind, r, big) {
    const set = (bx, by, bz, b, force) => {
      if (bx < 0 || bz < 0 || bx >= CW || bz >= CW || by < 0 || by >= CH) return;
      const i = idx(bx, by, bz);
      if (force || d[i] === 0 || d[i] === B.tall_grass) d[i] = b;
    };
    const log = kind === 'pine' ? B.pine_log : kind === 'birch' ? B.birch_log : B.oak_log;
    const leaf = kind === 'pine' ? B.pine_leaves : kind === 'birch' ? B.birch_leaves : B.oak_leaves;
    const h = (kind === 'pine' ? 7 : 5) + Math.floor(r * 3) + (big ? 2 : 0);
    if (kind === 'pine') {
      for (let k = 2; k <= h + 1; k++) {
        const rad = k > h ? 0 : Math.max(1, Math.round((h - k) / 2.2)) - (k % 2);
        for (let dz = -rad; dz <= rad; dz++) for (let dx = -rad; dx <= rad; dx++) if (Math.abs(dx) + Math.abs(dz) <= rad + 0.5) set(x + dx, y + k, z + dz, leaf);
      }
      set(x, y + h + 1, z, leaf);
    } else {
      const top = y + h, rad = big ? 3 : 2;
      for (let dy = -2; dy <= 1; dy++) {
        const rr = dy >= 0 ? rad - 1 : rad;
        for (let dz = -rr; dz <= rr; dz++) for (let dx = -rr; dx <= rr; dx++) {
          if (Math.abs(dx) === rr && Math.abs(dz) === rr && (dy === 1 || ((r * 97 + dx * 3 + dz * 5 + dy) | 0) % 2)) continue;
          set(x + dx, top + dy, z + dz, leaf);
        }
      }
    }
    for (let k = 0; k < h; k++) set(x, y + k, z, log, true);
    set(x, y - 1, z, B.dirt, true);
  }
  // Waystone shrines: one per 160x160 region, holding a lore tablet (the story is told across them).
  shrineAt(rx, rz) {
    const s = 160;
    const ox = rx === 0 && rz === 0 ? 18 : Math.floor(hash3(rx, 1, rz, this.seed) * (s - 40)) + 20;
    const oz = rx === 0 && rz === 0 ? 18 : Math.floor(hash3(rx, 2, rz, this.seed) * (s - 40)) + 20;
    const x = rx * s + ox, z = rz * s + oz;
    const col = this.column(x, z);
    if (col.ocean) return null;
    return { x, z, y: col.h, chapter: Math.abs((rx * 31 + rz * 17) | 0) };
  }
  shrines(d, cx, cz) {
    const ox = cx * CW, oz = cz * CW, s = 160;
    const rx0 = Math.floor((ox - 8) / s), rx1 = Math.floor((ox + CW + 8) / s);
    const rz0 = Math.floor((oz - 8) / s), rz1 = Math.floor((oz + CW + 8) / s);
    for (let rx = rx0; rx <= rx1; rx++) for (let rz = rz0; rz <= rz1; rz++) {
      const sh = this.shrineAt(rx, rz);
      if (!sh) continue;
      const set = (wx, wy, wz, b) => {
        const lx = wx - ox, lz = wz - oz;
        if (lx < 0 || lz < 0 || lx >= CW || lz >= CW || wy < 1 || wy >= CH) return;
        d[idx(lx, wy, lz)] = b;
      };
      const y = sh.y;
      for (let dz = -3; dz <= 3; dz++) for (let dx = -3; dx <= 3; dx++) {
        for (let k = y - 3; k <= y; k++) set(sh.x + dx, k, sh.z + dz, (Math.abs(dx) + Math.abs(dz)) % 3 === 0 ? B.mossy_cobblestone : B.stone_bricks);
        for (let k = y + 1; k <= y + 6; k++) set(sh.x + dx, k, sh.z + dz, 0);
        if (Math.abs(dx) === 3 && Math.abs(dz) === 3) {
          for (let k = y + 1; k <= y + 4; k++) set(sh.x + dx, k, sh.z + dz, B.stone_bricks);
          set(sh.x + dx, y + 5, sh.z + dz, B.glow_lamp);
        }
        if (Math.max(Math.abs(dx), Math.abs(dz)) <= 2 && (Math.abs(dx) === 2 || Math.abs(dz) === 2) && y + 5 < CH) set(sh.x + dx, y + 5, sh.z + dz, B.stone_slab);
      }
      set(sh.x, y + 1, sh.z, B.lore_tablet);
      set(sh.x + 1, y + 1, sh.z + 1, B.torch); set(sh.x - 1, y + 1, sh.z - 1, B.torch);
      if ((sh.chapter % 2) === 0) set(sh.x - 2, y + 1, sh.z + 2, B.chest);
    }
  }

  // ---------- ember realm ----------
  genEmber(cx, cz) {
    const d = new Uint16Array(CW * CW * CH);
    const [n0, n1, n2] = this.n;
    const ox = cx * CW, oz = cz * CW;
    for (let z = 0; z < CW; z++) for (let x = 0; x < CW; x++) {
      const wx = ox + x, wz = oz + z;
      const ash = n2.n2(wx / 40, wz / 40) > 0.35;
      for (let y = 0; y < CH; y++) {
        let b = 0;
        if (y === 0 || y === CH - 1 || (y < 3 || y > CH - 4) && hash3(wx, y, wz, this.seed) < 0.5) b = B.bedrock;
        else {
          const n = n0.fbm3(wx / 55, y / 36, wz / 55, 3) + n1.n3(wx / 18, y / 18, wz / 18) * 0.15;
          const bias = (y < 24 ? (24 - y) / 24 * 0.7 : 0) + (y > 96 ? (y - 96) / 31 * 0.9 : 0);
          if (n + bias > 0.12) b = B.cinderstone;
          else if (y <= 31) b = B.lava;
        }
        if (b === B.cinderstone) {
          const h = hash3(wx, y, wz, this.seed + 21);
          if (h < 0.012) b = B.ember_quartz_ore;
          else if (y < 40 && y > 26 && h < 0.06) b = B.magma_rock;
        }
        d[idx(x, y, z)] = b;
      }
      for (let y = 1; y < CH - 1; y++) {
        const i = idx(x, y, z);
        if (d[i] === B.cinderstone && d[i + 256] === 0 && ash) d[i] = B.ashsoil;
        if (d[i] === 0 && d[i + 256] === B.cinderstone && y > 60 && hash3(wx, y, wz, this.seed + 3) < 0.03) {
          for (let k = 0; k < 4 && d[idx(x, y - k, z)] === 0; k++) d[idx(x, y - k, z)] = B.sunshard;
        }
        if (d[i] === 0 && d[i - 256] === B.ashsoil && hash3(wx, y, wz, this.seed + 4) < 0.04) d[i] = B.brown_mushroom;
      }
    }
    // a bastion bridge every 128 blocks along x at y 58
    for (let z = 0; z < CW; z++) for (let x = 0; x < CW; x++) {
      const wx = ox + x, wz = oz + z;
      const mz = ((wz % 128) + 128) % 128;
      if (mz >= 2 && mz <= 6) {
        for (let y = 56; y <= 58; y++) d[idx(x, y, z)] = (mz === 2 || mz === 6) && y === 58 ? B.ember_bricks : y === 58 || y === 56 ? B.ember_bricks : d[idx(x, y, z)];
        for (let y = 59; y <= 63; y++) d[idx(x, y, z)] = (mz === 2 || mz === 6) && y === 59 ? B.ember_bricks : 0;
        if ((mz === 2 || mz === 6) && ((wx % 12) + 12) % 12 === 0) d[idx(x, 60, z)] = B.torch;
        if (mz === 4 && ((wx % 24) + 24) % 24 === 0) for (let y = 30; y < 56; y++) d[idx(x, y, z)] = B.ember_bricks;
      }
    }
    return d;
  }

  // ---------- void isles ----------
  genVoid(cx, cz) {
    const d = new Uint16Array(CW * CW * CH);
    const [n0, n1] = this.n;
    const ox = cx * CW, oz = cz * CW;
    const isles = [];
    for (let gx = Math.floor((ox - 40) / 96); gx <= Math.floor((ox + 56) / 96); gx++)
      for (let gz = Math.floor((oz - 40) / 96); gz <= Math.floor((oz + 56) / 96); gz++) {
        if (Math.abs(gx) <= 1 && Math.abs(gz) <= 1) continue;
        if (hash3(gx, 0, gz, this.seed + 7) < 0.35) continue;
        isles.push({ x: gx * 96 + 20 + hash3(gx, 1, gz, this.seed) * 56, z: gz * 96 + 20 + hash3(gx, 2, gz, this.seed) * 56,
          y: 40 + hash3(gx, 3, gz, this.seed) * 40, r: 10 + hash3(gx, 4, gz, this.seed) * 16 });
      }
    isles.push({ x: 0, z: 0, y: 64, r: 90, main: true });
    for (let z = 0; z < CW; z++) for (let x = 0; x < CW; x++) {
      const wx = ox + x, wz = oz + z;
      for (const is of isles) {
        const dist = Math.hypot(wx - is.x, wz - is.z) / is.r + n0.n2(wx / 30, wz / 30) * 0.18;
        if (dist >= 1) continue;
        const top = Math.round(is.y + n1.n2(wx / 25, wz / 25) * 3 * (1 - dist));
        const bot = Math.round(is.y - Math.sqrt(1 - dist) * is.r * 0.45 - 2);
        for (let y = Math.max(1, bot); y <= Math.min(CH - 2, top); y++) d[idx(x, y, z)] = B.palestone;
      }
      // obsidian pillars with void crystals around the main isle
      for (let p = 0; p < 8; p++) {
        const a = p / 8 * Math.PI * 2, px = Math.round(Math.cos(a) * 42), pz = Math.round(Math.sin(a) * 42);
        const rr = 2 + (p % 3 === 0 ? 1 : 0), ph = 80 + (p * 37 % 5) * 5;
        if ((wx - px) ** 2 + (wz - pz) ** 2 <= rr * rr) {
          for (let y = 60; y <= ph; y++) d[idx(x, y, z)] = B.obsidian;
          if (wx === px && wz === pz) d[idx(x, ph + 1, z)] = B.void_crystal;
        }
      }
    }
    return d;
  }

  generate(dim, cx, cz) {
    if (dim === 1) return this.genEmber(cx, cz);
    if (dim === 2) return this.genVoid(cx, cz);
    return this.genOverworld(cx, cz);
  }

  spawnPoint(dim) {
    if (dim === 2) return [0.5, 66, 60.5];
    if (dim === 1) return [0.5, 60, 4.5];
    const sh = this.shrineAt(0, 0);
    if (sh) return [sh.x + 0.5, sh.y + 1, sh.z + 4.5];
    return [0.5, this.column(0, 0).h + 1, 0.5];
  }
}
