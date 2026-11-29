// The player's feet, modelled per foot and per block (Leif: "each block needs a different jumping sound. All steps
// and strafes and jumps of each foot must be modelled in sound").
//
//   moves: step (walk / sprint / sneak; forward heel-toe on hard ground, backpedal toe-heel, strafe = a sideways
//          scuff with a slide), jump (both feet push off the block), land (by fall height: a light tap to a heavy
//          thud with debris; left then right 40-80 ms apart; a body and cloth layer), scuff, pivot (turning on the
//          spot), settle (stopping), stepup (stairs and slabs), climb (ladders and vines: hand, then foot)
//   every block: its material family (materials.js) and, for blocks with their own feel (honey, gel, soul silt,
//          powder snow, farmland, carpet over wood, scaffolding), a feel that changes the layers
//
// footPlan() is pure (tested): it returns the hits of one move, each a foot, a time offset and its recorded
// layers [[sample, rate, gain, at]] from assets/sfx (CC0, LICENSES.md) plus an optional filtered-noise slide.
// play() turns a plan into one voice per foot on the player bus (through the reverb and the room's acoustics);
// while the recordings load, each hit falls back to the material synth (materialSound: the Aetherplant catalogue,
// then the recipe synth).
import { MATERIAL_SAMPLES } from './samples.js';
import { materialSound, familyOf } from './materials.js';

