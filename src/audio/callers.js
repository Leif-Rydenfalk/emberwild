// Callers (Leif 2026-11-29: "certain structures should call to you, with a heavenly harmony"). Rare sacred and magical
// places sing: ancient shrines and temples, the magical architecture (sky castles, floating rings, the gothic gate,
// obelisks, portals, the crag stair), relic sites, places of light, and (added by the kingdom through the registry)
// the beacon sites of the endgame. No marker, no text: the sound itself is the guide.
//   - each place has its own chord loop, seeded by the site (audio/choir.js: mode, root, progression, vowels), so a
//     place is known by ear; a soft choir over a root pedal with a high shimmer, synthesized here, no samples
//   - heard from REACH blocks as a faint whisper from the right direction; through terrain it is darker and quieter
//     (a ray sampled through the loaded blocks: rock and hills low-pass it); clearer and richer as you come near;
//     it opens up fully when you arrive (a bloom of BLOOM_S s), then settles to a faint VISITED_MUL for good
//     (remembered per world in game.meta.callersVisited)
//   - only the MAX_VOICES (2) nearest callers sing at once; on the ambience bus, so it sits under the foreground
//     (the bed duck), ducks hard under combat, hostiles near, a boss or fear (dangerOf), and runs through the tape and
//     the master mix like every bed; music dips a little while a place is singing close by
// Registry for other systems (the kingdom's beacons): import { callers } from './audio/callers.js';
//   callers.add({ id: 'beacon:3', x, y, z, kind: 'beacon', family: 'beacon', r: 10 }); callers.remove('beacon:3')
// Dev: /caller [far|near|here|next|list] (cheats) jumps near the nearest caller; __emberwildAudio.callerSys in the console.
// Pure parts (callerLevel, pickCallers, rayOcclusion, dangerOf, siteCaller, the registry) tested in test/callers.test.mjs.
import { chordSpec, renderChoirSteps, seedOf } from './choir.js';
import { blockCost } from './propagation.js';
import { asyncRenders, requestRender } from './render.js';
import { sites } from '../sitescan.js';
import { BUS, BED_LIFT } from '../audio.js';
import { loudnessNorm } from './ambience.js';

// structure kinds that call, their harmony family and how high above the site's ground the sound sits
export const CALLER_KINDS = {
  // ancient shrines and temples
  tomb: { family: 'sacred', lift: 6 }, jungle_shrine: { family: 'sacred', lift: 6 }, sanctum: { family: 'sacred', lift: 4 },
  hollow_god_shrine: { family: 'relic', lift: 8 }, lone_belfry: { family: 'sacred', lift: 16 }, pilgrim_graves: { family: 'sacred', lift: 4 },
  // places of light
  candle_ossuary: { family: 'light', lift: 4 },
  // relic sites
  god_bones: { family: 'relic', lift: 10 }, fallen_colossus: { family: 'relic', lift: 10 },
  // the dark relic sites call too (claimable, parity/claims.js), in the relic family's dark minor
  black_spire: { family: 'relic', lift: 30 }, thorn_crown: { family: 'relic', lift: 6 },
  // magical architecture
  sky_castle: { family: 'arcane', lift: 56 }, levitating_rings: { family: 'arcane', lift: 10 }, arcane_obelisk: { family: 'arcane', lift: 10 },
  arcane_portal: { family: 'arcane', lift: 6 }, gothic_gate: { family: 'arcane', lift: 14 }, crag_stair: { family: 'arcane', lift: 24 },
  // the endgame (the kingdom registers its own sites; this is the fallback family for the kind)
  beacon: { family: 'beacon', lift: 8 },
};
export const REACH = 520;           // blocks: the farthest whisper
export const MAX_VOICES = 2;
export const VISITED_MUL = 0.32;    // a place you have been to keeps calling, faintly (-10 dB)
export const CLAIMED_MUL = 0.5;     // a relic you have claimed (game.meta.relicsClaimed): half again quieter than visited
export const BLOOM_S = 45;          // seconds the full harmony opens on arrival
export const LEVEL = 0.075;         // bed level at full (town beds are 0.02-0.12)
export const APPROACH = 0.7;        // the most a caller gives before you arrive (the bloom opens it to 1)
export const ARRIVE_S = 3;          // seconds inside before the place counts as visited

