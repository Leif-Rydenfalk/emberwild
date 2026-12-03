// WP7 decoration and block behaviour: trapdoors, gates, signs, banners and the loom, item frames, paintings,
// armour stands, flower pots, the jukebox and its discs, hives and honey, the brush (archaeology), copper aging
// with wax and scrape, concrete powder setting. Pure helpers are exported for node tests; everything that
// touches three.js or the DOM runs only through the game object at runtime (game.THREE, game.scene, document).
import { BLOCKS, ITEMS, BY_NAME as B } from './blocks.js';
import { system, BE_TYPES, BE_TICK, UI_SCREENS } from './registry.js';
import { COLORS, HEX, trapToggle, gateToggle, gatePlace, facingIndex, normalToAnchor, oxidizeStep, scrapeStep, powderSets } from './building.js';

// ---------------------------------------------------------------- pure helpers
export const dkey = (dim, x, y, z) => `${dim}:${x},${y},${z}`;
export const hash = (x, y, z, s = 0) => { let h = (x * 374761393 + y * 668265263 + z * 2147483647 + s * 1274126177) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };

// banners: base colour plus up to 6 [pattern, colour] layers
export const PATTERNS = ['fill', 'stripe_v', 'stripe_h', 'cross', 'border', 'chevron', 'half_top', 'circle', 'rune', 'diagonal'];
export const PATTERN_GLYPH = { fill: '■', stripe_v: '┃', stripe_h: '━', cross: '✕', border: '▢', chevron: '⌃', half_top: '▀', circle: '●', rune: 'ᛟ', diagonal: '◩' };
export const MAX_LAYERS = 6;
export function patternHit(p, x, y, w, h) {
  const u = (x + 0.5) / w, v = (y + 0.5) / h;
  switch (p) {
    case 'fill': return true;
    case 'stripe_v': return u > 0.36 && u < 0.64;
    case 'stripe_h': return v > 0.42 && v < 0.58;
    case 'cross': return Math.abs(u - v) < 0.12 || Math.abs(1 - u - v) < 0.12;
    case 'border': return u < 0.14 || u > 0.86 || v < 0.08 || v > 0.92;
    case 'chevron': return v > 0.7 - Math.abs(u - 0.5) * 0.6 && v < 0.86 - Math.abs(u - 0.5) * 0.6;
    case 'half_top': return v < 0.5;
    case 'circle': return Math.hypot((u - 0.5) * w / h * 2, v - 0.45) < 0.18;
    case 'rune': return (Math.abs(u - 0.5) < 0.08 && v > 0.2 && v < 0.8) || (Math.abs(Math.abs(u - 0.5) - (v - 0.2)) < 0.07 && v < 0.5);
    case 'diagonal': return u > v;
  }
  return false;
}
// colour name per pixel, row-major
export function bannerPixels(banner, w = 10, h = 20) {
  const out = new Array(w * h).fill(banner?.base || 'white');
  for (const [p, c] of (banner?.layers || []).slice(0, MAX_LAYERS)) for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (patternHit(p, x, y, w, h)) out[y * w + x] = c;
  return out;
}
export function applyLayer(banner, pattern, color) {
  const b = { base: banner?.base || 'white', layers: (banner?.layers || []).slice() };
  if (!PATTERNS.includes(pattern) || !COLORS.includes(color)) return null;
  if (pattern === 'fill' && !b.layers.length) { b.base = color; return b; }
  if (b.layers.length >= MAX_LAYERS) return null;
  b.layers.push([pattern, color]);
  return b;
}

