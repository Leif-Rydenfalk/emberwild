// The world arc: the world progresses with its players (Leif: "In the beginning it's mostly still and dead
// everywhere. Then forces start rising. You as the player revive colonies and trade and kick them into life.
// And also evil starts to spread. Works in multiplayer too.").
//
// Three slow global curves, one shared arc per world (authoritative on the MP server, saved with the world):
//   stir    how awake the world is: the players' collective milestones (a home, iron, enchanting, the Ember
//           realm, the Void, a great boss) plus time played. Gates the dark powers (GATES).
//   light   revival: survivors who settle, hamlets founded or woken, trades, cleansed land, raids beaten.
//   shadow  evil spread: rises on its own as stir rises and while seats stand, from raids nobody stopped and
//           from neglect; pushed back by cleansing and by destroying outposts and seats. Each awake seat casts
//           a front (a radius of shadow) that creeps outward over the days and shrinks when it is beaten back.
// Expression is never text: the empires (src/empires) act on the gates, the sky dims under a front, corrupted
// patches creep in, dormant villages wake when a player brings them what they lack (src/empires/index.js).
// Pure logic; the live glue calls note()/hour() and reads gates(), shadowAt().

export const MILESTONES = { home: 0.06, iron: 0.1, enchant: 0.08, ember: 0.18, void: 0.12, boss: 0.25, hamlet: 0.04 };
export const TIME_STIR = { perDay: 0.01, max: 0.2 };
// the gates: empires sleep until 'wake'; raids need 'raids' and a player with a home and iron; campaigns
// (more camps, raids that do not wait for a high threat) after the Ember realm; full war after the great boss
export const GATES = { wake: 0.15, raids: 0.2, campaign: 0.45, war: 0.75 };
export const FRONT = { grow: 6, max: 1400, start: 160, beaten: 180, fall: 0 };   // blocks per hour, cap, first radius, an outpost beaten
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;

