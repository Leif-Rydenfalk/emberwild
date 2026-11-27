// Touch controls for phones and tablets, pixel style, no words: a floating joystick on the left
// (rim = sprint), drag anywhere else to look, tap = use/place, hold = mine/attack (crosshair aim by
// default, or the block under the finger), buttons for jump (double-tap: fly in creative), sneak,
// inventory, drop, offhand swap, chat and pause, tap-to-select hotbar, and touch for every slot screen
// (tap = left click, long-press = right click, double-tap = shift click).
// All input is acted on at pointerdown / pointerup directly: there is no 300 ms click delay.
import { ITEMS } from './blocks.js';
import { joystick, lookDelta, clampPitch, Gesture, DoubleTap, GESTURE } from './touchmath.js';

// 9x9 pixel glyphs ('#' = light, 'o' = shade)
const G = {
  jump: ['....#....', '...###...', '..#####..', '.###.###.', '###...###', '....#....', '....#....', '....#....', '.........'],
  sneak: ['.........', '###...###', '.###.###.', '..#####..', '...###...', '....#....', '.........', '#########', '.........'],
  sneakOn: ['ooooooooo', '###ooo###', 'o###o###o', 'oo#####oo', 'ooo###ooo', 'oooo#oooo', 'ooooooooo', '#########', 'ooooooooo'],
  inv: ['.........', '.........', '.........', '##.##.##.', '##.##.##.', '.........', '.........', '.........', '.........'],
  drop: ['....#....', '....#....', '....#....', '.#..#..#.', '..#.#.#..', '...###...', '....#....', '.........', '#########'],
  swap: ['..#......', '.##......', '#######..', '.##...#..', '..#...#..', '..#...#..', '..#######', '......##.', '......#..'],
  chat: ['#######..', '#.....#..', '#.#.#.#..', '#.....#..', '###.###..', '..##.....', '..#......', '.........', '.........'],
  pause: ['.........', '.##...##.', '.##...##.', '.##...##.', '.##...##.', '.##...##.', '.##...##.', '.##...##.', '.........'],
  full: ['###...###', '#.......#', '#.......#', '.........', '.........', '.........', '#.......#', '#.......#', '###...###'],
  close: ['#.......#', '.#.....#.', '..#...#..', '...#.#...', '....#....', '...#.#...', '..#...#..', '.#.....#.', '#.......#'],
  aim: ['....#....', '....#....', '.........', '.........', '##.....##', '.........', '.........', '....#....', '....#....'],
  finger: ['...#.....', '...#.....', '...#.##..', '...######', '#..######', '.#.######', '..#######', '...#####.', '....###..'],
  down: ['.........', '....#....', '....#....', '....#....', '#########', '.#######.', '..#####..', '...###...', '....#....'],
};
function glyph(rows, col = '#f2e6c8', shade = '#5a5068') {
  const c = document.createElement('canvas'); c.width = rows[0].length; c.height = rows.length;
  const g = c.getContext('2d');
  rows.forEach((r, y) => [...r].forEach((ch, x) => { if (ch === '#' || ch === 'o') { g.fillStyle = ch === '#' ? col : shade; g.fillRect(x, y, 1, 1); } }));
  return c.toDataURL();
}
// stepped pixel ring for the joystick base (16x16, scaled up with image-rendering: pixelated)
function ring(n = 16) {
  const c = document.createElement('canvas'); c.width = c.height = n; const g = c.getContext('2d');
  const r = n / 2 - 0.5, m = (n - 1) / 2;
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const d = Math.hypot(x - m, y - m);
    if (d <= r && d > r - 1.6) { g.fillStyle = '#000a'; g.fillRect(x, y, 1, 1); }
    else if (d <= r - 1.6) { g.fillStyle = '#ffffff14'; g.fillRect(x, y, 1, 1); }
    if (d <= r - 1.6 && d > r - 2.6) { g.fillStyle = '#f2e6c855'; g.fillRect(x, y, 1, 1); }
  }
  return c.toDataURL();
}

