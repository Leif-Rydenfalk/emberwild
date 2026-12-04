// Player: fixed 20 TPS movement physics (walk, sprint, sneak edge-guard, jump, swim, climb, fly),
// survival stats and inventory.
import { normalizeGive } from './itemprops.js';
import { defenceMul } from './magic/wire.js';   // deep-property defence axis (lazy WASM, neutral until loaded)
import * as THREE from '../vendor/three.module.js';
import { BLOCKS, ITEMS, BY_NAME } from './blocks.js';
import { move, boxFree } from './physics.js';
import { Effects } from './effects.js';
import * as BAL from './balance.js';   // armour formula, damage causes armour ignores
import { statDef, migrateMaterial } from './materials.js';   // per-stack material stats (durability, armour toughness)
import { canMerge, mixInto, tailCopy } from './magic/essence.js';   // similar stacks always bundle, each item keeps its essence
import { dishJoins, joinDish, freeContainer } from './stacking.js';   // dishes of one kind stack whatever their recipe (one profile per portion)
import { HOOKS } from './registry.js';
import { isAquatic, isWaterlogged } from './fluids.js';   // water cells: aquatic plants and waterlogged blocks hold water too   // parity hooks: riding/gliding movement, shield blocking
import { waterSpeedMul, protectionReduction, wearChance, brambleDamage, airBonusTicks, soulSpeedMul, sneakSpeedMul, burnTimeMul, migrateStacks } from './enchant.js';
import { knockFrom } from './systems/parity/ai/knock.js';
import { coldStep, coldSlow, shelteredAt, frostOverlay, COLD, COLD_MSG } from './systems/cold.js';
import { precipAt } from './weather.js';
import { strideAdvance } from './audio/gait.js';   // the step cadence by speed (pure)

// which liquid a block is: flowing levels carry def.fluid, the base water and lava blocks fall back to their name
const fluidOf = d => d?.fluid || (d?.liquid ? d.name : null);

// Vault (Leif 2026-12-01 144240: "as a player you should be able to parkour vault over fences by jumping and walking
// into them with an animation."): jumping forward into something a jump cannot clear (taller than minH: fences, walls,
// closed gates stand 1.5) but no taller than maxH, thin enough to land past it within `reach`, with room for the body
// over it and on the far side, lifts the player over in `ticks` ticks (20 TPS: 0.4 s; `rise` of them straight up, the
// rest across). Never when sneaking, flying, swimming, climbing or riding; a 1-block step stays a plain jump (vanilla).
export const VAULT = { ticks: 8, rise: 4, minH: 1.25, maxH: 1.5, reach: 1.25 };

// saturation modifier per food: saturation gained = hunger * modifier * 2 (never above the hunger bar)
export const SATURATION = { bread: 0.6, apple: 0.3, raw_meat: 0.3, cooked_meat: 0.8, raw_chicken: 0.3, cooked_chicken: 0.6, golden_apple: 1.2 };

// a safety net under any corner of the feet catches the fall
const onNet = (world, p) => [[0, 0], [0.29, 0.29], [-0.29, 0.29], [0.29, -0.29], [-0.29, -0.29]].some(([dx, dz]) => BLOCKS[world.get(Math.floor(p.x + dx), Math.floor(p.y - 0.02), Math.floor(p.z + dz))]?.noFall);
export class Player {
  constructor(game) {
    this.game = game;
    this.pos = new THREE.Vector3(0, 80, 0);
    this.prev = this.pos.clone();
    this.vel = new THREE.Vector3();
    this.yaw = 0; this.pitch = 0;
    this.w = 0.6; this.h = 1.8;
    this.onGround = false; this.sneak = false; this.sprint = false; this.flying = false;
    this.inWater = false; this.inLava = false; this.headInWater = false;
    this.health = 20; this.food = 20; this.saturation = 5; this.exhaustion = 0; this.air = 300;
    this.xp = 0; this.level = 0; this.fallStart = null; this.hurtTime = 0; this.invuln = 0;
    // seen: every thing ever held (the recipe book unlocks by it)
    this.inv = new Array(36).fill(null); this.armor = new Array(4).fill(null); this.offhand = [null]; this.known = new Set(); this.tales = new Set(); this.seen = new Set(); this.recipesDone = null; this.recipesNew = new Set(); this.tried = { eat: new Set(), hit: new Set(), wear: new Set(), dig: new Set() }; this.knownEnch = new Set();       // recipes learned by crafting them once
    this.sel = 0; this.mode = 'survival';
    this.walkDist = 0; this.prevWalk = 0; this.stepPhase = 0; this.prevStep = 0; this.bob = 0;
    this.jumpCd = 0; this.lastSpace = -1; this.regenTimer = 0; this.starveTimer = 0;
    this.spawn = null; this.portalTime = 0; this.portalCooldown = 0; this.dead = false;
    this.fx = new Effects(this);
  }
  get eye() { return this.pose === 'crawl' ? 0.4 : this.sneak && !this.flying ? 1.27 : 1.62; }   // pose: set by the parity crawl/swim hook
  held() { return this.inv[this.sel]; }
  heldDef() { const s = this.held(); return s ? ITEMS[s.id] : null; }

