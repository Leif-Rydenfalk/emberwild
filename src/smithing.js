// Smithing: the upgrade to the top tier (Embersteel, from slag mined in the Ember Realm) and armour trims.
// Pure (node-safe). Slots: [template, base, addition]. The result keeps everything the base stack carries
// (enchantments, damage, name, prior work, hidden magic, trim); only the id changes, or a trim is added.
import { ITEMS, BY_NAME } from './blocks.js';

export const TOP_TIER = 'embersteel';
export const UPGRADE_FROM = 'skycrystal';
export const UPGRADE_TEMPLATE = 'upgrade_template';
export const UPGRADE_MATERIAL = 'embersteel_ingot';
// trim patterns: template item name -> pattern key (templates come from structure loot)
export const TRIM_PATTERNS = { trim_tide: 'tide', trim_ember: 'ember', trim_hush: 'hush', trim_keeper: 'keeper', trim_dusk: 'dusk', trim_vault: 'vault' };
// trim materials: item name -> colour the trim is tinted with
export const TRIM_MATERIALS = {
  iron_ingot: '#d8d8e0', gold_ingot: '#ffd030', skycrystal: '#5ff2ff', azurite: '#2a5cff', lumen_shard: '#2ad08a',
  ember_quartz: '#f0ece0', embersteel_ingot: '#7a2a2a', copper_ingot: '#d07a4a', sunshard_dust: '#ffd870',
};
const nm = id => ITEMS[id]?.name || '';
const copy = s => JSON.parse(JSON.stringify(s));

export function upgradeTarget(baseId) {
  const n = nm(baseId);
  if (!n.startsWith(UPGRADE_FROM + '_')) return null;
  const to = BY_NAME[TOP_TIER + n.slice(UPGRADE_FROM.length)];
  return to === undefined ? null : to;
}
// -> { result, kind: 'upgrade' | 'trim' } or null
export function smith(template, base, addition) {
  if (!template || !base || !addition) return null;
  const t = nm(template.id), a = nm(addition.id), bd = ITEMS[base.id];
  if (t === UPGRADE_TEMPLATE && a === UPGRADE_MATERIAL) {
    const to = upgradeTarget(base.id); if (to === null) return null;
    const out = copy(base); out.id = to; out.n = 1;
    return { result: out, kind: 'upgrade' };
  }
  if (TRIM_PATTERNS[t] && bd?.armor && TRIM_MATERIALS[a]) {
    const trim = { p: TRIM_PATTERNS[t], m: a };
    if (base.trim && base.trim.p === trim.p && base.trim.m === trim.m) return null;
    const out = copy(base); out.trim = trim; out.n = 1;
    return { result: out, kind: 'trim' };
  }
  return null;
}
// consume one of each input after the result is taken
export function consume(slots) { for (let i = 0; i < 3; i++) if (slots[i] && --slots[i].n <= 0) slots[i] = null; }
export const trimColor = (stack) => (stack?.trim ? TRIM_MATERIALS[stack.trim.m] : null);
