// Town soundscape: towns and villages sound their size and what is going on, from their real state (the folk
// settlements and town economies in src/villagers: population, prosperity, building roles, fallen / rebuilding /
// thriving, raids) and the time of day. A crowd murmur scaled by population carries beyond the walls; up close
// the working buildings sound where they stand (smithy hammering, saws, mill wheels, looms, market chatter,
// the tavern at night, the bell at dawn, noon and dusk, dogs, hens, cattle, carts, the well chain, guards'
// steps at night). Raids turn it to panic and alarm; fallen towns go silent but for crows and creaking doors.
// All recorded CC0 samples (assets/sfx/town, see LICENSES.md). Distant towns collapse into one murmur bed each;
// at most a few beds and a couple of one-shots a second, inside the engine's node budget.
// townOf / townSources are pure (tested); TownScape renders them.
import { voiceOf, speak } from './voices.js';
import { BUS, BED_LIFT } from '../audio.js';
import { loudnessNorm } from './ambience.js';
const R = Math.random;
// building role -> activity
export const ROLE_ACTS = [
  [/smith|forge|foundry|armou?r/, 'smithy'], [/sawmill|carpent|lumber|woodyard|joiner|workshop|fletch/, 'saw'],
  [/windmill|watermill|\bmill\b|granary/, 'mill'], [/weav|loom|tailor|cloth/, 'loom'],
  [/market|stall|shop|store|trader|exchange|square|plaza|bazaar/, 'market'], [/tavern|\binn\b|brew|pub|alehouse/, 'tavern'],
  [/chapel|church|temple|shrine|cathedral|abbey/, 'church'], [/barn|stable|pasture|fold|pen|byre|farm|croft/, 'livestock'],
  [/coop|hen/, 'hens'], [/\bwell\b|fountain|cistern/, 'well'], [/gate|wall|tower|barracks|guard|keep/, 'guard'],
];
export function actOf(role) { for (const [re, a] of ROLE_ACTS) if (re.test(role || '')) return a; return null; }
const ctr = (b) => b ? [(b.x0 + b.x1) / 2, (b.y0 ?? b.y ?? 64) + 1.5, (b.z0 + b.z1) / 2] : null;

// a settlement (FOLK_STATE.settlements value) as the soundscape sees it
export function townOf(s) {
  const E = s?.vx?.econ, alive = (s?.folk || []).filter(v => v.alive).length;
  const state = E?.state || (s?.dormant ? 'fallen' : 'thriving');
  const pop = state === 'fallen' ? 0 : Math.max(alive, E?.pop || 0);
  const buildings = (E?.b || []).filter(b => b.box).map(b => ({ act: actOf(b.role), pos: (b.door ? [b.door[0], b.door[1] + 1, b.door[2]] : ctr(b.box)), ruined: !!b.ruined }));
  return { id: s.id, centre: s.bell || [0, 64, 0], r: s.r || 32, pop, prosperity: s.vx?.prosperity ?? E?.prosperity ?? 0.4, state, buildings, town: !!E };
}
// the hour of day from the game clock (tick 0 is 6 in the morning)
export const hourOf = (time) => ((time / 1000 + 6) % 24 + 24) % 24;

