// Inventory UX (src/ui.js) without a browser: a tiny fake DOM, the real UI.prototype and the real Player.give.
// Covers the classic slot rules, the dupe guards and the item-conservation invariant under 10k random actions.
import test from 'node:test';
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
  getContext() { return new Proxy({}, { get: () => () => {}, set: () => true }); }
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
  game.player = p; game.dropped = 0; game.dropStack = (s) => { game.dropped += s.items ? s.items.reduce((a, x) => a + x.n, 0) : s.n; };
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
const stackCount = s => !s ? 0 : s.items ? s.items.reduce((a, x) => a + x.n, 0) : s.n;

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
  assert.ok(!/ᛏ/.test(ui.tooltip.innerHTML));
  p.tried.hit = new Set([B.iron_sword]); ui.showTip({ id: B.iron_sword, n: 1, dmg: 0 }, new El('div'));
  assert.ok(/ᛏ/.test(ui.tooltip.innerHTML));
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
test('bundles: shift pours into the first other bundle; double-click gathers all bundles; shift stows loose things', () => {
  const { ui, p, game } = makeGame(); ui.inventory();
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
  assert.equal(ui.bundleCount(p.inv[0]), 58); assert.equal(p.inv[9], null);
  game.settings.bundleAuto = false; p.inv[10] = { id: B.feather, n: 2 };
  ui.clickSlot(p.inv, 10, ev({ shiftKey: true }));
  assert.equal(ui.bundleCount(p.inv[0]), 58, 'setting off: plain quick move'); assert.equal(p.inv[10], null);
  assert.equal(ui.itemLoss, undefined);
});

// ---------- fuzz: 10k random actions, nothing appears or vanishes ----------
test('fuzz: 10k random slot actions conserve every item (drops and crafting accounted)', () => {
  let seed = 12345; const rnd = () => ((seed = (seed * 1103515245 + 12345) >>> 0) / 4294967296); const pick = a => a[Math.floor(rnd() * a.length)];
  const { ui, p, game } = makeGame();
  const start = [[B.oak_log, 20], [B.oak_planks, 30], [B.stick, 12], [B.cobblestone, 64], [B.cobblestone, 17], [B.coal, 9], [B.iron_ore, 5], [B.azurite, 12],
    [B.red_flower, 6], [B.wheat_seeds, 20], [B.feather, 4], [B.string, 7], [B.dirt, 33], [B.bread, 5]];
  start.forEach(([id, n], k) => { p.inv[k] = { id, n }; });
  p.inv[14] = { id: B.bread, n: 3, m: 0.02 };   // same item, different hidden profile: must not merge
  p.inv[15] = { id: B.iron_helmet, n: 1, dmg: 0 }; p.inv[16] = { id: B.iron_boots, n: 1, dmg: 12 }; p.inv[17] = { id: B.iron_pickaxe, n: 1, dmg: 3 };
  p.inv[18] = { id: B.iron_sword, n: 1, dmg: 0, ench: { sharp: 1 } }; p.inv[19] = { id: B.iron_sword, n: 1, dmg: 20 };
  p.inv[20] = bundle([B.stick, 5], [B.feather, 3]); p.inv[21] = bundle([B.wheat_seeds, 60]);
  const chest = new Array(27).fill(null); chest[0] = { id: B.dirt, n: 64 }; chest[4] = { id: B.gold_ingot, n: 8 };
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
    assert.equal(n + L.dropped + L.used - L.made, initial, `step ${step} (${what}): ${n} + dropped ${L.dropped} + used ${L.used} - made ${L.made} != ${initial}`);
    assert.equal(game.dropped, L.dropped, `step ${step}: every drop goes through the ledger`);
    for (const a of arrs) for (const s of [...a, ...(a === p.inv ? [ui.cursor] : [])]) {
      if (!s) continue;
      assert.ok(!seen.has(s), `step ${step} (${what}): one stack object in two places`); seen.add(s);
      assert.ok(s.n > 0 && s.n <= (ITEMS[s.id].maxStack || 64), `step ${step} (${what}): bad count ${s.n} of ${ITEMS[s.id].name}`);
      if (s.items) assert.ok(ui.bundleCount(s) <= 64);
    }
  };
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
  assert.equal(ui.itemLoss, undefined, 'the watchdog never had to restore anything');
  assert.equal(reported, 0);
  assert.ok(kinds.down > 3000 && kinds.out > 20 && kinds.reopen > 50, JSON.stringify(kinds));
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
  assert.ok(!/class="dim mat"/.test(ui.tooltip.innerHTML), 'nothing known before trying');
  p.tried.hit = new Set([B.iron_sword]); ui.showTip(sword, new El('div'));
  assert.match(ui.tooltip.innerHTML, /class="dim mat">Iron Ingot/);
  ui.giveBack(sword);
});

