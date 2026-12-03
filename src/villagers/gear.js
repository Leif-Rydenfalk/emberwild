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
const shadeHex = (c, f) => '#' + [1, 3, 5].map(i => Math.round(parseInt(c.slice(i, i + 2), 16) * f).toString(16).padStart(2, '0')).join('');
// a guard's field pack, hung OUTSIDE the back (+z; the tunic's back face is at z = 3/16), in the mob pixel style built from
// small boxes: a leather sack with a sagging bottom fold, a darker flap with a lip, two straps with metal buckles (the
// armour tier's colour), a side pouch, a rolled blanket tied on top, and shoulder straps down the chest.
// Positions in 1/16 block, model root space. Returns the meshes (the caller parents and tracks them).
export const PACK_PARTS = [
  // [w, h, d, colour, x, y, z]
  [6, 7, 3, '#6a4424', 0, 16.6, 4.7],          // sack
  [6.2, 0.9, 3.2, '#563620', 0, 13.3, 4.7],    // the sagging bottom fold
  [5.4, 0.6, 0.3, '#5a3a20', 0, 15.2, 6.25],   // a crease across the sack face
  [6.4, 2.6, 3.4, '#4a2c16', 0, 19.4, 4.7],    // flap over the top
  [6.4, 2.2, 0.5, '#4a2c16', 0, 17.6, 6.45],   // flap lip hanging down the face
  [1, 4.4, 0.4, '#2a1a0e', -1.8, 16.2, 6.75],  // buckle straps
  [1, 4.4, 0.4, '#2a1a0e', 1.8, 16.2, 6.75],
  [1.4, 1, 0.5, 'metal', -1.8, 15.4, 6.95],    // buckles
  [1.4, 1, 0.5, 'metal', 1.8, 15.4, 6.95],
  [1.4, 3.2, 2.2, '#5a3a1e', 3.7, 15.6, 4.6],  // side pouch
  [1.5, 0.8, 2.4, '#4a2c16', 3.7, 17.2, 4.6],  // its flap
  [7.6, 2.3, 2.3, '#6e6656', 0, 21.4, 5.4],    // rolled blanket on top (clear of the back of the head, z <= 4)
  [0.7, 2.6, 2.6, '#2a1a0e', -2.6, 21.4, 5.4], // its ties
  [0.7, 2.6, 2.6, '#2a1a0e', 2.6, 21.4, 5.4],
  [1, 4.6, 0.5, '#2a1a0e', -2.4, 18.6, -3.9],  // shoulder straps coming down the front, over the plate
  [1, 4.6, 0.5, '#2a1a0e', 2.4, 18.6, -3.9],
];
function backpack(armor) {
  const metal = armor === 'leather' ? '#b08a3a' : (ARMOR_COLOR[armor] || '#b08a3a');
  return PACK_PARTS.map(([w, h, d, c, x, y, z]) => { const m = cube(w, h, d, c === 'metal' ? metal : c); m.position.set(x / 16, y / 16, z / 16); return m; });
}
// a worker's tool is put away indoors and while sitting or asleep (hidden; shown again outside). Guards keep their blade.
export function toolAway(e, away) {
  away = !!away;
  if (e.toolAway === away || e.gear?.armor) return;
  e.toolAway = away;
  for (const part of e.gearParts || []) part.visible = !away;
}
// put the gear on an entity (idempotent: only rebuilt when tier or guard changes); returns true when it changed
export function equip(e, p, guard) {
  const key = gearKey(p, guard);
  if (e.gearKey === key) return false;
  e.gearKey = key;
  const G = GEAR[tierOf(p)];
  e.gear = { tier: tierOf(p), armor: guard ? G.armor : null, tool: guard ? null : G.tool, weapon: guard ? G.weapon : null };
  if (guard) { const st = guardStats(p); if (e.health >= (e.def?.health ?? 20)) e.health = st.health; e.maxHealth = st.health; }
  const m = e.model; if (!m?.head || !m.root) return true;
  const wasAway = e.toolAway; e.toolAway = null;
  for (const part of e.gearParts || []) part.parent?.remove(part);
  const parts = e.gearParts = [];
  const add = (into, mesh) => { into.add(mesh); parts.push(mesh); };
  if (guard && G.armor) {
    const c = ARMOR_COLOR[G.armor];
    const helm = cube(9, 3.5, 9, c); helm.position.y = 7.6 / 16; add(m.head, helm);
    // the breastplate sits ON the chest (a front plate, 1 px proud of the tunic) - the old 5.2-deep cube sat inside the
    // 6-deep body and read as "a bag inside him" (Leif 2026-11-30, report 101533-356); the bag is now a real pack on the back
    // plate and pack ride on the tunic itself (the art rig's body group: scaled with the species and moving with the
    // body); they are laid out in model units, so the body pivot's height comes off. Old box models: the root.
    const into = m.parts?.body || m.inner || m.root, y0 = into === m.parts?.body ? into.position.y * 16 : 0;
    const put = (mesh) => { mesh.position.y -= y0 / 16; add(into, mesh); };
    const plate = cube(8.4, 8, 1, c); plate.position.set(0, 17 / 16, -3.5 / 16); put(plate);
    const rim = cube(8.6, 1, 1, shadeHex(c, 0.7)); rim.position.set(0, 13.4 / 16, -3.6 / 16); put(rim);
    for (const mesh of backpack(G.armor)) put(mesh);
    if (e.dressing) e.dressing.visible = false;            // the helmet replaces the trade's hat
  } else if (e.dressing && e.dressed) e.dressing.visible = true;
  const held = guard ? G.weapon && (G.armor || 'iron') : G.tool;
  if (held) {
    const c = guard ? (ARMOR_COLOR[G.armor] || TOOL_COLOR.iron) : TOOL_COLOR[G.tool];
    const shaft = cube(1, 1, guard ? 12 : 7, guard ? c : '#6a4a2a'); shaft.position.set(3 / 16, 18 / 16, -7 / 16); add(m.root, shaft);
    if (!guard) { const head = cube(3, 1.5, 1.5, c); head.position.set(3 / 16, 18 / 16, -10.5 / 16); add(m.root, head); }
    if (wasAway && !guard) toolAway(e, true);
  }
  return true;
}
