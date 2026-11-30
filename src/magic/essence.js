// Essence: every thing is an individual (Leif: "things found in caves and dark mysterious places or special places
// should have collected magic. Each item is an individual entity with all of these properties. Each block
// individually, not just block type, has state like this.").
//
// One per-instance record, on stacks as `stack.ess` and on placed blocks in a sparse per-position map:
//   { v, o: origin tag | null, t: tier 0..3, a: { aspect: strength }, q?: hand-mark (the old stack.m) }
// Bounded like every whisper (src/magic/whisper.js: <= CAP_EACH per aspect, <= CAP_SUM in all), so classic numbers
// stay the baseline and the bonus is a few percent at most.
//  - Natural blocks carry nothing stored. Their essence is computed at mine time, deterministically, from where
//    they lie: depth, darkness, the realm, crystal networks, colossal caverns, and story sites (ruins, sanctums,
//    the deep city, plague pits ...). Context is cached per 16^3 region, so untouched voxels cost nothing.
//  - Placed blocks remember the essence of the item they came from (EssenceMap, keyed by section, saved with the
//    world) and give it back when mined; the area field reads it (src/magic/field.js).
//  - Places charge over time: a 16^3 region in a strong field slowly gains charge (aura.js), and what is mined or
//    kept there takes a 'charged' essence of the field's aspects.
// Natural and charged essences are QUANTIZED (origin x tier, a fixed profile), so same-origin drops are equal
// records and stack; continuous whispers (gear made or kept in a place) are individual and do not.
// Pure module (no document, no three.js).
import { CAP_EACH, CAP_SUM } from './whisper.js';
import { hash3 } from '../noise.js';
import { ITEMS } from '../blocks.js';

export const ESS_V = 1;
export const TIER = [0, 0.34, 0.67, 1];          // share of CAP_SUM a tier fills
// origin -> aspect profile (shares, sum 1). Plain words for where a thing has been.
export const ORIGINS = {
  cave:    { dark: 0.6, sight: 0.25, chill: 0.15 },     // dark cave air
  deep:    { dark: 0.45, sight: 0.3, binding: 0.25 },   // far below the surface
  cavern:  { dark: 0.4, levity: 0.3, sight: 0.3 },      // the colossal caverns
  crystal: { light: 0.5, sight: 0.4, luck: 0.1 },       // crystal networks: where the First Dawn fell
  ruin:    { lore: 0.6, decay: 0.2, dark: 0.2 },        // ruined halls, tombs, gates, wrecks
  holy:    { light: 0.55, lore: 0.3, ward: 0.15 },      // sanctums and shrines
  haunted: { dark: 0.6, decay: 0.4 },                   // plague pits, battlefields, burned farms
  city:    { dark: 0.4, lore: 0.4, binding: 0.2 },      // the silent deep city
  ember:   { warmth: 0.6, might: 0.2, dark: 0.2 },      // the Ember Realm
  void:    { dark: 0.5, levity: 0.3, sight: 0.2 },      // the Void
};
// story-site kinds -> origin (src/structures.js SPECS / STORY_SITES)
export const SITE_ORIGIN = {
  sanctum: 'holy', jungle_shrine: 'holy', shrine: 'holy', temple: 'holy', monastery: 'holy',
  trail_ruin: 'ruin', ruined_gate: 'ruin', tomb: 'ruin', castle: 'ruin', manor: 'ruin', tower: 'ruin', hall: 'ruin', citadel: 'ruin', shipwreck: 'ruin',
  plague_pit: 'haunted', battlefield: 'haunted', burned_farmstead: 'haunted', siege_camp: 'haunted',
  deep_city: 'city',
  // relic places (structgen/relics.js)
  fallen_colossus: 'ruin', chasm_bridge: 'ruin', crag_needles: 'ruin', lone_belfry: 'holy', candle_ossuary: 'holy', pilgrim_graves: 'holy',
  god_bones: 'haunted', black_spire: 'haunted', hollow_god_shrine: 'haunted', thorn_crown: 'haunted',
};
// how strongly each origin speaks before depth and darkness (tier = round(score * 3 + jitter))
const BASE = { cave: 0.2, deep: 0.35, cavern: 0.5, crystal: 0.6, ruin: 0.45, holy: 0.65, haunted: 0.55, city: 0.85, ember: 0.55, void: 0.7 };