const HARD = /^(stone|duskstone|cinder|brick|wood|planks|bamboo|bone|metal|glass|ice|crystal)$/;
// what each material adds above its step: the push-off grit, the knock, the spray, the squeak, the rustle
// [layers, slide noise [filter, freq, Q, sweep-to]]
export const TEX = {
  stone:      [[['step_gravel', 1.4, 0.18]], ['bandpass', 3200, 1.2, 1800]],
  duskstone:  [[['step_gravel', 1.2, 0.18]], ['bandpass', 2400, 1.2, 1300]],
  cinder:     [[['step_gravel', 1.25, 0.3]], ['bandpass', 2800, 1, 1500]],
  brick:      [[['step_gravel', 1.45, 0.16]], ['bandpass', 3400, 1.3, 1900]],
  wood:       [[['place_wood', 1.05, 0.22]], ['bandpass', 1400, 1.2, 700]],
  planks:     [[['place_wood', 1.15, 0.25]], ['bandpass', 1700, 1.3, 800]],
  bamboo:     [[['place_wood', 1.35, 0.2]], ['bandpass', 2000, 1.3, 1000]],
  bone:       [[['place_wood', 1.5, 0.18]], ['bandpass', 2200, 1.4, 1100]],
  leaves:     [[['step_leaves', 1.1, 0.45]], ['bandpass', 4000, 0.8, 2500]],
  grass:      [[['step_grass', 1.25, 0.3]], ['bandpass', 3200, 0.8, 1800]],
  plant:      [[['step_leaves', 1.3, 0.25]], ['bandpass', 3600, 0.8, 2000]],
  dirt:       [[['step_dirt', 1.15, 0.3]], ['lowpass', 1500, 0, 700]],
  gravel:     [[['step_gravel', 1.1, 0.36]], ['bandpass', 2200, 0.9, 1200]],   // Leif 2026-11-29: the gravel steps were all you heard
  sand:       [[['step_sand', 1.2, 0.45, 0.025]], ['highpass', 2400, 0.6, 1400]],         // the spray trails the foot
  snow:       [[['step_snow', 1.3, 0.4]], ['bandpass', 1900, 3, 1500]],                   // the squeak
  ice:        [[['dig_glass', 0.8, 0.08]], ['bandpass', 2600, 1.5, 1600]],
  glass:      [[['dig_glass', 0.9, 0.1]], ['bandpass', 2500, 1.5, 1500]],
  crystal:    [[['dig_glass', 0.85, 0.08]], ['bandpass', 2300, 1.5, 1400]],
  metal:      [[['dig_metal', 1.05, 0.16]], ['bandpass', 900, 3, 600]],                    // the clank
  wool:       [[['cloth', 0.9, 0.3]], ['lowpass', 600, 0, 350]],
  moss:       [[['cloth', 0.8, 0.25]], ['lowpass', 700, 0, 400]],
  cloudstone: [[['cloth', 0.75, 0.25]], ['lowpass', 650, 0, 380]],
  soulsilt:   [[['step_sand', 0.75, 0.4, 0.03]], ['lowpass', 900, 0, 450]],
  mud:        [[['slime', 0.9, 0.3]], ['lowpass', 900, 0, 400]],                            // the squelch
  fungal:     [[['slime', 1.05, 0.25]], ['lowpass', 1100, 0, 500]],
  water:      [[['splash_small', 1.1, 0.4]], ['bandpass', 1500, 0.7, 700]],
  lava:       [[['slime', 0.6, 0.35]], ['lowpass', 600, 0, 300]],
  fire:       [[['step_leaves', 1.3, 0.25]], ['bandpass', 3600, 0.8, 2000]],
};
// blocks with a feel of their own: a base family and the layers that make them what they are
export const FEELS = {
  honey:    { fam: 'mud', tex: [['slime', 0.7, 0.45], ['slime', 1.35, 0.18, 0.12]], lp: 1600, slow: 1.3 },    // sticks, then peels off
  gel:      { fam: 'mud', tex: [['slime', 1.15, 0.55]], bounce: [['slime', 1.3, 0.4, 0.16]], lp: 2600 },
  soulsand: { fam: 'soulsilt', tex: [['step_sand', 0.65, 0.45], ['step_sand', 0.55, 0.22, 0.06]], lp: 1800, slow: 1.2 },  // the soft sink
  powder:   { fam: 'snow', tex: [['step_snow', 0.8, 0.55], ['step_snow', 0.7, 0.3, 0.06]], lp: 2400, slow: 1.2 },
  farmland: { fam: 'dirt', tex: [['step_dirt', 0.9, 0.35], ['step_grass', 1.3, 0.12, 0.02]] },                    // crumbly furrows
  wetfarm:  { fam: 'mud', tex: [['step_mud', 1.05, 0.4]] },
  carpet:   { fam: 'wool', tex: [['cloth', 1, 0.3]] },
  carpetwood: { fam: 'wool', tex: [['cloth', 1, 0.25], ['place_wood', 0.9, 0.16, 0.008]], lp: 2400 },             // a muffled knock beneath
  scaffold: { fam: 'bamboo', tex: [['place_wood', 1.4, 0.2], ['creak', 1.3, 0.1, 0.03]] },
};
const FEEL_RULES = [
  [/honey/, 'honey'], [/^gel_block|slime_block|sticky_ram_block/, 'gel'], [/^ashsoil|soul_silt|soul_sand/, 'soulsand'],
  [/powder_snow|^snow_layer|^snow$/, 'powder'], [/farmland_wet/, 'wetfarm'], [/farmland/, 'farmland'], [/scaffold/, 'scaffold'],
];
// the feel of the block under the foot (and the block below a carpet)
export function feelOf(def, below) {
  const n = def?.name || ''; if (!n) return null;
  if (/_carpet$|^carpet/.test(n)) return below && /^(wood|planks|bamboo)$/.test(familyOf(below)) ? 'carpetwood' : 'carpet';
  for (const [re, f] of FEEL_RULES) if (re.test(n)) return f;
  return null;
}
export const MOVES = ['step', 'jump', 'land', 'scuff', 'pivot', 'settle', 'stepup', 'climb'];
const SV = 0.2;     // a walking step's level (the material samples' step level)
const main = (fam, action) => MATERIAL_SAMPLES[fam]?.[action] || MATERIAL_SAMPLES.stone[action];
const scale = (list, r, g, at = 0) => list.map(([n, rate, gain, a = 0]) => [n, rate * r, gain * g, a + at]);
const slide = (fam, dur, g) => { const s = TEX[fam]?.[1]; return s ? [{ type: s[0], f: s[1], q: s[2], to: s[3], dur, g }] : []; };
const rnd = () => Math.random();

