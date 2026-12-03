// What became of a ruin (Leif: "ruins should already be looted, with not much left, and things in bad condition;
// or an evil overlord or monster has taken it over, with so many monsters and powerful weapons of evil inside").
// Every fallen place gets one of two fates, drawn from its id and its distance from spawn:
//   looted - plunderers came: smashed chests (a few worn leftovers, structures.js lootAt thins every chest of a
//            looted place), scattered junk, cold fires and ash
//   evil   - a host holds it: spawner cages through its halls and towers (more and nearer each other far out),
//            corrupted stone in coherent patches, black banners, the lieutenant's lair in the keep with the hoard
//            (loot.js evil_hoard: dark arms darkened by lootAt, elixirs of death); plan.occupied records the
//            garrison posts and the throne in the empire plan's shape (src/empires reads { posts, throne, faction })
// Castles can also be 'occupied' outright (land.js states): built whole in black stone, then held by the host.
import { BY_NAME as B } from '../blocks.js';
import { H, Rand } from './core.js';
import { evilDress } from './evil_decor.js';

export const RUIN_KINDS = new Set(['castle', 'manor', 'village_ruin', 'tower', 'hall', 'ruined_watchtower', 'trail_ruin', 'empire_outpost']);
const MOBS_NEAR = ['crawler', 'bones', 'mirewalker'], MOBS_FAR = ['bones', 'mirewalker', 'voidling', 'crawler'];
// the fate of a fallen place: evil grows likelier with distance (none within ~900 of spawn, up to ~60% far out)
export function fateFor(site, story) {
  if (site.state === 'occupied') return 'evil';
  if (!story || story.living) return null;
  const d = Math.hypot(site.x, site.z), p = Math.max(0, Math.min(0.5, (d - 1500) / 6000));
  return H(site.id | 0, 17, 29, 4111) < p ? 'evil' : 'looted';
}
// danger by distance: how many cages, how strong the lieutenant
export const dangerAt = (x, z) => Math.min(1, Math.hypot(x, z) / 6000);

export function applyFate(plan, site, fate) {
  if (!fate || !plan.story) return plan;
  plan.story.ruin = fate;   // (story.fate is the lore's own word for what happened)
  if (fate === 'evil') evilHold(plan, site); else plunder(plan, site);
  return plan;
}

const roomsOf = plan => (plan.pieces || []).filter(p => p.x1 - p.x0 >= 4 && p.z1 - p.z0 >= 4 && /keep|hall|house|tower|chapel|barracks|cottage|townhouse|tavern|smithy|manor|room|wing|longhouse/.test(p.tag || ''));
const centre = p => [(p.x0 + p.x1) >> 1, p.y0, (p.z0 + p.z1) >> 1];

function plunder(plan, site) {
  const rooms = roomsOf(plan), junk = [B.bone_pile, B.barrel, B.campfire_out, B.gravel, B.charred_planks, B.cobweb].filter(v => v !== undefined);
  rooms.forEach((p, k) => {
    const [cx, y, cz] = centre(p), h = H(site.id | 0, k, 3, 4112);
    plan.op(p.x0, y + 1, p.z0, p.x1, y + 2, p.z1, c => {
      // the smashed chest and its spill: a broken chest where a chest stood, junk round it
      if (h < 0.6 && B.broken_chest !== undefined) c.soft(cx, y + 1, cz, B.broken_chest);
      for (let a = p.x0 + 1; a < p.x1; a++) for (let b = p.z0 + 1; b < p.z1; b++) if (H(a, y, b, (site.id | 0) + 4113) < 0.06) c.soft(a, y + 1, b, junk[Math.floor(H(a, 1, b, 4114) * junk.length)]);
    }, 3);
    if (h < 0.6 && B.broken_chest !== undefined) plan.mark(cx, y + 1, cz, { t: 'chest', table: 'plundered', kind: plan.kind, rotten: true });
  });
}