const HOLD_USE = (d) => !!(d && (d.food || d.name === 'bow' || /potion|bottle|milk|shield|crossbow|trident/.test(d.name)));

export class TouchControls {
  constructor(game) {
    this.game = game;
    this.on = true;
    this.stick = null;          // { id, cx, cy, r, out }
    this.look = null;           // { id, g: Gesture, x, y, sx, sy, act }
    this.jump = false; this.sneakOn = false; this.descend = false;
    this.aimAt = null;          // screen point for finger targeting
    this.jumpTap = new DoubleTap(GESTURE.doubleMs);
    this.slotG = new Map();     // pointerId -> slot press state
    this.lastSlot = null;
    this.build();
    this.bind();
    requestAnimationFrame(() => this.loop());
  }
  get settings() { return this.game.settings; }
  // the world takes touch input when a world is running and no screen/chat is open
  get active() { const g = this.game; return this.on && g.playing && !g.ui.open && !g.ui.chatOpen && !g.player?.dead; }

  // ---------- DOM ----------
  build() {
    const el = (cls, parent, img) => { const d = document.createElement('div'); d.className = cls; if (img) { const i = new Image(); i.src = img; i.draggable = false; d.appendChild(i); } parent.appendChild(d); return d; };
    const root = this.root = document.createElement('div'); root.id = 'touch';
    document.body.insertBefore(root, document.getElementById('ui'));   // under #ui: HUD/hotbar stay on top
    this.base = el('t-stick', root); this.base.style.backgroundImage = `url(${ring()})`;
    this.knob = el('t-knob', this.base);
    const btn = (name, g, cls = '') => { const b = el('t-btn t-' + name + ' ' + cls, root, glyph(g)); b.dataset.b = name; return b; };
    this.btn = {
      jump: btn('jump', G.jump, 'big'), sneak: btn('sneak', G.sneak), inv: btn('inv', G.inv), drop: btn('drop', G.drop),
      swap: btn('swap', G.swap), chat: btn('chat', G.chat, 'top'), pause: btn('pause', G.pause, 'top'), aim: btn('aim', G.aim, 'top'),
      full: btn('full', G.full, 'top'),
    };
    this.imgs = { sneak: glyph(G.sneak), sneakOn: glyph(G.sneakOn, '#ffd27a', '#7a5a20'), aim: glyph(G.aim), finger: glyph(G.finger), jump: glyph(G.jump), down: glyph(G.down) };
    // above #ui: close a screen / the chat (screens have no other touch way out)
    this.topLayer = document.createElement('div'); this.topLayer.id = 'touch-top'; document.body.appendChild(this.topLayer);
    this.closeBtn = el('t-btn t-close', this.topLayer, glyph(G.close)); this.closeBtn.dataset.b = 'close';
    this.syncAim();
  }
  syncAim() { this.btn.aim.firstChild.src = this.settings.taim ? this.imgs.finger : this.imgs.aim; }