const r5 = v => Math.floor(v * 1e5 + 1e-6) / 1e5;   // idempotent (re-rounding a record never changes it)
// canonical record (sorted keys, rounded) so equal essences are equal JSON and stacks merge in every UI path
export function makeEss(o, t, a, q, x) {
  const keys = Object.keys(a || {}).filter(k => a[k] > 0).sort();
  if (!keys.length && q === undefined && !(x?.p > 0)) return null;
  const aa = {}; let sum = 0;
  for (const k of keys) { aa[k] = Math.min(CAP_EACH, a[k]); sum += aa[k]; }
  if (sum > CAP_SUM) for (const k of keys) aa[k] = aa[k] * CAP_SUM / sum;
  for (const k of keys) aa[k] = r5(aa[k]);
  const e = { v: ESS_V, o: o || null, t: t | 0, a: aa };
  if (q !== undefined && q !== 0) e.q = +(+q).toFixed(4);
  if (x?.p > 0) e.p = Math.round(Math.min(1, x.p) * 20) / 20;   // process power (src/magic/power.js), 0.05 steps
  return e;
}
// the quantized essence of an origin at a tier
export function originEss(o, t) {
  const P = ORIGINS[o]; t = Math.max(0, Math.min(3, t | 0));
  if (!P || !t) return null;
  const a = {}; for (const k in P) a[k] = P[k] * CAP_SUM * TIER[t];
  return makeEss(o, t, a);
}
// the quantized 'charged' essence of a field (top three aspects in 0.1 steps) at a tier
export function chargedEss(field, t) {
  t = Math.max(0, Math.min(3, t | 0)); if (!t || !field?.asp) return null;
  const top = Object.entries(field.asp).filter(([, v]) => v >= 0.15).sort((x, y) => y[1] - x[1] || (x[0] < y[0] ? -1 : 1)).slice(0, 3);
  if (!top.length) return null;
  const s = top.reduce((m, [, v]) => m + v, 0), a = {};
  for (const [k, v] of top) a[k] = Math.max(0.1, Math.round(v / s * 10) / 10) * CAP_SUM * TIER[t];
  return makeEss('charged', t, a);
}
// strength of a record (for "the stronger wins")
export const essPower = e => { if (!e?.a) return 0; let s = 0; for (const k in e.a) s += e.a[k]; return s; };
export function stronger(a, b) { return !a ? b : !b ? a : essPower(b) > essPower(a) + 1e-9 ? b : a; }
export const sameEss = (a, b) => JSON.stringify(a || null) === JSON.stringify(b || null);

