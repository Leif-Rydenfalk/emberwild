// Block emitters: the blocks around you sound where they are (Leif: "all blocks ... should contribute").
// - A section cache: nearby 16^3 sections are scanned 512 cells a tick and keep their emitting blocks; a block
//   change drops its section's list (refreshed by the next scan).
// - A voice manager: every emitter in reach is tracked; the loudest few loops play, a couple of dozen more fire
//   their one-shots, the rest stay virtual (fading in when they win).
// - Propagation per emitter: distance, air (high-cut), occlusion by a ray through the voxels (muffled behind
//   walls, less through glass, doors and leaves), its own reverb send from a probe at its place (a fire in a cave
//   sounds cavey from the entrance) and, in big halls and caverns, a slap-back echo timed by the measured distance.
// Pure parts (emitterOf, occlusion, echoDelay, pickVoices) are tested.
import { BLOCKS } from '../blocks.js';
import { probe } from './acoustics.js';

// block -> emitter kind (first match)
const RULES = [
  [/^(fire|soul_fire)|^(soul_)?campfire$|^stove_lit$/, 'fire'], [/^(kiln|blast_kiln|smoke_oven)_lit$/, 'furnace'],
  [/^lava/, 'lava'], [/torch$|lantern$|_lit$|^candle_\d_lit/, 'lamp'],
  [/^(arcane_table|altar_stone|athanor|hunger_altar)$/, 'enchant'], [/^beacon$/, 'beacon'], [/^chime_block$/, 'chime'],
  [/crystal_cluster|cave_crystal|budding_crystal|crystal_bud/, 'crystal'], [/^(lumen_block|lumen_pillar|glow_lamp|sunshard|glowmoss_block|glowcap|glow_lichen|pale_glowcap)$/, 'magic'],
  [/^(hush_\w+|vault_seal|soul_anchor|blighted_soil|ash_skull|bone_archer_skull|bone_pile|ancient_bone_block)$/, 'evil'],
  [/^hive$/, 'hive'], [/^(brewing_stand|cauldron)$/, 'brew'], [/^composter/, 'compost'], [/^grindstone$/, 'grind'], [/^loom$/, 'loom'],
  // the city's furniture (Leif 2026-11-29: "ropes and books and paper and all kinds of things from the blocks"):
  // lecterns and bookshelves rustle, barrels, chests and crates creak, ropes and wheels creak, bells stir, banners flap
  [/^(lectern|bookshelf|chiseled_bookshelf|book_stack|quill_book|written_book|cartography_table)/, 'paper'],
  [/^(hearth_bell|dusk_bell)$/, 'bell'], [/^(barrel|chest|old_chest|basket|provision_crate|pantry_shelf|trapped_chest|\w+_travel_chest)$/, 'crate'],
  [/^rope$|wagon_wheel|broken_wheel|_cart$/, 'rope'], [/banner/, 'cloth'], [/^(cooking_pot|wooden_pot)$/, 'brew'], [/^smithing_table$|^anvil$|_anvil$/, 'anvilrest'],
  [/leaves$/, 'leaves'], [/^(tall_grass|wood_fern|reeds|bamboo)$/, 'grass'],
];
const kindCache = new Map();
export function emitterOf(id) {
  if (id <= 0) return null;
  let k = kindCache.get(id);
  if (k === undefined) { const n = BLOCKS[id]?.name || ''; k = null; for (const [re, kind] of RULES) if (re.test(n)) { k = kind; break; } kindCache.set(id, k); }
  return k;
}
// what each kind sounds like: loop (a bed while it is among the loudest) and/or one-shots
//   loop: { sample | cat, level, lp, rate }   shot: { sample | cat | voice | synth, rate (per s), vol, lp, rateMul }
export const EMIT = {
  fire:    { loop: { cat: 'amb_6', level: 0.05, lp: 7000 }, shot: { synth: 'crackle', rate: 0.4, vol: 0.12 } },
  furnace: { loop: { cat: 'amb_6', level: 0.04, lp: 1100, rate: 0.6 }, shot: { synth: 'crackle', rate: 0.15, vol: 0.08 } },
  lava:    { loop: { sample: 'bed_lava', level: 0.05, lp: 2500 }, shot: { cat: 'potion_brew', rate: 0.08, vol: 0.12, rateMul: 0.5, lp: 1500 } },
  lamp:    { shot: { synth: 'fizz', rate: 0.006, vol: 0.03 } },
  enchant: { shot: { cat: 'portal_hum', rate: 0.06, vol: 0.1, lp: 2200 } },
  beacon:  { shot: { cat: 'heav_beacon', rate: 0.04, vol: 0.1, lp: 3000 } },
  chime:   { shot: { cat: 'heav_chimes', rate: 0.03, vol: 0.08, lp: 2600 } },
  crystal: { shot: { sample: 'crystal', rate: 0.015, vol: 0.06, rateMul: 1.0, lp: 4500 } },
  magic:   { shot: { synth: 'arcana', rate: 0.02, vol: 0.05, aura: 'magic' } },   // glow blocks offer their place to the magic soundscape (audio/arcana.js: rare, gated); no more celesta every 2 s (Leif)
  evil:    { shot: { synth: 'whisper', rate: 0.02, vol: 0.08, aura: 'evil' } },
  hive:    { shot: { voice: 'bee', rate: 0.25, vol: 0.1 } },
  brew:    { shot: { cat: 'potion_brew', rate: 0.15, vol: 0.08 } },
  compost: { shot: { sample: 'step_leaves', rate: 0.03, vol: 0.06, rateMul: 0.7 } },
  grind:   { shot: { sample: 'step_gravel', rate: 0.02, vol: 0.06, rateMul: 0.5 } },
  loom:    { shot: { sample: 'dig_wood', rate: 0.02, vol: 0.06, rateMul: 1.3, burst: 3 } },
  leaves:  { shot: { sample: 'step_leaves', rate: 0.05, vol: 0.06, gust: true, lp: 6000 } },
  grass:   { shot: { sample: 'step_grass', rate: 0.04, vol: 0.05, gust: true, lp: 5000, rateMul: 1.2 } },
  paper:   { shot: { sample: 'paper', rate: 0.03, vol: 0.07, rateMul: 1.0 } },
  bell:    { shot: { sample: 'bell', rate: 0.004, vol: 0.07, lp: 3200, gust: true, rateMul: 1.15 } },
  crate:   { shot: { sample: 'creak', rate: 0.012, vol: 0.06, rateMul: 1.25, lp: 3500 } },
  rope:    { shot: { sample: 'creak', rate: 0.03, vol: 0.06, rateMul: 0.8, lp: 2500, gust: true } },
  cloth:   { shot: { sample: 'cloth', rate: 0.04, vol: 0.06, gust: true, rateMul: 0.9 } },
  anvilrest: { shot: { sample: 'metal_gear', rate: 0.006, vol: 0.05, rateMul: 0.7, lp: 4000 } },
};
const PER_SECTION = { leaves: 2, grass: 2, paper: 3, crate: 3, cloth: 2 };      // dense kinds: a few voices per section is enough
export const LIMITS = { LOOPS: 5, SHOTS: 24, STARTS: 3, REACH: 40 };

