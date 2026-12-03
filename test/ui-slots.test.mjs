// Inventory UX (src/ui.js) without a browser: a tiny fake DOM, the real UI.prototype and the real Player.give.
// Covers the classic slot rules, the dupe guards and the item-conservation invariant under 10k random actions.
import test from 'node:test';
import { unitsOf } from '../src/magic/essence.js';
import assert from 'node:assert/strict';

// ---------- fake DOM (just enough for ui.js screens) ----------
const winL = {};
class El {
  constructor(tag) {
    this.tagName = String(tag).toUpperCase(); this.children = []; this.parentElement = null; this._cls = new Set(); this._l = {}; this.dataset = {};
    this.style = { setProperty(k, v) { this[k] = v; } };
    const cls = this._cls;
    this.classList = { add: (...c) => c.forEach(x => cls.add(x)), remove: (...c) => c.forEach(x => cls.delete(x)), contains: c => cls.has(x => x === c) || cls.has(c), toggle: (c, f) => { const on = f === undefined ? !cls.has(c) : !!f; if (on) cls.add(c); else cls.delete(c); return on; } };
    this.value = ''; this.offsetWidth = 40; this.offsetHeight = 20;
  }
  set className(v) { this._cls.clear(); String(v).split(/\s+/).filter(Boolean).forEach(c => this._cls.add(c)); }
  get className() { return [...this._cls].join(' '); }
  set innerHTML(v) { this.children.forEach(c => (c.parentElement = null)); this.children = []; this._html = v; }
  get innerHTML() { return this._html || ''; }
  set textContent(v) { this.innerHTML = ''; this._text = v; }
  get textContent() { return this._text || ''; }
  appendChild(c) { if (c.parentElement) c.remove(); c.parentElement = this; this.children.push(c); return c; }
  append(...cs) { cs.forEach(c => typeof c === 'object' && this.appendChild(c)); }
  prepend(c) { if (c.parentElement) c.remove(); c.parentElement = this; this.children.unshift(c); }
  remove() { const p = this.parentElement; if (p) { p.children = p.children.filter(x => x !== this); this.parentElement = null; } }
  addEventListener(t, f) { (this._l[t] ||= []).push(f); }
  fire(t, e) { for (const f of this._l[t] || []) f(e); }
  walk(f) { f(this); for (const c of this.children) c.walk(f); }
  querySelectorAll(sel) { const c = sel.replace(/^\./, ''), out = []; for (const k of this.children) k.walk(e => { if (e._cls.has(c)) out.push(e); }); return out; }
  querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
  getBoundingClientRect() { return { left: 0, top: 0, right: 36, bottom: 36 }; }
  getContext() { const img = (w = 16, h = 16) => ({ data: new Uint8ClampedArray(w * h * 4), width: w, height: h }); return new Proxy({}, { get: (_, k) => (k === 'getImageData' ? (x, y, w, h) => img(w, h) : k === 'createImageData' ? (w, h) => img(w, h) : () => {}), set: () => true }); }
  toDataURL() { return ''; }
  focus() {} blur() {}
}
const body = new El('body'), root = new El('div'); body.appendChild(root);
globalThis.document = {
  createElement: t => new El(t), body, getElementById: () => root, documentElement: { style: { setProperty() {} } },
  querySelectorAll: s => body.querySelectorAll(s), addEventListener() {}, exitPointerLock() {},
};
globalThis.addEventListener = (t, f) => { (winL[t] ||= []).push(f); };
globalThis.innerWidth = 1280; globalThis.innerHeight = 720;
let reported = 0; globalThis.fetch = async () => { reported++; return {}; };
const quiet = console.log; console.log = (...a) => { if (String(a[0]).startsWith('EW-ERROR')) return; quiet(...a); };

await import('../src/gameplay_blocks.js');   // registers the bundle and other content items
const { UI } = await import('../src/ui.js');
const { Player } = await import('../src/player.js');
const { ITEMS, BY_NAME: B } = await import('../src/blocks.js');

// ---------- a game with the real slot logic ----------
let lastUi = null;
function makeGame(mode = 'survival') {
  lastUi?.close();   // earlier tests' window listeners go quiet once their screen is closed
  const game = { version: 'test', playing: false, settings: {}, audio: { play() {}, mob() {} }, events: { emit() {} }, entities: { list: [] } };
  const p = Object.create(Player.prototype);
  Object.assign(p, { game, inv: new Array(36).fill(null), armor: new Array(4).fill(null), offhand: [null], sel: 0, mode, known: new Set(), tried: {}, knownEnch: new Set(), level: 30, xp: 0, addXp() {} });
  game.piled = 0; game.piles = []; game.stash = (stacks) => { for (const st of stacks) game.piled += stackCount(st); game.piles.push(stacks); return [0, 0, 0]; };
  game.player = p; game.dropped = 0; game.dropStack = (s) => { game.dropped += stackCount(s); };
  const ui = Object.create(UI.prototype);
  const hud = new El('div'), cache = {}; hud.querySelector = (s) => (cache[s] ||= new El('div'));
  const bottom = new El('div'), hotbar = new El('div'); bottom.appendChild(hotbar); for (let i = 0; i < 9; i++) hotbar.appendChild(new El('div'));
  Object.assign(ui, { game, root, iconCache: {}, cursor: null, screen: null, chatOpen: false, hud, hotbar, cursorEl: new El('div'), tooltip: new El('div'), ledger: { dropped: 0, used: 0, made: 0 } });
  ui.icon = () => '';
  game.ui = ui; lastUi = ui;
  return { game, p, ui };
}
const ev = (o = {}) => ({ button: 0, shiftKey: false, ctrlKey: false, isTrusted: true, buttons: 0, deltaY: 0, preventDefault() {}, stopPropagation() {}, ...o });
const slotsOf = (ui) => { const out = []; ui.screen?.el.walk(e => { if (e._cls.has('slot') && typeof e.onmousedown === 'function') out.push(e); }); return out; };
const gridSlots = (ui) => slotsOf(ui).filter(e => e._grid);
const mouseup = () => (winL.mouseup || []).forEach(f => f(ev()));
const key = (code, o = {}) => (winL.keydown || []).forEach(f => f(ev({ code, target: { tagName: 'DIV' }, ...o })));
// the grid element of a given array index (slots carry their array via closure; find by content identity)
const elFor = (ui, arr, i) => gridSlots(ui).find(e => { let hit = false; const keep = ui.hoverSlot; e.onmouseenter(ev()); hit = ui.hoverSlot?.arr === arr && ui.hoverSlot?.i === i; e.onmouseleave(); ui.hoverSlot = keep; return hit; });
const stackCount = s => !s ? 0 : s.items ? s.items.reduce((a, x) => a + stackCount(x), 0) : s.n;   // every leaf, all the way down

test('drop outside the panel: left throws the stack, right throws one', () => {
  const { ui, game } = makeGame(); ui.inventory();
  ui.cursor = { id: B.dirt, n: 10 };
  ui.screen.el.fire('mousedown', ev({ button: 2, target: ui.screen.el }));
  assert.equal(ui.cursor.n, 9); assert.equal(game.dropped, 1);
  ui.screen.el.fire('mousedown', ev({ button: 0, target: ui.screen.el }));
  assert.equal(ui.cursor, null); assert.equal(game.dropped, 10); assert.equal(ui.ledger.dropped, 10);
  assert.equal(ui.itemLoss, undefined);
});

test('shift-click: armour into its slot and back out; hotbar <-> main with no container', () => {
  const { ui, p } = makeGame(); p.inv[0] = { id: B.iron_helmet, n: 1, dmg: 0 }; p.inv[1] = { id: B.dirt, n: 5 }; p.inv[12] = { id: B.cobblestone, n: 3 };
  ui.inventory();
  ui.clickSlot(p.inv, 0, ev({ shiftKey: true }));
  assert.equal(p.armor[ITEMS[B.iron_helmet].armor.slot]?.id, B.iron_helmet); assert.equal(p.inv[0], null);
  ui.clickSlot(p.armor, ITEMS[B.iron_helmet].armor.slot, ev({ shiftKey: true }));
  assert.equal(p.armor[ITEMS[B.iron_helmet].armor.slot], null); assert.ok(p.inv.some(s => s?.id === B.iron_helmet));
  ui.clickSlot(p.inv, 1, ev({ shiftKey: true }));
  assert.equal(p.inv[1], null); assert.equal(p.inv.slice(9).find(s => s?.id === B.dirt)?.n, 5);
  ui.clickSlot(p.inv, 12, ev({ shiftKey: true }));
  assert.equal(p.inv[12], null); assert.equal(p.inv.slice(0, 9).find(s => s?.id === B.cobblestone)?.n, 3);
});

test('shift-click on the crafting result crafts as many as fit, then stops (no spill on the ground)', () => {
  const { ui, p, game } = makeGame(); ui.inventory();
  const grid = [...ui.watchArrs].find(a => a.length === 4 && a !== p.armor);
  for (let i = 0; i < 36; i++) p.inv[i] = { id: B.cobblestone, n: 64 };
  p.inv[35] = { id: B.oak_planks, n: 60 };    // room for 4 more planks only
  grid[0] = { id: B.oak_log, n: 10 };
  // the result is recomputed through the grid slot's onChange: pick the logs up and put them back
  const g0 = elFor(ui, grid, 0); g0.onmousedown(ev({ isTrusted: undefined })); ui.lastClick = null; g0.onmousedown(ev({ isTrusted: undefined }));
  const out = slotsOf(ui).find(e => e._cls.has('big'));
  out.onmousedown(ev({ shiftKey: true }));
  assert.equal(p.inv[35].n, 64); assert.equal(grid[0].n, 9); assert.equal(game.dropped, 0);
});

test('F over a slot swaps it with the offhand; number keys respect what a slot accepts', () => {
  const { ui, p } = makeGame(); p.inv[10] = { id: B.bread, n: 4 }; p.inv[2] = { id: B.dirt, n: 1 }; ui.inventory();
  const el = elFor(ui, p.inv, 10); el.onmouseenter(ev());
  key('KeyF'); assert.equal(p.offhand[0]?.id, B.bread); assert.equal(p.inv[10], null);
  const hs = ITEMS[B.iron_helmet].armor.slot, arm = elFor(ui, p.armor, hs); arm.onmouseenter(ev());
  key('Digit3'); assert.equal(p.armor[hs], null, 'dirt never goes on the head'); assert.equal(p.inv[2]?.id, B.dirt);
});

test('anvil and grindstone previews cannot be taken by keys, wheel or drags (no free result)', () => {
  const { ui, p } = makeGame(); p.inv[0] = { id: B.iron_sword, n: 1, dmg: 40 }; p.inv[1] = { id: B.iron_sword, n: 1, dmg: 50 };
  ui.grindstoneScreen();
  ui.clickSlot(p.inv, 0, ev({ shiftKey: true })); ui.clickSlot(p.inv, 1, ev({ shiftKey: true }));
  const prev = gridSlots(ui).find(e => { e.onmouseenter(ev()); const hit = ui.hoverSlot?.filter?.preview; e.onmouseleave(); return hit; });
  assert.ok(prev && prev._stack, 'the grindstone shows a result');
  prev.onmouseenter(ev()); key('Digit5'); key('KeyF'); key('KeyQ', { ctrlKey: true }); prev.onwheel(ev({ deltaY: 1 })); prev.onmouseleave();
  ui.cursor = { id: B.dirt, n: 4 }; elFor(ui, p.inv, 20).onmousedown(ev()); prev.onmouseenter(ev()); mouseup();
  assert.equal(p.inv[4], null); assert.equal(p.offhand[0], null); assert.equal(ui.ledger.made, 0); assert.equal(ui.ledger.dropped, 0);
  assert.equal(p.inv.filter(s => s?.id === B.iron_sword).length, 0, 'both swords still in the grindstone');
  assert.equal(p.inv[20]?.n, 4);
  ui.cursor = null; prev.onmousedown(ev({ shiftKey: true }));   // paying for it: inputs used, one sword made
  assert.equal(ui.ledger.used, 2); assert.equal(ui.ledger.made, 1); assert.equal(p.inv.filter(s => s?.id === B.iron_sword).length, 1);
});

test('double chest: 54 slots in two halves; shift-click fills the left half first and takes from either', () => {
  const { ui, p } = makeGame(); const L = new Array(27).fill(null), R = new Array(27).fill(null);
  L.fill({ id: B.cobblestone, n: 64 }); L[26] = { id: B.dirt, n: 60 }; R[5] = { id: B.dirt, n: 1 };
  L.forEach((s, i) => (L[i] = s && { ...s }));
  ui.chestScreen([L, R]);
  assert.equal(gridSlots(ui).length, 54 + 36);
  p.inv[0] = { id: B.dirt, n: 10 };
  ui.clickSlot(p.inv, 0, ev({ shiftKey: true }));
  assert.equal(L[26].n, 64); assert.equal(R[5].n, 7, 'matching stacks in both halves are topped up first');
  ui.clickSlot(R, 5, ev({ shiftKey: true })); assert.equal(R[5], null); assert.equal(p.inv.find(s => s?.id === B.dirt)?.n, 7);
  assert.equal(ui.itemLoss, undefined);
});

test('a drag never paints into armour slots or output slots; right-click on a different stack swaps', () => {
  const { ui, p } = makeGame(); ui.inventory();
  ui.cursor = { id: B.dirt, n: 8 };
  const hs = ITEMS[B.iron_helmet].armor.slot, arm = elFor(ui, p.armor, hs), a = elFor(ui, p.inv, 20), b = elFor(ui, p.inv, 21);
  a.onmousedown(ev()); arm.onmouseenter(ev()); b.onmouseenter(ev()); mouseup();
  assert.equal(p.armor[hs], null); assert.equal(p.inv[20].n, 4); assert.equal(p.inv[21].n, 4); assert.equal(ui.cursor, null);
  ui.cursor = { id: B.stick, n: 2 };
  ui.clickSlot(p.inv, 20, ev({ button: 2 }));
  assert.equal(p.inv[20].id, B.stick); assert.equal(ui.cursor.id, B.dirt);
});

test('a touch tap with a carried stack places at once (no drag left waiting for a mouseup)', () => {
  const { ui, p } = makeGame(); ui.inventory(); ui.cursor = { id: B.dirt, n: 3 };
  elFor(ui, p.inv, 30).onmousedown(ev({ isTrusted: undefined }));
  assert.equal(p.inv[30]?.n, 3); assert.equal(ui.drag ?? null, null);
});

test('closing mid-drag gives the stack back once (no dupe from a late mouseup)', () => {
  const { ui, p } = makeGame(); ui.inventory(); ui.cursor = { id: B.dirt, n: 6 };
  elFor(ui, p.inv, 30).onmousedown(ev()); elFor(ui, p.inv, 31).onmouseenter(ev());
  ui.close(); mouseup();
  assert.equal(p.inv.reduce((a, s) => a + stackCount(s), 0), 6);
});

test('pick block: selects the hotbar slot, else swaps it in from the main inventory', () => {
  const { ui, p } = makeGame(); p.inv[4] = { id: B.dirt, n: 5 }; p.inv[20] = { id: B.cobblestone, n: 9 }; p.inv[0] = { id: B.stick, n: 1 }; p.sel = 0;
  assert.equal(ui.pickBlock(B.dirt), 'select'); assert.equal(p.sel, 4);
  p.sel = 0; assert.equal(ui.pickBlock(B.cobblestone), 'swap');
  assert.equal(p.inv[p.sel].id, B.cobblestone); assert.equal(p.inv[0].id, B.stick, 'the occupied selected slot is kept, an empty one is used');
  assert.equal(ui.pickBlock(B.oak_log), null);
});

