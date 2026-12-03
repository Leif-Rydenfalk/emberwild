// Multiplayer client. install(game) adds a small connect glyph to the title screen; connecting puts
// the running Game into multiplayer mode by wrapping a few of its methods on the instance (nothing in
// main.js changes and leaving restores everything):
//   - terrain is still generated locally from the server's seed; only block edits travel. Edits for a
//     column are fetched when the column starts streaming in, and live edits arrive as they happen;
//   - the player still moves, mines and places locally (prediction). Pose and buttons go to the server
//     at 20 Hz and every click as an action; the server replays them through the same game code and
//     its results win: block corrections, position corrections, inventory and stats pushes;
//   - mobs, drops, projectiles and other players are mirrors of server snapshots; local mob AI,
//     spawning, random ticks, block ticks and package systems (other than the weather visuals) are off;
//   - block-entity screens (chest, kiln, beacon, stations) open when the server says so; inventory
//     changes from any screen are sent when it closes, with the crafts made, for the server to check.
// Leif's own worlds are untouched: a multiplayer world is never written to this browser's saves.
import * as THREE from '../../vendor/three.module.js';
import { BLOCKS } from '../blocks.js';
import { SYSTEMS, BE_TYPES } from '../registry.js';
import { W as WEATHER } from '../weather.js';
import { waterlogged } from '../fluids.js';
import * as P from './protocol.js';
import { Avatars } from './avatars.js';
import * as Profile from '../profile.js';
import { GEN_VERSION } from '../worldgen.js';

