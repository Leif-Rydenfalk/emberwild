// Chest lore: no two chests alike (Leif 2026-11-29: "all things you loot and all chests must be different").
// A generated chest is first filled by its table (structures.js lootAt: the room, the site, the story, classic odds),
// then the books and the place's power (aura.js, dread.js HOOKS.loot), and last furnishChest() here gives it a
// character and makes every thing in it one of a kind:
//   character  who kept it, from the table, the site kind and the story: a soldier's footlocker, a scholar's trunk,
//              a cult cache, a farmer's larder, a noble's strongbox, a pilgrim's satchel, a sailor's sea chest, a
//              miner's crate, a smith's chest, an herbwife's box, grave goods, a wanderer's pack, a keepsake chest,
//              a hermit's box. An evil place turns some chests into a cult cache; a holy place into an offering box.
//   keepsakes  one or two small things that belong to that owner (low value: classic odds of valuables stay)
//   counts     stacks of three or more vary a little (story chests only; classic analogue tables stay exact)
//   a note     sometimes, in the owner's words: a worry, a clue, a last line (faded_letter with text and title)
//   identity   every stack gets its seeded identity (src/magic/identity.js): maker, age, make, wear, origin, a
//              rare trait, a line of story naming the chest and the place; baskets and crates inside too
// Deterministic per world seed, position and story; nothing here reads Math.random. Pure (no DOM).
import { ITEMS, BY_NAME as B } from '../blocks.js';
import { freshFood } from '../structgen/lootlogic.js';
import { stampIdentity, identSeed, roll, makerName } from './identity.js';
import { SERVICES } from '../registry.js';