// jukebox: each disc is a seeded tune (our own: modal scales, a slow ancient pulse)
const SCALES = [[0, 3, 5, 7, 10], [0, 2, 3, 7, 8], [0, 2, 4, 7, 9], [0, 1, 5, 7, 8]];
const ROOTS = [196, 220, 174.6, 246.9];
export function discTune(disc, bars = 8) {
  const sc = SCALES[disc % 4], root = ROOTS[disc % 4], notes = [];
  let t = 0, deg = 0;
  for (let i = 0; i < bars * 4; i++) {
    const r = hash(disc, i, 7, 99);
    deg = Math.max(-2, Math.min(9, deg + (r < 0.35 ? -1 : r < 0.7 ? 1 : r < 0.85 ? 2 : -2)));
    const oct = Math.floor(deg / sc.length), semis = sc[((deg % sc.length) + sc.length) % sc.length] + 12 * oct;
    const dur = hash(disc, i, 3, 5) < 0.25 ? 1 : 0.5;
    notes.push([t, root * 2 ** (semis / 12), dur * 0.9]);
    if (i % 4 === 0) notes.push([t, root / 2 * 2 ** (sc[(i / 4) % sc.length] / 12), 1.8]);   // drone
    t += dur;
  }
  return { notes, length: t };
}

// archaeology: what a brushed loose block gives, deterministic by place and seed
export const BRUSH_LOOT = [['potsherd', 40], ['old_coin', 18], ['keeper_token', 10], ['faded_letter', 10], ['lens_shard', 8], ['skycrystal', 3], ['tarnished_key', 3], ['disc_hush', 2], ['disc_coin', 2], ['gold_ingot', 4]];
export const BRUSH_STROKES = 4;
export function brushLoot(seed, x, y, z) {
  const tot = BRUSH_LOOT.reduce((a, [, w]) => a + w, 0);
  let r = hash(x, y, z, seed) * tot;
  for (const [n, w] of BRUSH_LOOT) { if ((r -= w) < 0) return B[n] ?? B.potsherd; }
  return B.potsherd;
}

// hive: honey 0-5; one level per ~1-2 minutes while loaded
export const HONEY_MAX = 5, HONEY_CHANCE = 1 / 1800;

// ---------------------------------------------------------------- state
export const DECOR = new Map();   // dkey -> { kind, a, ...data }
export const WAXED = new Set();   // dkey of waxed copper
const brushing = new Map();       // dkey -> strokes
const meshes = new Map();         // dkey -> THREE.Object3D (main thread only)
let group = null, meshDim = null;
const playing = new Map();        // dkey -> { until }

export function markDirty(k) { const m = meshes.get(k); if (m) { group?.remove(m); meshes.delete(k); } }   // (exported: a frame another package changes, src/realm/wantwall.js)

// ---------------------------------------------------------------- interaction helpers (runtime)
// what main.js would have done with the targeted block if the held item had no onUse
export function interact(game, hit, stack) {
  if (!hit || game.player.sneak) return false;
  const hd = hit.def;
  if (hd.onUse) { hd.onUse({ x: hit.x, y: hit.y, z: hit.z, game, stack }); game.swing = 6; return true; }
  if (hd.door) { game.toggleDoor(hit.x, hit.y, hit.z); game.swing = 6; return true; }
  if (hd.ui) { game.openBlockUI(hd, hit.x, hit.y, hit.z); return true; }
  return false;
}
// place block `id` against `hit` like main.js use() does; returns [x,y,z] or null
export function placeAt(game, hit, id) {
  const w = game.world, p = game.player;
  let x = hit.x + hit.n[0], y = hit.y + hit.n[1], z = hit.z + hit.n[2];
  if (hit.def.replaceable && !hit.def.liquid) { x = hit.x; y = hit.y; z = hit.z; }
  const cur = w.get(x, y, z);
  if (cur < 0 || !BLOCKS[cur]?.replaceable) return null;
  const d = BLOCKS[id];
  if (d.solid && d.shape !== 'cross') {
    const ov = (ex, ey, ez, hw, h) => x < ex + hw && x + 1 > ex - hw && y < ey + h && y + 1 > ey && z < ez + hw && z + 1 > ez - hw;
    if (ov(p.pos.x, p.pos.y, p.pos.z, p.w / 2, p.h)) return null;
    for (const e of game.entities.list) if (ov(e.pos.x, e.pos.y, e.pos.z, e.w / 2, e.h)) return null;
  }
  for (const f of game.mods?.hooks?.place || []) if (f(x, y, z, id) === false) return null;
  w.set(x, y, z, id);
  game.audio?.place(d.sound); p.consumeHeld(); game.swing = 6;
  d.onPlace?.({ x, y, z, game });
  return [x, y, z];
}
const isHeld = ctx => 'hit' in ctx;
// a block with world behaviour `world(ctx)`; when held, it places `place(ctx)` (default its own id)
function usable(id, world, place) {
  return function (ctx) {
    if (isHeld(ctx)) { if (interact(ctx.game, ctx.hit, ctx.stack) || !ctx.hit) return; placeAt(ctx.game, ctx.hit, place ? place(ctx) : id); return; }
    world(ctx);
  };
}
const facing = game => { const fx = -Math.sin(game.player.yaw), fz = -Math.cos(game.player.yaw); return { fx, fz, xMajor: Math.abs(fx) > Math.abs(fz) }; };
const drop = (game, id, n, x, y, z, extra) => { if (game.player.mode !== 'creative') game.entities.dropItem(id, n, x + 0.5, y + 0.5, z + 0.5, extra); };
const give = (game, s) => { const left = game.player.give(s.id, s.n, s.banner || s.ench ? { banner: s.banner, ench: s.ench, dmg: s.dmg } : null); if (left && game.stash?.([{ ...s, n: left }])) return; if (left) game.entities.dropItem(s.id, left, game.player.pos.x, game.player.pos.y + 1, game.player.pos.z); };

