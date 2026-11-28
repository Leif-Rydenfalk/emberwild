// Raids and patrols. Killing a raider captain marks the player with the omen; walking into a settlement with
// it starts a raid: waves of raiders that grow with the difficulty, a pause between waves, victory when the last
// wave falls (the folk remember: lower prices), defeat when every folk is gone. Pure logic (no three.js) plus a
// small system; the settlement side is read through game.folk (src/mobs/folk.js).
import { system } from './registry.js';
import { difficulty, dangerAt } from './spawns.js';
import { PATROL, patrolSize } from './balance.js';

// rows: wave 1..7 (index 0 unused), the classic Raid.RaiderType table. Our raider roles: reaver (pillager),
// cleaver (vindicator), ironhorn (ravager), bog crone (witch), hexwright (evoker, always drops the totem).
// The bonus wave (omen II+) uses the column of the difficulty's wave count, like classic.
export const WAVE_TABLE = {
  cleaver:   [0, 0, 2, 0, 1, 4, 2, 5],
  hexwright: [0, 0, 0, 0, 0, 1, 1, 2],
  reaver:    [0, 4, 3, 3, 4, 4, 4, 2],
  bog_crone: [0, 0, 0, 0, 3, 0, 0, 1],
  ironhorn:  [0, 0, 0, 1, 0, 1, 0, 2],
};
export const WAVES = { peaceful: 0, easy: 3, normal: 5, hard: 7 };
export const OMEN_TICKS = 120000;                        // the omen lasts 100 minutes
export const RAID_TIMEOUT = 48000;                       // two days, then the raiders give up (classic)
export const PAUSE = 300;                                // 15 s between waves (classic)
export const RAID_R = 112;                               // a raider further than this from the centre leaves the raid (classic)
// a village big enough to be raided: classic needs a real village (claimed beds and villagers); a lone house
// (one bed, no villagers, or a couple) never draws a raid
export const RAID_VILLAGE = { folk: 3, beds: 3 };
export function waveCount(diff, omen = 1) { const n = WAVES[diff] ?? 5; return n ? n + (omen > 1 ? 1 : 0) : 0; }
const nextInt = (rand, n) => Math.floor(rand() * n);
// classic getPotentialBonusSpawns
function bonusSpawns(type, wave, diff, bonus, rand) {
  let i;
  if (type === 'bog_crone') { if (diff === 'easy' || wave <= 2 || wave === 4) return 0; i = 1; }
  else if (type === 'reaver' || type === 'cleaver') i = diff === 'easy' ? nextInt(rand, 2) : diff === 'normal' ? 1 : 2;
  else if (type === 'ironhorn') i = diff !== 'easy' && bonus ? 1 : 0;
  else return 0;
  return i > 0 ? nextInt(rand, i + 1) : 0;
}
// exact list of raider types for one wave (classic counts plus classic bonus spawns and ravager riders);
// the first reaver of each wave is its captain (our banner bearer)
export function waveComposition(wave, diff = 'normal', rand = Math.random) {
  const out = [], groups = WAVES[diff] || 5, bonus = wave > groups, col = Math.min(7, Math.max(1, bonus ? groups : wave));
  for (const [type, row] of Object.entries(WAVE_TABLE)) {
    const n = row[col] + bonusSpawns(type, wave, diff, bonus, rand);
    for (let k = 0; k < n; k++) {
      out.push(type);
      // ravager riders: a pillager on the normal-count wave, an evoker (first) or vindicator from the hard-count wave
      if (type === 'ironhorn') { if (wave === WAVES.normal) out.push('reaver'); else if (wave >= WAVES.hard) out.push(k === 0 ? 'hexwright' : 'cleaver'); }
    }
  }
  const ci = out.indexOf('reaver');
  if (ci >= 0) out[ci] = 'reaver_captain';
  return out;
}
// is this settlement a village a raid can start in? s: a folk settlement ({ folk, beds })
export function villageOk(s) {
  if (!s) return false;
  const folk = (s.folk || []).filter(v => v.alive !== false && !v.baby && !v.left).length;
  const beds = Array.isArray(s.beds) ? s.beds.length : 0;
  return folk >= RAID_VILLAGE.folk && (beds >= RAID_VILLAGE.beds || (!s.scanned && !beds && folk >= RAID_VILLAGE.folk + 2));
}

