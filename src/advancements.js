// Advancements: no quest list, no chapters. Milestones are discovered by playing; each appears only
// once earned, and the advancement screen shows what you have done plus the faint outline of what is
// next to it. The story lives in the world (ruins, inscriptions, loot), not in the HUD.
import { BY_NAME as B, ITEMS } from './blocks.js';

const LOGS = () => [B.oak_log, B.birch_log, B.pine_log].filter(Boolean);
// id, parent, title, description (shown once earned), icon item, kind (task|goal|challenge)
export const ADV = [
  ['root', null, 'Emberwild', '', 'grass'],
  ['splinters', 'root', 'Splinters', 'Wood.', 'oak_log'],
  ['bench', 'splinters', 'A Bench of One\'s Own', 'A place to make things.', 'crafting_table'],
  ['hill', 'bench', 'Cut From the Hill', 'Stone answers stone.', 'stone_pickaxe'],
  ['warm', 'hill', 'Kiln-Warm', 'Heat.', 'kiln'],
  ['grey', 'warm', 'Grey Metal', 'Iron.', 'iron_ingot'],
  ['sharper', 'grey', 'Sharper Things', 'Deeper.', 'iron_pickaxe'],
  ['stratum', 'sharper', 'Below the Sixteenth Stratum', 'It fell from somewhere.', 'skycrystal'],
  ['glass', 'stratum', 'Glass of Sky', '', 'skycrystal_pickaxe', 'goal'],
  ['written', 'stratum', 'Written in Starlight', 'Words that stay.', 'arcane_table'],
  ['meets', 'sharper', 'Where Water Meets Fire', '', 'obsidian'],
  ['floor', 'meets', 'The Floor of the World', '', 'cinderstone', 'goal'],
  ['hoard', 'floor', 'Hoarded Embers', 'Still warm.', 'ember_core'],
  ['eyes', 'hoard', 'Eyes That See Far', 'It looks back.', 'void_eye'],
  ['rift', 'eyes', 'Rift', '', 'palestone', 'goal'],
  ['crystals', 'rift', 'Unanchored', '', 'void_crystal', 'challenge'],
  ['dawn', 'rift', 'The Dawn Returns', '', 'heart_of_dawn', 'challenge'],
  ['walls', 'bench', 'Four Walls', 'Home.', 'bed'],
  ['eat', 'splinters', 'Something to Eat', '', 'apple'],
  ['seeds', 'eat', 'Seeds of Tomorrow', '', 'wheat'],
  ['remnants', 'root', 'Remnants', 'Someone was here.', 'lore_tablet'],
  ['footsteps', 'remnants', 'Footsteps of the Keepers', '', 'book', 'goal'],
  ['hearth', 'remnants', 'Old Hearth', '', 'chest'],
  ['bog', 'root', 'Back to the Bog', '', 'iron_sword'],
  ['horizon', 'root', 'Far Horizon', '', 'pine_log', 'goal'],
  ['summit', 'horizon', 'Summit', '', 'snow_block', 'goal'],
].map(([id, parent, title, desc, icon, kind = 'task']) => ({ id, parent, title, desc, icon, kind }));
export const BY_ID = Object.fromEntries(ADV.map(a => [a.id, a]));

