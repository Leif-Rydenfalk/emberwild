// Powered builds: ONE surroundings model for every station (Leif 2026-11-29: "it's dynamic. A shell is what exactly?
// ... Make it dynamic ... It needs to be connected to the power system. A shell but also shelves. The more shelves the
// more powerful it becomes too around it, connected to the same enchanting system ... Machinery." and "keep them as
// ideas, not as law. We must feel what is balanced and fun. And keep the core Minecraft normal.").
//
//  scan      what stands around a station: a 9x7x9 box (dy -2..+4), the run of solid blocks straight up (chimney),
//            the open sky above, and 17 short rays out and up (how enclosed it is). ~700 reads, cached per station.
//            Every block has a ROLE by its name: heat (lava, magma, soul fire, fire), wall (anything solid and full:
//            stone and brick the most, obsidian and forge bricks more, wood and glass a little), shelf (books, potions,
//            relics, crystals, tool racks; walls count from the station's floor up, never the ground under it), smithy (anvils, smithing tables, grindstones), station (other kilns),
//            bellows, cauldron, water, sail (wool), holy, dark, bell. Nearer counts more.
//  strength  a profile per machine (src/works/machines.js) turns the scan and the place's power (polarity.js
//            placeAt: field, home, evil, holy) into one number S 0..1: every term saturates (w x (1 - e^-x/half)),
//            the terms add, the sum saturates again (S = 1 - e^-sum/scale). No pattern is ever required: anything
//            sensible counts somewhat, more of it counts less each time, and a profile's `need` (e.g. something
//            burning by a kiln) keeps the bare classic station at exactly 0.
//  labels    soft names only (Kiln .. Hot kiln .. Forge .. Great furnace .. Legend forge): the index of the last label
//            whose threshold S reaches. The top label takes the place's lean (Hellforge, Sunforge).
//  next      the term with the most to give (what to add next): the book and the station screen show its block.
// Pure (no document, no three.js); node tests drive it with a fake world.
import { BLOCKS } from '../blocks.js';
import { shelfLike } from '../shelflook.js';

export const SCAN = { R: 4, DY0: -2, DY1: 4, UP: 12, SKY: 16, RAY: 5 };
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;

