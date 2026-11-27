// In-game editor (creative, or operator on a multiplayer server). B toggles it; G opens its palette.
//   select  LMB / RMB set the two corners; aim at a face of the box and drag with LMB to push or pull it
//   brush   LMB paints the brush (held block), RMB its opposite (erase, lower); [ ] radius, Shift+[ ] height, C shape
//   paste   the clipboard as a ghost on the block you aim at; LMB pastes, RMB back to select; R rotate, M / Shift+M mirror
//   line    LMB sets the start, RMB clones the clipboard (or the selection) along the line to the block you aim at
//   F fill, H hollow, K walls, U replace (offhand block, else the block you aim at -> held), Del clear,
//   Ctrl+C copy, Ctrl+X cut, Ctrl+V paste tool, Ctrl+Z undo, Ctrl+Y / Ctrl+Shift+Z redo, N next tool
// Every change goes through one bounded history. In multiplayer edits go to the server (operators only), which
// applies and broadcasts them. Pure operations: src/editor/ops.js; files and the library: formats.js, library.js.
import * as Ops from './ops.js';
import { BLOCKS, ITEMS, BY_NAME } from '../blocks.js';
import { raycast } from '../physics.js';
import { openLibrary, saveToLibrary, clipFromBuilder } from './library.js';
import { cheatsOn } from '../cheats.js';

const TOOLS = ['select', 'brush', 'paste', 'line'];
const TOOL_GLYPH = { select: '⬚', brush: '✎', paste: '⎘', line: '⇶' };
const BRUSHES = ['sphere', 'cylinder', 'noise', 'smooth', 'raise', 'paint'];
const BRUSH_GLYPH = { sphere: '●', cylinder: '▮', noise: '✺', smooth: '≈', raise: '▲', paint: '▒' };
const REACH = 160, GHOST_MAX = 24000;