test('hotbar refill is off by default and refills from the main inventory when on', () => {
  const { ui, p, game } = makeGame(); const prev = { id: B.dirt, n: 0 }; p.inv[22] = { id: B.dirt, n: 40 };
  assert.equal(ui.refillHeld(prev), false);
  game.settings.refill = true; assert.equal(ui.refillHeld(prev), true);
  assert.equal(p.inv[0].n, 40); assert.equal(p.inv[22], null);
});

test('tooltip follows the pointer and stays on screen', () => {
  const { ui } = makeGame(); ui.tooltip.offsetWidth = 200; ui.tooltip.offsetHeight = 60;
  ui.mx = 1270; ui.my = 715; ui.showTip({ id: B.dirt, n: 1 }, new El('div'));
  assert.ok(parseFloat(ui.tooltip.style.left) + 200 <= 1280); assert.ok(parseFloat(ui.tooltip.style.top) + 60 <= 720);
  ui.mx = 100; ui.my = 100; ui.placeTip(); assert.equal(ui.tooltip.style.left, '114px');
});

test('nothing known before trying: the tooltip shows no stats for an untried sword', () => {
  const { ui, p } = makeGame(); ui.showTip({ id: B.iron_sword, n: 1, dmg: 0 }, new El('div'));
  assert.ok(!/Damage \d/.test(ui.tooltip.innerHTML)); assert.match(ui.tooltip.innerHTML, /Damage \?/, 'known to exist, not its value');
  p.tried.hit = new Set([B.iron_sword]); ui.showTip({ id: B.iron_sword, n: 1, dmg: 0 }, new El('div'));
  assert.match(ui.tooltip.innerHTML, /Damage \d/);
});

test('the watchdog still restores a click that destroys items', () => {
  const { ui, p } = makeGame(); p.inv[0] = { id: B.white_wool, n: 8 };
  const real = ui._clickSlot; ui._clickSlot = function () { p.inv[0].n = 2; };
  ui.clickSlot(p.inv, 0, ev({ button: 2 }));
  ui._clickSlot = real;
  assert.equal(p.inv[0].n, 8); assert.equal(ui.itemLoss, 1);
});

// ---------- bundles ----------
const BUN = B.gathered_bundle;
const bundle = (...xs) => ({ id: BUN, n: 1, items: xs.map(([id, n]) => ({ id, n })) });
test('bundles: left pours a held bundle into one (cap 64, rest stays held), right moves one stack', () => {
  const { ui, p } = makeGame(); ui.inventory();
  p.inv[0] = bundle([B.stick, 50]); ui.cursor = bundle([B.feather, 10], [B.string, 10]);
  ui.clickSlot(p.inv, 0, ev());
  assert.equal(ui.bundleCount(p.inv[0]), 64); assert.equal(ui.bundleCount(ui.cursor), 6);
  p.inv[1] = bundle([B.stick, 1]); ui.cursor = bundle([B.feather, 3], [B.string, 4]);
  ui.clickSlot(p.inv, 1, ev({ button: 2 }));
  assert.equal(ui.bundleCount(p.inv[1]), 5); assert.equal(ui.bundleCount(ui.cursor), 3);
  ui.clickSlot(p.inv, 1, ev());
  assert.equal(ui.bundleCount(p.inv[1]), 8); assert.equal(ui.cursor, null, 'an emptied bundle on the hand disappears');
  assert.equal(ui.itemLoss, undefined);
});
test('bundles: shift pours into the first other bundle; double-click gathers all bundles; shift moves a loose thing into a matching bundle on the way', () => {
  const { ui, p } = makeGame(); ui.inventory();
  p.inv[0] = bundle([B.stick, 10]); p.inv[5] = bundle([B.feather, 7]);
  ui.clickSlot(p.inv, 5, ev({ shiftKey: true }));
  assert.equal(p.inv[5], null); assert.equal(ui.bundleCount(p.inv[0]), 17);
  p.inv[3] = bundle([B.string, 5]); p.inv[4] = bundle([B.wheat_seeds, 6]);
  ui.cursor = p.inv[0]; p.inv[0] = null;
  ui.gather(ui.cursor, false);
  assert.equal(ui.bundleCount(ui.cursor), 28); assert.equal(p.inv[3], null); assert.equal(p.inv[4], null);
  p.inv[0] = ui.cursor; ui.cursor = null;
  p.inv[9] = { id: B.wheat_seeds, n: 30 };
  ui.clickSlot(p.inv, 9, ev({ shiftKey: true }));
  assert.equal(p.inv[9], null); assert.equal(ui.bundleCount(p.inv[0]), 58, 'a shift-click moves into a matching bundle already in the hotbar (Leif)');
  assert.equal(ui.itemLoss, undefined);
});

test('Leif: a click onto another family swaps; the same family groups (a bouquet); onto a bundle puts in (right: one)', () => {
  const { ui, p } = makeGame(); ui.inventory();
  p.inv[9] = { id: B.red_flower, n: 4 }; ui.cursor = { id: B.raw_iron, n: 3 };
  ui.clickSlot(p.inv, 9, ev());
  assert.equal(p.inv[9].id, B.raw_iron); assert.equal(ui.cursor.id, B.red_flower, 'another family: swapped');
  ui.clickSlot(p.inv, 9, ev({ button: 2 }));
  assert.equal(p.inv[9].id, B.red_flower); assert.equal(ui.cursor.id, B.raw_iron, 'right-click swaps too');
  ui.cursor = { id: B.yellow_flower, n: 3 }; ui.clickSlot(p.inv, 9, ev());
  assert.equal(p.inv[9].id, B.bouquet, 'flowers pressed together: a bouquet'); assert.equal(ui.cursor, null); assert.equal(ui.bundleCount(p.inv[9]), 7);
  ui.cursor = { id: B.yellow_flower, n: 3 }; ui.clickSlot(p.inv, 9, ev()); assert.equal(ui.bundleCount(p.inv[9]), 10, 'and more join it');
  ui.cursor = { id: B.yellow_flower, n: 3 };
  p.inv[10] = bundle([B.red_flower, 2]);
  ui.clickSlot(p.inv, 10, ev({ button: 2 })); assert.equal(ui.bundleCount(p.inv[10]), 3); assert.equal(ui.cursor.n, 2);
  ui.clickSlot(p.inv, 10, ev()); assert.equal(ui.bundleCount(p.inv[10]), 5); assert.equal(ui.cursor, null);
  ui.cursor = bundle([B.stick, 1]); p.inv[11] = { id: B.feather, n: 2 };
  ui.clickSlot(p.inv, 11, ev()); assert.equal(p.inv[11].id, BUN, 'a held bundle left-clicked on a thing swaps'); assert.equal(ui.cursor.id, B.feather);
  ui.clickSlot(p.inv, 11, ev()); assert.equal(ui.bundleCount(p.inv[11]), 3, 'the feathers go into the bundle'); assert.equal(ui.cursor, null);
  ui.clickSlot(p.inv, 11, ev()); p.inv[12] = { id: B.string, n: 4 };
  ui.clickSlot(p.inv, 12, ev({ button: 2 }));
  assert.equal(ui.bundleCount(ui.cursor), 7, 'right-click with a held bundle pulls the stack in'); assert.equal(p.inv[12], null);
  assert.equal(ui.itemLoss, undefined);
});

test('pressing a family thing onto another groups at once (no need to hold); other families never group', () => {
  const { ui, p } = makeGame(); ui.inventory();
  const real = performance.now.bind(performance); let skew = 0; performance.now = () => real() + skew;
  try {
    p.inv[20] = { id: B.red_flower, n: 4 }; ui.cursor = { id: B.yellow_flower, n: 3 };
    const el = elFor(ui, p.inv, 20);
    el.onmousedown(ev()); mouseup();
    assert.ok(ui.isBundle(p.inv[20])); assert.equal(ui.bundleCount(p.inv[20]), 7); assert.equal(ui.cursor, null); assert.ok(!el._cls.has('bundling'));
    // other families never bundle this way, and leaving the slot cancels
    p.inv[21] = { id: B.dirt, n: 5 }; ui.cursor = { id: B.red_flower, n: 1 }; ui.lastClick = null;
    const d = elFor(ui, p.inv, 21); d.onmousedown(ev()); skew += 700; mouseup(); assert.equal(p.inv[21].id, B.red_flower);

  } finally { performance.now = real; }
  assert.equal(ui.itemLoss, undefined);
});

// ---------- fuzz: 10k random actions, nothing appears or vanishes ----------
test('fuzz: 10k random slot actions conserve every item (drops and crafting accounted)', async () => {
  let seed = 12345; const rnd = () => ((seed = (seed * 1103515245 + 12345) >>> 0) / 4294967296); const pick = a => a[Math.floor(rnd() * a.length)];
  const { ui, p, game } = makeGame();
  const start = [[B.oak_log, 20], [B.oak_planks, 30], [B.stick, 12], [B.cobblestone, 64], [B.cobblestone, 17], [B.coal, 9], [B.iron_ore, 5], [B.azurite, 12],
    [B.red_flower, 6], [B.wheat_seeds, 20], [B.feather, 4], [B.string, 7], [B.dirt, 33], [B.bread, 5]];
  start.forEach(([id, n], k) => { p.inv[k] = { id, n }; });
  p.inv[14] = { id: B.bread, n: 3, m: 0.02 };   // same item, different hidden mark: similar things bundle (the mark averages)
  p.inv[22] = { id: B.iron_ore, n: 7, ess: { v: 1, o: 'deep', t: 2, a: { binding: 0.01, dark: 0.018, sight: 0.012 } } };   // essence never keeps stackables apart
  p.inv[23] = { id: B.iron_ore, n: 4, ess: { v: 1, o: 'cave', t: 1, a: { chill: 0.003, dark: 0.012, sight: 0.005 } } };
  p.inv[15] = { id: B.iron_helmet, n: 1, dmg: 0 }; p.inv[16] = { id: B.iron_boots, n: 1, dmg: 12 }; p.inv[17] = { id: B.iron_pickaxe, n: 1, dmg: 3 };
  p.inv[18] = { id: B.iron_sword, n: 1, dmg: 0, ench: { sharp: 1 } }; p.inv[19] = { id: B.iron_sword, n: 1, dmg: 20 };
  p.inv[20] = bundle([B.stick, 5], [B.feather, 3]); p.inv[21] = bundle([B.wheat_seeds, 60]);
  const chest = new Array(27).fill(null); chest[0] = { id: B.dirt, n: 64 }; chest[4] = { id: B.gold_ingot, n: 8 };
  p.inv[27] = { id: B.book_stack, n: 1, items: [{ id: B.book, n: 1 }, { id: B.folio, n: 1, items: [{ id: B.note, n: 2, text: 'ash' }, { id: B.letter, n: 1 }] }] }; p.inv[28] = { id: B.folio, n: 1, items: [{ id: B.scroll, n: 3 }] };   // nested containers
  p.inv[29] = { id: B.basket, n: 1, items: [{ id: B.bread, n: 3 }, { id: B.cooked_meat, n: 2 }] }; p.inv[30] = { id: B.provision_crate, n: 1, items: [{ id: B.basket, n: 1, items: [{ id: B.bread, n: 4 }] }] };   // food containers
  p.inv[24] = { id: B.enchanted_book, n: 1, ench: { keen: 3 } }; p.inv[25] = { id: B.written_book, n: 1, book: { cat: 'lore', rarity: 3, quality: 2 }, name: 'Ash Saga' }; p.inv[26] = { id: B.book, n: 5 };   // books
  p.inv[22] = { id: B.kitchen_slush, n: 2, food: { nutrition: 3 } }; p.inv[23] = { id: B.kitchen_slush, n: 1, food: { nutrition: 7 } };   // dishes of two recipes
  chest[8] = { id: BUN, n: 1, items: [{ id: B.raw_iron, n: 6 }, { id: B.bed, n: 1 }, { id: B.iron_ingot, n: 2 }] };   // an old mixed bundle: comes apart on open
  const kiln = { slots: [{ id: B.iron_ore, n: 3 }, null, { id: B.coal, n: 2 }], burn: 0, burnMax: 0, progress: 0, xp: 0 };
  const left = new Array(27).fill(null), right = new Array(27).fill(null); left[26] = { id: B.dirt, n: 20 }; right[0] = { id: B.stick, n: 64 }; right[13] = bundle([B.feather, 9]);
  const persistent = [chest, kiln.slots, left, right];
  const open = [() => ui.inventory(), () => ui.craftingScreen(3, 'Crafting'), () => ui.chestScreen(chest), () => ui.chestScreen([left, right]), () => ui.kilnScreen(kiln), () => ui.anvilScreen(), () => ui.grindstoneScreen(), () => ui.enchantScreen(5)];
  const total = () => {
    const arrs = new Set([p.inv, p.armor, p.offhand, ...persistent, ...(ui.watchArrs || [])]);
    let n = stackCount(ui.cursor); for (const a of arrs) for (const s of a) n += stackCount(s); return { n, arrs };
  };
  const initial = total().n; reported = 0;
  const check = (step, what) => {
    const { n, arrs } = total(), L = ui.ledger, seen = new Set();
    assert.equal(n + L.dropped + (L.piled || 0) + L.used - L.made, initial, `step ${step} (${what}): ${n} + dropped ${L.dropped} + piled ${L.piled || 0} + used ${L.used} - made ${L.made} != ${initial}`);
    assert.equal(game.piled, L.piled || 0, `step ${step}: every pile goes through the ledger`);
    assert.equal(game.dropped, L.dropped, `step ${step}: every drop goes through the ledger`);
    for (const a of arrs) for (const s of [...a, ...(a === p.inv ? [ui.cursor] : [])]) {
      if (!s) continue;
      assert.ok(!seen.has(s), `step ${step} (${what}): one stack object in two places`); seen.add(s);
      assert.ok(s.n > 0 && s.n <= (ITEMS[s.id].maxStack || 64), `step ${step} (${what}): bad count ${s.n} of ${ITEMS[s.id].name}`);
      if (s.units) { const u = unitsOf(s); for (const r of u) if (r.ess) essSeen.add(JSON.stringify(r.ess)); }
      else if (s.ess) essSeen.add(JSON.stringify(s.ess));
      if (s.items) assert.ok(ui.bundleCount(s) <= 64);
    }
  };
  // essence: every item keeps its own; none is ever invented (only the essences that went in can come out)
  { const { migrateEssence } = await import('../src/magic/essence.js'); for (const a of [p.inv, ...persistent]) for (const st of a) if (st) migrateEssence(st); }   // legacy fields (m) become essence before counting
  const essStart = new Set(); for (const a of [p.inv, ...persistent]) for (const st of a) { if (st?.ess) essStart.add(JSON.stringify(st.ess)); for (const u of st?.units || []) if (u.ess) essStart.add(JSON.stringify(u.ess)); }
  const essSeen = new Set();
  open[0]();
  const kinds = { down: 0, enter: 0, up: 0, key: 0, wheel: 0, outside: 0, reopen: 0, out: 0 };
  for (let step = 0; step < 10000; step++) {
    const r = rnd(), slots = slotsOf(ui), what = [];
    if (r < 0.40 && slots.length) { const outs = slots.filter(x => x._cls.has('big')), el = outs.length && rnd() < 0.1 ? pick(outs) : pick(slots); const e = ev({ button: pick([0, 0, 0, 2, 2, 1]), shiftKey: rnd() < 0.2, isTrusted: rnd() < 0.85 ? true : undefined }); what.push('down', e.button, e.shiftKey); el.onmousedown(e); kinds.down++; if (el._cls.has('big')) kinds.out++; }
    else if (r < 0.62 && slots.length) { const el = pick(slots); el.onmouseenter?.(ev({ buttons: rnd() < 0.2 ? 1 : 0 })); what.push('enter'); kinds.enter++; if (rnd() < 0.3) el.onmouseleave?.(); }
    else if (r < 0.75) { mouseup(); what.push('up'); kinds.up++; }
    else if (r < 0.87) { const k = pick(['Digit1', 'Digit5', 'Digit9', 'KeyF', 'KeyQ']); key(k, { ctrlKey: rnd() < 0.3 }); what.push(k); kinds.key++; }
    else if (r < 0.93 && slots.length) { pick(slots).onwheel?.(ev({ deltaY: pick([-1, 1]) })); what.push('wheel'); kinds.wheel++; }
    else if (r < 0.95) { if (ui.cursor) { ui.screen.el.fire('mousedown', ev({ button: pick([0, 2]), target: ui.screen.el })); kinds.outside++; } what.push('outside'); }
    else if (r < 0.96) { mouseup(); ui.close(); pick(open)(); what.push('reopen'); kinds.reopen++; }
    check(step, what.join(' '));
  }
  ui.close(); check('end', 'close');
  for (const e of essSeen) assert.ok(essStart.has(e), 'no essence invented: ' + e);
  // run lists account for every item: reconciled, they sum to n exactly (a stored list is at most stale-long, never short)
  for (const a of [p.inv, ...persistent]) for (const st of a) if (st?.units) { assert.ok(st.units.reduce((x, u) => x + u.n, 0) >= st.n); assert.equal(unitsOf(st).reduce((x, u) => x + u.n, 0), st.n); }
  assert.equal(ui.itemLoss, undefined, 'the watchdog never had to restore anything');
  assert.equal(reported, 0);
  assert.ok(kinds.down > 3000 && kinds.out > 20 && kinds.reopen > 25, JSON.stringify(kinds));
});