  bind() {
    const r = this.root, opt = { passive: false };
    r.addEventListener('pointerdown', e => this.down(e), opt);
    addEventListener('pointermove', e => this.move(e), opt);
    addEventListener('pointerup', e => this.up(e), opt);
    addEventListener('pointercancel', e => this.up(e, true), opt);
    r.addEventListener('contextmenu', e => e.preventDefault());
    this.topLayer.addEventListener('pointerdown', e => { if (e.target.closest('[data-b=close]')) { e.preventDefault(); this.press('close'); } });
    // hotbar: select on touch-down
    const hb = this.game.ui.hotbar;
    hb.addEventListener('pointerdown', e => {
      const s = e.target.closest('.slot'); if (!s || e.pointerType === 'mouse') return;
      e.preventDefault(); e.stopPropagation();
      const i = [...hb.children].indexOf(s); if (i < 0) return;
      this.game.player.sel = i; this.game.ui.refresh(); this.game.audio.play('click');
    }, opt);
    // slot screens: tap / long-press / double-tap mapped onto the existing mouse handlers
    const ui = this.game.ui.root;
    ui.addEventListener('pointerdown', e => this.slotDown(e), { capture: true, passive: false });
    addEventListener('pointerup', e => this.slotUp(e), { capture: true });
    addEventListener('pointercancel', e => this.slotCancel(e), { capture: true });
    // iOS: no pinch zoom, double-tap zoom, rubber-band scroll, text selection or callout in the game view; every
    // lost touch end (Safari sometimes drops pointerup/cancel) is caught by the native touch events and lifecycle
    for (const t of ['gesturestart', 'gesturechange', 'gestureend']) document.addEventListener(t, e => e.preventDefault(), opt);
    document.addEventListener('dblclick', e => e.preventDefault(), opt);
    document.addEventListener('touchmove', e => { if (!e.target?.closest?.('.panel, .recipe-book, .rbook, .adv-tree, .chat .log, input')) e.preventDefault(); }, opt);
    document.addEventListener('selectstart', e => { if (!e.target?.closest?.('input')) e.preventDefault(); }, opt);
    const sweep = (e) => this.sweep(e?.touches);
    document.addEventListener('touchend', sweep, { capture: true }); document.addEventListener('touchcancel', sweep, { capture: true });
    document.addEventListener('visibilitychange', () => this.reset(true));
    addEventListener('orientationchange', () => this.reset(true)); addEventListener('blur', () => this.reset(true)); addEventListener('pagehide', () => this.reset(true));
    // the keyboard's "done" closes chat on phones (Enter still sends)
    this.game.ui.chatIn.addEventListener('blur', () => setTimeout(() => { if (this.game.ui.chatOpen) this.game.ui.closeChat(); }, 120));
  }