  give(id, n = 1, extra) {
    { const a = normalizeGive(id, extra); if (a) { id = a.id; extra = a.extra; } }   // an old variant id (blessed_bread) arrives as the kind with its property (src/itemprops.js)
    const def = ITEMS[id];
    if (!def) return n;
    const max = def.maxStack || 64;
    // stackables merge whatever their essence and keep each item's own (stack.units); other extras must match.
    // `src` is what is given: n items, its extras, its own run list when it carries one (a drop of a mixed stack)
    const src = Object.assign({}, extra || {}, { id, n });
    if (max > 1) for (let i = 0; i < 36 && src.n > 0; i++) {
      const s = this.inv[i];
      if (s && s.id === id && !s.ench && s.n < max && canMerge(s, src)) { const k = Math.min(src.n, max - s.n); mixInto(s, src, k); s.n += k; src.n -= k; }
      else if (s && s.n < max && dishJoins(s, src)) joinDish(s, src, Math.min(src.n, max - s.n));
    }
    for (let i = 0; i < 36 && src.n > 0; i++) {
      if (!this.inv[i]) { const k = Math.min(src.n, max); this.inv[i] = tailCopy(src, k); if (def.durability && !this.inv[i].dmg) this.inv[i].dmg = 0; src.n -= k; }
    }
    this.game.ui?.refresh();
    return src.n;
  }
  // things inside carried containers count too (Leif: arrows from a quiver, paying from a purse); loose stacks are
  // used first, then the containers' contents from the top; an emptied free container unwraps
  count(id) { let c = 0; const walk = (s) => { if (!s) return; if (Array.isArray(s.items)) s.items.forEach(walk); else if (s.id === id) c += s.n; }; for (const s of this.inv) walk(s); return c; }
  take(id, n) {
    for (let i = 35; i >= 0 && n > 0; i--) { const s = this.inv[i]; if (s && s.id === id && !s.items) { const k = Math.min(n, s.n); s.n -= k; n -= k; if (!s.n) this.inv[i] = null; } }
    const from = (box) => { for (let j = box.items.length - 1; j >= 0 && n > 0; j--) { const x = box.items[j]; if (Array.isArray(x.items)) { from(x); if (!x.items.length && freeContainer(x)) box.items.splice(j, 1); } else if (x.id === id) { const k = Math.min(n, x.n); x.n -= k; n -= k; if (!x.n) box.items.splice(j, 1); } } };
    for (let i = 35; i >= 0 && n > 0; i--) { const s = this.inv[i]; if (s && Array.isArray(s.items)) { from(s); if (!s.items.length && freeContainer(s)) this.inv[i] = null; } }
    this.game.ui?.refresh();
  }
  // one unit of `id` out of the inventory with all its data (essence, freshness, lore), loose stacks first, then
  // out of bundles, pouches, baskets and book stacks (the recipe book fills the grid with it); null when there is none.
  // Enchanted stacks are never taken (they are kept for their owner to place by hand).
  takeOne(id) {
    for (let i = 35; i >= 0; i--) { const s = this.inv[i]; if (s && s.id === id && !s.items && !s.ench) { const u = tailCopy(s, 1); s.n--; if (!s.n) this.inv[i] = null; return u; } }
    const from = (box) => {
      for (let j = box.items.length - 1; j >= 0; j--) {
        const x = box.items[j]; if (!x) continue;
        if (Array.isArray(x.items)) { const u = from(x); if (u) { if (!x.items.length && freeContainer(x)) box.items.splice(j, 1); return u; } }
        else if (x.id === id && !x.ench) { const u = tailCopy(x, 1); x.n--; if (!x.n) box.items.splice(j, 1); return u; }
      }
      return null;
    };
    for (let i = 35; i >= 0; i--) { const s = this.inv[i]; if (s && Array.isArray(s.items)) { const u = from(s); if (u) { if (!s.items.length && freeContainer(s)) this.inv[i] = null; return u; } } }
    return null;
  }
  consumeHeld(n = 1) {
    if (this.mode === 'creative') return;
    const s = this.held(); if (!s) return;
    s.n -= n; if (s.n <= 0) this.inv[this.sel] = null;
    this.game.ui?.refresh();
  }
  damageHeld(n = 1) {
    if (this.mode === 'creative') return;
    const s = this.held(); const d = s && statDef(s);
    if (!d || !d.durability) return;
    if (Math.random() >= wearChance(s, false)) return;   // Endurance
    s.dmg = (s.dmg || 0) + n;
    if (s.dmg >= d.durability) { this.inv[this.sel] = null; this.game.audio.play('hit'); this.game.ui.toast(`${d.display} broke`); }
    this.game.ui?.refresh();
  }
  armorPoints() { let p = 0; for (const a of this.armor) if (a) p += statDef(a).armor.points; return p; }
  armorToughness() { let t = 0; for (const a of this.armor) if (a) t += statDef(a).armor.toughness || 0; return t; }
  knockResist() { let k = 0; for (const a of this.armor) if (a) k += statDef(a).armor.knockResist || 0; return Math.min(1, k); }

