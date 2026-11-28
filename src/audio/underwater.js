// The underwater soundscape (Leif 2026-11-28: "underwater sound effects and bubbles and sounds like in Subnautica,
// very detailed, and actual samples you find, with our own effects in our own synths"). The samples are the
// hydrophone recordings in assets/sfx/under, made ours by tools/uwsamples.mjs (filters, granular stretch, pitch
// layers, the Rust Long Hall); here they are placed:
//  - layered by depth and place: shallow sunlit water (bright fizz, the surface lapping heard from below, fish
//    clicks), open ocean (the vast low drone, distant calls, pressure), deep dark water (sub rumble, metallic
//    groans, eerie tonal swells: the horror layer's fear rises with it), caves under water (close drips into
//    pools), kelp and seagrass (rustle at the weed), lava and vents (bubbling hiss at the lava)
//  - bubbles in detail, all positioned: breath bubbles in bursts as the air runs low, movement bubbles when you
//    swim fast, bubble trails from mobs in the water, pops at the surface above you
//  - the body: a muffled heartbeat when deep or short of air, the stroke under water, the breath out on surfacing
// Beds go through the ambience beds (budgeted, lifted); one-shots through the voice budget. Pure parts
// (waterPlace, bubbleRate) are tested.
import { BLOCKS } from '../blocks.js';
import { CAT } from './ambience.js';