  // ---------- world area ----------
  down(e) {
    if (e.pointerType === 'mouse') return;     // a mouse on a touch laptop keeps the mouse path
    e.preventDefault();
    this.game.audio.start();
    const b = e.target.closest('[data-b]');
    if (b) {
      this.held ||= new Map(); this.lastPress ||= {};
      const name = b.dataset.b, t = e.timeStamp || performance.now();
      if ([...this.held.values()].includes(b) || t - (this.lastPress[name] ?? -1e9) < 80) return;   // one action per tap: no ghost or double fire
      this.lastPress[name] = t; this.press(name, e); b.classList.add('down'); this.held.set(e.pointerId, b); return;
    }
    if (!this.active) return;
    const W = innerWidth, H = innerHeight, x = e.clientX, y = e.clientY;
    const portrait = H > W;
    // left part of the screen (lower 75%) = joystick; everything else = look / act
    if (!this.stick && x < W * (portrait ? 0.5 : 0.4) && y > H * 0.25) {
      const r = Math.max(44, Math.min(78, Math.min(W, H) * 0.14));
      this.stick = { id: e.pointerId, cx: x, cy: y, r, out: joystick(0, 0, r) };
      Object.assign(this.base.style, { left: x - r + 'px', top: y - r + 'px', width: 2 * r + 'px', height: 2 * r + 'px' });
      this.base.classList.add('live'); this.knob.style.transform = 'translate(-50%, -50%)';
      try { this.root?.setPointerCapture?.(e.pointerId); } catch { /* not capturable */ }   // the stick keeps its finger over buttons and the HUD
      return;
    }
    if (this.look) return;                       // one look finger at a time
    try { this.root?.setPointerCapture?.(e.pointerId); } catch { /* not capturable */ }
    this.look = { id: e.pointerId, g: new Gesture(), x, y, act: null };
    this.look.g.down(x, y, e.timeStamp);
    if (this.settings.taim) this.aimAt = [x, y];
    this.holdTimer = setTimeout(() => this.pollHold(), GESTURE.holdMs + 5);
    this.showHoldRing(x, y);   // the clear timer: a ring fills under the finger until a hold starts mining
  }
  move(e) {
    if (e.pointerType === 'mouse') return;
    if (this.game.ui.open && this.game.ui.cursor) this.moveCursor(e.clientX, e.clientY);   // the carried stack follows the finger
    const s = this.stick;
    if (s && e.pointerId === s.id) {
      e.preventDefault();
      s.out = joystick(e.clientX - s.cx, e.clientY - s.cy, s.r);
      this.knob.style.transform = `translate(calc(-50% + ${s.out.kx}px), calc(-50% + ${s.out.ky}px))`;
      this.base.classList.toggle('sprint', s.out.sprint);
      return;
    }
    const l = this.look;
    if (l && e.pointerId === l.id) {
      e.preventDefault();
      // coalesced events: every intermediate point counts (smooth look on 120 Hz touch panels)
      const evs = e.getCoalescedEvents?.() || [e];
      for (const ce of evs.length ? evs : [e]) for (const ev of l.g.move(ce.clientX, ce.clientY, ce.timeStamp || e.timeStamp)) { if (ev.type === 'drag') this.hideHoldRing(); this.gesture(ev); }
    }
  }
  up(e, cancel) {
    if (e.pointerType === 'mouse') return;
    const hb = this.held?.get(e.pointerId);
    if (hb) { hb.classList.remove('down'); this.held.delete(e.pointerId); this.release(hb.dataset.b); return; }
    const s = this.stick;
    if (s && e.pointerId === s.id) { this.stick = null; this.base.classList.remove('live', 'sprint'); this.knob.style.transform = 'translate(-50%, -50%)'; return; }   // back to the centre
    const l = this.look;
    if (l && e.pointerId === l.id) {
      clearTimeout(this.holdTimer); this.hideHoldRing();
      for (const ev of cancel ? l.g.cancel() : l.g.up(e.clientX, e.clientY, e.timeStamp)) this.gesture(ev);
      this.look = null;
      if (!this.game.mouse.left && !this.game.mouse.right) this.aimAt = null;
    }
  }
  // event.timeStamp and performance.now() share the time origin, so the gesture clock is performance.now()
  pollHold() { const l = this.look; if (l && !l.act) for (const ev of l.g.poll(performance.now())) this.gesture(ev); }

  gesture(ev) {
    const g = this.game, p = g.player;
    if (ev.type === 'drag') {
      if (!this.active) return;
      const d = lookDelta(ev.dx, ev.dy, this.settings.tsens ?? 1);
      p.yaw += d.yaw; p.pitch = clampPitch(p.pitch + d.pitch * (this.settings.tinvert ? -1 : 1));
      if (this.settings.taim && this.aimAt) this.aimAt = [ev.x, ev.y];
      return;
    }
    if (!this.active) return;
    const s = p.held(), d = s && ITEMS[s.id];
    if (ev.type === 'hold') {
      this.hideHoldRing(); navigator.vibrate?.(8);
      if (HOLD_USE(d)) { g.mouse.right = true; g.use(true); this.look.act = 'use'; }
      else { g.mouse.left = true; g.attackOrMine(true); this.look.act = 'mine'; }
      return;
    }
    if (ev.type === 'release') { this.endHold(); return; }
    if (ev.type === 'tap' || ev.type === 'double') {
      if (this.settings.taim) this.aimAt = [ev.x, ev.y];
      const { ent } = g.target();
      const talk = ent && (d?.onUseEntity || ent.def.onInteract || (d?.name === 'wheat' && ent.def.ai === 'passive'));
      if (ent && !talk) { g.attackOrMine(true); g.mining = null; }
      else { g.mouse.right = true; g.use(true); g.mouse.right = false; g.eating = 0; g.useHeld = false; if (g.bowPull > 0) g.releaseBow(); }
      this.aimAt = null;
    }
  }
  endHold() {
    const g = this.game;
    if (g.mouse.left) { g.mouse.left = false; g.mining = null; }
    if (g.mouse.right) { g.mouse.right = false; if (g.bowPull > 0) g.releaseBow(); g.eating = 0; g.useHeld = false; }
    this.aimAt = null;
  }