// the trap's room and floor cell, or null: a few in a hundred evil places with danger >= 0.6, never the keep
export const SIGIL = { minDanger: 0.6, chance: 0.05 };
export function sigilRoom(site, rooms, keep, danger) {
  if (B.dread_sigil === undefined || danger < SIGIL.minDanger || H(site.id | 0, 41, 7, 4130) >= SIGIL.chance) return null;
  const cand = rooms.filter(p => p !== keep); if (!cand.length) return null;
  const p = cand[Math.floor(H(site.id | 0, 42, 7, 4131) * cand.length) % cand.length], [cx, y, cz] = centre(p);
  return [cx + 1, y, cz - 1];   // beside the room's centre (a cage may stand on the centre)
}
function evilHold(plan, site) {
  const rng = new Rand(site.id | 0, 4120, 0), danger = dangerAt(site.x, site.z), rooms = roomsOf(plan);
  const keep = rooms.find(p => /keep/.test(p.tag)) || rooms.slice().sort((a, b) => (b.x1 - b.x0) * (b.z1 - b.z0) - (a.x1 - a.x0) * (a.z1 - a.z0))[0];
  const bb = plan.bb, dark = [B.duskstone_bricks, B.cracked_ashen_bricks ?? B.duskstone_bricks, B.gloomrock ?? B.duskstone_bricks, B.ashen_bricks ?? B.duskstone_bricks].filter(v => v !== undefined);
  const STONY = new Set([B.stone_bricks, B.cracked_stone_bricks, B.mossy_stone_bricks, B.cobblestone, B.mossy_cobblestone, B.bricks, B.sandstone, B.mud_bricks].filter(v => v !== undefined));
  // corruption: coherent patches of the host's black stone through the walls (reads only the voxel it writes)
  if (bb && dark.length) plan.op(bb.x0, bb.y0, bb.z0, bb.x1, bb.y1, bb.z1, c => {
    for (let x = c.x0; x <= c.x1; x++) for (let z = c.z0; z <= c.z1; z++) for (let y = Math.max(c.y0, bb.y0); y <= Math.min(c.y1, bb.y1); y++) {
      if (H(x >> 2, y >> 2, z >> 2, (site.id | 0) + 4121) > 0.35 + (1 - danger) * 0.2) continue;
      const v = c.get(x, y, z); if (STONY.has(v)) c.set(x, y, z, dark[Math.floor(H(x, y, z, 4122) * dark.length)]);
    }
  }, 3);
  // cages through the halls and towers: more far out
  // a castle with planned rooms (castle_rooms.js) puts its cages on a free floor cell of those rooms, never on its furniture or stairs
  const planned = (plan.rooms || []).filter(r => r.open && r.kind !== 'bailey').map(r => ({ x0: r.box.x0 - 1, x1: r.box.x1 + 1, z0: r.box.z0 - 1, z1: r.box.z1 + 1, y0: r.box.y0 - 1, y1: r.box.y1, open: r.open, role: r.role }));
  const cageRooms = planned.length ? planned : rooms;
  const nCage = Math.min(cageRooms.length, 2 + Math.round(danger * 8)), mobs = danger > 0.4 ? MOBS_FAR : MOBS_NEAR, posts = [];
  rng.shuffle(cageRooms.slice()).slice(0, nCage).forEach((p, k) => {
    const [cx, y, cz] = p.open ? [p.open[0], p.open[1] - 1, p.open[2]] : centre(p), mob = mobs[k % mobs.length];
    plan.op(cx, y + 1, cz, cx, y + 1, cz, c => c.set(cx, y + 1, cz, B.spawner_cage ?? B.iron_bars), 3);
    plan.mark(cx, y + 1, cz, { t: 'cage', mob });
    posts.push({ x: cx + 1, y: y + 1, z: cz, tag: k === 0 ? 'captain' : 'guard' });
  });
  // the rift trap (README "Horror monsters" 6): rarely, only where the host is deadliest, one room's floor holds a Dread
  // Sigil that sends whoever steps on it hundreds of blocks down (src/systems/dreadtrap.js)
  const trap = sigilRoom(site, rooms, keep, danger);
  if (trap) { const [tx, ty, tz] = trap; plan.op(tx, ty, tz, tx, ty, tz, c => c.set(tx, ty, tz, B.dread_sigil), 3); plan.mark(tx, ty, tz, { t: 'trap', kind: 'rift' }); }
  // black banners at the corners of the rooms the host holds
  for (const p of rooms.slice(0, 8)) for (const [x, z] of [[p.x0 - 1, p.z0 - 1], [p.x1 + 1, p.z1 + 1]]) plan.op(x, p.y0 + 1, z, x, p.y0 + 4, z, c => { c.soft(x, p.y0 + 3, z, B.banner_sable_x ?? B.black_wool); c.soft(x, p.y0 + 2, z, B.black_wool); }, 3);
  // the lieutenant's lair: the keep's floor, the hoard round it, the throne post
  let throne = null;
  const throneRoom = (plan.rooms || []).find(r => r.role === 'throne' && r.open);
  if (throneRoom) {   // the planned throne room holds the hoard chest and the lieutenant
    const [tx, ty, tz] = throneRoom.open;
    throne = [tx, ty, tz];
    plan.mark(tx, ty, tz, { t: 'spawn', mob: danger > 0.5 ? 'warlord' : 'reaver_captain', boss: true, n: 1 });
    posts.unshift({ x: tx, y: ty, z: tz, tag: 'ruler' });
  } else if (keep) {
    const [cx, y, cz] = centre(keep), n = 2 + Math.round(danger * 2);
    for (let k = 0; k < n; k++) {
      const x = k & 1 ? keep.x1 - 1 : keep.x0 + 1, z = k & 2 ? keep.z1 - 1 : keep.z0 + 1;
      plan.op(x, y + 1, z, x, y + 1, z, c => c.set(x, y + 1, z, B.chest), 3);
      plan.mark(x, y + 1, z, { t: 'chest', table: 'evil_hoard', kind: plan.kind });
    }
    throne = [cx, y + 1, cz];
    plan.mark(cx, y + 1, cz + 1, { t: 'spawn', mob: danger > 0.5 ? 'warlord' : 'reaver_captain', boss: true, n: 1 });
    posts.unshift({ x: cx, y: y + 1, z: cz, tag: 'ruler' });
  }
  evilDress(plan, site, rooms, 0.45 + danger * 0.5);   // bone piles, webs, blood, chains, soul fire, dim light
  plan.occupied = { faction: 'unbelled_host', name: 'the Host', posts, throne, heart: throne, danger: +danger.toFixed(2) };
}
