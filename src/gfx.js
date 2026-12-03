// Graphics-only mode (Leif 2026-12-03: "make it easy to load only the graphics of the game without all the other stuff
// so that taking screenshots and iterating on graphics and new versions takes very quickly").
//   index.html?gfx            the renderer and the world only: terrain, LOD, foliage, sky, light, water, clouds, post
//   ?gfx&seed=7&cam=castle    a seed (default 7) and a camera preset (GFX_CAMS below) or cam=x,y,z,yaw,pitch[,time]
// Off in this mode: audio, saves (nothing is written), the title and HUD, pointer lock, mobs and drops (no entity
// ticks), villagers, empires, realm and every other tick system, random ticks (growth, fire), the player's physics.
// The world streams around the camera as in play. Driven by tools/gfxshot.mjs (a GPU Chrome on debian) through
//   window.ewgfx.pose({ cam } | { x, y?, z, above?, yaw, pitch, time })   move the camera (y omitted: above the ground)
//   window.ewgfx.ready({ near, maxMs })   resolves when every column within `near` columns of the camera is meshed
//   window.ewgfx.shot({ w, h })          a PNG data URL of the canvas after a fresh render
//   window.ewgfx.timings()               boot marks, ms to playable, fps, frame p50/p95, GPU ms by pass, triangles
export const GFX_ON = typeof location !== 'undefined' && /[?&]gfx(=|&|$)/.test(location.search);

// camera presets (seed 7, as tools/scenes.json): [x, z, height above the ground, yaw, pitch, time of day]
export const GFX_CAMS = {
  spawn:  [0, 0, 18, 0.6, -0.18, 6000],
  castle: [400, -300, 40, 0.6, -0.15, 6000],
  forest: [1531, 23, 14, 0.5, -0.1, 5000],   // the forest of scenes.json forest-close (biome 5); -260,180 was 9 blocks under the sea
  vista:  [0, 0, 90, 0.4, -0.12, 11500],
  night:  [0, 0, 30, 1.2, -0.05, 18500],
  far:    [600, 600, 160, 3.9, -0.25, 7000],
};

const q = () => new URLSearchParams(typeof location !== 'undefined' ? location.search : '');
export const gfxSeed = () => q().get('seed') || '7';

// parse "castle" or "x,y,z,yaw,pitch[,time]" (y may be "_": 20 above the ground, or "+N": N above it)
export function parseCam(s) {
  if (!s) return { cam: 'spawn' };
  if (GFX_CAMS[s]) return { cam: s };
  const a = s.split(',');
  if (a.length < 5) return { cam: 'spawn' };
  return { x: +a[0], y: a[1] === '_' || a[1][0] === '+' ? undefined : +a[1], above: a[1][0] === '+' ? +a[1] : undefined, z: +a[2], yaw: +a[3], pitch: +a[4], time: a[5] != null ? +a[5] : undefined };
}

export function installGfx(game) {
  const t0 = performance.now(), marks = {};
  const groundAt = (x, z) => {
    let h = NaN, s = null; try { s = game.gen.lodSample(game.world.dim | 0, Math.floor(x), Math.floor(z)); h = s.h; } catch {}
    if (!(h > 0)) { const t = game.world.top?.(Math.floor(x), Math.floor(z)); h = t > 0 ? t : 64; }
    return Math.max(h, s?.water > 0 ? s.water : 0);   // over the sea or a lake: above the water surface, never underwater
  };
  const api = {
    marks,
    pose(o = {}) {
      const c = o.cam ? GFX_CAMS[o.cam] : null;
      const x = c ? c[0] : +o.x || 0, z = c ? c[1] : +o.z || 0;
      const y = c ? groundAt(x, z) + c[2] : o.y != null && Number.isFinite(+o.y) ? +o.y : groundAt(x, z) + (o.above ?? 20);
      const p = game.player; p.flying = true;
      p.pos.set(x, y, z); p.vel?.set?.(0, 0, 0);
      if (p.prev?.copy) p.prev.copy(p.pos);
      p.yaw = c ? c[3] : +o.yaw || 0; p.pitch = c ? c[4] : +o.pitch || 0;
      const time = c ? c[5] : o.time;
      if (time != null) game.time = +time;
      if (game.sky?.weather) Object.assign(game.sky.weather, { rain: 0, thunder: 0, flash: 0 });
      game.world.update?.(x, z);
      return { x, y, z };
    },
    async ready({ near = 4, maxMs = 20000 } = {}) {
      const s0 = performance.now(); let n = 0;
      while (n < 2 && performance.now() - s0 < maxMs) {
        await new Promise(r => setTimeout(r, 50));
        const w = game.world, p = game.player.pos, cx = Math.floor(p.x) >> 4, cz = Math.floor(p.z) >> 4;
        let ok = !!w.chunks;
        for (let dx = -near; ok && dx <= near; dx++) for (let dz = -near; ok && dz <= near; dz++) if (dx * dx + dz * dz <= near * near && !w.chunks.has(w.key(cx + dx, cz + dz))) ok = false;
        n = ok ? n + 1 : 0;
      }
      return Math.round(performance.now() - s0);
    },
    shot() { game.render?.(0.016, 1); return game.renderer.domElement.toDataURL('image/png'); },
    timings() {
      const pf = game.perf || {}, last = pf.last || {};
      return { marks, boot: api.boot, sinceLoad: Math.round(performance.now()), fps: Math.round(pf.fps || last.fps || 0), p50: last.p50, p95: last.p95,
        gpuP50: last.gpuP50, gpuBy: last.gpuBy, tris: last.tris ?? game.renderer?.info?.render?.triangles, calls: last.calls ?? game.renderer?.info?.render?.calls,
        cpu: last.cpu, gen: (() => { try { const g = game.world.genStats?.(); return g && { cache: g.cache, split: g.split, gens: g.gens }; } catch { return null; } })(), workers: game.world.workers?.length, startup: { frozen: Math.round(game.tickBy?.['main.frozen'] || 0), warmup: Math.round(game.tickBy?.['main.warmup'] || 0), programs: game.renderer?.info?.programs?.length }, w: game.renderer?.domElement?.width, h: game.renderer?.domElement?.height, farTrees: { forest: game.lod?.forest?.stats || null, sprites: game.lod?.trees?.stats || null, wk: game.lod?.wdiag || null, err: game.lod?.lastErr || null } };
    },
    mark(k) { marks[k] = Math.round(performance.now() - t0); },
  };
  document.body.classList.add('gfx');
  window.ewgfx = api;
  return api;
}