const R = Math.random, range = (a, b) => a + R() * (b - a);
const clamp = (x, a = 0, b = 1) => x < a ? a : x > b ? b : x;
const NAME = new Map();
const nameOf = (id) => { let n = NAME.get(id); if (n === undefined) { n = id > 0 ? (BLOCKS[id]?.name || '') : ''; NAME.set(id, n); } return n; };
const isWater = (id) => id > 0 && !!BLOCKS[id]?.liquid && /water/.test(nameOf(id));
const isWeed = (id) => /kelp|seagrass|sea_grass|coral|anemone/.test(nameOf(id));
// the place under water from a few numbers: depth below the surface (blocks), sky light 0..15, coast 0..1, cave 0..1, dark
export function waterPlace({ depth = 0, light = 15, coast = 0, cave = 0, dark = false, exposed = true }) {
  if (cave > 0.3 || (!exposed && depth > 2)) return 'cave';
  if (depth > 10 || (dark && depth > 4) || light < 3) return 'deep';
  if (coast > 0.4 && depth > 3) return 'ocean';
  return 'shallow';
}
// breath bubbles per second from the air left (0..300) and the swim speed
export function bubbleRate(air, speed = 0) {
  const low = air < 120 ? (120 - air) / 120 : 0;
  return low * 1.4 + (speed > 0.25 ? Math.min(2, speed * 3) : 0);
}
// the beds by place and depth (each a loop in assets/sfx/under), levels 0..1 before the bed's scale
export function bedMix(place, depthK, fear = 0) {
  const m = { shallow: 0, ocean: 0, deep: 0, cave: 0 };
  if (place === 'shallow') { m.shallow = 1 - depthK * 0.5; m.ocean = depthK * 0.5; }
  else if (place === 'ocean') { m.ocean = 1; m.shallow = 0.3 * (1 - depthK); m.deep = depthK * 0.6; }
  else if (place === 'deep') { m.deep = 0.7 + 0.3 * fear; m.ocean = 0.4; }
  else { m.cave = 1; m.deep = 0.3 + depthK * 0.4; }
  return m;
}
export class UnderwaterScape {
  constructor(amb) { this.amb = amb; this.t = { call: range(20, 50), click: range(5, 15), creak: range(25, 70), swell: range(30, 90), sand: range(15, 45), drip: range(2, 6), pop: 1, trail: 0.5 }; this.was = false; this.beat = 0; this.breath = 0; this.move = 0; this.place = 'shallow'; this.depth = 0; this.n = 0; this.weed = null; this.weedMiss = 0; this.lava = null; this.surfaceY = null; }
  due(k, dt, a, b) { if ((this.t[k] -= dt) > 0) return false; this.t[k] = range(a, b); return true; }
  // the surface above the head (the first non-water block), the depth, the weed and lava near
  sense(game, e) {
    const w = game.world, x = Math.floor(e.x), z = Math.floor(e.z), hy = Math.floor(e.y + 1.6);
    let y = hy; while (y < hy + 24 && isWater(w.get(x, y, z))) y++;
    this.surfaceY = y; this.depth = Math.max(0, y - (e.y + 1.6));
    let light = 15; try { if (w.skyLightAt) light = w.skyLightAt(x, hy, z) * (game.daylight ?? 1); } catch {}
    this.place = waterPlace({ depth: this.depth, light, coast: e.coast || 0, cave: e.cave || 0, dark: !!e.dark, exposed: !!e.exposed || this.depth < 20 && y < hy + 24 });
    // weed and lava: a dozen random cells around every sense (half a second; the ambience's own scan carries lava)
    let weed = null; for (let i = 0; i < 12 && !weed; i++) { const cx = x + ((R() * 12) | 0) - 6, cy = hy + ((R() * 8) | 0) - 5, cz = z + ((R() * 12) | 0) - 6; if (isWeed(w.get(cx, cy, cz))) weed = { x: cx + 0.5, y: cy + 0.5, z: cz + 0.5 }; }
    if (weed) { this.weed = weed; this.weedMiss = 0; } else if (++this.weedMiss > 6) this.weed = null;      // remembered for ~3 s of misses
    const lv = this.amb.src?.[CAT.LAVA]; this.lava = lv && lv.w > 0.02 ? { x: lv.x, y: lv.y, z: lv.z } : null;
    e.waterDepth = this.depth; e.waterPlace = this.place;
  }
  // the beds (every bed pass while under water; zeroed when not)
  beds(game, e) {
    const amb = this.amb, A = amb.A, under = !!e.under;
    const keep = new Set();
    if (under) {
      this.sense(game, e);
      const depthK = clamp(this.depth / 14), fear = A.horror?.fear || 0, m = bedMix(this.place, depthK, fear);
      const bed = (k, sample, lv, o = {}) => { if (lv > 0.002) { amb.bed('uw:' + k, lv, { sample, ...o }); keep.add('uw:' + k); } };
      bed('shallow', 'uw_shallow', 0.05 * m.shallow, { f: 9000 });
      bed('ocean', 'uw_ocean', 0.05 * m.ocean, { f: 2500 });
      bed('deep', 'uw_deep', 0.06 * m.deep, { f: 900 });
      bed('cave', 'uw_cave', 0.05 * m.cave, { f: 6000 });
      const flow = amb.src?.[CAT.FLOW]?.w || 0; bed('current', 'uw_current', 0.045 * clamp(flow * 3 + (e.river || 0) * 0.5), { f: 3000 });
      if (this.weed) bed('kelp', 'uw_kelp', 0.04, { pos: this.weed, f: 5000 });
      if (this.lava) bed('vent', 'uw_vent', 0.06, { pos: this.lava, f: 3500 });
    }
    for (const k in amb.beds) if (k.startsWith('uw:') && !keep.has(k)) amb.bed(k, 0, {});
  }
  // every tick: bubbles, the body, the one-shots
  tick(game, dt) {
    const amb = this.amb, A = amb.A, e = amb.env, p = game.player; if (!A.ctx || !p?.pos) return;
    const under = !!e.under, bank = A.bank;
    if (!under) {
      if (this.was) { this.was = false; this.surfacing(game); }
      return;
    }
    if (!this.was) { this.was = true; this.dove = A.now(); }
    if (this.surfaceY == null) this.sense(game, e);
    const depthK = clamp(this.depth / 14), v = p.vel || { x: 0, y: 0, z: 0 }, speed = Math.hypot(v.x, v.y, v.z);
    // ---- bubbles: the breath (bursts as the air runs low), the movement, the mobs' trails, the pops at the surface
    const air = p.air ?? 300, rate = bubbleRate(air, speed);
    this.breath += rate * dt;
    if (this.breath >= 1) { this.breath = 0; const low = air < 60; this.bubbles({ x: e.x + range(-0.3, 0.3), y: e.y + 1.9, z: e.z + range(-0.3, 0.3) }, low ? 'burst' : 'small', low ? 0.3 : 0.16 + 0.1 * (1 - air / 300)); }
    if (this.due('trail', dt, 0.6, 1.6)) {
      const w = game.world; let n = 0;
      for (const m of game.entities?.list || []) {
        if (n >= 2 || m.dead || !m.pos) continue; const d = Math.hypot(m.pos.x - e.x, m.pos.y - e.y, m.pos.z - e.z); if (d > 14 || d < 1) continue;
        if (!isWater(w.get(Math.floor(m.pos.x), Math.floor(m.pos.y + 0.4), Math.floor(m.pos.z)))) continue;
        this.bubbles({ x: m.pos.x, y: m.pos.y + (m.h || 1) * 0.8, z: m.pos.z }, 'small', 0.1); n++;
      }
    }
    if (this.surfaceY != null && this.depth < 7 && this.due('pop', dt, 0.8, 2.6) && bank?.has('uw_pop')) {
      const a = R() * 6.2832, d = range(1, 5), pos = { x: e.x + Math.cos(a) * d, y: this.surfaceY + 0.05, z: e.z + Math.sin(a) * d };
      const vv = A.voice(0, pos, 12, 0.12, 'amb'); if (vv) { bank.layers(vv, [['uw_pop', range(0.85, 1.25), 1]], { lp: 5000 }); A.done(vv); this.n++; }
    }
    // ---- the body: the heart when deep or short of air (the horror's heartbeat, muffled by the water)
    if (depthK > 0.5 || air < 100) { this.beat -= dt; if (this.beat <= 0) { this.beat = 1.1 - 0.4 * Math.max(depthK, 1 - air / 100); A.horror?.heartbeat(0.1 + 0.15 * Math.max(depthK, 1 - air / 100)); } }
    // ---- the place's one-shots (far and positional; the voice budget decides)
    const place = this.place;
    if ((place === 'ocean' || place === 'deep') && this.due('call', dt, 25, 70)) this.far('uw_call', 60, 140, 0.16, place === 'deep' ? 1500 : 2600);
    if ((place === 'shallow' || place === 'ocean') && this.due('click', dt, 6, 20)) this.far('uw_click', 6, 24, 0.1, 7000);
    if ((place === 'deep' || place === 'cave') && this.due('creak', dt, 30, 90)) this.far('uw_creak', 20, 60, 0.14, 1600);
    if (place === 'deep' && this.due('swell', dt, 40, 120)) { this.far('uw_swell', 30, 90, 0.16, 800); A.horror?.tell?.(game, 'swell', p.pos); }
    if (place !== 'cave' && this.due('sand', dt, 15, 45) && this.nearFloor(game, e)) this.far('uw_sand', 2, 7, 0.08, 1500, -1.5);
    if (place === 'cave' && this.due('drip', dt, 2, 7) && this.surfaceY != null && bank?.has('uw_cave')) {
      const a = R() * 6.2832, d = range(2, 8), pos = { x: e.x + Math.cos(a) * d, y: this.surfaceY + 0.1, z: e.z + Math.sin(a) * d };
      const vv = A.voice(0, pos, 16, 0.1, 'amb'); if (vv) { bank.layers(vv, [['uw_pop', range(0.6, 0.9), 1]], { lp: 3000 }); A.done(vv); this.n++; }
    }
  }
  nearFloor(game, e) { const w = game.world; for (let k = 1; k <= 3; k++) { const id = w.get(Math.floor(e.x), Math.floor(e.y) - k, Math.floor(e.z)); if (id > 0 && !BLOCKS[id]?.liquid) return true; } return false; }
  far(sample, d0, d1, vol, lp, up = 0) {
    const A = this.amb.A, bank = A.bank; if (!bank?.has(sample)) return;
    const e = this.amb.env, a = R() * 6.2832, d = range(d0, d1), pos = { x: e.x + Math.cos(a) * d, y: e.y + up + range(-3, 3), z: e.z + Math.sin(a) * d };
    const v = A.voice(0, pos, d1 + 20, vol, 'amb', { air: d > 12 }); if (!v) return;
    bank.layers(v, [[sample, range(0.92, 1.08), 1]], { lp }); A.done(v); this.n++;
  }
  bubbles(pos, kind, vol) {
    const A = this.amb.A, bank = A.bank, v = A.voice(1, pos, 14, vol, 'amb'); if (!v) return;
    if (bank?.has(kind === 'burst' ? 'uw_bubble_burst' : 'uw_bubble')) bank.layers(v, [[kind === 'burst' ? 'uw_bubble_burst' : 'uw_bubble', range(0.85, 1.2), 1]], { lp: 6000 });
    else { const n = kind === 'burst' ? 5 : 2; for (let k = 0; k < n; k++) { const f = range(350, 900); A.osc(v, v.t + k * range(0.05, 0.12), { f, to: f * 1.9, dur: 0.05, w: 'sine', g: 0.35, env: 'perc' }); } }   // the synth until the recordings load
    A.done(v); this.n++;
  }
  // back in the air: the breath out, water running off (sfx.js 'surface' is the water builder's event; this adds the recorded breath)
  surfacing(game) {
    const A = this.amb.A, bank = A.bank, held = A.now() - (this.dove || 0);
    if (held < 1.5 || !bank?.has('uw_breath')) return;
    const v = A.voice(2, null, 0, Math.min(0.5, 0.25 + held * 0.01), 'player'); if (!v) return;
    bank.layers(v, [['uw_breath', range(0.95, 1.05), 1]], { lp: 7000 }); A.done(v); this.n++;
  }
}