// how much a path through the voxels hides a sound: solid opaque blocks count 1, glass, doors and leaves less
export function occlusion(world, ax, ay, az, bx, by, bz) {
  const dx = bx - ax, dy = by - ay, dz = bz - az, d = Math.hypot(dx, dy, dz), n = Math.ceil(d / 0.5);
  let occ = 0, last = null;
  for (let i = 1; i < n - 1; i++) {
    const t = i / n, x = Math.floor(ax + dx * t), y = Math.floor(ay + dy * t), z = Math.floor(az + dz * t), k = x + ',' + y + ',' + z;
    if (k === last) continue; last = k;
    const id = world.get(x, y, z); if (id <= 0) continue;
    const b = BLOCKS[id]; if (!b?.solid) continue;
    occ += b.opaque ? 1 : 0.3;
    if (occ >= 4) break;
  }
  return occ;
}
export const occluded = (occ) => ({ gain: Math.max(0.08, Math.pow(0.55, occ)), lp: 16000 / (1 + occ * 2.5) });
// a slap-back from the far walls: there and back at the speed of sound (blocks are metres)
export function echoDelay(free, enclosure) { return free > 10 && enclosure > 0.6 ? Math.min(0.35, (2 * free) / 343) : 0; }
// the voice manager: loudest loops play, the next ones fire one-shots, the rest are virtual
// (performance round 5: the same picks as filter + stable sort + slice, by insertion into the short top lists, with no
// copy of the whole list; a forest's emitters made it the audio tick's biggest allocation)
function topInsert(top, e, k) {
  const s = e.score; let i = top.length;
  if (i >= k && !(s > top[k - 1].score)) return;      // ties keep the earlier one (a stable sort)
  while (i > 0 && s > top[i - 1].score) i--;
  top.splice(i, 0, e); if (top.length > k) top.length = k;
}
export function pickVoices(list, L = LIMITS) {
  const loops = [], shots = [];
  for (let i = 0; i < list.length; i++) { const e = list[i], sp = EMIT[e.kind]; if (sp?.loop) topInsert(loops, e, L.LOOPS); if (sp?.shot) topInsert(shots, e, L.SHOTS); }
  let both = 0; for (const e of loops) if (shots.includes(e)) both++;
  return { loops, shots, virtual: list.length - (loops.length + shots.length - both) };
}

