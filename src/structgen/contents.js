// Story-first chest contents. What a chest holds is mostly decided by what the place was and what
// happened there; a smaller share (20-30%) is the classic table's luck, so the odds of valuables stay
// classic. Per site an identity (family colour, metal, wood, diet, names) keeps chests consistent; the
// story state (intact / abandoned / looted / burned / flooded / haunted) changes condition and quantity;
// links tie rooms together (a key in one chest for the vault in another, a letter naming the crypt).
// Written items (letters, rolls, logs) carry a few words from the site's own lore.
import { BY_NAME as B, ITEMS } from '../blocks.js';
import { H } from './core.js';
import { tableFor, TABLES } from './loot.js';
// rooms with a purpose, wealth and condition (structgen/lootlogic.js): what a house's rooms keep is drawn per container
import { STOCK, SCALE, stockLines, settle, conditionOf, wealthAt, wealthLevel, dwellingAt, purposeRole, workRole, emptyChance, affordable, AMOUNT } from './lootlogic.js';

// ---- categories (for consistency checks and state rules) ----
const CAT = {};
const cat = (c, names) => { for (const n of names) CAT[n] = c; };
cat('metal', ['iron_ingot', 'gold_ingot', 'copper_ingot', 'iron_ore', 'raw_iron', 'gold_block', 'iron_block', 'embersteel_scrap', 'embersteel_ingot', 'coal', 'charcoal', 'flint']);
cat('tool', ['wooden_pickaxe', 'wooden_axe', 'wooden_shovel', 'wooden_hoe', 'stone_pickaxe', 'stone_axe', 'stone_shovel', 'stone_hoe', 'iron_pickaxe', 'iron_axe', 'iron_shovel', 'iron_hoe', 'golden_pickaxe', 'golden_axe', 'shears', 'flint_striker', 'bucket', 'brush', 'skillet', 'flint_knife', 'iron_knife', 'fishing_rod', 'lead']);
cat('weapon', ['wooden_sword', 'stone_sword', 'iron_sword', 'golden_sword', 'skycrystal_sword', 'bow', 'arrow', 'tipped_arrow', 'mace', 'shield', 'tide_fork']);
cat('armour', ['leather_helmet', 'leather_chestplate', 'leather_leggings', 'leather_boots', 'chain_helmet', 'chain_chestplate', 'chain_leggings', 'chain_boots', 'iron_helmet', 'iron_chestplate', 'iron_leggings', 'iron_boots', 'golden_helmet', 'golden_chestplate', 'golden_boots', 'skycrystal_helmet']);
cat('food', ['bread', 'apple', 'wheat', 'potato', 'carrot', 'beetroot', 'onion', 'tomato', 'cabbage', 'egg', 'sugar', 'raw_beef', 'raw_meat', 'cooked_meat', 'raw_chicken', 'bacon', 'smoked_ham', 'dough', 'cookie', 'pumpkin_pie', 'melon_slice', 'dried_kelp', 'bramble_berries', 'honey_bottle', 'cooked_rabbit', 'kitchen_slush', 'golden_apple', 'golden_carrot', 'baked_potato', 'red_mushroom', 'brown_mushroom', 'mushroom_stew', 'milk_bucket']);
cat('food', ['cheese', 'aged_cheese', 'butter', 'barley', 'oats', 'rye', 'salt', 'jerky', 'dried_fish', 'dried_apple', 'dried_herbs', 'dried_mushrooms', 'pickles', 'sauerkraut', 'pickled_beets', 'pickled_onions', 'smoked_sausage', 'turnip', 'red_wine', 'mead', 'cider', 'rotten_food']);
cat('container', ['bowl', 'glass_flask', 'potion', 'barrel', 'flower_pot', 'crock', 'bucket', 'water_bucket', 'wooden_spoon']);
cat('metal', ['iron_nugget', 'copper_nugget']);
cat('written', ['book', 'paper', 'faded_letter', 'drawn_chart', 'wild_chart', 'tide_chart', 'enchanted_book', 'name_tag']);
cat('burial', ['bone', 'bone_meal', 'candle', 'old_coin', 'potsherd', 'keeper_token', 'lens_shard', 'tarnished_key', 'white_wool']);
cat('cloth', ['string', 'leather', 'white_wool', 'banner', 'rabbit_hide', 'feather']);
cat('farm', ['wheat_seeds', 'beetroot_seeds', 'pumpkin_seeds', 'melon_seeds', 'cabbage_seeds', 'tomato_seeds', 'bone_meal', 'straw', 'oak_sapling', 'birch_sapling', 'pine_sapling']);
export const categoryOf = name => CAT[name] || (/_dye$/.test(name) ? 'cloth' : /_sapling$|_log$/.test(name) ? 'farm' : /disc_/.test(name) ? 'relic' : 'misc');
export const PERISH = new Set(['bread', 'raw_beef', 'raw_meat', 'cooked_meat', 'raw_chicken', 'bacon', 'egg', 'milk_bucket', 'dough', 'cookie', 'pumpkin_pie', 'melon_slice', 'cooked_rabbit', 'mushroom_stew', 'red_mushroom', 'brown_mushroom', 'bramble_berries']);
const VALUABLE = new Set(['gold_ingot', 'gold_block', 'iron_ingot', 'skycrystal', 'golden_apple', 'enchanted_book', 'iron_sword', 'iron_chestplate', 'iron_helmet', 'iron_leggings', 'iron_boots', 'golden_sword', 'golden_helmet', 'saddle', 'name_tag', 'tarnished_key', 'iron_pickaxe', 'iron_axe', 'bow', 'shield']);