  // attacker: the mob (or projectile owner) that dealt the hit, for Bramblehide
  hurt(amount, cause = 'damage', from, attacker) {
    if (this.mode === 'creative' || this.dead || this.invuln > 0) return false;
    for (const h of HOOKS.playerHurt) { const r = h(this, amount, cause, from, attacker); if (r !== undefined) amount = r; if (amount <= 0) return false; }   // shield
    // classic order: armour (points and toughness) on the raw hit, then Resistance, then protection EPF, then
    // absorption. Mobs past danger 1 hit harder (dmgMul set at spawn, balance.js dangerMul).
    let dmg = amount * (attacker?.dmgMul || 1);
    if (!BAL.ARMOR_BYPASS.has(cause)) {
      dmg = BAL.armorReduce(dmg, this.armorPoints(), this.armorToughness()) / defenceMul(this.armor);
      for (const a of this.armor) if (a) this.tried.wear.add(a.id);
      const wear = BAL.armorWear(amount);
      for (let i = 0; i < 4; i++) { const a = this.armor[i]; if (a && Math.random() < wearChance(a, true)) { a.dmg = (a.dmg || 0) + wear; if (a.dmg >= statDef(a).durability) this.armor[i] = null; } }
    }
    dmg *= this.fx.hurtMul(cause);
    dmg *= 1 - protectionReduction(this.armor, cause);   // Warding, Emberward, Blastward, Shaftward, Featherstep
    if (attacker && attacker !== this && attacker.def && !attacker.dead) {   // Bramblehide returns part of a hit
      const back = brambleDamage(this.armor);
      if (back) { this.game.entities.damage(attacker, back, this.pos, 0.2); for (const a of this.armor) if (a?.ench?.bramblehide) a.dmg = (a.dmg || 0) + 2; }
    }
    dmg = this.fx.absorbDamage(dmg);
    this.health -= dmg; this.hurtTime = 10; this.invuln = 10; this.exhaustion += 0.1;
    if (from) knockFrom(this, from, BAL.PLAYER_KNOCKBACK, this.knockResist());   // classic knockback (src/systems/parity/ai/knock.js)
    this.game.audio.play('hurt');
    this.game.ui.hurtFlash();
    if (this.health <= 0 && cause !== 'void' && this.useKnot()) return true;
    if (this.health <= 0) { this.health = 0; this.game.onDeath(cause); }
    return true;
  }
  // an undying knot in either hand is used up instead of dying
  useKnot() {
    const knot = BY_NAME.undying_knot; if (!knot) return false;
    if (this.offhand[0]?.id === knot) this.offhand[0] = null;
    else if (this.held()?.id === knot) { const s = this.held(); if (--s.n <= 0) this.inv[this.sel] = null; }
    else return false;
    this.health = 1; this.fx.clear();
    this.fx.add('mend', 2, 900); this.fx.add('absorption', 2, 100); this.fx.add('fire_ward', 1, 800);
    if (this.game.particles?.glints) { this.game.particles.glints(this.pos.x, this.pos.y + 1, this.pos.z, 0xf0d890, 10, 0.6); this.game.particles.burst(this.pos.x, this.pos.y + 1, this.pos.z, 0xc8a850, 10, 0.2); } else this.game.particles?.burst(this.pos.x, this.pos.y + 1, this.pos.z, 0xf0d040, 40, 0.3);   // the totem: a few gold glints, never confetti
    this.game.audio.play('level'); this.game.events?.emit('flag', 'undying');
    this.game.ui?.refresh(); this.game.ui.lastStats = null;
    return true;
  }
  addXp(n) {
    this.xp += n;
    let need = this.xpNeed();
    while (this.xp >= need) { this.xp -= need; this.level++; need = this.xpNeed(); this.game.audio.play('level'); }
    this.game.audio.play('xp');
  }
  // classic: spending levels (enchanting, anvil, crafting enchanted things) keeps the bar's progress as a share
  spendLevels(n) { n = Math.max(0, Math.min(this.level, n | 0)); if (!n) return; const f = this.xp / this.xpNeed(); this.level -= n; this.xp = Math.floor(f * this.xpNeed()); }
  xpNeed() { return this.level < 16 ? 2 * this.level + 7 : this.level < 31 ? 5 * this.level - 38 : 9 * this.level - 158; }