export class Arc {
  constructor() { this.reset(); }
  reset() { this.m = {}; this.by = {}; this.light = 0; this.shadow = 0; this.hours = 0; this.fronts = {}; this.counts = { settled: 0, trades: 0, revived: 0, cleansed: 0, raidsWon: 0, raidsLost: 0, spoiled: 0, outposts: 0, fallen: 0 }; this.revived = {}; }
  // a player reached a milestone (first time for the world counts; each player's own is recorded too)
  note(name, who = 'p') {
    if (!(name in MILESTONES)) return false;
    (this.by[who] ||= {})[name] = this.hours;
    if (this.m[name] !== undefined) return false;
    this.m[name] = this.hours; return true;
  }
  has(name) { return this.m[name] !== undefined; }
  get days() { return this.hours / 24; }
  stir() { let s = Math.min(TIME_STIR.max, this.days * TIME_STIR.perDay); for (const k in this.m) s += MILESTONES[k] || 0; return clamp(s, 0, 1); }
  gates() {
    const s = this.stir();
    return { stir: s, wake: s >= GATES.wake, raids: s >= GATES.raids && this.has('home') && this.has('iron'), campaign: s >= GATES.campaign && this.has('ember'), war: s >= GATES.war && this.has('boss') };
  }
  // what the players did (light) and what the dark did (shadow)
  event(kind, n = 1) {
    const c = this.counts;
    switch (kind) {
      case 'settled': c.settled += n; this.light += 0.02 * n; break;
      case 'trade': c.trades += n; this.light += 0.004 * n; break;
      case 'revived': c.revived += n; this.light += 0.06 * n; this.note('hamlet'); break;
      case 'cleansed': c.cleansed += n; this.light += 0.0006 * n; this.shadow -= 0.0008 * n; break;
      case 'raidWon': c.raidsWon += n; this.light += 0.05 * n; this.shadow -= 0.05 * n; break;
      case 'raidLost': c.raidsLost += n; this.light -= 0.03 * n; this.shadow += 0.04 * n; break;
      case 'spoiled': c.spoiled += n; this.shadow += 0.03 * n; break;
      case 'corrupted': this.shadow += 0.0003 * n; break;
      case 'outpost': c.outposts += n; this.shadow -= 0.04 * n; break;
      case 'fallen': c.fallen += n; this.shadow -= 0.2 * n; this.light += 0.05 * n; break;
    }
    this.light = clamp(this.light, 0, 1); this.shadow = clamp(this.shadow, 0, 1);
  }
  // one in-game hour: seats is [{ id, x, z, awake, fallen }]
  hour(seats = []) {
    this.hours++;
    const s = this.stir(), alive = seats.filter(e => e.awake && !e.fallen).length;
    this.shadow = clamp(this.shadow + (alive ? 0.0012 * s * Math.min(3, alive) : -0.002) - this.light * 0.0004, 0, 1);
    this.light = clamp(this.light - 0.0004, 0, 1);
    for (const e of seats) {
      const f = this.fronts[e.id] ||= { x: e.x, z: e.z, r: 0 };
      if (e.fallen) { f.r = Math.max(0, f.r - FRONT.grow * 4); continue; }
      if (!e.awake) continue;
      f.r = clamp((f.r || FRONT.start) + FRONT.grow * (0.4 + this.shadow), 0, FRONT.max);
    }
  }
  beatBack(id, by = FRONT.beaten) { const f = this.fronts[id]; if (f) f.r = Math.max(0, f.r - by); }
  // how deep in shadow a point lies (0 outside every front, up to the shadow curve at a seat)
  shadowAt(x, z) {
    let v = 0;
    for (const k in this.fronts) { const f = this.fronts[k]; if (!f.r) continue; const d = Math.hypot(x - f.x, z - f.z); if (d < f.r) v = Math.max(v, (1 - d / f.r) * (0.4 + this.shadow * 0.6)); }
    return v;
  }
  inFront(x, z) { for (const k in this.fronts) { const f = this.fronts[k]; if (f.r && Math.hypot(x - f.x, z - f.z) < f.r) return k; } return null; }
  save() { return { m: this.m, by: this.by, light: +this.light.toFixed(5), shadow: +this.shadow.toFixed(5), hours: this.hours, fronts: this.fronts, counts: this.counts, revived: this.revived }; }
  load(o) { this.reset(); if (!o) return; Object.assign(this, { m: o.m || {}, by: o.by || {}, light: o.light || 0, shadow: o.shadow || 0, hours: o.hours || 0, fronts: o.fronts || {}, revived: o.revived || {} }); Object.assign(this.counts, o.counts || {}); }
}

// a dormant village wakes when a player brings it what it lacks. needs: { bell, beds, light, food, blight }
export const REVIVE = { beds: 1, light: 3, food: 4, blight: 0 };
export function lacks(n) {
  const out = [];
  if (!n.bell) out.push('bell'); if ((n.beds || 0) < REVIVE.beds) out.push('bed'); if ((n.light || 0) < REVIVE.light) out.push('light');
  if ((n.food || 0) < REVIVE.food) out.push('food'); if ((n.blight || 0) > REVIVE.blight) out.push('cleansed ground');
  return out;
}
// count what a ruin offers around its centre: get(x, y, z); names(id) -> block name. Bounded scan.
export function villageNeeds(get, nameOf, cx, cy, cz, r = 20, dy = 6) {
  const n = { bell: null, beds: 0, light: 0, food: 0, blight: 0 };
  for (let y = cy - dy; y <= cy + dy; y++) for (let z = cz - r; z <= cz + r; z++) for (let x = cx - r; x <= cx + r; x++) {
    const b = get(x, y, z); if (b <= 0) continue;
    const nm = nameOf(b); if (!nm) continue;
    if (nm === 'hearth_bell') n.bell = [x, y, z];
    else if (/^bed_head/.test(nm)) n.beds++;
    else if (/torch|lantern|campfire|candle|^glow_lamp|chandelier/.test(nm)) n.light++;
    else if (/^farmland|^wheat|^carrot|^potato|^beetroot|^cabbage|^onion/.test(nm)) n.food++;
    else if (/^blighted_soil$|^withered_grass$/.test(nm) && Math.abs(x - cx) <= 10 && Math.abs(z - cz) <= 10) n.blight++;
  }
  return n;
}