// ---------------------------------------------------------------- in the game
const SEC = 16, NO_META = Object.freeze({});
export class Emitters {
  constructor(A) { this.A = A; this.secs = new Map(); this.scan = null; this.beds = new Map(); this.meta = new Map(); this.occK = 0; this.n = 0; this.virtual = 0; }
  invalidate(x, y, z) { this.secs.delete(`${Math.floor(x / SEC)},${Math.floor(y / SEC)},${Math.floor(z / SEC)}`); }
  // one section scanned a little at a time; the nearest unscanned section next
  scanStep(w, px, py, pz) {
    if (!this.scan) {
      const cx = Math.floor(px / SEC), cy = Math.floor(py / SEC), cz = Math.floor(pz / SEC); let best = null, bd = 1e9;
      for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (let dz = -1; dz <= 1; dz++) {
        const k = `${cx + dx},${cy + dy},${cz + dz}`; if (this.secs.has(k)) continue; const d = dx * dx + dy * dy + dz * dz; if (d < bd) { bd = d; best = [cx + dx, cy + dy, cz + dz, k]; }
      }
      if (!best) return;
      this.scan = { s: best, i: 0, list: [], count: {} };
    }
    const sc = this.scan, [sx, sy, sz, key] = sc.s;
    for (let n = 0; n < 512 && sc.i < 4096; n++, sc.i++) {
      const x = sx * SEC + (sc.i & 15), z = sz * SEC + ((sc.i >> 4) & 15), y = sy * SEC + (sc.i >> 8), id = w.get(x, y, z);
      if (id <= 0) continue;
      const kind = emitterOf(id); if (!kind) continue;
      if (PER_SECTION[kind] && (sc.count[kind] = (sc.count[kind] || 0) + 1) > PER_SECTION[kind] && Math.random() > 0.02) continue;
      if (sc.list.length < 48) sc.list.push({ x: x + 0.5, y: y + 0.5, z: z + 0.5, kind, key: x + ',' + y + ',' + z });
    }
    if (sc.i >= 4096) { this.secs.set(key, sc.list); this.scan = null; if (this.secs.size > 64) this.secs.delete(this.secs.keys().next().value); }
  }
  tick(game, dt = 0.05) {
    const A = this.A, p = game.player, w = game.world; if (!p?.pos || !w?.get || !A.ctx) return;
    const L = A.L;
    this.scanStep(w, p.pos.x, p.pos.y, p.pos.z);
    // everything in reach, scored by loudness, distance and what is in the way
    const all = this.all || (this.all = []); all.length = 0;   // one array kept (round 5: no list, hypot or {} per emitter per tick)
    for (const list of this.secs.values()) for (const e of list) { const dx = e.x - L.x, dy = e.y - L.y, dz = e.z - L.z, d = Math.sqrt(dx * dx + dy * dy + dz * dz); if (d < LIMITS.REACH) { e.d = d; all.push(e); } }   // no copies (no garbage each tick)
    this.n = all.length;
    // occlusion and the emitter's own room, a few per tick (amortised)
    const nt = this.nTick = (this.nTick | 0) + 1;   // own counter: this system runs on a stride, so a shared probeT can alias with it (never true -> every emitter dry)
    let probes = nt % 2 === 0 ? 1 : 0;   // the room probe (24 rays) is the costly part: one every 4 ticks at most (was every tick: audio.emitters 2.9 ms on Leif's M1; an emitter's room is kept once probed)
    for (let k = 0; k < 3 && all.length; k++) {
      const e = all[this.occK++ % all.length]; let m = this.meta.get(e.key); if (!m) { m = {}; this.meta.set(e.key, m); }
      try { m.occ = occlusion(w, L.x, L.y, L.z, e.x, e.y, e.z); if (m.wet === undefined && probes-- > 0) { const pr = probe(w, e.x, e.y + 0.5, e.z); m.wet = Math.min(0.5, pr.enclosure * (1 - pr.open) * (1 - pr.absorb) * 0.6); } } catch {}
      if (this.meta.size > 400) this.meta.delete(this.meta.keys().next().value);
    }
    for (const e of all) { const m = this.meta.get(e.key) || NO_META, sp = EMIT[e.kind], base = (sp.loop?.level || sp.shot?.vol || 0.05); e.occ = m.occ || 0; e.wet = m.wet || 0; e.score = base * A.att(e, LIMITS.REACH, e.d) * Math.max(0.08, Math.pow(0.55, e.occ)); }   // (= occluded(occ).gain)
    const pick = pickVoices(all); this.virtual = pick.virtual;
    if (nt % 3 === 0) this.loops(pick.loops);
    this.shots(game, pick.shots, dt);
  }
  // the loudest loops as positional beds (source, filter, gain, panner, own reverb send): fade in when they win
  loops(win) {
    const A = this.A, t = A.now(), keep = new Set();
    for (const e of win) {
      const sp = EMIT[e.kind].loop; keep.add(e.key);
      let b = this.beds.get(e.key);
      if (!b) {
        let buf = sp.cat ? A.catalogBuffer?.(sp.cat) : null; if (!buf && sp.sample && A.bank?.has(sp.sample)) buf = A.bank.pick(sp.sample); if (!buf) continue;
        const mb = A.mixer?.ready ? A.mixer.bed(buf, { bus: 'amb', pos: e, rate: (sp.rate || 1) * (0.96 + Math.random() * 0.08), lp: sp.lp || 8000, gain: 0.0001, offset: Math.random() * Math.max(0, (buf.duration || 2) - 0.5) }) : null;
        if (mb) { b = { src: mb.src, f: mb.filt, g: mb.gain, wg: mb.wg, pan: mb.pan, norm: A.loudnessNorm ? A.loudnessNorm(buf) : 1, mix: true }; this.beds.set(e.key, b); }   // a WASM mixer voice (audio/mixer.js): no nodes
      }
      if (!b) {
        let buf = sp.cat ? A.catalogBuffer?.(sp.cat) : null; if (!buf && sp.sample && A.bank?.has(sp.sample)) buf = A.bank.pick(sp.sample); if (!buf) continue;
        A.prune(t); if (A.total() + 5 > 56) continue;
        A.bedN += 5;
        const src = A.mk('src'), f = A.mk('filter'), g = A.mk('gain'), pan = A.mk('panner'), wg = A.mk('gain');
        src.buffer = buf; src.loop = true; src.playbackRate.value = (sp.rate || 1) * (0.96 + Math.random() * 0.08);
        f.type = 'lowpass'; f.frequency.value = sp.lp || 8000; f.Q.value = 0; g.gain.value = 0.0001; wg.gain.value = 0;
        A.setupPanner(pan); A.setPos(pan, e); src.connect(f); f.connect(g); g.connect(pan); pan.connect(A.ambBus);
        g.connect(wg); if (A.gA) { wg.connect(A.gA); wg.connect(A.gB); }
        src.start(t, Math.random() * Math.max(0, (buf.duration || 2) - 0.5));
        b = { src, f, g, wg, pan, norm: A.loudnessNorm ? A.loudnessNorm(buf) : 1 }; this.beds.set(e.key, b);
      }
      const o = occluded(e.occ), lv = sp.level * A.att(e, LIMITS.REACH, e.d) * o.gain * (A.BUS?.amb ?? 1) * (A.BED_LIFT ?? 1) * b.norm * (1 - 0.9 * (A.silence || 0));
      b.g.gain.setTargetAtTime(Math.max(0.0001, lv), t, 0.6);
      b.f.frequency.setTargetAtTime(Math.min(sp.lp || 8000, o.lp / (1 + e.d / 30)), t, 0.4);
      b.wg.gain.setTargetAtTime(e.wet * 0.8, t, 0.6);
    }
    for (const [k, b] of this.beds) if (!keep.has(k)) { b.g.gain.setTargetAtTime(0.0001, t, 0.5); try { b.src.stop(t + 2.5); } catch {} this.beds.delete(k); if (!b.mix) A.later(t + 2.6, () => { A.bedN = Math.max(0, A.bedN - 5); }); }
  }
  // one-shots by their rates (gusts for leaves and grass, the field's strength for magic and evil)
  shots(game, list, dt) {
    const A = this.A, fx = game.ambientFx?.env || {}, gust = A.ambience?.gust ?? 1; let started = 0;
    for (const e of list) {
      if (started >= LIMITS.STARTS) break;
      const sp = EMIT[e.kind].shot; let rate = sp.rate;
      if (sp.gust) rate *= Math.max(0, gust - 0.6) * 1.5;
      if (sp.aura) rate *= 0.3 + (fx[sp.aura] || 0) * 2;
      if (Math.random() >= rate * dt) continue;
      started++;
      this.fire(game, e, sp);
    }
  }
  fire(game, e, sp) {
    const A = this.A, o = occluded(e.occ), ac = A.acoustic || {}, delay = echoDelay(ac.free || 0, ac.enclosure || 0);
    const vol = sp.vol * o.gain * (1 - 0.8 * (A.silence || 0)), lp = Math.min(sp.lp || 16000, o.lp);
    if (sp.synth === 'crackle') return A.ambience?.crackle([Math.floor(e.x), Math.floor(e.y), Math.floor(e.z)], vol / 0.12);
    if (sp.synth === 'whisper') return A.ambience?.whisper([e.x, e.y, e.z]);
    if (sp.synth === 'fizz') return A.sfx('fizz', { pos: e });
    if (sp.synth === 'arcana') return A.arcanaScape?.offer(e);
    if (sp.voice) return A.speakAt?.(sp.voice, e, vol);
    let buf = null;
    if (sp.cat) buf = A.catalogBuffer?.(sp.cat);
    if (!buf && sp.sample && A.bank?.has(sp.sample)) buf = A.bank.pick(sp.sample);
    if (!buf) return;
    const v = A.voice(0, e, LIMITS.REACH, vol, 'amb', { wet: e.wet, trace: false }); if (!v) return;   // its occlusion is already in vol and lp (not traced twice)
    const n = sp.burst || 1, r = (sp.rateMul || 1) * (0.95 + Math.random() * 0.1);
    for (let k = 0; k < n; k++) A.sample(v, v.t + k * 0.32, buf, { rate: r, g: k ? 0.7 : 1, lp });
    if (delay) A.sample(v, v.t + delay, buf, { rate: r, g: 0.3 * (ac.enclosure || 0), lp: Math.min(lp, 2500) });   // the slap-back
    A.done(v);
  }
}