// ---- characters: words for the place, the owner noun, keepsakes [name, lo, hi], notes ({o} owner, {p} place, {e} event)
export const CHARACTERS = {
  footlocker: { title: 'a soldier\'s footlocker', place: 'in a soldier\'s footlocker', owner: 'soldier', keep: [['leather', 1, 2], ['string', 1, 3], ['arrow', 2, 7], ['bread', 1, 2], ['candle', 1, 1], ['old_coin', 1, 4], ['flint', 1, 2]],
    notes: ['Third night on the wall. {o} says the bells mean nothing. I have stopped believing {o}.', 'If I do not come back, the coin is for my sister at the ford.', 'Orders: hold until relieved. Nobody came to relieve us.', 'Count the arrows. Count them again. It is never enough.'] },
  trunk: { title: 'a scholar\'s trunk', place: 'in a scholar\'s trunk', owner: 'scholar', keep: [['paper', 1, 5], ['book', 1, 2], ['candle', 1, 2], ['feather', 1, 3], ['ink_sac', 1, 2], ['lens_shard', 1, 1], ['glass_flask', 1, 1]],
    notes: ['The script on the third tablet is older than the Lamp Age. Nobody believes me.', 'Margin: the Keepers did not hide the Dawn Heart. They lost it.', 'Do not read the black pages aloud. I did.', 'Under {p} the walls are older than the walls.'] },
  cult: { title: 'a cult cache', place: 'in a cult cache', owner: 'acolyte', keep: [['bone', 1, 4], ['black_candle', 1, 2], ['candle', 1, 2], ['spider_eye', 1, 2], ['bone_meal', 1, 3], ['potsherd', 1, 2], ['string', 1, 2]],
    notes: ['It is hungry. We are not enough. Bring more.', 'Say the name backwards at the altar and it listens.', '{o} would not kneel. {o} is in the pit now.', 'The candles must never be white.'] },
  larder: { title: 'a farmer\'s larder', place: 'in a farmer\'s larder', owner: 'farmer', keep: [['wheat_seeds', 2, 6], ['potato', 1, 4], ['carrot', 1, 4], ['egg', 1, 3], ['beetroot', 1, 3], ['bowl', 1, 1], ['honey_bottle', 1, 1], ['string', 1, 2]],
    notes: ['Rain held off again. Ate the seed grain. God keep the spring.', 'Owed to the mill: two sacks. Paid one. {o} can wait.', 'The cow would not go into the east field. Neither will I.', 'Plant beets by the well. They grow sweeter there, nobody knows why.'] },
  strongbox: { title: 'a noble\'s strongbox', place: 'in a noble\'s strongbox', owner: 'lord', keep: [['old_coin', 3, 10], ['gold_nugget', 1, 4], ['candle', 1, 1], ['paper', 1, 2], ['name_tag', 1, 1], ['iron_nugget', 1, 3]],
    notes: ['The steward has a second key. Change the lock.', 'My lord, the tax from the river villages did not come. Neither did the riders we sent.', 'Leave the silver. Take the letters. The letters are worth more.', 'For my heir, when the house is whole again.'] },
  satchel: { title: 'a pilgrim\'s satchel', place: 'in a pilgrim\'s satchel', owner: 'pilgrim', keep: [['candle', 1, 3], ['bread', 1, 2], ['white_wool', 1, 1], ['old_coin', 1, 3], ['stick', 1, 2], ['apple', 1, 2], ['keeper_token', 1, 1]],
    notes: ['Seven days to the shrine. My feet are a prayer now.', 'Leave an offering; take only what you need.', 'The road to the Dawn goes downhill, which nobody tells you.', 'Light one for me at the bell.'] },
  sea_chest: { title: 'a sailor\'s sea chest', place: 'in a sailor\'s sea chest', owner: 'sailor', keep: [['string', 2, 5], ['dried_kelp', 2, 6], ['paper', 1, 2], ['old_coin', 1, 5], ['leather', 1, 2], ['bowl', 1, 1]],
    notes: ['Wind from the cold quarter four days. The captain prays. I mend sails.', 'Something under the hull at night. Knocking. Polite.', 'Owe {o} a drink, if either of us sees land.', 'The chart is wrong. The land moved.'] },
  miner_crate: { title: 'a miner\'s crate', place: 'in a miner\'s crate', owner: 'miner', keep: [['torch', 2, 6], ['coal', 1, 5], ['bread', 1, 2], ['flint', 1, 2], ['stick', 1, 3], ['iron_nugget', 1, 3]],
    notes: ['Deeper on the left seam. The air sings there; do not listen.', 'Shift tally: nine down, eight up.', 'Do not dig toward the knocking.', 'Iron here, and below it something that is not stone.'] },
  smith_chest: { title: 'a smith\'s chest', place: 'in a smith\'s chest', owner: 'smith', keep: [['iron_nugget', 1, 6], ['coal', 1, 4], ['flint', 1, 2], ['leather', 1, 2], ['stick', 1, 3]],
    notes: ['Quench in oil, not water. Water lies.', 'The lord\'s blade is late. Tell him the iron argued.', 'My father\'s mark is the wick in a circle. Mine is the wick alone.'] },
  herb_box: { title: 'an herbwife\'s box', place: 'in an herbwife\'s box', owner: 'herbwife', keep: [['red_mushroom', 1, 3], ['brown_mushroom', 1, 3], ['sugar', 1, 3], ['glass_flask', 1, 2], ['bowl', 1, 1], ['spider_eye', 1, 1], ['honey_bottle', 1, 1]],
    notes: ['For the fever: honey, and sit with them. The sitting matters more.', 'Never pick the white caps by the graves.', '{o}\'s child is well again. They paid in eggs.'] },
  grave_goods: { title: 'grave goods', place: 'among grave goods', owner: 'mourner', keep: [['candle', 1, 2], ['bone', 1, 3], ['old_coin', 1, 3], ['potsherd', 1, 2], ['white_wool', 1, 1]],
    notes: ['For the road. Do not come back for it.', 'She would want you to have her shoes. We kept them anyway.', 'Here are the coins for the ferryman. There is no ferryman. We paid anyway.'] },
  pack: { title: 'a wanderer\'s pack', place: 'in a wanderer\'s pack', owner: 'wanderer', keep: [['bread', 1, 2], ['torch', 1, 4], ['stick', 1, 3], ['string', 1, 2], ['apple', 1, 2], ['flint', 1, 1]],
    notes: ['Left the road at the waystone. The road was following me.', 'Two days of bread. Three days of walking. The sums are bad.', 'If you are reading this, the shelter held. Keep it dry for the next one.'] },
  keepsake: { title: 'a keepsake chest', place: 'in a keepsake chest', owner: 'householder', keep: [['white_wool', 1, 2], ['candle', 1, 1], ['string', 1, 2], ['bowl', 1, 1], ['paper', 1, 1], ['feather', 1, 2]],
    notes: ['For {o}, when you are grown. It was your grandmother\'s.', 'I hid the good spoons under the floor. Third board.', 'Do not open until the bells ring again.'] },
  hermit_box: { title: 'a hermit\'s box', place: 'in a hermit\'s box', owner: 'hermit', keep: [['stick', 1, 3], ['red_mushroom', 1, 2], ['candle', 1, 1], ['bone', 1, 2], ['paper', 1, 1]],
    notes: ['Nobody comes. Good.', 'The fox brings me things. I do not ask where from.', 'I left the world before it ended. I did not miss much.'] },
  offering: { title: 'an offering box', place: 'in an offering box', owner: 'pilgrim', keep: [['candle', 1, 3], ['old_coin', 1, 4], ['white_wool', 1, 1], ['honey_bottle', 1, 1], ['apple', 1, 2]],
    notes: ['Leave an offering; take only what you need.', 'For the ones still on the road.', 'We were here. We asked. It was enough to ask.'] },
};
// table / site kind -> character
const BY_TABLE = {
  armoury: 'footlocker', barracks: 'footlocker', battlefield: 'footlocker', siege_camp: 'footlocker', raider_camp: 'footlocker', watchtower: 'footlocker', citadel: 'footlocker', bastion: 'footlocker', bastion_bridge: 'footlocker', ruined_gate: 'footlocker',
  library: 'trunk', vault: 'trunk', deep_city: 'trunk', ruin: 'trunk', trail_ruin: 'trunk', desert_ruin: 'trunk', jungle_ruin: 'trunk', void_city: 'trunk', relic: 'trunk',
  evil_hoard: 'cult', plague_pit: 'cult', bastion_treasure: 'cult', ember_hall: 'cult', ember_gate: 'cult', bastion_other: 'cult', bastion_hoglin_stable: 'cult',
  kitchen: 'larder', cellar: 'larder', store: 'larder', pantry: 'larder', homestead: 'larder', burned_farmstead: 'larder', snow_dome: 'larder',
  treasury: 'strongbox', manor: 'strongbox', castle: 'strongbox', buried_treasure: 'strongbox',
  sanctum: 'satchel', jungle_shrine: 'satchel', waystone: 'satchel',
  shipwreck: 'sea_chest', shipwreck_supply: 'sea_chest', shipwreck_map: 'sea_chest', shipwreck_treasure: 'sea_chest', ocean_ruin_big: 'sea_chest', ocean_ruin_small: 'sea_chest', sunken: 'sea_chest', void_ship: 'sea_chest',
  mine: 'miner_crate', smithy: 'smith_chest', herbalist: 'herb_box',
  crypt: 'grave_goods', tomb: 'grave_goods', dungeon: 'grave_goods', dungeon_room: 'grave_goods', cell: 'grave_goods',
  cache: 'pack', traveller: 'pack', plundered: 'pack',
  house: 'keepsake', bedroom: 'keepsake', village_ruin: 'keepsake', settlement: 'keepsake',
  hermit_hut: 'hermit_box',
};
// a few rooms speak with a second voice now and then, so one site's chests differ in kind too
const ALT = { keepsake: ['larder', 'pack'], footlocker: ['smith_chest', 'pack'], trunk: ['herb_box', 'keepsake'], larder: ['keepsake', 'herb_box'], strongbox: ['keepsake', 'trunk'], grave_goods: ['cult', 'pack'] };
const SITE_WORD = {
  castle: 'in a fallen castle', manor: 'in an empty manor', tower: 'at the top of a broken tower', hall: 'in a cold hall', citadel: 'behind the citadel walls', deep_city: 'in the silent deep city',
  sanctum: 'below a keeper sanctum', shrine: 'by a shrine', jungle_shrine: 'in a shrine the jungle took', temple: 'in a temple', monastery: 'in a monastery',
  shipwreck: 'in a wreck', sunken: 'under the water', ocean_ruin: 'in a drowned ruin', mine: 'down an old mine', dungeon: 'in a dungeon', tomb: 'in a tomb', crypt: 'in a crypt',
  settlement: 'in a village', village_ruin: 'in a ruined village', homestead: 'on a lonely farm', burned_farmstead: 'on a burned farm', battlefield: 'on an old battlefield', siege_camp: 'in a siege camp',
  plague_pit: 'by a plague pit', watchtower: 'in a watchtower', hermit_hut: 'in a hermit\'s hut', waystone: 'by a waystone', trail_ruin: 'in a ruin by the trail', ruined_gate: 'by a ruined gate',
};
const FATE_WORD = { looted: 'after the plunderers', burned: 'after the fire', flooded: 'after the flood', haunted: 'where no one goes now', abandoned: '', intact: '', living: '' };