// ---- the site's identity: what recurs across its chests ----
const WOOD_LOG = { oak: 'oak_log', birch: 'birch_log', pine: 'pine_log', dusk: 'duskwood_log', amber: 'amberwood_log', canopy: 'canopy_log' };
const WOOD_SAP = { oak: 'oak_sapling', birch: 'birch_sapling', pine: 'pine_sapling', dusk: 'duskwood_sapling', amber: 'amberwood_sapling', canopy: 'canopy_sapling' };
const DIET = { desert: ['bread', 'potato', 'sugar'], north: ['cooked_rabbit', 'bramble_berries', 'potato', 'smoked_ham'], savanna: ['cooked_meat', 'wheat', 'melon_slice'], dark: ['red_mushroom', 'brown_mushroom', 'bread'], jungle: ['melon_slice', 'apple', 'cocoa_beans'], wet: ['dried_kelp', 'brown_mushroom', 'bread'], temperate: ['bread', 'apple', 'carrot'], birch: ['bread', 'apple', 'beetroot'] };
const COLOUR = { crimson: 'red', azure: 'blue', gold: 'yellow', sable: 'black' };
export function siteIdentity(plan, ctx) {
  if (plan && plan._lid) return plan._lid;
  const st = plan?.story, P = plan?.palette, id = plan ? plan.id : ctx.seed | 0;
  const dist = ctx.dist ?? 0, rich = ['castle', 'manor', 'treasury', 'vault'].includes(plan?.kind);
  const metal = dist > 2500 && H(id, 1, 2, 3) < 0.3 ? 'golden' : rich || dist > 900 ? 'iron' : 'stone';
  const lid = {
    colour: COLOUR[P?.bannerName] || ['red', 'blue', 'yellow', 'black', 'green', 'white'][Math.floor(H(id, 3, 4, 5) * 6)],
    metal, wood: P?.woodK || 'oak', diet: DIET[ctx.group] || DIET.temperate,
    names: st?.names || null, lines: st?.lines || [], who: st?.who, event: st?.event,
    state: stateOf(st), people: st?.people,
  };
  if (plan) plan._lid = lid;
  return lid;
}
export const stateOf = st => conditionOf(st);

