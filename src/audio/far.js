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
      sites.scan(game, this.key, 0, x - REACH, z - REACH, x + REACH, z + REACH, FAR_FILTER, (list) => { if (!list) return; try { this.sites = farSites(list, x, z); } catch { this.sites = []; } });
    }
    lap('scan'); sites.step(); lap('sites');
    if (t < this.next || !this.sites.length) return;
    this.next = t + 50 + Math.random() * 70;
    // a holy place whose own choir already sings (audio/callers.js) does not also call with a recording
    const pool = this.sites.filter(s => !(s.c === 'holy' && A.callerSys?.isSinging?.(s.x, s.z))); lap('pool'); if (!pool.length) return;
    const s = pool[(Math.random() * pool.length) | 0], d = Math.hypot(s.x - p.pos.x, s.z - p.pos.z), c = callAt(d);
    // the direction of the site, the source set 40 blocks out so the panner points at it
    const pos = { x: p.pos.x + (s.x - p.pos.x) / d * 40, y: p.pos.y + 6, z: p.pos.z + (s.z - p.pos.z) / d * 40 };
    A.playCatalog(/belfry/.test(s.kind) ? BELL : CALLS[s.c], { pos, maxD: 80, vol: c.vol, prio: 0, bus: 'amb', lp: c.lp, rate: c.rate * (s.c === 'dread' ? 0.7 : 1), wet: 0.5 });
    this.last = { ...s, d, ...c }; lap('play');
  }
}