export function characterFor(c) {
  const t = String(c.table || '').replace(/^scene:/, ''), s = c.s >>> 0;
  if ((c.evil || 0) >= 0.35 && roll(s, 51) < 0.45 + 0.4 * (c.evil || 0)) return 'cult';
  if ((c.holy || 0) >= 0.35 && roll(s, 52) < 0.5) return 'offering';
  let k = BY_TABLE[t] || BY_TABLE[c.kind] || 'pack';
  if (ALT[k] && roll(s, 53) < 0.22) k = ALT[k][Math.floor(roll(s, 54) * ALT[k].length)];
  return k;
}
// the origin aspect the place gives its things
export function originFor(c) {
  if ((c.evil || 0) >= 0.35) return 'evil';
  if ((c.holy || 0) >= 0.35) return 'holy';
  if (c.dim === 1) return 'fire';
  const t = String(c.table || '') + ' ' + (c.kind || '');
  if (/ship|ocean|sunken|sea/.test(t)) return 'sea';
  if (/burned/.test(t) || c.fate === 'burned') return 'fire';
  if (c.group === 'north' || /snow/.test(t)) return 'frost';
  if ((c.depth || 0) > 40) return 'deep';
  if (/jungle|hermit|waystone|trail/.test(t) || c.group === 'jungle' || c.group === 'dark') return 'wild';
  return null;
}
const freeSlots = items => { const f = []; for (let i = 0; i < items.length; i++) if (!items[i]) f.push(i); return f; };
const cap = s => s ? s[0].toUpperCase() + s.slice(1) : s;

