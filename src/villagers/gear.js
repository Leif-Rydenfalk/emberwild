// What a settlement's prosperity puts in its folk's hands and on its guards (realm.js GEAR tiers), shown on the
// hearthfolk model: a tool in the folded hands of every worker (wood, stone, iron, skycrystal), and on guards a
// helmet, a breastplate and a blade in the colours of their armour tier. No text; the look tells the wealth.
// Server side (no models) it is only the record: e.gear.
import { cube } from '../mobs/hostile.js';
import { GEAR, tierOf, guardStats } from './realm.js';

export const ARMOR_COLOR = { leather: '#8a5a2a', chain: '#9a9aa4', iron: '#d8d8dc', skycrystal: '#5ad8e8' };
export const TOOL_COLOR = { wooden: '#8a6a3a', stone: '#8a8a8a', iron: '#d8d8dc', skycrystal: '#5ad8e8' };
// the look a folk should have: tier and guard
export function gearKey(p, guard) { return tierOf(p) + (guard ? 'g' : 'w'); }
// put the gear on an entity (idempotent: only rebuilt when tier or guard changes); returns true when it changed
export function equip(e, p, guard) {
  const key = gearKey(p, guard);
  if (e.gearKey === key) return false;
  e.gearKey = key;
  const G = GEAR[tierOf(p)];
  e.gear = { tier: tierOf(p), armor: guard ? G.armor : null, tool: guard ? null : G.tool, weapon: guard ? G.weapon : null };
  if (guard) { const st = guardStats(p); if (e.health >= (e.def?.health ?? 20)) e.health = st.health; e.maxHealth = st.health; }
  const m = e.model; if (!m?.head || !m.root) return true;
  for (const part of e.gearParts || []) part.parent?.remove(part);
  const parts = e.gearParts = [];
  const add = (into, mesh) => { into.add(mesh); parts.push(mesh); };
  if (guard && G.armor) {
    const c = ARMOR_COLOR[G.armor];
    const helm = cube(9, 3.5, 9, c); helm.position.y = 7.6 / 16; add(m.head, helm);
    const plate = cube(8.8, 9, 5.2, c); plate.position.set(0, 18.5 / 16, 0); add(m.root, plate);
    if (e.dressing) e.dressing.visible = false;            // the helmet replaces the trade's hat
  } else if (e.dressing && e.dressed) e.dressing.visible = true;
  const held = guard ? G.weapon && (G.armor || 'iron') : G.tool;
  if (held) {
    const c = guard ? (ARMOR_COLOR[G.armor] || TOOL_COLOR.iron) : TOOL_COLOR[G.tool];
    const shaft = cube(1, 1, guard ? 12 : 7, guard ? c : '#6a4a2a'); shaft.position.set(3 / 16, 18 / 16, -7 / 16); add(m.root, shaft);
    if (!guard) { const head = cube(3, 1.5, 1.5, c); head.position.set(3 / 16, 18 / 16, -10.5 / 16); add(m.root, head); }
  }
  return true;
}
