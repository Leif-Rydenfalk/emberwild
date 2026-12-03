// Far calls (Leif: "you should hear special and dangerous structures from far away, like a heavenly deadly call,
// as ambience from kilometres away"). Every 45 s the structure plans (gen.st.near) are read over a ~3 km box;
// the nearest two holy / magic sites and the nearest two evil / dangerous ones are kept. Now and then (a swell,
// never constant) one of them calls: heavenly for light and magic (a cathedral drone, a halo of bells), deadly
// for evil (a slow toll, a low moaning choir). It comes from the structure's direction, very low-passed and
// reverberant with distance, clearer and richer as you come near. One quiet background voice at a time.
import { sites } from '../sitescan.js';
export const HOLY = /belfry|ossuary|pilgrim|shrine|sanctum|temple|waystone|cathedral|monastery|abbey|magic|beacon|observatory|wizard|mage|arcane|star/;
export const DREAD = /black_spire|thorn_crown|hollow_god|god_bones|colossus|citadel|castle|siege|plague|battlefield|lair|boss|drowned|evil|necro|crypt|tomb|barrow|cult|dark|deep_city|fortress|keep/;
export const CALLS = { holy: ['heav_cathedral', 'heav_void_halo', 'heav_432'], dread: ['bell_toll', 'heav_void_halo'] };
export const BELL = ['bell_toll'];   // a lone belfry calls with its bell, whatever its class
export const REACH = 3000;
const FAR_FILTER = { re: [HOLY, DREAD] }; let FAR_N = 0;
export function classOf(kind = '') { return DREAD.test(kind) ? 'dread' : HOLY.test(kind) ? 'holy' : null; }
// the nearest two of each class beyond the place itself (close ones are the place's own beds)
export function farSites(list, x, z) {
  const out = { holy: [], dread: [] };
  for (const s of list || []) {
    const c = classOf(String(s.kind || s.type || '')); if (!c) continue;
    const d = Math.hypot(s.x - x, s.z - z); if (d < 60 || d > REACH) continue;
    out[c].push({ x: s.x, z: s.z, y: s.y ?? 80, d, kind: s.kind || s.type, c });
  }
  for (const c in out) out[c] = out[c].sort((a, b) => a.d - b.d).slice(0, 2);
  return [...out.holy, ...out.dread];
}
// how a call sounds at distance d: level, low-pass and its playback (deeper further away)
export function callAt(d) {
  const k = Math.max(0, 1 - d / REACH);
  return { vol: 0.02 + 0.1 * k * k, lp: Math.round(250 + 2800 * k * k), rate: 0.8 + 0.15 * k };
}
// A strong place of power (Leif's approved idea 5) is heard before it is seen and swells as you walk toward it: within
// STRONG.near blocks it calls much more often and louder the closer you are, as long as you are not walking away, and
// says once which way it lies. Worked out only when a call is due.
export const STRONG = { re: /cathedral|citadel|black_spire|thorn_crown|hollow_god|sanctum|castle|empire_seat|monastery|colossus|fortress/, near: 800, boost: 0.8 };
export const strongSite = (list, x, z) => (list || []).map(s => ({ x: s.x, z: s.z, y: s.y ?? 80, kind: String(s.kind || s.type || '') }))
  .filter(s => STRONG.re.test(s.kind) && classOf(s.kind) && Math.hypot(s.x - x, s.z - z) <= REACH)
  .sort((a, b) => Math.hypot(a.x - x, a.z - z) - Math.hypot(b.x - x, b.z - z))[0] || null;
// the swell for a strong place d blocks off, `last` blocks off at its last call: null when it only calls like any other
export function swellAt(d, last) {
  if (d < 60 || d > STRONG.near || (last !== undefined && d > last + 12)) return null;
  const k = 1 - d / STRONG.near;
  return { gain: 1 + STRONG.boost * k, wait: 10 + d / 25 };
}
const WAYS = ['east', 'south-east', 'south', 'south-west', 'west', 'north-west', 'north', 'north-east'];
export const wayTo = (dx, dz) => WAYS[(Math.round(Math.atan2(dz, dx) / (Math.PI / 4)) + 8) % 8];

