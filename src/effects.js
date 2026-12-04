// Status effects on the player and on mobs (e.fx): timed, levelled, shown only as small glyphs (no words).
// Owner: WP4 (alchemy). Pure module: no document, no three.js. The same class serves the player (p.game, max
// health 20) and mobs (e.def.health, e.def.burns/undead). Instant kinds (heal, harm, saturation) never sit
// in `on`; they act inside add(). Readers: player.js (speedMul, hurtMul, jumpAdd), main.js (damageAdd, digMul).
import { HOOKS } from './registry.js';   // effectAdd: the place field lengthens matching effects a little (src/magic/aura.js)
export const EFFECTS = {
  swift: { glyph: 'ᛖ', color: '#7ae0ff' },          // movement speed
  slow: { glyph: 'ᛁ', color: '#6a7a9a', bad: true },
  haste: { glyph: 'ᚺ', color: '#ffd84a' },          // mining speed
  weary: { glyph: 'ᚾ', color: '#4a4230', bad: true }, // mining weariness (elder guardians)
  might: { glyph: 'ᛏ', color: '#ff5a3a' },          // melee damage
  ward: { glyph: 'ᛉ', color: '#c0c0d8' },           // damage resistance
  leap: { glyph: 'ᛃ', color: '#8aff6a' },           // jump height
  mend: { glyph: 'ᛗ', color: '#ff7ab0' },           // regeneration
  decay: { glyph: 'ᛞ', color: '#2a2a2a', bad: true }, // withering damage over time (can kill)
  glow: { glyph: 'ᛊ', color: '#fff0a0' },
  night_sight: { glyph: 'ᛜ', color: '#3a4aff' },
  water_breath: { glyph: 'ᛚ', color: '#2e8ad0' },
  fire_ward: { glyph: 'ᚦ', color: '#e8902a' },
  invis: { glyph: 'ᛇ', color: '#a8b0c8' },
  poison: { glyph: 'ᛈ', color: '#5a9a2a', bad: true }, // damage over time, never below one heart-half
  weakness: { glyph: 'ᚹ', color: '#585a60', bad: true },
  slow_fall: { glyph: 'ᚠ', color: '#f0e8d8' },
  levitation: { glyph: 'ᚨ', color: '#d8d0ff', bad: true },
  hunger: { glyph: 'ᚢ', color: '#6a7a3a', bad: true },
  nausea: { glyph: 'ᛢ', color: '#7a9a3a', bad: true },  // the view sways and swims (rotten flesh; src/mobs/horror.js draws it)
  blindness: { glyph: 'ᛒ', color: '#20202a', bad: true },
  gloom: { glyph: 'ᛟ', color: '#101018', bad: true },  // darkness pulses (deep-dark hunter)
  absorption: { glyph: 'ᚷ', color: '#f0c030' },     // golden extra hearts, eaten first
  luck: { glyph: 'ᚱ', color: '#40c060' },
  grateful: { glyph: 'ᛦ', color: '#f5c85c', good: true }, // villagers' trading blessing after a witnessed rescue
  hero: { glyph: 'ᛨ', color: '#ffe07a', good: true },     // hero of the settlement after winning a raid
  omen: { glyph: 'ᛝ', color: '#5a2a3a', bad: true }, // raid omen (WP5 reads it)
  heal: { glyph: 'ᛡ', color: '#ff3a5a', instant: true },
  harm: { glyph: 'ᛣ', color: '#5a1020', instant: true, bad: true },
  saturation: { glyph: 'ᛠ', color: '#f86a3a', instant: true },
};
export const EFFECT_KEYS = Object.keys(EFFECTS);
// poison kinds and their danger: the level (I, II, III...) sets the rate like classic (one half-heart every
// 25 >> (level - 1) ticks); the kind sets how far it can take you. Classic poison is 'venom': never below half a
// heart. 'sour' (spoiled food, mild plants) stops at three hearts; 'blight' (bog brews) bites a third faster;
// 'deathcap' (rare, the deadliest things) can kill, like wither.
export const POISON_KINDS = {
  sour:     { floor: 6, rate: 1,   danger: 1 },
  venom:    { floor: 1, rate: 1,   danger: 2 },
  blight:   { floor: 1, rate: 1.5, danger: 3 },
  deathcap: { floor: 0, rate: 1,   danger: 4 },
};
export const poisonEvery = (level, kind = 'venom') => Math.max(1, Math.round((25 >> Math.min(5, Math.max(0, level - 1))) / (POISON_KINDS[kind]?.rate || 1)));
// classic difficulty scaling of a melee hit's effects (cave spider poison: none on easy, 7 s normal, 15 s hard)
export function hitFx(target, onHit, diff = 'normal') {
  if (!onHit || !target?.fx) return;
  for (const [n, a] of Object.entries(onHit)) {
    const [l, t, kind] = a;
    if (n === 'poison') { if (diff === 'easy' || diff === 'peaceful') continue; target.fx.add(n, l, diff === 'hard' ? Math.round(t * 15 / 7) : t, kind); }
    else target.fx.add(n, l, t);
  }
}
// filled by the alchemy system every tick so mob effects can reach the game (kill, particles)
export const FX_CTX = { game: null };