// what a town sounds like from where the listener stands:
//   beds  [{ key, sample, level, pos, lp }]       looping, positional
//   shots [{ key, sample, rate (per s), pos, vol, burst, maxD }]
// ctx: { x, y, z, hour, raid, crowd } - crowd: the people actually near the listener and what they do (audio/folk.js:
// { n, talk, eat, work, haul, x, y, z }), so the murmur sits where the people are and grows with them (Leif 2026-11-29:
// "the whole sprawling city around you ... a lot more ambience and city noises")
export function townSources(T, ctx) {
  const [cx, cy, cz] = T.centre, d = Math.hypot(ctx.x - cx, ctx.z - cz), h = ctx.hour;
  const near = d < T.r + 40, inside = d < T.r + 8;
  const day = h >= 6 && h < 19, evening = h >= 19 && h < 23, night = !day && !evening;
  const busy = day ? 1 : evening ? 0.45 : 0.12;
  const size = Math.min(1, Math.sqrt(T.pop) / 6), wealth = 0.6 + Math.min(1, T.prosperity) * 0.6;
  const beds = [], shots = [];
  const at = (act) => T.buildings.filter(b => b.act === act && !b.ruined);
  const centre = [cx, cy + 2, cz];
  // a fallen town: no voices, only crows over it and doors moving in the wind
  if (T.state === 'fallen' || T.pop === 0) {
    if (d < T.r + 80) {
      shots.push({ key: 'crow', sample: 'town_crow', rate: 0.07, pos: centre, vol: 0.16, maxD: 90, spread: T.r });
      const ruins = T.buildings.length ? T.buildings : [{ pos: centre }];
      if (near) shots.push({ key: 'creak', sample: 'creak', rate: 0.05, pos: ruins[(R() * ruins.length) | 0].pos, vol: 0.12, maxD: 40, spread: 2 });
    }
    return { beds, shots, eerie: d < T.r + 60 ? 1 : 0 };
  }
  // a raid: the crowd panics, the bell rings the alarm, the dogs go mad
  if (ctx.raid) {
    beds.push({ key: 'panic', sample: 'town_panic', level: 0.09 * (0.5 + size), pos: centre, lp: near ? 9000 : 1200 });
    const bell = at('church')[0];
    shots.push({ key: 'alarm', sample: bell ? 'town_churchbell' : 'bell', rate: 0.35, pos: bell?.pos || centre, vol: 0.3, maxD: 160 });
    shots.push({ key: 'dog', sample: 'town_dog', rate: 0.4, pos: centre, vol: 0.18, maxD: 70, spread: T.r });
    return { beds, shots, eerie: 0 };
  }
  // the murmur of the people: grows with population and wealth, carries beyond the walls, darker with distance; near
  // the listener it follows the real crowd: its level by how many are about, its place their middle
  const C = ctx.crowd && ctx.crowd.n ? ctx.crowd : null, cn = C ? C.n : 0;
  const crowdLv = Math.max(0.06 * size * wealth * busy * (T.state === 'rebuilding' ? 0.6 : 1), cn ? 0.016 + 0.013 * Math.sqrt(cn) : 0);
  // inside the town with fewer than three people about, the crowd recording (many voices) would sit on top of the one
  // villager you stand by and make it sound like a crowd (Leif 2026-11-30: "his voice sounds like many villagers
  // stacked together"): then it is the far murmur of the rest of the town only, low and dark
  const few = inside && cn < 3;
  beds.push({ key: 'crowd', sample: 'town_crowd', level: Math.min(0.12, few ? crowdLv * 0.25 : crowdLv), pos: C && cn >= 3 ? [C.x, C.y + 1.2, C.z] : centre, lp: few ? 1400 : inside ? 7000 : Math.max(500, 4000 - d * 25), maxD: T.r + 140 });
  if (!near) return { beds, shots, eerie: 0 };          // a distant town is its murmur alone
  // the people talking and trading where they stand: a babble bed at their middle, and the market's small sounds there
  if (C && C.talk >= 2) {
    const at = [C.x, C.y + 1.2, C.z];
    beds.push({ key: 'babble', sample: 'town_market', level: Math.min(0.06, 0.015 + 0.009 * C.talk), pos: at, lp: 5500, maxD: 40 });
    shots.push({ key: 'ropes', sample: 'creak', rate: 0.04, pos: at, vol: 0.07, maxD: 26, spread: 5, rateMul: 0.8 });
    shots.push({ key: 'barrels', sample: 'place_wood', rate: 0.03, pos: at, vol: 0.09, maxD: 26, spread: 6, rateMul: 0.7 });
  }
  if (C && C.haul >= 1 && day) shots.push({ key: 'wagon', sample: 'town_trot', rate: 0.03 * C.haul, pos: [C.x, C.y, C.z], vol: 0.1, maxD: 40, spread: 8 });
  if (C && C.work >= 2 && day) shots.push({ key: 'farhammer', sample: 'anvil', rate: 0.05, pos: [C.x + 6, C.y + 1, C.z - 4], vol: 0.07, maxD: 60, spread: 10, rateMul: 0.9 });
  const per = (act) => at(act);
  for (const b of per('market')) if (day) {
    beds.push({ key: 'market', sample: 'town_market', level: 0.035 * wealth, pos: b.pos, lp: 8000, maxD: 60 });
    // the stalls up close: coins, crates set down, a trader's wordless call, a hen in a crate
    shots.push({ key: 'coins', sample: 'coins', rate: 0.07 * wealth, pos: b.pos, vol: 0.1, maxD: 24, spread: 5 });
    shots.push({ key: 'crate', sample: 'place_wood', rate: 0.05, pos: b.pos, vol: 0.12, maxD: 26, spread: 5, rateMul: 0.85 });
    shots.push({ key: 'call', voice: R() < 0.5 ? 'haggler' : 'hearthfolk', kind: R() < 0.5 ? 'yes' : 'idle', rate: 0.06 * size, pos: b.pos, vol: 0.2, maxD: 40, spread: 6 });
    shots.push({ key: 'stallhen', sample: 'town_chicken', rate: 0.015, pos: b.pos, vol: 0.08, maxD: 24, spread: 4 });
  }
  for (const b of per('tavern')) if (!day) { shots.push({ key: 'mugs', sample: 'place_wood', rate: 0.12, pos: b.pos, vol: 0.08, maxD: 22, spread: 2, rateMul: 1.35 }); shots.push({ key: 'toast', sample: 'ui_glass', rate: 0.04, pos: b.pos, vol: 0.05, maxD: 18, spread: 2, rateMul: 0.7 }); shots.push({ key: 'laugh', voice: 'hearthfolk', kind: 'yes', rate: 0.05, pos: b.pos, vol: 0.14, maxD: 30, spread: 3 }); }
  for (const b of per('tavern')) beds.push({ key: 'tavern', sample: 'town_tavern', level: (evening ? 0.06 : night ? 0.035 : 0.008) * (0.5 + size), pos: b.pos, lp: 3500, maxD: 50 });
  per('mill').forEach((b, i) => { if (day) beds.push({ key: 'mill' + (i ? i : ''), sample: i % 2 ? 'town_waterwheel' : 'town_mill', level: 0.035, pos: b.pos, lp: 8000, maxD: 45 }); });
  for (const b of per('loom')) if (day) beds.push({ key: 'loom', sample: 'town_loom', level: 0.022, pos: b.pos, lp: 6000, maxD: 30 });
  if (day && T.pop >= 6) beds.push({ key: 'children', sample: 'town_children', level: 0.02 * size, pos: [cx + T.r * 0.3, cy + 1, cz - T.r * 0.2], lp: 7000, maxD: 55 });
  for (const b of per('smithy')) if (day) shots.push({ key: 'smithy', sample: 'town_smithy', rate: 0.22, burst: 3, gap: 0.55, pos: b.pos, vol: 0.2, maxD: 55 });
  for (const b of per('saw')) if (day) shots.push({ key: 'saw', sample: 'town_saw', rate: 0.1, pos: b.pos, vol: 0.14, maxD: 40 });
  for (const b of per('livestock')) { shots.push({ key: 'cow', sample: 'town_cow', rate: 0.03 * busy + 0.005, pos: b.pos, vol: 0.16, maxD: 50 }); shots.push({ key: 'pig', sample: 'town_pig', rate: 0.02 * busy, pos: b.pos, vol: 0.12, maxD: 35 }); shots.push({ key: 'horse', sample: 'town_horse', rate: 0.012 * busy, pos: b.pos, vol: 0.12, maxD: 40 }); }
  const farmy = per('livestock').length + per('hens').length;
  if (farmy || T.pop >= 4) shots.push({ key: 'hens', sample: 'town_chicken', rate: (day ? 0.08 : 0.01) * (farmy ? 1 : 0.5), pos: (per('hens')[0] || per('livestock')[0])?.pos || centre, vol: 0.12, maxD: 35, spread: farmy ? 3 : T.r * 0.6 });
  shots.push({ key: 'dog', sample: 'town_dog', rate: 0.012 + size * 0.02 * (night ? 1.4 : 1), pos: centre, vol: 0.13, maxD: 70, spread: T.r });
  if (day && T.pop >= 5) shots.push({ key: 'cart', sample: 'town_trot', rate: 0.02 * size * wealth, pos: (per('market')[0]?.pos) || centre, vol: 0.12, maxD: 45, spread: T.r * 0.5 });
  for (const b of per('well')) if (day) shots.push({ key: 'well', sample: 'town_well', rate: 0.02, pos: b.pos, vol: 0.12, maxD: 30 });
  for (const b of per('church')) shots.push({ key: 'bellstir', sample: 'bell', rate: 0.004, pos: b.pos, vol: 0.07, maxD: 60, rateMul: 1.1 });   // the bell stirs in the wind
  if (day && T.pop >= 3) shots.push({ key: 'carts', sample: 'town_trot', rate: 0.015 * size, pos: centre, vol: 0.1, maxD: 50, spread: T.r * 0.6 });
  if (night) for (const b of per('guard')) shots.push({ key: 'guard', sample: 'step_stone', rate: 0.25, burst: 4, gap: 0.55, pos: b.pos, vol: 0.12, maxD: 30, spread: 4 });
  if (h >= 4.6 && h < 6.2) shots.push({ key: 'rooster', sample: 'town_rooster', rate: 0.05, pos: (per('hens')[0] || per('livestock')[0])?.pos || centre, vol: 0.16, maxD: 80, spread: T.r * 0.4 });
  return { beds, shots, eerie: 0 };
}
// the church bell at dawn, noon and dusk: true when the clock just passed one of those hours
export function bellDue(prevHour, hour) { for (const b of [6, 12, 18]) if (prevHour < b && hour >= b && hour - prevHour < 2) return true; return false; }

