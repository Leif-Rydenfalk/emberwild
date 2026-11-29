// Links from the orders system (src/orders) to its two neighbours, with working fallbacks so orders run before
// (and without) them:
//   STANDING  src/realm (builder B): willing(g, who, order) 0..1, standing(g, who), deed(g, kind, amount, where)
//   WARLORDS  src/warlords (builder A): threats(g, near) -> [{ name, title, at:[x,z]|{x,z}, size|army, ... }], warlords(g)
// The other packages install themselves here (LINKS.willing = willing ...) or orders/index.js imports them once they
// exist; every call below goes through LINKS first, then the fallback. `who` ids passed to willing/standing:
//   'folk:<fid>' a settlement's person, 'sworn:<uid>' a follower, a settlement's own id ('set:..', 'ham:..', 'ruin:..')
import { baseline, addDeed } from '../magic/power.js';

export const LINKS = { willing: null, standing: null, deed: null, threats: null, warlords: null };
export const settlementsOf = g => g?.folk?.state?.settlements || {};
const clamp01 = v => Math.max(0, Math.min(1, v));
// the issuer's power level (src/magic/power.js baseline: 0 new, 0.37 at 5k points, 0.55 at a million)
export const powerOf = g => baseline(g?.player);

// fallback standing: the settlement's gossip and whether it is in your realm, your power, and the settlement's
// own fear of the dark (threats near it make folk look for a leader)
function fallbackStanding(g, who) {
  const S = settlementsOf(g), sid = sidOfWho(g, who), s = S[sid];
  const pw = powerOf(g);
  let rep = 0; try { rep = s?.gossip?.rep ? s.gossip.rep() : 0; } catch {}
  const realm = s?.vx?.realm && Object.keys(s.vx.realm).length ? 1 : 0;
  const respect = clamp01(0.1 + 1.2 * pw + rep / 60 + 0.25 * realm);
  return { respect, trust: clamp01(0.2 + rep / 40 + 0.3 * realm), fear: clamp01(pw * 0.8), known: clamp01(realm ? 1 : rep > 0 ? 0.6 : 0.2 + pw) };
}
export function sidOfWho(g, who) {
  if (!who) return null;
  if (typeof who === 'object') return who.sid ?? null;
  if (who.startsWith('folk:')) { const fid = +who.slice(5); for (const s of Object.values(settlementsOf(g))) if ((s.folk || []).some(v => v.fid === fid)) return s.id; return null; }
  if (who.startsWith('sworn:')) return null;
  return who;
}
export function standingOf(g, who) {
  if (LINKS.standing) { try { const r = LINKS.standing(g, who); if (r) return r; } catch (e) { console.error(e); } }
  return fallbackStanding(g, who);
}
// the chance (0..1) that `who` takes up `order` (authority 0..1 from how it was given: spoken, sealed, signed)
export function willingOf(g, who, order, bonus = 0) {
  let w = null;
  if (LINKS.willing) { try { w = LINKS.willing(g, who, order); } catch (e) { console.error(e); } }
  if (typeof w !== 'number' || !Number.isFinite(w)) {
    if (typeof who === 'string' && who.startsWith('sworn:')) w = 0.92;   // a sworn follower does what you say
    else { const st = standingOf(g, who); w = 0.05 + 0.45 * st.respect + 0.2 * st.trust + 0.35 * (order?.authority || 0) - 0.15 * (1 - st.known); }
  }
  return clamp01(w + bonus);
}
export function deedOf(g, kind, amount = 1, where = null) {
  if (LINKS.deed) { try { LINKS.deed(g, kind, amount, where); return; } catch (e) { console.error(e); } }
  g?.events?.emit?.('standing', 'deed', { kind, amount, where });
}
// warlord armies near a point: builder A's threats, else the evil empires' raid camps (src/empires) when present
export function threatsNear(g, near) {
  if (LINKS.threats) { try { return LINKS.threats(g, near) || []; } catch (e) { console.error(e); } }
  const out = [];
  const camps = g?.empires?.camps?.() || g?.empires?.state?.camps || [];
  for (const c of Array.isArray(camps) ? camps : Object.values(camps)) {
    const x = c.x ?? c.at?.[0], z = c.z ?? c.at?.[1] ?? c.at?.[2]; if (!Number.isFinite(x) || !Number.isFinite(z)) continue;
    if (near && Math.hypot(x - near.x, z - near.z) > (near.r || 400)) continue;
    out.push({ name: c.name || 'a dark host', title: c.title || '', at: { x, z }, size: c.size || c.n || 10 });
  }
  return out;
}
export { addDeed, clamp01 };