export class Editor {
  constructor(game) {
    this.g = game; this.on = false; this.tool = 'select';
    this.sel = null;          // { x0, y0, z0, x1, y1, z1 }
    this.cornerA = null; this.clip = null; this.lineStart = null;
    this.brush = { shape: 'sphere', r: 3, h: 5 };
    this.history = new Ops.History({ limit: 64 });
    this.drag = null; this.held = null; this.heldT = 0; this.hover = null;
    this.target = { get: (x, y, z) => game.world.get(x, y, z), getRaw: (x, y, z) => (game.world.getRaw ? game.world.getRaw(x, y, z) : game.world.get(x, y, z)), setMany: (list) => this.write(list) };
  }
  allowed() { const g = this.g; return g.player?.mode === 'creative' && cheatsOn(g); }   // creative + Allow Cheats (operators in MP)
  get active() { return this.on && this.g.playing && this.allowed(); }
  toggle(v = !this.on) {
    if (v && !this.allowed()) { this.g.ui.toast(!cheatsOn(this.g) ? '⬚ ✕ ⚑' : '⬚ ✕ creative', 'err'); return; }
    this.on = v; this.drag = this.held = null;
    this.ensureScene(); this.hud(); this.g.audio?.play?.('click');
  }
  // ---------- writing (local or through the server) ----------
  write(list) {
    const g = this.g, net = g.net;
    if (!list.length) return;
    if (net) {
      for (let i = 0; i < list.length; i += 16384) { const flat = []; for (const [x, y, z, b] of list.slice(i, i + 16384)) flat.push(x, y, z, b); net.send({ t: 'wedit', dim: g.world.dim, list: flat }); }
      net.asRemote(() => g.world.setMany(list));
    } else g.world.setMany(list);
  }
  apply(list, label) {
    try {
      const n = this.history.apply(this.target, list, label);
      this.flash(n ? `${glyphOf(label)} ${n}` : `${glyphOf(label)} 0`);
      return n;
    } catch (e) { this.g.ui.toast(e.message, 'err'); return 0; }
  }
  undo() { const e = this.history.undo(this.target); this.flash(e ? '↶ ' + e.n : '↶ ·'); }
  redo() { const e = this.history.redo(this.target); this.flash(e ? '↷ ' + e.n : '↷ ·'); }
  heldBlock() { const s = this.g.player.held(); const d = s && ITEMS[s.id]; return d?.isBlock ? s.id : d?.places ?? 0; }
  offBlock() { const s = this.g.player.offhand?.[0]; const d = s && ITEMS[s.id]; return d?.isBlock ? s.id : null; }
  need() { if (!this.sel) { this.flash('⬚ ?'); return false; } return true; }
  fill() { if (this.need()) this.apply(Ops.fill(this.target, this.sel, this.heldBlock()), 'fill'); }
  hollow() { if (this.need()) this.apply(Ops.hollow(this.target, this.sel, this.heldBlock()), 'hollow'); }
  walls() { if (this.need()) this.apply(Ops.walls(this.target, this.sel, this.heldBlock()), 'walls'); }
  outline() { if (this.need()) this.apply(Ops.outline(this.target, this.sel, this.heldBlock()), 'outline'); }
  clear() { if (this.need()) this.apply(Ops.clear(this.target, this.sel), 'clear'); }
  replace() {
    if (!this.need()) return;
    const from = this.offBlock() ?? (this.aim()?.rawId ?? null);
    if (from == null) return this.flash('⇄ ?');
    this.apply(Ops.replace(this.target, this.sel, from, this.heldBlock()), 'replace');
  }
  copy(cut = false) {
    if (!this.need()) return;
    const p = this.g.player.pos, o = [Math.floor(p.x), Math.floor(p.y), Math.floor(p.z)];
    try { this.clip = Ops.copy(this.target, this.sel, o); } catch (e) { return this.g.ui.toast(e.message, 'err'); }
    this.clip.be = this.copyBE(this.sel);
    if (cut) this.apply(Ops.clear(this.target, this.sel), 'cut'); else this.flash('⧉ ' + this.clip.w + '×' + this.clip.h + '×' + this.clip.d);
    this.ghostKey = null;
  }
  copyBE(b) {
    const g = this.g, out = [];
    if (!g.blockEntities || g.net) return out;
    for (const [k, v] of g.blockEntities) {
      const m = /^(-?\d+):(-?\d+),(-?\d+),(-?\d+)$/.exec(k); if (!m || +m[1] !== g.world.dim) continue;
      const x = +m[2], y = +m[3], z = +m[4];
      if (x >= b.x0 && x <= b.x1 && y >= b.y0 && y <= b.y1 && z >= b.z0 && z <= b.z1) out.push([x - b.x0, y - b.y0, z - b.z0, JSON.parse(JSON.stringify(v))]);
    }
    return out;
  }
  pasteAt(p) {
    const c = this.clip; if (!c) return this.flash('⎘ ?');
    const n = this.apply(Ops.pasteList(c, p[0], p[1], p[2]), 'paste');
    if (n && c.be?.length && !this.g.net && c.rot === undefined) for (const [dx, dy, dz, v] of c.be) this.g.blockEntities.set(this.g.beKey(p[0] - c.ox + dx, p[1] - c.oy + dy, p[2] - c.oz + dz), JSON.parse(JSON.stringify(v)));
  }
  rotate(t = 1) { if (!this.clip) return this.flash('↻ ?'); const be = this.clip.be; this.clip = Ops.rotate(this.clip, t); this.clip.rot = 1; this.clip.be = be; this.ghostKey = null; this.flash('↻'); }
  mirror(axis) { if (!this.clip) return this.flash('⇋ ?'); this.clip = Ops.mirror(this.clip, axis); this.clip.rot = 1; this.ghostKey = null; this.flash(axis === 'x' ? '⇋' : '⇵'); }
  setClip(c) { this.clip = c; this.ghostKey = null; this.tool = 'paste'; this.hud(); }
  // ---------- targeting ----------
  dir() { const T = this.g.THREE; return new T.Vector3(0, 0, -1).applyQuaternion(this.g.camera.quaternion); }
  aim() { const g = this.g; return raycast(g.world, g.camera.position, this.dir(), REACH, (d) => !d.liquid); }
  // the face of the selection box the crosshair points at (from outside or from inside): { axis, sign, t }
  faceAim() {
    const b = this.sel; if (!b) return null;
    const o = this.g.camera.position, d = this.dir(), O = [o.x, o.y, o.z], D = [d.x, d.y, d.z];
    const lo = [b.x0, b.y0, b.z0], hi = [b.x1 + 1, b.y1 + 1, b.z1 + 1];
    let tmin = -Infinity, tmax = Infinity, ain = -1, sin = 0, aout = -1, sout = 0;
    for (let a = 0; a < 3; a++) {
      if (Math.abs(D[a]) < 1e-9) { if (O[a] < lo[a] || O[a] > hi[a]) return null; continue; }
      let t1 = (lo[a] - O[a]) / D[a], t2 = (hi[a] - O[a]) / D[a], s1 = -1, s2 = 1;
      if (t1 > t2) { [t1, t2] = [t2, t1]; [s1, s2] = [s2, s1]; }
      if (t1 > tmin) { tmin = t1; ain = a; sin = s1; }
      if (t2 < tmax) { tmax = t2; aout = a; sout = s2; }
    }
    if (tmin > tmax || tmax < 0) return null;
    return tmin > 0 ? { axis: ain, sign: sin, t: tmin } : { axis: aout, sign: sout, t: tmax };
  }
  // ---------- input ----------
  mouse(btn, down) {
    const g = this.g;
    if (!down) { if (btn === 0) this.drag = null; this.held = null; return; }
    this.held = btn; this.heldT = 0;
    const hit = this.aim(), place = hit ? [hit.x + hit.n[0], hit.y + hit.n[1], hit.z + hit.n[2]] : null;
    if (this.tool === 'select') {
      if (btn === 0) { const f = this.faceAim(); if (f && (!hit || f.t <= hit.t + 0.01)) { const s = this.sel, v = f.sign > 0 ? [s.x1, s.y1, s.z1][f.axis] + 1 : [s.x0, s.y0, s.z0][f.axis]; this.drag = { ...f, base: v, p0: this.rayPoint(f.t) }; return; } }
      if (!hit) return;
      const p = [hit.x, hit.y, hit.z];
      if (btn === 0) { this.cornerA = p; this.sel = Ops.box(p, this.cornerB || p); }
      else { this.cornerB = p; this.sel = Ops.box(this.cornerA || p, p); }
      g.audio?.play?.('click');
    } else if (this.tool === 'brush') this.stroke(btn);
    else if (this.tool === 'paste') { if (btn === 2) { this.tool = 'select'; this.hud(); return; } if (place) this.pasteAt(this.pasteSpot(hit)); }
    else if (this.tool === 'line') {
      if (!hit) return;
      if (btn === 0) { this.lineStart = place; this.flash('⇶ ·'); return; }
      const clip = this.clip || (this.sel && Ops.copy(this.target, this.sel, [this.sel.x0, this.sel.y0, this.sel.z0]));
      if (!clip || !this.lineStart) return this.flash('⇶ ?');
      this.apply(Ops.lineClone(clip, this.lineStart, place), 'line');
    }
    this.hud();
  }
  pasteSpot(hit) { return [hit.x + hit.n[0], hit.y + hit.n[1], hit.z + hit.n[2]]; }
  rayPoint(t) { const o = this.g.camera.position, d = this.dir(); return [o.x + d.x * t, o.y + d.y * t, o.z + d.z * t]; }
  stroke(btn) {
    const hit = this.aim(); if (!hit) return;
    const c = [hit.x, hit.y, hit.z], b = this.brush, id = btn === 2 ? 0 : this.heldBlock() || 1, T = this.target;
    let list;
    switch (b.shape) {
      case 'sphere': list = Ops.sphere(T, c, b.r, id); break;
      case 'cylinder': list = Ops.cylinder(T, [c[0], btn === 2 ? c[1] - b.h + 1 : c[1] + 1, c[2]], b.r, b.h, id); break;
      case 'noise': list = Ops.noise(T, c, b.r, id, (Math.random() * 1e6) | 0); break;
      case 'smooth': list = Ops.smooth(T, c, b.r); break;
      case 'raise': list = Ops.raise(T, c, b.r, btn === 2 ? -1 : 1); break;
      case 'paint': list = Ops.paint(T, c, b.r, btn === 2 ? (this.offBlock() ?? 0) : id); break;
    }
    if (list?.length) this.apply(list, b.shape);
  }
  key(e) {
    const k = e.code, c = e.ctrlKey || e.metaKey, s = e.shiftKey;
    const map = {
      KeyZ: c && (() => (s ? this.redo() : this.undo())), KeyY: c && (() => this.redo()),
      KeyC: c ? () => this.copy(false) : () => { if (this.tool === 'brush') { this.brush.shape = BRUSHES[(BRUSHES.indexOf(this.brush.shape) + 1) % BRUSHES.length]; } },
      KeyX: c && (() => this.copy(true)), KeyV: c && (() => { if (this.clip) { this.tool = 'paste'; } else this.flash('⎘ ?'); }),
      KeyF: !c && (() => this.fill()), KeyH: !c && (() => this.hollow()), KeyK: !c && (() => this.walls()), KeyU: !c && (() => this.replace()),
      Delete: () => this.clear(), Backspace: () => this.clear(),
      KeyR: !c && (() => this.rotate(s ? -1 : 1)), KeyM: !c && (() => this.mirror(s ? 'z' : 'x')),
      KeyN: !c && (() => { this.tool = TOOLS[(TOOLS.indexOf(this.tool) + (s ? 3 : 1)) % 4]; }),
      KeyG: !c && (() => openPalette(this)),
      BracketLeft: () => { if (s) this.brush.h = Math.max(1, this.brush.h - 1); else this.brush.r = Math.max(0, this.brush.r - 1); },
      BracketRight: () => { if (s) this.brush.h = Math.min(64, this.brush.h + 1); else this.brush.r = Math.min(32, this.brush.r + 1); },
      Enter: () => { if (this.tool === 'paste') { const h = this.aim(); if (h) this.pasteAt(this.pasteSpot(h)); } },
    };
    const f = map[k]; if (!f) return false;
    f(); this.hud(); return true;
  }
  // ---------- per frame: drag, ghost, outlines ----------
  frame() {
    const on = this.active, S = this.scene; if (!S) return;
    S.group.visible = on;
    if (!on) { if (this.hudEl) this.hudEl.style.display = 'none'; return; }
    // a held brush paints again every 4 ticks
    if (this.held != null && this.tool === 'brush' && this.g.ticks - (this.strokeT ?? -99) >= 4) { if (this.strokeT !== undefined || this.heldT++) this.stroke(this.held); this.strokeT = this.g.ticks; }
    if (this.held == null) this.strokeT = undefined;
    if (this.drag && this.sel) {
      // closest point on the face's axis line to the look ray: the face follows the crosshair
      const d = this.drag, o = this.g.camera.position, D = this.dir(), a = d.axis;
      const P0 = d.p0, e = [0, 0, 0]; e[a] = 1;
      const w = [o.x - P0[0], o.y - P0[1], o.z - P0[2]], De = [D.x, D.y, D.z][a], Dw = D.x * w[0] + D.y * w[1] + D.z * w[2];
      const den = 1 - De * De;
      if (den > 1e-4) {
        const u = (w[a] - De * Dw) / den, v = Math.round(d.base + u), s = this.sel, K = ['x', 'y', 'z'][a];
        if (d.sign > 0) s[K + '1'] = Math.max(s[K + '0'], v - 1); else s[K + '0'] = Math.min(s[K + '1'], v);
      }
    }
    this.hover = !this.drag && this.tool === 'select' ? this.faceAim() : this.drag;
    this.drawBox(S.box, this.sel, this.hover);
    const hit = this.tool === 'paste' || this.tool === 'brush' || this.tool === 'line' ? this.aim() : null;
    // ghost of the clipboard where it would land
    if (this.tool === 'paste' && this.clip && hit) {
      const p = this.pasteSpot(hit);
      this.buildGhost(); S.ghost.visible = true; S.ghost.position.set(p[0] - this.clip.ox, p[1] - this.clip.oy, p[2] - this.clip.oz);
      this.drawBox(S.clipBox, Ops.clipBox(this.clip, p[0], p[1], p[2]));
    } else { S.ghost.visible = false; S.clipBox.visible = false; }
    // brush shape at the aim point
    if (this.tool === 'brush' && hit) {
      const b = this.brush, cyl = b.shape === 'cylinder';
      S.brush.visible = true; S.brush.position.set(hit.x + 0.5, hit.y + 0.5 + (cyl ? b.h / 2 : 0), hit.z + 0.5);
      S.brush.scale.set(b.r * 2 + 1, cyl ? b.h : ['smooth', 'raise', 'paint'].includes(b.shape) ? 1 : b.r * 2 + 1, b.r * 2 + 1);
    } else S.brush.visible = false;
    if (this.tool === 'line' && this.lineStart && hit) {
      const a = this.lineStart, bpos = this.pasteSpot(hit), L = S.line.geometry.attributes.position;
      L.setXYZ(0, a[0] + 0.5, a[1] + 0.5, a[2] + 0.5); L.setXYZ(1, bpos[0] + 0.5, bpos[1] + 0.5, bpos[2] + 0.5); L.needsUpdate = true; S.line.visible = true;
    } else S.line.visible = false;
    if (this.g.ticks % 5 === 0) this.hud();
  }
  drawBox(m, b, face) {
    if (!b) { m.visible = false; return; }
    m.visible = true;
    m.position.set((b.x0 + b.x1 + 1) / 2, (b.y0 + b.y1 + 1) / 2, (b.z0 + b.z1 + 1) / 2);
    m.scale.set(b.x1 - b.x0 + 1.02, b.y1 - b.y0 + 1.02, b.z1 - b.z0 + 1.02);
    const H = m.userData.handles;
    if (H) for (let i = 0; i < 6; i++) { const a = i >> 1, s = i & 1 ? 1 : -1, h = H[i]; h.material = face && face.axis === a && face.sign === s ? this.scene.hot : this.scene.cold; }
  }
  buildGhost() {
    const c = this.clip, S = this.scene, T = this.g.THREE;
    const key = c.w + ',' + c.h + ',' + c.d + ':' + c.data.length + ':' + (c.data[0] | 0) + ':' + c.ox + c.oz;
    if (this.ghostKey === key && this.ghostClip === c) return;
    this.ghostKey = key; this.ghostClip = c;
    if (S.ghostMesh) { S.ghost.remove(S.ghostMesh); S.ghostMesh.dispose?.(); S.ghostMesh = null; }
    let n = 0; for (const v of c.data) if (v > 0) n++;
    const m = new T.InstancedMesh(S.cube, S.ghostMat, Math.min(n, GHOST_MAX)), M = new T.Matrix4(), col = new T.Color();
    let i = 0;
    for (let y = 0; y < c.h && i < GHOST_MAX; y++) for (let z = 0; z < c.d && i < GHOST_MAX; z++) for (let x = 0; x < c.w && i < GHOST_MAX; x++) {
      const v = c.data[x + c.w * (z + c.d * y)]; if (v <= 0) continue;
      M.makeTranslation(x + 0.5, y + 0.5, z + 0.5); m.setMatrixAt(i, M);
      const d = BLOCKS[v] || {}; col.setHSL(((d.tiles?.side ?? v) * 0.618) % 1, 0.45, d.liquid ? 0.4 : 0.6); m.setColorAt(i, col); i++;
    }
    m.count = i; m.instanceMatrix.needsUpdate = true; if (m.instanceColor) m.instanceColor.needsUpdate = true;
    S.ghost.add(S.ghostMesh = m);
  }
  ensureScene() {
    if (this.scene || !this.g.scene) return;
    const T = this.g.THREE, group = new T.Group(), cube = new T.BoxGeometry(1, 1, 1);
    const edges = new T.EdgesGeometry(cube);
    const box = new T.LineSegments(edges, new T.LineBasicMaterial({ color: 0xffb347, depthTest: false, transparent: true, opacity: 0.95 }));
    box.renderOrder = 10;
    const cold = new T.MeshBasicMaterial({ color: 0xffb347, transparent: true, opacity: 0.35, depthTest: false }), hot = new T.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.8, depthTest: false });
    const handles = [];
    for (let i = 0; i < 6; i++) { const a = i >> 1, s = i & 1 ? 1 : -1, h = new T.Mesh(cube, cold); h.scale.setScalar(0.06); h.position.setComponent(a, s * 0.5); h.renderOrder = 11; box.add(h); handles.push(h); }
    // handles keep their size: their scale is divided by the box's in onBeforeRender
    for (const h of handles) h.onBeforeRender = () => { h.scale.set(0.6 / box.scale.x, 0.6 / box.scale.y, 0.6 / box.scale.z); };
    box.userData.handles = handles;
    const clipBox = new T.LineSegments(edges, new T.LineBasicMaterial({ color: 0x7fe0ff, depthTest: false, transparent: true }));
    const ghost = new T.Group(), ghostMat = new T.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.32, depthWrite: false });
    const brush = new T.LineSegments(new T.EdgesGeometry(new T.CylinderGeometry(0.5, 0.5, 1, 16, 1)), new T.LineBasicMaterial({ color: 0x9fff7f, depthTest: false, transparent: true }));
    const lg = new T.BufferGeometry(); lg.setAttribute('position', new T.Float32BufferAttribute(new Float32Array(6), 3));
    const line = new T.Line(lg, new T.LineBasicMaterial({ color: 0x7fe0ff, depthTest: false }));
    for (const o of [box, clipBox, ghost, brush, line]) { o.visible = false; o.frustumCulled = false; group.add(o); }
    group.visible = false; this.g.scene.add(group);
    this.scene = { group, box, clipBox, ghost, ghostMat, brush, line, cube, cold, hot, ghostMesh: null };
  }
  // ---------- HUD: glyphs only ----------
  hud() {
    if (typeof document === 'undefined') return;
    let el = this.hudEl;
    if (!el) { el = this.hudEl = document.createElement('div'); el.className = 'ew-ed-hud'; document.body.appendChild(el); injectStyle(); }
    el.style.display = this.active ? 'flex' : 'none';
    if (!this.active) return;
    const s = this.sel, c = this.clip, b = this.brush;
    const parts = TOOLS.map(t => `<span class="t${t === this.tool ? ' on' : ''}">${TOOL_GLYPH[t]}</span>`);
    parts.push(`<span class="m">${s ? Ops.sizeOf(s).join('×') : '·'}</span>`);
    if (this.tool === 'brush') parts.push(`<span class="m">${BRUSH_GLYPH[b.shape]} ${b.r}${b.shape === 'cylinder' ? '·' + b.h : ''}</span>`);
    if (c) parts.push(`<span class="m">⧉ ${c.w}×${c.h}×${c.d}</span>`);
    parts.push(`<span class="m dim">↶${this.history.undoStack.length} ↷${this.history.redoStack.length}</span>`);
    if (this.flashT > performance.now()) parts.push(`<span class="m fl">${this.flashMsg}</span>`);
    const html = parts.join('');
    if (html !== this.hudHtml) { el.innerHTML = html; this.hudHtml = html; }
  }
  flash(m) { this.flashMsg = m; this.flashT = performance.now() + 1800; this.hud(); }
}
const glyphOf = (l) => ({ fill: '■', hollow: '▢', walls: '▥', outline: '⬚', clear: '⌫', replace: '⇄', cut: '✂', paste: '⎘', line: '⇶', sphere: '●', cylinder: '▮', noise: '✺', smooth: '≈', raise: '▲', paint: '▒' }[l] || '✎');