// state machine; api: { spawn(type, k) -> id|null, alive(id) -> bool, folkLeft() -> n, playerNear() -> bool }
export class Raid {
  constructor(o) {
    Object.assign(this, { sid: o.sid, x: o.x, y: o.y, z: o.z, omen: o.omen || 1, diff: o.diff || 'normal' });
    this.waves = waveCount(this.diff, this.omen); this.wave = 0; this.state = this.waves ? 'pause' : 'over';
    this.timer = PAUSE; this.age = 0; this.ids = []; this.pending = []; this.result = this.waves ? null : 'none'; this.away = 0; this.total = 0; this.fails = 0;
  }
  tick(api, rand = Math.random) {
    if (this.state === 'over') return this.state;
    this.age++;
    if (this.age > RAID_TIMEOUT) return this.end('lost');
    if (api.folkLeft() <= 0) return this.end('lost');
    this.away = api.playerNear() ? 0 : this.away + 1;
    if (this.away > 1200) return this.end('stopped');
    if (this.state === 'pause') {
      if (--this.timer <= 0) { this.wave++; this.pending = waveComposition(this.wave, this.diff, rand); this.total = this.pending.length; this.state = 'wave'; }
      return this.state;
    }
    // spawn what is pending (a few per tick, the spot may not be loaded yet)
    // (after 10 s of failed spots it tries close to the centre; after 30 s the rest of the wave is dropped, so a
    // crowded or unloaded village can never leave a wave pending forever)
    for (let k = 0; k < 3 && this.pending.length; k++) {
      const id = api.spawn(this.pending[0], k, this.fails > 200);
      if (id == null) { if (++this.fails > 600) { this.pending = []; this.fails = 0; } break; }
      this.fails = 0; this.pending.shift(); this.ids.push(id);
    }
    // classic: a raider gone further than RAID_R from the centre is no longer part of the raid
    this.ids = this.ids.filter(id => api.alive(id) && !(api.far && api.far(id)));
    if (!this.pending.length && !this.ids.length) {
      if (this.wave >= this.waves) return this.end('won');
      this.state = 'pause'; this.timer = PAUSE;
    }
    return this.state;
  }
  end(r) { this.state = 'over'; this.result = r; return r; }
  progress() { return this.state === 'wave' && this.total ? (this.ids.length + this.pending.length) / this.total : 0; }
  save() { const { sid, x, y, z, omen, diff, waves, wave, state, timer, age, total } = this; return { sid, x, y, z, omen, diff, waves, wave, state: state === 'wave' ? 'pause' : state, timer: state === 'wave' ? PAUSE : timer, age, total, wave0: state === 'wave' ? wave - 1 : wave }; }
  static load(o) { const r = new Raid(o); Object.assign(r, { waves: o.waves, wave: o.wave0 ?? o.wave, state: o.state, timer: o.timer, age: o.age }); return r; }
}

// patrols: after five days, every ten minutes, one chance in five, by day, on the open land raiders roam
export const PATROL_BIOMES = ['plains', 'meadow', 'savanna', 'pine_taiga', 'snowy_tundra', 'desert', 'forest', 'birch_forest'];
export function patrolRoll(ticks, biome, rand = Math.random) {
  if (ticks < 120000 || !PATROL_BIOMES.includes(biome)) return 0;
  if (rand() >= 0.2) return 0;
  return 1 + Math.floor(rand() * 4);                     // reavers behind the captain
}