test('options: Keep Inventory toggles the world rule (default on)', async () => {
  const { RULES } = await import('../src/rules.js');
  const { ui, game } = makeGame(); Object.assign(game, { playing: true, applySettings() {}, saveSettings() {}, lock() {} });
  assert.equal(RULES.get('keepInventory'), true);
  ui.settings(() => {});
  const btn = []; ui.screen.el.walk(e => { if (e.tagName === 'BUTTON' && /Keep Inventory/.test(e.innerHTML)) btn.push(e); });
  assert.equal(btn.length, 1); assert.match(btn[0].innerHTML, /ON/);
  btn[0].onclick(); assert.equal(RULES.get('keepInventory'), false); assert.match(btn[0].innerHTML, /OFF/);
  btn[0].onclick(); assert.equal(RULES.get('keepInventory'), true);
  game.playing = false; ui.close();
});

test('materials: crafted gear carries stack.mat; the material shows dimly only after trying the thing', () => {
  const { ui, p } = makeGame(); ui.craftingScreen(3, 'Crafting');
  const grid = [...ui.watchArrs].find(a => a.length === 9);
  grid[1] = { id: B.iron_ingot, n: 1 }; grid[4] = { id: B.iron_ingot, n: 1 }; grid[7] = { id: B.stick, n: 1 };
  const g7 = elFor(ui, grid, 7); g7.onmousedown(ev({ isTrusted: undefined })); ui.lastClick = null; g7.onmousedown(ev({ isTrusted: undefined }));
  slotsOf(ui).find(e => e._cls.has('big')).onmousedown(ev());
  const sword = ui.cursor; assert.equal(sword?.id, B.iron_sword); assert.equal(sword.mat?.of, 'iron_ingot'); assert.equal(sword.dmg, 0);
  assert.equal(ui.ledger.used, 3); assert.equal(ui.ledger.made, 1);
  ui.cursor = null; ui.showTip(sword, new El('div'));
  assert.match(ui.tooltip.innerHTML, /◇ Iron Ingot/, 'what it is made of is its state: always shown (Leif 2026-11-27)');
  p.tried.hit = new Set([B.iron_sword]); ui.showTip(sword, new El('div'));
  assert.match(ui.tooltip.innerHTML, /◇ Iron Ingot/);
  ui.giveBack(sword);
});

