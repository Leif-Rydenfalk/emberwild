// Object lore: the notable things built into the world have a story and answer when you use them (Leif 2026-11-29:
// "all things in the world should have special effects and a story and an RNG associated with them").
//   altars     pray (empty hand) or make an offering (an item that is not a block: one is taken)
//   graves     pay your respects
//   bells      ring (the bell's own screen still opens): the dread draws back a little
//   books      lecterns, reading stands, tablets, bookshelves: read a line (their own screen still opens)
//   statues    touch (structgen/beauty.js registers statues, wells and fountains on the plan: worldgen.objectNear)
//   wells      drink, or throw in a coin for a wish
// Every object is seeded by the world and its position: who it remembers (one line in the world's voice), its
// virtue (a little stronger or weaker, sometimes nothing at all: "the stone is only stone"), and how the place's
// power colours it (an evil place answers with strength and hunger, a holy one with mending and ward).
// Effects are classic status effects (src/effects.js), level 1 (rarely 2), well under a minute; XP from reading is a
// few points. Rate-limited per player: each object once per day, each kind once a minute, kept in p.pot.rites
// (saved with the player). Pure logic (no DOM); the click hook (HOOKS.click 'use') is the only game touch.
import { BLOCKS, ITEMS, BY_NAME as B } from '../blocks.js';
import { HOOKS, SERVICES } from '../registry.js';
import { hash3 } from '../noise.js';
import { epitaphFor, INSCRIPTIONS } from '../lore/voice.js';
import { makerName, AGES } from './identity.js';

export const RITES = { DAY: 24000, KIND_CD: 1200, MAX_MEM: 96, DEAD: 0.08, STRONG: 0.05, EVIL: 0.35, HOLY: 0.35 };
const roll = (s, k) => hash3(s | 0, k | 0, 0x0b1e, 4421);
const pick = (s, k, xs) => xs[Math.floor(roll(s, k) * xs.length) % xs.length];