// ---- stacks
// Leif: "similar items must be able to be bundled together" and "always keep track of the individual items, even in
// a stack": stackable things (maxStack > 1) of one id ALWAYS merge whatever their essence, and the stack keeps each
// item's own essence in its run list (units, below). Unstackable gear keeps its own. Every merge site (player.give,
// ground items, ui.js clicks / gather / shift / drag, chests, bundles, station outputs, hoppers, crafting output)
// asks canMerge and calls mixInto before adding the count; every split takes tailCopy (the top items).
const stackMax = id => ITEMS[id]?.maxStack || 64;
// exact match of every field besides the count (and id)
export function sameExtra(a, b) { const { n: _a, id: _i, ...x } = a || {}, { n: _b, id: _j, ...y } = b || {}; return JSON.stringify(x) === JSON.stringify(y); }
// may stack b go onto stack a? (b may be an extras object without id: it is then taken as a's kind)
export function canMerge(a, b) {
  if (!a || !b) return false;
  const id = a.id, bid = b.id ?? id; if (id !== bid) return false;
  if (stackMax(id) <= 1) return sameExtra(a, b);
  const { n: _a, id: _i, ess: _e, m: _m, units: _u, fr: _r, pr: _p, ...x } = a, { n: _b, id: _j, ess: _f, m: _n, units: _v, fr: _s, pr: _q, ...y } = b;   // properties (pr) are per item too: blessed bread stacks with bread (src/itemprops.js)
  return JSON.stringify(x) === JSON.stringify(y);
}
// Leif: "do NOT average; always keep track of the individual items, even in a stack." A stack with items of
// different essence carries them as a run list: stack.units = [{ ess, n }, ...] (identical essences grouped, plain
// items as ess null; the sum of n is stack.n). The LAST run is the top of the stack: it comes out first (LIFO) when
// the stack is split, dropped, placed, eaten, smelted or crafted from, and stack.ess mirrors it so every reader of
// stack.ess sees the item that will be used next. A uniform stack has no units (stack.ess alone, or nothing).
// Sites that change stack.n without knowing about units stay correct: reconcile() trims the top when n went down
// (those items were used, LIFO) and adds plain items when n went up (never invents essence).
export const MAX_RUNS = 16;
// a run is { ess, n } plus, for food, its freshness record fr = { t: made tick, k?: 'smoked' | 'dried' | 'salted' }
// (src/magic/freshness.js); runs differ by both
// and, for any kind, its properties pr = { blessed: 1 } ... (src/itemprops.js: Leif 2026-11-30 "only bread with the
// properties being blessed, and stack in the same stack"); runs differ by those too
const prKey = (p) => (p ? '#' + JSON.stringify(p) : '');
const runKey = (e, f, p) => (e ? JSON.stringify(e) : '') + (f ? '|' + f.t + (f.k || '') : '') + prKey(p);
const run = (ess, n, fr, pr) => { const r = fr ? { ess: ess || null, n, fr } : { ess: ess || null, n }; if (pr && typeof pr === 'object' && Object.keys(pr).length) r.pr = pr; return r; };
// the runs of a stack, reconciled with its count (always a fresh array of fresh run objects)
export function unitsOf(st) {
  if (!st) return [];
  const n = Math.max(0, st.n | 0);
  if (!Array.isArray(st.units)) return n ? [run(st.ess, n, st.fr, st.pr)] : [];
  const runs = st.units.filter(u => u && u.n > 0).map(u => run(u.ess, u.n | 0, u.fr, u.pr));
  let sum = runs.reduce((a, u) => a + u.n, 0);
  while (sum > n && runs.length) { const t = runs[runs.length - 1], k = Math.min(t.n, sum - n); t.n -= k; sum -= k; if (!t.n) runs.pop(); }
  if (sum < n) runs.push(run(null, n - sum, runs[runs.length - 1]?.fr));   // counted up blindly: plain, as old as the top
  return runs;
}
// write runs back (merging neighbours, bounding the run count, collapsing a uniform stack); n is not touched
export function setUnits(st, runs) {
  let r = [];
  for (const u of runs) { if (!(u.n > 0)) continue; const l = r[r.length - 1]; if (l && runKey(l.ess, l.fr, l.pr) === runKey(u.ess, u.fr, u.pr)) l.n += u.n; else r.push(run(u.ess, u.n, u.fr, u.pr)); }
  if (r.length > MAX_RUNS) r = boundRuns(r);
  if (r.length <= 1) { delete st.units; if (r[0]?.ess) st.ess = r[0].ess; else delete st.ess; if (r[0]?.fr) st.fr = r[0].fr; else delete st.fr; if (r[0]?.pr) st.pr = r[0].pr; else delete st.pr; return st; }
  st.units = r;
  const top = r[r.length - 1]; if (top.ess) st.ess = top.ess; else delete st.ess; if (top.fr) st.fr = top.fr; else delete st.fr; if (top.pr) st.pr = top.pr; else delete st.pr;
  return st;
}
// more than MAX_RUNS distinct runs: identical essences join their latest run; then the oldest runs lose detail
// (aspects floored to a coarser grid, never raised); last, the two oldest join as their weaker common part.
// Nothing is ever invented or averaged up.
function boundRuns(r) {
  const at = new Map(), out = [];
  for (const u of r) { const k = runKey(u.ess, u.fr, u.pr); if (at.has(k)) { const o = at.get(k); o.n += u.n; out.splice(out.indexOf(o), 1); out.push(o); } else { const o = { ...u }; at.set(k, o); out.push(o); } }
  const regroup = () => { const again = []; for (const u of out) { const l = again.find(x => runKey(x.ess, x.fr, x.pr) === runKey(u.ess, u.fr, u.pr)); if (l) l.n += u.n; else again.push(u); } out.length = 0; out.push(...again); };
  for (const step of [0.005, 0.01, 0.02]) {
    if (out.length <= MAX_RUNS) break;
    for (let i = 0; i < out.length - MAX_RUNS + 1 && i < out.length; i++) { out[i].ess = coarse(out[i].ess, step); if (out[i].fr) out[i].fr = olderDay(out[i].fr); }
    regroup();
  }
  while (out.length > MAX_RUNS) { const a = out.shift(), b = out[0]; b.ess = weaker(a.ess, b.ess); b.fr = older(a.fr, b.fr); b.n += a.n; if (!b.fr) delete b.fr; if (prKey(a.pr) !== prKey(b.pr)) delete b.pr; }   // joined runs keep only the properties they share
  return out;
}
// freshness never improves when runs join: the older making time, the weaker preservation
const olderDay = f => ({ ...f, t: Math.floor(f.t / 24000) * 24000 });
const older = (a, b) => !a || !b ? a || b || null : { t: Math.min(a.t, b.t), ...(a.k && a.k === b.k ? { k: a.k } : {}) };
function coarse(e, step) {
  if (!e?.a) return e; const a = {}; for (const k in e.a) { const v = Math.floor(e.a[k] / step) * step; if (v > 0) a[k] = v; }
  return makeEss(e.o, e.t, a, e.q, e);
}
function weaker(a, b) {
  if (!a || !b) return null; const x = {}; for (const k in a.a || {}) if (b.a?.[k]) x[k] = Math.min(a.a[k], b.a[k]);
  return makeEss(a.o === b.o ? a.o : 'mixed', Math.min(a.t || 0, b.t || 0), x, undefined, { p: Math.min(a.p || 0, b.p || 0) });
}
// the essence of the item on top (the next one out), reconciled
export function topEss(st) { if (!st) return null; if (st.units) setUnits(st, unitsOf(st)); return st.ess || null; }
// the runs of the top k items (a copy; the stack itself is not changed)
export function tailUnits(st, k) {
  const runs = unitsOf(st), out = [];
  for (let i = runs.length - 1; i >= 0 && k > 0; i--) { const t = Math.min(k, runs[i].n); out.unshift(run(runs[i].ess, t, runs[i].fr, runs[i].pr)); k -= t; }
  return out;
}
// a new stack of the top k items of st, with their own essences (st is not changed: the caller then lowers st.n,
// and the next look at st trims exactly those items off its top)
export function tailCopy(st, k) {
  const { units: _u, ess: _e, fr: _f, pr: _p, n: _n, ...rest } = st; k = Math.max(0, Math.min(k | 0, st.n | 0));
  return setUnits({ ...rest, n: k }, tailUnits(st, k));
}
// move k items from the top of src onto the top of dst, each keeping its essence (call BEFORE dst.n += k and
// src.n -= k, which the caller does; src may be an extras object for k items of one essence, e.g. a drop's extra)
export function mixInto(dst, src, k) {
  if (!dst || !src || !(k > 0)) return dst;
  const from = src.n === undefined ? { ...src, n: Array.isArray(src.units) ? src.units.reduce((a, u) => a + (u.n || 0), 0) : k } : src;
  const moved = tailUnits(from, k);
  if (!dst.units && !dst.ess && !dst.fr && !dst.pr && moved.every(u => !u.ess && !u.fr && !u.pr)) return dst;   // plain into plain: nothing to track
  setUnits(dst, [...unitsOf(dst), ...moved]);
  return dst;
}
// apply f to every run's essence (charging what is kept in a place)
export function mapUnits(st, f) { setUnits(st, unitsOf(st).map(u => run(f(u.ess) || null, u.n, u.fr, u.pr))); return st; }
// apply g to every run's freshness record (stamping, preserving)
export function mapFresh(st, g) { setUnits(st, unitsOf(st).map(u => run(u.ess, u.n, g(u.fr) || undefined, u.pr))); return st; }
// apply h to every run's properties (blessing a whole stack at a shrine, migrating old variant ids)
export function mapProps(st, h) { setUnits(st, unitsOf(st).map(u => run(u.ess, u.n, u.fr, h(u.pr || null) || undefined))); return st; }
// reorder runs so `pick` (index into unitsOf) comes out next (eating the oldest first); nothing else changes
export function bringToTop(st, i) { const r = unitsOf(st); if (i < 0 || i >= r.length - 1) return st; const [u] = r.splice(i, 1); r.push(u); return setUnits(st, r); }
// old fields -> stack.ess: stack.aura (the place whisper) moves in; stack.m (the hand-mark) is copied to q and kept
// as a legacy mirror for its readers (kitchen ingredients, materials quality, anvil)
export function migrateEssence(st) {
  if (!st || typeof st !== 'object') return st;
  if (st.aura && typeof st.aura === 'object') {
    const a = st.aura.a || {}; const e = makeEss(st.ess?.o || 'place', st.ess?.t || 0, { ...(st.ess?.a || {}), ...a }, st.ess?.q ?? st.m);
    if (e) st.ess = e; delete st.aura;
  }
  if (st.m !== undefined && st.m !== 0 && (!st.ess || st.ess.q === undefined)) { const e = makeEss(st.ess?.o ?? null, st.ess?.t || 0, st.ess?.a || {}, st.m); if (e) st.ess = e; }
  if (st.units) { if (Array.isArray(st.units)) setUnits(st, unitsOf(st).map(u => run(u.ess && typeof u.ess === 'object' ? (u.ess.v === ESS_V ? u.ess : makeEss(u.ess.o, u.ess.t, u.ess.a, u.ess.q, u.ess)) : null, u.n, u.fr, u.pr))); else delete st.units; }   // runs reconciled with n
  if (st.ess && (typeof st.ess !== 'object' || st.ess.v !== ESS_V)) { const e = st.ess && typeof st.ess === 'object' ? makeEss(st.ess.o, st.ess.t, st.ess.a, st.ess.q, st.ess) : null; if (e) st.ess = e; else delete st.ess; }
  return st;
}
export const essAspects = st => st?.ess?.a || st?.aura?.a || null;
// the essence of a crafted output from its inputs: gear averages what went in (individual), stackables keep a
// shared essence only when every input carries the very same one (so planks of one charged log still stack)
export function craftedEss(inputs, individual) {
  const xs = (inputs || []).filter(Boolean); if (!xs.length) return null;
  const es = xs.map(s => topEss(s));   // the item each input gives (its top)
  if (!individual) { const f = es[0]; if (!(f && es.every(e => sameEss(e, f)))) return null; const e = makeEss(f.o, f.t, f.a, undefined, f); return f.fg || f.ch ? withForge(e || { v: ESS_V, o: f.o || 'made', t: f.t | 0, a: {} }, f) : e; }
  const a = {}; let any = null;
  for (const e of es) if (e?.a) { any = any ? stronger(any, e) : e; for (const k in e.a) a[k] = (a[k] || 0) + e.a[k] / es.length; }
  let p = 0; for (const e of es) p += (e?.p || 0) / es.length;
  return any || p > 0 ? makeEss(any?.o || 'made', any?.t || 0, a, undefined, { p }) : null;
}