export class Advancements {
  constructor(game) {
    this.game = game;
    this.s = { earned: {}, lore: [], seenChests: [] };
    const ev = game.events, mine = (f) => (...a) => { if (game.adv === this) f(...a); };
    ev.on('pickup', mine((id) => {
      if (LOGS().includes(id)) this.earn('splinters');
      if (id === B.skycrystal) this.earn('stratum');
      if (id === B.obsidian) this.earn('meets');
      if (id === B.ember_core) this.earn('hoard');
      if (id === B.heart_of_dawn) this.earn('dawn');
    }));
    ev.on('craft', mine((id) => {
      if (id === B.crafting_table) this.earn('bench');
      if ([B.stone_pickaxe, B.iron_pickaxe, B.skycrystal_pickaxe].includes(id)) this.earn('hill');
      if (id === B.iron_pickaxe) this.earn('sharper');
      if (ITEMS[id]?.tool && ITEMS[id].name.startsWith('skycrystal_')) this.earn('glass');
      if (id === B.void_eye) this.earn('eyes');
    }));
    ev.on('smelt', mine((id) => { this.earn('warm'); if (id === B.iron_ingot) this.earn('grey'); }));
    ev.on('eat', mine(() => this.earn('eat')));
    ev.on('mine', mine((id) => { if (id === B.wheat_3) this.earn('seeds'); }));
    ev.on('kill', mine((e) => { if (e.type === 'mirewalker') this.earn('bog'); }));
    ev.on('chest', mine((key, filled) => { if (filled && !this.s.seenChests.includes(key)) { this.s.seenChests.push(key); this.earn('hearth'); } }));
    ev.on('lore', mine((key) => {
      this.earn('remnants');
      if (!this.s.lore.includes(key)) this.s.lore.push(key);
      if (this.s.lore.length >= 3) this.earn('footsteps');
    }));
    ev.on('flag', mine((f) => {
      const map = { house: 'walls', enchanted: 'written', visited1: 'floor', visited2: 'rift', crystals: 'crystals', boss: 'dawn' };
      if (map[f]) this.earn(map[f]);
    }));
  }
  has(id) { return !!this.s.earned[id]; }
  earn(id) {
    if (this.has(id) || !BY_ID[id]) return;
    // an advancement implies its ancestors (picking up obsidian from a chest still means you got there)
    const a = BY_ID[id];
    if (a.parent && !this.has(a.parent)) this.earn(a.parent);
    this.s.earned[id] = Date.now();
    if (id === 'root') return;
    this.game.ui.advancementToast(a);
    this.game.audio.play({ task: 'adv_task', goal: 'adv_goal', challenge: 'adv_challenge' }[a.kind] || 'adv_task');   // a task blooms a little, a goal more, a challenge in full (audio/moments.js)
    if (a.kind !== 'task') this.game.player.addXp(a.kind === 'challenge' ? 50 : 10);
  }
  // called every second: things measured rather than evented
  tick() {
    const p = this.game.player, sp = this.game.worldSpawn;
    if (sp && Math.hypot(p.pos.x - sp[0], p.pos.z - sp[2]) > 1000) this.earn('horizon');
    if (p.pos.y > 300 && this.game.world.dim === 0) this.earn('summit');
  }
  // visible on the advancement screen: earned ones, plus unearned children of earned ones (title only)
  visible() { return ADV.filter(a => this.has(a.id) || (a.parent && this.has(a.parent))); }
  load(s) { if (s?.earned) this.s = Object.assign(this.s, s); this.earn('root'); }

  // carry progress over from the old chapter system (saves from v1/v2)
  fromStory(st) {
    if (!st) return;
    const c = st.c || {}, cr = st.crafted || [], f = st.flags || {};
    const give = (cond, id) => { if (cond) this.s.earned[id] = this.s.earned[id] || Date.now(); };
    give(true, 'root');
    give(c.logs > 0 || st.chapter >= 1, 'splinters');
    give(cr.includes(B.crafting_table), 'bench');
    give(cr.includes(B.stone_pickaxe) || cr.includes(B.iron_pickaxe), 'hill');
    give(c.iron > 0 || cr.includes(B.kiln) && c.iron > 0, 'warm');
    give(c.iron > 0, 'grey');
    give(cr.includes(B.iron_pickaxe), 'sharper');
    give(c.sky > 0, 'stratum');
    give(f.enchanted, 'written');
    give(c.obsidian > 0, 'meets');
    give(f.visited1, 'floor');
    give(c.cores > 0, 'hoard');
    give(c.eyes > 0, 'eyes');
    give(f.visited2, 'rift');
    give(f.crystals, 'crystals');
    give(f.boss, 'dawn');
    give(f.house, 'walls');
    give((st.lore || []).length > 0, 'remnants');
    give((st.lore || []).length >= 3, 'footsteps');
    this.s.lore = (st.lore || []).map(i => 'legacy:' + i);
  }
}
