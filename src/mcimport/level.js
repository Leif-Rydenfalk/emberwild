// level.dat, player data and block entities (classic NBT) -> Emberwild world meta, player and
// block-entity records. Pure functions (no DOM).
import { BY_NAME, ITEMS } from '../blocks.js';
import { mapItem, enchantKey } from './blockmap.js';
import { legacyItem } from './legacy.js';

export const DIM_OF = { 'minecraft:overworld': 0, 'minecraft:the_nether': 1, 'minecraft:the_end': 2, '0': 0, '-1': 1, '1': 2 };
export const DY = [64, 0, 0];   // y shift per realm: the classic overworld (-64..320) lands on 0..384
export const GAME_MODE = ['survival', 'creative', 'survival', 'creative'];   // adventure -> survival, spectator -> creative

const str = (v) => v === undefined || v === null ? undefined : String(v);
export function readLevel(root) {
  const d = root.Data || root;
  const ver = d.Version || {};
  const seed = d.WorldGenSettings?.seed ?? d.RandomSeed ?? 0n;
  const sp = d.spawn?.pos;   // 1.21.5+: spawn { pos: [I; x, y, z], dimension }
  return {
    name: str(d.LevelName) || 'Imported World', dataVersion: d.DataVersion ?? 0, version: str(ver.Name) || (d.version === 19133 ? 'Anvil (<=1.12)' : 'unknown'),
    seed: String(seed), time: Number(d.DayTime ?? d.Time ?? 0n) % 24000, ticks: Number(d.Time ?? 0n),
    mode: GAME_MODE[d.GameType ?? 0] || 'survival', hardcore: !!d.hardcore,
    spawn: sp ? [sp[0], sp[1], sp[2]] : [d.SpawnX ?? 0, d.SpawnY ?? 64, d.SpawnZ ?? 0],
    player: d.Player || null,
  };
}

// ---------- items ----------
const textOf = (v) => {
  if (v === undefined || v === null) return '';
  if (typeof v === 'object') return v.text ?? (Array.isArray(v.extra) ? v.extra.map(textOf).join('') : '') ?? '';
  const s = String(v);
  if (s[0] === '{' || s[0] === '"' || s[0] === '[') { try { const j = JSON.parse(s); return typeof j === 'string' ? j : Array.isArray(j) ? j.map(textOf).join('') : textOf(j); } catch { return s; } }
  return s;
};
function enchants(list) {
  if (!list) return null;
  const out = {};
  if (Array.isArray(list)) for (const e of list) { const k = typeof e.id === 'number' ? LEGACY_ENCH[e.id] : enchantKey(String(e.id)); if (k) out[k] = Math.max(out[k] || 0, +e.lvl || 1); }
  else { const lv = list.levels || list; for (const k in lv) if (typeof lv[k] === 'number') out[enchantKey(k)] = lv[k]; }
  return Object.keys(out).length ? out : null;
}
const LEGACY_ENCH = { 0: 'warding', 1: 'emberward', 2: 'featherstep', 3: 'blastward', 4: 'shaftward', 5: 'gills', 6: 'tidehand', 7: 'bramblehide', 8: 'tidestride', 9: 'rimewalk', 10: 'clinging',
  16: 'keen', 17: 'gravebane', 18: 'chitinbane', 19: 'thrust', 20: 'flamebrand', 21: 'spoils', 22: 'widearc', 32: 'swiftdig', 33: 'gentlehand', 34: 'endurance', 35: 'bounty',
  48: 'power', 49: 'recoil', 50: 'flame', 51: 'boundless', 61: 'deepluck', 62: 'lurecall', 70: 'rekindle', 71: 'fading' };