  // finger targeting: main.js target() asks for the ray under the finger
  aimDir() {
    if (!this.aimAt || !this.settings.taim) return null;
    const T = this.game.THREE, cam = this.game.camera;
    const v = (this._v ||= new T.Vector3()).set(this.aimAt[0] / innerWidth * 2 - 1, -(this.aimAt[1] / innerHeight) * 2 + 1, 0.5);
    return v.unproject(cam).sub(cam.position).normalize().clone();
  }

  // ---------- buttons ----------
  press(b, e) {
    const g = this.game, p = g.player, ui = g.ui;
    navigator.vibrate?.(5);
    switch (b) {
      case 'jump':
        if (p.mode === 'creative' && this.jumpTap.press(performance.now())) { p.flying = !p.flying; p.vel.y = 0; }
        this.jump = true; break;
      case 'sneak':
        if (p.flying) this.descend = true;     // flying: hold to sink
        else { this.sneakOn = !this.sneakOn; }
        break;
      case 'inv': if (!p.dead) { if (ui.open && !ui.screen.pause && !ui.screen.dark) ui.close(); else if (!ui.open) ui.inventory(); } break;
      case 'drop': if (this.active) { this.dropT = setTimeout(() => { this.dropT = 0; g.dropHeld(true); }, 420); } break;
      case 'swap': if (this.active) { [p.inv[p.sel], p.offhand[0]] = [p.offhand[0], p.inv[p.sel]]; ui.refresh(); g.audio.play('click'); } break;
      case 'chat': if (this.active) { ui.openChat(); ui.chatIn.focus(); } break;   // focus inside the gesture: iOS only raises the keyboard then
      case 'pause': if (g.playing && !ui.open) ui.pause(); break;
      case 'aim': this.settings.taim = !this.settings.taim; g.saveSettings(); this.syncAim(); break;
      case 'full': this.game.mobileFullscreen?.(); break;
      case 'close':
        if (ui.chatOpen) ui.closeChat();
        else if (ui.open && !ui.screen.death && !ui.screen.titleScreen) ui.close();
        break;
    }
  }
  release(b) {
    if (b === 'jump') this.jump = false;
    if (b === 'sneak') this.descend = false;
    if (b === 'drop' && this.dropT) { clearTimeout(this.dropT); this.dropT = 0; this.game.dropHeld(false); }   // tap = one, hold = stack
  }

  // merged into Game.input(): keyboard OR touch
  merge(o, on) {
    if (!on || !this.on) return o;
    const j = this.stick?.out;
    if (j && (j.forward || j.strafe)) { o.forward = Math.max(-1, Math.min(1, o.forward + j.forward)); o.strafe = Math.max(-1, Math.min(1, o.strafe + j.strafe)); }
    if (j?.sprint) o.sprint = true;
    if (this.jump) o.jump = true;
    if (this.game.player.flying ? this.descend : this.sneakOn) o.sneak = true;
    return o;
  }