// ---- role cores: what a room of this purpose holds, in this site's terms ----
// each returns lines [name, count, opts]; counts are before the state's scaling
const tool = (m, k) => (m === 'golden' ? 'golden_' : m === 'stone' ? 'stone_' : 'iron_') + k;
const CORE = {
  smithy: (L, r) => [[L.metal === 'stone' ? 'iron_ore' : 'iron_ingot', 1 + r(3)], ['coal', 2 + r(5)], [tool(L.metal, r(2) ? 'pickaxe' : 'axe'), 1, { worn: true, unfinished: true }], ['flint', 1 + r(2)], ['shears', 1, { worn: true, label: 'tongs' }], [r(2) ? 'iron_ingot' : 'copper_ingot', 1 + r(2)]],
  armoury: (L, r) => [[tool(L.metal === 'stone' ? 'iron' : L.metal, 'sword'), 1, { worn: r(2) }], ['arrow', 6 + r(12)], ['bow', 1, { worn: true }], [r(2) ? 'chain_helmet' : (L.metal === 'golden' ? 'golden_helmet' : 'iron_helmet'), 1, { worn: true }], ['shield', 1, { worn: true }], ['banner', 1, { family: true }]],
  barracks: (L, r) => [['arrow', 4 + r(10)], ['bread', 1 + r(3)], ['leather', 1 + r(3)], ['string', 1 + r(3)], ['faded_letter', 1, { write: 'muster' }], [L.metal === 'stone' ? 'stone_sword' : 'iron_sword', 1, { worn: true }]],
  kitchen: (L, r) => [[L.diet[0], 2 + r(4)], [L.diet[1], 1 + r(3)], [L.diet[2] || 'bread', 1 + r(3)], ['bowl', 1 + r(3)], ['glass_flask', 1 + r(2), { label: 'sealed jars' }], ['egg', r(4)], ['sugar', r(3)]],
  store: (L, r) => [['coal', 2 + r(6)], ['wheat', 2 + r(6)], ['straw', 2 + r(4)], ['string', 1 + r(3)], [WOOD_LOG[L.wood] || 'oak_log', 2 + r(5)], ['torch', 2 + r(5)], ['wheat_seeds', 2 + r(4)]],
  cellar: (L, r) => [['potato', 2 + r(5)], ['carrot', 2 + r(4)], ['apple', 1 + r(4)], [L.diet[0], 1 + r(3)], ['glass_flask', 1 + r(2), { label: 'sealed jars' }], ['honey_bottle', r(2)]],
  library: (L, r) => [['book', 2 + r(4)], ['paper', 2 + r(6)], ['faded_letter', 1, { write: 'archive' }], ['candle', 1 + r(3)], [r(3) ? 'drawn_chart' : 'wild_chart', r(2)], ['glass_flask', r(2)]],
  bedroom: (L, r) => [[L.colour + '_dye', 1 + r(2), { family: true }], ['candle', 1 + r(3)], ['book', r(2)], ['faded_letter', 1, { write: 'private' }], ['old_coin', 1 + r(4)], ['string', r(3)]],
  house: (L, r) => [[L.diet[0], 1 + r(4)], [L.diet[1], 1 + r(3)], ['wheat_seeds', 1 + r(4)], [tool(L.metal === 'golden' ? 'iron' : L.metal, r(2) ? 'hoe' : 'shovel'), 1, { worn: true }], [L.colour + '_dye', r(2), { family: true }], ['torch', 1 + r(3)], ['bowl', r(2)]],
  crypt: (L, r) => [['bone', 2 + r(5)], ['candle', 1 + r(3)], ['old_coin', 1 + r(5)], ['potsherd', r(3)], ['white_wool', r(2), { label: 'shroud' }], ['banner', r(2), { family: true }], ['faded_letter', r(3) === 0 ? 1 : 0, { write: 'epitaph' }]],
  cell: (L, r) => [['bone', 1 + r(4)], ['string', r(3)], ['kitchen_slush', r(2)], ['bowl', r(2)], ['faded_letter', r(4) === 0 ? 1 : 0, { write: 'tally' }]],
  treasury: (L, r) => [['gold_ingot', 2 + r(5)], ['old_coin', 4 + r(10)], ['iron_ingot', 1 + r(4)], ['gold_block', r(4) === 0 ? 1 : 0], ['tarnished_key', 0], ['faded_letter', 1, { write: 'ledger' }]],
  mine: (L, r) => [['coal', 3 + r(6)], ['torch', 2 + r(8)], [tool(L.metal === 'golden' ? 'iron' : L.metal, 'pickaxe'), 1, { worn: true }], ['iron_ore', r(3)], ['bread', 1 + r(2)], ['mine_track', r(6)], ['faded_letter', r(3) === 0 ? 1 : 0, { write: 'shift' }]],
  ship: (L, r) => [['paper', 1 + r(4)], ['dried_kelp', 2 + r(6)], ['wheat', 2 + r(8)], ['coal', 1 + r(4)], ['tide_chart', r(3) === 0 ? 1 : 0], ['faded_letter', 1, { write: 'log' }], ['old_coin', r(6)]],
  traveller: (L, r) => [['bread', 1 + r(3)], ['torch', 2 + r(5)], ['stick', 2 + r(4)], [tool(L.metal === 'golden' ? 'iron' : L.metal, r(2) ? 'pickaxe' : 'axe'), 1, { worn: true }], [WOOD_SAP[L.wood] || 'oak_sapling', 1 + r(2)], ['faded_letter', 1, { write: 'note' }]],
  herbalist: (L, r) => [['red_mushroom', 1 + r(3)], ['brown_mushroom', 1 + r(3)], ['glass_flask', 1 + r(3), { label: 'remedies' }], ['sugar', r(3)], ['potion', r(2)], ['faded_letter', 1, { write: 'remedy' }]],
  camp: (L, r) => [['arrow', 4 + r(10)], ['bread', 1 + r(3)], ['leather', 1 + r(2)], ['flint', 1 + r(3)], ['banner', 1, { family: true }], ['faded_letter', r(2), { write: 'orders' }]],
  gate: (L, r) => [['obsidian', 1 + r(2)], ['flint', 1 + r(3)], ['flint_striker', 1, { worn: true }], ['gold_ingot', r(3)], ['ember_quartz', 1 + r(4)]],
};
// rooms and kinds -> core role
const ROLE = { pantry: 'pantry', workshop: 'workshop', shrine: 'shrine', wash: 'wash', study: 'library', hearth: 'kitchen', cottage: 'house', house: 'house', shop: 'house', homestead: 'house', village_ruin: 'house', settlement: 'house', bedroom: 'bedroom', kitchen: 'kitchen', store: 'store', cellar: 'cellar', smithy: 'smithy', armoury: 'armoury', barracks: 'barracks',
  library: 'library', crypt: 'crypt', cell: 'cell', treasury: 'treasury', mine: 'mine', dungeon: 'store', siege_camp: 'camp', battlefield: 'camp', ruin: 'crypt', castle: 'barracks', manor: 'bedroom', burned_farmstead: 'house', plague_pit: 'crypt',
  tomb: 'crypt', vault: 'treasury', watchtower: 'barracks', hermit_hut: 'herbalist', snow_dome: 'store', shipwreck: 'ship', sunken: 'ship', raider_camp: 'camp', sanctum: 'library', deep_city: 'crypt', citadel: 'treasury',
  ruined_gate: 'gate', bastion: 'treasury', ember_hall: 'armoury', void_city: 'treasury', void_ship: 'treasury', waystone: 'traveller', trail_ruin: 'crypt', desert_ruin: 'crypt', jungle_ruin: 'crypt', ritual: 'crypt', guard: 'barracks' };
