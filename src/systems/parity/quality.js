// Every unit has its own make (Leif: "all materials, even wood, have random stats. Every single item dropped"):
// each dropped unit of a material rolls a quality level on a bell (brittle, rough, plain, fine, sturdy; mean exactly
// plain, so classic numbers stay the average), kept per unit in stacks by essence runs (src/magic/essence.js units,
// never averaged). Crafted gear takes its material stats from its actual inputs: the head material's quality moves
// durability, speed and damage by up to 15% either way; the handle (stick or bone) passes its aspects on. Bones work
// wherever sticks do (Leif: "you can use bones instead of sticks"), and sticks from magic trees carry their tree.
// Harvest levels and tier rules never change. Words only: qualityWord(q).
import { ITEMS, BY_NAME as B } from '../../blocks.js';
import { system, HOOKS } from '../../registry.js';
import { RECIPES } from '../../recipes.js';
import { materialOf, gearOf, setMaterialVariance, MATERIAL_FLAGS } from '../../materials.js';
import { makeEss } from '../../magic/essence.js';

export const QUALITY = { levels: [-2, -1, 0, 1, 2], p: [0.06, 0.24, 0.4, 0.24, 0.06], step: 0.075, words: { '-2': 'brittle', '-1': 'rough', 0: '', 1: 'fine grain', 2: 'sturdy' } };
export function rollQuality(rnd = Math.random) { let r = rnd(); for (let i = 0; i < QUALITY.p.length; i++) { r -= QUALITY.p[i]; if (r < 0) return QUALITY.levels[i]; } return 0; }
export const qualityWord = q => QUALITY.words[Math.max(-2, Math.min(2, Math.round(q || 0)))] || '';
const isHandle = id => id === B.stick || id === B.bone;
// the quality a crafted thing takes: its head inputs' mean level (handles do not count), still on the -2..2 scale
export function craftQuality(inputs) { const h = (inputs || []).filter(s => s && !isHandle(s.id)); if (!h.length) return 0; let q = 0; for (const s of h) q += s.ess?.q || 0; return q / h.length; }
export function applyQuality(st, q) {
  if (!gearOf(st.id) || !q) return st;
  const k = 1 + QUALITY.step * q, f = st.mat?.f ? { ...st.mat.f } : { dur: 1, spd: 1, dmg: 1, ench: 1, tough: 0 };
  f.dur = +(f.dur * k).toFixed(3); f.spd = +(f.spd * (1 + QUALITY.step * q * 0.5)).toFixed(3); f.dmg = +(f.dmg * (1 + QUALITY.step * q * 0.5)).toFixed(3);
  st.mat = { ...(st.mat || { v: 1, of: gearOf(st.id).ref, q: 0, asp: {} }), f };
  return st;
}
// magic trees: sticks, planks and logs of these families carry their tree's aspect
export const TREE_ASPECT = { glimmerwood: { light: 0.02, luck: 0.01 }, gloam: { dark: 0.02 }, gloamwood: { dark: 0.02 }, emberwood: { warmth: 0.02 }, emberheart: { warmth: 0.025 }, amberwood: { comfort: 0.015 }, elder: { lore: 0.02 }, veil: { levity: 0.015 }, duskwood: { dark: 0.012, sight: 0.008 } };
export function treeOf(id) { const n = ITEMS[id]?.name || ''; for (const k of Object.keys(TREE_ASPECT)) if (n.startsWith(k + '_') || n.startsWith('hewn_' + k)) return k; return null; }

// ---------------------------------------------------------------- recipes: a bone works wherever a stick does
export function bonesForSticks() {
  if (B.bone === undefined || B.stick === undefined) return 0;
  let n = 0;
  for (const r of RECIPES) {
    if (r.key) for (const k in r.key) { const v = r.key[k]; if (v === B.stick) { r.key[k] = [B.stick, B.bone]; n++; } else if (Array.isArray(v) && v.includes(B.stick) && !v.includes(B.bone)) { r.key[k] = [...v, B.bone]; n++; } }
    if (r.shapeless) r.shapeless = r.shapeless.map(v => { if (v === B.stick) { n++; return [B.stick, B.bone]; } if (Array.isArray(v) && v.includes(B.stick) && !v.includes(B.bone)) { n++; return [...v, B.bone]; } return v; });
    if (n) delete r._cells;
  }
  return n;
}
// the craft hook: head quality, handle look and aspects, magic-tree sticks
export function qualityCraft(st, inputs) {
  const d = ITEMS[st?.id]; if (!d) return;
  if (gearOf(st.id)) {
    applyQuality(st, craftQuality(inputs));
    const handle = (inputs || []).find(s => s && isHandle(s.id));
    if (handle?.id === B.bone) st.handle = 'bone';   // the art lane draws a pale handle
    if (handle?.ess?.a && Object.keys(handle.ess.a).length) { const e = st.ess ? { ...st.ess } : { v: 1, o: 'made', t: 0, a: {} }; e.a = { ...(e.a || {}) }; for (const k in handle.ess.a) e.a[k] = Math.max(e.a[k] || 0, handle.ess.a[k]); if (handle.ess.w) e.w = handle.ess.w; if (handle.ess.from) e.handleFrom = handle.ess.from; st.ess = e; }   // the handle is what counts
  }
  if (st.id === B.stick || /_planks$/.test(d.name)) {   // a magic tree's wood keeps its tree
    const src = (inputs || []).find(s => s && treeOf(s.id)), tree = src ? treeOf(src.id) : treeOf(st.id);
    if (tree) st.ess = makeEss('tree', 1, { ...(src?.ess?.a || {}), ...TREE_ASPECT[tree] }, src?.ess?.q);
  }
}
let installed = null;
system({
  name: 'parity_quality',
  tick(g) {
    if ((g.ticks || 0) % 100 === 0) bonesForSticks();   // recipes registered later (finalizeRecipes) get bones too
    if (installed === g) return; installed = g;
    if (!MATERIAL_FLAGS.variance) setMaterialVariance(true);   // on by default (Leif): bounded, mean classic
    bonesForSticks();
    if (!HOOKS.craft.includes(qualityCraft)) HOOKS.craft.push(qualityCraft);
    const E = g.entities;
    if (E?.dropItem && !E.dropItem.parityQuality) {   // every dropped unit of a material rolls its own make
      const d0 = E.dropItem.bind(E);
      E.dropItem = (id, n, x, y, z, extra) => {
        if (id && materialOf(id) && !(extra?.ess && extra.ess.q !== undefined) && !extra?.units) { const q = rollQuality(); if (q) extra = { ...(extra || {}), ess: { ...(extra?.ess || { v: 1, o: null, t: 0, a: {} }), q } }; }
        return d0(id, n, x, y, z, extra);
      };
      E.dropItem.parityQuality = true;
    }
  },
});
export { MATERIAL_FLAGS };
