// A sparse voxel world over a terrain view, for tests, renders and offline tools (not used by the game).
import { BY_NAME as B } from '../blocks.js';

export class VoxelSink {
  constructor(T, o = {}) { this.T = T; this.m = new Map(); this.surface = o.surface ?? B.grass; this.terrain = o.terrain !== false; }
  key(x, y, z) { return (x + 4096) * 16777216 + (z + 4096) * 2048 + (y + 1024); }
  base(x, y, z) {
    if (!this.terrain) return 0;
    const g = this.T.ground(x, z);
    if (y > g) { const w = this.T.water(x, z); return w >= y ? B.water : 0; }
    return y === g ? this.surface : y > g - 4 ? B.dirt : B.stone;
  }
  get(x, y, z) { const v = this.m.get(this.key(x, y, z)); return v === undefined ? this.base(x, y, z) : v; }
  set(x, y, z, b) { this.m.set(this.key(x, y, z), b); }
  // structure-only view: authored voxels (non-air) relative to an origin
  authored() { const out = []; for (const [k, v] of this.m) if (v !== 0) { const y = (k % 2048) - 1024, z = Math.floor(k / 2048) % 8192 - 4096, x = Math.floor(k / 16777216) - 4096; out.push([x, y, z, v]); } return out; }
}