export const roleOf = t => ROLE[t] || (CORE[t] || STOCK[t] ? t : 'store');

// ---- written items: a few words of the site's own lore ----
const POINTER = { crypt: 'what we buried is under the chapel', vault: 'the key stays above. the door stays shut', cellar: 'the jars are in the cellar. do not open them', catacombs: 'there are more of them below', refuge: 'we went down. take the ladder', sally: 'if the gate falls, the tunnel' };
export const HOWTO = {
  brew: ['Brewer\'s note', 'Ale: water in the cauldron, six barley, a fire under it. Boil.', 'Ladle it to an empty barrel beside. Draw with a mug after a day.'],
  vintner: ['Vintner\'s note', 'Wine: twelve grapes in a dry cauldron, tread thrice, barrel it.', 'Leave it sealed: three weeks is good, sixty days is gold. Tapped, it sours.'],
};
export function writing(kind, L, h, link) {
  if (HOWTO[kind]) return HOWTO[kind].slice(1);   // the brewer's and the vintner's own instructions
  const lines = L.lines.length ? L.lines : ['· | ·'];
  const pick = k => lines[Math.floor(H(Math.floor(h * 1e6), k, 1, 9) * lines.length) % lines.length];
  const n = L.names || {};
  const head = { muster: `${n.title ? n.title + ' ' : ''}${n.name || '░░'}. ${n.name2 || '░░'}. the ${n.n || 'last'} watch.`, ledger: 'counted twice. one short.', tally: '| | | | / | | |', shift: `shift ${n.n || '░'}. the seam ran deeper`, log: `bound for ${n.place || '░░'}`, remedy: 'boil it. do not breathe it.', orders: 'hold the line. burn nothing.', epitaph: n.name ? `${n.name}. kept the lamps` : 'kept the lamps', archive: pick(2), private: pick(3), note: 'you are not the first' }[kind] || pick(4);
  const text = [head];
  if (link && POINTER[link]) text.push(POINTER[link]);
  else if (H(Math.floor(h * 1e6), 7, 1, 9) < 0.5 && lines.length) { const l2 = pick(5); if (l2 !== head) text.push(l2); }
  return text;
}