export const itemStats = { stacks: 0, curios: 0 };
// one classic item compound -> Emberwild stack { id, n, dmg?, ench?, name?, banner?, mc? } or null
export function convertStack(it) {
  if (!it || !it.id) return null;
  let name = String(it.id);
  const tag = it.tag, comp = it.components;
  if (it.Damage !== undefined) name = legacyItem(name, it.Damage);   // <= 1.12: the variant (wool colour ...) or a tool's wear
  const n = Math.max(1, Math.min(255, Number(it.count ?? it.Count ?? 1)));
  const m = mapItem(name);
  const st = { id: m.id, n };
  const def = ITEMS[m.id];
  if (def && n > (def.maxStack || 64)) st.n = def.maxStack || 64;
  const dmg = comp?.['minecraft:damage'] ?? tag?.Damage ?? (def?.durability ? it.Damage : undefined);
  if (dmg && def?.durability) st.dmg = Math.min(def.durability - 1, Number(dmg));
  else if (def?.durability) st.dmg = 0;
  const ench = enchants(comp?.['minecraft:enchantments'] ?? comp?.['minecraft:stored_enchantments'] ?? tag?.Enchantments ?? tag?.StoredEnchantments ?? tag?.ench);
  if (ench) st.ench = ench;
  const nm = comp?.['minecraft:custom_name'] ?? tag?.display?.Name;
  if (nm) st.name = textOf(nm);
  if (m.banner) st.banner = m.banner;
  if (m.curio) { st.mc = name; itemStats.curios++; }
  const inner = comp?.['minecraft:container'] ?? tag?.BlockEntityTag?.Items;
  if (Array.isArray(inner) && inner.length) st.contents = inner.map(e => ({ slot: e.slot ?? e.Slot, stack: convertStack(e.item ?? e) })).filter(e => e.stack);
  itemStats.stacks++;
  return st;
}
// a list of { Slot, ...item } into an array of `size` slots (slot offset subtracted)
export function slotList(list, size, offset = 0) {
  const out = new Array(size).fill(null), extra = [];
  for (const e of list || []) {
    const st = convertStack(e.item ?? e), s = (e.Slot ?? e.slot ?? 0) - offset;
    if (!st) continue;
    if (s >= 0 && s < size && !out[s]) out[s] = st; else extra.push(st);
  }
  return { slots: out, extra };
}

// ---------- player ----------
// classic player NBT -> { player (Emberwild serialize() shape), dim, ender: [stacks], extra: [stacks] }
export function convertPlayer(p, levelMode) {
  const pos = p.Pos || [0, 80, 0], rot = p.Rotation || [0, 0];
  let dim = DIM_OF[String(p.Dimension ?? 0)] ?? 0;
  const inv = new Array(36).fill(null), armor = [null, null, null, null], offhand = [null], extra = [];
  for (const e of p.Inventory || []) {
    const st = convertStack(e); if (!st) continue;
    const s = e.Slot;
    if (s >= 0 && s < 36) inv[s] = st;
    else if (s >= 100 && s <= 103) armor[3 - (s - 100)] = st;   // 100 boots .. 103 helmet; ours 0 helmet .. 3 boots
    else if (s === -106) offhand[0] = st;
    else extra.push(st);
  }
  const eq = p.equipment;   // 1.21.5+
  if (eq) {
    const put = (k, i) => { if (eq[k]) { const st = convertStack(eq[k]); if (st) { if (armor[i]) extra.push(armor[i]); armor[i] = st; } } };
    put('head', 0); put('chest', 1); put('legs', 2); put('feet', 3);
    if (eq.offhand) { const st = convertStack(eq.offhand); if (st) offhand[0] = st; }
  }
  const ender = (p.EnderItems || []).map(e => convertStack(e)).filter(Boolean);
  const mode = p.playerGameType !== undefined ? GAME_MODE[p.playerGameType] || 'survival' : levelMode || 'survival';
  const level = p.XpLevel ?? 0, prog = p.XpP ?? 0;
  const xpNeed = l => l < 16 ? 2 * l + 7 : l < 31 ? 5 * l - 38 : 9 * l - 158;
  const resp = p.respawn?.pos || (p.SpawnX !== undefined ? [p.SpawnX, p.SpawnY, p.SpawnZ] : null);
  const respDim = p.respawn ? DIM_OF[String(p.respawn.dimension)] ?? 0 : DIM_OF[String(p.SpawnDimension ?? 'minecraft:overworld')] ?? 0;
  const player = {
    pos: [pos[0], pos[1] + DY[dim], pos[2]], yaw: Math.PI - (rot[0] || 0) * Math.PI / 180, pitch: -(rot[1] || 0) * Math.PI / 180,
    health: Math.max(1, Math.min(20, Math.round(p.Health ?? 20))), food: p.foodLevel ?? 20, sat: p.foodSaturationLevel ?? 5,
    xp: Math.floor(prog * xpNeed(level)), level, inv, armor, offhand, known: [], tried: {}, knownEnch: [], fx: {}, sel: p.SelectedItemSlot ?? 0,
    mode, spawn: resp && respDim === 0 ? [resp[0] + 0.5, resp[1] + DY[0], resp[2] + 0.5] : null, flying: !!p.abilities?.flying,
  };
  return { player, dim, ender, extra };
}

