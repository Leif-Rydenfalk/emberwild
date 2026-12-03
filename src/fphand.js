// First-person hand, classic (Leif 2026-11-29: "make a normal Minecraft hand"): the player's own blocky 4 x 12 x 4 px
// right arm (skin hand, bracer cuff and tunic sleeve painted from the player skin: src/mobs/art playerArm) when the hand
// is empty; a held item is drawn alone, like classic. Both are placed and animated by a port of the classic first-person
// matrix stack (the 1.7 / 1.8 ItemRenderer): renderPlayerArm, transformFirstPersonItem, doItemUsedTransformations (the swing
// arc), performDrinking (eat / drink), doBowTransformations (bow draw), and the item model's "firstperson" display
// draw of the item (renderItem: the icon 1.5 big at 50 / 335 degrees; a block a 0.4 cube turned 45 degrees). Classic arm sway: the hand lags the view a little when you turn. Matrices are built in the
// same order as GL calls (each op right-multiplies), so the numbers read like the original.
// Drawing: everything stays in the main scene under game.handRoot (drawn last, after the water copy); fpDepth squeezes
// depth into the nearest 1% of the range: always over the world, yet an item's own faces occlude correctly.
import * as THREE from '../vendor/three.module.js';
import { heldFlame } from './flamefield.js';   // a held torch burns (R354)
export { heldFlame };

const D2R = Math.PI / 180, PI = Math.PI;
// a matrix stack like GL's: every op right-multiplies (the last op applies to the model first)
export class Stack {
  constructor() { this.m = new THREE.Matrix4(); this._t = new THREE.Matrix4(); this._a = new THREE.Vector3(); }
  reset() { this.m.identity(); return this; }
  T(x, y, z) { this.m.multiply(this._t.makeTranslation(x, y, z)); return this; }
  R(deg, x, y, z) { if (deg) this.m.multiply(this._t.makeRotationAxis(this._a.set(x, y, z).normalize(), deg * D2R)); return this; }
  S(x, y = x, z = x) { this.m.multiply(this._t.makeScale(x, y, z)); return this; }
}

// ---------- the classic transforms (angles in degrees, like the original)
// swing: 0..1 progress of the arm swing (6 ticks), equip: 0 held .. 1 lowered
export function transformFirstPersonItem(st, equip, swing) {
  st.T(0.56, -0.52, -0.72).T(0, equip * -0.6, 0).R(45, 0, 1, 0);
  const f = Math.sin(swing * swing * PI), f1 = Math.sin(Math.sqrt(swing) * PI);
  return st.R(f * -20, 0, 1, 0).R(f1 * -20, 0, 0, 1).R(f1 * -80, 1, 0, 0).S(0.4);
}
export function doItemUsedTransformations(st, swing) {
  return st.T(-0.4 * Math.sin(Math.sqrt(swing) * PI), 0.2 * Math.sin(Math.sqrt(swing) * PI * 2), -0.2 * Math.sin(swing * PI));
}
// left: use ticks still to go (eating counts down from 32), max: the full use time
export function performDrinking(st, left, max = 32) {
  const f1 = left / max; let f2 = Math.abs(Math.cos(left / 4 * PI) * 0.1);
  if (f1 >= 0.8) f2 = 0;
  const f3 = 1 - Math.pow(f1, 27);
  return st.T(0, f2, 0).T(f3 * 0.6, f3 * -0.5, 0).R(f3 * 90, 0, 1, 0).R(f3 * 10, 1, 0, 0).R(f3 * 30, 0, 0, 1);
}
// used: ticks the bow has been drawn
export function bowPower(used) { const f = used / 20; return Math.min(1, (f * f + f * 2) / 3); }
export function doBowTransformations(st, used) {
  st.R(-18, 0, 0, 1).R(-12, 0, 1, 0).R(-8, 1, 0, 0).T(-0.9, 0.2, 0);
  const f1 = bowPower(used);
  if (f1 > 0.1) { const f4 = Math.sin((used - 0.1) * 1.3) * (f1 - 0.1); st.T(0, f4 * 0.01, 0); }
  return st.T(0, 0, f1 * 0.1).S(1, 1, 1 + f1 * 0.2);
}
// the empty hand: the player's right arm
export function renderPlayerArm(st, equip, swing) {
  st.T(-0.3 * Math.sin(Math.sqrt(swing) * PI), 0.4 * Math.sin(Math.sqrt(swing) * PI * 2), -0.4 * Math.sin(swing * PI));
  st.T(0.64, -0.6, -0.72).T(0, equip * -0.6, 0).R(45, 0, 1, 0);
  const f3 = Math.sin(swing * swing * PI), f4 = Math.sin(Math.sqrt(swing) * PI);
  st.R(f4 * 70, 0, 1, 0).R(f3 * -20, 0, 0, 1);
  st.T(-1, 3.6, 3.5).R(120, 0, 0, 1).R(200, 1, 0, 0).R(-135, 0, 1, 0).T(5.6, 0, 0);
  // the arm box: model space (px, y down), rotation point (-5, 2, 0), box (-3, -2, -2) .. (1, 10, 2); playerArm's
  // geometry is centred (blocks) with the shoulder up +y: turn it over (y and z flip), its centre to (-1, 4, 0) px
  return st.T(-6 / 16, 6 / 16, 0).R(180, 1, 0, 0);
}
// the item itself (the classic ItemRenderer.renderItem): a block is drawn centred at the transform's scale (0.4 blocks);
// a flat item is the 2D icon, 1.5 big, turned 50 degrees about y and 335 about z, drawn from (0, 0) to (1, 1) (our
// extruded icon is centred: moved by half), the head far and up, the handle near, at the lower right
export function displayTransform(st, kind) {
  if (kind === 'block') return st;
  return st.T(0, -0.3, 0).S(1.5).R(50, 0, 1, 0).R(335, 0, 0, 1).T(-0.9375, -0.0625, 0).T(0.5, 0.5, -0.03125);
}

