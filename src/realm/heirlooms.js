// Heirlooms for living families (README "Gameplay: things to do", section 5 item 4; round 4 of the world simulation).
// Every found thing already carries who made it (src/magic/identity.js: the record's maker name, `mk`, written once
// where it was found). A family is a surname: a villager's family is the surname of the name its seed makes
// (identity.js makerName, the same hand stampBought gives the things a villager sells), so an old blade made by
// "Hessa Wren" is the Wren family's, and the Wrens living in a village know it.
//   heirloom     a one-of-a-kind found thing (maxStack 1) with a maker and an age before the Rekindling (bought new
//                things are not heirlooms) that has not been returned yet.
//   recognised   hold it near one of that family (HEIR.r): they turn to you, a warm glint and their voice, at most
//                once per HEIR.cool ticks each. No text.
//   returned     sneak-use them holding it (talk.js): they take it home; your standing there rises (deed 'gift' by
//                HEIR.gift and 'answered'), and they press a few emeralds (lumen shards) into your hand.
// Item data goes through helpers only (identityOf, heirloomOf): items are moving to "one kind with properties"
// (src/itemprops.js), so the record may move; this file is the one place that reads it.
import { ITEMS, BY_NAME as B } from '../blocks.js';
import { system } from '../registry.js';
import { topEss } from '../magic/essence.js';
import { makerName } from '../magic/identity.js';
import { deed } from './standing.js';
import { emitRealm } from './state.js';

export const HEIR = { every: 20, r: 6, cool: 2400, gift: 6, answered: 0.5, reward: [2, 5], NEW_AGE: 7 };
// "Hessa Wren" -> "Wren", "Ada of the Ford" -> "of the Ford" (first names are one word)
export const surname = full => { const s = String(full || ''), k = s.indexOf(' '); return k > 0 ? s.slice(k + 1) : ''; };
// the identity record of a stack (identity.js), wherever the item data keeps it
export function identityOf(st) { if (!st) return null; try { return topEss(st)?.i || st.ess?.i || null; } catch { return st.ess?.i || null; } }
// { family, maker, age } for an heirloom stack, else null
export function heirloomOf(st) {
  const d = st && ITEMS[st.id]; if (!d || (d.maxStack || 64) > 1 || st.heir === 'home') return null;
  const i = identityOf(st); if (!i || !i.mk || (i.ag ?? HEIR.NEW_AGE) >= HEIR.NEW_AGE) return null;
  const family = surname(i.mk); return family ? { family, maker: i.mk, age: i.ag } : null;
}
export const familyOf = v => (v && Number.isFinite(v.seed) ? surname(makerName(v.seed >>> 0)) : null);
export const knows = (v, h) => !!h && !!v && familyOf(v) === h.family;

// ---------- recognition ----------
const seen = new Map();   // entity id -> tick it last reacted (bounded: pruned with the list)
export function recognise(g) {
  const p = g.player, h = heirloomOf(p?.held?.()); if (!h || !p.pos) return 0;
  const t = g.ticks | 0; let n = 0;
  for (const e of g.entities?.list || []) {
    const v = e.folk; if (!v || e.dead || v.alive === false) continue;
    const dx = p.pos.x - e.pos.x, dz = p.pos.z - e.pos.z; if (dx * dx + dz * dz > HEIR.r * HEIR.r) continue;
    if (!knows(v, h)) continue;
    const last = seen.get(e.id); if (last !== undefined && t - last < HEIR.cool) continue;
    seen.set(e.id, t); n++;
    e.yaw = Math.atan2(-dx, -dz); if (e.headYaw !== undefined) e.headYaw = e.yaw;
    e.heirSeen = t;                                         // (a gesture hook for the folk AI: they look at what you hold)
    g.particles?.glints?.(e.pos.x, e.pos.y + 2.1, e.pos.z, 0xffc070, 4);
    try { g.audio?.mob?.(e.type, 'idle', Math.sqrt(dx * dx + dz * dz)); } catch { /* headless */ }
  }
  if (seen.size > 64) for (const [k, v] of seen) if (t - v > HEIR.cool) seen.delete(k);
  return n;
}

// ---------- returning (talk.js, sneak-use on folk) ----------
export function returnHeirloom(g, e, st, who = e) {
  const h = heirloomOf(st), v = e?.folk; if (!h || !knows(v, h)) return false;
  const p = g.player; p.consumeHeld(1);
  deed(g, 'gift', HEIR.gift, who); deed(g, 'answered', HEIR.answered, who);
  const [a, b] = HEIR.reward, n = a + ((v.seed >>> 3) % (b - a + 1));
  if (B.lumen_shard !== undefined) { const left = p.give?.(B.lumen_shard, n); if (left) g.entities?.dropItem?.(B.lumen_shard, left, p.pos.x, p.pos.y + 1, p.pos.z); }
  (v.heirlooms ||= []).push(h.maker);
  g.particles?.hearts?.(e.pos.x, e.pos.y + 2.1, e.pos.z, 3);
  g.events?.emit?.('realm', 'heirloom', { family: h.family, maker: h.maker, fid: v.fid, sid: v.sid });
  emitRealm('heirloom', h, v);
  g.ui?.refresh?.();
  return true;
}

export const heirloomSystem = system({
  name: 'realm_heirlooms',
  tick(g) { if ((g.ticks | 0) % HEIR.every === 0 && g.player) recognise(g); },
});
export function resetHeirlooms() { seen.clear(); }
