// One look (species x variant x outfit) painted into its part nets: pure (no DOM, no three.js), shared by the main
// thread's blueprints (rig.js) and the mob paint worker (src/mobpaintworker.js), so both paint the same pixels.
// Performance round 4 (2026-11-30): painting a species' looks was up to 230 ms in one tick (dunrunner, 40 coats) and
// ~1 s for the first chunk of animals (tick:parity_populate 1091 ms, ent.spawning 1.6 s, wp5_raiders 1.3 s in Leif's
// castle flights); the worker paints every look ahead of time and the main thread only places them.
import { Net, rng, hashStr } from './paint.js';

export const lookKey = (sp, v, outfit = '') => sp.id + ':' + v + ':' + outfit;
// pre: the look's nets painted elsewhere ([{ data, glow }] in part order); used only when every net matches its part
export function paintLook(sp, v, outfit = '', pre = null) {
  const key = lookKey(sp, v, outfit);
  const L = sp.look(v, rng(hashStr(key)), outfit);
  const parts = sp.parts(L), nets = [];
  for (const P of parts) { if (P.box) nets.push([P, new Net(P.box[0], P.box[1], P.box[2])]); }
  const ok = pre && pre.length === nets.length && nets.every(([, n], i) => pre[i] && pre[i].data && pre[i].data.length === n.data.length && (!pre[i].glow || pre[i].glow.length === n.data.length));
  for (let i = 0; i < nets.length; i++) {
    const [P, net] = nets[i];
    if (ok) { net.data = pre[i].data; net.glow = pre[i].glow || null; } else P.paint?.(net, rng(hashStr(key + P.n)), L);
  }
  return { key, L, parts, nets, pre: !!ok };
}
// every look the game can show, in the order the worker paints them: the overworld's animals first (they come with
// the land), then folk, golems, monsters, forest life; variant 0 of a species first (its sheet layout), outfits after
export function lookOrder(SPECIES, first = []) {
  const ids = [...new Set([...first.filter(id => SPECIES[id]), ...Object.keys(SPECIES)])], out = [];
  for (const id of ids) { const sp = SPECIES[id], o0 = sp.outfits ? sp.outfits[0] : ''; for (let v = 0; v < (sp.variants || 1); v++) out.push([id, v, o0]); }
  for (const id of ids) { const sp = SPECIES[id]; if (sp.outfits) for (const o of sp.outfits.slice(1)) for (let v = 0; v < (sp.variants || 1); v++) out.push([id, v, o]); }
  return out;
}