// ---------- the shader tweak: depth squeezed into the nearest 1% (always over the world, self-occluding)
export function fpDepth(mat) {
  mat.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>\n\tgl_Position.z = (-1.0 + 0.01 * (gl_Position.z / gl_Position.w * 0.5 + 0.5)) * gl_Position.w;');
  };
  mat.customProgramCacheKey = () => 'fphand';
  mat.depthTest = true; mat.depthWrite = true; mat.transparent = true;
  return mat;
}

export const itemKind = (d, isCube) => (!d ? 'empty' : isCube ? 'block' : d.name === 'bow' || d.name === 'crossbow' ? 'bow' : 'item');

export class FirstPersonHand {
  // arm: the player's arm group (src/mobs/art playerArm) or null
  constructor(arm) {
    this.root = new THREE.Group(); this.root.name = 'fphand'; this.root.matrixAutoUpdate = false;
    this.armMesh = arm?.children?.[0] || null;
    if (this.armMesh) this.armMesh.removeFromParent();
    this.holder = new THREE.Group(); this.holder.matrixAutoUpdate = false; this.root.add(this.holder);
    this.st = new Stack(); this.item = null; this.kind = 'empty';
    this.swingF = 1; this._sw = 0; this.lagYaw = null; this.lagPitch = 0;
  }
  // def: the held item's def (a torch gets its live flame)
  setItem(mesh, kind, def, game) {
    if (mesh && def) heldFlame(mesh, def, game);
    this.holder.clear(); this.item = mesh; this.kind = mesh ? kind : 'empty';
    const m = mesh || this.armMesh;
    if (m) { m.matrixAutoUpdate = false; m.matrix.identity(); m.matrixWorldNeedsUpdate = true; this.holder.add(m); }
  }
  // s: { equip 0..1, swing 0..1, eatLeft (ticks to go, 0 = not eating), eatMax, bowUsed (ticks drawn, 0 = not drawing) }
  matrixFor(s) {
    const st = this.st.reset();
    if (this.kind === 'empty') renderPlayerArm(st, s.equip, s.swing);
    else {
      if (s.eatLeft > 0) { performDrinking(st, s.eatLeft, s.eatMax); transformFirstPersonItem(st, s.equip, 0); }
      else if (s.bowUsed > 0 && this.kind === 'bow') { transformFirstPersonItem(st, s.equip, 0); doBowTransformations(st, s.bowUsed); }
      else { doItemUsedTransformations(st, s.swing); transformFirstPersonItem(st, s.equip, s.swing); }
      displayTransform(st, this.kind === 'block' ? 'block' : 'item');
    }
    return st.m;
  }
  // s: { dt, t, swing (game ticks left, 6 = just swung), equip, eating (ticks eaten), eatMax, bow (ticks drawn), yaw, pitch, walkX, walkY }
  update(s) {
    const dt = Math.min(0.1, s.dt || 0);
    if ((s.swing || 0) > this._sw) this.swingF = 0;   // a new swing: game.swing jumps back to 6
    this._sw = s.swing || 0;
    this.swingF = Math.min(1, this.swingF + dt / 0.3);   // 6 ticks
    const max = s.eatMax || 32;
    this.holder.matrix.copy(this.matrixFor({ equip: s.equip || 0, swing: this.swingF < 1 ? this.swingF : 0, eatLeft: s.eating > 0 ? Math.max(0.01, max - s.eating) : 0, eatMax: max, bowUsed: s.bow || 0 }));
    this.holder.matrixWorldNeedsUpdate = true;
    // classic arm sway: the hand lags the view when you turn (rotated by (view - lagged view) x 0.1); a faint idle breath
    let dy = 0, dp = 0;
    if (s.yaw != null) {
      if (this.lagYaw == null) { this.lagYaw = s.yaw; this.lagPitch = s.pitch || 0; }
      const k = Math.min(1, dt * 30), wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
      this.lagYaw += wrap(s.yaw - this.lagYaw) * k; this.lagPitch += ((s.pitch || 0) - this.lagPitch) * k;
      dy = wrap(s.yaw - this.lagYaw); dp = (s.pitch || 0) - this.lagPitch;
    }
    this.root.matrix.makeRotationFromEuler((this._e ||= new THREE.Euler()).set(dp * 0.1, dy * 0.1, 0, 'YXZ'));
    this.root.matrix.setPosition(s.walkX || 0, (s.walkY || 0) + Math.sin((s.t || 0) * 1.3) * 0.004, 0);
    this.root.matrixWorldNeedsUpdate = true;
  }
}