// c: { seed (world), x, y, z, table, kind, dim, depth, group, evil, holy, classic, story: { names?, who?, event?, state?, ruin?, living? } }
// items: the chest's 27 slots (mutated). -> { character, owner, title, note }
export function furnishChest(items, c = {}) {
  if (!Array.isArray(items)) return null;
  const s = identSeed(c.seed, c.x, c.y, c.z, 977, 0), ch = characterFor({ ...c, s }), C = CHARACTERS[ch];
  const story = c.story || {}, fate = story.living ? 'living' : story.ruin || story.state || null;
  const owner = story.names?.name && roll(s, 61) < 0.5 ? story.names.name : makerName(s ^ 0x9e37);
  const site = SITE_WORD[c.kind] || '', after = FATE_WORD[fate] || '';
  const origin = originFor({ ...c, fate }), strong = (c.evil || 0) >= 0.35 || (c.holy || 0) >= 0.35;
  const ctx = { place: C.place, site, after, origin, fate, owner, strong };
  // keepsakes: one or two of the owner's own things (never in a full chest)
  // nobody's keepsake is fresh food where nobody lives (structgen/lootlogic.js)
  const free = freeSlots(items), keep = C.keep.filter(([n]) => B[n] !== undefined && (fate === 'living' || c.classic || !freshFood(n)));
  const nk = keep.length ? 1 + (roll(s, 62) < 0.45 ? 1 : 0) : 0;
  for (let k = 0; k < nk && free.length > 2; k++) {
    const [n, lo, hi] = keep[Math.floor(roll(s, 63 + k) * keep.length)], id = B[n];
    const at = free.splice(Math.floor(roll(s, 66 + k) * free.length), 1)[0];
    const prev = items.find(st => st && st.id === id && !st.text);
    const m = lo + Math.floor(roll(s, 69 + k) * (hi - lo + 1));
    if (prev && (ITEMS[id]?.maxStack || 64) > 1) { prev.n = Math.min(ITEMS[id]?.maxStack || 64, prev.n + m); free.push(at); }
    else items[at] = { id, n: Math.max(1, Math.min(ITEMS[id]?.maxStack || 64, m)) };
  }
  // counts: story chests vary a little (classic analogue tables stay exactly classic)
  if (!c.classic) items.forEach((st, i) => {
    if (!st || st.text || Array.isArray(st.items)) return; const mx = ITEMS[st.id]?.maxStack || 64;
    if (mx > 1 && st.n >= 3) st.n = Math.max(1, Math.min(mx, st.n + Math.round((roll(s, 80 + i) - 0.5) * 3)));
  });
  // a note in the owner's words, now and then
  let note = null;
  if (B.faded_letter !== undefined && free.length && roll(s, 71) < (c.classic ? 0.18 : 0.38)) {
    const line = C.notes[Math.floor(roll(s, 72) * C.notes.length)].replace(/\{o\}/g, owner).replace(/\{p\}/g, SITE_WORD[c.kind] ? SITE_WORD[c.kind].replace(/^(in|at|on|by|below|behind|under|down) (a |an |the )?/, 'the ') : 'the old place').replace(/\{e\}/g, story.event || 'what happened');
    note = { id: B.faded_letter, n: 1, title: `${cap(C.owner)} ${owner.split(' ')[0]}'s note`, text: line };
    items[free.splice(Math.floor(roll(s, 73) * free.length), 1)[0]] = note;
  }
  // every thing one of a kind (inner baskets and crates too)
  const stamp = (st, slot, depth) => {
    if (!st) return;
    if (!st.text) stampIdentity(st, identSeed(c.seed, c.x, c.y + depth * 997, c.z, slot, st.id), ctx);
    if (Array.isArray(st.items)) st.items.forEach((x, j) => stamp(x, slot * 31 + j + 1, depth + 1));
  };
  items.forEach((st, i) => stamp(st, i, 0));
  return { character: ch, owner, title: cap(C.title), note: note ? note.text : null, origin };
}
// a chest's fingerprint (tests and the debug overlay): everything a player could tell apart
export const chestPrint = items => JSON.stringify((items || []).map(st => st ? [st.id, st.n, st.dmg | 0, st.text || '', st.ess?.i?.s || 0] : 0));
// the game side (main.js blockEntity, after the table and HOOKS.loot): the chest's story from the generator, the
// place's power from SERVICES.power (src/magic/polarity.js); be.lore keeps what the chest is (shown on the screen)
export function furnishChestAt(game, be, x, y, z) {
  if (!Array.isArray(be?.items) || be.lore) return null;
  const dim = game.world?.dim | 0;
  let c = null; try { c = game.gen?.chestStoryAt?.(x, y, z, dim) || null; } catch { c = null; }
  let pw = { evil: 0, holy: 0 }; try { pw = SERVICES.power?.evilAt?.(game, x, y, z) || pw; } catch { /* no field yet */ }
  const r = furnishChest(be.items, { ...(c || { table: 'cache', kind: null, classic: false }), seed: game.seed | 0, x, y, z, dim, evil: pw.evil || 0, holy: pw.holy || 0 });
  if (r) be.lore = { c: r.character, o: r.owner, t: r.title };
  return r;
}
