// Devtools. F4: the overlay (inspector of the block and the creature under the crosshair, perf HUD). Shift+F4: the
// tool screen (overlays, creatures, worldgen switches and section regeneration, teleport / time / weather, and the
// console). Backquote: the console. Allow Cheats or dev (?dev in the URL, localStorage ew-dev = 1, localhost) only; the
// console's JS eval (in the game's context: game, api, B, ed, THREE, sel()) needs dev.
import { BLOCKS, BY_NAME } from '../blocks.js';
import { raycast, rayAABB } from '../physics.js';
import { baseOf, facingOf } from '../orient.js';
import { TP } from '../terrain/params.js';
import { MODGEN, MODGEN_OFF, anchorsNear } from '../modgen.js';
import { injectStyle } from '../editor/index.js';
import { cheatsOn } from '../cheats.js';

const LS = (() => { try { return globalThis.localStorage || null; } catch { return null; } })();
export const isDev = () => typeof location !== 'undefined' && (/[?&]dev\b/.test(location.search) || LS?.getItem('ew-dev') === '1' || /^(localhost|127\.|\[::1\])/.test(location.hostname));
const esc = (s) => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const FACE = ['+z', '-z', '+x', '-x', 'up', 'down'];

export class Devtools {
  constructor(game) {
    this.g = game; this.on = false; this.frames = new Float32Array(240); this.fi = 0;
    this.ov = { chunks: false, light: false, aura: false, biome: false, path: true };
    this.log = []; this.hist = []; this.cpu = {}; this.gpu = {}; this.lastSeg = null; this.lastGpu = null; this.segN = 0;
  }
  allowed() { return isDev() || cheatsOn(this.g); }   // Allow Cheats (operators in MP), or a developer page
  toggle() { if (!this.allowed()) return this.g.ui.toast('⚙ ✕', 'err'); this.on = !this.on; this.ensure(); this.el.style.display = this.on ? 'block' : 'none'; }
  ensure() {
    if (this.el || typeof document === 'undefined') return;
    injectStyle(); style();
    const el = this.el = document.createElement('div'); el.className = 'ew-dev'; el.style.display = 'none';
    el.innerHTML = '<div class="insp"></div><canvas class="graph" width="240" height="56"></canvas><div class="perf"></div>';
    document.body.appendChild(el);
    this.inspEl = el.querySelector('.insp'); this.perfEl = el.querySelector('.perf'); this.graph = el.querySelector('.graph').getContext('2d');
  }
  // ---------- per frame ----------
  frame(dt) {
    this.frames[this.fi++ % 240] = dt * 1000;
    const g = this.g;
    if (this.anyOverlay()) this.overlays();
    if (!this.on || !this.el) return;
    if (g.ticks === this.lastTick) return;    // the text changes with the sim, not every frame
    this.lastTick = g.ticks;
    if (g.ticks % 2 === 0) this.inspect();
    if (g.ticks % 5 === 0) this.perf();
  }
  aim() { const g = this.g, T = g.THREE, d = new T.Vector3(0, 0, -1).applyQuaternion(g.camera.quaternion); return { d, hit: raycast(g.world, g.camera.position, d, 160, (b) => !b.liquid) }; }
  aimEntity(d, maxT = 64) {
    let best = null, bt = maxT; const o = this.g.camera.position;
    for (const e of this.g.entities?.list || []) {
      if (e.dead) continue; const hw = e.w / 2, r = rayAABB(o, d, [e.pos.x - hw, e.pos.y, e.pos.z - hw], [e.pos.x + hw, e.pos.y + e.h, e.pos.z + hw]);
      if (r && r.t < bt) { bt = r.t; best = e; }
    }
    return best;
  }
  inspect() {
    const g = this.g, { d, hit } = this.aim(), ent = this.aimEntity(d, hit ? hit.t : 64), rows = [];
    const p = g.player.pos;
    rows.push(`<b>${esc(g.version)}</b> ${g.fps | 0} fps · ${p.x.toFixed(1)} ${p.y.toFixed(1)} ${p.z.toFixed(1)} · ${['overworld', 'ember', 'void'][g.world.dim]}`);
    if (hit) {
      const { x, y, z } = hit, raw = hit.rawId ?? hit.id, b = baseOf(raw), def = BLOCKS[b] || {}, w = g.world;
      rows.push(`<b>${esc(def.display || def.name)}</b> <span class="d">${esc(def.name)} #${b}${raw !== b ? ' / ' + raw + ' ' + FACE[facingOf(raw)] : ''}${def.mod ? ' ⚙' + esc(def.mod) : ''}</span>`);
      rows.push(`${x} ${y} ${z} · ${def.shape}${def.light ? ' ☀' + def.light : ''} · ⛏${def.hardness}${def.tool ? ' ' + def.tool + (def.tier ? def.tier : '') : ''}${def.ui ? ' ▣' + esc(def.ui) : ''}`);
      const n = [x + hit.n[0], y + hit.n[1], z + hit.n[2]];
      const sky = w.skyLightAt?.(...n), bl = w.blockLightAt?.(...n);
      rows.push(`light ☼${sky} ✦${bl} · section ${x >> 4},${y >> 4},${z >> 4}`);
      try { const bi = g.gen?.biomeAt?.(w.dim, x, z); if (bi) rows.push(`biome ${esc(bi)}`); } catch {}
      if (this.aura) {
        try {
          const f = this.aura.auraOf(g)?.at(n[0], n[1], n[2]);
          if (f && f.mag > 0.01) { const asp = Object.entries(f.asp || {}).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([k, v]) => k + ' ' + v.toFixed(2)).join(', '); rows.push(`aura ${esc(f.dominant || '·')} ${f.mag.toFixed(2)} ${f.polarity > 0 ? '+' : f.polarity < 0 ? '−' : ''} <span class="d">${esc(asp)}${f.enclosure ? ' · enclosed ' + f.enclosure.toFixed(2) : ''}</span>`); }
          const e = this.aura.blockEssence?.(g, x, y, z, b);
          if (e) rows.push(`essence <span class="d">${esc(JSON.stringify(e).slice(0, 90))}</span>`);
        } catch {}
      } else if (!this.auraLoading) { this.auraLoading = true; import('../magic/aura.js').then(m => (this.aura = m)).catch(() => {}); }
      if (w.dim === 0 && g.gen?.planAt) {
        try {
          const pl = g.gen.planAt(x, z), at = pl.atlas || {};
          const bits = [];
          if (pl.burg) bits.push('⌂ ' + esc(pl.burg.params?.name || pl.burg.type) + ' ' + esc(pl.burg.params?.rank || ''));
          for (const q of pl.pois.slice(0, 2)) bits.push('◆ ' + esc(q.type));
          if (pl.routes.length) bits.push('═ ' + esc(pl.routes[0].type));
          const ak = Object.entries(at).filter(([, v]) => typeof v !== 'object').slice(0, 4).map(([k, v]) => k + ' ' + (typeof v === 'number' ? +v.toFixed(2) : v));
          rows.push(`plan ${bits.join(' · ') || '·'} <span class="d">${esc(ak.join(', '))}</span>`);
        } catch {}
      }
      const be = g.blockEntities?.get(g.beKey?.(x, y, z));
      if (be) rows.push(`▣ <span class="d">${esc(JSON.stringify(be).slice(0, 140))}</span>`);
    }
    if (ent) {
      const e = ent, ai = Object.entries(e.ai || {}).filter(([, v]) => v != null && typeof v !== 'object' && typeof v !== 'function').map(([k, v]) => k + ' ' + (typeof v === 'number' ? +v.toFixed(2) : v)).slice(0, 10).join(', ');
      const path = e.path || e.ai?.path;
      rows.push(`<b>☺ ${esc(e.def.display || e.type)}</b> <span class="d">${esc(e.type)} #${e.id}</span> ♥${(+e.health).toFixed(1)}/${e.def.health} · ${e.def.ai}`);
      rows.push(`<span class="d">${esc(ai)}${path?.length ? ' · path ' + path.length : ''}${e.target ? ' · ⌖ ' + esc(e.target.type || 'player') : ''}</span>`);
      this.pathOf = path?.length ? e : null;
    } else this.pathOf = null;
    this.inspEl.innerHTML = rows.join('<br>');
    this.drawPath();
  }
  drawPath() {
    const g = this.g, T = g.THREE, e = this.pathOf;
    if (!this.pathLine) { const geo = new T.BufferGeometry(); geo.setAttribute('position', new T.Float32BufferAttribute(new Float32Array(3 * 256), 3)); this.pathLine = new T.Line(geo, new T.LineBasicMaterial({ color: 0xff70d0, depthTest: false })); this.pathLine.frustumCulled = false; g.scene.add(this.pathLine); }
    const L = this.pathLine; L.visible = !!e && this.ov.path && this.on;
    if (!L.visible) return;
    const P = e.path || e.ai.path, a = L.geometry.attributes.position, n = Math.min(256, P.length + 1);
    a.setXYZ(0, e.pos.x, e.pos.y + 0.2, e.pos.z);
    for (let i = 1; i < n; i++) { const q = P[i - 1], [x, y, z] = Array.isArray(q) ? q : [q.x, q.y, q.z]; a.setXYZ(i, x + 0.5, y + 0.2, z + 0.5); }
    a.needsUpdate = true; L.geometry.setDrawRange(0, n);
  }
  perf() {
    const g = this.g, pf = g.perf, c = this.graph;
    // frame graph: 240 frames, lines at 16.7 and 33.3 ms
    c.clearRect(0, 0, 240, 56); c.fillStyle = '#0008'; c.fillRect(0, 0, 240, 56);
    for (let i = 0; i < 240; i++) { const v = this.frames[(this.fi + i) % 240], h = Math.min(56, v * 56 / 50); c.fillStyle = v > 33.4 ? '#ff5050' : v > 17.5 ? '#ffc040' : '#70e070'; c.fillRect(i, 56 - h, 1, h); }
    c.fillStyle = '#fff6'; c.fillRect(0, 56 - 16.7 * 56 / 50, 240, 1); c.fillRect(0, 56 - 33.3 * 56 / 50, 240, 1);
    const fr = [...this.frames].filter(Boolean).sort((a, b) => a - b), q = (k) => fr.length ? fr[Math.min(fr.length - 1, Math.floor(fr.length * k))].toFixed(1) : '·';
    let cpu = '', gpu = '';
    if (pf) {
      // per-pass means since the last refresh (perf.js seg: CPU ms per lap, gpuBy: GPU ms per labelled pass)
      const n = pf.frames.length, seg = { ...pf.seg }, gb = { ...pf.gpuBy }, gn = pf.gpu.length;
      if (this.lastSeg && n > this.segN) { const k = n - this.segN; cpu = Object.entries(seg).map(([a, v]) => [a, (v - (this.lastSeg[a] || 0)) / k]).filter(([, v]) => v > 0.05).sort((a, b) => b[1] - a[1]).map(([a, v]) => a + ' ' + v.toFixed(1)).join(' · '); }
      if (this.lastGpu && gn > this.gpuN) { const k = gn - this.gpuN; gpu = Object.entries(gb).map(([a, v]) => [a, (v - (this.lastGpu[a] || 0)) / k]).filter(([, v]) => v > 0.05).sort((a, b) => b[1] - a[1]).map(([a, v]) => a + ' ' + v.toFixed(1)).join(' · '); }
      if (n < this.segN || !this.lastSeg) cpu = this.cpuTxt || ''; if (gn < (this.gpuN || 0)) gpu = this.gpuTxt || '';
      this.lastSeg = seg; this.segN = n; this.lastGpu = gb; this.gpuN = gn;
      this.cpuTxt = cpu || this.cpuTxt; this.gpuTxt = gpu || this.gpuTxt;
    }
    const w = g.world, mem = performance.memory ? (performance.memory.usedJSHeapSize / 1048576 | 0) + ' MB' : '';
    this.perfEl.innerHTML = `p50 ${q(0.5)} · p95 ${q(0.95)} · p99 ${q(0.99)} ms · cap ${g.pacer?.cap ?? '·'} · aq ${pf?.adaptive?.level ?? '·'}<br>`
      + `cpu <span class="d">${esc(this.cpuTxt || '·')}</span><br>gpu <span class="d">${esc(this.gpuTxt || (pf?.ext ? '…' : 'no timer'))}</span><br>`
      + `calls ${pf?.frameCalls ?? g.renderer?.info?.render?.calls ?? '·'} · tris ${((pf?.frameTris ?? g.renderer?.info?.render?.triangles ?? 0) / 1000) | 0}k · cols ${w.chunks?.size} · ring ${w.rdCur}/${w.rd} · jobs ${w.stats?.inflight} · up ${w.inbox?.length} · mobs ${g.entities?.list.length} ${mem}`;
  }
  // ---------- overlays ----------
  anyOverlay() { const o = this.ov; return o.chunks || o.light || o.aura || o.biome; }
  overlays() {
    const g = this.g, T = g.THREE, p = g.player.pos, cx = Math.floor(p.x / 16), cy = Math.floor(p.y / 16), cz = Math.floor(p.z / 16);
    if (!this.ovGroup) { this.ovGroup = new T.Group(); g.scene.add(this.ovGroup); }
    if (this.ov.chunks) {
      const k = cx + ',' + cy + ',' + cz;
      if (k !== this.chunkKey) {
        this.chunkKey = k;
        if (this.chunkLines) { this.ovGroup.remove(this.chunkLines); this.chunkLines.geometry.dispose(); }
        const v = [], y0 = cy * 16 - 32, y1 = cy * 16 + 48;
        for (let a = -2; a <= 3; a++) for (let b = -2; b <= 3; b++) { const x = (cx + a) * 16, z = (cz + b) * 16; v.push(x, y0, z, x, y1, z); }
        for (const yy of [cy * 16, cy * 16 + 16]) { const x0 = cx * 16, z0 = cz * 16; v.push(x0, yy, z0, x0 + 16, yy, z0, x0 + 16, yy, z0, x0 + 16, yy, z0 + 16, x0 + 16, yy, z0 + 16, x0, yy, z0 + 16, x0, yy, z0 + 16, x0, yy, z0); }
        for (let i = 2; i < 16; i += 2) { const x0 = cx * 16, z0 = cz * 16; v.push(x0 + i, cy * 16, z0, x0 + i, cy * 16 + 16, z0, x0, cy * 16, z0 + i, x0, cy * 16 + 16, z0 + i); }
        const geo = new T.BufferGeometry(); geo.setAttribute('position', new T.Float32BufferAttribute(v, 3));
        this.chunkLines = new T.LineSegments(geo, new T.LineBasicMaterial({ color: 0xffe060, transparent: true, opacity: 0.7, depthTest: false })); this.chunkLines.frustumCulled = false;
        this.ovGroup.add(this.chunkLines);
      }
    } else if (this.chunkLines) { this.ovGroup.remove(this.chunkLines); this.chunkLines = null; this.chunkKey = null; }
    const want = this.ov.light ? 'light' : this.ov.aura ? 'aura' : this.ov.biome ? 'biome' : null;
    if (!want) { if (this.plates) this.plates.visible = false; return; }
    if (g.ticks - (this.platesT || -99) < 20 && this.platesKind === want) return;
    this.platesT = g.ticks; this.platesKind = want;
    const R = want === 'biome' ? 40 : want === 'aura' ? 14 : 18, step = want === 'biome' ? 2 : 1, N = Math.ceil((2 * R + 1) / step) ** 2;
    if (!this.plates) {
      const geo = new T.PlaneGeometry(1, 1); geo.rotateX(-Math.PI / 2);
      this.plates = new T.InstancedMesh(geo, new T.MeshBasicMaterial({ transparent: true, opacity: 0.45, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4 }), Math.max(N, 81 * 81));
      this.plates.frustumCulled = false; this.ovGroup.add(this.plates);
    }
    const w = g.world, M = new T.Matrix4(), col = new T.Color(), px = Math.floor(p.x), py = Math.floor(p.y), pz = Math.floor(p.z);
    const field = want === 'aura' ? this.aura?.auraOf(g) : null;
    let i = 0;
    for (let dz = -R; dz <= R; dz += step) for (let dx = -R; dx <= R; dx += step) {
      const x = px + dx, z = pz + dz;
      let y = null;
      for (let k = py + 6; k > py - 20; k--) { const id = w.get(x, k, z); if (id < 0) break; const d = BLOCKS[id]; if (d && d.solid && !w.get(x, k + 1, z) && k >= -1e9) { y = k; break; } }
      if (y === null) continue;
      if (want === 'light') { const s = w.skyLightAt(x, y + 1, z), b = w.blockLightAt(x, y + 1, z); if (s < 0) continue; const v = Math.max(s * (g.daylight ?? 1), b) / 15; col.setRGB(b === 0 && v < 0.5 ? 0.9 : v, v * 0.9, b > 0 ? 0.2 : 0.9 * v); }
      else if (want === 'aura') { const f = field?.at(x, y + 1, z); if (!f || f.mag < 0.02) continue; col.setHSL(f.polarity < 0 ? 0.8 : f.dark > f.good ? 0.75 : 0.12, 0.85, 0.3 + Math.min(0.5, f.mag * 0.5)); }
      else { let bi = ''; try { bi = g.gen.biomeAt(w.dim, x, z) || ''; } catch {} let h = 0; for (let c = 0; c < bi.length; c++) h = (h * 31 + bi.charCodeAt(c)) | 0; col.setHSL(((h >>> 0) % 360) / 360, 0.7, 0.5); }
      M.makeScale(step * 0.96, 1, step * 0.96); M.setPosition(x + step / 2, y + 1.02, z + step / 2);
      this.plates.setMatrixAt(i, M); this.plates.setColorAt(i, col); i++;
    }
    this.plates.count = i; this.plates.visible = true; this.plates.instanceMatrix.needsUpdate = true; if (this.plates.instanceColor) this.plates.instanceColor.needsUpdate = true;
  }
  // ---------- worldgen ----------
  genDebug() { this.g.world.worker?.postMessage({ t: 'gendebug', tp: { ...TP }, off: [...MODGEN_OFF] }); }
  // generate these columns again from the generator (player edits are kept)
  regen(r = 0) {
    const g = this.g, w = g.world, p = g.player.pos, cx = Math.floor(p.x / 16), cz = Math.floor(p.z / 16), cols = [];
    for (let a = -r; a <= r; a++) for (let b = -r; b <= r; b++) cols.push([cx + a, cz + b]);
    w.worker.postMessage({ t: 'regen', dim: w.dim, cols });
    for (const [x, z] of cols) { const c = w.chunks.get(w.key(x, z)); if (c?.sent?.length) w.job(c, -3, { data: c.sent, remesh: c.sent, geo: c.sent, force: true }); }
    this.say(`⟳ ${cols.length} columns`);
  }
  say(m) { this.log.push(m); if (this.log.length > 200) this.log.shift(); this.drawLog?.(); }
  // ---------- console ----------
  run(code) {
    const g = this.g;
    if (!isDev()) return this.say('✕ eval needs dev (?dev)');
    this.hist.push(code); this.say('› ' + code);
    const scope = { game: g, g, api: g.mods?.api, B: BY_NAME, BLOCKS, ed: g.editor, dev: this, THREE: g.THREE, sel: () => g.editor?.sel, here: () => g.player.pos, aim: () => this.aim().hit };
    let r;
    try {
      const keys = Object.keys(scope), vals = Object.values(scope);
      try { r = new Function(...keys, `"use strict"; return (${code}\n)`)(...vals); }
      catch (e) { if (!(e instanceof SyntaxError)) throw e; r = new Function(...keys, `"use strict"; ${code}`)(...vals); }
      if (r && typeof r.then === 'function') r.then(v => this.say('⇐ ' + show(v)), e => this.say('✕ ' + (e?.message || e)));
      else this.say('⇐ ' + show(r));
    } catch (e) { this.say('✕ ' + (e?.message || e)); }
  }
}
function show(v) {
  if (v === undefined) return 'undefined';
  if (typeof v === 'function') return 'ƒ ' + (v.name || '');
  try { const s = JSON.stringify(v, (k, x) => (typeof x === 'bigint' ? String(x) : x && x.isObject3D ? '[' + x.type + ']' : x), 1); return s && s.length > 600 ? s.slice(0, 600) + '…' : String(s); } catch { return String(v); }
}
let styled = false;
function style() {
  if (styled) return; styled = true;
  const s = document.createElement('style');
  s.textContent = `.ew-dev{position:fixed;left:8px;top:8px;max-width:min(560px,60vw);pointer-events:none;z-index:14;font:12px Monocraft,monospace;color:#eee;text-shadow:1px 1px 0 #000;line-height:1.45}
.ew-dev .insp,.ew-dev .perf{background:#000a;padding:4px 7px;border:1px solid #000;margin-bottom:4px}.ew-dev .d{color:#aab}.ew-dev b{color:#ffd890}.ew-dev .graph{display:block;margin-bottom:4px;image-rendering:pixelated;width:240px;height:56px}
.ew-dt{min-width:min(640px,92vw)}.ew-dt .tabs{display:flex;gap:4px;margin-bottom:6px}.ew-dt .pane{max-height:60vh;overflow:auto;font-size:.9em}
.ew-dt .grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:3px}.ew-dt label{display:flex;gap:6px;align-items:center;cursor:pointer}
.ew-dt .log{background:#000;height:40vh;overflow:auto;padding:4px;white-space:pre-wrap;font:12px Monocraft,monospace;user-select:text}.ew-dt input{font:12px Monocraft,monospace}
.ew-dt .ent{display:flex;gap:6px;align-items:center}.ew-dt .ent span{flex:1}`;
  document.head.appendChild(s);
}