  blockAt(dx, dy, dz) { return this.game.world.get(this.pos.x + dx, this.pos.y + dy, this.pos.z + dz); }

  tick(input) {
    const world = this.game.world;
    this.prev.copy(this.pos); this.prevWalk = this.walkDist; this.prevStep = this.stepPhase || 0;
    if (this.dead) return;
    if (this.hurtTime > 0) this.hurtTime--;
    if (this.invuln > 0) this.invuln--;
    if (this.jumpCd > 0) this.jumpCd--;
    const creative = this.mode === 'creative';
    const feet = BLOCKS[Math.max(0, this.blockAt(0, 0.1, 0))], body = BLOCKS[Math.max(0, this.blockAt(0, 0.9, 0))];
    const head = BLOCKS[Math.max(0, this.blockAt(0, this.eye, 0))];
    const wet = (d, dy) => fluidOf(d) === 'water' || isAquatic(d) || (!d?.liquid && isWaterlogged(this.game, Math.floor(this.pos.x), Math.floor(this.pos.y + dy), Math.floor(this.pos.z)));
    this.inWater = wet(feet, 0.1) || wet(body, 0.9);
    this.inLava = fluidOf(feet) === 'lava' || fluidOf(body) === 'lava';
    this.headInWater = wet(head, this.eye);
    const climbing = feet.climb || body.climb;
    for (const h of HOOKS.playerMove) if (h(this, input) === true) { this.vault = null; this.survival(); return; }   // riding, gliding (src/systems/parity)
    if (this.vault) {   // mid-vault: the lift follows its path; flying or water ends it
      if (this.flying || this.inWater || this.inLava) this.vault = null;
      else { this.sneak = false; this.vaultStep(world); this.survival(); return; }
    }

    // input direction in world space
    let f = input.forward, s = input.strafe;
    this.sneak = input.sneak && !this.flying;
    if (this.sneak) { const k = sneakSpeedMul(this.armor[2]); f *= k; s *= k; }   // Hushstep
    const l = Math.hypot(f, s);
    if (l > 1) { f /= l; s /= l; }
    if (input.sprint && f > 0 && !this.sneak && (this.food > 6 || creative)) this.sprint = true;
    if (f <= 0 || this.sneak || input.hitWall) this.sprint = false;
    const sin = Math.sin(this.yaw), cos = Math.cos(this.yaw);
    const wx = -sin * f + cos * s, wz = -cos * f - sin * s;

    if (this.flying) {
      const acc = (this.sprint ? 0.1 : 0.05);
      this.vel.x += wx * acc; this.vel.z += wz * acc;
      if (input.jump) this.vel.y += 0.15; if (input.sneak) this.vel.y -= 0.15;
      const r = this.mode === 'spectator' ? (this.pos.add(this.vel), {}) : move(world, this, this.vel.x, this.vel.y, this.vel.z, 0);   // spectators pass through blocks
      if (r.hitX) this.vel.x = 0; if (r.hitZ) this.vel.z = 0; if (r.hitY) this.vel.y = 0;
      this.vel.x *= 0.91; this.vel.z *= 0.91; this.vel.y *= 0.6;
      if (r.onGround && !creative) this.flying = false;
      if (r.onGround && creative && input.sneak) this.flying = false;
      this.onGround = r.onGround; this.groundY = null;
      this.walkDist += Math.hypot(this.pos.x - this.prev.x, this.pos.z - this.prev.z) * 0.6;
      return;
    }

    if (this.inWater || this.inLava) {
      const acc = 0.02 * (this.inWater ? waterSpeedMul(this.armor[3]) : 1);
      this.vel.x += wx * acc; this.vel.z += wz * acc;
      if (input.jump) this.vel.y += 0.04;
      const r = move(world, this, this.vel.x, this.vel.y, this.vel.z, 0.6);
      const drag = this.inLava ? 0.5 : 0.8;
      this.vel.x *= drag; this.vel.z *= drag; this.vel.y = this.vel.y * drag - 0.02;
      if ((r.hitX || r.hitZ) && boxFree(world, this.pos.x - 0.3 + this.vel.x, this.pos.y + 0.6, this.pos.z - 0.3 + this.vel.z, this.pos.x + 0.3 + this.vel.x, this.pos.y + 2.4, this.pos.z + 0.3 + this.vel.z)) this.vel.y = 0.3;
      this.onGround = r.onGround; this.groundY = null;
      if (this.onGround) this.fallStart = null;
      this.fallStart = null;
      if (Math.random() < 0.02 && (wx || wz)) this.game.audio.play('swim');
    } else {
      const slip = this.onGround ? (BLOCKS[Math.max(0, world.get(this.pos.x, this.pos.y - 0.5, this.pos.z))].slip || 0.6) : 1;
      const fr = slip * 0.91;
      let acc = this.onGround ? 0.1 * (0.16277136 / (fr * fr * fr)) : 0.02;
      if (this.sprint) acc *= 1.3;
      acc *= this.fx.speedMul() * coldSlow(this.chill || 0);
      const under = this.onGround ? BLOCKS[Math.max(0, world.get(this.pos.x, this.pos.y - 0.2, this.pos.z))] : null;
      const soul = under && (under.name === 'ashsoil' || under.name === 'soul_silt') ? soulSpeedMul(this.armor[3]) : 1;   // Soulstride
      if (soul > 1) acc *= soul; else if (under?.slow) acc *= under.slow;
      this.vel.x += wx * acc; this.vel.z += wz * acc;
      if (input.jump && this.onGround && this.jumpCd === 0) {
        this.vel.y = 0.42 + this.fx.jumpAdd(); this.jumpCd = 10;
        if (this.sprint) { this.vel.x += -sin * 0.2; this.vel.z += -cos * 0.2; this.exhaustion += 0.2; } else this.exhaustion += 0.05;
      }
      if (climbing) {
        this.vel.x = Math.max(-0.15, Math.min(0.15, this.vel.x)); this.vel.z = Math.max(-0.15, Math.min(0.15, this.vel.z));
        this.vel.y = Math.max(this.vel.y, this.sneak ? 0 : -0.15);
        this.fallStart = null;
      }
      let dx = this.vel.x, dz = this.vel.z;
      // sneaking keeps you on the edge
      if (this.sneak && this.onGround) {
        const free = (ox, oz) => boxFree(world, this.pos.x - 0.3 + ox, this.pos.y - 0.6, this.pos.z - 0.3 + oz, this.pos.x + 0.3 + ox, this.pos.y - 0.01, this.pos.z + 0.3 + oz);
        while (dx && free(dx, 0)) { dx = Math.abs(dx) < 0.05 ? 0 : dx - Math.sign(dx) * 0.05; }
        while (dz && free(0, dz)) { dz = Math.abs(dz) < 0.05 ? 0 : dz - Math.sign(dz) * 0.05; }
        while (dx && dz && free(dx, dz)) { dx = Math.abs(dx) < 0.05 ? 0 : dx - Math.sign(dx) * 0.05; dz = Math.abs(dz) < 0.05 ? 0 : dz - Math.sign(dz) * 0.05; }
      }
      const y0 = this.pos.y;
      const r = move(world, this, dx, this.vel.y, dz, 0.6);
      if (r.hitX) this.vel.x = 0; else this.vel.x = dx;
      if (r.hitZ) this.vel.z = 0; else this.vel.z = dz;
      if (climbing && (r.hitX || r.hitZ)) this.vel.y = 0.2;
      if (r.hitY) this.vel.y = 0;
      input.hitWall = r.hitX || r.hitZ;
      const wasGround = this.onGround;
      this.onGround = r.onGround;
      if (this.onGround) this.groundY = this.pos.y;   // the floor a vault measures from
      if ((r.hitX || r.hitZ) && f > 0 && !climbing && this.tryVault(world, input, wx, wz)) { this.fallStart = null; this.survival(); return; }
      if (!this.onGround && this.vel.y < 0 && this.fallStart === null) this.fallStart = y0;
      if (this.onGround) {
        if (this.fallStart !== null) {
          const dist = this.fallStart - this.pos.y;
          if (dist > BAL.SAFE_FALL && !creative && !onNet(world, this.pos)) this.hurt(BAL.fallDamage(dist), 'fall');
          if (dist > 1.2) this.game.stepSound(true);
        }
        this.fallStart = null;
      }
      if (this.fallStart !== null && this.pos.y > this.fallStart) this.fallStart = this.pos.y;
      this.vel.y = (this.vel.y - 0.08) * 0.98;
      this.vel.x *= fr; this.vel.z *= fr;
    }
    const moved = Math.hypot(this.pos.x - this.prev.x, this.pos.z - this.prev.z);
    if (this.onGround || this.inWater) {
      // a step on every whole stride (audio/gait.js cadenceOf: walk ~2.1 steps/s, sprint 3.6; the camera bob rides
      // stepPhase); walkDist stays the distance walked (the hand sway)
      this.walkDist += moved;
      const before = Math.floor(this.stepPhase || 0);
      this.stepPhase = (this.stepPhase || 0) + strideAdvance(moved);
      if (Math.floor(this.stepPhase) !== before && !this.sneak) this.game.stepSound(false);
    }
    this.exhaustion += moved * (this.sprint ? 0.1 : this.inWater ? 0.01 : 0);
    this.survival();
  }

