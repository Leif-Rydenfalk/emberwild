// Round 4 of the realm: a festival calendar with one shared task per festival. No text, no quest log: you see the
// town gather (townlife's festival phase), hear the bell at the start, and understand by what is wanted: the things
// the festival is about, tossed on the ground by the bell or put in a chest beside it.
//
//   calendar   festivalOn(g, s, day) -> { kind, task } | null, a pure function. A town celebrates on the days the
//              villagers package already calls festival days (townlife festivalDay: a prosperous town, ~1 day in 6,
//              the same seed index.js uses, so the crowd and the task agree); which festival it is follows from the
//              day and the town's own seed: sowing (seeds, bread), midsummer (torches, logs, coal), harvest (the
//              biggest pumpkin, wheat piled at the square), lamp night (candles, lanterns), the dead (food for the graves).
//   the task   ONE per festival day per town: `need` points of the festival's things (a pumpkin is worth 4, a loaf 2,
//              a torch 1 ...) piled at the bell. The town carries from its own stock (econ.stock) through the day, up
//              to TOWN_SHARE of it; the rest is yours: items dropped within DROP_R of the bell, or in a chest within
//              CHEST_R of it (the festival chest, any chest beside the bell), are taken and counted.
//   the feast  when the pile is full: a bell, the folk near the bell are fed (SERVICES.food.shareFeast, the kitchen's
//              feast), the town's joy and prosperity rise, your standing rises once (deed 'gift'), and a small gift
//              lands at the bell if you gave. Unfinished by dusk it is just a thin festival.
//   cost       one pass over the settlements near you every EVERY ticks; only a town on its festival day does any work
//              (a handful of block reads and a short list walk). Per-town state is one small record, pruned daily.
//   save       { tasks }: system 'realm_festivals'.
import { system, SERVICES } from '../registry.js';
import { festivalDay } from '../villagers/townlife.js';
import { BY_NAME as B } from '../blocks.js';
import { deed } from './standing.js';

export const FEST = { every: 40, nearR: 96, dropR: 5, chestR: 3, townShare: 0.6, from: 3000, to: 11500, until: 14000, joy: 0.05, minNeed: 8, maxNeed: 60 };
const KEYS = ['sowing', 'midsummer', 'harvest', 'lamp', 'dead'];
// what each festival asks for: item name -> points, and the town's goods it carries from its stock
const WANT = {
  sowing: { items: { wheat_seeds: 1, wheat: 1, bread: 2, carrot: 1, potato: 1 }, goods: ['wheat', 'bread'], gift: ['carrot', 3] },
  midsummer: { items: { torch: 1, coal: 1, oak_log: 1, stick: 0.5 }, goods: ['log', 'torch', 'coal'], gift: ['torch', 8] },
  harvest: { items: { pumpkin: 4, wheat: 1, bread: 2, apple: 1, carrot: 1, potato: 1, pumpkin_pie: 4 }, goods: ['wheat', 'bread'], gift: ['pumpkin_pie', 2] },
  lamp: { items: { candle: 2, lantern: 3, torch: 1 }, goods: ['torch', 'glow'], gift: ['candle', 4] },
  dead: { items: { bread: 2, pumpkin_pie: 4, apple: 1, cooked_meat: 2, mushroom_stew: 3 }, goods: ['meal', 'bread'], gift: ['cookie', 6] },
};
// ids by item name once, so the per-tick walk compares numbers
const POINTS = {};
for (const k of KEYS) { POINTS[k] = new Map(); for (const n in WANT[k].items) if (B[n]) POINTS[k].set(B[n], WANT[k].items[n]); }

export const FS = { tasks: {} };   // settlement id -> { day, kind, need, got, town, you, done, rang, bx, by, bz }
export function resetFestivals() { FS.tasks = {}; }

export const townSeed = s => (s.id.length * 977 + (s.vx?.townSite?.id | 0)) | 0;
const prosperityOf = s => s.vx?.prosperity ?? s.vx?.econ?.prosperity ?? 0;
const dayOf = g => Math.floor((g.ticks | 0) / 24000);
// the points one festival asks of a town of `pop` people
export const needFor = pop => Math.max(FEST.minNeed, Math.min(FEST.maxNeed, Math.round((pop || 0) * 1.0)));

// the festival a settlement keeps on `day`, or null. Pure: nothing is written.
export function festivalOn(g, s, day = dayOf(g)) {
  if (!s || !s.vx) return null;
  const seed = townSeed(s);
  if (!festivalDay(seed, day, prosperityOf(s))) return null;
  const kind = KEYS[(((day + (seed >>> 3)) % KEYS.length) + KEYS.length) % KEYS.length];
  return { kind, task: { need: needFor(s.vx.econ?.pop), items: Object.keys(WANT[kind].items), goods: WANT[kind].goods.slice() } };
}

const at = (s) => { const c = s.vx?.townSite?.centre || s.bell; return { x: c[0], y: c[1], z: c[2] }; };
function taskFor(g, s, day) {
  const cur = FS.tasks[s.id];
  if (cur && cur.day === day) return cur;
  const f = festivalOn(g, s, day); if (!f) return null;
  const b = s.bell || at(s), t = FS.tasks[s.id] = { day, kind: f.kind, need: f.task.need, got: 0, town: 0, you: 0, done: 0, rang: 0, bx: b[0], by: b[1], bz: b[2] };
  return t;
}

