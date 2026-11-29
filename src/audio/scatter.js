// Scatter: many small sounds that spawn at real places around the player, each with a position (3D) and each
// only as audible as the ray-traced path allows: gusts that sweep past with the wind's own gaps and lulls,
// leaf rustle at real leaf cells, drips from real drip points (a solid roof over air, water or floor below),
// water lapping, plinking and splashing at real water cells, rain on puddles, roofs and leaves. Outdoor sounds
// pass through portals.js (e.reach: 0 in a sealed room) and wind is cut by shelter. One call per tick: a few
// cheap spawns, each using the engine's voice budget (A.voice returns null when it is full).
import { BLOCKS } from '../blocks.js';
const R = Math.random, range = (a, b) => a + R() * (b - a);
const NAME = new Map();
const nameOf = (id) => { let n = NAME.get(id); if (n === undefined) { n = id > 0 ? (BLOCKS[id]?.name || '') : ''; NAME.set(id, n); } return n; };
const isWater = (id) => !!BLOCKS[id]?.liquid && /water/.test(nameOf(id));
const isLeaf = (id) => /leaves/.test(nameOf(id));
const airy = (id) => id <= 0 || (!BLOCKS[id]?.solid && !BLOCKS[id]?.liquid);
export class Scatter {
  constructor(amb) { this.amb = amb; this.t = {}; this.n = 0; }
  due(k, dt, a, b) { if ((this.t[k] = (this.t[k] ?? range(a, b)) - dt) > 0) return false; this.t[k] = range(a, b); return true; }
  // a random cell near the listener satisfying pred(world, x, y, z); tries `tries` cells
  find(w, e, r, tries, pred) {
    for (let i = 0; i < tries; i++) {
      const a = R() * 6.2832, d = 2 + R() * r, x = Math.floor(e.x + Math.cos(a) * d), z = Math.floor(e.z + Math.sin(a) * d), y = Math.floor(e.y + range(-3, 5));
      const hit = pred(w, x, y, z); if (hit) return hit;
    }
    return null;
  }
  voice(pos, maxD, vol) { const A = this.amb.A; const v = A.voice(0, pos, maxD, vol, 'amb'); if (v) this.n++; return v; }
  tick(game, dt, gust) {
    const amb = this.amb, A = amb.A, e = amb.env, w = game.world; if (!A.ctx || !w?.get || e.dim !== 0 || e.under) return;
    const reach = e.reach ?? 1, shelter = e.shelter || 0, bank = A.bank, rain = (e.rain || 0) * (e.snow ? 0 : 1);
    const surf = e.cave < 0.3;
    // ---- gusts: the wind's own strength decides how often; sweeps from upwind to downwind past the listener
    const wd = game.wind?.dir || [0.8, 0.6], wl = Math.hypot(wd[0], wd[1]) || 1, ux = wd[0] / wl, uz = wd[1] / wl;
    const ws = Math.min(1.5, game.grass?.u?.windStr?.value ?? game.wind?.strength ?? 0.6), windy = (gust || 0.6) * (1 - shelter * 0.75) * reach * Math.max(0, ws - 0.35) / 0.65;   // sweeps only when the weather's wind is up (Leif 2026-11-29)
    if (surf && windy > 0.1 && this.due('gust', dt, 1.5 / windy, 5 / windy) && bank?.has('whoosh')) {
      const lat = range(-14, 14), up = range(14, 26), len = range(10, 22);
      for (let k = 0; k < 3; k++) {          // three staggered voices moving downwind: a gust sweeping by
        const f = k / 2, pos = { x: e.x - ux * up + ux * len * f * 2 - uz * lat, y: e.y + range(1, 5), z: e.z - uz * up + uz * len * f * 2 + ux * lat };
        const v = this.voice(pos, 60, 0.1 * Math.min(1.4, windy)); if (!v) break;
        bank.layers(v, [['whoosh', range(0.45, 0.8), k === 1 ? 1 : 0.7, k * 0.35]], { lp: 900 + 2200 * reach * (1 - shelter * 0.6) });
        A.done(v);
      }
    }
    // ---- leaves rustling at real leaf cells, by the wind reaching them
    if (surf && windy > 0.12 && this.due('leaf', dt, 0.5, 2.2) && bank?.has('step_leaves')) {
      const p = this.find(w, e, 14, 8, (ww, x, y, z) => isLeaf(ww.get(x, y, z)) && !isLeaf(ww.get(x, y + 1, z)) ? { x: x + 0.5, y: y + 0.5, z: z + 0.5 } : null);
      if (p) { const v = this.voice(p, 28, 0.05 * windy); if (v) { bank.layers(v, [['step_leaves', range(0.5, 0.8), 1], ['step_leaves', range(0.6, 0.9), 0.6, 0.12]], { lp: 3500 * (0.5 + reach * 0.5) }); A.done(v); } }
    }
    // ---- drips at real drip points: a solid ceiling over open air with water, floor or a puddle below
    if ((e.cave > 0.1 || !e.exposed || rain > 0.2) && this.due('drip', dt, 0.6, 2.6)) {
      const p = this.find(w, e, 9, 14, (ww, x, y, z) => airy(ww.get(x, y, z)) && !airy(ww.get(x, y + 1, z)) && !isLeaf(ww.get(x, y + 1, z)) ? { x: x + 0.5, y: y + 0.2, z: z + 0.5, y0: y } : null);
      if (p) {
        let fy = p.y0 - 1, below = 0; while (fy > p.y0 - 12 && airy(w.get(Math.floor(p.x), fy, Math.floor(p.z)))) fy--;
        below = isWater(w.get(Math.floor(p.x), fy, Math.floor(p.z))) ? 1 : 0;
        const fall = p.y0 - fy, v = this.voice({ x: p.x, y: fy + 1, z: p.z }, 22, 0.1);
        if (v) {
          const t = v.t + Math.sqrt(2 * Math.max(1, fall) / 9.8) * 0.6, f = (below ? 900 : 1500) * range(0.8, 1.4);
          A.osc(v, t, { f: f * 1.5, to: f * 0.7, dur: below ? 0.16 : 0.07, w: 'sine', g: 0.35 });
          A.noise(v, t, { type: 'bandpass', f: f * 2, q: 3, dur: 0.03, buf: 'pink', g: 0.12 });
          A.done(v);
        }
      }
    }
    // ---- water: lapping, plinks and splashes at real water cells around you
    const wc = amb.src ? (amb.src[1]?.w || 0) : 0;
    void wc;
    if (surf && this.due('water', dt, 0.35, 1.4) && bank?.has('water_splash')) {
      const p = this.find(w, e, 20, 12, (ww, x, y, z) => isWater(ww.get(x, y, z)) && airy(ww.get(x, y + 1, z)) ? { x: x + 0.5, y: y + 1, z: z + 0.5 } : null);
      if (p) {
        const pick = R(), small = pick < 0.6;
        const v = this.voice(p, 36, small ? 0.06 : 0.1); if (v) {
          if (small) bank.layers(v, [['water_splash', range(1.5, 2.4), 0.6]], { lp: 5000 });
          else if (bank.has('water_step') && pick < 0.85) bank.layers(v, [['water_step', range(0.7, 1.1), 0.8]], { lp: 2800 });
          else bank.layers(v, [['water_splash', range(0.8, 1.1), 0.9]], { lp: 3500 });
          A.done(v);
        }
      }
    }
    // ---- rain: drops on puddles and water, on the roof overhead and on leaves; only what reaches you
    if (rain > 0.1 && (reach > 0.04 || (e.roof ?? 99) < 6) && bank) {
      const k = rain * dt;
      if (R() < 4 * k * reach && bank.has('water_splash')) {         // puddle and pond plinks all around
        const a = R() * 6.2832, d = range(2, 14), v = this.voice({ x: e.x + Math.cos(a) * d, y: e.y, z: e.z + Math.sin(a) * d }, 24, 0.035);
        if (v) { bank.layers(v, [['water_splash', range(2.2, 3.4), 0.5]], { lp: 6500 }); A.done(v); }
      }
      if (R() < 3 * k && (e.roof ?? 99) < 6 && reach < 0.6 && bank.has('step_gravel')) {    // drumming on the roof right above
        const v = this.voice({ x: e.x + range(-2, 2), y: e.y + 2.8, z: e.z + range(-2, 2) }, 12, 0.05);
        if (v) { bank.layers(v, [['step_gravel', range(2.4, 3.4), 0.4]], { lp: 3500 }); A.done(v); }
      }
      if (R() < 2.5 * k && (amb.src?.[8]?.w > 0.1 || /forest|jungle|taiga/.test(e.biome || '')) && bank.has('step_leaves')) {
        const a = R() * 6.2832, d = range(2, 10), v = this.voice({ x: e.x + Math.cos(a) * d, y: e.y + range(2, 6), z: e.z + Math.sin(a) * d }, 20, 0.04);
        if (v) { bank.layers(v, [['step_leaves', range(1.6, 2.4), 0.45]], { lp: 5000 * (0.4 + reach * 0.6) }); A.done(v); }
      }
    }
  }
}