// ---- roles: what one block is to a station (cached per id)
export const ROLE = { NONE: 0, HEAT: 1, WALL: 2, SHELF: 3, SMITHY: 4, STATION: 5, BELLOWS: 6, CAULDRON: 7, WATER: 8, SAIL: 9, HOLY: 10, DARK: 11, BELL: 12 };
// -> { r: role, w: weight, k: sub-kind (heat: lava|magma|soul|fire; shelf: book|potion|relic|crystal|tool; water: src|flow) }
const roles = new Map();
const NONE = { r: 0, w: 0, k: '' };
export function roleOf(id) {
  if (!(id > 0)) return NONE;
  let o = roles.get(id); if (o) return o;
  const d = BLOCKS[id], n = shelfLike(d?.name || '');
  const R = (r, w = 1, k = '') => ({ r, w, k });
  o = /^lava$/.test(n) ? R(ROLE.HEAT, 1, 'lava') : /^lava_(flow|fall)/.test(n) ? R(ROLE.HEAT, 0.7, 'lava')
    : /^magma/.test(n) ? R(ROLE.HEAT, 0.6, 'magma')
    : /^soul_(campfire|brazier|torch|fire|lantern)|^hanging_soul_lantern/.test(n) ? R(ROLE.HEAT, 0.6, 'soul')
    : /^fire_\d|^campfire$|^brazier$/.test(n) ? R(ROLE.HEAT, 0.5, 'fire')
    : n === 'forge_bricks' ? R(ROLE.WALL, 2, 'forge')
    : /^(kiln|blast_kiln|smoke_oven)(_lit)?$/.test(n) ? R(ROLE.STATION, 1)
    : n === 'bellows' ? R(ROLE.BELLOWS, 1)
    : /anvil$|^smithing_table$|^grindstone$/.test(n) ? R(ROLE.SMITHY, 1)
    : /^bookshelf$|^chiseled_bookshelf/.test(n) ? R(ROLE.SHELF, 1, 'book') : n === 'bookshelf_1' ? R(ROLE.SHELF, 0.5, 'book') : n === 'bookshelf_0' ? R(ROLE.SHELF, 0.1, 'book')
    : n === 'potion_shelf' ? R(ROLE.SHELF, 1, 'potion') : n === 'relic_shelf' ? R(ROLE.SHELF, 1, 'relic') : n === 'crystal_shelf' ? R(ROLE.SHELF, 1, 'crystal')
    : /^weapon_rack$|^tool_rack$/.test(n) ? R(ROLE.SHELF, 1, 'tool')
    : /^cauldron|_cauldron$/.test(n) ? R(ROLE.CAULDRON, 1)
    : /^water$/.test(n) ? R(ROLE.WATER, 1, 'src') : /^water_(flow|fall)/.test(n) ? R(ROLE.WATER, 1, 'flow')
    : /(^|_)wool$/.test(n) ? R(ROLE.SAIL, 1)
    : /_bell$|^bell$/.test(n) && !/bluebell/.test(n) ? R(ROLE.BELL, 1)
    : /^(beacon|gold_block|altar_stone|sunshard)$|^lumen_|^candle$|[a-z]_candle$/.test(n) && !/skull/.test(n) ? R(ROLE.HOLY, 1)
    : /^soul_anchor|skull|^bone_|_bone_block$/.test(n) ? R(ROLE.DARK, 1)
    : /obsidian|basalt|blackstone|deepslate/.test(n) && full(d) ? R(ROLE.WALL, 1.3)
    : /brick|^cobblestone$|^cobbled_|^polished_|^stone$|soot_stone|duskstone|tidestone|palestone|cinderstone/.test(n) && full(d) ? R(ROLE.WALL, 1)
    : /_planks$|_log$|_wood$/.test(n) && full(d) ? R(ROLE.WALL, 0.5, 'wood')
    : /glass/.test(n) && !/pane/.test(n) ? R(ROLE.WALL, 0.3, 'glass')
    : full(d) && d.solid !== false && !d.liquid && !d.gravity ? R(ROLE.WALL, 0.4)
    : NONE;
  roles.set(id, o);
  return o;
}
function full(d) { return !!d && (d.shape === undefined || d.shape === 'cube') && d.opaque !== false && !/stairs|slab|wall|pane|fence|door|trapdoor/.test(d.name); }
export const clearRoles = () => roles.clear();
const solidish = r => r === ROLE.WALL || r === ROLE.SHELF || r === ROLE.STATION || r === ROLE.SMITHY || r === ROLE.BELLOWS || r === ROLE.CAULDRON;

// the chimney may stand over the station or anywhere within two (a chimney round the fireplace beside it)
const CHIMNEY_COLS = [];
for (let cz = -2; cz <= 2; cz++) for (let cx = -2; cx <= 2; cx++) if (Math.abs(cx) + Math.abs(cz) <= 2) CHIMNEY_COLS.push([cx, cz]);
// the 17 rays out and up (8 around, 9 above): how much of the view from the station is closed in
const RAYS = [];
for (let dy = 0; dy <= 1; dy++) for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) if ((dx || dz || dy) && !(dy === 0 && !dx && !dz)) RAYS.push([dx, dy, dz]);