// ---------------------------------------------------------------- behaviours
export function attachBehaviours() {
  const ids = Object.values(B).filter(id => BLOCKS[id]);
  for (const id of ids) {
    const d = BLOCKS[id];
    if (d.trapdoor) d.onUse = usable(d.trapdoor.base, ({ x, y, z, game }) => {
      const { fx, fz } = facing(game); game.world.set(x, y, z, trapToggle(game.world.get(x, y, z), facingIndex(fx, fz))); game.audio?.play('door');
    });
    if (d.gate) d.onUse = usable(d.gate.base, ({ x, y, z, game }) => { game.world.set(x, y, z, gateToggle(game.world.get(x, y, z))); game.audio?.play('door'); },
      ({ game }) => gatePlace(d.gate.base, facing(game).xMajor));
    if (d.anchor !== undefined) { d.onUse = anchorUse; d.onBreak = decorBreak; }
    if (d.pot) { d.onUse = usable(id, potUse); d.onBreak = decorBreak; }
    if (d.jukebox) { d.onUse = usable(id, jukeboxUse); d.onBreak = decorBreak; }
    if (d.hive) { d.onUse = usable(id, hiveUse); d.onPlace = ({ x, y, z, game }) => game.blockEntity(x, y, z, 'hive'); }
    if (d.copper !== undefined) d.onBreak = ({ x, y, z, game }) => { WAXED.delete(dkey(game.world.dim, x, y, z)); };
  }
  for (const id of Object.keys(ITEMS)) {
    const d = ITEMS[id];
    if (d.decor) d.onUse = decorItemUse;
    if (d.name === 'brush') d.onUse = brushUse;
    if (d.name === 'honeycomb') d.onUse = waxUse;
    if (d.tool === 'axe' && !d.isBlock) { const prev = d.onUse; d.onUse = (ctx) => { if (scrapeUse(ctx)) return; if (prev) return prev(ctx); interact(ctx.game, ctx.hit, ctx.stack); }; }
  }
}