  // Starts a vault (VAULT above) when the obstacle just hit qualifies; true when it did. (wx, wz): the wish direction.
  tryVault(world, input, wx, wz) {
    if (this.sneak || this.flying || this.vault || this.mode === 'spectator' || this.dead) return false;
    if (!(input.jump || (this.jumpCd > 0 && !this.onGround))) return false;   // jumping into it, or just jumped
    const l = Math.hypot(wx, wz); if (l < 1e-6) return false;
    const dx = wx / l, dz = wz / l, base = this.onGround ? this.pos.y : this.groundY;
    if (base == null || this.pos.y < base - 1e-3 || this.pos.y > base + VAULT.minH) return false;
    const hw = this.w / 2, h = this.h, x = this.pos.x, z = this.pos.z, S = 1 / 16;
    const free = (k, y) => boxFree(world, x + dx * k - hw, y, z + dz * k - hw, x + dx * k + hw, y + h, z + dz * k + hw);
    if (free(S, base)) return false;   // nothing right ahead at the feet
    let land = 0;   // the first foot-level spot past it (thin things only: never through a block)
    for (let k = 2 * S; k <= VAULT.reach + 1e-9; k += S) if (free(k, base)) { land = free(k + S, base) ? k + S : k; break; }
    if (!land) return false;
    const pathFree = (y) => { for (let k = 0; k < land; k += S) if (!free(k, y)) return false; return free(land, y); };
    if (pathFree(base + VAULT.minH)) return false;   // a plain jump clears it: vanilla
    let L = 0;
    for (let q = VAULT.minH + S; q <= VAULT.maxH + 1e-9; q += S) if (pathFree(base + q)) { L = q; break; }
    if (!L || !boxFree(world, x - hw, this.pos.y, z - hw, x + hw, base + L + h, z + hw)) return false;   // too tall, or no headroom
    this.vault = { t: 0, x0: x, y0: this.pos.y, z0: z, top: base + L, dx, dz, land };
    this.vel.set(0, 0, 0); this.onGround = false; this.jumpCd = Math.max(this.jumpCd, 10);
    this.game.stepSound?.(false);
    return true;
  }
  // one tick of the vault path: straight up to the top, then across to the landing; blocked (the world changed): stop
  vaultStep(world) {
    const v = this.vault, hw = this.w / 2; v.t++;
    let nx = v.x0, ny = v.top, nz = v.z0;
    if (v.t <= VAULT.rise) { const u = v.t / VAULT.rise; ny = v.y0 + (v.top - v.y0) * (1 - (1 - u) * (1 - u)); }
    else { const u = (v.t - VAULT.rise) / (VAULT.ticks - VAULT.rise); nx += v.dx * v.land * u; nz += v.dz * v.land * u; }
    if (!boxFree(world, nx - hw, ny, nz - hw, nx + hw, ny + this.h, nz + hw)) { this.vault = null; this.vel.set(0, 0, 0); return; }
    this.pos.set(nx, ny, nz);
    if (v.t >= VAULT.ticks) { this.vault = null; this.vel.set(v.dx * 0.1, 0, v.dz * 0.1); this.onGround = false; this.fallStart = null; }
  }
  // the camera's pull-up for render (alpha: 0..1 between ticks): a dip and a look down, back to 0 at both ends
  vaultCam(alpha) {
    const v = this.vault; if (!v) return 0;
    const u = Math.max(0, Math.min(1, (v.t - 1 + alpha) / (VAULT.ticks - 1)));   // 0 again on the last tick's frames (vault gone)
    return Math.sin(u * Math.PI);
  }