// ---- the scan: get(x, y, z) -> block id
export function scanAround(get, x, y, z) {
  const s = { heat: 0, heatAdj: 0, lava: 0, lavaAdj: 0, magma: 0, soul: 0, fire: 0, wall: 0, wood: 0, encl: 0, chimney: 0, sky: 0,
    shelf: 0, book: 0, potion: 0, relic: 0, crystal: 0, tool: 0, smithy: 0, station: 0, bellows: 0, cauldron: 0, water: 0, flow: 0,
    sail: 0, holy: 0, dark: 0, bell: 0, y, n: 0 };
  const R = SCAN.R;
  for (let dy = SCAN.DY0; dy <= SCAN.DY1; dy++) for (let dz = -R; dz <= R; dz++) for (let dx = -R; dx <= R; dx++) {
    if (!dx && !dy && !dz) continue;
    const o = roleOf(get(x + dx, y + dy, z + dz)); if (!o.r) continue;
    const ch = Math.max(Math.abs(dx), Math.abs(dz), dy < 0 ? -dy : 0);
    const near = ch <= 1 ? 1 : ch === 2 ? 0.8 : ch === 3 ? 0.6 : 0.45, adj = ch <= 1 && dy >= -1 && dy <= 1;
    const v = o.w * near;
    switch (o.r) {
      case ROLE.HEAT: s.heat += v; if (adj) s.heatAdj += o.w; s[o.k]++; if (o.k === 'lava' && adj) s.lavaAdj++; break;
      case ROLE.WALL: if (o.k === 'forge') s.heat += 0.15 * near; if (dy < 0) break; s.wall += v; if (o.k === 'wood') s.wood++; break;
      case ROLE.SHELF: s.shelf += v; s[o.k] += o.w; break;
      case ROLE.SMITHY: s.smithy += near; break;
      case ROLE.STATION: s.station += near; break;
      case ROLE.BELLOWS: if (ch <= 2) s.bellows++; break;
      case ROLE.CAULDRON: s.cauldron += near; break;
      case ROLE.WATER: s.water += near; if (o.k === 'flow') s.flow += near; break;
      case ROLE.SAIL: s.sail += near; break;
      case ROLE.HOLY: s.holy += near; break;
      case ROLE.DARK: s.dark += near; break;
      case ROLE.BELL: s.bell++; break;
    }
    s.n++;
  }
  // the chimney: the tallest run of masonry straight above the station or one of its four neighbours
  for (const [cx, cz] of CHIMNEY_COLS) {
    let h = 0;
    for (let dy = 1; dy <= SCAN.UP; dy++) { const o = roleOf(get(x + cx, y + dy, z + cz)); if (o.r === ROLE.WALL && o.w >= 1) h++; else if (h || dy > 2) break; }
    if (h > s.chimney) s.chimney = h;
  }
  // open sky straight above (a windmill wants it)
  for (let dy = 1; dy <= SCAN.SKY; dy++) { const b = get(x, y + dy, z); if (b > 0 && !BLOCKS[b]?.replaceable) break; s.sky = dy; }
  // how closed in: rays that meet a solid thing within reach
  let hit = 0;
  for (const [dx, dy, dz] of RAYS) for (let k = 1; k <= SCAN.RAY; k++) { if (solidish(roleOf(get(x + dx * k, y + dy * k, z + dz * k)).r)) { hit++; break; } }
  s.encl = +(hit / RAYS.length).toFixed(3);
  for (const k of ['heat', 'wall', 'shelf', 'smithy', 'station', 'cauldron', 'water', 'flow', 'sail', 'holy', 'dark']) s[k] = +s[k].toFixed(3);
  return s;
}

// ---- the place's power and lean (polarity.js placeAt record)
// evil and holy ground: what the land is (a sanctum, a held ruin, the Ember Realm, blight) counts in full; what only
// the area field says (a station's own bricks and fire light it) counts half
export function groundOf(place) {
  const ev = place?.evil || 0, ho = place?.holy || 0;
  if (place?.light === undefined) return { ev, ho };
  const net = Math.max(0, (place.light || 0) - (place.dark || 0)), netD = Math.max(0, (place.dark || 0) - (place.light || 0));
  return { ev: ev > netD + 0.01 ? ev : 0.5 * ev, ho: ho > net + 0.01 ? ho : 0.5 * ho };
}
export const placePower = place => { const g = groundOf(place); return clamp(Math.max(0.5 * (place?.mag || 0), place?.home || 0, g.ev, g.ho), 0, 1); };
// the lean of a station: -1 dark .. 1 bright (holy ground and holy things bright; evil ground, skulls, soul fire and
// a lot of lava dark; books and crystals a little bright, relics a little dark)
export function leanAround(s, place = null) {
  const { ev, ho } = groundOf(place);
  const m = (v, k) => Math.min(k, v || 0);
  const things = 0.08 * m(s.holy, 5) - 0.08 * m(s.dark, 5) - 0.06 * m(s.soul, 4) - 0.01 * m(s.lava, 16) - 0.015 * m(s.magma, 6)
    + 0.01 * m(s.book, 10) + 0.03 * m(s.crystal, 5) - 0.02 * m(s.relic, 5) + 0.3 * (s.ppol || 0) * (s.deco || 0);
  return +clamp(ho - ev + things, -1, 1).toFixed(3);
}