// the tool screen (Shift+F4; Backquote opens it on the console)
export function openTools(dev, tab = 'ov') {
  const g = dev.g, ui = g.ui, box = document.createElement('div'); box.className = 'panel menu wide ew-dt';
  const $ = (t, cls, txt) => { const e = document.createElement(t); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; };
  const b = (glyph, tip, f) => { const x = $('button', 'btn small', glyph); x.title = tip; x.onclick = f; return x; };
  const check = (label, get, set) => { const l = $('label'), c = $('input'); c.type = 'checkbox'; c.style.width = 'auto'; c.checked = get(); c.onchange = () => set(c.checked); l.append(c, $('span', '', label)); return l; };
  const tabs = $('div', 'tabs'), pane = $('div', 'pane');
  const TABS = { ov: '▦', ent: '☺', gen: '⛰', world: '✈', con: '❯' };
  const draw = () => {
    tabs.innerHTML = ''; pane.innerHTML = ''; dev.drawLog = null;
    for (const [k, gl] of Object.entries(TABS)) { const t = b(gl, k, () => { tab = k; draw(); }); if (k === tab) t.style.outline = '1px solid #ffb347'; tabs.appendChild(t); }
    tabs.appendChild(b('✕', 'close', () => ui.close()));
    if (tab === 'ov') {
      const gr = $('div', 'grid');
      gr.append(check('⌖ inspector + perf (F4)', () => dev.on, v => { if (v !== dev.on) dev.toggle(); }));
      for (const [k, gl] of [['chunks', '▦ chunk / section borders'], ['light', '☼ light'], ['aura', '✧ aura'], ['biome', '◍ biome'], ['path', '⋯ creature path']])
        gr.append(check(gl, () => dev.ov[k], v => { dev.ov[k] = v; if (v && ['light', 'aura', 'biome'].includes(k)) for (const o of ['light', 'aura', 'biome']) if (o !== k) dev.ov[o] = false; dev.platesT = -99; if (k === 'aura' && !dev.aura) import('../magic/aura.js').then(m => (dev.aura = m)); draw(); }));
      pane.append(gr);
    } else if (tab === 'ent') {
      const p = g.player.pos, list = (g.entities?.list || []).filter(e => !e.dead).map(e => [e, e.pos.distanceTo(p)]).sort((a, c) => a[1] - c[1]).slice(0, 40);
      for (const [e, d] of list) {
        const r = $('div', 'ent'); r.append($('span', '', `${e.def.display || e.type} ♥${(+e.health).toFixed(0)} · ${d.toFixed(0)}m · ${e.def.ai}${(e.path || e.ai?.path)?.length ? ' ⋯' : ''}`),
          b('⌖', 'go there', () => { g.player.pos.set(e.pos.x + 1.5, e.pos.y + 0.2, e.pos.z + 1.5); g.player.prev.copy(g.player.pos); }),
          b('✕', 'remove', () => { e.dead = 1; e.health = 0; draw(); }));
        pane.appendChild(r);
      }
      if (!list.length) pane.append($('div', 'dim', '·'));
    } else if (tab === 'gen') {
      const gr = $('div', 'grid');
      for (const k of Object.keys(TP)) gr.append(check(k, () => TP[k], v => { TP[k] = v; dev.genDebug(); }));
      pane.append($('div', 'label', 'terrain/params.js'), gr);
      const mg = $('div', 'grid');
      for (const [key, e] of MODGEN) for (const f of [...e.features, ...e.structures]) mg.append(check(`⚙ ${f.name}`, () => !MODGEN_OFF.has(f.name), v => { if (v) MODGEN_OFF.delete(f.name); else MODGEN_OFF.add(f.name); dev.genDebug(); }));
      if (mg.children.length) pane.append($('div', 'label', 'mods'), mg);
      const r = $('div', 'ew-row'); r.append(b('⟳', 'generate this column again', () => dev.regen(0)), b('⟳³', '3×3 columns', () => dev.regen(1)), b('⟳⁵', '5×5 columns', () => dev.regen(2)));
      pane.append(r);
      const p = g.player.pos, an = anchorsNear(g.gen, g.world.dim, p.x, p.z, 400).sort((a, c) => Math.hypot(a.x - p.x, a.z - p.z) - Math.hypot(c.x - p.x, c.z - p.z)).slice(0, 8);
      for (const a of an) { const row = $('div', 'ent'); row.append($('span', '', `⚙ ${a.name} ${a.x} ${a.y} ${a.z} · ${Math.hypot(a.x - p.x, a.z - p.z) | 0}m`), b('⌖', 'go there', () => g.command(`/tp ${a.x + 0.5} ${a.y + 8} ${a.z + 0.5}`))); pane.appendChild(row); }
    } else if (tab === 'world') {
      const p = g.player.pos, ins = ['x', 'y', 'z'].map((k, i) => { const x = $('input'); x.value = [p.x, p.y, p.z][i].toFixed(0); x.style.width = '6em'; x.addEventListener('keydown', e => { if (e.key !== 'Escape') e.stopPropagation(); }); return x; });
      const r1 = $('div', 'ew-row'); r1.append(...ins, b('✈', 'teleport', () => g.command(`/tp ${+ins[0].value + 0.5} ${+ins[1].value} ${+ins[2].value + 0.5}`)), b('⌂', 'world spawn', () => { const s = g.worldSpawn || g.player.spawn; if (s) g.command(`/tp ${s.x ?? s[0]} ${(s.y ?? s[1]) + 1} ${s.z ?? s[2]}`); }), b('⤒', 'surface', () => g.command('/surface')));
      const r2 = $('div', 'ew-row'); for (const [gl, t] of [['◒', 0], ['☀', 6000], ['◓', 12000], ['☾', 18000]]) r2.append(b(gl, 'time ' + t, () => { g.time = t; draw(); }));
      const sl = $('input'); sl.type = 'range'; sl.min = 0; sl.max = 23999; sl.value = g.time; sl.oninput = () => { g.time = +sl.value; }; r2.append(sl);
      const r3 = $('div', 'ew-row'); for (const [gl, s] of [['☼', 'clear'], ['☂', 'rain'], ['⚡', 'thunder']]) r3.append(b(gl, s, () => { try { g.weather?.set?.(s, 12000); } catch (e) { dev.say('✕ ' + e.message); } }));
      r3.append(b(g.player.mode === 'creative' ? '⚒' : '✦', 'game mode', () => { g.command('/gamemode ' + (g.player.mode === 'creative' ? 'survival' : 'creative')); draw(); }));
      pane.append(r1, r2, r3);
    } else if (tab === 'con') {
      const log = $('div', 'log'), inp = $('input'); inp.placeholder = isDev() ? 'game, api, B, ed, sel(), aim(), here()' : '✕ ?dev';
      dev.drawLog = () => { log.textContent = dev.log.join('\n'); log.scrollTop = log.scrollHeight; };
      let hi = dev.hist.length;
      inp.addEventListener('keydown', e => {
        if (e.key === 'Escape') return; e.stopPropagation();
        if (e.key === 'Enter' && inp.value.trim()) { dev.run(inp.value); inp.value = ''; hi = dev.hist.length; }
        if (e.key === 'ArrowUp') { hi = Math.max(0, hi - 1); inp.value = dev.hist[hi] || ''; e.preventDefault(); }
        if (e.key === 'ArrowDown') { hi = Math.min(dev.hist.length, hi + 1); inp.value = dev.hist[hi] || ''; e.preventDefault(); }
      });
      pane.append(log, inp); dev.drawLog(); setTimeout(() => inp.focus(), 20);
    }
  };
  box.append(tabs, pane);
  draw();
  ui.show(box, { onClose: () => { dev.drawLog = null; } });
}

export function installDevtools(game, { HOOKS }) {
  const dev = game.devtools = new Devtools(game);
  if (typeof addEventListener !== 'function') return dev;
  addEventListener('keydown', (e) => {
    if (!game.playing || game.ui.chatOpen || /INPUT|TEXTAREA/.test(e.target?.tagName || '')) return;
    if (e.code === 'F4') { e.preventDefault(); if (!dev.allowed()) return game.ui.toast('⚙ ✕', 'err'); if (e.shiftKey) { if (!game.ui.open) openTools(dev); } else dev.toggle(); }
    else if (e.code === 'Backquote' && !game.ui.open && game.locked) { if (!dev.allowed()) return; e.preventDefault(); e.stopImmediatePropagation(); openTools(dev, 'con'); }
  }, true);
  HOOKS.render.push((g, dt) => { try { dev.frame(dt); } catch (err) { if (!dev.err) { dev.err = 1; console.error('devtools', err); } } });
  return dev;
}
