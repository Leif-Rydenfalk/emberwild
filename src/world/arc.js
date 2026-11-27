// The world arc: the world progresses with its players. Leif (first): "In the beginning it's mostly still and dead
// everywhere. Then forces start rising. You as the player revive colonies and trade and kick them into life. And
// also evil starts to spread. Works in multiplayer too." Leif (later, and leading): "most things should be high
// quality; I don't want this many ruins; I want complete, cozy, lived-in structures and sprawling civilizations
// with life." So the world starts ALIVE: thriving towns, held castles, living villages near and far (light starts
// high, LIGHT_BASE); the dormant and fallen part is a minority (DORMANT_SHARE, mostly in shadowed and war regions
// and far out), so waking a place is something done in particular places; the empires are threats from their
// own regions (raids, a few occupied places), never what makes the world dead.
//
// Three slow global curves, one shared arc per world (authoritative on the MP server, saved with the world):
//   stir    how awake the dark is to the players: their collective milestones (a home, iron, enchanting, the
//           Ember realm, the Void, a great boss) plus time played. Gates the dark powers (GATES).
//   light   how alive the world is: starts at LIGHT_BASE and drifts back to it; settled survivors, woken places,
//           trades, cleansed land and raids beaten raise it above.
//   shadow  evil spread, regional: rises while seats stand awake, from raids nobody stopped and corruption;
//           cleansing and destroying outposts and seats push it back. Each awake seat casts a bounded front
//           (FRONT) round its own region; outside the fronts the world is untouched.
// Expression is never text: the empires (src/empires) act on the gates, the sky dims under a front, corrupted
// patches creep in near seats, dormant places wake when a player brings what they lack (src/empires/index.js).
// Pure logic; the live glue calls note()/hour() and reads gates(), shadowAt().

// the living world: where light starts and rests; the share of places that are dormant or fallen (structures
// builder's states; this is what the arc and the villagers' wake logic assume)
export const LIGHT_BASE = 0.7, SHADOW_BASE = 0.05, DORMANT_SHARE = 0.12;
export const MILESTONES = { home: 0.06, iron: 0.1, enchant: 0.08, ember: 0.18, void: 0.12, boss: 0.25, hamlet: 0.04 };
export const TIME_STIR = { perDay: 0.01, max: 0.2 };
// the gates: empires sleep until 'wake'; raids need 'raids' and a player with a home and iron; campaigns
// (more camps, raids that do not wait for a high threat) after the Ember realm; full war after the great boss
export const GATES = { wake: 0.15, raids: 0.2, campaign: 0.45, war: 0.75 };
export const FRONT = { grow: 3, max: 700, start: 120, beaten: 180, fall: 0 };   // a seat's own region, never the whole world   // blocks per hour, cap, first radius, an outpost beaten
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;

export class Arc {
  constructor() { this.reset(); }
  reset() { this.freed = {}; this.m = {}; this.by = {}; this.light = LIGHT_BASE; this.shadow = SHADOW_BASE; this.hours = 0; this.fronts = {}; this.counts = { settled: 0, trades: 0, revived: 0, cleansed: 0, raidsWon: 0, raidsLost: 0, spoiled: 0, outposts: 0, fallen: 0 }; this.revived = {}; }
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
    this.shadow = clamp(this.shadow + (alive ? 0.0006 * s * Math.min(3, alive) : -0.002) - Math.max(0, this.light - 0.5) * 0.0008, SHADOW_BASE * 0.5, 0.8);
    this.light = clamp(this.light + (LIGHT_BASE - this.light) * 0.002 - this.shadow * 0.0002, 0.35, 1);   // the living world drifts back to itself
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
  save() { return { freed: this.freed || {}, m: this.m, by: this.by, light: +this.light.toFixed(5), shadow: +this.shadow.toFixed(5), hours: this.hours, fronts: this.fronts, counts: this.counts, revived: this.revived }; }
  load(o) { this.reset(); if (!o) return; Object.assign(this, { freed: o.freed || {}, m: o.m || {}, by: o.by || {}, light: o.light ?? LIGHT_BASE, shadow: o.shadow ?? SHADOW_BASE, hours: o.hours || 0, fronts: o.fronts || {}, revived: o.revived || {} }); Object.assign(this.counts, o.counts || {}); }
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