export class FarCalls {
  constructor(A) { this.A = A; this.sites = []; this.scanAt = -99; this.next = 20 + Math.random() * 40; this.key = 'far:' + (++FAR_N); }
  tick(game) {
    const A = this.A, p = game.player, t = A.now(); if (!p?.pos || !A.ctx || (game.world?.dim | 0) !== 0) return;
    // (round 7) the parts into ctx.budget (audio.far.*): 98-165 ms audio.far ticks on Leif's M1 had no breakdown
    const BG = game.budget; let tq = BG ? performance.now() : 0;
    const lap = BG ? (k) => { const n = performance.now(); BG.rec('audio.far.' + k, n - tq, true); tq = n; } : () => {};
    // the 6 km box is read off the main thread (src/sitescan.js: the sites worker; without one, 128-block slices within
    // ~1.5 ms a tick). Performance owner 2026-11-29: a sixteenth of the box per tick still planned every structure cell
    // of a 1500-block tile in one go, 0.5-2.6 s of a frame on Leif's M1. The sites in use stay until the new scan is in.
    if (!sites.busy(this.key) && t - this.scanAt > 45) {
      this.scanAt = t; const x = p.pos.x, z = p.pos.z;
      sites.scan(game, this.key, 0, x - REACH, z - REACH, x + REACH, z + REACH, FAR_FILTER, (list) => { if (!list) return; try { this.sites = farSites(list, x, z); this.strong = strongSite(list, x, z); } catch { this.sites = []; this.strong = null; } });
    }
    lap('scan'); sites.step(); lap('sites');
    if (this.strong && this.strongNext === undefined) this.strongNext = t;
    const S = this.strong, sd = S && t >= (this.strongNext ?? 0) ? Math.hypot(S.x - p.pos.x, S.z - p.pos.z) : null;
    if (sd !== null) {
      const key = S.x + ',' + S.z, w = swellAt(sd, this.heard?.get(key));
      (this.heard ||= new Map()).set(key, sd);
      this.strongNext = t + (w ? w.wait : 20);
      const cls = classOf(S.kind);
      if (w && !(cls === 'holy' && A.callerSys?.isSinging?.(S.x, S.z))) {
        if (!(this.told ||= new Set()).has(key)) { this.told.add(key); game.ui?.toast?.(`Something ${cls === 'dread' ? 'dreadful' : 'holy'} calls from the ${wayTo(S.x - p.pos.x, S.z - p.pos.z)}.`); }
        this.voice(p, { ...S, c: cls }, sd, w.gain);
        this.next = Math.max(this.next, t + w.wait);
        lap('play'); return;
      }
    }
    if (t < this.next || !this.sites.length) return;
    this.next = t + 50 + Math.random() * 70;
    // a holy place whose own choir already sings (audio/callers.js) does not also call with a recording
    const pool = this.sites.filter(s => !(s.c === 'holy' && A.callerSys?.isSinging?.(s.x, s.z))); lap('pool'); if (!pool.length) return;
    const s = pool[(Math.random() * pool.length) | 0];
    this.voice(p, s, Math.hypot(s.x - p.pos.x, s.z - p.pos.z), 1); lap('play');
  }
  voice(p, s, d, gain) {
    const A = this.A, c = callAt(d); c.vol *= gain;
    // the direction of the site, the source set 40 blocks out so the panner points at it
    const pos = { x: p.pos.x + (s.x - p.pos.x) / d * 40, y: p.pos.y + 6, z: p.pos.z + (s.z - p.pos.z) / d * 40 };
    A.playCatalog(/belfry/.test(s.kind) ? BELL : CALLS[s.c], { pos, maxD: 80, vol: c.vol, prio: 0, bus: 'amb', lp: c.lp, rate: c.rate * (s.c === 'dread' ? 0.7 : 1), wet: 0.5 });
    this.last = { ...s, d, ...c };
  }
}