// ---------------------------------------------------------------- the registry
const REG = new Map();
export function normCaller(c) {
  if (!c || !Number.isFinite(+c.x) || !Number.isFinite(+c.z)) return null;
  const kind = String(c.kind || 'beacon'), K = CALLER_KINDS[kind] || {};
  const id = String(c.id ?? (kind + ':' + Math.round(c.x) + ',' + Math.round(c.z)));
  return {
    id, kind, x: +c.x, z: +c.z, y: Number.isFinite(+c.y) ? +c.y : null, lift: c.lift ?? K.lift ?? 6, family: c.family || K.family || 'sacred',
    seed: c.seed ?? seedOf(id), r: Math.max(4, +c.r || 12), reach: Math.max(40, +c.reach || REACH), dim: c.dim | 0, reg: !!c.reg,
  };
}
export const callers = {
  add(c) { const n = normCaller({ ...c, reg: true }); if (!n) return null; REG.set(n.id, n); return n.id; },
  remove(id) { return REG.delete(String(id)); },
  get(id) { return REG.get(String(id)) || null; },
  list(dim) { const a = [...REG.values()]; return dim === undefined ? a : a.filter(c => c.dim === (dim | 0)); },
  clear() { REG.clear(); },
  kinds: CALLER_KINDS,
};
// a structure site (gen.st.near) as a caller, or null when the kind does not call
export function siteCaller(s) {
  const kind = String(s?.kind || s?.type || '');
  if (!CALLER_KINDS[kind]) return null;
  return normCaller({ id: kind + ':' + Math.round(s.x) + ',' + Math.round(s.z), kind, x: s.x, z: s.z, y: s.y, r: s.r || 12, dim: 0 });
}

// ---------------------------------------------------------------- the curves
const sstep = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
// what a caller sounds like from distance d (blocks, horizontal) through occ (0..4, solid blocks along the line / 3):
// gain 0..1 (on top of LEVEL), lp Hz. visited: settles to VISITED_MUL; bloom 0..1: the arrival opening up fully
export function callerLevel({ d, r = 12, occ = 0, visited = false, claimed = false, bloom = 0, reach = REACH }) {
  if (!(d < reach)) return { gain: 0, lp: 400 };
  const p = 1 - Math.max(0, d - r) / Math.max(1, reach - r);      // 1 at the place's edge, 0 at the reach
  let gain = APPROACH * sstep(0, 0.12, p) * (0.06 + 0.94 * Math.pow(p, 2.5));   // the last step (to 1) is the arrival's
  let lp = 700 + 11000 * p * p;
  const o = Math.max(0, Math.min(4, occ));
  gain *= Math.max(0.3, Math.pow(0.55, o)); lp = Math.max(350, lp / (1 + o * 1.2));
  if (visited) { gain *= VISITED_MUL; lp *= 0.75; }
  if (claimed) gain *= visited ? CLAIMED_MUL : VISITED_MUL * CLAIMED_MUL;
  const b = Math.max(0, Math.min(1, bloom));
  if (b > 0) { gain = gain + (1 - gain) * b; lp = lp + (16000 - lp) * b; }
  return { gain: Math.min(1, gain), lp: Math.min(16000, lp) };
}
// how much room danger leaves the choir (1 = none): combat, hostiles near, a boss, fear
export function dangerOf({ combat = false, hostiles = 0, boss = false, fear = 0 } = {}) {
  let k = 1;
  if (combat) k *= 0.12;
  if (hostiles > 0) k *= Math.max(0.3, 1 - 0.25 * hostiles);
  if (boss) k *= 0.15;
  k *= 1 - 0.75 * Math.max(0, Math.min(1, fear));
  return k;
}
// the solid blocks along the line from a to b, sampled every step (fine near, coarse far), in units of 3 blocks, capped
export function rayOcclusion(world, ax, ay, az, bx, by, bz, cap = 4) {
  if (!world?.get) return 0;
  const dx = bx - ax, dy = by - ay, dz = bz - az, d = Math.hypot(dx, dy, dz);
  if (d < 1) return 0;
  const step = d < 48 ? 0.5 : d < 160 ? 2 : 4, n = Math.min(260, Math.ceil(d / step)), st = d / n;
  let solid = 0;
  for (let i = 1; i < n; i++) {
    const t = i / n, id = world.get(Math.floor(ax + dx * t), Math.floor(ay + dy * t), Math.floor(az + dz * t));
    if (id > 0) { solid += blockCost(id) * st; if (solid >= cap * 3) return cap; }
  }
  return Math.min(cap, solid / 3);
}
// the callers that sing: the max nearest within reach (by what you would hear, visited ones count less), the ones
// already singing kept unless another is clearly nearer (no flapping between two at the same distance)
export function pickCallers(list, x, z, { current = [], visited = null, max = MAX_VOICES } = {}) {
  const cur = new Set(current), out = [];
  for (const c of list || []) {
    const d = Math.hypot(c.x - x, c.z - z); if (!(d < c.reach)) continue;
    let s = callerLevel({ d, r: c.r, reach: c.reach, visited: !!visited?.has(c.id) }).gain;
    if (cur.has(c.id)) s *= 1.4;
    if (s > 0.001) out.push({ c, d, s });
  }
  return out.sort((a, b) => b.s - a.s).slice(0, max);
}

