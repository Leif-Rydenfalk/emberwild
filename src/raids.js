// Raids and patrols. Killing a raider captain marks the player with the omen; walking into a settlement with
// it starts a raid: waves of raiders that grow with the difficulty, a pause between waves, victory when the last
// wave falls (the folk remember: lower prices), defeat when every folk is gone. Pure logic (no three.js) plus a
// small system; the settlement side is read through game.folk (src/mobs/folk.js).
import { system } from './registry.js';
import { difficulty } from './spawns.js';

// rows: wave 1..8 (index 0 unused). Our raider roles: reaver (bow), cleaver (axe), ironhorn (siege beast),
// bog crone (brews), hexwright (caster with rift wisps).
export const WAVE_TABLE = {
  reaver:    [0, 4, 3, 3, 4, 4, 4, 2, 4],
  cleaver:   [0, 0, 2, 0, 1, 4, 2, 5, 3],
  ironhorn:  [0, 0, 0, 1, 0, 1, 0, 2, 1],
  bog_crone: [0, 0, 0, 0, 3, 0, 0, 1, 1],
  hexwright: [0, 0, 0, 0, 0, 1, 1, 2, 2],
};
export const WAVES = { peaceful: 0, easy: 3, normal: 5, hard: 7 };
export const OMEN_TICKS = 120000;                        // the omen lasts 100 minutes
export const RAID_TIMEOUT = 48000;                       // two days, then the raiders give up
export const PAUSE = 300;                                // 15 s between waves
export function waveCount(diff, omen = 1) { const n = WAVES[diff] ?? 5; return n ? n + (omen > 1 ? 1 : 0) : 0; }
// exact list of raider types for one wave; the first reaver (or first raider) of each wave is its captain
export function waveComposition(wave, diff = 'normal', rand = Math.random) {
  const out = [], col = Math.min(8, Math.max(1, wave));
  for (const [type, row] of Object.entries(WAVE_TABLE)) {
    let n = row[col];
    if (type === 'reaver' || type === 'cleaver') {
      if (diff === 'easy') n += rand() < 0.5 && wave > 1 ? 1 : 0;
      else if (diff === 'normal') n += Math.floor(rand() * 2);
      else if (diff === 'hard') n += Math.floor(rand() * 3);
    } else if (type === 'bog_crone' && diff !== 'easy' && wave > 2 && n === 0) n += rand() < 0.25 ? 1 : 0;
    for (let k = 0; k < n; k++) out.push(type);
  }
  const ci = out.indexOf('reaver');
  if (ci >= 0) out[ci] = 'reaver_captain';
  return out;
}

// state machine; api: { spawn(type, k) -> id|null, alive(id) -> bool, folkLeft() -> n, playerNear() -> bool }
export class Raid {
  constructor(o) {
    Object.assign(this, { sid: o.sid, x: o.x, y: o.y, z: o.z, omen: o.omen || 1, diff: o.diff || 'normal' });
    this.waves = waveCount(this.diff, this.omen); this.wave = 0; this.state = this.waves ? 'pause' : 'over';
    this.timer = PAUSE; this.age = 0; this.ids = []; this.pending = []; this.result = this.waves ? null : 'none'; this.away = 0; this.total = 0;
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
    for (let k = 0; k < 3 && this.pending.length; k++) {
      const id = api.spawn(this.pending[0], k);
      if (id == null) break;
      this.pending.shift(); this.ids.push(id);
    }
    this.ids = this.ids.filter(id => api.alive(id));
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
const R = { raids: [], patrolT: 0 };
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
function startRaid(g, s, omen) {
  if (R.raids.some(r => r.sid === s.id && r.state !== 'over')) return null;
  const r = new Raid({ sid: s.id, x: s.bell[0], y: s.bell[1], z: s.bell[2], omen, diff: difficulty(g) });
  if (r.state === 'over') return null;
  R.raids.push(r); g.events.emit('raid', 'start', r); g.audio?.play?.('boss');
  return r;
}
function raidApi(g, r) {
  const E = g.entities, p = g.player;
  return {
    spawn(type) {
      const at = surfaceNear(g, r.x, r.y, r.z, 28, 44); if (!at) return null;
      const e = E.spawn(type, ...at); if (!e) return null;
      e.raid = r.sid; e.ai.goal = [r.x, r.z]; return e.id;
    },
    alive: id => E.list.some(e => e.id === id && !e.dead),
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
    // patrols
    if (++R.patrolT >= 12000) {
      R.patrolT = 0;
      if (g.daylight > 0.5 && difficulty(g) !== 'peaceful' && p.mode !== 'creative') {
        const n = patrolRoll(g.ticks, g.gen?.column?.(Math.floor(p.pos.x), Math.floor(p.pos.z))?.biome);
        const at = n && surfaceNear(g, p.pos.x, p.pos.y, p.pos.z, 24, 48);
        if (at) {
          const cap = g.entities.spawn('reaver_captain', ...at);
          for (let k = 0; k < n && cap; k++) { const m = g.entities.spawn(k === 3 && difficulty(g) === 'hard' ? 'cleaver' : 'reaver', at[0] + (Math.random() - 0.5) * 3, at[1], at[2] + (Math.random() - 0.5) * 3); if (m) m.ai.leader = cap.id; }
          if (cap) cap.ai.goal = [at[0] + (Math.random() - 0.5) * 160, at[2] + (Math.random() - 0.5) * 160];
        }
      }
    }
  },
  save() { return { raids: R.raids.map(r => r.save()), patrolT: R.patrolT }; },
  load(o) { R.raids = (o?.raids || []).map(Raid.load); R.patrolT = o?.patrolT || 0; },
});
export const RAID_STATE = R;