// one move on one block: { fam, hits: [{ foot (-1 left, 1 right, 0 centre, 2 hand), at, action, vol, rate, lp, layers, noise }] }
// o: { speed: 'walk'|'sprint'|'sneak', dir: 'fwd'|'back'|'side', height, foot }
export function footPlan(fam0, feel, move, o = {}) {
  const fe = feel && FEELS[feel], fam = fe?.fam || (TEX[fam0] ? fam0 : 'stone'), tex = fe?.tex || TEX[fam][0], hard = HARD.test(fam) && !fe;
  const step = main(fam, 'step'), knock = main(fam, 'place'), sprint = o.speed === 'sprint', sneak = o.speed === 'sneak', foot = o.foot || 1;
  const lp = fe?.lp || 0, j = () => (rnd() - 0.5) * 0.012, pr = () => 0.97 + rnd() * 0.06, slow = fe?.slow || 1;
  const hits = [];
  const hit = (h) => hits.push({ foot, at: 0, action: 'step', vol: SV, rate: pr(), lp, noise: [], ...h });
  if (move === 'step') {
    if (sneak) {                                    // a soft rolled step: heel, then the sole rolls down
      hit({ vol: SV * 0.4, lp: Math.min(lp || 1800, 1800), layers: [...scale(step, 0.95, 0.6), ...scale(step, 0.92, 0.45, 0.07 * slow), ...scale(tex, 1, 0.3, 0.02)] });
    } else if (o.dir === 'side') {                  // a strafe: shorter, softer, sideways, with a slide
      hit({ vol: SV * 0.65 * (sprint ? 1.15 : 1), lp: lp || 2800, layers: [...scale(step, 1.05, 0.6), ...scale(tex, 1.05, 0.5)], noise: slide(fam, 0.1, 0.25) });
    } else if (o.dir === 'back') {                  // backpedalling: toe first, then the heel
      hit({ vol: SV * 0.75, lp: lp || 3200, layers: [...scale(step, 1.08, 0.5), ...scale(step, 0.98, 0.8, 0.045 * slow), ...scale(tex, 1, 0.25)] });
    } else {
      // left and right are not the same foot: the leading leg lands a touch heavier and lower (Leif: "really running")
      const lr = sprint ? (foot < 0 ? 1.06 : 0.94) : foot < 0 ? 1.015 : 0.985, lrr = foot < 0 ? 0.985 : 1.015;
      const v = SV * (sprint ? 1.32 * (0.94 + rnd() * 0.12) : 1) * lr, r = (sprint ? 0.99 : 1) * lrr, gap = (sprint ? 0.024 : 0.038) * slow;
      // a sprint: the whole weight comes down (a low knock under the step) and the push-off scuffs the ground
      const weight = sprint ? scale(knock, 0.72, 0.32, 0.004) : [], scuff = sprint ? slide(fam, 0.07, 0.22).map(n => ({ ...n, at: gap + 0.03 })) : [];
      if (hard) hit({ vol: v, rate: r * pr(), layers: [...scale(step, 1, 1), ...scale(step, 1.1, 0.42, gap), ...scale(tex, 1, sprint ? 0.6 : 0.35, gap), ...weight], noise: scuff });   // heel, then toe
      else hit({ vol: v, rate: r * pr(), layers: [...scale(step, 1, 1), ...scale(tex, 1, sprint ? 0.8 : 0.45, 0.01), ...weight], noise: scuff });
    }
  } else if (move === 'jump') {                     // both feet push off the block
    const v = SV * (sprint ? 1.5 : 1.25);
    for (const [f, at] of [[-1, 0], [1, 0.015 + rnd() * 0.02]]) hit({ foot: f, at, vol: v, rate: 0.95 * pr(), layers: [...scale(step, 0.95, 0.9), ...scale(tex, 0.95, 0.9, 0.005)], noise: slide(fam, 0.06, 0.15) });
  } else if (move === 'land') {                     // by height: a light tap to a heavy thud with debris
    const h = Math.max(0, o.height || 0), w = Math.min(1, Math.max(0, (h - 0.3) / 6)), gap = 0.04 + rnd() * 0.04;
    const v = 0.12 + 0.5 * w, llp = lp || Math.round(1800 + 6000 * Math.min(1, w * 2));
    const layers = (g) => [...scale(knock.slice(0, 1), 0.92 - 0.08 * w, g), ...scale(tex, 0.95, (0.4 + 0.6 * w) * g, 0.01)];
    hit({ foot: -1, action: 'land', vol: v, lp: llp, layers: layers(1) });
    hit({ foot: 1, at: gap, action: 'land', vol: v * 0.8, lp: llp, rate: 1.04 * pr(), layers: layers(0.8) });
    hit({ foot: 0, at: 0.012, action: 'body', vol: 0.05 + 0.25 * w, lp: 2500, layers: [['cloth', 0.85 + 0.2 * rnd(), 1]],           // the body and the clothes
      noise: w > 0.4 ? [{ type: 'lowpass', f: 140, q: 0, dur: 0.22, buf: 'brown', g: w }] : [] });
    if (h > 3) hit({ foot: 0, at: 0.05 + rnd() * 0.03, action: 'debris', vol: 0.08 + 0.2 * w, lp: 5000, layers: scale(main(fam, 'break').slice(0, 1), 1.05, 0.6) });
    if (fe?.bounce) hit({ foot: 0, at: 0.02, action: 'body', vol: 0.15, layers: fe.bounce });
  } else if (move === 'scuff') {
    hit({ vol: SV * 0.55, lp: lp || 2600, layers: [...scale(step, 1.06, 0.55), ...scale(tex, 1.05, 0.5)], noise: slide(fam, 0.12, 0.3) });
  } else if (move === 'pivot') {                    // turning on the spot: a scrape under one sole
    hit({ vol: SV * 0.45, lp: lp || 2200, layers: [...scale(step, 0.98, 0.4), ...scale(tex, 1, 0.35, 0.02)], noise: slide(fam, 0.18, 0.4) });
  } else if (move === 'settle') {                   // stopping: one foot plants, the other settles beside it
    hit({ foot: -foot, vol: SV * 0.55, lp: lp || 2400, rate: 0.9 * pr(), layers: [...scale(step, 0.9, 0.7), ...scale(tex, 0.95, 0.35)] });
    hit({ foot, at: 0.08 + rnd() * 0.04, vol: SV * 0.35, lp: lp || 2000, rate: 0.88 * pr(), layers: scale(step, 0.88, 0.6), noise: slide(fam, 0.07, 0.15) });
  } else if (move === 'stepup') {                   // a stair or a slab: the toe knocks the edge, the foot comes down
    hit({ vol: SV * 0.9, lp: lp || 3600, layers: [...scale(knock, 1.08, 0.5), ...scale(step, 1, 0.8, 0.03), ...scale(tex, 1, 0.3, 0.03)] });
  } else if (move === 'climb') {                    // ladders and vines: a hand grips, then a foot finds the rung
    const grip = main(fam, 'dig');
    hit({ foot: 2, vol: SV * 0.5, lp: lp || 3200, layers: [...scale(grip, 1.15, 0.5), ...scale(tex, 1.1, 0.35)] });
    hit({ foot, at: 0.11 + rnd() * 0.04, vol: SV * 0.6, lp: lp || 3000, layers: [...scale(knock, 1.05, 0.5), ...scale(step, 1, 0.6)] });
  }
  for (const h of hits) { if (h.at > 0) h.at = Math.max(0.005, h.at + j()); h.layers = h.layers.slice(0, 3); }   // lean: at most three recordings per foot
  return { fam, hits };
}