const LS = { get: (k, d) => { try { return localStorage.getItem(k) ?? d; } catch { return d; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch {} } };
const BE_UI = (ui) => ui === 'chest' || ui === 'kiln' || ui === 'beacon' || !!BE_TYPES[ui];
const noop = () => {};
// The multiplayer server lives behind the page's own origin at /mp (the Rust static server proxies it, and so
// can a tailscale serve/funnel path), so it works over https and from the public internet with no second port.
export function defaultAddress() {
  if (typeof location === 'undefined' || !/^https?:$/.test(location.protocol)) return `ws://127.0.0.1:${P.DEFAULT_PORT}/mp`;
  return LS.get('ew-mp-addr2', `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/mp`);
}
// ?join (or ?join=CODE &world=NAME): an invite link
export function inviteFromURL() {
  try { const q = new URLSearchParams(location.search); if (!q.has('join')) return null; return { code: q.get('join') || '', world: q.get('world') || '' }; } catch { return null; }
}
// #ewg=GRANT: a player grant from the server's operator (server-mp/lib/grants.js), kept on this device; the fragment
// never reaches a server and is wiped from the address bar
export function grant() {
  try {
    const m = /(?:^#|&)ewg=([A-Za-z0-9._-]{16,2048})/.exec(location.hash);
    if (m) { LS.set('ew-mp-grant', m[1]); history.replaceState(null, '', location.pathname + location.search); }
  } catch {}
  return LS.get('ew-mp-grant', '') || undefined;
}
function token() {
  let t = LS.get('ew-mp-token', '');
  if (!t) { const a = new Uint8Array(18); crypto.getRandomValues(a); t = [...a].map(b => b.toString(16).padStart(2, '0')).join(''); LS.set('ew-mp-token', t); }
  return t;
}

export function install(game) {
  if (game.netInstalled) return; game.netInstalled = true;
  try { glyph(game); } catch (e) { console.log('EW-net glyph', e); }
  window.ewNet = { connect: (o) => connect(game, o), get client() { return game.net || null; } };
}

// ---------- 'Play together' on the title ----------
function glyph(game) {
  const invite = inviteFromURL();
  const g = document.createElement('button');
  g.textContent = '⇄ Play together'; g.title = 'Join the shared world';
  g.className = 'btn small net-together';   // a plain pixel text button like the title's own (Leif 2026-11-30: "just pixelated text buttons")
  g.style.cssText = 'position:fixed;left:50%;transform:translateX(-50%);bottom:max(18px,env(safe-area-inset-bottom));z-index:60;width:auto;display:none;user-select:none;-webkit-user-select:none;pointer-events:auto;touch-action:manipulation';
  document.body.appendChild(g);
  const panel = document.createElement('div');
  panel.style.cssText = 'position:fixed;left:50%;transform:translateX(-50%);bottom:max(72px,calc(env(safe-area-inset-bottom) + 72px));z-index:61;background:rgba(20,14,10,0.95);border:2px solid #6a4a2a;padding:12px;font:16px var(--font,monospace);color:#f0d8b0;display:flex;flex-direction:column;gap:8px;width:min(320px,calc(100vw - 32px));box-sizing:border-box;pointer-events:auto';
  setInterval(() => { g.style.display = game.ui.screen?.titleScreen && game.ui.screen.el?.querySelector?.('.title-screen') && !game.ui.screen.el.querySelector('.title-pop') && !game.net && !panel.isConnected ? 'block' : 'none'; }, 400);
  // 16px text: iPhone Safari zooms into smaller inputs
  const field = (ph, v, type = 'text') => { const i = document.createElement('input'); i.type = type; i.placeholder = ph; i.value = v; i.spellcheck = false; i.autocapitalize = 'off'; i.autocomplete = 'off'; i.style.cssText = 'font:16px var(--font,monospace);background:#1a120c;color:#f0d8b0;border:1px solid #6a4a2a;padding:8px;box-sizing:border-box;width:100%'; i.addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Enter') go.click(); }); return i; };
  const name = field('your name', LS.get('ew-mp-name', '') || (Profile.currentName?.() || '').replace(/[^A-Za-z0-9_\- ]/g, '').slice(0, 16)), code = field('invite code (if the world has one)', invite?.code || LS.get('ew-mp-code', ''));
  const addr = field('server', defaultAddress()); addr.style.display = 'none';
  const row = document.createElement('div'); row.style.cssText = 'display:flex;gap:8px';
  const btn = (t) => { const b = document.createElement('button'); b.textContent = t; b.style.cssText = 'flex:1;font:16px var(--font,monospace);background:#3a2414;color:#ffd9a0;border:1px solid #8a5a2a;padding:10px;cursor:pointer;touch-action:manipulation'; return b; };
  const go = btn('Join'), back = btn('Back');
  const msg = document.createElement('div'); msg.style.cssText = 'min-height:1.2em;color:#ffb347;word-break:break-word;font-size:14px';
  const more = document.createElement('div'); more.textContent = 'server…'; more.style.cssText = 'font-size:12px;color:#8a6a4a;cursor:pointer;align-self:flex-end';
  more.onclick = () => { addr.style.display = addr.style.display === 'none' ? 'block' : 'none'; };
  row.append(go, back); panel.append(name, code, addr, row, msg, more);
  const stop = (e) => e.stopPropagation();
  for (const ev of ['click', 'mousedown', 'mouseup', 'pointerdown', 'pointerup', 'touchstart', 'touchend']) { g.addEventListener(ev, stop); panel.addEventListener(ev, stop); }
  const open = () => { document.body.appendChild(panel); (name.value ? (code.value ? go : code) : name).focus(); };
  g.onclick = open;
  back.onclick = () => panel.remove();
  go.onclick = async () => {
    const n = name.value.trim();
    if (!/^[A-Za-z0-9_\- ]{1,16}$/.test(n)) { msg.textContent = 'Name: 1-16 letters or digits.'; return; }
    LS.set('ew-mp-name', n); LS.set('ew-mp-code', code.value.trim());
    if (addr.value.trim() !== defaultAddress()) LS.set('ew-mp-addr2', addr.value.trim());
    msg.textContent = 'Joining...'; go.disabled = true;
    try { await connect(game, { addr: addr.value.trim(), name: n, pass: code.value.trim(), world: invite?.world || '' }); panel.remove(); }
    catch (e) { msg.textContent = String(e.message || e); }
    finally { go.disabled = false; }
  };
  // an invite link opens the panel straight away (and joins at once when the name is already known)
  if (invite) {   // on the title or already inside the last world: either way the link joins the shared world
    const wait = setInterval(() => {
      if (!game.ui.screen?.titleScreen && !game.playing) return;
      clearInterval(wait); if (!game.ui.screen?.titleScreen) game.ui.pause?.(); open();
      if (name.value) go.click();
    }, 300);
  }
}

export function connect(game, { addr = defaultAddress(), name, pass = '', world = '' } = {}) {
  return new Promise((ok, bad) => {
    if (game.net) return bad(new Error('already connected'));
    let ws;
    try { ws = new WebSocket(addr); } catch (e) { return bad(e); }
    ws.binaryType = 'arraybuffer';
    const net = new NetClient(game, ws);
    let done = false;
    const t = setTimeout(() => { if (!done) { done = true; ws.close(); bad(new Error('no answer from ' + addr)); } }, 15000);
    // what the player carries in their own world comes along the first time they join (the server checks it)
    const p = game.meta && game.player, carry = p ? { inv: p.inv, armor: p.armor, offhand: p.offhand } : null;
    ws.onopen = () => ws.send(P.enc({ t: 'join', proto: P.PROTO, gen: GEN_VERSION, name, token: token(), grant: grant(), pass, world: world || undefined, rd: game.settings.rd, carry }));
    ws.onerror = () => { if (!done) { done = true; clearTimeout(t); bad(new Error('cannot reach ' + addr)); } };
    ws.onclose = () => { if (!done) { done = true; clearTimeout(t); bad(new Error(net.lastErr || 'connection closed')); } else net.closed(); };
    // one queue keeps the server's order even when a compressed message takes a moment to unpack
    let chain = Promise.resolve();
    const handle = async (m) => {
      if (!m) return;
      if (m.t === 'err') { net.lastErr = m.why; game.ui.toast?.(m.why); return; }
      if (m.t === 'welcome' && !done) { done = true; clearTimeout(t); try { await net.enter(m, addr); ok(net); } catch (err) { console.log('EW-net enter', err); ws.close(); bad(err); } return; }
      try { net.onMessage(m); } catch (err) { console.log('EW-net', m.t, err); }
    };
    ws.onmessage = (e) => {
      chain = chain.then(async () => {
        if (typeof e.data === 'string') return handle(P.dec(e.data));
        const u8 = new Uint8Array(e.data);
        net.stats.in += u8.byteLength;
        if (u8[0] === P.MSG.SNAP) return net.onSnap(u8);
        if (u8[0] === P.MSG.EDITS) { const r = P.decodeEdits(u8); if (r) net.applyEdits(r.dim, r.list); return; }
        if (u8[0] === P.MSG.ZJSON) return handle(await P.unpackZJSON(u8));
      }).catch(err => console.log('EW-net', err));
    };
  });
}

export class NetClient {
  constructor(game, ws) {
    this.game = game; this.ws = ws; this.remote = 0; this.seq = 0;
    this.edits = new Map();          // 'dim|cx,cz' -> Map(secKey -> Map(i -> id)): every edit we know of
    this.asked = new Set();          // columns whose edits were requested
    this.seenCols = new Set();       // columns ready last time we looked (reconcile on arrival)
    this.preds = []; this.crafts = []; this.dropped = [];
    this.snap = new Map(); this.mirrors = new Map(); this.projs = [];
    this.uiWas = false; this.openBE = null; this.serverInv = ''; this.sentInv = ''; this.stats = { in: 0, out: 0, snaps: 0, corrections: 0 };
    this.avatars = new Avatars(game.scene);
  }
  send(o) { if (this.ws.readyState !== 1) return; const d = typeof o === 'string' || o instanceof Uint8Array ? o : P.enc(o); this.stats.out += d.length || d.byteLength; this.ws.send(d); }
  asRemote(f) { this.remote++; try { return f(); } finally { this.remote--; } }
  pose(extra) { const p = this.game.player; return Object.assign({ t: 'act', yaw: p.yaw, pitch: p.pitch, sel: p.sel, sneak: !!p.sneak }, extra); }

  async enter(w, addr) {
    const g = this.game;
    if (g.meta && g.playing && !g.net) { try { await g.saveWorld(); } catch {} }
    this.welcome = w; this.addr = addr;
    this.patch();
    waterlogged.clear(); for (const k of w.wl || []) waterlogged.add(k);
    await g.startWorld({ name: `⇄ ${w.world}`, seed: w.seed, mode: w.player?.mode || 'survival', isNew: true, siteRules: w.siteRules || 0 });   // R112: the server's village rule, not a new world's
    g.meta.mp = { addr, world: w.world };
    try { sessionStorage.removeItem('ew-last-world'); } catch {}
    const p = g.player;
    if (w.player) { p.load(w.player); p.health = w.health ?? p.health; }
    p.frozen = true;
    if (w.dim) g.world.setDim(w.dim);
    g.time = w.time; g.flags = w.flags || {}; g.dawnRestored = !!w.dawnRestored; g.worldSpawn = w.worldSpawn;
    this.applyWeather(w.weather);
    g.ui.refresh(); g.ui.lastStats = null;
    g.ui.chat(`Joined ${w.world} at ${addr.replace(/^wss?:\/\//, '')}${w.players?.length ? ' - here: ' + w.players.join(', ') : ''}`, 'sys');
    { const diff = g.mods?.compare?.(w.mods || []) || []; if (diff.length) g.ui.chat('⚙ mods differ from the server: ' + diff.join('; '), 'sys'); }   // src/mods.js manifest
    if (w.packs?.length) import('../packs/index.js').then(m => { g.packs ||= new m.PackHost(g); const u = new URL(addr); return g.packs.ensureServer(w.packs, (u.protocol === 'wss:' ? 'https://' : 'http://') + u.host); })   // the server's content packs (data only)
      .then(got => { if (got?.length) g.ui.chat('▧ ' + got.join(', '), 'sys'); }).catch(e => console.log('EW-packs', e));
  }

  // ---------- instance patches ----------
  patch() {
    const g = this.game, net = this, o = this.orig = {}, E = g.entities, W = g.world;
    const wrap = (obj, k, f) => { o[(obj === g ? '' : obj === E ? 'E.' : 'W.') + k] = Object.prototype.hasOwnProperty.call(obj, k) ? obj[k] : undefined; obj[k] = f; };
    const proto = (obj, k) => Object.getPrototypeOf(obj)[k];
    g.net = this;
    this.systemsWas = g.systems; g.systems = SYSTEMS.filter(s => s.name === 'weather');
    for (const k of ['randomTicks', 'growthTick', 'tickSchedule', 'tickFalling', 'tickBlockEntities', 'tickCages', 'tickTraps', 'checkBoss', 'snapshot']) wrap(g, k, noop);   // growthTick: the server's world clock is the only one (src/growth.js)
    wrap(g, 'saveWorld', async () => {});
    wrap(g, 'saveProfile', noop);   // the multiplayer server writes this name's profile (one writer)
    wrap(g, 'attackOrMine', function (click) { if (click && !this.player.dead && !this.ui.open) net.send(net.pose({ a: 'ld' })); return proto(g, 'attackOrMine').call(this, click); });
    wrap(g, 'use', function (click) { if (click && !this.player.dead && !this.ui.open) net.send(net.pose({ a: 'rd' })); return proto(g, 'use').call(this, click); });
    wrap(g, 'pickBlock', function () { net.send(net.pose({ a: 'mid' })); return proto(g, 'pickBlock').call(this); });
    wrap(g, 'dropHeld', function (all) { net.send(net.pose({ a: 'drop', all: !!all })); return proto(g, 'dropHeld').call(this, all); });
    wrap(g, 'releaseBow', function () { net.send(net.pose({ a: 'rel' })); return proto(g, 'releaseBow').call(this); });
    wrap(g, 'openBlockUI', function (def, x, y, z) { if (net.remote || !(BE_UI(def.ui) || def.ui === 'bed')) return proto(g, 'openBlockUI').call(this, def, x, y, z); });
    wrap(g, 'onDeath', function (cause) { if (net.remote) return proto(g, 'onDeath').call(this, cause); });
    wrap(g, 'respawn', function () { net.send({ t: 'respawn' }); return proto(g, 'respawn').call(this); });
    wrap(g, 'travel', function (portal, d) { if (net.remote) return proto(g, 'travel').call(this, portal, d); });
    wrap(g, 'command', function (text) { net.send({ t: 'chat', text: String(text) }); });
    wrap(g, 'dropStack', function (s) { if (this.ui.open && s) net.dropped.push(JSON.parse(JSON.stringify(s))); });
    wrap(g, 'quitToTitle', async function () { net.leave(); });
    // the world: every local change is a prediction the server checks
    wrap(W, 'setMany', function (list, opts) {
      const fn = proto(W, 'setMany');
      if (net.remote) return fn.call(this, list, opts);
      const pred = [];
      for (const [x, y, z, b] of list) { const old = this.get(x, y, z); if (old >= 0 && old !== b) pred.push([Math.floor(x), Math.floor(y), Math.floor(z), b]); }
      fn.call(this, list, opts);
      if (pred.length) net.preds.push(...pred);
    });
    // entities: mirrors of the server's
    wrap(E, 'tick', () => net.tick());
    wrap(E, 'spawn', function (...a) { return net.remote ? proto(E, 'spawn').apply(this, a) : null; });
    wrap(E, 'dropItem', noop);
    wrap(E, 'shoot', function (kind) { g.audio.play?.(kind === 'arrow' ? 'bow' : 'shoot'); });
    wrap(E, 'explode', noop);
    wrap(E, 'damage', function (e) { if (e.hurt > 0 || e.dead) return false; e.hurt = 10; g.audio.play?.('hit'); return true; });
    wrap(E, 'render', function (alpha, time) { proto(E, 'render').call(this, alpha, time); const now = performance.now(); net.avatars.render(Math.min(0.1, (now - (net.lastFrame || now)) / 1000), g.camera?.position); net.lastFrame = now; });
    if (!g._netCraftHook) { g._netCraftHook = true; g.events.on('craft', (id, n) => { if (g.net) g.net.crafts.push([id, n]); }); }
  }
  restore() {
    const g = this.game, E = g.entities, W = g.world;
    for (const [k, v] of Object.entries(this.orig || {})) {
      const [obj, key] = k.startsWith('E.') ? [E, k.slice(2)] : k.startsWith('W.') ? [W, k.slice(2)] : [g, k];
      if (v === undefined) delete obj[key]; else obj[key] = v;
    }
    g.systems = this.systemsWas || SYSTEMS;
    g.net = null;
  }
  // back to the title (and Leif's own worlds)
  async leave(why) {
    const g = this.game;
    if (this.left) return; this.left = true;
    try { this.ws.close(); } catch {}
    this.clearMirrors();
    this.restore();
    waterlogged.clear();
    try { g.ui.close(); } catch {}
    g.entities.clear();
    g.meta = null;                 // nothing of the multiplayer world reaches IndexedDB
    g.world.modified = new Map();
    g.world.setDim(0);
    if (why) setTimeout(() => g.ui.toast?.(why), 300);
    g.showTitle();
  }
  closed() { if (!this.left) this.leave(this.lastErr ? 'Disconnected: ' + this.lastErr : 'Disconnected from the server'); }

  // ---------- per tick (stands in for entities.tick) ----------
  tick() {
    const g = this.game, p = g.player, w = g.world;
    this.ticks = (this.ticks || 0) + 1;
    const m = g.mouse, on = g.locked && !g.ui.open;
    const flags = (p.onGround ? P.MF.ground : 0) | (p.sneak ? P.MF.sneak : 0) | (p.sprint ? P.MF.sprint : 0) | (p.flying ? P.MF.fly : 0)
      | (on && m.left ? P.MF.left : 0) | (on && m.right ? P.MF.right : 0) | (p.inWater ? P.MF.water : 0);
    if (!this.awaitAck) this.send(P.encodeMove({ seq: ++this.seq, x: p.pos.x, y: p.pos.y, z: p.pos.z, yaw: p.yaw, pitch: p.pitch, flags, sel: p.sel }));
    if (this.preds.length) { this.send({ t: 'pred', dim: w.dim, list: this.preds.splice(0, 4096) }); }
    // screens: the server holds pickups while one is open and gets the result when it closes
    const open = g.ui.open;
    if (open && !this.uiWas) { this.crafts = []; this.dropped = []; this.send({ t: 'ui', open: true }); }
    if (!open && this.uiWas) this.sync(true);
    this.uiWas = open;
    if (!open) {   // hotbar swaps and other pure rearrangements outside screens
      const sig = this.invSig();
      if (sig !== this.serverInv && sig !== this.sentInv && this.sameItems()) { this.sentInv = sig; this.sync(false); }
    }
    if (this.ticks % 10 === 0) this.columns();
    if (this.ticks % 40 === 0) this.send({ t: 'ping', c: performance.now(), rtt: this.rtt });
    // mirrors ease towards the last snapshot
    for (const mr of this.mirrors.values()) {
      const e = mr.obj; if (!e || mr.kind === P.KIND.player) continue;
      if (mr.kind === P.KIND.proj) { e.position.lerp(mr.target, 0.6); continue; }
      e.prev?.copy(e.pos); e.pos.lerp(mr.target, 0.5);
      if (mr.kind === P.KIND.mob) { e.vel.set(e.pos.x - e.prev.x, e.pos.y - e.prev.y, e.pos.z - e.prev.z); e.walk += Math.hypot(e.vel.x, e.vel.z); if (e.hurt > 0) e.hurt--; }
    }
  }
  invSig() { const p = this.game.player; return JSON.stringify([p.inv, p.armor, p.offhand]); }
  sameItems() {
    const p = this.game.player, a = P.tally(p.inv, p.armor, p.offhand), b = this.serverTally;
    if (!b || a.size !== b.size) return false;
    for (const [k, v] of a) if (b.get(k) !== v) return false;
    return true;
  }
  sync(close) {
    const g = this.game, p = g.player;
    const be = this.openBE && g.blockEntities.get(this.openBE);
    this.send({ t: 'sync', close, inv: p.inv, armor: p.armor, offhand: p.offhand, cursor: g.ui.cursor || null, crafts: this.crafts, dropped: this.dropped, be: be ? { k: this.openBE, data: be } : null });
    this.crafts = []; this.dropped = [];
    if (close) this.openBE = null;
  }
  // ask for the edits of columns that started streaming in; re-apply known edits to columns that arrived
  columns() {
    const g = this.game, w = g.world, d = w.dim, ask = [];
    for (const k of w.cols.keys()) { const ck = d + '|' + k; if (!this.asked.has(ck)) { this.asked.add(ck); const [cx, cz] = k.split(',').map(Number); ask.push([cx, cz]); } }
    for (const ck of this.asked) { const [dd, k] = ck.split('|'); if (+dd === d && !w.cols.has(k)) this.asked.delete(ck); }
    if (ask.length) this.send({ t: 'need', dim: d, cols: ask });
    const hashes = [];
    for (const k of w.chunks.keys()) if (!this.seenCols.has(k)) {
      this.seenCols.add(k); this.applyColumn(d, k);
      // the column is here, generated by this browser: one hash per section, the server answers where it differs
      const c = w.chunks.get(k), [cx, cz] = k.split(',');
      for (const [cy, sec] of c.secs) hashes.push([cx + ',' + cy + ',' + cz, P.sectionHash((i) => sec.get(i))]);
    }
    if (hashes.length) { this.send({ t: 'sechash', dim: d, list: hashes }); this.stats.hashed = (this.stats.hashed || 0) + hashes.length; }
    for (const k of this.seenCols) if (!w.chunks.has(k)) this.seenCols.delete(k);
  }
  applyColumn(d, k) {
    const col = this.edits.get(d + '|' + k); if (!col || d !== this.game.world.dim) return;
    const w = this.game.world, list = [];
    for (const [sk, m] of col) for (const [i, id] of m) { const [x, y, z] = P.worldPos(sk, i); if (w.get(x, y, z) >= 0 && w.get(x, y, z) !== id) list.push([x, y, z, id]); }
    if (list.length) this.asRemote(() => w.setMany(list));
  }
  // authoritative edits (live or corrections): remember, apply where loaded, hand the rest to the workers
  applyEdits(d, flat) {
    const w = this.game.world, here = [], later = [];
    for (let i = 0; i + 3 < flat.length; i += 4) {
      const x = flat[i], y = flat[i + 1], z = flat[i + 2], b = flat[i + 3];
      this.remember(d, x, y, z, b);
      if (d !== w.dim) continue;
      (w.get(x, y, z) >= 0 ? here : later).push([x, y, z, b]);
    }
    if (here.length) this.asRemote(() => w.setMany(here));
    if (later.length) this.toWorkers(later);
  }
  remember(d, x, y, z, b) {
    const ck = d + '|' + (x >> 4) + ',' + (z >> 4), sk = P.secKeyOf(x, y, z);
    let col = this.edits.get(ck); if (!col) this.edits.set(ck, col = new Map());
    let m = col.get(sk); if (!m) col.set(sk, m = new Map());
    m.set(P.localIndex(x, y, z), b);
  }
  toWorkers(list) {
    const w = this.game.world;
    for (const [x, y, z, b] of list) { const mk = w.dim + '|' + P.secKeyOf(x, y, z); let m = w.modified.get(mk); if (!(m instanceof Map)) w.modified.set(mk, m = new Map()); m.set(P.localIndex(x, y, z), b); }
    w.worker.postMessage({ t: 'set', dim: w.dim, list });
  }
  applyWeather(o) { if (!o) return; try { if (o.clock) { if (WEATHER.clock) WEATHER.clock.load(o.clock); else WEATHER.pending = o.clock; } if (typeof o.day === 'number') WEATHER.day = o.day; } catch {} }

  // ---------- server messages ----------
  onMessage(m) {
    const g = this.game, p = g.player;
    this.stats.in++;
    switch (m.t) {
      case 'edits': this.applyEdits(m.dim, m.list); break;
      case 'set': this.stats.corrections += m.list.length / 4; this.applyEdits(m.dim, m.list); break;
      case 'cols': {
        const flat = [];
        for (const [k, secs] of Object.entries(m.cols)) {
          const col = new Map();
          for (const [sk, a] of Object.entries(secs)) { const mm = new Map(); for (let i = 0; i + 1 < a.length; i += 2) { mm.set(a[i], a[i + 1]); const [x, y, z] = P.worldPos(sk, a[i]); flat.push(x, y, z, a[i + 1]); } col.set(sk, mm); }
          this.edits.set(m.dim + '|' + k, col);
        }
        if (flat.length) this.applyEdits(m.dim, flat);
        break;
      }
      case 'secfix': {   // sections the server holds differently (stored terrain, edits): applied like edits
        this.stats.fixed = (this.stats.fixed || 0) + m.list.length;
        const w = g.world; if (m.dim !== w.dim) break;
        const list = [];
        for (const [sk, packed] of m.list) {
          const ids = P.unpackSection(packed), [cx, cy, cz] = sk.split(',').map(Number), sec = w.chunks.get(cx + ',' + cz)?.secs.get(cy);
          for (let i = 0; i < 4096; i++) if (!sec || sec.get(i) !== ids[i]) { const [x, y, z] = P.worldPos(sk, i); list.push(x, y, z, ids[i]); }
        }
        if (list.length) this.applyEdits(m.dim, list);
        break;
      }
      case 'wl': for (const [k, on] of m.cells) on ? waterlogged.add(k) : waterlogged.delete(k); break;
      case 'pos': {
        p.pos.set(m.x, m.y, m.z); p.prev.copy(p.pos); p.vel.set(0, 0, 0); p.fallStart = null;
        if (m.tp && typeof m.yaw === 'number') p.yaw = m.yaw;
        if (m.tp && !g.world.loadedAt(m.x, m.z, m.y)) p.frozen = true;
        this.send({ t: 'ack' });
        break;
      }
      case 'travel': this.clearMirrors(); this.asRemote(() => g.travel(m.portal ?? undefined, m.to)); p.pos.x = m.x; p.pos.z = m.z; p.prev.copy(p.pos); this.seenCols.clear(); break;
      case 'dead': this.asRemote(() => g.onDeath(m.cause)); break;
      case 'hurt': g.ui.hurtFlash?.(); g.audio.play?.('hurt'); if (m.vel) p.vel.set(...m.vel); break;
      case 'inv': {
        this.serverTally = P.tally(m.inv, m.armor, m.offhand);
        this.serverInv = JSON.stringify([m.inv, m.armor, m.offhand]);
        if (g.ui.open && !m.ok && m.ok !== false) break;   // a screen is mid-move: its own sync answers
        for (let i = 0; i < 36; i++) p.inv[i] = m.inv[i]; for (let i = 0; i < 4; i++) p.armor[i] = m.armor[i]; p.offhand[0] = m.offhand[0];
        this.sentInv = this.serverInv;
        g.ui.refresh?.();
        break;
      }
      case 'st': {
        Object.assign(p, { health: m.h, food: m.f, saturation: m.s, air: m.a, xp: m.xp, level: m.lv, spawn: m.spawn ?? p.spawn });
        if (m.mode && m.mode !== p.mode) { p.mode = m.mode; if (m.mode !== 'creative') p.flying = false; }
        const fx = JSON.stringify(m.fx || null); if (fx !== this.fxSig) { this.fxSig = fx; try { p.fx.load(m.fx); } catch {} }
        if (!m.dead && p.dead && !g.ui.screen?.death) p.dead = false;
        g.ui.lastStats = null;
        break;
      }
      case 'open': {
        g.blockEntities.set(m.k, m.be); this.openBE = m.k;
        const def = BLOCKS[g.world.get(m.x, m.y, m.z)] || { ui: m.ui };
        this.asRemote(() => g.openBlockUI({ ...def, ui: m.ui }, m.x, m.y, m.z));
        this.uiWas = true; this.crafts = []; this.dropped = [];
        break;
      }
      case 'be': {
        const be = g.blockEntities.get(m.k);
        if (be && be !== m.be) { for (const k of Object.keys(be)) if (!(k in m.be)) delete be[k]; Object.assign(be, m.be); } else g.blockEntities.set(m.k, m.be);
        break;
      }
      case 'time': if (Math.abs(((m.time - g.time + 36000) % 24000) - 12000) < 11960) g.time = m.time; g.dawnRestored = !!m.dawn; this.applyWeather(m.weather); break;
      case 'chat': g.ui.chat?.(m.text, m.cls || ''); break;
      case 'toast': g.ui.toast?.(m.text); break;
      case 'pong': this.rtt = performance.now() - m.c; break;
    }
  }
  onSnap(u8) {
    const g = this.game, E = g.entities;
    this.stats.snaps++;
    const r = P.decodeSnap(u8, this.snap); if (!r) return;
    for (const id of r.removed) this.dropMirror(id);
    for (const id of r.created) {
      const s = this.snap.get(id);
      if (s.kind === P.KIND.mob) { const e = this.asRemote(() => E.spawn(s.type, s.x, s.y, s.z)); if (e) { e.netId = id; e.persist = true; this.mirrors.set(id, { kind: s.kind, obj: e, target: new THREE.Vector3(s.x, s.y, s.z) }); } }
      else if (s.kind === P.KIND.drop) {
        const mesh = g.itemMesh(+s.type); mesh.scale.setScalar(0.25); E.group.add(mesh);
        const d = { id: +s.type, n: s.n, pos: new THREE.Vector3(s.x, s.y, s.z), vel: new THREE.Vector3(), w: 0.25, h: 0.25, mesh, age: 0, netId: id };
        E.drops.push(d); this.mirrors.set(id, { kind: s.kind, obj: d, target: new THREE.Vector3(s.x, s.y, s.z) });
      } else if (s.kind === P.KIND.proj) {
        const mesh = s.type === 'arrow' ? new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.06, 0.6), new THREE.MeshLambertMaterial({ color: 0x9a6a3a }))
          : new THREE.Mesh(new THREE.SphereGeometry(s.type === 'void' ? 0.4 : 0.3, 8, 6), new THREE.MeshBasicMaterial({ color: s.type === 'void' ? 0xc070ff : s.type === 'skull' ? 0x2a2622 : 0xff8020 }));
        mesh.position.set(s.x, s.y, s.z); E.group.add(mesh); this.mirrors.set(id, { kind: s.kind, obj: mesh, target: new THREE.Vector3(s.x, s.y, s.z) });
      } else if (s.kind === P.KIND.player) { this.avatars.add(id, s.type); this.mirrors.set(id, { kind: s.kind, obj: null }); }
    }
    for (const id of [...r.created, ...r.updated]) {
      const s = this.snap.get(id), mr = this.mirrors.get(id); if (!s || !mr) continue;
      if (mr.kind === P.KIND.player) { this.avatars.update(id, s); continue; }
      mr.target.set(s.x, s.y, s.z);
      const e = mr.obj;
      if (mr.kind === P.KIND.mob) { e.yaw = s.yaw; e.health = s.hp; if (s.flags & P.EF.hurt) e.hurt = Math.max(e.hurt, 2); if (s.flags & P.EF.dead) e.dead ||= 1; e.onGround = !!(s.flags & P.EF.ground); e.attackAnim = s.flags & P.EF.swing ? 8 : e.attackAnim; }
      else if (mr.kind === P.KIND.drop) e.n = s.n;
      else if (mr.kind === P.KIND.proj) { e.rotation.set(s.pitch, s.yaw, 0, 'YXZ'); }
    }
  }
  dropMirror(id) {
    const mr = this.mirrors.get(id); if (!mr) return;
    this.mirrors.delete(id);
    const E = this.game.entities, o = mr.obj;
    if (mr.kind === P.KIND.player) return this.avatars.remove(id);
    if (mr.kind === P.KIND.mob) { const i = E.list.indexOf(o); if (i >= 0) E.remove(o); }
    else if (mr.kind === P.KIND.drop) { E.group.remove(o.mesh); const i = E.drops.indexOf(o); if (i >= 0) E.drops.splice(i, 1); }
    else E.group.remove(o);
  }
  clearMirrors() { for (const id of [...this.mirrors.keys()]) this.dropMirror(id); this.snap.clear(); this.avatars.clear(); }
}