// the palette (G): every editor action as a glyph button, the brush, the structure library
export function openPalette(ed) {
  const g = ed.g, ui = g.ui, box = document.createElement('div'); box.className = 'panel menu wide ew-ed-pal';
  const row = (items) => { const r = document.createElement('div'); r.className = 'ew-row'; for (const [glyph, tip, f, on] of items) { const b = document.createElement('button'); b.className = 'btn small' + (on ? ' on' : ''); b.textContent = glyph; b.title = tip; b.onclick = () => { f(); draw(); }; r.appendChild(b); } box.appendChild(r); };
  const draw = () => {
    box.innerHTML = '';
    row(TOOLS.map(t => [TOOL_GLYPH[t], t, () => { ed.tool = t; }, ed.tool === t]));
    row([['■', 'fill (F)', () => ed.fill()], ['▢', 'hollow (H)', () => ed.hollow()], ['▥', 'walls (K)', () => ed.walls()], ['⬚', 'outline', () => ed.outline()], ['⇄', 'replace (U)', () => ed.replace()], ['⌫', 'clear (Del)', () => ed.clear()]]);
    row([['⧉', 'copy (Ctrl+C)', () => ed.copy()], ['✂', 'cut (Ctrl+X)', () => ed.copy(true)], ['↻', 'rotate (R)', () => ed.rotate(1)], ['⇋', 'mirror x (M)', () => ed.mirror('x')], ['⇵', 'mirror z (Shift+M)', () => ed.mirror('z')], ['↶', 'undo (Ctrl+Z)', () => ed.undo()], ['↷', 'redo (Ctrl+Y)', () => ed.redo()]]);
    row(BRUSHES.map(s => [BRUSH_GLYPH[s], s, () => { ed.brush.shape = s; ed.tool = 'brush'; }, ed.tool === 'brush' && ed.brush.shape === s]));
    row([['−', 'radius', () => { ed.brush.r = Math.max(0, ed.brush.r - 1); }], [String(ed.brush.r), 'radius', () => {}], ['+', 'radius', () => { ed.brush.r = Math.min(32, ed.brush.r + 1); }], ['↧', 'height', () => { ed.brush.h = Math.max(1, ed.brush.h - 1); }], [String(ed.brush.h), 'height', () => {}], ['↥', 'height', () => { ed.brush.h = Math.min(64, ed.brush.h + 1); }]]);
    row([['▤', 'structure library', () => openLibrary(ed)], ['⤓', 'save the clipboard or the selection', () => saveToLibrary(ed)], ['✕', 'close', () => ui.close()]]);
  };
  draw();
  ui.show(box, {});
}
let styled = false;
function injectStyle() {
  if (styled || typeof document === 'undefined') return; styled = true;
  const s = document.createElement('style');
  s.textContent = `.ew-ed-hud{position:fixed;top:8px;left:50%;transform:translateX(-50%);display:flex;gap:6px;align-items:center;pointer-events:none;z-index:15;font:16px Monocraft,monospace;color:#f0e6d8;text-shadow:1px 1px 0 #000}
.ew-ed-hud span{background:#0009;padding:2px 7px;border:1px solid #000;box-shadow:inset 1px 1px 0 #ffffff22}
.ew-ed-hud .t{opacity:.55}.ew-ed-hud .t.on{opacity:1;color:#ffb347;box-shadow:inset 0 -2px 0 #ffb347}.ew-ed-hud .dim{opacity:.6}.ew-ed-hud .fl{color:#7fe0ff}
.ew-row{display:flex;flex-wrap:wrap;gap:4px;margin:4px 0}.ew-row .btn.small{min-width:2.2em;text-align:center;font-size:1.1em}.ew-row .btn.on{background:#8a6a3a;outline:1px solid #ffb347}
.ew-lib-row{display:flex;gap:6px;align-items:center;margin:3px 0}.ew-lib-row b{flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}`;
  document.head.appendChild(s);
}
export { injectStyle };