// the forge record (src/magic/forge.js: grade fg, polarity pol, the chain ch) rides along where a record is rebuilt
function withForge(e, f) { if (f.fg) e.fg = f.fg; if (typeof f.pol === 'number') e.pol = f.pol; if (Array.isArray(f.ch)) e.ch = f.ch; return e; }

// ---- natural blocks: where they lie
// ctx(game, x, y, z) -> { dim, surf, site, crystal, colossal }: cached per 16^3 region by NaturalContext
export class NaturalContext {
  constructor() { this.cache = new Map(); }
  clear() { this.cache.clear(); }
  of(game, x, y, z) {
    const w = game.world, dim = w?.dim | 0, k = dim + '|' + (x >> 4) + ',' + (y >> 4) + ',' + (z >> 4);
    let c = this.cache.get(k); if (c) return c;
    const g = game.gen, cx = (x & ~15) + 8, cy = (y & ~15) + 8, cz = (z & ~15) + 8;
    let surf = 64, site = null, crystal = false, colossal = false;
    try { surf = g?.lodSample ? g.lodSample(dim, cx, cz).h : g?.column ? g.column(cx, cz).h : 64; } catch { }
    try {
      const s = g?.structureAt?.(dim, cx, cz), kind = s && (typeof s === 'string' ? s : s.kind || s.type);
      if (kind && SITE_ORIGIN[kind]) { const r = (s.r || 24) * 1.3; if (s.x === undefined || Math.hypot(s.x - cx, s.z - cz) <= r + 12) site = kind; }
    } catch { }
    if (dim === 0 && cy < surf - 12) {
      try { crystal = (g?.crystalNetworksIn?.(cx - 8, cz - 8, cx + 8, cz + 8) || []).some(N => N.y0 === undefined || (cy >= N.y0 - 8 && cy <= N.y1 + 8)); } catch { }
      try { colossal = (g?.chamberNear?.(cx, cy, cz, 48) || []).some(c => c.kind === 'colossal' && Math.abs(c.x - cx) <= c.rx + 8 && Math.abs(c.z - cz) <= c.rz + 8 && Math.abs(c.y - cy) <= c.ry + 8); } catch { }
    }
    c = { dim, surf, site, crystal, colossal };
    if (this.cache.size > 8000) this.cache.clear();
    this.cache.set(k, c);
    return c;
  }
}
// the essence a natural block at (x, y, z) gives when mined (null for ordinary places = classic)
export function naturalEss(ctx, x, y, z, light = -1, seed = 0) {
  const depth = Math.max(0, ctx.surf - y);
  let o = null;
  if (ctx.dim === 1) o = 'ember';
  else if (ctx.dim === 2) o = 'void';
  else if (ctx.site) o = SITE_ORIGIN[ctx.site];
  else if (ctx.crystal) o = 'crystal';
  else if (ctx.colossal) o = 'cavern';
  else if (depth > 60) o = 'deep';
  else if (depth > 10 && light <= 2) o = 'cave';
  if (!o) return null;
  let score = BASE[o];
  if (o === 'deep' || o === 'cave' || o === 'cavern') score += Math.min(0.5, depth / 600);
  if (light >= 0 && light <= 1 && ctx.dim === 0 && depth > 6) score += 0.1;      // the unlit holds more
  if (light >= 10) score -= 0.15;
  const jit = (hash3(x, y, z, (seed | 0) + 8191) - 0.5) * 0.8;
  return originEss(o, Math.round(score * 3 + jit));
}