  // ---------- slot screens ----------
  slotDown(e) {
    if (e.pointerType === 'mouse') return;
    const ui = this.game.ui;
    this.game.audio.start();
    if (!ui.open) return;
    const el = e.target.closest('.slot');
    ui.tooltip.style.display = 'none';
    if (!el || typeof el.onmousedown !== 'function') return;
    e.preventDefault(); e.stopPropagation();   // no emulated mouse events, no scroll from a slot
    this.moveCursor(e.clientX, e.clientY);
    const st = { el, x: e.clientX, y: e.clientY, t: e.timeStamp, long: false };
    st.timer = setTimeout(() => { st.long = true; navigator.vibrate?.(10); this.fire(el, 2); }, 380);
    this.slotG.set(e.pointerId, st);
  }
  slotUp(e) {
    const st = this.slotG.get(e.pointerId); if (!st) return;
    this.slotG.delete(e.pointerId); clearTimeout(st.timer);
    if (st.long) return;
    const ui = this.game.ui, now = e.timeStamp, ls = this.lastSlot;
    if (ls && ls.el === st.el && now - ls.t < GESTURE.doubleMs && ls.pickedUp) {
      // double-tap = shift-click: the first tap picked the stack up, so put it back, then quick-move it
      this.fire(st.el, 0); this.fire(st.el, 0, true); this.lastSlot = null; return;
    }
    const before = ui.cursor;
    this.fire(st.el, 0);
    this.lastSlot = { el: st.el, t: now, pickedUp: !before && !!ui.cursor };
    if (!ui.cursor) st.el.onmouseenter?.();   // empty hand: show what the slot holds
  }
  slotCancel(e) { const st = this.slotG.get(e.pointerId); if (st) { clearTimeout(st.timer); this.slotG.delete(e.pointerId); } }
  fire(el, button, shiftKey = false) {
    try { el.onmousedown({ button, shiftKey, ctrlKey: false, preventDefault() {}, stopPropagation() {}, clientX: 0, clientY: 0, target: el }); } catch (err) { console.error(err); }
  }
  moveCursor(x, y) { const c = this.game.ui.cursorEl; c.style.left = x - 18 + 'px'; c.style.top = y - 52 + 'px'; }

  // ---------- per frame: visibility and button states ----------
  loop() {
    requestAnimationFrame(() => this.loop());
    const g = this.game, ui = g.ui, act = this.active;
    const show = this.on && g.playing && !ui.open && !ui.chatOpen;
    if (show !== this._show) { this._show = show; this.root.classList.toggle('hide', !show); this.reset(); }   // a screen opened or closed: nothing stays held
    const close = this.on && (ui.chatOpen || (ui.open && !ui.screen?.death && !ui.screen?.titleScreen));
    if (close !== this._close) { this._close = close; this.closeBtn.classList.toggle('show', close); }
    const p = g.player; if (!p) return;
    const sk = p.flying ? 'down' : this.sneakOn ? 'sneakOn' : 'sneak';
    if (sk !== this._sk) { this._sk = sk; this.btn.sneak.firstChild.src = this.imgs[sk]; }
    if (act) this.pollHold();
  }
  // everything a finger holds lets go (a screen opened or closed, the page hid, the phone turned, touches got lost)
  reset(all = false) {
    if (this.stick) { this.stick = null; this.base.classList.remove('live', 'sprint'); this.knob.style.transform = 'translate(-50%, -50%)'; }
    if (this.look) { this.look = null; clearTimeout(this.holdTimer); }
    this.hideHoldRing();
    for (const b of this.held?.values() || []) b.classList.remove('down');
    this.held?.clear();
    if (this.dropT) { clearTimeout(this.dropT); this.dropT = 0; }
    this.jump = false; this.descend = false; this.endHold();
    if (all) { for (const st of this.slotG?.values() || []) clearTimeout(st.timer); this.slotG?.clear(); }
  }
  // native touch end/cancel: any pointer we track that is no longer on the glass was lost by Safari; let it go
  // only when no finger at all is left: another thumb lifting must never touch the stick or a pending tap
  sweep(touches) {
    if (!touches || touches.length !== 0) return;
    if (this.stick || this.look || this.held?.size) setTimeout(() => { if (this.stick || this.look || this.held?.size) this.reset(); }, 0);   // after any late pointerup
  }
  showHoldRing(x, y) {
    if (typeof document === 'undefined' || !document.createElement) return;
    let r = this.ring; if (!r) { r = this.ring = document.createElement('div'); r.className = 't-holdring'; this.root?.appendChild(r); }
    r.style.left = x + 'px'; r.style.top = y + 'px'; r.style.setProperty?.('--hold', GESTURE.holdMs + 'ms');
    r.classList.remove('go'); void r.offsetWidth; r.classList.add('go');
  }
  hideHoldRing() { this.ring?.classList.remove('go'); }
}