// install: key and mouse capture while the editor is on, the per-frame hook, the commands
export function installEditor(game, { HOOKS }) {
  const ed = game.editor = new Editor(game);
  if (typeof addEventListener !== 'function') return ed;
  const live = () => game.playing && game.locked && !game.ui.open && !game.ui.chatOpen;
  addEventListener('keydown', (e) => {
    if (!live() || /INPUT|TEXTAREA/.test(e.target?.tagName || '')) return;
    if (e.code === 'KeyB' && !e.ctrlKey && !e.repeat) { ed.toggle(); e.preventDefault(); e.stopImmediatePropagation(); return; }
    if (!ed.active || e.repeat && !/Bracket/.test(e.code)) return;
    if (ed.key(e)) { e.preventDefault(); e.stopImmediatePropagation(); }
  }, true);
  // mouse: the editor takes the buttons before the game sees them (no mining, no placing, nothing sent)
  addEventListener('mousedown', (e) => { if (!ed.active || !live()) return; e.preventDefault(); e.stopImmediatePropagation(); ed.mouse(e.button, true); }, true);
  addEventListener('mouseup', (e) => { if (ed.held == null && !ed.drag) return; ed.mouse(e.button, false); }, true);
  HOOKS.render.push(() => { try { ed.frame(); } catch (err) { console.error('editor', err); } });
  return ed;
}
export { clipFromBuilder };