// ---- placed blocks: a sparse map per section (dim|cx,cy,cz -> Map(local index -> essence))
export class EssenceMap {
  constructor() { this.m = new Map(); this.size = 0; }
  key(dim, x, y, z) { return (dim | 0) + '|' + (x >> 4) + ',' + (y >> 4) + ',' + (z >> 4); }
  idx(x, y, z) { return (x & 15) + ((z & 15) << 4) + ((y & 15) << 8); }
  hasSection(dim, x, y, z) { return this.m.has(this.key(dim, x, y, z)); }
  get(dim, x, y, z) { return this.m.get(this.key(dim, x, y, z))?.get(this.idx(x, y, z)) || null; }
  set(dim, x, y, z, e) {
    const k = this.key(dim, x, y, z); let s = this.m.get(k);
    if (!e) { if (s?.delete(this.idx(x, y, z))) { this.size--; if (!s.size) this.m.delete(k); } return; }
    if (!s) this.m.set(k, s = new Map());
    if (!s.has(this.idx(x, y, z))) this.size++;
    s.set(this.idx(x, y, z), e);
  }
  // compact save: { p: [distinct records], s: [[sectionKey, [index, paletteIndex, index, paletteIndex ...]] ...] }
  save() {
    const pal = [], at = new Map(), s = [];
    for (const [k, sec] of this.m) {
      const flat = [];
      for (const [i, e] of sec) { const j = JSON.stringify(e); let p = at.get(j); if (p === undefined) { p = pal.length; pal.push(e); at.set(j, p); } flat.push(i, p); }
      s.push([k, flat]);
    }
    return { p: pal, s };
  }
  load(o) {
    this.m.clear(); this.size = 0;
    if (!o) return;
    const pal = (o.p || []).map(e => e && e.v === ESS_V ? e : makeEss(e?.o, e?.t, e?.a, e?.q, e));
    for (const [k, flat] of o.s || []) {
      const s = new Map();
      for (let n = 0; n + 1 < flat.length; n += 2) { const e = pal[flat[n + 1]]; if (e) s.set(flat[n], e); }
      if (s.size) { this.m.set(k, s); this.size += s.size; }
    }
  }
}
// a placed block's essence radiates: aspects x this into the area field (a tier-3 block ~ a candle's voice)
export const ESS_EMIT = 4;