// ---------- live glue ----------
// the full classic check (PatrolSpawner) for one attempt: ctx { ticks, day (daylight > 0.5), biome, inVillage,
// blockLight (at the spot), danger (spawns.js dangerAt at the spot), diff }. Returns the patrol size (0 = none).
export function patrolCheck(ctx, rand = Math.random) {
  if (ctx.diff === 'peaceful' || ctx.ticks < PATROL.minDays * 24000 || !ctx.day || ctx.inVillage) return 0;
  if (ctx.biome === 'mushroom_isles' || rand() >= PATROL.chance) return 0;
  if ((ctx.blockLight ?? 0) > PATROL.maxBlockLight || (ctx.danger ?? 1) <= 0) return 0;
  return patrolSize(ctx.diff, ctx.danger);
}
export const nextPatrolIn = (rand = Math.random) => PATROL.every + Math.floor(rand() * PATROL.jitter);
const R = { raids: [], patrolT: 0, patrolNext: PATROL.first };
function surfaceNear(g, x0, y0, z0, rmin, rmax) {
  const w = g.world;
  for (let k = 0; k < 6; k++) {
    const a = Math.random() * 6.283, r = rmin + Math.random() * (rmax - rmin);
    const x = Math.floor(x0 + Math.cos(a) * r), z = Math.floor(z0 + Math.sin(a) * r);
    if (!w.loadedAt(x, z)) continue;
    const y = w.top(x, z, y0 + 32);
    if (!(y > -Infinity) || Math.abs(y - y0) > 24 || w.get(x, y + 1, z) !== 0 || w.get(x, y + 2, z) !== 0) continue;
    const b = w.get(x, y, z); if (b <= 0) continue;
    return [x + 0.5, y + 1, z + 0.5];
  }
  return null;
}
// a good home near the village keeps raids away (its good energy), bounded: at most HOME_GUARD.max of them
export const HOME_GUARD = { r: 64, max: 0.85 };
export function homeGuard(g, x, y, z) {
  try {
    const bed = g.player?.spawn?.bed; if (!Array.isArray(bed) || Math.hypot(bed[0] - x, bed[2] - z) > HOME_GUARD.r) return 0;
    const f = g.aura?.at?.(bed[0] + 0.5, bed[1] + 1, bed[2] + 0.5); if (!f) return 0;
    return Math.max(0, Math.min(HOME_GUARD.max, (f.good || 0) - (f.dark || 0)));
  } catch (e) { return 0; }
}
function startRaid(g, s, omen) {
  if (R.raids.some(r => r.sid === s.id && r.state !== 'over')) return null;
  if (!villageOk(s)) return null;                        // a lone house or a hamlet of two is never raided
  if (Math.random() < homeGuard(g, s.bell[0], s.bell[1], s.bell[2])) return null;
  const r = new Raid({ sid: s.id, x: s.bell[0], y: s.bell[1], z: s.bell[2], omen, diff: difficulty(g) });
  if (r.state === 'over') return null;
  R.raids.push(r); g.events.emit('raid', 'start', r); g.audio?.play?.('boss');
  return r;
}
function raidApi(g, r) {
  const E = g.entities, p = g.player;
  return {
    spawn(type, k, close) {
      const at = surfaceNear(g, r.x, r.y, r.z, close ? 8 : 28, close ? 24 : 44) || (close ? surfaceNear(g, r.x, r.y, r.z, 2, 10) : null); if (!at) return null;
      const e = E.spawn(type, ...at); if (!e) return null;
      e.raid = r.sid; e.ai.goal = [r.x, r.z]; return e.id;
    },
    alive: id => E.list.some(e => e.id === id && !e.dead),
    far: id => { const e = E.list.find(o => o.id === id); if (!e || Math.hypot(e.pos.x - r.x, e.pos.z - r.z) <= RAID_R) return false; e.raid = null; return true; },
    folkLeft: () => g.folk?.count?.(r.sid) ?? 1,
    playerNear: () => g.world.dim === 0 && Math.hypot(p.pos.x - r.x, p.pos.z - r.z) < 96,
  };
}
export function activeRaid(sid) { return R.raids.find(r => r.sid === sid && r.state !== 'over') || null; }
function hook(g) {
  if (g.__wp5r === g.events) return; g.__wp5r = g.events;
  g.events.on('kill', (e) => {
    if (e.def.captain && !e.raid && g.player.pos.distanceTo(e.pos) < 32 && g.player.mode !== 'creative') {
      const lv = Math.min(5, (g.player.fx.level('omen') || 0) + 1);
      g.player.fx.add('omen', lv, OMEN_TICKS); g.audio?.play?.('boss');
    }
  });
}
system({
  name: 'raids',
  tick(g) {
    hook(g);
    const p = g.player;
    g.raids = { active: activeRaid, list: R.raids, start: (s, omen = 1) => startRaid(g, s, omen) };   // start: the shadow sends raiders (src/villagers)
    if (g.world.dim !== 0) return;
    // the omen meets a settlement
    if (g.ticks % 20 === 0 && p.fx?.level('omen') > 0 && difficulty(g) !== 'peaceful') {
      const s = g.folk?.settlementNear?.(p.pos.x, p.pos.z, 48);
      if (s && Math.abs(s.bell[1] - p.pos.y) < 32 && startRaid(g, s, p.fx.level('omen'))) delete p.fx.on.omen;
    }
    for (const r of R.raids) {
      if (r.state === 'over') continue;
      const res = r.tick(raidApi(g, r));
      if (res === 'won') { p.fx?.add('hero', r.omen, 48000); g.folk?.gossip?.(r.sid, 'major_positive', 10); g.events.emit('raid', 'won', r); g.events.emit('flag', 'raidWon'); }
      else if (res === 'lost' || res === 'stopped') g.events.emit('raid', res, r);
    }
    R.raids = R.raids.filter(r => r.state !== 'over');
    // patrols: the classic spawner (10-11 minutes between checks, from day five, by day, one in five)
    if (++R.patrolT >= R.patrolNext) {
      R.patrolT = 0; R.patrolNext = nextPatrolIn();
      if (p.mode !== 'creative' && p.mode !== 'spectator' && g.rules?.doMobSpawning !== false) {
        const at = surfaceNear(g, p.pos.x, p.pos.y, p.pos.z, PATROL.dist[0], PATROL.dist[1]);
        const n = at ? patrolCheck({ ticks: g.ticks, day: g.daylight > 0.5, diff: difficulty(g), biome: g.gen?.column?.(Math.floor(at[0]), Math.floor(at[2]))?.biome,
          inVillage: !!g.folk?.settlementNear?.(p.pos.x, p.pos.z, PATROL.villageR), blockLight: g.world.blockLightAt?.(Math.floor(at[0]), Math.floor(at[1]), Math.floor(at[2])) ?? 0,
          danger: dangerAt(g, at[0], at[1], at[2]) }) : 0;
        if (n) {
          const cap = g.entities.spawn('reaver_captain', ...at);
          for (let k = 1; k < n && cap; k++) { const m = g.entities.spawn(k === 4 && difficulty(g) === 'hard' ? 'cleaver' : 'reaver', at[0] + (Math.random() - 0.5) * 3, at[1], at[2] + (Math.random() - 0.5) * 3); if (m) m.ai.leader = cap.id; }
          if (cap) cap.ai.goal = [at[0] + (Math.random() - 0.5) * 160, at[2] + (Math.random() - 0.5) * 160];
        }
      }
    }
  },
  save() { return { raids: R.raids.map(r => r.save()), patrolT: R.patrolT, patrolNext: R.patrolNext }; },
  load(o) { R.raids = (o?.raids || []).map(Raid.load); R.patrolT = o?.patrolT || 0; R.patrolNext = o?.patrolNext || PATROL.first; },
});
export const RAID_STATE = R;