test('options: Brightness slider (named steps) and colour-blind aids', async () => {
  const { colorShape, durColor } = await import('../src/ui.js');
  const { ui, game } = makeGame(); Object.assign(game, { playing: true, applySettings() {}, saveSettings() {}, lock() {} });
  ui.settings(() => {});
  const labels = []; ui.screen.el.walk(e => { if (e._text) labels.push(e._text); if (e.tagName === 'BUTTON') labels.push(e.textContent || e.innerHTML); });
  assert.ok(labels.some(t => /^Brightness: Dim$/.test(t)), 'default 0.3 reads Dim'); assert.equal(game.settings.brightness, 0.3);
  assert.ok(labels.some(t => /Colour Aids: OFF/.test(t))); assert.ok(labels.some(t => /Palette: Classic/.test(t)));
  game.playing = false; ui.close();
  // every dye colour has its own shape; light_ colours are not mistaken for their darker kin
  const names = ['white', 'orange', 'magenta', 'light_blue', 'yellow', 'lime', 'pink', 'gray', 'light_gray', 'cyan', 'purple', 'blue', 'brown', 'green', 'red', 'black'];
  const shapes = names.map(n => colorShape(n + '_wool'));
  assert.equal(new Set(shapes).size, 16); assert.ok(shapes.every(Boolean)); assert.equal(colorShape('dirt'), null);
  assert.notEqual(colorShape('light_blue_dye'), colorShape('blue_dye'));
  assert.match(durColor(1, 'deut'), /^hsl\(210/); assert.match(durColor(0, 'off'), /^hsl\(0,/);
  game.settings.cbAids = true; ui.showTip({ id: B.white_wool, n: 1 }, new El('div'));
  assert.match(ui.tooltip.innerHTML, /<b>○ /);
});

test('title: a new world can be begun hardcore with the skull; existing worlds show no skull', async () => {
  const { RULES } = await import('../src/rules.js'); const { SYSTEMS } = await import('../src/registry.js');
  const { ui } = makeGame(); let started = null;
  ui.title([], (w) => { started = w; });
  const skull = []; ui.screen.el.walk(e => { if (e._cls.has('title-hardcore')) skull.push(e); });
  assert.equal(skull.length, 1);
  skull[0].onclick({ stopPropagation() {} });
  ui.screen.el.children[0].onclick();
  assert.equal(started.hardcore, true); assert.equal(RULES.newHardcore, true);
  SYSTEMS.find(s => s.name === 'wp7.rules').load(undefined);
  assert.equal(RULES.hardcore, true); assert.equal(RULES.difficulty, 'hard'); assert.equal(RULES.newHardcore, false);
  RULES.load(undefined); ui.close();
  const t = makeGame(); t.ui.title([{ name: 'Old' }], () => {});
  const none = []; t.ui.screen.el.walk(e => { if (e._cls.has('title-hardcore')) none.push(e); }); assert.equal(none.length, 0);
});
