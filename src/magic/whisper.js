// The whisper a stack picks up from the place it was made, mended or kept: the aspects of its essence record
// (stack.ess = { v, o, t, a: {aspect: v}, q }, src/magic/essence.js; older saves had stack.aura, migrated). Bounded and tiny: at most CAP_EACH per aspect and CAP_SUM in all, worth a few
// percent on durability, speed, damage and enchantability (read by src/matstats.js statDef) and on the length
// of effects of the matching aspect (src/magic/aura.js effect hook). Dependency-free so matstats stays light.
export const CAP_EACH = 0.03, CAP_SUM = 0.06;
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
// factors around 1 (never below 0.98, never above 1.04)
export function whisperFactors(a) {
  if (!a) return null;
  const g = k => a[k] || 0;
  return {
    dur: clamp(1 + 0.6 * (g('binding') + g('ward') + 0.5 * (g('comfort') + g('lore') + g('mend')) + 0.3 * g('life')) - 0.3 * g('decay'), 0.98, 1.04),
    spd: clamp(1 + 0.6 * (g('haste') + 0.5 * g('swift') + 0.3 * g('warmth')), 0.98, 1.04),
    dmg: clamp(1 + 0.6 * (g('might') + 0.5 * g('dark') + 0.2 * g('warmth')), 0.98, 1.04),
    ench: clamp(1 + 0.6 * (g('lore') + 0.5 * (g('light') + g('sight') + g('luck'))), 0.98, 1.04),
  };
}
// add a whisper to a stack: `asp` = { aspect: strength 0..1 } x rate x CAP_EACH, filling the room left under
// each cap (so it slows as it fills and never passes it); the sum is held to CAP_SUM. -> true when it changed.
// stack.aura.a is replaced (never mutated) so statDef's cached view refreshes.
export function addWhisper(st, asp, rate = 1) {
  if (!st || !asp) return false;
  const prev = st.ess && typeof st.ess === 'object' ? st.ess : null;
  const a = { ...(prev?.a || st.aura?.a || {}) }; let ch = false;
  for (const k in asp) {
    const cur = a[k] || 0, add = rate * Math.max(0, asp[k]) * CAP_EACH * Math.max(0, 1 - cur / CAP_EACH);
    if (add >= 1e-5) { a[k] = Math.min(CAP_EACH, cur + add); ch = true; }
  }
  if (!ch) return false;
  let sum = 0; for (const k in a) sum += a[k];
  const f = sum > CAP_SUM ? CAP_SUM / sum : 1;
  const o = {}; for (const k of Object.keys(a).sort()) { const v = Math.floor(a[k] * f * 1e5) / 1e5; if (v > 0) o[k] = v; }
  const before = JSON.stringify(prev?.a || st.aura?.a || {});
  if (JSON.stringify(o) === before) return false;
  // the essence record (same field order as essence.js makeEss, so equal records stay equal JSON)
  st.ess = { ...(prev || {}), v: 1, o: prev?.o || 'place', t: prev?.t || 0, a: o };   // keeps q, p, f, d, k
  delete st.aura;
  return true;
}
// the strongest aspect a stack whispers (for the knowledge-gated tooltip glyph), or null
export function whisperOf(st) {
  const a = st?.ess?.a || st?.aura?.a; if (!a) return null;
  let best = null, v = 0; for (const k in a) if (a[k] > v) { v = a[k]; best = k; }
  return best ? { aspect: best, strength: v } : null;
}
// the power factors a stack's essence adds (ess.f from a strong process, src/magic/power.js; ess.k ability):
// each >= 1 (never worse than classic) and <= 1 + POWER_MAX
export const POWER_MAX = 0.25;
// ess.L: the forge chain's stacked legend 0..1 (src/magic/forge.js), its own cap LEGEND_MAX on top
export const LEGEND_MAX = 0.6;
export function powerFactors(e) {
  const ks = e?.k === 'keen_sight' || e?.k2 === 'keen_sight', L = Math.max(0, Math.min(1, e?.L || 0));
  if (!e?.f && !ks && !(L > 0)) return null;
  const c = v => Math.max(1, Math.min(1 + POWER_MAX, v || 1)), lx = 1 + LEGEND_MAX * L, ls = 1 + 0.6 * LEGEND_MAX * L;
  return { dur: c(e.f?.dur) * lx, spd: c((e.f?.spd || 1) * (ks ? 1.05 : 1)) * ls, dmg: c(e.f?.dmg) * lx, tgh: +(3 * L).toFixed(2) };
}