function decorItemUse({ game, hit, stack }) {
  if (!hit) return;
  if (interact(game, hit, stack)) return;
  const kind = ITEMS[stack.id].decor, a = normalToAnchor(hit.n);
  if (a < 0) return;
  if ((kind === 'frame' || kind === 'painting') && a === 4) return;
  if (kind === 'stand' && a !== 4) return;
  const base = B.decor_anchor_0; if (base === undefined) return;
  const pos = placeAt(game, hit, base + a); if (!pos) return;
  const [x, y, z] = pos, k = dkey(game.world.dim, x, y, z);
  const rec = { kind, a, yaw: game.player.yaw, item: stack.id };
  if (kind === 'sign') rec.text = ['', '', '', ''];
  if (kind === 'banner') rec.banner = stack.banner || { base: ITEMS[stack.id]?.bannerBase || 'white', layers: [] };   // dyed banners carry their base colour
  if (kind === 'painting') rec.seed = (hash(x, y, z, game.seed) * 1e6) | 0;
  if (kind === 'stand') rec.armor = [null, null, null, null];
  if (kind === 'frame') { rec.item = stack.id; rec.held = null; rec.rot = 0; }
  DECOR.set(k, rec); markDirty(k);
  if (kind === 'sign') signScreen(game, rec, k);
}
function anchorUse(ctx) {
  const { x, y, z, game } = ctx; if (isHeld(ctx)) return;
  const k = dkey(game.world.dim, x, y, z), rec = DECOR.get(k), p = game.player; if (!rec) return;
  const s = p.held();
  if (rec.kind === 'frame') {
    if (rec.held) rec.rot = (rec.rot + 1) % 8;
    else if (s) { rec.held = { id: s.id, n: 1, ench: s.ench, dmg: s.dmg }; p.consumeHeld(); }
    game.audio?.play('click');
  } else if (rec.kind === 'stand') {
    const d = s && ITEMS[s.id];
    if (d?.armor) { const slot = d.armor.slot, old = rec.armor[slot]; rec.armor[slot] = { ...s, n: 1 }; p.inv[p.sel] = old; game.ui?.refresh(); }
    else if (!s) { for (let i = 0; i < 4; i++) if (rec.armor[i]) { give(game, rec.armor[i]); rec.armor[i] = null; } }
  } else if (rec.kind === 'sign') signScreen(game, rec, k);
  markDirty(k);
}
function decorBreak({ x, y, z, game }) {
  const k = dkey(game.world.dim, x, y, z), rec = DECOR.get(k);
  if (!rec) return;
  if (rec.town) { DECOR.delete(k); playing.delete(k); markDirty(k); return; }   // a town's want-wall frame shows what the town lacks; breaking it gives nothing (src/realm/wantwall.js)
  if (rec.item && rec.kind !== 'pot' && rec.kind !== 'jukebox') drop(game, rec.item, 1, x, y, z, rec.banner ? { banner: rec.banner } : null);
  if (rec.held) drop(game, rec.held.id, 1, x, y, z, rec.held.ench ? { ench: rec.held.ench } : null);
  for (const a of rec.armor || []) if (a) drop(game, a.id, 1, x, y, z, a.ench || a.dmg ? { ench: a.ench, dmg: a.dmg } : null);
  if (rec.plant) drop(game, rec.plant, 1, x, y, z);
  if (rec.disc) drop(game, rec.disc, 1, x, y, z);
  DECOR.delete(k); playing.delete(k); markDirty(k);
}
function potUse({ x, y, z, game }) {
  const k = dkey(game.world.dim, x, y, z), p = game.player, s = p.held(), rec = DECOR.get(k) || { kind: 'pot' };
  const d = s && ITEMS[s.id];
  if (!rec.plant && d?.isBlock && (d.shape === 'cross' || d.name.endsWith('sapling'))) { rec.plant = s.id; p.consumeHeld(); DECOR.set(k, rec); }
  else if (rec.plant && !s) { p.give(rec.plant, 1); rec.plant = null; DECOR.set(k, rec); }
  markDirty(k);
}
function jukeboxUse({ x, y, z, game }) {
  const k = dkey(game.world.dim, x, y, z), p = game.player, s = p.held(), rec = DECOR.get(k) || { kind: 'jukebox' };
  if (rec.disc) { game.entities.dropItem(rec.disc, 1, x + 0.5, y + 1.2, z + 0.5); rec.disc = null; playing.delete(k); }
  else if (s && ITEMS[s.id].disc !== undefined) { rec.disc = s.id; p.consumeHeld(); playing.set(k, { until: 0 }); game.events?.emit('flag', 'disc'); }
  DECOR.set(k, rec);
}
function hiveUse({ x, y, z, game }) {
  const be = game.blockEntity(x, y, z, 'hive'), p = game.player, s = p.held(), name = s && ITEMS[s.id].name;
  if (be.honey < HONEY_MAX) return;
  if (name === 'glass_bottle') { p.consumeHeld(); p.give(B.honey_bottle, 1); }
  else if (B.shears === undefined || name === 'shears') { game.entities.dropItem(B.honeycomb, 3, x + 0.5, y + 1.1, z + 0.5); if (name === 'shears') p.damageHeld(1); }
  else return;
  be.honey = 0; game.audio?.play('pop');
}
function brushUse({ game, hit, stack }) {
  if (!hit) return;
  if (!hit.def.brushable) { interact(game, hit, stack); return; }
  const k = dkey(game.world.dim, hit.x, hit.y, hit.z), n = (brushing.get(k) || 0) + 1;
  game.particles?.burst(hit.x + 0.5, hit.y + 1, hit.z + 0.5, 0xd8c8a0, 4, 0.05); game.audio?.dig(hit.def.sound); game.swing = 6;
  if (n < BRUSH_STROKES) { brushing.set(k, n); return; }
  brushing.delete(k);
  game.world.set(hit.x, hit.y, hit.z, hit.def.name.includes('gravel') ? B.gravel : B.sand);
  game.entities.dropItem(brushLoot(game.seed || 0, hit.x, hit.y, hit.z), 1, hit.x + 0.5 + hit.n[0] * 0.6, hit.y + 0.5 + hit.n[1] * 0.6, hit.z + 0.5 + hit.n[2] * 0.6);
  game.player.damageHeld(1); game.events?.emit('flag', 'brushed');
}
function waxUse({ game, hit, stack }) {
  if (!hit) return;
  if (hit.def.copper === undefined) { interact(game, hit, stack); return; }
  const k = dkey(game.world.dim, hit.x, hit.y, hit.z); if (WAXED.has(k)) return;
  WAXED.add(k); game.player.consumeHeld(); game.particles?.burst(hit.x + 0.5, hit.y + 0.5, hit.z + 0.5, 0xf8b830, 10); game.swing = 6;
}
function scrapeUse({ game, hit }) {
  if (!hit || hit.def.copper === undefined) return false;
  const k = dkey(game.world.dim, hit.x, hit.y, hit.z);
  if (WAXED.has(k)) WAXED.delete(k);
  else if (hit.def.copper > 0) game.world.set(hit.x, hit.y, hit.z, scrapeStep(hit.id));
  else return false;
  game.particles?.burst(hit.x + 0.5, hit.y + 0.5, hit.z + 0.5, 0xa0e0d0, 8); game.player.damageHeld(1); game.swing = 6;
  return true;
}