// block name -> object kind (null: not notable)
export function kindOfBlock(name = '') {
  if (/altar/.test(name)) return 'altar';
  if (/gravestone|headstone|^grave_|_grave$|tombstone/.test(name)) return 'grave';
  if (/bell$/.test(name) && !/bluebell/.test(name)) return 'bell';
  if (/^lectern|reading_stand|lore_tablet|bookshelf/.test(name)) return 'book';
  return null;
}
const SAINTS = ['the Quiet One', 'the Keepers', 'the Kindle', 'the Dawn Heart', 'the last ringer', 'the Round'];
const STATUE_WHO = { knight: 'a knight who held the ford', king: 'a king of a kingdom no map remembers', horse: 'a horse that carried a queen out of the fire', beast: 'a beast the old hunters feared', saint: 'a saint with the face worn smooth', obelisk: 'a name nobody can read now', monolith: 'something older than the town around it' };
const LINES = {
  altar: s => [`Raised to ${pick(s, 1, SAINTS)} in the ${pick(s, 2, AGES.slice(1, 7))}. The stone is worn where hands rested.`, `Someone scratched a name into the side: ${makerName(s)}. Under it, a wick.`, 'The top is stained in rings, as if a candle burned here every night for a hundred years.'],
  hunger_altar: s => ['It is warm. It should not be warm.', 'The channels in the stone lead down, and down.', `A name was offered here once: ${makerName(s)}. It was accepted.`],
  grave: s => [epitaphFor(Math.floor(roll(s, 3) * 997)), `${makerName(s)}. ${pick(s, 4, ['Ringer of the bell.', 'Kept the lamps.', 'Walked to the edge of the Greying and back.', 'Loved.', 'Gone ahead.'])}`],
  bell: s => [pick(s, 5, INSCRIPTIONS.lone_belfry || ['ring for them']), `Cast by ${makerName(s)} from every ring in the town.`, 'The rope is new. Someone still rings it.'],
  book: s => [`A page in ${makerName(s)}'s hand: "${pick(s, 6, ['the Keepers did not hide the light; they lost it', 'under the hill the walls are older than the walls', 'count the bells; one is missing', 'the Hunger reaches up as well as down'])}."`, 'The margins are full of small drawings of hands.', `A list of the dead of the ${pick(s, 7, AGES.slice(2, 7))}. It goes on for pages.`],
  statue: (s, o) => [`It shows ${STATUE_WHO[o?.sub] || STATUE_WHO.saint}.`, `${makerName(s)} carved it. The plinth says so, twice.`, 'Pilgrims rubbed its hand bright; the rest is grey.'],
  well: (s, o) => [o?.sub === 'fountain' ? 'The water comes from somewhere it should not, and it is always cold.' : `Dug in the ${pick(s, 8, AGES.slice(1, 7))}. They say it never ran dry, even in the Long Dusk.`, 'Coins glint at the bottom, green with age.', `${makerName(s)} drowned here, or was saved here; the stories do not agree.`],
};
// Coming back (Leif 2026-12-01: "I dont like the 'the marginds are full of small drwarings of hands it doesnt have
// anything new to show you today' popup no error message like popups ... we need this to feel mysterious and cool and
// worth exploring for"): a used object never says "nothing more". A second use shows another of its own lines (the
// next page, another face of the stone) in the same lore style, plus, while it rests for the day, one quiet in-world
// sign of why and of where more is found. Seeded and pure (tests).
const AGAIN = {
  altar: ['The stone is still warm from your hands. It listens again after a night.', 'The wick is out. Older altars stand deeper in the hills.'],
  hunger_altar: ['It has eaten. It will be hungry again by night.', 'The channels are dry now. They will not stay dry.'],
  grave: ['The earth is settled. Come back when the night has passed.', 'Other names lie in older yards, further out.'],
  bell: ['The bronze still hums from the last ringing.', 'Somewhere far off, another bell answers, faintly.'],
  book: ['The next leaf is stuck to this one; it will part by morning.', 'The rest was torn out. Other shelves may keep it.', 'Some words only come back after dark.'],
  statue: ['The stone is still warm where you touched it.', 'Its eyes seem to look past you, toward the old roads.'],
  well: ['The water has not settled since you came.', 'Far below, something moves, and then is still.'],
};
// the few objects whose power is spent (RITES.DEAD): a story beat in the object's own terms, not a refusal
const NONE = { altar: 'The stone is only stone now. Whatever lived in it has gone elsewhere.', grave: 'Whoever lies here sleeps too deep to stir.', bell: 'The note dies at once, as if the air swallowed it.', book: 'The ink has faded past reading; only the shape of the words is left.', statue: 'The stone is cold all through. Whoever it was is forgotten even by the stone.', well: 'The water is only water. Its old name has worn away.' };
export function againOf(kind, s, o = null, blockName = '', n = 1, resting = true) {
  const k = /hunger/.test(blockName) ? 'hunger_altar' : kind;
  const pool = (LINES[k] || LINES.altar)(s, o), i0 = Math.floor(roll(s, 9) * pool.length);
  const line = pool[(i0 + 1 + Math.abs(n | 0) % Math.max(1, pool.length - 1)) % pool.length];
  const signs = AGAIN[k] || AGAIN.altar;
  return { line, sign: resting ? signs[Math.floor(roll(s, 14 + (Math.abs(n | 0) % 7)) * signs.length) % signs.length] : null };
}
// the rite: what using it means, given the held stack
export function riteOf(kind, held) {
  const d = held ? ITEMS[held.id] : null;
  if (kind === 'altar') return d && !d.isBlock ? 'offering' : 'prayer';
  if (kind === 'well') return d && /coin|nugget|gold_ingot/.test(d.name || '') ? 'wish' : 'drink';
  return { grave: 'respects', bell: 'ring', book: 'read', statue: 'touch' }[kind] || null;
}
// the answer of an object seeded s to a rite in a place { evil, holy } -> { line, fx: [[name, level, ticks]], xp, dread, take, none }
export function answer(kind, rite, s, place = {}, o = null, blockName = '') {
  const evil = (place.evil || 0) >= RITES.EVIL || /hunger/.test(blockName) || !!o?.evil, holy = !evil && (place.holy || 0) >= RITES.HOLY;
  const pool = (LINES[/hunger/.test(blockName) ? 'hunger_altar' : kind] || LINES.altar)(s, o);
  const line = pool[Math.floor(roll(s, 9) * pool.length)];
  if (roll(s, 10) < RITES.DEAD) return { line, fx: [], none: NONE[kind] || NONE.altar };
  const lv = roll(s, 11) < RITES.STRONG ? 2 : 1, k = 0.75 + 0.5 * roll(s, 12), t = n => Math.round(n * k);
  const out = { line, fx: [], xp: 0, dread: 0, take: false };
  switch (rite) {
    case 'prayer': out.fx = evil ? [['might', lv, t(600)], ['hunger', 1, t(400)]] : holy ? [['mend', lv, t(500)], ['ward', 1, t(500)]] : [['mend', 1, t(400)]]; break;
    case 'offering': out.take = true; out.fx = evil ? [['might', lv, t(900)], ['omen', 1, t(300)]] : [['luck', lv, t(1200)]]; break;
    case 'respects': out.fx = evil ? [['omen', 1, t(300)], ['night_sight', 1, t(600)]] : [['ward', 1, t(600)]]; break;
    case 'ring': out.dread = evil ? 0.1 : 0.25; out.fx = [['swift', 1, t(400)]]; break;
    case 'read': out.xp = 2 + Math.floor(roll(s, 13) * 4); if (lv > 1) out.fx = [['night_sight', 1, t(900)]]; break;
    case 'touch': out.fx = [[{ knight: 'might', king: 'ward', horse: 'swift', beast: 'leap', saint: 'mend' }[o?.sub] || (evil ? 'might' : 'ward'), 1, t(500)]]; if (evil) out.fx.push(['hunger', 1, t(300)]); break;
    case 'drink': out.fx = evil ? [['poison', 1, 60]] : [['water_breath', 1, t(900)]]; break;
    case 'wish': out.take = true; out.fx = [['luck', lv, t(1800)]]; break;
  }
  return out;
}
// rate limits: may player p do this rite now? (mutates nothing) / remember it
const memOf = p => { p.pot ||= {}; const m = p.pot.rites; return m && typeof m === 'object' ? m : (p.pot.rites = {}); };
export function mayRite(p, key, kind, now) {
  const m = memOf(p), last = m[key], lk = m['k:' + kind];
  if (last !== undefined && now - last < RITES.DAY && now >= last) return 'object';
  if (lk !== undefined && now - lk < RITES.KIND_CD && now >= lk) return 'kind';
  return null;
}
export function remember(p, key, kind, now) {
  const m = memOf(p); m[key] = now; m['k:' + kind] = now;
  const ks = Object.keys(m).filter(k => !k.startsWith('k:'));
  if (ks.length > RITES.MAX_MEM) { ks.sort((a, b) => m[a] - m[b]); for (const k of ks.slice(0, ks.length - RITES.MAX_MEM)) delete m[k]; }
}
// one use: -> { line, msg } or null when the target is not a notable object
export function useObject(game, p, hit) {
  if (!game || !p || !hit) return null;
  const id = hit.id ?? game.world?.get?.(hit.x, hit.y, hit.z), name = BLOCKS[id]?.name || '';
  let kind = kindOfBlock(name), o = null;
  const held0 = p.held?.(), bare = !held0 || /coin|nugget|gold_ingot/.test(ITEMS[held0.id]?.name || '');   // statues and wells: an empty hand (or a coin for the well)
  if (!kind && bare) { try { o = game.gen?.objectNear?.(hit.x, hit.y, hit.z, game.world?.dim | 0) || null; } catch { o = null; } kind = o?.kind || null; }
  if (!kind) return null;
  const held = p.held?.(), rite = riteOf(kind, held); if (!rite) return null;
  const ax = o ? o.x : hit.x, ay = o ? o.y : hit.y, az = o ? o.z : hit.z, dim = game.world?.dim | 0;
  const s = Math.floor(hash3(ax, ay, az, ((game.seed | 0) * 7 + dim * 131 + 6151) | 0) * 4294967296) >>> 0;
  const key = `${dim}:${ax},${ay},${az}`, now = game.ticks | 0;
  let place = { evil: 0, holy: 0 }; try { place = SERVICES.power?.evilAt?.(game, ax, ay, az) || place; } catch { /* no field */ }
  const A = answer(kind, rite, s, place, o, name);
  const busy = mayRite(p, key, kind, now);
  if (busy) { const G = againOf(kind, s, o, name, Math.floor(now / 200), busy === 'object'); return { kind, rite, line: G.line, msg: G.sign, again: true, done: false }; }   // never "nothing more": another line, in the same lore style
  remember(p, key, kind, now);
  if (A.none) return { kind, rite, line: A.line, msg: A.none, done: true };
  if (A.take && held && p.mode !== 'creative') { held.n--; if (held.n <= 0) p.inv[p.sel] = null; }
  for (const [n, lv, t] of A.fx) p.fx?.add?.(n, lv, t);
  if (A.xp && p.addXp) p.addXp(A.xp);
  if (A.dread && p.dread > 0) p.dread = Math.max(0, p.dread - A.dread);
  return { kind, rite, line: A.line, fx: A.fx.map(f => f[0]), done: true };
}
// the click hook: objects with a screen of their own (graves, books, some bells) still open it
const SCREEN = new Set(['grave', 'book', 'bell']);
HOOKS.click.push((game, what) => {
  if (what !== 'use') return undefined;
  const p = game.player; if (!p || p.sneak || p.dead) return undefined;
  const hit = game.target?.()?.hit; if (!hit) return undefined;
  const r = useObject(game, p, hit); if (!r) return undefined;
  const say = [r.line, r.msg].filter(Boolean).join(' ');
  if (say) game.ui?.toast?.(say, r.again ? 'lore again' : 'lore');   // the lore style (style.css .toast.lore), never the system box
  if (r.done) { try { game.audio?.play?.(r.kind === 'bell' ? 'bell' : 'chime'); } catch { /* no audio */ } game.ui?.refresh?.(); }
  if (SCREEN.has(r.kind) && BLOCKS[hit.id ?? game.world.get(hit.x, hit.y, hit.z)]?.ui) return undefined;   // its own screen follows
  game.swing = 6;
  return true;
});