// the town carries from its own stock, a unit a pass, in step with the day (so the pile grows while folk gather)
function townCarry(s, t, time) {
  const E = s.vx?.econ; if (!E || !E.stock) return;
  const frac = Math.max(0, Math.min(1, (time - FEST.from) / (FEST.to - FEST.from)));
  const cap = Math.floor(t.need * FEST.townShare * frac);
  const goods = WANT[t.kind].goods;
  while (t.town < cap && t.got < t.need) {
    let best = null; for (const k of goods) if ((E.stock[k] || 0) >= 1 && (!best || E.stock[best] < E.stock[k])) best = k;
    if (!best) return;
    E.stock[best] -= 1; t.town++; t.got++;
  }
}
// your items: drops near the bell and chests beside it; returns the points taken
function takeYours(g, t) {
  const pts = POINTS[t.kind]; let got = 0;
  const room = () => t.need - t.got;
  const drops = g.entities?.drops;
  if (drops) for (let i = 0; i < drops.length && room() > 0; i++) {
    const d = drops[i]; if (!d || d.n <= 0 || d._gone || d.extra?.ench) continue;
    const p = pts.get(d.id); if (!p) continue;
    if (Math.abs(d.pos.x - t.bx - 0.5) > FEST.dropR || Math.abs(d.pos.z - t.bz - 0.5) > FEST.dropR || Math.abs(d.pos.y - t.by) > 4) continue;
    const k = Math.min(d.n, Math.max(1, Math.ceil(room() / p)));
    d.n -= k; got += k * p; t.got += k * p;
  }
  if (g.blockEntities && g.world && B.chest !== undefined && room() > 0) {
    const R = FEST.chestR;
    for (let y = t.by - 1; y <= t.by + 1 && room() > 0; y++) for (let z = t.bz - R; z <= t.bz + R && room() > 0; z++) for (let x = t.bx - R; x <= t.bx + R && room() > 0; x++) {
      if (g.world.get(x, y, z) !== B.chest) continue;
      const be = g.blockEntities?.get?.(g.beKey?.(x, y, z)) || null; if (!be?.items) continue;   // never creates one
      for (let i = 0; i < be.items.length && room() > 0; i++) {
        const s = be.items[i]; if (!s || !(s.n > 0) || s.ench) continue;
        const p = pts.get(s.id); if (!p) continue;
        const k = Math.min(s.n, Math.max(1, Math.ceil(room() / p)));
        s.n -= k; if (s.n <= 0) be.items[i] = null;
        got += k * p; t.got += k * p;
      }
    }
  }
  t.you += got; return got;
}
function ring(g, t, color) {
  g.audio?.sfx?.('bell', { pos: { x: t.bx + 0.5, y: t.by + 1, z: t.bz + 0.5 } });
  g.particles?.burst?.(t.bx + 0.5, t.by + 3, t.bz + 0.5, color, 24, 0.2);
}
// the pile is full: the feast, the joy, your standing, the gift
export function finish(g, s, t) {
  if (t.done) return false; t.done = 1;
  const E = s.vx?.econ;
  ring(g, t, 0xffd890);
  try { SERVICES.food?.shareFeast?.(g, t.bx, t.by, t.bz, { effects: [], soul: { pol: 1 } }, { name: 'festival ' + t.kind }); } catch (e) { /* the kitchen is optional */ }
  if (E) { E.prosperity = Math.min(1, (E.prosperity || 0) + FEST.joy); E.feasts = (E.feasts || 0) + 1; }
  if (t.you > 0) {
    try { deed(g, 'gift', Math.min(20, Math.max(1, Math.round(t.you / 2))), { x: t.bx, z: t.bz }); } catch (e) { /* standing is optional */ }
    const [name, n] = WANT[t.kind].gift;
    if (B[name] !== undefined) g.entities?.dropItem?.(B[name], n, t.bx + 0.5, t.by + 1.2, t.bz + 0.5);
  }
  g.events?.emit?.('realm', 'festival', { id: s.id, kind: t.kind, you: t.you, town: t.town, x: t.bx, z: t.bz });
  return true;
}

// one pass: the towns near you on their festival day
export function tickFestivals(g) {
  const sets = g.folk?.state?.settlements, p = g.player?.pos; if (!sets || !p) return 0;
  const day = dayOf(g), time = (g.time | 0) % 24000; let n = 0;
  for (const id in sets) {
    const s = sets[id], E = s.vx?.econ; if (!E || E.state === 'fallen') continue;
    const b = s.bell || at(s); if (Math.abs(b[0] - p.x) > FEST.nearR || Math.abs(b[2] - p.z) > FEST.nearR) continue;
    const old = FS.tasks[id];
    if (time < FEST.from || time > FEST.until) { if (old && old.day < day) delete FS.tasks[id]; continue; }
    const t = taskFor(g, s, day); if (!t || t.done) continue;
    n++;
    if (!t.rang) { t.rang = 1; ring(g, t, 0xff9a40); }   // dawn of the festival: the bell
    if (time <= FEST.to) townCarry(s, t, time);
    takeYours(g, t);
    if (t.got >= t.need) finish(g, s, t);
  }
  return n;
}

export const festivalsSystem = system({
  name: 'realm_festivals',
  tick(g) { if ((g.ticks | 0) % FEST.every === 0) tickFestivals(g); },
  save() { return { v: 1, tasks: FS.tasks }; },
  load(o) { resetFestivals(); if (o?.v === 1 && o.tasks) for (const id in o.tasks) FS.tasks[id] = { ...o.tasks[id] }; },
});