// ---------------------------------------------------------------- block entities
BE_TYPES.hive = () => ({ honey: 0 });
BE_TICK.hive = (game, be) => { if (be.honey < HONEY_MAX && Math.random() < HONEY_CHANCE) be.honey++; };

// ---------------------------------------------------------------- rendering (main thread)
function canvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }
function tex(game, c) { const T = game.THREE, t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; t.magFilter = t.minFilter = T.NearestFilter; t.generateMipmaps = false; return t; }
const NORMALS = [[1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1]];
const yawFor = a => [Math.PI / 2, -Math.PI / 2, 0, Math.PI][a];
export function signCanvasLines(text) { return (text || []).slice(0, 4).map(l => String(l || '').slice(0, 15)); }
function buildMesh(game, rec, x, y, z) {
  const T = game.THREE, g = new T.Group(), cx = x + 0.5, cy = y, cz = z + 0.5;
  const lam = (map, o = {}) => new T.MeshLambertMaterial(Object.assign({ map, side: T.DoubleSide, alphaTest: 0.1 }, o));
  const wall = rec.a < 4, n = wall ? NORMALS[rec.a] : [0, 0, 0];
  const at = (obj, off, up = 0.5) => { obj.position.set(cx - n[0] * off, cy + up, cz - n[2] * off); obj.rotation.y = wall ? yawFor(rec.a) : Math.round((rec.yaw ?? 0) / (Math.PI / 8)) * (Math.PI / 8); g.add(obj); return obj; };
  if (rec.kind === 'sign') {
    const c = canvas(128, 64), x2 = c.getContext('2d');
    x2.fillStyle = '#a87a44'; x2.fillRect(0, 0, 128, 64); x2.fillStyle = '#6a4a24'; x2.fillRect(0, 0, 128, 2); x2.fillRect(0, 62, 128, 2);
    x2.fillStyle = '#1a120a'; x2.font = 'bold 13px Monocraft, monospace'; x2.textAlign = 'center'; x2.textBaseline = 'top';
    signCanvasLines(rec.text).forEach((l, i) => x2.fillText(l, 64, 3 + i * 15));
    at(new T.Mesh(new T.PlaneGeometry(0.9, 0.45), lam(tex(game, c))), wall ? 0.44 : 0, wall ? 0.5 : 0.85);
    if (!wall) at(new T.Mesh(new T.BoxGeometry(0.08, 0.62, 0.08), lam(null, { color: 0x7a5432 })), 0, 0.31);
  } else if (rec.kind === 'banner') {
    const px = bannerPixels(rec.banner), c = canvas(10, 20), x2 = c.getContext('2d');
    px.forEach((col, i) => { x2.fillStyle = HEX[col] || '#fff'; x2.fillRect(i % 10, (i / 10) | 0, 1, 1); });
    const m = new T.Mesh(new T.PlaneGeometry(0.62, 1.24), lam(tex(game, c)));
    if (wall) at(m, 0.45, 0.32); else { at(m, 0, 1.2); at(new T.Mesh(new T.BoxGeometry(0.08, 1.9, 0.08), lam(null, { color: 0x7a5432 })), 0, 0.95); at(new T.Mesh(new T.BoxGeometry(0.7, 0.06, 0.06), lam(null, { color: 0x7a5432 })), 0, 1.84); }
  } else if (rec.kind === 'painting') {
    at(new T.Mesh(new T.PlaneGeometry(1, 1), lam(tex(game, paintingCanvas(rec.seed)))), 0.46);
  } else if (rec.kind === 'frame') {
    const fr = at(game.itemMesh(B.item_frame), 0.47); fr.scale.setScalar(0.8);
    if (rec.held) { const m = at(game.itemMesh(rec.held.id), 0.42); m.scale.setScalar(ITEMS[rec.held.id].isBlock && m.geometry.type === 'BoxGeometry' ? 0.28 : 0.45); m.rotateZ(rec.rot * Math.PI / 4); }
  } else if (rec.kind === 'stand') {
    const wood = lam(null, { color: 0x9a7040 });
    for (const [w, h, d, yy] of [[0.7, 0.06, 0.7, 0.03], [0.1, 1.4, 0.1, 0.75], [0.6, 0.08, 0.1, 1.35], [0.4, 0.08, 0.1, 0.8]]) at(new T.Mesh(new T.BoxGeometry(w, h, d), wood), 0, yy);
    (rec.armor || []).forEach((a, i) => { if (!a) return; const m = at(game.itemMesh(a.id), 0, [1.65, 1.2, 0.75, 0.3][i]); m.scale.setScalar(0.5); });
  } else if (rec.kind === 'pot' && rec.plant) {
    for (const r of [Math.PI / 4, -Math.PI / 4]) { const m = game.itemMesh(rec.plant); m.scale.setScalar(0.6); m.position.set(cx, cy + 0.62, cz); m.rotation.y = r; g.add(m); }
  }
  return g;
}
export function paintingCanvas(seed) {
  const c = canvas(16, 16), x = c.getContext('2d'), r = i => hash(seed, i, 3, 11);
  const sky = [['#2a3a6a', '#d08a5a'], ['#0a0a1a', '#3a2a5a'], ['#6aa0d0', '#e8e0c0'], ['#3a1a10', '#c04a20']][(r(0) * 4) | 0];
  for (let y = 0; y < 16; y++) { const t = y / 15; x.fillStyle = mixHex(sky[0], sky[1], t); x.fillRect(0, y, 16, 1); }
  x.fillStyle = r(1) < 0.5 ? '#f8e0a0' : '#e8e8ff'; const sx = 2 + (r(2) * 11) | 0, sy = 2 + (r(3) * 4) | 0; x.fillRect(sx, sy, 2, 2);
  const hz = 10 + (r(4) * 3) | 0; x.fillStyle = ['#2a3a2a', '#3a2a1a', '#1a1a24'][(r(5) * 3) | 0]; for (let k = 0; k < 16; k++) x.fillRect(k, hz - ((hash(seed, k, 1, 2) * 2) | 0), 1, 16);
  x.fillStyle = '#8a8a90'; const ax = 3 + (r(6) * 8) | 0, ah = 3 + (r(7) * 4) | 0;   // a ruin: pillars and a lintel
  x.fillRect(ax, hz - ah, 1, ah); x.fillRect(ax + 3, hz - ah, 1, ah); x.fillRect(ax - 1, hz - ah - 1, 6, 1);
  x.fillStyle = '#5a3a1a'; for (let k = 0; k < 16; k++) { x.fillRect(k, 0, 1, 1); x.fillRect(k, 15, 1, 1); x.fillRect(0, k, 1, 1); x.fillRect(15, k, 1, 1); }
  return c;
}
function mixHex(a, b, t) { const p = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16)); const A = p(a), Bc = p(b); return '#' + A.map((v, i) => Math.round(v + (Bc[i] - v) * t).toString(16).padStart(2, '0')).join(''); }