// the player's footwork, watched every frame (jumps, landings of any height, stops, pivots, step-ups, climbing)
export class Footwork {
  constructor(A) { this.A = A; this.wasG = true; this.air = 0; this.top = null; this.landAt = -9; this.foot = 1; this.lastY = null; this.yaw = null; this.turn = 0; this.pivotAt = -9; this.climbD = 0; this.hsWas = 0; this.t = 0; }
  // where a foot is: left/right of the body by facing, a hand higher up
  pos(foot) {
    const A = this.A, p = A.game?.player; if (!p?.pos || A.total() > 58) return null;
    if (foot === 2) return { x: p.pos.x, y: p.pos.y + 1.3, z: p.pos.z };
    return foot ? A.feetPos(foot) : { x: p.pos.x, y: p.pos.y + 0.6, z: p.pos.z };
  }
  play(plan, o = {}) {
    const A = this.A, now = A.now();
    for (const h of plan.hits) {
      const go = () => this.hit(plan.fam, h, o);
      if (h.at > 0.004) A.later(now + h.at, go); else go();
    }
  }
  hit(fam, h, o) {
    const A = this.A, bank = A.bank, side = h.foot;
    const pitch = h.rate * (side === 1 ? 1.02 : side === -1 ? 0.98 : 1);
    const ready = bank && h.layers.every(([n]) => bank.has(n));
    if (!ready) {                                   // the recordings are loading: the material synth
      if (h.action === 'body' || h.action === 'debris') return;
      materialSound(A, fam, h.action === 'land' ? 'land' : 'step', { pos: this.pos(side), pitch, prio: 2, bus: 'player', speed: o.speed, height: o.height, vol: h.vol * 0.4 });
      return;
    }
    const v = A.voice(2, this.pos(side), 24, h.vol, 'player'); if (!v) return;
    bank.layers(v, h.layers, { rate: pitch, lp: h.lp || 0 });
    for (const n of h.noise) A.noise(v, v.t + (n.at || 0), { att: 0.006, buf: 'pink', ...n });
    A.done(v);
  }
  move(fam, feel, move, o = {}) {
    this.foot = -this.foot;
    const plan = footPlan(fam, feel, move, { ...o, foot: this.foot });
    this.play(plan, o);
    return plan;
  }
  // a step the game sent (one per 1.6 blocks walked): its direction against the facing decides the kind
  step(fam, feel, o = {}) {
    const p = this.A.game?.player;
    let dir = 'fwd';
    if (p?.vel && o.speed !== 'sneak') {
      const hs = Math.hypot(p.vel.x, p.vel.z), yaw = p.yaw || 0;
      if (hs > 0.01) { const c = (p.vel.x * -Math.sin(yaw) + p.vel.z * -Math.cos(yaw)) / hs; dir = c < -0.5 ? 'back' : c < 0.5 ? 'side' : 'fwd'; }
    }
    return this.move(fam, feel, 'step', { ...o, dir });
  }
  land(fam, feel, h) {
    const t = this.A.now(); if (t - this.landAt < 0.3) return null;
    this.landAt = t;
    return this.move(fam, feel, 'land', { height: h });
  }
  // the block under the player (and the carpet / snow layer on top of it)
  under(game, BLOCKS) {
    const p = game.player, w = game.world; if (!w || !p?.pos) return null;
    const top = w.get(p.pos.x, p.pos.y + 0.05, p.pos.z), id = w.get(p.pos.x, p.pos.y - 0.2, p.pos.z);
    const dt = top > 0 ? BLOCKS[top] : null, du = id > 0 ? BLOCKS[id] : null;
    if (dt && /carpet|snow_layer|powder_snow/.test(dt.name)) return { def: dt, fam: familyOf(dt), feel: feelOf(dt, du) };
    return du ? { def: du, fam: familyOf(du), feel: feelOf(du) } : null;
  }
  // a long sprint winds you: after ~5 s the breath comes in under the steps (in, out, one cycle per ~2 strides), and it
  // eases off over a few seconds once you stop. Soft and close (the player bus, no position), never over the steps.
  breath(p, g, hs, dt, t) {
    const run = !!(p.sprint && g && hs > 0.12 && !p.inWater);
    this.runT = run ? (this.runT || 0) + dt : Math.max(0, (this.runT || 0) - dt * 2.5);
    const k = Math.min(1, Math.max(0, (this.runT - 5) / 10)); if (k <= 0 || t < (this.breathAt || 0)) return;
    const out = this.breathIn = !this.breathIn, A = this.A;
    this.breathAt = t + (out ? 0.62 : 0.5) * (run ? 1 : 1.25);
    const v = A.voice(1, null, 0, 0.045 + 0.05 * k, 'player'); if (!v) return;
    A.noise(v, v.t, { type: 'bandpass', f: out ? 1050 : 1550, to: out ? 800 : 1800, q: 0.9, dur: out ? 0.34 : 0.26, att: out ? 0.05 : 0.09, buf: 'pink', g: out ? 0.5 : 0.35, hold: true });
    A.done(v);
  }
  watch(game, BLOCKS) {
    const A = this.A, p = game.player; if (!p?.pos || !A.ctx) return;
    const t = A.now(), dt = Math.min(0.25, Math.max(0, t - this.t)); this.t = t;
    const g = !!p.onGround && !p.flying, y = p.pos.y, hs = Math.hypot(p.vel?.x || 0, p.vel?.z || 0);
    const climbDef = [y + 0.2, y + 1.1].map(yy => { const id = game.world?.get(p.pos.x, yy, p.pos.z); return id > 0 ? BLOCKS[id] : null; }).find(d => d?.climb);
    const dy = this.lastY === null ? 0 : y - this.lastY;
    // a jump: off the ground, rising fast, not on a ladder or in water
    if (this.wasG && !p.onGround && !p.flying && !p.inWater && !climbDef && (p.vel?.y || 0) > 0.3) {
      const u = this.under0; if (u) this.move(u.fam, u.feel, 'jump', { speed: p.sprint ? 'sprint' : 'walk' });
    }
    if (!g) { this.air += dt; this.top = Math.max(this.top ?? y, y); }
    // a landing of any height (the game reports the big ones; this hears the small hops too)
    if (!this.wasG && g && this.air > 0.12 && !p.inWater && !climbDef) {
      const u = this.under(game, BLOCKS), h = (this.top ?? y) - y;
      if (u && h > 0.15) this.land(u.fam, u.feel, h);
    }
    if (g) { this.air = 0; this.top = null; this.under0 = this.under(game, BLOCKS) || this.under0; }
    // a step up a stair or a slab (the physics lifts the feet half a block without a jump)
    if (g && this.wasG && dy > 0.3 && dy < 0.75 && this.under0) this.move(this.under0.fam, this.under0.feel, 'stepup', {});
    // stopping: a settling scuff
    if (g && this.hsWas > 0.1 && hs < 0.025 && this.under0) this.move(this.under0.fam, this.under0.feel, 'settle', {});
    this.hsWas = hs;
    // turning on the spot: a pivot scrape
    if (this.yaw !== null && g && hs < 0.02 && !p.sneak) {
      let d = (p.yaw || 0) - this.yaw; d = Math.atan2(Math.sin(d), Math.cos(d));
      this.turn = this.turn * Math.exp(-dt * 2) + Math.abs(d);
      if (this.turn > 1.3 && t - this.pivotAt > 0.4 && this.under0) { this.pivotAt = t; this.turn = 0; this.move(this.under0.fam, this.under0.feel, 'pivot', {}); }
    } else this.turn = 0;
    this.yaw = p.yaw || 0;
    this.breath(p, g, hs, dt, t);
    // climbing: a hand and a foot every half block
    if (climbDef && !g && Math.abs(dy) > 0.005) {
      this.climbD += Math.abs(dy);
      if (this.climbD > 0.5) { this.climbD = 0; this.move(familyOf(climbDef), feelOf(climbDef), 'climb', {}); }
    } else if (!climbDef) this.climbD = 0;
    this.wasG = g; this.lastY = y;
  }
}