test('options: no Brightness slider (set per device), and colour-blind aids', async () => {
  const { colorShape, durColor } = await import('../src/ui.js');
  const { ui, game } = makeGame(); Object.assign(game, { playing: true, applySettings() {}, saveSettings() {}, lock() {} });
  ui.settings(() => {});
  const labels = []; ui.screen.el.walk(e => { if (e._text) labels.push(e._text); if (e.tagName === 'BUTTON') labels.push(e.textContent || e.innerHTML); });
  // no graphics settings (Leif 2026-11-29): brightness is set per device (settings_baseline.js autoGraphics), not a slider
  assert.ok(!labels.some(t => /Brightness/.test(t)), 'no brightness slider');
  assert.ok(labels.some(t => /Colour Aids: OFF/.test(t))); assert.ok(labels.some(t => /Palette: Classic/.test(t)));
  game.playing = false; ui.close();
  // every dye colour has its own shape; light_ colours are not mistaken for their darker kin
  const names = ['white', 'orange', 'magenta', 'light_blue', 'yellow', 'lime', 'pink', 'gray', 'light_gray', 'cyan', 'purple', 'blue', 'brown', 'green', 'red', 'black'];
  const shapes = names.map(n => colorShape(n + '_wool'));
  assert.equal(new Set(shapes).size, 16); assert.ok(shapes.every(Boolean)); assert.equal(colorShape('dirt'), null);
  assert.notEqual(colorShape('light_blue_dye'), colorShape('blue_dye'));
  assert.match(durColor(1, 'deut'), /^hsl\(210/); assert.match(durColor(0, 'off'), /^hsl\(0,/);
  game.settings.cbAids = true; ui.showTip({ id: B.white_wool, n: 1 }, new El('div'));
  assert.match(ui.tooltip.innerHTML, /<b class="rar r0">(<span class="kind">[^<]*<\/span> )?○ /);
});

test('title: a new world can be begun hardcore with the Hardcore text button; existing worlds show no toggle', async () => {
  const { RULES } = await import('../src/rules.js'); const { SYSTEMS } = await import('../src/registry.js');
  const { setName } = await import('../src/profile.js'); setName('Tester');   // the title asks 'Who are you?' until a name is set
  const { ui } = makeGame(); let started = null;
  ui.title([], (w) => { started = w; });
  const skull = [], start = []; ui.screen.el.walk(e => { if (e._cls.has('title-hc')) skull.push(e); if (e._cls.has('title-start')) start.push(e); });
  assert.equal(skull.length, 1); assert.equal(start.length, 1);
  skull[0].onclick({ stopPropagation() {} });
  ui.screen.el.querySelector('.title-pop')?.remove?.();   // the 'Who are you?' chooser opens by itself without a stored name
  start[0].onclick({ stopPropagation() {} });
  assert.equal(started.hardcore, true); assert.equal(RULES.newHardcore, true);
  SYSTEMS.find(s => s.name === 'wp7.rules').load(undefined);
  assert.equal(RULES.hardcore, true); assert.equal(RULES.difficulty, 'hard'); assert.equal(RULES.newHardcore, false);
  RULES.load(undefined); ui.close();
  const t = makeGame(); t.ui.title([{ name: 'Old' }], () => {});
  const none = []; t.ui.screen.el.walk(e => { if (e._cls.has('title-hc')) none.push(e); }); assert.equal(none.length, 0);
});

test('bundle icons: signature follows the top contents, their order, the fill step and the dye; cached per signature', () => {
  const { ui } = makeGame();
  const sig = (...xs) => ui.bundleSig(bundle(...xs));
  assert.equal(ui.bundleSig({ id: BUN, n: 1, items: [] }), '', 'an empty bundle keeps the plain icon');
  assert.equal(ui.bundleSig({ id: B.dirt, n: 5 }), '');
  const a = sig([B.red_flower, 10], [B.wheat_seeds, 3]);
  assert.equal(a, sig([B.red_flower, 11], [B.wheat_seeds, 3]), 'one more of the same, same step: same icon');
  assert.notEqual(a, sig([B.red_flower, 2], [B.wheat_seeds, 9]), 'the most numerous thing changes the picture');
  assert.notEqual(a, sig([B.red_flower, 10], [B.wheat_seeds, 3], [B.feather, 1]), 'a third thing peeks out');
  assert.equal(sig([B.stick, 3], [B.feather, 2], [B.string, 2]).split(':')[1], sig([B.stick, 3], [B.feather, 2], [B.string, 2], [B.flint, 1]).split(':')[1], 'only the top three show');
  assert.notEqual(sig([B.stick, 8]), sig([B.stick, 60]), 'fuller sacks bulge');
  const red = B.red_bundle; assert.ok(red > 0, 'dyed bundles are registered');
  {
    assert.notEqual(ui.bundleSig({ id: red, n: 1, items: [{ id: B.stick, n: 4 }] }), sig([B.stick, 4]), 'a dyed bundle is its own sack');
    assert.deepEqual(ui.bundleBase({ id: red, n: 1, items: [{ id: B.stick, n: 4 }] }), [0xa1, 0x27, 0x22]);
  }
  assert.deepEqual(ui.thingTint(B.wheat_seeds), [200, 168, 90]); assert.deepEqual(ui.thingTint(B.raw_iron), [184, 188, 200]); assert.deepEqual(ui.thingTint(B.gold_ingot), [232, 192, 80]);
  const st = bundle([B.red_flower, 10]); const c1 = ui.bundleCanvas(st); st.items[0].n = 11;
  assert.equal(ui.bundleCanvas(st), c1, 'composed once per signature');
  ui.showTip(bundle([B.red_flower, 10], [B.feather, 1]), new El('div'));
  assert.match(ui.tooltip.innerHTML, /class="bundle-tip"/); assert.equal((ui.tooltip.innerHTML.match(/class="bt( sel)?"/g) || []).length, 2); assert.match(ui.tooltip.innerHTML, /<i>10<\/i>/);
});

test('pickup grouping: same items merge first, then a bundle holding them, then their family; a family bundle starts itself', () => {
  const { ui, p, game } = makeGame();
  const total = () => p.inv.reduce((a, s) => a + stackCount(s), 0);
  p.inv[0] = { id: B.wheat_seeds, n: 60 }; p.inv[3] = bundle([B.red_flower, 5]);
  assert.equal(ui.pickup(B.wheat_seeds, 10), 0);
  assert.equal(p.inv[0].n, 64, 'loose stack topped up first (classic)');
  assert.ok(p.inv.slice(1).some(s => s?.id === B.wheat_seeds && s.n === 6), 'no seed bundle and no other seeds: the rest takes a slot');
  ui.pickup(B.red_flower, 3); assert.equal(ui.bundleCount(p.inv[3]), 8, 'into the bundle that holds red flowers');
  ui.pickup(B.yellow_flower, 2); assert.equal(ui.bundleCount(p.inv[3]), 10, 'a yellow flower joins the flower bundle');
  // family bundle: loose pumpkin seeds in the main inventory, melon seeds picked up -> one seed bundle in that slot
  const q = makeGame(); q.p.inv[12] = { id: B.pumpkin_seeds, n: 7 };
  assert.equal(q.ui.pickup(B.melon_seeds, 4), 0);
  assert.ok(q.ui.isBundle(q.p.inv[12])); assert.equal(q.ui.bundleCount(q.p.inv[12]), 11); assert.equal(q.ui.bundleFamily(q.p.inv[12]), 'seeds');
  assert.equal(q.p.inv.filter(Boolean).length, 1, 'one slot for the whole family');
  // hotbar stacks are never turned into bundles; the option can switch grouping off
  const h = makeGame(); h.p.inv[2] = { id: B.pumpkin_seeds, n: 7 }; h.ui.pickup(B.melon_seeds, 4);
  assert.equal(h.p.inv[2].id, B.pumpkin_seeds); assert.ok(h.p.inv.some(s => s?.id === B.melon_seeds));
  const o = makeGame(); o.game.settings.autoBundle = false; o.p.inv[0] = bundle([B.red_flower, 1]); o.ui.pickup(B.red_flower, 2);
  assert.equal(o.ui.bundleCount(o.p.inv[0]), 1);
  // never a tool or an enchanted thing
  const t = makeGame(); t.p.inv[0] = bundle([B.raw_iron, 1]); t.ui.pickup(B.iron_pickaxe, 1, { dmg: 3 }); assert.equal(t.ui.bundleCount(t.p.inv[0]), 1);
  void total; void game;
});

test('sort: categories then names, partial stacks merged, hotbar untouched, one-click undo, items conserved', () => {
  const { ui, p, game } = makeGame(); ui.inventory();
  p.inv[0] = { id: B.dirt, n: 5 };   // hotbar: stays
  p.inv[30] = { id: B.dirt, n: 40 }; p.inv[11] = { id: B.dirt, n: 40 }; p.inv[20] = { id: B.iron_sword, n: 1, dmg: 0 }; p.inv[25] = { id: B.bread, n: 3 };
  p.inv[15] = { id: B.iron_helmet, n: 1, dmg: 0 }; p.inv[33] = { id: B.raw_iron, n: 9 }; p.inv[9] = { id: B.red_flower, n: 2 };
  const count = () => p.inv.reduce((a, s) => a + stackCount(s), 0), before = count(), snap = JSON.stringify(p.inv);
  ui.sortInventory();
  assert.equal(count(), before); assert.equal(p.inv[0].n, 5, 'hotbar untouched');
  const ids = p.inv.slice(9).filter(Boolean).map(s => s.id);
  assert.deepEqual(ids, [B.iron_sword, B.iron_helmet, B.dirt, B.dirt, B.bread, B.red_flower, B.raw_iron]);
  assert.deepEqual(p.inv.slice(9).filter(s => s?.id === B.dirt).map(s => s.n), [64, 16], 'partials merged');
  assert.ok(ui.canUndoSort()); ui.undoSort(); assert.equal(JSON.stringify(p.inv), snap, 'undo puts every stack back');
  ui.sortInventory(); ui.clickSlot(p.inv, 9, ev()); assert.equal(ui.canUndoSort(), false, 'any later change ends the undo');
  ui.clickSlot(p.inv, 9, ev());
  game.settings.sortHotbar = true; ui.sortInventory(); assert.equal(p.inv[0]?.id, B.iron_sword, 'with the option the hotbar sorts too');
  assert.equal(count(), before); assert.equal(ui.itemLoss, undefined);
  // middle-click on an empty slot sorts; a double chest sorts as one store
  const L = new Array(27).fill(null), R = new Array(27).fill(null); R[26] = { id: B.dirt, n: 3 }; L[5] = { id: B.iron_sword, n: 1, dmg: 0 }; L[0] = { id: B.dirt, n: 2 };
  ui.chestScreen([L, R]); const cb = slotsOf(ui).find(e => e._cls.has('sort-btn'));
  const cnt = () => [...L, ...R].reduce((a, s) => a + stackCount(s), 0), c0 = cnt();
  cb.onmousedown(ev()); assert.equal(L[0].id, B.iron_sword); assert.equal(L[1].n, 5); assert.equal(R[26], null); assert.equal(cnt(), c0);
  cb.onmousedown(ev()); assert.equal(R[26].n, 3, 'the button undoes right after'); assert.equal(cnt(), c0);
  elFor(ui, L, 20).onmousedown(ev({ button: 1 })); assert.equal(L[0].id, B.iron_sword, 'middle-click on empty space sorts');
});

test('one family per bundle: a bed or another family is refused and the click swaps instead', () => {
  const { ui, p } = makeGame(); ui.inventory();
  p.inv[9] = bundle([B.raw_iron, 4]); ui.cursor = { id: B.bed, n: 1 };
  ui.clickSlot(p.inv, 9, ev()); assert.equal(p.inv[9].id, B.bed, 'the bed never goes in: swap'); assert.ok(ui.isBundle(ui.cursor));
  ui.clickSlot(p.inv, 9, ev()); ui.cursor = { id: B.iron_ingot, n: 2 };
  ui.clickSlot(p.inv, 10, ev()); ui.cursor = null;
  p.inv[11] = bundle([B.raw_iron, 4]); ui.cursor = { id: B.iron_ingot, n: 2 };
  ui.clickSlot(p.inv, 11, ev({ button: 2 })); assert.equal(ui.bundleCount(p.inv[11] ?? { items: [] }), p.inv[11]?.items ? 4 : 0, 'ingots are another family');
  ui.cursor = null; p.inv[12] = bundle([B.raw_gold, 1]); ui.clickSlot(p.inv, 12, ev({ button: 2 }));
  assert.equal(ui.cursor?.id, B.raw_gold, 'right-click on a bundle with an empty hand takes the top stack');
  assert.equal(ui.itemLoss, undefined);
});

test('bundle retrieval: a click on an icon in the pinned tooltip takes that exact stack; holding right-click spills it all', () => {
  const { ui, p } = makeGame(); ui.inventory();
  p.inv[9] = bundle([B.red_flower, 5], [B.yellow_flower, 7]); ui.refresh();
  const el = elFor(ui, p.inv, 9); el.onmouseenter(ev());
  assert.ok(ui.tooltip._cls.has('pin'), 'a bundle tooltip is pinned'); assert.match(ui.tooltip.innerHTML, /data-k="0"/);
  const icon = { closest: (q) => (q === '.bt' ? { dataset: { k: '0' } } : null) };
  ui.tooltip.onmousedown({ target: icon, preventDefault() {} });
  assert.equal(ui.cursor.id, B.red_flower); assert.equal(ui.cursor.n, 5); assert.equal(ui.bundleCount(p.inv[9]), 7);
  ui.clickSlot(p.inv, 20, ev()); ui.lastClick = null;
  const real = globalThis.setTimeout; let fire = null; globalThis.setTimeout = (f) => { fire = f; return 1; };
  try { el.onmousedown(ev({ button: 2 })); } finally { globalThis.setTimeout = real; }
  assert.ok(el._cls.has('spilling')); fire(); mouseup();
  assert.equal(p.inv[9], null, 'spilled and gone'); assert.equal(p.inv.filter(s => s?.id === B.yellow_flower).reduce((a, s) => a + s.n, 0), 7);
  assert.equal(ui.itemLoss, undefined);
});

test('migration: an old mixed bundle with a bed comes apart into the inventory; what does not fit goes into a pile', () => {
  const { ui, p, game } = makeGame();
  for (let i = 0; i < 36; i++) p.inv[i] = { id: B.cobblestone, n: 64 };
  p.inv[3] = { id: BUN, n: 1, items: [{ id: B.raw_iron, n: 9 }, { id: B.bed, n: 1 }, { id: B.iron_ingot, n: 2 }] };
  const total = () => p.inv.reduce((a, s) => a + stackCount(s), 0) + game.piled, before = total();
  assert.equal(ui.migrateInventory(), 2);
  assert.deepEqual(p.inv[3].items.map(x => x.id), [B.raw_iron]);
  assert.equal(game.piled, 3); assert.ok(game.piles.flat().some(s => s.id === B.bed), 'the bed is in the pile, not lost');
  assert.equal(total(), before); assert.equal(ui.itemLoss, undefined);
  assert.equal(ui.migrateInventory(), 0, 'nothing more to do');
});

test('giveBack with a full inventory piles the rest at the feet instead of throwing it', () => {
  const { ui, p, game } = makeGame(); for (let i = 0; i < 36; i++) p.inv[i] = { id: B.cobblestone, n: 64 };
  ui.giveBack({ id: B.dirt, n: 5 }); assert.equal(game.piled, 5); assert.equal(game.dropped, 0);
});

test('slush: two recipes of the same dish stack on a click; eating the top leaves the other recipe', () => {
  const { ui, p } = makeGame(); ui.inventory();
  p.inv[9] = { id: B.kitchen_slush, n: 2, food: { nutrition: 3 } }; ui.cursor = { id: B.kitchen_slush, n: 1, food: { nutrition: 8 } };
  ui.clickSlot(p.inv, 9, ev()); assert.equal(p.inv[9].n, 3); assert.equal(ui.cursor, null); assert.equal(p.inv[9].food.nutrition, 8);
  ui.clickSlot(p.inv, 9, ev({ button: 2 })); assert.equal(ui.cursor.n, 2); assert.equal(ui.cursor.food.nutrition, 8, 'the top portion comes out first');
});

test('book stacks: a book onto a book starts a stack; every book keeps all its data; any one can be taken back', () => {
  const { ui, p } = makeGame(); ui.inventory();
  const lore = { id: B.written_book, n: 1, book: { cat: 'lore', rarity: 4, quality: 3 }, name: 'The Last Kiln', pages: ['a', 'b'] };
  p.inv[9] = { id: B.enchanted_book, n: 1, ench: { keen: 2 } }; ui.cursor = JSON.parse(JSON.stringify(lore));
  ui.clickSlot(p.inv, 9, ev());
  const bs = p.inv[9]; assert.equal(bs.id, B.book_stack); assert.equal(ui.cursor, null); assert.equal(ui.bundleCount(bs), 2);
  ui.cursor = { id: B.book, n: 3 }; ui.clickSlot(p.inv, 9, ev()); assert.equal(ui.bundleCount(bs), 5, 'more books go in');
  assert.deepEqual(bs.items.map(x => ITEMS[x.id].name), ['book', 'book', 'book', 'written_book', 'enchanted_book'], 'sorted: empty, written/lore, enchanted');
  ui.cursor = { id: B.raw_iron, n: 2 }; ui.clickSlot(p.inv, 9, ev()); assert.equal(p.inv[9].id, B.raw_iron, 'not a book: swap'); ui.clickSlot(p.inv, 9, ev());
  p.inv[10] = bundle([B.feather, 2]); ui.cursor = { id: B.book, n: 1 }; ui.clickSlot(p.inv, 10, ev({ button: 2 })); assert.equal(p.inv[10].id, B.book, 'books never go into a bundle: swap'); assert.equal(ui.bundleCount(ui.cursor), 2);
  ui.clickSlot(p.inv, 11, ev());
  ui.hoverSlot = null; elFor(ui, p.inv, 9).onmouseenter(ev());
  assert.match(ui.tooltip.innerHTML, /class="bt spine r4"/); assert.match(ui.tooltip.innerHTML, /•••/);
  const k = bs.items.findIndex(x => x.name === 'The Last Kiln');
  ui.tooltip.onmousedown({ target: { closest: (q) => (q === '.bt' ? { dataset: { k: String(k) } } : null) }, preventDefault() {} });
  assert.deepEqual(ui.cursor, lore, 'that exact book, all its data'); assert.equal(ui.bundleCount(p.inv[9]), 4);
  assert.equal(ui.itemLoss, undefined);
});

test('book stacks: 64 at most; pickup gathers books; the icon follows the books; a bookshelf keeps a whole stack', async () => {
  const { ui, p, game } = makeGame();
  const bs = { id: B.book_stack, n: 1, items: [] }; assert.equal(ui.bundlePut(bs, { id: B.book, n: 70 }), 64); assert.equal(ui.bundleCount(bs), 64);
  p.inv[12] = { id: B.enchanted_book, n: 1, ench: { keen: 1 } };
  assert.equal(ui.pickup(B.written_book, 1, { name: 'Field Notes', book: { cat: 'written', rarity: 1 } }), 0);
  assert.equal(p.inv[12].id, B.book_stack, 'a picked-up book joins the loose book in a stack'); assert.equal(p.inv[12].items.find(x => x.name === 'Field Notes')?.book.rarity, 1);
  ui.pickup(B.enchanted_book, 1, { ench: { mend: 1 } }); assert.equal(ui.bundleCount(p.inv[12]), 3, 'and later books join the stack');
  const s1 = ui.bookSig(p.inv[12]); p.inv[12].items.push({ id: B.written_book, n: 1, book: { cat: 'lore', rarity: 4 } }); assert.notEqual(ui.bookSig(p.inv[12]), s1);
  const { SHELF } = await import('../src/content/imported.js'); const { BLOCKS } = await import('../src/blocks.js');
  const be = { items: [] }, world = { get: () => SHELF[0], set() {} };
  const g = { world, player: p, blockEntity: () => be, audio: { play() {} }, ui: { refresh() {} }, entities: { dropItem() {} } };
  p.sel = 12; const held = p.inv[12], books = ui.bundleCount(held);
  BLOCKS[SHELF[0]].onUse({ x: 0, y: 0, z: 0, game: g, stack: held });
  assert.equal(p.inv[12], null); assert.equal(be.items.length, 1); assert.equal(be.items[0].items.length, books, 'the whole stack on the shelf');
  BLOCKS[SHELF[0]].onUse({ x: 0, y: 0, z: 0, game: g, stack: null });
  assert.ok(p.inv.some(s => s?.id === B.book_stack && s.items.length === books), 'and back, whole'); void game;
});

test('recursive containers: papers in folios, folios and books in book stacks; no cycles, a depth cap; counts roll up', async () => {
  const S = await import('../src/stacking.js');
  const folio = { id: B.folio, n: 1, items: [] }, bs = { id: B.book_stack, n: 1, items: [] };
  assert.ok(S.bundleAccepts(folio, { id: B.note, n: 1 })); assert.ok(!S.bundleAccepts(folio, { id: B.book, n: 1 })); assert.ok(!S.bundleAccepts(folio, { id: B.raw_iron, n: 1 }));
  assert.ok(S.bundleAccepts(bs, folio)); assert.ok(!S.bundleAccepts(folio, bs)); assert.ok(!S.bundleAccepts(bs, bs), 'never into itself');
  assert.ok(!S.bundleAccepts(bundle([B.feather, 1]), folio), 'a folio is not a bundle thing');
  folio.items.push({ id: B.note, n: 2 }, { id: B.sketch, n: 1 }); bs.items.push({ id: B.book, n: 1 }, folio);
  assert.equal(S.leafCount(bs), 4); assert.equal(S.depthOf(bs), 2);
  assert.ok(!S.bundleAccepts(folio, bs), 'no cycles: the stack holding this folio cannot go into it');
});

test('tooltip walks down the tree: open a folio inside a book stack, take one paper, back up; nothing lost', () => {
  const { ui, p } = makeGame(); ui.inventory();
  const letter = { id: B.letter, n: 1, text: 'to Leif' };
  p.inv[9] = { id: B.book_stack, n: 1, items: [{ id: B.book, n: 1 }, { id: B.folio, n: 1, items: [{ id: B.note, n: 2 }, letter] }] };
  const before = p.inv.reduce((a, s) => a + stackCount(s), 0);
  elFor(ui, p.inv, 9).onmouseenter(ev());
  assert.match(ui.tooltip.innerHTML, /spine sub folio/);
  const at = (k, q = '.bt') => ({ target: { closest: (x) => (x === q ? { dataset: { k: String(k) } } : null) }, preventDefault() {} });
  ui.tooltip.onmousedown(at(1));   // into the folio
  assert.deepEqual(ui.tipPath, [1]); assert.match(ui.tooltip.innerHTML, /class="crumb"/);
  ui.tooltip.onmousedown(at(1));   // the letter
  assert.deepEqual(ui.cursor, letter, 'that letter, its text kept'); assert.equal(p.inv[9].items[1].items.length, 1);
  assert.equal(p.inv.reduce((a, s) => a + stackCount(s), 0) + stackCount(ui.cursor), before);
  ui.clickSlot(p.inv, 20, ev());
  ui.cursor = { id: B.folio, n: 1, items: [{ id: B.scroll, n: 1 }] }; ui.clickSlot(p.inv, 9, ev());
  assert.equal(ui.cursor, null, 'a held folio goes into the book stack'); assert.equal(p.inv[9].items.filter(x => x.id === B.folio).length, 2);
  assert.equal(ui.itemLoss, undefined);
});

test('a book crafted from notes keeps them inside; papers gather into folios on pickup', () => {
  const { ui, p } = makeGame(); ui.inventory();
  const grid = [...ui.watchArrs].find(a => a.length === 4 && a !== p.armor);
  grid[0] = { id: B.note, n: 1, text: 'the kiln song' }; grid[1] = { id: B.letter, n: 1 }; grid[2] = { id: B.paper, n: 1 }; grid[3] = { id: B.leather, n: 1 };
  const g0 = elFor(ui, grid, 3); g0.onmousedown(ev({ isTrusted: undefined })); ui.lastClick = null; g0.onmousedown(ev({ isTrusted: undefined }));
  slotsOf(ui).find(e => e._cls.has('big')).onmousedown(ev());
  assert.equal(ui.cursor?.id, B.book); assert.deepEqual(ui.cursor.papers.map(x => [x.id, x.text]), [[B.note, 'the kiln song'], [B.letter, undefined]]);
  ui.clickSlot(p.inv, 30, ev());
  p.inv[12] = { id: B.scroll, n: 2 }; assert.equal(ui.pickup(B.sketch, 1), 0);
  assert.equal(p.inv[12].id, B.folio, 'a picked-up paper joins a loose paper in a folio'); assert.equal(ui.bundleCount(p.inv[12]), 3);
  assert.equal(ui.itemLoss, undefined);
});

test('stats: origin, deeds counted by use, food values and contents, all in words', () => {
  const { ui, p, game } = makeGame();
  const ev2 = {}; game.events = { on: (k, f) => { ev2[k] = f; }, emit() {} }; ui.wireDeeds();
  p.inv[0] = { id: B.iron_pickaxe, n: 1, dmg: 0 }; p.sel = 0; ev2.mine(); ev2.mine(); ev2.kill();
  assert.deepEqual(p.inv[0].deeds, { dig: 2, kill: 1 });
  ui.showTip(p.inv[0], new El('div')); assert.match(ui.tooltip.innerHTML, /☉ 2 blocks dug, 1 foes felled/);
  ui.showTip({ id: B.raw_iron, n: 3, ess: { v: 1, o: 'cave', t: 1, a: {} } }, new El('div')); assert.match(ui.tooltip.innerHTML, /from a cave/);
  const bread = { id: B.bread, n: 1 }; ui.showTip(bread, new El('div')); assert.match(ui.tooltip.innerHTML, /◆ \+\d+ food/, 'food value shown before eating');
  ui.showTip({ id: B.book_stack, n: 1, items: [{ id: B.book, n: 1 }, { id: B.folio, n: 1, items: [{ id: B.note, n: 4 }] }] }, new El('div'));
  assert.match(ui.tooltip.innerHTML, /Σ 5 inside · holds/);
});

test('rich tooltips: rarity-coloured name, quality badge, stat arrows vs the classic thing and vs what is held', async () => {
  const S = await import('../src/stacking.js'), M = await import('../src/matstats.js');
  M.setMaterialVariance(true);   // material differences play (off by default: classic numbers)
  const { ui, p } = makeGame(); p.tried.hit = new Set([B.iron_sword]);
  const fine = { id: B.iron_sword, n: 1, dmg: 0, mat: { v: 1, of: 'iron_ingot', q: 0, f: { dur: 1.08, spd: 1.05, dmg: 1.08, ench: 1, tough: 0 } }, ench: { keen: 3 } };
  assert.equal(S.itemQuality(fine), 3); assert.equal(S.itemRarity(fine), 2);
  p.inv[0] = { id: B.iron_sword, n: 1, dmg: 0 }; p.sel = 0;
  ui.showTip(fine, new El('div')); const h = ui.tooltip.innerHTML;
  assert.match(h, /class="rar r2"/); assert.match(h, /class="qbadge q3"/);
  assert.match(h, /Damage [\d.]+<span class="up">▲<\/span><span class="up vs">▲<\/span>/, 'better than the classic sword and than the one in hand');
  const worn = { id: B.iron_sword, n: 1, dmg: 0, mat: { v: 1, of: 'iron_ingot', q: 0, f: { dur: 0.92, spd: 0.95, dmg: 0.92, ench: 1, tough: 0 } } };
  ui.showTip(worn, new El('div')); assert.match(ui.tooltip.innerHTML, /class="down"/); assert.match(ui.tooltip.innerHTML, /qbadge q0/);
  ui.showTip({ id: B.dirt, n: 3 }, new El('div')); assert.ok(!/qbadge/.test(ui.tooltip.innerHTML), 'no quality where nothing says one');
  M.setMaterialVariance(false);
  assert.equal(S.itemQuality({ ...fine, ench: undefined }), null, 'with classic numbers the material changes nothing: no badge');
});

test('containers show average and best quality and a spread bar; hovering one thing inside shows its own tooltip', () => {
  const { ui, p } = makeGame(); ui.inventory();
  const tome = (q, r) => ({ id: B.written_book, n: 1, book: { v: 1, cat: 'lore', r, q, pages: ['a', 'b', 'c'] } });
  p.inv[9] = { id: B.book_stack, n: 1, items: [tome(0, 0), tome(3, 3), tome(2, 1)] };
  elFor(ui, p.inv, 9).onmouseenter(ev());
  const h = ui.tooltip.innerHTML;
  assert.match(h, /class="qsum"/); assert.match(h, /⌀/); assert.match(h, /★◆◆◆◆/); assert.equal((h.match(/<i class="q\d" style="flex:/g) || []).length, 3);
  ui.tooltip.onmouseover({ target: { closest: (q) => (q === '.bt' ? { dataset: { k: String(p.inv[9].items.findIndex(x => x.book.q === 3)) } } : null) } });
  assert.equal(ui.subTip.style.display, 'block'); assert.match(ui.subTip.innerHTML, /rar r4/, 'the legendary book in gold'); assert.match(ui.subTip.innerHTML, /▭3/, 'its pages');
  assert.match(ui.subTip.innerHTML, /0\/3/, 'nothing of it learnt yet');
});

test('slot icons: rare+ things wear a rarity border, a quality pip shows how good', async () => {
  const { ui } = makeGame(); const el = new El('div'); el._grid = true;
  ui.fillSlot(el, { id: B.iron_sword, n: 1, dmg: 0, ench: { keen: 5 } }); assert.ok(el._cls.has('rar3'));
  const M = await import('../src/matstats.js'); M.setMaterialVariance(true);
  ui.fillSlot(el, { id: B.iron_sword, n: 1, dmg: 0, mat: { f: { dur: 1.1, dmg: 1.1, spd: 1.1 } } });
  M.setMaterialVariance(false);
  assert.ok(!el._cls.has('rar3')); assert.ok(el.children.some(c => c._cls.has('qpip') && c._cls.has('q3')));
  ui.fillSlot(el, null); assert.ok(!el._cls.has('rar2') && !el._cls.has('rar3'));
});

test('icon post-process: more saturation, light from the top, a dark outline around the art; strength 0 untouched', async () => {
  const { vividPixels } = await import('../src/ui.js');
  const W = 8, px = new Uint8ClampedArray(W * W * 4), at = (x, y) => (y * W + x) * 4;
  const set = (x, y, c) => { const i = at(x, y); px[i] = c[0]; px[i + 1] = c[1]; px[i + 2] = c[2]; px[i + 3] = 255; };
  set(4, 5, [200, 80, 60]); set(4, 1, [120, 120, 120]);
  const plain = new Uint8ClampedArray(px); vividPixels(plain, W, W, 0); assert.deepEqual([...plain], [...px], 'off: the art as drawn');
  vividPixels(px, W, W, 1);
  const r = px[at(4, 5)], g = px[at(4, 5) + 1]; assert.ok(r - g > 200 - 80, 'more saturated');
  assert.ok(px[at(4, 1)] > 120, 'lit from the top'); assert.equal(px[at(4, 1)], px[at(4, 1) + 1], 'grey stays grey');
  const o = at(5, 5); assert.ok(px[o + 3] > 150, 'an outline beside the art'); assert.ok(px[o] < 60, 'dark');
  assert.equal(px[at(0, 0) + 3], 0, 'far away stays empty');
});

test('icons the atlas already outlined (textures.js ICON_STYLED) get colour only, no second outline ring', async () => {
  const { vividPixels } = await import('../src/ui.js');
  const W = 8, px = new Uint8ClampedArray(W * W * 4), i = (4 * W + 4) * 4; px[i] = 200; px[i + 1] = 80; px[i + 2] = 60; px[i + 3] = 255;
  vividPixels(px, W, W, 1, false);
  assert.ok(px[i] - px[i + 1] > 120, 'colour lifted'); assert.equal(px[(4 * W + 5) * 4 + 3], 0, 'no outline added');
});

test('options: a Music toggle beside the slider switches the generative symphonies (settings.musicOn)', () => {
  const { ui, game } = makeGame(); Object.assign(game, { playing: true, applySettings() {}, saveSettings() {}, lock() {} });
  game.settings.musicOn = false; game.settings.music = 0;
  ui.settings(() => {});
  const b = []; ui.screen.el.walk(e => { if (e._cls.has('music-on')) b.push(e); });
  assert.equal(b.length, 1); assert.match(b[0].textContent, /OFF/);
  b[0].onclick(); assert.equal(game.settings.musicOn, true); assert.ok(game.settings.music > 0, 'audible when switched on'); assert.match(b[0].textContent, /ON/);
  game.playing = false; ui.close();
});

test('food: baskets hold food (the warmest on top), crates hold baskets; pickup joins a basket but never makes one', async () => {
  const S = await import('../src/stacking.js'), { DAY } = await import('../src/magic/freshness.js');
  assert.equal(S.familyOf(B.bread), 'food'); assert.equal(S.familyOf(B.cooked_meat), 'food'); assert.equal(S.familyOf(B.wheat_seeds), 'seeds');
  const basket = { id: B.basket, n: 1, items: [] }, crate = { id: B.provision_crate, n: 1, items: [] };
  assert.ok(S.bundleAccepts(basket, { id: B.bread, n: 1 })); assert.ok(!S.bundleAccepts(basket, { id: B.raw_iron, n: 1 })); assert.ok(!S.bundleAccepts(bundle([B.feather, 1]), { id: B.bread, n: 1 }), 'food never into a bundle');
  assert.ok(S.bundleAccepts(crate, basket)); assert.ok(!S.bundleAccepts(crate, { id: B.bread, n: 1 }));
  const { ui, p, game } = makeGame(); game.ticks = 40 * DAY;
  const fr = (age) => ({ t: game.ticks - age * DAY });
  ui.bundlePut(basket, { id: B.bread, n: 4, fr: fr(18) }); ui.bundlePut(basket, { id: B.cooked_meat, n: 2, fr: { t: game.ticks - 300 } }); ui.bundlePut(basket, { id: B.bread, n: 2 });
  assert.equal(basket.items[basket.items.length - 1].id, B.cooked_meat, 'the warmest food is on top: eaten while it is warm');
  for (let i = 0; i < 64; i++) assert.equal(ui.bundlePut(crate, { id: B.basket, n: 1, items: [{ id: B.bread, n: 1 }] }), 1);
  assert.equal(ui.bundlePut(crate, { id: B.basket, n: 1, items: [{ id: B.bread, n: 1 }] }), 0, 'a crate takes 64 baskets');
  p.inv[3] = basket; const before = S.leafCount(basket);
  assert.equal(ui.pickup(B.bread, 2, { fr: fr(0) }), 0); assert.equal(S.leafCount(basket), before + 2, 'picked-up food joins the basket');
  const q = makeGame(); q.p.inv[12] = { id: B.bread, n: 3 }; q.ui.pickup(B.cooked_meat, 1);
  assert.ok(!q.p.inv.some(x => x?.id === B.basket), 'no basket springs up on its own');
});

test('pantry view: the warmest first with "eat next" lit, a warm/fresh glow and effect badges; the basket icon shows its food', async () => {
  const { DAY } = await import('../src/magic/freshness.js');
  const { ui, p, game } = makeGame(); ui.inventory(); game.ticks = 40 * DAY;
  p.inv[9] = { id: B.basket, n: 1, items: [{ id: B.bread, n: 4, fr: { t: game.ticks - 30 * DAY } }, { id: B.cooked_meat, n: 2, fr: { t: game.ticks - 600 } }] };
  elFor(ui, p.inv, 9).onmouseenter(ev());
  const h = ui.tooltip.innerHTML;
  assert.match(h, /bundle-tip pantry/); assert.match(h, /class="bt food w3 next" data-k="1"/, 'the steaming meat is next, glowing'); assert.match(h, /class="fw">♨/);
  assert.match(h, /class="bt food w0" data-k="0"/, 'the old bread is plain: no glow, never brown');
  assert.match(ui.bundleSig(p.inv[9]), /^b32408:/); assert.ok(ui.bundleCanvas(p.inv[9]));
});

test('press together: every natural family forms its own container; another family swaps; the same kind stacks', () => {
  const pairs = [
    ['food_bunch', B.bread, B.cooked_meat], ['quiver', B.arrow, B.tipped_arrow], ['seed_pouch', B.wheat_seeds, B.pumpkin_seeds], ['bouquet', B.red_flower, B.yellow_flower],
    ['ore_sack', B.raw_iron, B.raw_gold], ['gem_pouch', B.azurite, B.skycrystal ?? B.diamond], ['flask_rack', B.potion, B.splash_potion], ['purse', B.old_coin, B.gold_coin ?? B.copper_coin],
    ['key_ring', B.tarnished_key, B.tarnished_key], ['scrap_sack', B.bone, B.rotten_flesh ?? B.embersteel_scrap], ['map_case', B.tide_chart, B.wild_chart], ['folio', B.note, B.letter], ['book_stack', B.book, B.written_book],
  ];
  for (const [box, a, b] of pairs) {
    if (a === undefined || b === undefined) continue;
    const { ui, p } = makeGame(); ui.inventory();
    p.inv[9] = { id: a, n: 2, ...(ITEMS[a].maxStack === 1 ? { n: 1 } : {}) }; ui.cursor = { id: b, n: 1, ...(a === b ? { name: 'other' } : {}) }; const want = p.inv[9].n + 1;
    if (a === B.potion) { p.inv[9].dmg = 20; ui.cursor.dmg = 24; }
    ui.clickSlot(p.inv, 9, ev());
    assert.equal(ITEMS[p.inv[9]?.id]?.name, box, `${ITEMS[a].name} + ${ITEMS[b].name} -> ${box}`); assert.equal(ui.cursor, null);
    assert.equal(stackCount(p.inv[9]), want);
    assert.equal(ui.itemLoss, undefined);
  }
  const { ui, p } = makeGame(); ui.inventory();
  p.inv[9] = { id: B.bread, n: 3 }; ui.cursor = { id: B.raw_iron, n: 2 }; ui.clickSlot(p.inv, 9, ev());
  assert.equal(p.inv[9].id, B.raw_iron, 'food and ore never mix: swap');
  ui.cursor = null; p.inv[10] = { id: B.bread, n: 3 }; ui.cursor = { id: B.bread, n: 2 }; ui.clickSlot(p.inv, 10, ev());
  assert.equal(p.inv[10].id, B.bread); assert.equal(p.inv[10].n, 5, 'the same kind stacks as always');
});

test('a food bunch holds 64 and goes into a basket (the upgrade); what does not fit stays in hand', () => {
  const { ui, p } = makeGame(); ui.inventory();
  p.inv[9] = { id: B.bread, n: 40 }; ui.cursor = { id: B.cooked_meat, n: 30 }; ui.clickSlot(p.inv, 9, ev());
  assert.equal(p.inv[9].id, B.food_bunch); assert.equal(stackCount(p.inv[9]), 64); assert.equal(ui.cursor.n, 6, 'the rest stays in hand');
  ui.clickSlot(p.inv, 20, ev());
  p.inv[11] = { id: B.basket, n: 1, items: [] }; ui.cursor = p.inv[9]; p.inv[9] = null;
  ui.clickSlot(p.inv, 11, ev()); assert.equal(ui.cursor, null); assert.equal(stackCount(p.inv[11]), 64, 'the bunch went into the basket');
  assert.equal(ui.itemLoss, undefined);
});

test('a pantry shelf (accepts: food) takes only food and food containers; shift-click routes elsewhere', () => {
  const { ui, p } = makeGame(); const shelf = new Array(27).fill(null);
  ui.chestScreen(shelf, 'Pantry', { accepts: 'food' });
  p.inv[12] = { id: B.dirt, n: 5 }; p.inv[13] = { id: B.bread, n: 4 }; p.inv[14] = { id: B.basket, n: 1, items: [{ id: B.bread, n: 1 }] };
  ui.clickSlot(p.inv, 12, ev({ shiftKey: true })); assert.ok(shelf.every(s => !s), 'dirt does not go on the shelf'); assert.ok(p.inv.slice(0, 9).some(s => s?.id === B.dirt), 'it moved to the hotbar instead');
  ui.clickSlot(p.inv, 13, ev({ shiftKey: true })); ui.clickSlot(p.inv, 14, ev({ shiftKey: true }));
  assert.equal(shelf.filter(Boolean).length, 2);
  ui.cursor = { id: B.raw_iron, n: 2 }; elFor(ui, shelf, 20).onmousedown(ev({ isTrusted: undefined })); assert.equal(shelf[20], null, 'a click cannot put ore on it'); ui.cursor = null;
  assert.equal(ui.itemLoss, undefined);
});

test('the bookshelf screen: its own boards, same slot rules; a book put in stands as a spine', () => {
  const { ui, p } = makeGame(); const shelf = new Array(6).fill(null); let closed = 0;
  globalThis.document.createElement('canvas').toDataURL ??= null;
  ui.shelfScreen(shelf, 'Bookshelf', { onClose: () => closed++ });
  p.inv[12] = { id: B.dirt, n: 5 }; p.inv[13] = { id: B.book, n: 2 };
  ui.clickSlot(p.inv, 12, ev({ shiftKey: true })); assert.ok(shelf.every(s => !s), 'only books');
  ui.clickSlot(p.inv, 13, ev({ shiftKey: true })); assert.ok(shelf.some(s => s?.id === B.book));
  assert.equal(elFor(ui, shelf, 0)._spine, true);
  ui.close(); assert.equal(closed, 1); assert.equal(ui.itemLoss, undefined);
});

// ---------- every container screen: the same grouping, pouring, taking, nesting, sorting ----------
const SCREENS = {
  chest: (ui) => { const a = new Array(27).fill(null); ui.chestScreen(a); return a; },
  'double chest': (ui) => { const L = new Array(27).fill(null), R = new Array(27).fill(null); ui.chestScreen([L, R]); return R; },
  'pantry shelf': (ui) => { const a = new Array(27).fill(null); ui.chestScreen(a, 'Pantry', { accepts: 'food' }); return a; },
  pile: (ui) => { const be = { items: new Array(27).fill(null) }; ui.game.removePile = () => {}; ui.pileScreen(be, 0, 0, 0); return be.items; },
  'pack animal': async (ui) => { const { horseScreen } = await import('../src/pets/panel.js'); const e = { type: 'packhorn', def: {}, chest: new Array(15).fill(null) }; horseScreen(ui.game, e); return e.chest; },
  'rift / cart chest': (ui) => { const a = new Array(27).fill(null); ui.chestScreen(a, 'Rift'); return a; },
};
for (const [name, open] of Object.entries(SCREENS)) {
  test(`${name}: press together, pour into, take out (hand, one, inventory), nested breadcrumbs, middle-click sort`, async () => {
    const { ui, p } = makeGame(); const arr = await open(ui);
    const total = () => [...p.inv, ...arr].reduce((a, s) => a + stackCount(s), 0) + stackCount(ui.cursor);
    arr[0] = { id: B.bread, n: 3 }; arr[1] = { id: B.basket, n: 1, items: [{ id: B.bread, n: 2 }, { id: B.cooked_meat, n: 4 }] };
    arr[2] = { id: B.provision_crate, n: 1, items: [{ id: B.basket, n: 1, items: [{ id: B.bread, n: 5 }] }] };
    ui.refresh(); const t0 = total();
    ui.cursor = { id: B.cooked_meat, n: 2 }; elFor(ui, arr, 0).onmousedown(ev({ isTrusted: undefined }));
    assert.equal(ITEMS[arr[0].id].name, 'food_bunch', 'pressed together in the container'); assert.equal(ui.cursor, null);
    ui.cursor = { id: B.bread, n: 1 }; elFor(ui, arr, 1).onmousedown(ev({ isTrusted: undefined }));
    assert.equal(stackCount(arr[1]), 7, 'poured into the basket in the container');
    const at = (k, o = {}) => ({ button: 0, ...o, target: { closest: (x) => (x === '.bt' ? { dataset: { k: String(k) } } : null) }, preventDefault() {} });
    ui.hoverSlot = null; elFor(ui, arr, 1).onmouseenter(ev());
    const meatAt = arr[1].items.findIndex(x => x.id === B.cooked_meat);
    ui.tooltip.onmousedown(at(meatAt, { button: 2 })); assert.equal(ui.cursor?.n, 1, 'right: one of them into the hand'); ui.clickSlot(p.inv, 20, ev());
    ui.tooltip.onmousedown(at(0, { shiftKey: true })); assert.ok(p.inv.some(s => s && s !== p.inv[20] && ITEMS[s.id].food), 'shift: straight into the inventory'); assert.equal(ui.cursor, null);
    ui.hoverSlot = null; elFor(ui, arr, 2).onmouseenter(ev());
    ui.tooltip.onmousedown(at(0)); assert.match(ui.tooltip.innerHTML, /Provision Crate ▸ Basket/, 'breadcrumbs down the tree');
    ui.tooltip.onmousedown(at(0)); assert.equal(ui.cursor?.id, B.bread, 'an item from a basket inside a crate'); assert.equal(arr[2].items[0].items.length, 0, 'the crafted basket stays, empty');
    ui.clickSlot(p.inv, 21, ev());
    assert.equal(total(), t0 + 3, 'nothing appeared or vanished (the 3 handed in by the test)'); assert.equal(ui.itemLoss, undefined);
    const free = arr.findIndex((s, k) => k > 3 && !s); elFor(ui, arr, free).onmousedown(ev({ button: 1 }));
    assert.ok(ui.canUndoSort(), 'middle-click on an empty place sorts the container (a double chest as one)');
  });
}

test('bookshelf: sneak-open it like a chest; read a book inside a book stack in place; the shelf block follows its contents', async () => {
  const { SHELF } = await import('../src/content/imported.js'); const { BLOCKS } = await import('../src/blocks.js');
  const { ui, p } = makeGame(); p.knowledge = {}; p.sneak = true;
  const tome = { id: B.written_book, n: 1, book: { v: 1, cat: 'lore', r: 1, q: 1, pages: ['lore_a', 'lore_b'] } };
  const be = { items: [{ id: B.book_stack, n: 1, items: [{ id: B.book, n: 1 }, tome] }] }; let block = SHELF[1];
  const g = Object.assign(ui.game, { world: { get: () => block, set: (x, y, z, id) => { block = id; } }, blockEntity: () => be, audio: { play() {} } });
  BLOCKS[SHELF[1]].onUse({ x: 0, y: 0, z: 0, game: g, stack: null });
  assert.ok(ui.screen, 'the shelf opened'); const slots = [...ui.watchArrs].find(a => a.length === 6);
  elFor(ui, slots, 0).onmouseenter(ev());
  const k = slots[0].items.indexOf(tome);
  ui.tooltip.onmousedown({ button: 2, target: { closest: (x) => (x === '.bt' ? { dataset: { k: String(k) } } : null) }, preventDefault() {} });
  assert.deepEqual(p.knowledge.lore, ['lore_a', 'lore_b'], 'read in place'); assert.equal(slots[0].items.length, 2, 'the book stays in its stack');
  ui.cursor = { id: B.raw_iron, n: 1 }; elFor(ui, slots, 3).onmousedown(ev({ isTrusted: undefined })); assert.equal(slots[3], null, 'only books on a shelf'); ui.cursor = null;
  slots[0] = null; ui.close();
  assert.equal(be.items.length, 0); assert.equal(block, SHELF[0], 'the block shows an empty shelf');
});

test('multiplayer accounting: grouping into a free container and unwrapping it are rearranging; a crafted basket cannot vanish', async () => {
  const { tally, checkConservation } = await import('../src/net/protocol.js');
  const before = tally([{ id: B.bread, n: 3 }, { id: B.cooked_meat, n: 2 }]);
  assert.ok(checkConservation(before, tally([{ id: B.food_bunch, n: 1, items: [{ id: B.bread, n: 3 }, { id: B.cooked_meat, n: 2 }] }])).ok, 'pressing together');
  assert.ok(checkConservation(tally([{ id: B.quiver, n: 1, items: [{ id: B.arrow, n: 5 }] }]), tally([{ id: B.arrow, n: 5 }])).ok, 'unwrapping');
  assert.ok(!checkConservation(tally([{ id: B.basket, n: 1, items: [{ id: B.bread, n: 1 }] }]), tally([{ id: B.bread, n: 1 }])).ok, 'a crafted basket is an item');
  assert.ok(!checkConservation(tally([{ id: B.quiver, n: 1, items: [{ id: B.arrow, n: 5 }] }]), tally([{ id: B.arrow, n: 6 }])).ok, 'no arrow from nothing');
});

test('UI sounds: slot pick and place by family, toggles on/off, buttons and sliders click, screens open and close, the recipe book pages', async () => {
  const { SFX, SAMPLED } = await import('../src/audio/sfx.js');
  for (const n of ['ui_click', 'ui_toggle', 'slot_pick', 'slot_place', 'ui_open', 'ui_close', 'page']) assert.ok(SAMPLED[n] || SFX[n], 'a sound for ' + n);
  const docL = {}; const realAdd = globalThis.document.addEventListener; globalThis.document.addEventListener = (t, f) => { (docL[t] ||= []).push(f); };
  try {
    const { ui, p, game } = makeGame(); const heard = []; let started = 0;
    game.audio = { play() {}, sfx: (n, o) => heard.push([n, o]), start: () => { started++; } };
    const last = () => heard[heard.length - 1];
    ui.inventory(); assert.equal(last()[0], 'ui_open');
    p.inv[9] = { id: B.raw_iron, n: 3 }; ui.lastSfx = 0; ui.clickSlot(p.inv, 9, ev()); assert.deepEqual(last(), ['slot_pick', { family: 'ores' }]);
    ui.lastSfx = 0; ui.clickSlot(p.inv, 10, ev()); assert.deepEqual(last(), ['slot_place', { family: 'ores' }]);
    ui.lastSfx = 0; const btn = new El('button'); btn.className = 'btn'; (docL.pointerdown || []).forEach(f => f({ target: { closest: (q) => btn } }));
    assert.equal(last()[0], 'ui_click'); assert.equal(started, 1, 'the first click wakes the audio (title screen too)');
    ui.lastSfx = 0; (docL.change || []).forEach(f => f({ target: { type: 'range' } })); assert.equal(last()[0], 'ui_click', 'a slider let go');
    ui.lastSfx = 0; const bookBtn = slotsOf(ui).find(e => e._cls.has('book-btn')); bookBtn.onmousedown(ev()); assert.equal(last()[0], 'page');
    ui.close(); assert.equal(last()[0], 'ui_close');
    Object.assign(game, { playing: true, applySettings() {}, saveSettings() {}, lock() {} }); ui.settings(() => {});
    const t = []; ui.screen.el.walk(e => { if (e._cls.has('tog')) t.push(e); });
    t[0].onclick(); assert.equal(last()[0], 'ui_toggle'); assert.equal(typeof last()[1].on, 'boolean');
    game.playing = false; ui.close();
  } finally { globalThis.document.addEventListener = realAdd; }
});

test('a container in hand acts as its next thing: seeds plant, flasks drink and return their bottle, food is eaten, the bow draws from a quiver', () => {
  const { ui, p } = makeGame(); p.sel = 0;
  // a seed pouch: the next seed is used as if held (here: placed, so one is consumed); the last one unwraps the pouch
  p.inv[0] = { id: B.seed_pouch, n: 1, items: [{ id: B.wheat_seeds, n: 1 }, { id: B.pumpkin_seeds, n: 2 }] };
  const used = []; ui.withNextInHand((it) => { used.push(it.id); p.consumeHeld(); });
  assert.deepEqual(used, [B.pumpkin_seeds], 'the next (top) seed'); assert.equal(p.inv[0].id, B.seed_pouch); assert.equal(stackCount(p.inv[0]), 2);
  ui.withNextInHand(() => p.consumeHeld()); ui.withNextInHand(() => p.consumeHeld());
  assert.equal(p.inv[0], null, 'emptied: the free pouch unwraps');
  // a flask rack: drinking turns the next flask into an empty bottle, which goes back in the rack
  p.inv[0] = { id: B.flask_rack, n: 1, items: [{ id: B.potion, n: 1, dmg: 20 }] };
  ui.withNextInHand(() => { p.inv[p.sel] = { id: B.glass_flask, n: 1 }; });
  assert.equal(p.inv[0].id, B.flask_rack); assert.deepEqual(p.inv[0].items.map(x => x.id), [B.glass_flask]);
  // food: the next of a nested crate -> basket -> food, eaten one by one, the crafted basket stays
  const box = { id: B.provision_crate, n: 1, items: [{ id: B.basket, n: 1, items: [{ id: B.bread, n: 1 }] }] };
  const nx = ui.nextOf(box); assert.equal(nx.item.id, B.bread);
  nx.item.n--; assert.equal(ui.settleNext(box, nx, nx.item), box, 'a crafted crate never unwraps'); assert.equal(box.items[0].items.length, 0);
  // the quiver: the next arrow, a tipped one carries its flask
  p.inv.fill(null); p.offhand[0] = null; p.inv[5] = { id: B.quiver, n: 1, items: [{ id: B.arrow, n: 2 }, { id: B.tipped_arrow, n: 1, dmg: 40 }] };
  const a1 = ui.quiverArrow(); assert.equal(a1.id, B.tipped_arrow); assert.equal(a1.dmg, 40);
  assert.equal(ui.quiverArrow().id, B.arrow); ui.quiverArrow(); assert.equal(p.inv[5], null, 'the empty quiver unwraps'); assert.equal(ui.quiverArrow(), null);
});

test('paying and counting reach into carried containers (a purse, a quiver); loose stacks go first', () => {
  const { p } = makeGame();
  p.inv[0] = { id: B.old_coin, n: 2 }; p.inv[1] = { id: B.purse, n: 1, items: [{ id: B.old_coin, n: 5 }] };
  assert.equal(p.count(B.old_coin), 7);
  p.take(B.old_coin, 4); assert.equal(p.inv[0], null, 'loose coins first'); assert.equal(stackCount(p.inv[1]), 3);
  p.take(B.old_coin, 3); assert.equal(p.inv[1], null, 'the empty purse unwraps');
});

test('effects in the UI: top-right tiles with level, timer and blink; the screen edge under gloom; the inventory lists them with a hover', () => {
  const { ui, p } = makeGame(); p.fx = { on: { poison: { level: 2, t: 900 }, gloom: { level: 1, t: 120 }, swift: { level: 1, t: 2400 } } };
  const h = ui.hud;
  ui.effectsHud(p, h);
  const tiles = h.querySelector('.fx-hud').innerHTML;
  assert.equal((tiles.match(/class="fxi /g) || []).length, 3); assert.match(tiles, /fxi bad/); assert.match(tiles, /Poison II/, 'the name in English with its level'); assert.match(tiles, /fxi bad blink/, 'gloom is in its last 10 s');
  assert.match(tiles, /<em>45s<\/em>/);
  ui.inventory(); const panel = []; ui.screen.el.walk(e => { if (e._cls.has('fxp')) panel.push(e); });
  assert.equal(panel.length, 3); assert.match(panel.map(e => e.innerHTML).join(), /Poison II/);
  panel.find(e => /Poison/.test(e.innerHTML)).onmouseenter(); assert.match(ui.tooltip.innerHTML, /health drains/);
  const list = panel[0].parentElement; p.fx.on = {}; ui.effectsHud(p, h); assert.equal(list.style.display, 'none', 'nothing active: the list hides');
});

test('options: no graphics settings (Leif 2026-11-29): no Performance / Looks switch, no render distance, resolution or graphics sliders', () => {
  const { ui, game } = makeGame(); Object.assign(game, { playing: true, applySettings() {}, saveSettings() {}, lock() {}, mobile: false });
  ui.settings(() => {});
  const labels = [], sw = []; ui.screen.el.walk(e => { if (e._cls.has('mode-switch')) sw.push(e); if (e._text) labels.push(e._text); if (e.tagName === 'BUTTON') labels.push(e.textContent || e.innerHTML); });
  assert.equal(sw.length, 0, 'no Performance / Looks switch');
  for (const g of [/Performance|Looks/, /Render Distance/, /Resolution|Render Scale/, /Bloom/, /Shadows/, /Clouds/, /Graphics/]) assert.ok(!labels.some(t => g.test(t)), 'no option ' + g);
  assert.ok(labels.some(t => /^FOV/.test(t)) && labels.some(t => /^Sound/.test(t)), 'the non-graphics options stay');
  game.playing = false; ui.close();
});

test('pot food from a real pot: the tooltip lists what eating does (first portion and the next different one), in a container too', async () => {
  const K = await import('../src/kitchen/install.js'); const { computeProfile } = await import('../src/kitchen/profile.js'); const { FLOWERS } = await import('../src/flora/plants.js');
  K.install();
  const good = computeProfile([{ id: B.carrot, n: 2 }, { id: B.skycrystal, n: 3 }], { water: 1 }).profile; void FLOWERS;
  const bad = computeProfile([{ id: B.poisonous_potato, n: 2 }, { id: B.red_mushroom, n: 2 }], { water: 1 }).profile;
  assert.ok(good.effects.length && bad.effects.length, 'the pot gives these effects');
  const { ui } = makeGame();
  const slush = { id: B.kitchen_slush, n: 5, food: good, dishes: [{ food: bad, n: 2 }, { food: good, n: 3 }] };
  ui.showTip(slush, new El('div')); const h = ui.tooltip.innerHTML;
  assert.match(h, /First \(×3\): [^<]*\+\d+ food, \+[\d.]+ saturation/); assert.match(h, /Next \(×2\)/);
  for (const e of [...good.effects, ...bad.effects]) assert.match(h, new RegExp(e.key.replace(/_/g, '.?')), 'every effect named: ' + e.key);
  assert.match(h, /color:#ff7a6a|color:#ff6a5a/, 'bad effects in red');
  const plain = computeProfile([{ id: B.carrot, n: 2 }], { water: 1 }).profile;
  if (!plain.effects?.length) { ui.showTip({ id: B.kitchen_slush, n: 1, food: plain }, new El('div')); assert.match(ui.tooltip.innerHTML, /no special effects/); }
  ui.showTip({ id: B.food_bunch, n: 1, items: [{ id: B.bread, n: 2 }, slush] }, new El('div'));
  assert.match(ui.tooltip.innerHTML, /First: [^<]*Slush/); assert.match(ui.tooltip.innerHTML, new RegExp(good.effects[0].key.replace(/_/g, '.?')), 'the slush inside a bunch shows its effects too');
});

test('shift-click and other quick moves fill a matching family container in the destination first (capacity respected)', () => {
  const { ui, p } = makeGame(); const chest = new Array(27).fill(null); ui.chestScreen(chest);
  chest[3] = { id: B.quiver, n: 1, items: [{ id: B.arrow, n: 60 }] }; chest[4] = { id: B.basket, n: 1, items: [{ id: B.bread, n: 1 }] };
  p.inv[9] = { id: B.arrow, n: 10 }; p.inv[10] = { id: B.cooked_meat, n: 5 }; p.inv[11] = { id: B.dirt, n: 3 };
  ui.clickSlot(p.inv, 9, ev({ shiftKey: true }));
  assert.equal(stackCount(chest[3]), 64, 'the quiver fills to 64'); assert.ok(chest.some(s => s?.id === B.arrow && s.n === 6), 'the rest stacks beside it');
  ui.clickSlot(p.inv, 10, ev({ shiftKey: true })); assert.equal(stackCount(chest[4]), 6, 'food into the basket');
  ui.clickSlot(p.inv, 11, ev({ shiftKey: true })); assert.ok(chest.some(s => s?.id === B.dirt), 'no family: a plain stack');
  ui.close();
  // into the inventory from a chest: a seed pouch in the hotbar takes the seeds
  const q = makeGame(); const ch = new Array(27).fill(null); q.p.inv[2] = { id: B.seed_pouch, n: 1, items: [{ id: B.wheat_seeds, n: 1 }] }; ch[0] = { id: B.pumpkin_seeds, n: 7 };
  q.ui.chestScreen(ch); q.ui.clickSlot(ch, 0, ev({ shiftKey: true }));
  assert.equal(stackCount(q.p.inv[2]), 8); assert.equal(ch[0], null); assert.equal(q.ui.itemLoss, undefined);
});

test('the wheel over a container picks the thing inside (nothing moves, no slot changes); taking and using take that one', async () => {
  const { ui, p } = makeGame(); ui.inventory();
  const tome = (name) => ({ id: B.written_book, n: 1, name, book: { v: 1, cat: 'lore', r: 0, q: 1, pages: ['x'] } });
  p.inv[9] = { id: B.book_stack, n: 1, items: [tome('Ash Saga'), tome('The Kiln Song'), tome('Field Notes')] };
  const snap = JSON.stringify(p.inv.map(s => s && s.items ? s.items.map(x => x.name) : s));
  const el = elFor(ui, p.inv, 9); el.onmouseenter(ev());
  el.onwheel(ev({ deltaY: 1 })); assert.equal(ui.selIndex(p.inv[9]), 1, 'wheel down: one deeper'); assert.equal(ui.nextOf(p.inv[9]).item.name, 'The Kiln Song');
  assert.equal(JSON.stringify(p.inv.map(s => s && s.items ? s.items.map(x => x.name) : s)), snap, 'nothing moved');
  assert.match(ui.tooltip.innerHTML, /class="bt spine r0 sel" data-k="1"/, 'the pick is lit in the contents view');
  ui.clickSlot(p.inv, 9, ev({ button: 2 })); assert.equal(ui.cursor.name, 'The Kiln Song', 'right-click takes the picked one'); ui.clickSlot(p.inv, 20, ev());
  // in the world: the wheel with a container in hand picks inside it and names it; the hand uses the pick
  const q = makeGame(); q.p.sel = 0; q.p.inv[0] = { id: B.quiver, n: 1, items: [{ id: B.arrow, n: 5 }, { id: B.tipped_arrow, n: 2, dmg: 40 }, { id: B.glimmer_arrow ?? B.arrow, n: 3, name: 'Glim' }] };
  assert.equal(q.ui.wheelHeld(1), true); assert.equal(q.p.sel, 0, 'the hotbar slot stays');
  assert.equal(q.ui.nextOf(q.p.inv[0]).item.dmg, 40); assert.match(q.ui.hud.querySelector('.held-name').textContent, /Tipped Arrow ×2/);
  const a = q.ui.quiverArrow(); assert.equal(a.dmg, 40, 'the bow draws the picked arrow');
  // the pick is not part of what a thing is: multiplayer accounting ignores it
  const { tally } = await import('../src/net/protocol.js');
  assert.deepEqual([...tally([{ id: B.basket, n: 1, sel: 2, items: [] }])], [...tally([{ id: B.basket, n: 1, items: [] }])]);
});

test('the Area panel (B) shows numbers for the spot: comfort, magic, haunt, luck, crafting odds', async () => {
  const { areaStats } = await import('../src/areastats.js');
  const { ui, game } = makeGame(); game.player.pos = { x: 0.5, y: 64, z: 0.5 }; game.world = { get: () => 0, dim: 0 }; game.ticks = 0; game.entities = { list: [] };
  const rows = areaStats(game); const labels = rows.map(r => r.label);
  for (const l of ['Comfort', 'Magic level', 'Polarity', 'Haunted', 'Souls', 'Loot luck', 'Craft: bonus chance', 'Craft: curse risk']) assert.ok(labels.includes(l), l);
  assert.ok(rows.every(r => /^-?[\d.]+%?$/.test(String(r.value))), 'every value a number');
  ui.toggleArea(true); ui.areaTick(); assert.match(ui.areaEl.innerHTML, /Craft: bonus chance/);
});

test('recipe book panel: the inventory and the kiln list what you can make; a click fills the grid or the furnace input', () => {
  const { ui, p } = makeGame(); p.inv[9] = { id: B.oak_log, n: 2 }; p.inv[10] = { id: B.raw_iron ?? B.iron_ore, n: 3 }; ui.refresh();
  assert.ok(p.seen.has(B.oak_log), 'what you hold is remembered');
  ui.inventory(); const bk = ui.screen.recipeBook; bk.draw();
  const cells = []; bk.el.walk(e => { if (e._cls.has('rb-entry')) cells.push(e); });
  const planks = cells.find(c => c._stack?.id === B.oak_planks); assert.ok(planks, 'planks are listed'); assert.ok(!planks._cls.has('cant'));
  planks.onmouseenter(); assert.match(ui.tooltip.innerHTML, /✓ 1 × Oak Log/);
  planks.onmousedown(ev()); const grid = [...ui.watchArrs].find(a => a.length === 4 && a !== p.armor);
  assert.equal(grid.filter(Boolean).length, 1, 'laid out in the grid'); assert.equal(ui.itemLoss, undefined);
  ui.close();
  const kiln = { slots: [null, null, null], burn: 0, burnMax: 0, progress: 0, xp: 0 }; ui.kilnScreen(kiln);
  const kb = ui.screen.recipeBook; kb.draw(); const kc = []; kb.el.walk(e => { if (e._cls.has('rb-entry')) kc.push(e); });
  const ingot = kc.find(c => !c._cls.has('cant')); assert.ok(ingot, 'something to smelt'); ingot.onmousedown(ev());
  assert.ok(kiln.slots[0] && kiln.slots[0].n === 1, 'the input went into the kiln');
});

test('classic unlocks: picking something up shows "New Recipes Unlocked!", marks them new in the book and pulses the book button', () => {
  const { ui, p } = makeGame(); ui.refresh();   // first look at a save: no toast flood
  assert.ok(p.recipesDone && p.recipesNew.size === 0);
  p.inv[9] = { id: B.cobblestone, n: 3 }; ui.refresh();
  const toast = ui.hud.querySelector('.adv-toasts').children.find?.(c => c._cls.has('recipe-toast')) || ui.rtoast;
  assert.ok(toast); assert.match(toast.innerHTML, /New Recipes Unlocked!/); assert.ok(p.recipesNew.size > 0);
  ui.inventory(); const bk = ui.screen.recipeBook; const btn = slotsOf(ui).find(e => e._cls.has('book-btn'));
  bk.draw(); const cells = []; bk.el.walk(e => { if (e._cls.has('rb-entry')) cells.push(e); });
  const fresh = cells.find(c => c._cls.has('new'));
  if (fresh) { fresh.onmouseenter(); assert.ok(!fresh._cls.has('new'), 'seen once hovered'); }
  btn.onmousedown(ev()); assert.ok(!btn._cls.has('pulse'), 'opening the book stops the pulse');
});

test('the inventory is built once: reopening reuses its DOM and shows what changed meanwhile', () => {
  const { ui, p } = makeGame(); p.inv[12] = { id: B.dirt, n: 5 };
  ui.inventory(); const el0 = ui.screen.el.children[0], scr0 = ui.screen; ui.close();
  p.inv[12].n = 9; p.inv[13] = { id: B.cobblestone, n: 2 };
  ui.inventory();
  assert.equal(ui.screen.el.children[0], el0); assert.equal(ui.screen, scr0);
  const counts = []; ui.screen.el.walk(e => { if (e._cls.has('count')) counts.push(e.innerHTML); });
  assert.ok(counts.includes(9) || counts.includes('9')); assert.ok(counts.includes(2) || counts.includes('2'));
  // a crafting grid item left in at close goes back, and the result slot is empty again on reopen
  const grid = [...ui.watchArrs].find(a => a.length === 4 && a !== p.armor); grid[0] = { id: B.oak_log, n: 1 };
  ui.close(); assert.equal(grid[0], null); assert.ok(p.inv.some(s => s?.id === B.oak_log));
  p.mode = 'creative'; ui.craftingScreen(2, 'Crafting'); assert.notEqual(ui.screen, scr0);   // built again when the mode changed
});

// ---------- shift quick-move ties bundles by itself (Leif 2026-12-03: "you shouldn't have to manually create a bundle
// before quick moving using shift") ----------
const tallyIds = (...arrs) => { const t = {}; const walk = (s) => { if (!s) return; if (Array.isArray(s.items)) s.items.forEach(walk); else t[s.id] = (t[s.id] || 0) + s.n; }; for (const a of arrs) for (const s of a) walk(s); return t; };
const shift = (ui, arr, i) => ui.clickSlot(arr, i, ev({ shiftKey: true }));
const inside = (b) => (b?.items || []).map(x => [x.id, x.n]).sort((a, c) => a[0] - c[0]);
const pairs = (...xs) => xs.sort((a, c) => a[0] - c[0]);

test('shift into a chest ties a loose thing of the same family into a new bundle; identical things just stack', () => {
  const { ui, p } = makeGame(); const chest = new Array(27).fill(null); ui.chestScreen(chest);
  chest[5] = { id: B.raw_iron, n: 10 }; p.inv[9] = { id: B.raw_gold, n: 7 }; p.inv[10] = { id: B.raw_iron, n: 3 };
  shift(ui, p.inv, 10);
  assert.equal(chest[5].id, B.raw_iron); assert.equal(chest[5].n, 13, 'the same thing stacks, no bundle');
  shift(ui, p.inv, 9);
  assert.ok(ui.isBundle(chest[5]), 'tied where the partner lay'); assert.equal(chest[5].id, B.ore_sack);
  assert.deepEqual(inside(chest[5]), pairs([B.raw_iron, 13], [B.raw_gold, 7]));
  assert.equal(chest.filter(Boolean).length, 1); assert.equal(p.inv[9], null); assert.equal(ui.itemLoss, undefined);
});

test('shift out of a chest and hotbar -> main tie bundles in the main inventory, never in the hotbar', () => {
  const { ui, p } = makeGame(); const chest = new Array(27).fill(null); ui.chestScreen(chest);
  p.inv[12] = { id: B.pumpkin_seeds, n: 4 }; chest[0] = { id: B.wheat_seeds, n: 5 };
  shift(ui, chest, 0);
  assert.equal(p.inv[12].id, B.seed_pouch); assert.deepEqual(inside(p.inv[12]), pairs([B.pumpkin_seeds, 4], [B.wheat_seeds, 5]));
  p.inv.fill(null); p.inv[2] = { id: B.raw_iron, n: 4 }; chest[0] = { id: B.raw_gold, n: 5 };
  shift(ui, chest, 0);
  assert.equal(p.inv[2].id, B.raw_iron, 'the thing equipped in the hotbar stays as it is'); assert.ok(p.inv.slice(9).some(s => s?.id === B.raw_gold && s.n === 5));
  ui.close(); const q = makeGame(); q.ui.inventory();
  q.p.inv[0] = { id: B.raw_iron, n: 4 }; q.p.inv[20] = { id: B.raw_gold, n: 5 };
  shift(q.ui, q.p.inv, 0);
  assert.equal(q.p.inv[0], null); assert.equal(q.p.inv[20].id, B.ore_sack);
  // main -> hotbar is equipping: it never makes a bundle there
  q.p.inv.fill(null); q.p.inv[0] = { id: B.pumpkin_seeds, n: 2 }; q.p.inv[20] = { id: B.wheat_seeds, n: 5 };
  shift(q.ui, q.p.inv, 20);
  assert.ok(q.p.inv.slice(0, 9).some(s => s?.id === B.wheat_seeds && s.n === 5)); assert.equal(q.p.inv[0].n, 2); assert.ok(!q.p.inv.some(s => s && q.ui.isBundle(s)));
});

test('shift ties food and keeps every unit\'s own data; the option off or a machine slot changes nothing', () => {
  const { ui, p, game } = makeGame(); const chest = new Array(27).fill(null); ui.chestScreen(chest);
  chest[0] = { id: B.bread, n: 3, name: 'Mum\'s bread' }; p.inv[9] = { id: B.cooked_meat, n: 2, fr: { t: 5 } };
  shift(ui, p.inv, 9);
  assert.equal(chest[0].id, B.food_bunch);
  assert.equal(chest[0].items.find(x => x.id === B.bread).name, 'Mum\'s bread'); assert.deepEqual(chest[0].items.find(x => x.id === B.cooked_meat).fr, { t: 5 });
  game.settings.autoBundle = false; chest.fill(null); chest[0] = { id: B.raw_iron, n: 2 }; p.inv[9] = { id: B.raw_gold, n: 2 };
  shift(ui, p.inv, 9); assert.equal(chest[0].n, 2); assert.equal(chest[1].id, B.raw_gold);
  game.settings.autoBundle = true;
  // quick moves into a machine's slots never tie (the machine must keep reading its slot)
  const machine = [{ id: B.coal, n: 2 }, null]; const s = { id: B.charcoal, n: 3 };
  assert.equal(ui.moveInto(s, machine, 0, 2), 0); assert.equal(machine[0].id, B.coal); assert.equal(machine[1].id, B.charcoal);
});

test('shift ties across both halves of a double chest, with no free slot at all; what does not fit stays', () => {
  const { ui, p } = makeGame(); const L = Array.from({ length: 27 }, () => ({ id: B.dirt, n: 64 })), R = Array.from({ length: 27 }, () => ({ id: B.dirt, n: 64 }));
  R[4] = { id: B.raw_iron, n: 40 }; ui.chestScreen([L, R]); p.inv[9] = { id: B.raw_gold, n: 40 };
  const before = tallyIds(p.inv, L, R);
  shift(ui, p.inv, 9);
  assert.equal(R[4].id, B.ore_sack); assert.equal(stackCount(R[4]), 64); assert.equal(p.inv[9].n, 16, 'the rest stays where it was');
  assert.deepEqual(tallyIds(p.inv, L, R), before); assert.equal(ui.itemLoss, undefined);
  L[0] = null; R[4] = { id: B.raw_iron, n: 3 }; shift(ui, p.inv, 9);
  assert.equal(R[4].id, B.ore_sack, 'the partner in the right half is preferred over an empty slot in the left'); assert.equal(L[0], null);
  // a stack too big for any bundle is not boxed up
  R[4] = { id: B.raw_iron, n: 64 }; p.inv[9] = { id: B.raw_gold, n: 2 }; shift(ui, p.inv, 9); assert.equal(R[4].id, B.raw_iron); assert.equal(L[0].id, B.raw_gold);
});

test('random shift quick-moves conserve every item, full inventory included', () => {
  const kinds = [B.raw_iron, B.raw_gold, B.coal, B.wheat_seeds, B.pumpkin_seeds, B.red_flower, B.yellow_flower, B.arrow, B.bread, B.cooked_meat, B.iron_ingot, B.feather, B.dirt, B.cobblestone];
  let x = 12345; const rnd = (n) => { x = (Math.imul(x, 1103515245) + 12345) >>> 0; return (x >>> 8) % n; };
  for (let round = 0; round < 40; round++) {
    const { ui, p } = makeGame(); const chest = new Array(27).fill(null); const fill = round % 2 ? 1 : 3;
    for (const arr of [p.inv, chest]) for (let i = 0; i < arr.length; i++) if (rnd(4) < fill) arr[i] = { id: kinds[rnd(kinds.length)], n: 1 + rnd(64) };
    if (round % 3) ui.chestScreen(chest); else ui.inventory();
    const before = tallyIds(p.inv, chest);
    for (let k = 0; k < 200; k++) {
      const arr = round % 3 && rnd(2) ? chest : p.inv, i = rnd(arr.length); if (!arr[i]) continue;
      shift(ui, arr, i);
      assert.deepEqual(tallyIds(p.inv, chest), before, `round ${round} click ${k}`);
    }
    assert.equal(ui.itemLoss, undefined); ui.close();
  }
});

test('shift-crafting stows its output the same way: into a family bundle, else tied with a loose partner', () => {
  const { ui, p } = makeGame(); ui.inventory(); p.inv[20] = { id: B.gold_ingot, n: 2 };
  const grid = [...ui.watchArrs].find(a => a.length === 4 && a !== p.armor); grid[0] = { id: B.iron_ingot, n: 2 };
  const g0 = elFor(ui, grid, 0); g0.onmousedown(ev({ isTrusted: undefined })); ui.lastClick = null; g0.onmousedown(ev({ isTrusted: undefined }));   // pick up and put back: the result shows
  const out = slotsOf(ui).find(e => e._cls.has('big'));
  out.onmousedown(ev({ shiftKey: true }));
  assert.ok(ui.isBundle(p.inv[20]), 'tied with the gold');
  assert.equal(tallyIds(p.inv)[B.iron_nugget], 18); assert.equal(tallyIds(p.inv)[B.gold_ingot], 2); assert.equal(grid[0], null);
});

test('taking things out of a carried bundle leaves them loose (they do not hop straight back in)', () => {
  const { ui, p } = makeGame(); ui.inventory();
  p.inv[9] = { id: B.ore_sack, n: 1, items: [{ id: B.raw_iron, n: 4 }, { id: B.raw_gold, n: 5 }] };
  ui.takeFromBundle({ arr: p.inv, i: 9 }, 1, [], { toInv: true });
  assert.ok(p.inv.some(s => s?.id === B.raw_gold && s.n === 5), 'shift-take: loose'); assert.equal(stackCount(p.inv[9]), 4);
  ui.spillBundle({ arr: p.inv, i: 9 });
  assert.ok(p.inv.some(s => s?.id === B.raw_iron && s.n === 4), 'spill: loose'); assert.ok(!p.inv.some(s => s && ui.isBundle(s)));
});

test('splitting a stack of mixed dishes into a bundle keeps each portion\'s own recipe', async () => {
  const S = await import('../src/stacking.js');
  const dish = +Object.keys(ITEMS).find(id => ITEMS[id].kitchenFood);
  const { ui } = makeGame(); const st = { id: dish, n: 0 };
  S.setDishRuns(st, [{ food: { hunger: 1 }, n: 3 }, { food: { hunger: 2 }, n: 2 }]); st.n = 5;
  const box = { id: B.food_bunch, n: 1, items: [] };
  const count = (...ss) => { const t = {}; for (const s of ss) for (const r of S.dishRuns(s)) t[r.food.hunger] = (t[r.food.hunger] || 0) + r.n; return t; };
  assert.equal(ui.bundlePut(box, st), 5); assert.deepEqual(count(...box.items), { 1: 3, 2: 2 });
  const rest = { ...box.items[0] }; S.setDishRuns(rest, S.dishRuns(box.items[0]));
  const small = { id: B.food_bunch, n: 1, items: [{ id: B.bread, n: 61 }] };
  assert.equal(ui.bundlePut(small, rest), 3);
  assert.deepEqual(count(rest, small.items[1]), { 1: 3, 2: 2 }, 'nothing lost or doubled'); assert.deepEqual(count(small.items[1]), { 1: 1, 2: 2 }, 'the top portions went');
});

test('pickup keeps each thing\'s own data and puts essence-bearing drops into the family bundle too', async () => {
  const { unitsOf: units } = await import('../src/magic/essence.js');
  const { ui, p } = makeGame(); p.inv[12] = { id: B.bread, n: 3 };
  assert.equal(ui.pickup(B.bread, 2, { fr: { t: 7 } }), 0);
  assert.equal(p.inv[12].n, 5); assert.equal(units(p.inv[12]).filter(u => u.fr?.t === 7).reduce((a, u) => a + u.n, 0), 2, 'the warm ones stay warm');
  const q = makeGame(); q.p.inv[12] = { id: B.ore_sack, n: 1, items: [{ id: B.raw_gold, n: 3 }] };
  assert.equal(q.ui.pickup(B.raw_iron, 2, { ess: { q: 0.05 } }), 0);
  assert.equal(stackCount(q.p.inv[12]), 5, 'as a shift quick-move would'); assert.deepEqual(units(q.p.inv[12].items[1])[0].ess, { q: 0.05 });
});

// the game replaces the bundle rules at run time (systems/parity/build.js): the same overrides, on this ui
async function live() {
  const P = await import('../src/systems/parity/build.js');
  const m = makeGame(); Object.assign(m.ui, { bundleable: P.bundleable, bundlePut: P.bundlePut, bundleCount: b => P.countThings(b) });
  return m;
}
const portions = (list) => { const out = {}; const walk = s => { if (!s) return; if (s.items) return s.items.forEach(walk); for (const u of s.dishes || [{ food: s.food, n: s.n }]) { const k = u.food?.nutrition ?? '-'; out[k] = (out[k] || 0) + u.n; } }; list.forEach(walk); return out; };

test('live bundle rules: mixed dish portions keep their own recipe through shift-click into a bunch', async () => {
  const { ui, p } = await live(); const chest = new Array(27).fill(null);
  p.inv[9] = { id: B.food_bunch ?? B.basket, n: 1, items: [{ id: B.bread, n: 60 }] };
  chest[0] = { id: B.kitchen_slush, n: 10, food: { nutrition: 4 }, dishes: [{ food: { nutrition: 3 }, n: 6 }, { food: { nutrition: 4 }, n: 4 }] };
  ui.chestScreen(chest); ui.clickSlot(chest, 0, ev({ shiftKey: true }));
  assert.deepEqual(portions([...p.inv, ...chest].filter(s => s?.items ? true : s?.id === B.kitchen_slush)), { 3: 6, 4: 4, '-': 60 });
});

// review 2026-12-03: putting books into a book stack moved the top book's data k times (plain books became essence books)
test('books going into a book stack each keep their own data (base and live rules)', async () => {
  const { setUnits, unitsOf } = await import('../src/magic/essence.js');
  const E = { o: 'ember', t: 1, a: { fire: 2 } };
  for (const rules of ['base', 'live']) {
    const { ui } = rules === 'live' ? await live() : makeGame();
    const st = setUnits({ id: B.book, n: 7 }, [{ ess: null, n: 4 }, { ess: E, n: 3 }]);
    const b = { id: B.book_stack, n: 1, items: [{ id: B.written_book, n: 1, book: { cat: 'lore', rarity: 1, quality: 1 } }] };
    const k = ui.bundlePut(b, st); assert.equal(k, 7, rules); assert.equal(st.n, 0, rules);
    const books = b.items.filter(x => x.id === B.book); let plain = 0, ess = 0;
    for (const x of books) for (const u of unitsOf(x)) { if (u.ess) ess += u.n; else plain += u.n; }
    assert.deepEqual([plain, ess], [4, 3], rules + ': 4 plain and 3 essence books, as they went in');
  }
});

test('shift-click never ties things in a thrower, spout or funnel', async () => {
  await import('../src/content/imported.js'); await import('../src/content/parity.js');
  for (const name of ['thrower', 'dropper', 'funnel']) {
    assert.ok(B[name] !== undefined, name);
    const { ui, p, game } = await live(); const slots = new Array(9).fill(null); slots[0] = { id: B.arrow, n: 10 };
    game.world = { dim: 0, get: () => B[name] }; game.blockEntities = new Map([['0:1,2,3', { type: 'chest', items: slots }]]);
    p.inv[9] = { id: B.tipped_arrow, n: 5 };
    ui.chestScreen(slots); ui.clickSlot(p.inv, 9, ev({ shiftKey: true }));
    assert.deepEqual(slots.filter(Boolean).map(s => [s.id, s.n]), [[B.arrow, 10], [B.tipped_arrow, 5]], name);
  }
});

test('the crossbow loads from the quiver that shift-click made, and from any other bundle', async () => {
  const C = await import('../src/systems/parity/combat.js');
  const { ui, p, game } = await live(); const chest = new Array(27).fill(null); chest[0] = { id: B.arrow, n: 20 };
  p.inv[9] = { id: B.tipped_arrow, n: 5, dmg: 2 };
  ui.chestScreen(chest); ui.clickSlot(chest, 0, ev({ shiftKey: true })); ui.close();
  assert.ok(p.inv[9]?.items, 'tied into a quiver');
  let st = { id: B.crossbow, n: 1 }; assert.ok(C.loadCrossbow(game, st), 'loads');
  assert.equal(portionsOfArrows(p.inv), 24); assert.ok([B.arrow, B.tipped_arrow].includes(st.loaded.id));
  p.inv.fill(null); p.inv[10] = { id: B.gathered_bundle, n: 1, items: [{ id: B.arrow, n: 2 }] };
  st = { id: B.crossbow, n: 1 }; assert.ok(C.loadCrossbow(game, st)); assert.equal(st.loaded.id, B.arrow); assert.equal(portionsOfArrows(p.inv), 1);
});
const portionsOfArrows = inv => inv.reduce((t, s) => t + stackCount(s), 0);

test('carried fuel and raw ore stay loose, so shift-click still sends them to the kiln', async () => {
  const { ui, p } = await live(); const chest = new Array(27).fill(null); chest[0] = { id: B.coal, n: 4 };
  p.inv[9] = { id: B.raw_iron, n: 3 };
  ui.chestScreen(chest); ui.clickSlot(chest, 0, ev({ shiftKey: true }));
  assert.deepEqual(p.inv.filter(Boolean).map(s => s.id).sort(), [B.coal, B.raw_iron].sort());
});

test('live bundle rules: random shift-clicks conserve every item and every dish recipe', async () => {
  const ids = [B.arrow, B.tipped_arrow, B.bread, B.apple, B.raw_iron, B.iron_ingot, B.wheat_seeds, B.kitchen_slush];
  let seed = 7; const r = n => (seed = (seed * 48271) % 2147483647) % n;
  for (let round = 0; round < 60; round++) {
    const { ui, p } = await live(); const chest = new Array(27).fill(null);
    const make = () => { const id = ids[r(ids.length)], n = 1 + r(id === B.kitchen_slush ? 16 : 64); return id !== B.kitchen_slush ? { id, n } : n > 3 ? { id, n, food: { nutrition: 4 }, dishes: [{ food: { nutrition: 3 }, n: n - 2 }, { food: { nutrition: 4 }, n: 2 }] } : { id, n, food: { nutrition: 3 } }; };
    for (const arr of [chest, p.inv]) for (let i = 0; i < arr.length; i++) if (r(10) < (round % 2 ? 9 : 4)) arr[i] = make();
    chest[r(27)] = { id: B.basket, n: 1, items: [{ id: B.bread, n: 40 + r(24) }] }; p.inv[9 + r(27)] = { id: B.basket, n: 1, items: [{ id: B.bread, n: 40 + r(24) }] };   // bunches near full: stacks go in partly
    ui.chestScreen(chest);
    const tally = () => { const out = {}; const walk = s => { if (!s) return; if (s.items) return s.items.forEach(walk); for (const u of s.dishes || [{ food: s.food, n: s.n }]) { const k = s.id + ':' + (u.food?.nutrition ?? ''); out[k] = (out[k] || 0) + u.n; } }; [...p.inv, ...chest].forEach(walk); return out; };
    const before = tally();
    for (let k = 0; k < 150; k++) { const arr = r(2) ? chest : p.inv; ui.clickSlot(arr, r(arr.length), ev({ shiftKey: true })); assert.deepEqual(tally(), before, `round ${round} click ${k}`); }
  }
});