function syncMeshes(game) {
  if (!game.THREE || !game.scene) return;
  if (!group) { group = new game.THREE.Group(); game.scene.add(group); }
  const dim = game.world.dim;
  if (meshDim !== dim) { for (const m of meshes.values()) group.remove(m); meshes.clear(); meshDim = dim; }
  const p = game.player.pos;
  for (const [k, rec] of DECOR) {
    if (meshes.has(k)) continue;
    const [d, rest] = k.split(':'); if (+d !== dim) continue;
    const [x, y, z] = rest.split(',').map(Number);
    if (Math.abs(x - p.x) > 96 || Math.abs(z - p.z) > 96) continue;
    try { const m = buildMesh(game, rec, x, y, z); group.add(m); meshes.set(k, m); } catch (e) { console.error(e); meshes.set(k, new game.THREE.Group()); }
  }
  for (const [k, m] of meshes) if (!DECOR.has(k)) { group.remove(m); meshes.delete(k); }
}
function tickJukebox(game) {
  const a = game.audio; if (!a?.ctx) return;
  for (const [k, st] of playing) {
    const rec = DECOR.get(k); if (!rec?.disc) { playing.delete(k); continue; }
    const [d, rest] = k.split(':'); if (+d !== game.world.dim) continue;
    const [x, y, z] = rest.split(',').map(Number), dist = Math.hypot(x - game.player.pos.x, y - game.player.pos.y, z - game.player.pos.z);
    const now = a.ctx.currentTime; if (now < st.until || dist > 48) continue;
    const vol = 0.16 * Math.max(0, 1 - dist / 48), tune = discTune(ITEMS[rec.disc].disc, 4);
    for (const [t, f, dur] of tune.notes) a.tone(now + 0.05 + t * 0.5, f, dur * 0.5 + 0.2, vol, 'triangle', 0, a.musicBus);
    st.until = now + tune.length * 0.5 + 0.6;
    game.particles?.burst(x + 0.5, y + 1.2, z + 0.5, 0x8ae0ff, 2, 0.03);
  }
}