// ---------- block entities ----------
const LEGACY_BE = { Trap: 'dispenser', Cauldron: 'brewing_stand', RecordPlayer: 'jukebox', MobSpawner: 'mob_spawner', EnderChest: 'ender_chest', Music: 'noteblock' };
const CHESTLIKE = /^(minecraft:)?(chest|trapped_chest|barrel|shulker_box|hopper|dispenser|dropper|ender_chest|(\w+_)?copper_chest)$/;
const KILNS = { furnace: 'kiln', blast_furnace: 'blast_kiln', smoker: 'smoke_oven' };
// one block entity (y already shifted) -> [key, record, kind] or null. kind: 'be' (game.blockEntities)
// or 'decor' (wp7.decor records: signs, banners, pots)
export function convertBlockEntity(b, dim, decorAt) {
  let id = String(b.id || '').replace(/^minecraft:/, '');
  id = LEGACY_BE[id] ?? (/^[A-Z]/.test(id) ? id.replace(/([a-z])([A-Z])/g, '$1_$2').toLowerCase() : id);   // <= 1.10 ids ('Chest', 'Trap')
  id = id.replace(/^\w+?_?shulker_box$/, 'shulker_box');
  const key = `${dim}:${b.x},${b.y},${b.z}`;
  const items = b.Items;
  if (CHESTLIKE.test(id) || /shulker_box$/.test(id)) {
    const { slots, extra } = slotList(items, 27);
    for (const st of extra) { const i = slots.indexOf(null); if (i >= 0) slots[i] = st; }
    return [key, { type: 'chest', items: slots }, 'be'];
  }
  if (KILNS[id]) {
    const { slots } = slotList(items, 3);
    return [key, { type: KILNS[id], slots, burn: 0, burnMax: 0, progress: 0, xp: 0 }, 'be'];
  }
  if (id === 'brewing_stand') { const { slots } = slotList(items, 5); return [key, { type: 'brewing', slots, fuel: b.Fuel ?? 0, brew: 0, ingId: 0 }, 'be']; }
  const dec = decorAt?.get(key);
  if ((id === 'sign' || id === 'hanging_sign') && dec) {
    const lines = b.front_text?.messages || [b.Text1, b.Text2, b.Text3, b.Text4];
    return [key, { kind: 'sign', a: dec.a, yaw: dec.rot ? -dec.rot * Math.PI / 8 : 0, item: dec.item ?? BY_NAME.sign, text: lines.map(l => textOf(l).slice(0, 15)) }, 'decor'];
  }
  if (id === 'banner' && dec) {
    const pats = (b.patterns || b.Patterns || []).map(pt => [PATTERN[String(pt.pattern ?? pt.Pattern).replace(/^minecraft:/, '')] || 'stripe_h', typeof (pt.color ?? pt.Color) === 'number' ? DYE16[pt.Color] : String(pt.color)]);
    return [key, { kind: 'banner', a: dec.a, yaw: dec.rot ? -dec.rot * Math.PI / 8 : 0, item: BY_NAME.banner, banner: { base: dec.color, layers: pats.slice(0, 6) } }, 'decor'];
  }
  if (id === 'jukebox' && (b.RecordItem || b.item)) { const st = convertStack(b.RecordItem || b.item); return st ? [key, { kind: 'jukebox', disc: st.id }, 'decor'] : null; }
  if (id === 'lectern' && b.Book) { const st = convertStack(b.Book); return st ? [key, { type: 'chest', items: [st, ...new Array(26).fill(null)] }, 'be'] : null; }
  return null;
}
const DYE16 = ['white', 'orange', 'magenta', 'light_blue', 'yellow', 'lime', 'pink', 'gray', 'light_gray', 'cyan', 'purple', 'blue', 'brown', 'green', 'red', 'black'];
const PATTERN = {
  stripe_center: 'stripe_v', cs: 'stripe_v', stripe_middle: 'stripe_h', ms: 'stripe_h', cross: 'cross', cr: 'cross', straight_cross: 'cross', sc: 'cross', border: 'border', bo: 'border',
  curly_border: 'border', cbo: 'border', triangle_bottom: 'chevron', bt: 'chevron', triangle_top: 'chevron', tt: 'chevron', chevron: 'chevron', half_horizontal: 'half_top', hh: 'half_top',
  stripe_top: 'half_top', ts: 'half_top', circle: 'circle', mc: 'circle', rhombus: 'circle', mr: 'circle', flower: 'rune', flo: 'rune', creeper: 'rune', cre: 'rune', skull: 'rune', sku: 'rune',
  mojang: 'rune', moj: 'rune', globe: 'rune', glb: 'rune', piglin: 'rune', pig: 'rune', flow: 'rune', guster: 'rune', diagonal_left: 'diagonal', ld: 'diagonal', diagonal_right: 'diagonal', rd: 'diagonal',
  diagonal_up_left: 'diagonal', diagonal_up_right: 'diagonal', base: 'fill', gradient: 'half_top', gra: 'half_top', bricks: 'border', bri: 'border',
};

