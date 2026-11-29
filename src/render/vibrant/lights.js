// Vibrant path: the nearest light-emitting blocks (torches, lanterns, lava, glow lichen, fires ...) become traced
// point lights in the chunk shader (up to 8): each lights only what it can see through the voxel volume (a short
// DDA toward it per texel), so walls block it and corners cast pixel shadows. Found by a scan of the sections
// around the player (palette check first), refreshed every 20 frames and on block edits nearby.
import * as THREE from '../../../vendor/three.module.js';
import { BLOCKS } from '../../blocks.js';
import { lightColor } from '../../light.js';
import { flicker, flickerKind, flickerSeed } from '../../flicker.js';   // per-light noise flicker (never a sine)

export const MAX_LIGHTS = 32;   // every light block within ~24 blocks in practice (GI milestone 1)

export class PointLights {
  constructor(game) {
    this.game = game; this.n = 0; this.t = 0;
    this.pos = Array.from({ length: MAX_LIGHTS }, () => new THREE.Vector4());
    this.col = Array.from({ length: MAX_LIGHTS }, () => new THREE.Vector4());
    this.base = new Float32Array(MAX_LIGHTS * 3); this.kind = new Uint8Array(MAX_LIGHTS); this.seed = new Uint32Array(MAX_LIGHTS);
    this.emit = new Uint8Array(65536); this.refresh();
    game.world.blockListeners?.push(() => { this.t = 0; });
  }
  refresh() { this.emit.fill(0); for (const d of BLOCKS) if (d && d.light > 0) this.emit[d.id] = d.light; }
  // every frame: each light's colour = its base colour x its own flicker (flicker.js; the same signal the chunk
  // shader gives that block's flame, so the flame and its light pulse together)
  animate() {
    const t = this.game.world.uniforms.time.value, B = this.base;
    for (let k = 0; k < this.n; k++) { const f = flicker(this.kind[k], this.seed[k], t); this.col[k].set(B[k * 3] * f, B[k * 3 + 1] * f, B[k * 3 + 2] * f, 1); }
  }
  update() {
    if (this.t-- > 0) { this.animate(); return; }
    this.t = 20;
    const g = this.game, w = g.world, p = g.camera.position, E = this.emit, found = [];
    const pcx = Math.floor(p.x / 16), pcy = Math.floor(p.y / 16), pcz = Math.floor(p.z / 16);
    for (let dz = -2; dz <= 2; dz++) for (let dx = -2; dx <= 2; dx++) {
      const col = w.chunks?.get?.(w.key(pcx + dx, pcz + dz)); if (!col) continue;
      for (let dy = -1; dy <= 1; dy++) {
        const cy = pcy + dy, s = col.secs?.get(cy); if (!s) continue;
        if (s.d === null) { if (!E[s.id]) continue; }
        else if (s.pal) { let any = false; for (let i = 0; i < s.n; i++) if (E[s.pal[i]]) { any = true; break; } if (!any) continue; }
        for (let i = 0; i < 4096; i++) {
          const id = s.get(i), lv = E[id]; if (!lv) continue;
          const x = (pcx + dx) * 16 + (i & 15) + 0.5, y = cy * 16 + (i >> 8) + 0.5, z = (pcz + dz) * 16 + ((i >> 4) & 15) + 0.5;
          found.push([(x - p.x) ** 2 + (y - p.y) ** 2 + (z - p.z) ** 2, x, y, z, lv, id]);
        }
      }
    }
    found.sort((a, b) => a[0] - b[0]);
    this.n = Math.min(MAX_LIGHTS, found.length);
    for (let k = 0; k < this.n; k++) {
      const [, x, y, z, lv, id] = found[k], c = lightColor(BLOCKS[id]);
      // lightColor is perceptual (sRGB-like, light.js); the traced lights add linear radiance, so decode (2.2) here
      this.pos[k].set(x, y, z, lv); this.base[k * 3] = Math.pow(c[0], 2.2); this.base[k * 3 + 1] = Math.pow(c[1], 2.2); this.base[k * 3 + 2] = Math.pow(c[2], 2.2);
      this.kind[k] = flickerKind(BLOCKS[id]); this.seed[k] = flickerSeed(Math.floor(x), Math.floor(y), Math.floor(z));
    }
    this.animate();
    const u = w.uniforms; if (u.pLightN) u.pLightN.value = this.n;
  }
}