// ---------------------------------------------------------------- rendering
const MAX_BEDS = 4, MAX_TOWNS = 2;
export class TownScape {
  constructor(A) { this.A = A; this.beds = new Map(); this.shots = []; this.prevHour = null; this.bursts = []; this.eerie = 0; this.towns = []; this.nearD = Infinity; }
  // every half second: pick the nearest towns, choose their sources, keep the strongest few beds
  update(game, settlements) {
    const A = this.A, p = game.player?.pos; if (!p || !A.ctx) return;
    const hour = hourOf(game.time ?? 6000);
    const list = Object.values(settlements || {}).filter(s => s?.bell).map(townOf)
      .map(T => ({ T, d: Math.hypot(p.x - T.centre[0], p.z - T.centre[2]) })).filter(o => o.d < o.T.r + 160).sort((a, b) => a.d - b.d).slice(0, MAX_TOWNS);
    const want = [], shots = []; let eerie = 0;
    for (const { T } of list) {
      const raid = !!game.raids?.active?.(T.id);
      const src = townSources(T, { x: p.x, y: p.y, z: p.z, hour, raid, crowd: A.folk?.crowd });
      for (const b of src.beds) want.push({ ...b, id: T.id + ':' + b.key, score: b.level * A.att({ x: b.pos[0], y: b.pos[1], z: b.pos[2] }, b.maxD || 60) });
      for (const s of src.shots) shots.push({ ...s, town: T });
      eerie = Math.max(eerie, src.eerie);
      if (this.prevHour !== null && bellDue(this.prevHour, hour) && !raid && T.state !== 'fallen') {
        const ch = T.buildings.find(b => b.act === 'church' && !b.ruined);
        if (ch || T.town) this.play({ sample: ch ? 'town_churchbell' : 'bell', pos: ch?.pos || T.centre, vol: 0.32, maxD: 200 });
      }
    }
    this.prevHour = hour; this.shots = shots; this.eerie = eerie;
    this.nearD = list.length ? Math.min(...list.map(o => o.d - o.T.r)) : Infinity;   // blocks past the nearest town's edge (ambience: the wild)
    // the strongest few beds play; one bed per key per town
    want.sort((a, b) => b.score - a.score);
    const keep = new Set();
    for (const b of want) {
      if (keep.size >= MAX_BEDS || b.score < 0.0015) break;
      keep.add(b.id); this.bed(b);
    }
    for (const [id, b] of this.beds) if (!keep.has(id)) this.fade(id, b);
  }
  bed(w) {
    const A = this.A, t = A.now(), pos = { x: w.pos[0], y: w.pos[1], z: w.pos[2] };
    let b = this.beds.get(w.id);
    if (!b) {
      if (!A.bank?.has(w.sample) || !A.bedAlloc(4)) return;
      const buf = A.bank.pick(w.sample), src = A.mk('src'), filt = A.mk('filter'), gain = A.mk('gain'), pan = A.mk('panner');
      src.buffer = buf; src.loop = true; src.playbackRate.value = 0.97 + R() * 0.06;
      filt.type = 'lowpass'; filt.frequency.value = w.lp || 6000; filt.Q.value = 0; gain.gain.value = 0.0001;
      A.setupPanner(pan); A.setPos(pan, pos);
      src.connect(filt); filt.connect(gain); gain.connect(pan); pan.connect(A.ambBus);
      src.start(t, R() * Math.max(0, (buf.duration || 2) - 0.5));
      b = { src, filt, gain, pan, dead: false, norm: loudnessNorm(buf) }; this.beds.set(w.id, b);
    }
    const g = w.level * A.att(pos, w.maxD || 60) * BUS.amb * BED_LIFT * (b.norm || 1) * (1 - 0.92 * (A.silence || 0));
    b.gain.gain.setTargetAtTime(Math.max(0.0001, g), t, 1.2);
    b.filt.frequency.setTargetAtTime(w.lp || 6000, t, 1);
    A.setPos(b.pan, pos, 0.5);
  }
  fade(id, b) {
    const A = this.A, t = A.now();
    b.gain.gain.setTargetAtTime(0.0001, t, 0.8);
    try { b.src.stop(t + 4); } catch {}
    this.beds.delete(id);
    A.later(t + 4, () => A.bedFree(4));
  }
  // every tick: the one-shots by their rates (at most two starts a tick), bursts spread over time
  tick(dt) {
    let n = 0;
    for (const s of this.shots) {
      if (n >= 2) break;
      if (R() >= s.rate * dt) continue;
      n++;
      const k = s.burst ? s.burst - 1 + ((R() * 2) | 0) : 1, base = this.A.now();
      const sp = s.spread || 0, pos = sp ? [s.pos[0] + (R() * 2 - 1) * sp, s.pos[1], s.pos[2] + (R() * 2 - 1) * sp] : s.pos;
      for (let i = 0; i < k; i++) {
        if (i === 0) this.play({ ...s, pos });
        else this.A.later(base + i * (s.gap || 0.5) * (0.85 + R() * 0.3), () => this.play({ ...s, pos }));
      }
    }
  }
  play(s) {
    const A = this.A;
    if (s.voice) { const vo = voiceOf(s.voice, {}); speak(A, vo, s.kind || 'idle', { pos: { x: s.pos[0], y: s.pos[1], z: s.pos[2] }, vol: s.vol ?? 0.15, pitch: 0.85 + R() * 0.35 }); return; }   // a call without words
    if (!A.bank?.has(s.sample)) return;
    const v = A.voice(0, { x: s.pos[0], y: s.pos[1], z: s.pos[2] }, s.maxD || 50, s.vol ?? 0.15, 'amb', { air: (s.maxD || 50) > 60 });
    if (!v) return;
    A.bank.layers(v, [[s.sample, s.rateMul || 1, 1]]); A.done(v);
  }
}