// ---------------------------------------------------------------- screens (main thread)
const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html !== undefined) e.innerHTML = html; return e; };
export function signScreen(game, rec, k) {
  if (typeof document === 'undefined' || !game.ui?.show) return;
  const box = el('div', 'panel'), rows = [];
  box.style.cssText = 'background:#a87a44;padding:calc(var(--gui,2)*6px);display:flex;flex-direction:column;gap:4px;align-items:center';
  for (let i = 0; i < 4; i++) {
    const inp = el('input'); inp.maxLength = 15; inp.value = rec.text?.[i] || ''; inp.spellcheck = false;
    inp.style.cssText = 'background:transparent;border:0;border-bottom:1px solid #6a4a24;color:#1a120a;font:inherit;text-align:center;width:16ch;outline:none';
    inp.addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Enter') (rows[i + 1] || ok).focus(); });
    inp.addEventListener('keyup', e => e.stopPropagation());
    rows.push(inp); box.appendChild(inp);
  }
  const ok = el('button', 'btn small', '&#10003;');
  ok.onclick = () => game.ui.close(); box.appendChild(ok);
  const scr = game.ui.show(box);
  scr.onClose = () => { rec.text = rows.map(r => r.value.slice(0, 15)); markDirty(k); };
  setTimeout(() => rows[0].focus(), 0);
}
UI_SCREENS.loom = (game) => {
  const ui = game.ui, p = game.player, slots = [null, null], redraws = [];
  const box = el('div', 'panel');
  const prev = canvas(10, 20); prev.style.cssText = 'width:calc(var(--gui,2)*20px);height:calc(var(--gui,2)*40px);image-rendering:pixelated;border:1px solid #0006';
  const draw = () => { const b = slots[0]?.banner || { base: (slots[0] && ITEMS[slots[0].id]?.bannerBase) || 'white', layers: [] }, x = prev.getContext('2d'); bannerPixels(b).forEach((c, i) => { x.fillStyle = HEX[c]; x.fillRect(i % 10, (i / 10) | 0, 1, 1); }); };
  const g = ui.grid(slots, 0, 2, 2, null, draw);
  const pats = el('div', ''); pats.style.cssText = 'display:grid;grid-template-columns:repeat(5,auto);gap:2px';
  for (const pat of PATTERNS) {
    const b = el('button', 'btn small', PATTERN_GLYPH[pat]);
    b.onclick = () => {
      const ban = slots[0], dye = slots[1], dd = dye && ITEMS[dye.id];
      if (!ban || (ITEMS[ban.id].name !== 'banner' && !ITEMS[ban.id].bannerBase) || !dd?.dye) { game.audio?.play('click'); return; }
      const nb = applyLayer(ban.banner || { base: ITEMS[ban.id].bannerBase || 'white', layers: [] }, pat, dd.dye); if (!nb) { game.audio?.play('click'); return; }
      if (ban.n > 1) { ban.n--; p.give(ban.id, 1, { banner: nb }); } else ban.banner = nb;
      dye.n--; if (!dye.n) slots[1] = null;
      game.audio?.play('enchant'); g.redraw(); draw(); ui.refresh();
    };
    pats.appendChild(b);
  }
  const row = el('div', 'craft-row'); row.append(g, pats, prev);
  box.append(row, ui.playerInvSection(redraws));
  redraws.push(g.redraw, draw);
  const scr = ui.show(box);
  scr.redraw = () => redraws.forEach(f => f());
  scr.onClose = () => { for (const s of slots) if (s) give(game, s); };
  draw();
};