const FIRE_CAUSES = new Set(['lava', 'burn', 'fire', 'magma']);
export const isUndead = d => !!(d && (d.undead || d.burns || /skeleton|bone|mire|drowned|husk/.test(d.name || d.display || '')));

export class Effects {
  constructor(p) { this.p = p; this.on = {}; this.absorb = 0; }
  get mob() { return !!this.p?.def; }
  maxHealth() { return this.p?.maxHealth || this.p?.def?.health || 20; }
  undead() { return this.mob && isUndead(this.p.def); }
  add(name, level = 1, ticks = 200, kind) {
    level = Math.max(1, level | 0);
    const def = EFFECTS[name];
    if (def?.instant) { this.instant(name, level, 1); return; }
    if (name === 'absorption') this.absorb = Math.max(this.absorb, 4 * level);
    for (const f of HOOKS.effectAdd) { const t = f(this.p, name, level, ticks); if (t !== undefined) { ticks = t; break; } }
    const cur = this.on[name];
    if (!cur || cur.level < level || (cur.level === level && cur.t < ticks)) { this.on[name] = { level, t: Math.max(1, ticks | 0) }; if (name === 'poison' && kind && POISON_KINDS[kind] && kind !== 'venom') this.on[name].kind = kind; }
    else if (name === 'poison' && kind && (POISON_KINDS[kind]?.danger || 0) > (POISON_KINDS[cur.kind || 'venom']?.danger || 0)) cur.kind = kind;
  }
  // instant effects; `scale` 0..1 comes from splash distance
  instant(name, level, scale = 1) {
    const p = this.p; if (!p) return;
    let kind = name;
    if (this.undead() && (name === 'heal' || name === 'harm')) kind = name === 'heal' ? 'harm' : 'heal';
    const amt = Math.max(0, (4 << (level - 1)) * scale);
    if (kind === 'heal') p.health = Math.min(this.maxHealth(), p.health + amt);
    else if (kind === 'harm') this.hurt(6 * (1 << (level - 1)) * scale, 'magic');   // 3 hearts at I, 6 at II
    else if (kind === 'saturation' && p.food !== undefined) { p.food = Math.min(20, p.food + level); p.saturation = Math.min(p.food, (p.saturation || 0) + 2 * level); }
  }
  hurt(n, cause = 'magic') {
    const p = this.p; if (!p || n <= 0) return;
    if (this.mob) {
      const g = FX_CTX.game;
      if (g?.entities?.damage) { p.hurt = 0; g.entities.damage(p, n, null, 0); }
      else { p.health -= n; if (p.health <= 0) p.dead = 1; }
    } else if (p.hurt) { p.invuln = 0; p.hurt(n, cause); }
    else p.health = Math.max(0, p.health - n);
  }
  level(name) { return this.on[name]?.level || 0; }
  has(name) { return !!this.on[name]; }
  remove(name) { delete this.on[name]; if (name === 'absorption') this.absorb = 0; }
  clear() { this.on = {}; this.absorb = 0; }
  // the cure-all (milk analog): everything goes, good and bad
  cure() { const had = Object.keys(this.on).length; this.clear(); return had; }
  tick(game) {
    const p = this.p; if (!p) return;
    const g = game || p.game || FX_CTX.game, t = g?.ticks ?? 0, max = this.maxHealth();
    for (const [n, e] of Object.entries(this.on)) {
      const L = e.level;
      if (n === 'mend' && !this.undead() && p.health < max && t % Math.max(1, 50 >> (L - 1)) === 0) p.health = Math.min(max, p.health + 1);
      if (n === 'decay' && t % Math.max(1, 40 >> (L - 1)) === 0) { if (this.mob) this.tickDamage(1, true); else if (p.health > 1) { p.health = Math.max(0.5, p.health - 1); p.hurtTime = 6; } }
      if (n === 'poison' && !this.undead() && t % poisonEvery(L, e.kind) === 0) {
        const floor = POISON_KINDS[e.kind || 'venom']?.floor ?? 1;
        if (floor <= 0) { if (this.mob || !p.hurt) this.tickDamage(1, true); else this.hurt(1, 'poison'); }
        else if (p.health > floor) { this.tickDamage(Math.min(1, p.health - floor), false); if (!this.mob) p.hurtTime = 6; }
      }
      if (n === 'hunger' && p.exhaustion !== undefined) p.exhaustion += 0.005 * L;
      if (n === 'water_breath' && p.air !== undefined) p.air = Math.max(p.air, 300);
      if (n === 'slow_fall' && p.vel) { if (p.vel.y < -0.05) p.vel.y = -0.05; if (p.fallStart !== undefined && p.fallStart !== null) p.fallStart = p.pos.y; }
      if (n === 'levitation' && p.vel) { p.vel.y = 0.05 * L + 0.08; if (p.fallStart !== undefined) p.fallStart = null; }
      if (n === 'fire_ward' && this.mob && p.burn) p.burn = 0;
      if (--e.t <= 0) this.remove(n);
    }
  }
  tickDamage(n, canKill) {
    const p = this.p;
    if (!canKill) n = Math.min(n, p.health - 1);
    if (n <= 0) return;
    p.health -= n;
    if (this.mob) { p.hurt = Math.max(p.hurt || 0, 4); if (p.health <= 0) { const g = FX_CTX.game; p.health = 0; if (g?.entities?.kill && !p.dead) g.entities.kill(p); else p.dead = 1; } }
  }
  // ---- multipliers read by movement, mining, combat ----
  speedMul() { return Math.max(0, (1 + 0.2 * this.level('swift')) * (1 - 0.15 * this.level('slow'))); }
  digMul() { const w = this.level('weary'); return (1 + 0.2 * this.level('haste')) * (w ? 0.3 ** Math.min(4, w) : 1); }
  // base = the attack's damage before effects; with it the result never takes damage below zero
  damageAdd(base) { const v = 3 * this.level('might') - 4 * this.level('weakness'); return base === undefined ? v : Math.max(-base, v); }
  // cause-aware: fire ward cancels lava/fire; ward is 20% per level
  hurtMul(cause) { if (cause && this.level('fire_ward') && FIRE_CAUSES.has(cause)) return 0; return Math.max(0, 1 - 0.2 * this.level('ward')); }
  // golden hearts eat damage first: returns what is left for health
  absorbDamage(dmg) { if (!this.absorb || dmg <= 0) return dmg; const k = Math.min(this.absorb, dmg); this.absorb -= k; if (this.absorb <= 0) this.remove('absorption'); return dmg - k; }
  // one call for player.hurt: multipliers then absorption
  filterDamage(amount, cause) { return this.absorbDamage(amount * this.hurtMul(cause)); }
  jumpAdd() { return 0.1 * this.level('leap'); }
  luck() { return this.level('luck'); }
  hidden() { return this.level('invis') > 0; }
  sightMul() { return this.level('blindness') ? 0.08 : this.level('gloom') ? 0.25 : 1; }   // fog distance factor
  nightSight() { return this.level('night_sight') ? 1 : 0; }
  serialize() { return { ...this.on, _abs: this.absorb || undefined }; }
  load(o) { this.on = { ...(o || {}) }; this.absorb = this.on._abs || 0; delete this.on._abs; }
}