// keep both inventories: Leif's current Emberwild items stay where they are; classic items go into
// free slots (their own slot when it is free); whatever does not fit is returned for a chest at spawn.
export function mergeInventories(current, imported) {
  const p = imported.player, over = [...imported.extra, ...imported.ender];
  if (!current) return { player: p, overflow: over };
  const inv = current.inv.map(s => s && { ...s }), armor = (current.armor || [null, null, null, null]).slice(), off = (current.offhand || [null]).slice();
  const place = (st, pref) => { if (pref !== undefined && !inv[pref]) { inv[pref] = st; return; } const i = inv.indexOf(null); if (i >= 0) inv[i] = st; else over.push(st); };
  p.inv.forEach((st, i) => st && place(st, i));
  p.armor.forEach((st, i) => { if (!st) return; if (!armor[i]) armor[i] = st; else place(st); });
  if (p.offhand[0]) { if (!off[0]) off[0] = p.offhand[0]; else place(p.offhand[0]); }
  const player = Object.assign({}, p, { inv, armor, offhand: off, known: current.known || [], knownEnch: current.knownEnch || [], tried: current.tried || {} });
  if ((current.level || 0) > p.level) { player.level = current.level; player.xp = current.xp; }
  return { player, overflow: over };
}

// ---------- entities: item frames and paintings (decor anchors + wp7.decor records) ----------
// classic Facing for frames (1.13+): 0 down, 1 up, 2 north, 3 south, 4 west, 5 east; 2D facing (paintings, and
// frames before 1.13): 0 south, 1 west, 2 north, 3 east. Our anchors: 0 +x, 1 -x, 2 +z, 3 -z wall normals, 4 floor.
const A3 = [4, 4, 3, 2, 1, 0], A2 = [2, 1, 3, 0];
const hash = (s) => { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return (h >>> 0) % 1000000; };
// -> { key, rec, at: [x, y, z, anchor] } or null (dy already applied by the caller through `dy`)
export function convertEntity(e, dim, dv, dy) {
  const id = String(e.id || '').replace(/^minecraft:/, '');
  const frame = /^(item_frame|glow_item_frame|ItemFrame)$/.test(id), painting = /^(painting|Painting)$/.test(id);
  if (!frame && !painting) return null;
  const bp = e.block_pos, x = bp ? bp[0] : e.TileX, y0 = bp ? bp[1] : e.TileY, z = bp ? bp[2] : e.TileZ;
  if (x === undefined || y0 === undefined || z === undefined) return null;
  const y = y0 + dy;
  let a;
  if (frame && dv >= 1444) a = A3[e.Facing ?? e.facing ?? 3] ?? 2;
  else a = A2[e.facing ?? e.Facing ?? e.Direction ?? 0] ?? 2;
  const key = `${dim}:${x},${y},${z}`;
  if (frame) {
    const held = e.Item ? convertStack(e.Item) : null;
    return { key, rec: { kind: 'frame', a, yaw: 0, item: BY_NAME.item_frame, held: held ? { id: held.id, n: 1, ench: held.ench, dmg: held.dmg } : null, rot: e.ItemRotation ?? 0, glow: id.startsWith('glow') || undefined }, at: [x, y, z, a] };
  }
  if (a === 4) return null;
  const motive = String(e.variant ?? e.Motive ?? e.Variant ?? 'kebab');
  return { key, rec: { kind: 'painting', a, yaw: 0, item: BY_NAME.painting, seed: hash(motive), motive }, at: [x, y, z, a] };
}