// ---- strength: a profile { need?(s), terms: { key: [weight, half, (s) => x?] }, place, scale, labels: [[S, name]], top? }
export function strength(profile, s, place = null) {
  const power = placePower(place), lean = leanAround(s, place);
  const out = { S: 0, sum: 0, power, lean, parts: {}, tier: 0, label: profile.labels[0][1], next: null };
  if (profile.need && !profile.need(s)) { out.next = profile.first || null; return out; }
  let sum = 0, best = -1;
  for (const [k, t] of Object.entries(profile.terms)) {
    const x = t[2] ? t[2](s) : s[k] || 0, sat = 1 - Math.exp(-Math.max(0, x) / t[1]);
    const v = t[0] * sat; out.parts[k] = +v.toFixed(4); sum += v;
    const room = t[0] * (1 - sat) * (t[3] ?? 1); if (room > best) { best = room; out.next = k; }   // t[3]: how easy it is to add (0..1)
  }
  // the place amplifies what is built: its full weight only once the build itself is real (a lone lava block on evil
  // ground is still a hot kiln)
  if (profile.place) { const v = profile.place * power * Math.min(1, sum / (0.5 * (profile.scale || 1))); out.parts.place = +v.toFixed(4); sum += v; }
  out.sum = +sum.toFixed(4);
  out.S = +(1 - Math.exp(-sum / (profile.scale || 1))).toFixed(4);
  out.tier = tierAt(profile, out.S);
  out.label = labelOf(profile, out.S, lean);
  return out;
}
export function tierAt(profile, S) {
  let t = 0;
  for (let i = 1; i < profile.labels.length; i++) if (S > 0 && S >= profile.labels[i][0]) t = i;
  return t;
}
export function labelOf(profile, S, lean = 0) {
  const t = tierAt(profile, S), L = profile.labels;
  if (t === L.length - 1 && profile.top) return lean <= -0.35 ? profile.top[0] : lean >= 0.35 ? profile.top[1] : L[t][1];
  return L[t][1];
}
// how far to the next label: 0..1 (the meter on a station's screen)
export function meterOf(profile, S) {
  const t = tierAt(profile, S), L = profile.labels;
  if (t >= L.length - 1) return 1;
  const a = t ? L[t][0] : 0, b = L[t + 1][0];
  return clamp((S - a) / Math.max(1e-6, b - a), 0, 1);
}

// ---- the cache: one record per station, dropped when a block within reach changes
export class StationCache {
  constructor(ttl = 200, reach = SCAN.R + 1) { this.m = new Map(); this.ttl = ttl; this.reach = reach; }
  key(kind, dim, x, y, z) { return kind + '|' + (dim | 0) + '|' + x + ',' + y + ',' + z; }
  get(kind, dim, x, y, z, now, make) {
    const k = this.key(kind, dim, x, y, z), c = this.m.get(k);
    if (c && now - c.t < this.ttl && !c.dirty) return c.f;
    const f = make(); this.m.set(k, { t: now, f, kind, d: dim | 0, x, y, z });
    if (this.m.size > 4096) this.m.delete(this.m.keys().next().value);
    return f;
  }
  peek(kind, dim, x, y, z) { return this.m.get(this.key(kind, dim, x, y, z))?.f || null; }
  // a block changed: every station whose scan covers it rescans next time
  touch(dim, x, y, z) {
    const R = this.reach;
    for (const c of this.m.values()) if (c.d === (dim | 0) && Math.abs(c.x - x) <= R + 1 && Math.abs(c.z - z) <= R + 1 && y >= c.y + SCAN.DY0 - 1 && y <= c.y + Math.max(SCAN.UP, SCAN.SKY) + 1) c.dirty = true;
  }
  near(dim, x, y, z, r) { const out = []; for (const c of this.m.values()) if (c.d === (dim | 0) && Math.abs(c.x - x) <= r && Math.abs(c.z - z) <= r && Math.abs(c.y - y) <= r) out.push(c); return out; }
  drop(kind, dim, x, y, z) { this.m.delete(this.key(kind, dim, x, y, z)); }
  clear() { this.m.clear(); }
}