// ---------------------------------------------------------------- system
let attached = false;
system({
  name: 'wp7.decor',
  tick(game) {
    if (game.ticks % 5 === 0) syncMeshes(game);
    if (game.ticks % 10 === 0) tickJukebox(game);
  },
  randomTick(game, x, y, z, id) {
    const d = BLOCKS[id];
    if (d?.copper !== undefined) { const n = oxidizeStep(id, WAXED.has(dkey(game.world.dim, x, y, z))); if (n !== id) game.world.set(x, y, z, n); return true; }
    return false;
  },
  onNeighbor(game, x, y, z) {
    const id = game.world.get(x, y, z);
    if (id > 0 && BLOCKS[id]?.powder) { const w = game.world, nb = [w.get(x + 1, y, z), w.get(x - 1, y, z), w.get(x, y + 1, z), w.get(x, y - 1, z), w.get(x, y, z + 1), w.get(x, y, z - 1)]; const n = powderSets(id, nb); if (n !== id) w.set(x, y, z, n); }
  },
  save() { return { decor: [...DECOR], waxed: [...WAXED] }; },
  load(o) {
    if (!attached) { attached = true; attachBehaviours(); if (B.loom !== undefined && !BLOCKS[B.loom].ui) BLOCKS[B.loom].ui = 'loom'; }
    DECOR.clear(); WAXED.clear(); playing.clear();
    for (const [k, v] of o?.decor || []) { DECOR.set(k, v); if (v.disc) playing.set(k, { until: 0 }); }
    for (const k of o?.waxed || []) WAXED.add(k);
    if (group) { for (const m of meshes.values()) group.remove(m); } meshes.clear(); meshDim = null;
  },
});
