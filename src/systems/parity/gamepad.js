// Gamepad (standard mapping, classic console layout): left stick moves, right stick looks, A jump, B sneak (hold),
// left stick press sprint, RT attack / mine, LT use / place, LB / RB hotbar, Y inventory, X drop, Start pause, d-pad
// up swaps hands. Polled every frame; main.js input() merges it like the touch layer, and a pad in use counts as
// pointer lock. Browser only.
import { system } from '../../registry.js';

export const PAD = { dead: 0.15, look: 0.06, active: false, prev: [], idx: -1 };
const dz = v => (Math.abs(v) < PAD.dead ? 0 : (v - Math.sign(v) * PAD.dead) / (1 - PAD.dead));
export function readPad(gp) {
  const b = i => !!gp.buttons[i]?.pressed, a = i => dz(gp.axes[i] || 0);
  return { lx: a(0), ly: a(1), rx: a(2), ry: a(3), A: b(0), B: b(1), X: b(2), Y: b(3), LB: b(4), RB: b(5), LT: (gp.buttons[6]?.value || 0) > 0.4, RT: (gp.buttons[7]?.value || 0) > 0.4, start: b(9), ls: b(10), up: b(12) };
}
export function makePad(g) {
  const pad = {
    get active() { return PAD.active; },
    state: null, prev: {},
    merge(o, on) {
      const s = this.state; if (!s || !PAD.active) return o;
      if (!on && !g.ui?.open) on = true;
      if (!on) return o;
      return Object.assign({}, o, { forward: o.forward || -s.ly, strafe: o.strafe || s.lx, jump: o.jump || s.A, sneak: o.sneak || s.B, sprint: o.sprint || s.ls });
    },
  };
  return pad;
}
export function pollPad(g, gps = (typeof navigator !== 'undefined' && navigator.getGamepads ? navigator.getGamepads() : [])) {
  const gp = [...(gps || [])].find(x => x && x.connected !== false && x.mapping !== 'xr-standard'); if (!gp) { PAD.active = false; return null; }
  const s = readPad(gp), pad = g.pad ||= makePad(g), was = pad.prev;
  if (Object.values(s).some(v => v === true || (typeof v === 'number' && v))) PAD.active = true;
  pad.state = s;
  const edge = k => s[k] && !was[k], p = g.player;
  if (PAD.active && p && !p.dead) {
    if (!g.ui?.open) {
      p.yaw -= s.rx * PAD.look * (g.settings?.sens || 1); p.pitch = Math.max(-1.57, Math.min(1.57, p.pitch - s.ry * PAD.look * (g.settings?.sens || 1)));
      if (edge('RT')) { g.mouse.left = true; g.attackOrMine?.(true); } else if (!s.RT && was.RT) { g.mouse.left = false; g.mining = null; }
      if (edge('LT')) { g.mouse.right = true; g.use?.(true); } else if (!s.LT && was.LT) { g.mouse.right = false; if (g.bowPull > 0) g.releaseBow?.(); g.eating = 0; }
      if (edge('LB')) { p.sel = (p.sel + 8) % 9; g.ui?.refresh?.(); }
      if (edge('RB')) { p.sel = (p.sel + 1) % 9; g.ui?.refresh?.(); }
      if (edge('X')) g.dropHeld?.(false);
      if (edge('up')) { [p.inv[p.sel], p.offhand[0]] = [p.offhand[0], p.inv[p.sel]]; g.ui?.refresh?.(); }
      if (edge('Y')) g.ui?.inventory?.();
      if (edge('start')) g.ui?.pause?.();
    } else if (edge('Y') || edge('B')) g.ui?.escape?.();
  }
  pad.prev = s;
  return s;
}
system({ name: 'parity_gamepad', tick(g) { if (typeof navigator !== 'undefined' && navigator.getGamepads) pollPad(g); } });