// ---- links across one site's chests ----
function links(plan) {
  if (!plan || plan._links) return plan?._links || {};
  const chests = [...plan.markers.entries()].filter(([, m]) => m.t === 'chest' && !m.scene).map(([k, m]) => [k, m]);
  const L = { key: null, letter: null, letterTo: null };
  const vault = chests.find(([, m]) => m.table === 'treasury');
  const others = chests.filter(([, m]) => m.table !== 'treasury' && m.table !== 'cell').sort((a, b) => H(plan.id, a[0].length, b[0].length, 1) - 0.5);
  if (vault && others.length) L.key = others[Math.floor(H(plan.id, 11, 3, 7) * others.length)][0];
  const below = (plan.under || []).map(u => u.name);
  const to = below.includes('catacombs') ? 'catacombs' : below.includes('manor_crypt') || below.includes('crypt') ? 'crypt' : below.includes('refuge') ? 'refuge' : below.includes('sally_port') ? 'sally' : below.includes('cellar') ? 'cellar' : vault ? 'vault' : null;
  if (to && others.length) { L.letter = others[Math.floor(H(plan.id, 13, 5, 7) * others.length)][0]; L.letterTo = to; }
  plan._links = L;
  return L;
}

// ---- the composer ----
// x,y,z: chest; role: room/kind table name; plan: structgen plan or null; ctx {group, dist, y, seed};
// r: rng; returns { stacks, core, rand } (core/rand: counts of stacks from each share)
export function composeChest(x, y, z, table, plan, ctx, r, o = {}) {
  const found = dwellingAt(plan, x, y, z), house = found?.house || null, hh = house?.household || null;
  // where it stands decides the role: the room's own purpose first (houses with rooms), else the table it was marked with
  let role = purposeRole(found) || roleOf(table);
  if (role === 'workshop' && hh) role = workRole(hh.trade);
  // a plan-less scene chest still has its own identity (not one shared by all of them)
  const L = siteIdentity(plan, plan ? ctx : { ...ctx, seed: (H(x >> 4, 3, z >> 4, 41) * 1e6) | 0 });
  const state = o.state || (house ? conditionOf(plan?.story, house) : L.state);
  const wealth = o.wealth ?? wealthAt(plan, x, y, z, plan?.kind || ctx.kind, house), lvl = wealthLevel(wealth);
  const ri = n => Math.floor(r() * n);
  let lines;
  if (STOCK[role]) lines = stockLines(role, lvl, r, { metal: L.metal, wood: WOOD_LOG[L.wood], colour: L.colour, trade: hh?.trade, items: hh?.items });
  else {   // the other places keep their role's things, but never all of them and never the same amounts
    const all = (CORE[role] || CORE.store)(L, ri);
    lines = all.filter(([, , op]) => op?.write || r() < 0.72).map(([name, n, op]) => [name, n > 1 ? Math.max(1, Math.round(n * AMOUNT[lvl] * (0.6 + r() * 0.8))) : n, op]);
    if (!lines.some(l => l[1] > 0)) lines = all.slice(0, 2);
  }
  const key = x + ',' + y + ',' + z, lk = links(plan);
  const linked = [];
  if (lk.key === key) linked.push(['tarnished_key', 1, { link: 'vault' }]);
  if (lk.letter === key) linked.push(['faded_letter', 1, { write: 'private', link: lk.letterTo }]);
  const mult = SCALE[state] ?? 0.7;
  const core = [];
  for (const [name, n0, op = {}] of [...lines, ...linked]) {
    let name2 = name, n = n0;
    if (!n || B[name] === undefined) continue;
    if (op.write && !op.link && r() > (role === 'library' ? 0.6 : 0.3)) continue;   // written things are few
    const c = categoryOf(name);
    if (state === 'looted' && VALUABLE.has(name) && !op.link && r() < 0.8) continue;           // looters took what was worth taking
    if (state === 'burned' && (c === 'written' || c === 'cloth' || c === 'food' || name.startsWith('wooden'))) { if (op.write) continue; name2 = r() < 0.5 ? 'charcoal' : null; if (!name2) continue; }
    if (state === 'flooded' && c === 'written' && !op.link) continue;
    if (name2 === name) n = Math.max(1, Math.round(n * mult * (0.8 + r() * 0.4)));
    core.push({ name: name2, n, op });
  }
  // what looters leave and what the dead keep; some containers were emptied (or never filled)
  const stripped = r() < emptyChance(state, lvl);
  if (stripped) core.splice(0, core.length, ...core.filter(c => c.op.link));
  if (state === 'looted') core.push({ name: r() < 0.5 ? 'potsherd' : 'paper', n: 1 + ri(2), op: {} });
  if (state === 'haunted') core.push({ name: r() < 0.5 ? 'bone' : 'candle', n: 1 + ri(3), op: {} });
  // the dust of years: webs and scraps in places long left
  if ((state === 'ruined' && r() < 0.35) || (state === 'abandoned' && r() < 0.18)) core.push({ name: r() < 0.5 ? 'silk_web' : r() < 0.5 ? 'string' : 'bone', n: 1 + ri(2), op: {} });
  // the classic luck: 20-30% of the chest's stacks from the classic table of this room/kind
  const share = 0.2 + r() * 0.1, want = stripped || !core.length ? 0 : Math.max(0, Math.floor(core.length * share / (1 - share) + r()));
  const rand = rollFlat(tableFor(table) || tableFor('cache'), r, ctx, want).filter(s => affordable(s.name, lvl) && !(state !== 'intact' && /_sapling$/.test(s.name)));
  // assemble
  const out = [], used = new Set();
  const place = (name, n, op = {}, src) => {
    const id = B[name]; if (id === undefined || n <= 0) return;
    const d = ITEMS[id], max = d?.maxStack ?? 64;
    let slot = Math.floor(r() * 27), k = 0; while (used.has(slot) && k++ < 27) slot = (slot + 1) % 27; if (used.has(slot)) return; used.add(slot);
    const s = { id, n: Math.min(n, max), slot, src };
    if (d && d.durability && op.worn !== false && (op.worn || state !== 'intact' || r() < 0.3)) s.dmg = Math.min(d.durability - 1, Math.floor(d.durability * (op.unfinished ? 0.15 + r() * 0.2 : op.worn ? 0.35 + r() * 0.5 : r() * 0.4)));
    if (op.write) { s.text = writing(op.write, L, H(x, y, z, 17), op.link); s.title = HOWTO[op.write]?.[0] || { muster: 'Muster roll', ledger: 'Ledger page', log: 'Logbook page', shift: 'Pit tally', remedy: 'Remedy', orders: 'Torn order', epitaph: 'Epitaph', tally: 'Scratched slate' }[op.write] || 'Faded letter'; }
    out.push(s);
  };
  for (const c of core) place(c.name, c.n, c.op, 'core');
  for (const s of rand) place(s.name, s.n, { worn: s.worn }, 'rand');
  settle(out, state, r);   // time has passed: no fresh bread where nobody lives
  return { stacks: out, core: out.filter(s => s.src === 'core').length, rand: out.filter(s => s.src === 'rand').length, role, state, wealth, level: lvl };
}
// k picks from a table's live entries (classic weights, empties skipped)
function rollFlat(table, r, ctx, k) {
  const live = [];
  for (const pool of table || []) {
    const ok = pool.entries.filter(e => e[1] > 0 && B[e[0]] !== undefined && (!e[4] || !e[4].when || e[4].when(ctx)));
    const sum = ok.reduce((a, e) => a + e[1], 0) + (pool.empty || 0), rolls = (pool.rolls[0] + pool.rolls[1]) / 2;
    for (const e of ok) live.push([e, e[1] / sum * rolls]);   // classic odds: entry share of its pool x the pool's rolls
  }
  const total = live.reduce((a, [, w]) => a + w, 0), out = [];
  for (let i = 0; i < k && total > 0; i++) {
    let u = r() * total;
    for (const [e, w] of live) { u -= w; if (u <= 0) { out.push({ name: e[0], n: e[2] + Math.floor(r() * (e[3] - e[2] + 1)), worn: e[4]?.worn }); break; } }
  }
  return out;
}
export { TABLES };