// ---------------------------------------------------------------- the engine part
const SCAN_S = 8, NODES = 4, CACHE = 3, CALL_FILTER = { kinds: Object.keys(CALLER_KINDS) }; let CALL_N = 0;
export class Callers {
  constructor(A) {
    this.A = A; this.key = 'callers:' + (++CALL_N); this.known = new Map(); this.scan = null; this.scanAt = -99; this.voices = new Map(); this.bufs = new Map(); this.job = null;
    this.visited = null; this.inside = new Map(); this.bloom = new Map(); this.presence = 0; this.danger = 1; this.t = 0; this.jumpI = 0; this.last = [];
  }
  all(dim = 0) { const a = [...this.known.values()]; for (const c of callers.list(dim)) a.push(c); return a; }
  loadVisited(game) { if (!this.visited) this.visited = new Set(Array.isArray(game.meta?.callersVisited) ? game.meta.callersVisited : []); }
  markVisited(game, id) {
    if (this.visited.has(id)) return; this.visited.add(id);
    if (game.meta) { game.meta.callersVisited = [...this.visited].slice(-500); game.saveDirty = true; }
  }
  isSinging(x, z, r = 200) { for (const v of this.voices.values()) if (Math.hypot(v.c.x - x, v.c.z - z) < r) return true; return false; }
  // every audio tick (50 ms): the scan a tile at a time, the render job, the voices every half second
  tick(game) {
    const A = this.A, p = game.player?.pos; if (!p || !A.ctx) return;
    const dim = game.world?.dim | 0, t = A.now();
    this.loadVisited(game);
    // the box round you, read off the main thread (src/sitescan.js; performance owner 2026-11-29: four 580-block tiles of
    // gen.st.near planned every structure cell in them, hundreds of ms of a frame on Leif's M1 when you travel)
    if (dim === 0 && !sites.busy(this.key) && t - this.scanAt > SCAN_S) {
      this.scanAt = t; const R = REACH + 60;
      sites.scan(game, this.key, 0, p.x - R, p.z - R, p.x + R, p.z + R, CALL_FILTER, (list) => {
        if (!list) return; const got = new Map(); for (const s of list) { const c = siteCaller(s); if (c) got.set(c.id, c); } this.known = got;
      });
    }
    const BG = game.budget; let tq = BG ? performance.now() : 0;
    // (round 7) the parts into ctx.budget (audio.callers.*): a 191-200 ms audio.callers tick on Leif's M1 had no breakdown
    const lap = this.lap = BG ? (k) => { const t = performance.now(); BG.rec('audio.callers.' + k, t - tq, true); tq = t; } : () => {};
    lap('scan');
    sites.step(); lap('sites');
    if (this.job && typeof game.idle !== 'function') this.stepJob(2);   // no idle queue (tests, reels): a little each tick
    if (++this.t % 10 === 0) this.update(game, dim);
  }
  update(game, dim) {
    const A = this.A, p = game.player.pos, L = A.L, now = A.now(), lap = this.lap || (() => {});
    const list = this.all(dim).filter(c => c.dim === dim);
    // arrival: a few seconds inside the place opens it up, and it is visited from then on
    for (const c of list) {
      const d = Math.hypot(c.x - p.x, c.z - p.z), inside = d < c.r + 4;
      if (inside) {
        const s = (this.inside.get(c.id) || 0) + 0.5; this.inside.set(c.id, s);
        if (s >= ARRIVE_S && !this.visited.has(c.id)) { this.markVisited(game, c.id); this.bloom.set(c.id, now); }
      } else this.inside.delete(c.id);
    }
    lap('arrive');
    const pick = pickCallers(list, p.x, p.z, { current: [...this.voices.keys()], visited: this.visited });
    lap('pick');
    this.last = pick.map(o => ({ id: o.c.id, kind: o.c.kind, d: Math.round(o.d) }));
    // danger: combat (a hit taken or dealt in the last 3 s), hostiles within 14, a boss within 48, fear
    let hostiles = 0, boss = false;
    for (const m of game.entities?.list || []) {
      if (m.dead || !m.pos || !m.def) continue;
      const dd = Math.hypot(m.pos.x - p.x, m.pos.y - p.y, m.pos.z - p.z);
      if (m.def.boss && dd < 48) boss = true; else if (m.def.hostile && dd < 14) hostiles++;
    }
    const danger = dangerOf({ combat: (A.duckUntil || 0) > now, hostiles, boss, fear: A.horror?.fear || 0 });
    const falling = danger < this.danger * 0.9; this.danger = danger; lap('danger');
    const want = new Set(); let presence = 0;
    for (const { c, d } of pick) {
      const buf = this.buffer(game, c); lap('buffer'); if (!buf) continue;
      want.add(c.id);
      const sy = (c.y ?? L.y - 2) + c.lift;
      const occ = rayOcclusion(game.world, L.x, L.y, L.z, c.x + 0.5, sy, c.z + 0.5); lap('occ');
      const b0 = this.bloom.get(c.id), bl = b0 === undefined ? 0 : d > c.r + 16 ? 0 : 1 - sstep(BLOOM_S - 15, BLOOM_S, now - b0);
      const visited = this.visited.has(c.id) && bl < 1;
      const cl = Array.isArray(game.meta?.relicsClaimed) && bl < 1 && game.meta.relicsClaimed.includes(c.id);
      const lv = callerLevel({ d, r: c.r, reach: c.reach, occ, visited, claimed: cl, bloom: bl });
      // where it sings from: the place itself, and once you are inside it from all round and above
      const k = sstep(c.r + 30, c.r + 4, d), pos = { x: c.x + 0.5 + (L.x - c.x) * k, y: sy + (L.y + 5 - sy) * k, z: c.z + 0.5 + (L.z - c.z) * k };
      const had = this.voices.has(c.id); this.sing(c, buf, lv, pos, danger, falling); lap(had ? 'sing' : 'start');
      presence = Math.max(presence, lv.gain * danger);
    }
    for (const [id, v] of this.voices) if (!want.has(id)) this.fade(id, v);
    this.presence = presence;
    // the music steps aside a little while a place sings close by (never during a blast's own dip)
    // (written only when the dip changes, so the music's own fades - music.js stop, the blast's slam - keep theirs)
    const dip = Math.round((1 - 0.5 * sstep(0.2, 0.8, presence)) * 20) / 20;
    if (A.musicFade && dip !== (this.dip ?? 1) && !(now < (A.slamEnd || 0))) { this.dip = dip; A.musicFade.gain.setTargetAtTime(dip, now, 2); }
  }
  sing(c, buf, lv, pos, danger, falling) {
    const A = this.A, t = A.now();
    let v = this.voices.get(c.id);
    if (!v) {
      if (!A.bedAlloc(NODES)) return;
      const src = A.mk('src'), filt = A.mk('filter'), gain = A.mk('gain'), pan = A.mk('panner');
      src.buffer = buf; src.loop = true;
      filt.type = 'lowpass'; filt.frequency.value = lv.lp; filt.Q.value = 0.3; gain.gain.value = 0.0001;
      A.setupPanner(pan); A.setPos(pan, pos);
      src.connect(filt); filt.connect(gain); gain.connect(pan); pan.connect(A.ambBus);
      src.start(t, Math.random() * Math.max(0, (buf.duration || 2) - 1));
      v = { c, src, filt, gain, pan, norm: loudnessNorm(buf), born: t }; this.voices.set(c.id, v);
    }
    const g = LEVEL * lv.gain * danger * BUS.amb * BED_LIFT * (v.norm || 1) * (1 - 0.92 * (A.silence || 0));
    v.gain.gain.setTargetAtTime(Math.max(0.0001, g), t, falling ? 0.25 : t - v.born < 1 ? 3 : 1.5);   // danger: down at once; back slowly
    v.filt.frequency.setTargetAtTime(Math.max(200, Math.min(16000, lv.lp)), t, 1.2);
    A.setPos(v.pan, pos, 0.8);
    v.g = g; v.lp = lv.lp;
  }
  fade(id, v) {
    const A = this.A, t = A.now();
    v.gain.gain.setTargetAtTime(0.0001, t, 1.5);
    try { v.src.stop(t + 8); } catch {}
    this.voices.delete(id);
    A.later(t + 8, () => A.bedFree(NODES));
  }
  // the chord loop of a caller: cached (a few), else rendered in idle steps (one at a time); null until ready
  buffer(game, c) {
    const key = c.seed + ':' + c.family, b = this.bufs.get(key);
    if (b) { this.bufs.delete(key); this.bufs.set(key, b); return b; }      // most recently used last
    if (!this.job) {
      // the synth worker renders it in the browser (~300 ms of synthesis never touches a frame); else idle steps here
      if (asyncRenders() && !this.noWorker) {
        const J = this.job = { key, worker: true };
        const done = (b) => { if (this.job === J) this.job = null; if (!b) this.noWorker = true; else { this.bufs.set(key, b); while (this.bufs.size > CACHE) this.bufs.delete(this.bufs.keys().next().value); } };
        if (requestRender(this.A.ctx, { kind: 'choir', seed: c.seed, family: c.family }, done)) return null;
        this.job = null;
      }
      this.job = { key, it: renderChoirSteps(this.A.ctx, chordSpec(c.seed, c.family)) };
      if (typeof game.idle === 'function') { const step = () => { if (this.stepJob(2.5)) game.idle(step, 'audio-callers'); }; game.idle(step, 'audio-callers'); }
    }
    return null;
  }
  // run the render job for ms; true while there is more to do
  stepJob(ms) {
    const J = this.job; if (!J || J.worker) return false;
    const t0 = performance.now();
    try {
      for (;;) {
        const r = J.it.next();
        if (r.done) { this.bufs.set(J.key, r.value); while (this.bufs.size > CACHE) this.bufs.delete(this.bufs.keys().next().value); this.job = null; return false; }
        if (performance.now() - t0 > ms) return true;
      }
    } catch (e) { this.job = null; console.error('audio callers render', e); return false; }
  }
  // dev hook (/caller): jump near a caller. which: far (~360 blocks), near (~70), here (inside), next (the next one
  // round, far), list (say what calls round here). Returns a line for the chat.
  jump(game, which = 'far') {
    const p = game.player; if (!p?.pos) return 'no player';
    if ((game.world?.dim | 0) !== 0) return 'overworld only';
    const got = new Map();
    try { for (const s of game.gen?.st?.near?.(0, p.pos.x - 2500, p.pos.z - 2500, p.pos.x + 2500, p.pos.z + 2500) || []) { const c = siteCaller(s); if (c) got.set(c.id, c); } } catch {}
    for (const c of callers.list(0)) got.set(c.id, c);
    const list = [...got.values()].map(c => ({ c, d: Math.hypot(c.x - p.pos.x, c.z - p.pos.z) })).sort((a, b) => a.d - b.d);
    if (!list.length) return 'no caller within 2500 blocks';
    if (which === 'list') return list.slice(0, 8).map(o => `${o.c.kind} ${Math.round(o.d)}${this.visited?.has(o.c.id) ? ' (visited)' : ''}`).join(', ');
    const o = which === 'next' ? list[(this.jumpI++) % list.length] : list[0], c = o.c;
    const dist = which === 'here' ? 0 : which === 'near' ? c.r + 60 : 360;
    let ux = p.pos.x - c.x, uz = p.pos.z - c.z; const ul = Math.hypot(ux, uz); if (ul < 1) { ux = 1; uz = 0; } else { ux /= ul; uz /= ul; }
    const x = Math.floor(c.x + ux * dist), z = Math.floor(c.z + uz * dist), g = game.gen;
    const y = g?.sectionTop ? g.sectionTop(0, x >> 4, z >> 4) : (g?.lodSample?.(0, x, z).h ?? 200) + 40;
    p.pos.set(x + 0.5, y + 2, z + 0.5); p.prev?.copy?.(p.pos); p.vel?.set?.(0, 0, 0); p.fallStart = null; p.frozen = true;
    p.yaw = Math.atan2(ux, uz);        // facing the place (forward is -sin(yaw), -cos(yaw))
    game.arrival = null; game.surfaceDrop = true; this.scanAt = -99;
    return `${c.kind} (${c.family}, ${chordSpec(c.seed, c.family).mode}) ${dist ? dist + ' blocks ahead' : 'here'}`;
  }
}