  survival() {
    this.fx.tick();
    if (this.mode === 'creative') { this.health = 20; this.food = 20; this.air = 300; this.cold_ = null; this.chill = 0; frostOverlay(0); return; }
    if (this.exhaustion >= 4) { this.exhaustion -= 4; if (this.saturation > 0) this.saturation = Math.max(0, this.saturation - 1); else this.food = Math.max(0, this.food - 1); }
    // full and saturated: heal fast (every half second), paid out of saturation; otherwise slow regen at 18+
    if (this.food >= 20 && this.saturation > 0 && this.health < 20) {
      if (++this.regenTimer >= 10) { this.regenTimer = 0; const s = Math.min(this.saturation, 6); this.health = Math.min(20, this.health + s / 6); this.exhaustion += s; }
    } else if (this.food >= 18 && this.health < 20) { if (++this.regenTimer >= 80) { this.regenTimer = 0; this.health = Math.min(20, this.health + 1); this.exhaustion += 6; } }
    else this.regenTimer = 0;
    this.coldTick();
    if (this.food <= 0) { if (++this.starveTimer >= 80) { this.starveTimer = 0; if (this.health > 1) this.hurt(1, 'starve'); } }
    // Gills stretch each breath
    if (this.headInWater) { if (Math.random() < 300 / (300 + airBonusTicks(this.armor[0]))) this.air -= 1; if (this.air <= -20) { this.air = 0; this.hurt(2, 'drown'); } }
    else this.air = Math.min(300, this.air + 4);   // classic: +4 a tick out of water
    if (this.inLava) { this.hurt(BAL.HAZARD.lava, 'lava');   // classic: 4 per hit, the usual 10-tick grace between hits
      this.burnT = Math.max(this.burnT || 0, Math.round(300 * burnTimeMul(this.armor))); }
    const below = BLOCKS[Math.max(0, this.game.world.get(this.pos.x, this.pos.y - 0.1, this.pos.z))];
    if (below.damage && this.onGround && !this.sneak) this.hurt(below.damage, 'burn');
    for (const [ox, oz] of [[0.31, 0], [-0.31, 0], [0, 0.31], [0, -0.31]]) {
      const b = BLOCKS[Math.max(0, this.game.world.get(this.pos.x + ox, this.pos.y + 0.5, this.pos.z + oz))];
      if (b.name === 'cactus') { this.hurt(1, 'cactus'); break; }
    }
    if (this.game.world.dim === 2 && this.pos.y < -20) this.hurt(4, 'void');   // only the void realm has an underside; other realms have no fixed floor
  }
  // cold: out in rain or snow with no roof or fire chills you; it warns twice before it ever hurts (src/systems/cold.js)
  coldTick() {
    const g = this.game, w = g.world, tick = g.ticks | 0;
    let st = this.chill ? this.cold_ : null;   // respawn sets chill = 0: the warnings start over
    const rain = !(typeof w.dim === 'number' && w.dim !== 0) && precipAt(g, this.pos.x, this.pos.y, this.pos.z) !== 'none';
    if (!rain && !st) { frostOverlay(0); return; }
    if (rain && (tick % 10 === 0 || this.roofed_ === undefined)) this.roofed_ = shelteredAt(w, this.pos.x, this.pos.y + 1.8, this.pos.z);
    const r = coldStep(st, { wet: rain, sheltered: rain && (this.roofed_ || !!this.headInWater), nearFire: this.fx.level('warm') > 0 || this.fx.level('comfort') > 0, torchHeld: this.heldDef()?.name === 'torch' || ITEMS[this.offhand?.[0]?.id]?.name === 'torch',
      armourPieces: this.armor.filter(Boolean).length, tick, health: this.health, peaceful: g.rules?.difficulty === 'peaceful' });
    this.cold_ = r.state.chill ? r.state : null; this.chill = r.state.chill;
    if (r.hiss && tick % 40 === 0) g.audio?.play?.('fuse');
    if (r.warn) g.ui?.toast?.(COLD_MSG[r.warn], 'lore');
    if (r.hurt) this.hurt(Math.min(1, this.health - COLD.floor), 'freeze');
    if (!g.frostHook && typeof g.quitToTitle === 'function') { g.frostHook = true; const quit = g.quitToTitle; g.quitToTitle = function (...a) { frostOverlay(0); this.player.chill = 0; return quit.apply(this, a); }; }
    frostOverlay(this.chill / COLD.max);
  }
  serialize() {
    return { pos: this.pos.toArray(), yaw: this.yaw, pitch: this.pitch, health: this.health, food: this.food, sat: this.saturation,
      xp: this.xp, level: this.level, inv: this.inv, armor: this.armor, offhand: this.offhand, known: [...this.known], tales: [...(this.tales || [])], seen: [...(this.seen || [])], recipesDone: this.recipesDone ? [...this.recipesDone] : undefined, recipesNew: [...(this.recipesNew || [])], tried: Object.fromEntries(Object.entries(this.tried).map(([k, v]) => [k, [...v]])), knownEnch: [...this.knownEnch], pot: this.pot || undefined, knowledge: this.knowledge || undefined, fx: this.fx.serialize(), sel: this.sel, mode: this.mode, spawn: this.spawn, flying: this.flying };
  }
  load(o) {
    this.pos.fromArray(o.pos); this.prev.copy(this.pos); this.yaw = o.yaw; this.pitch = o.pitch;
    Object.assign(this, { health: o.health, food: o.food, saturation: o.sat ?? 5, xp: o.xp, level: o.level, inv: o.inv, armor: o.armor || [null, null, null, null], offhand: o.offhand || [null], sel: o.sel, mode: o.mode, spawn: o.spawn, flying: !!o.flying });
    migrateStacks(this.inv); migrateStacks(this.armor); migrateStacks(this.offhand);   // old enchantment keys are translated on load
    for (const st of [...this.inv, ...this.armor, ...this.offhand]) migrateMaterial(st);   // old gear gets its tier's reference material (classic numbers)
    this.fx.load(o.fx);
    this.known = new Set(o.known || []); this.tales = new Set(o.tales || []); this.seen = new Set(o.seen || []); this.recipesDone = o.recipesDone ? new Set(o.recipesDone) : null; this.recipesNew = new Set(o.recipesNew || []);
    for (const k in this.tried) this.tried[k] = new Set(o.tried?.[k] || []);
    this.knownEnch = new Set(o.knownEnch || []);
    this.pot = o.pot && typeof o.pot === 'object' ? o.pot : null;   // the power pot (src/magic/power.js)
    this.knowledge = o.knowledge && typeof o.knowledge === 'object' ? o.knowledge : null;   // what books taught (src/magic/books.js)
  }
}