// ---- the production line (src/magic/power.js): process power rides on the essence as p (0.05 steps)
// chaining: a strong process on strong inputs is stronger still (never above 1)
export const chainP = (s, inP = 0) => Math.round(Math.min(1, 1 - (1 - (s || 0)) * (1 - 0.6 * (inP || 0))) * 20) / 20;
// the essence of what a station turns out of `inp` (be.proc.s = the station's process score, aura.js refreshes it);
// null when neither the input nor the station carries anything (classic)
export function smeltedEss(inp, be) {
  const base = topEss(inp), s = be?.proc?.s || 0, p = s > 0 ? chainP(s, base?.p || 0) : base?.p || 0;
  if (!base && !(p > 0)) return null;
  if (!base) return makeEss('made', 0, {}, undefined, { p });
  return p === (base.p || 0) ? base : { ...base, p };   // the record itself travels (no re-rounding)
}
// how long a unit of fuel burns, from what it is (src/magic/provenance.js: coal from the deep, anything born in
// fire): a factor around 1, never below 0.85 nor above 1.3 (classic coal is exactly 1)
export function fuelBonus(st) {
  const e = topEss(st); if (!e) return 1;
  return Math.max(0.85, Math.min(1.3, 1 + 0.08 * (e.q || 0) + 5 * (e.a?.warmth || 0) - 3 * (e.a?.chill || 0)));
}
// the output stack a station makes (one item), and whether it may join the stack already in the output slot
export const smeltedStack = (res, inp, be) => { const e = smeltedEss(inp, be); return e ? { id: res, n: 1, ess: e } : { id: res, n: 1 }; };
export const joinsOutput = (out, res) => !out || out.id === res;   // similar things always bundle (the essence is mixed)
// add one smelted item to the output slot (a fresh stack, or one more on the stack there with essence mixed)
export function addSmelted(be, i, res, inp) {
  const st = smeltedStack(res, inp, be), out = be.slots[i];
  if (!out) { be.slots[i] = st; return st; }
  mixInto(out, st, 1); out.n++; return out;
}
