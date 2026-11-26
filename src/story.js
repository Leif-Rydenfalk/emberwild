// "The Fading Dawn": an eight-chapter quest line told through waystone tablets, chapter cards and
// objectives tracked from gameplay events.
import { BY_NAME as B } from './blocks.js';

export const LORE = [
  { title: 'The First Tablet', text: [
    'Kindler, you wake because the sun is dying.',
    'Once the Dawn Heart burned at the center of the sky. The Keepers of Lumen tended it, and the world was warm.',
    'Then the Hollow Warden came out of the Void Isles, a thing made of the silence between stars. It tore the Heart from the sky and carried it home.',
    'What light remains is only the Heart\'s memory. Each day is a little shorter in spirit, if not in hours.',
    'We Keepers are gone. We left these waystones so that someone might follow. Gather wood. Build fire. Build a home. Then go further than we could.' ] },
  { title: 'On Shelter', text: [
    'The Mirewalkers rose from the bogs the night the Heart fell. They fear the sun, what little of it is left.',
    'A home with walls, a roof and a bed is a small sun of its own. Sleep in one and the night passes you by.',
    'The Keepers built in stone and timber. Glass to see the dark coming. Doors to keep it out.' ] },
  { title: 'Stone and Fire', text: [
    'Beneath the grass lies stone; beneath the stone, iron. A kiln of cobble turns ore into tools that will not break against the deep.',
    'Deeper still, below the sixteenth stratum, sky-crystal grows where light fell in the first age. It cuts what iron cannot.' ] },
  { title: 'The Arcane Art', text: [
    'The Keepers bound starlight into blue azurite and wrote it into their tools.',
    'An arcane table, ringed by books, will show you three possible futures for any blade or pick. Spend what you have learned to choose one.' ] },
  { title: 'The Ember Gate', text: [
    'When the Heart was torn away, its embers fell through the floor of the world and kindled a second realm beneath it.',
    'Obsidian is where water met that fire. Frame a doorway of it, four wide and five tall, and strike flint across it. The gate will open.' ] },
  { title: 'Cores of Cinder', text: [
    'In the Ember Realm the Cinder Imps hoard the Heart\'s fallen embers, the cores. They are hot, and they hate thieves.',
    'Four cores would be enough. Bind them with azurite and they become eyes that can see into the Void.' ] },
  { title: 'Eyes of the Void', text: [
    'Riftstone is obsidian that has been shown the Void. Ring a doorway with it and strike flint. The Warden will feel you coming.',
    'It draws strength from the crystals on the obsidian spires around its isle. Break them first, by pick or by arrow.' ] },
  { title: 'The Last Keeper', text: [
    'If you are reading this, you have walked further than any of us.',
    'Take the Heart back. You do not need to put it in the sky. Hold it, and the sky will remember.',
    'Then build. The world is yours to rekindle.' ] },
];

const has = (g, id, n = 1) => g.player.count(id) >= n;
export const CHAPTERS = [
  { title: 'Chapter I: Awakening', sub: 'The sun is dying. Someone has to begin.', goals: [
    { text: 'Read the waystone tablet', done: s => s.lore.includes(0) },
    { text: 'Gather 6 logs', done: (s) => s.c.logs >= 6 },
    { text: 'Craft a crafting table', done: s => s.crafted.includes(B.crafting_table) },
  ] },
  { title: 'Chapter II: A Hearth of One\'s Own', sub: 'Walls, a roof and a bed: a small sun of your own.', goals: [
    { text: 'Craft a wooden pickaxe', done: s => s.crafted.includes(B.wooden_pickaxe) },
    { text: 'Craft a bed (wool from Woolbacks or string)', done: s => s.crafted.includes(B.bed) },
    { text: 'Sleep in a bed inside a closed house', done: s => s.flags.house },
  ] },
  { title: 'Chapter III: Stone and Fire', sub: 'Iron waits under the stone.', goals: [
    { text: 'Craft a kiln', done: s => s.crafted.includes(B.kiln) },
    { text: 'Smelt 3 iron ingots', done: s => s.c.iron >= 3 },
    { text: 'Craft an iron pickaxe', done: s => s.crafted.includes(B.iron_pickaxe) },
  ] },
  { title: 'Chapter IV: The Deep Light', sub: 'Below the sixteenth stratum, sky-crystal grows.', goals: [
    { text: 'Mine skycrystal', done: s => s.c.sky >= 1 },
    { text: 'Collect obsidian (pour water on lava, mine with skycrystal)', done: s => s.c.obsidian >= 10 },
    { text: 'Enchant an item at an arcane table (optional: press Skip)', done: s => s.flags.enchanted || s.flags.skip4 },
  ] },
  { title: 'Chapter V: The Ember Gate', sub: 'The embers fell through the floor of the world.', goals: [
    { text: 'Craft a flint striker', done: s => s.crafted.includes(B.flint_striker) },
    { text: 'Light an obsidian gate (4 wide, 5 tall frame)', done: s => s.flags.emberGate },
    { text: 'Enter the Ember Realm', done: s => s.flags.visited1 },
  ] },
  { title: 'Chapter VI: Cores of Cinder', sub: 'The imps hoard what fell.', goals: [
    { text: 'Collect 4 ember cores from Cinder Imps', done: s => s.c.cores >= 4 },
    { text: 'Craft 3 void eyes', done: s => s.c.eyes >= 3 },
  ] },
  { title: 'Chapter VII: Eyes of the Void', sub: 'The Warden will feel you coming.', goals: [
    { text: 'Craft riftstone', done: s => s.crafted.includes(B.riftstone) },
    { text: 'Light a riftstone gate', done: s => s.flags.voidGate },
    { text: 'Enter the Void Isles', done: s => s.flags.visited2 },
  ] },
  { title: 'Chapter VIII: The Hollow Warden', sub: 'Take back the Dawn Heart.', goals: [
    { text: 'Shatter the void crystals on the spires', done: s => s.flags.crystals },
    { text: 'Defeat the Hollow Warden', done: s => s.flags.boss },
  ] },
  { title: 'Epilogue: Rekindled', sub: 'The sky remembers. The world is yours.', goals: [
    { text: 'Build anything. Mods and agents can extend the world live.', done: () => false },
  ] },
];

export class Story {
  constructor(game) {
    this.game = game;
    this.s = { chapter: 0, lore: [], crafted: [], flags: {}, c: { logs: 0, iron: 0, sky: 0, obsidian: 0, cores: 0, eyes: 0 } };
    const ev = game.events;
    const mine = (f) => (...a) => { if (game.story === this) f(...a); };
    ev.on('pickup', mine((id, n) => {
      if ([B.oak_log, B.birch_log, B.pine_log].includes(id)) this.s.c.logs += n;
      if (id === B.skycrystal) this.s.c.sky += n;
      if (id === B.obsidian) this.s.c.obsidian += n;
      if (id === B.ember_core) this.s.c.cores += n;
      this.check();
    }));
    ev.on('craft', mine((id, n) => {
      if (!this.s.crafted.includes(id)) this.s.crafted.push(id);
      if (id === B.void_eye) this.s.c.eyes += n;
      if (id === B.iron_ingot) this.s.c.iron += n;
      this.check();
    }));
    ev.on('smelt', mine((id, n) => { if (id === B.iron_ingot) this.s.c.iron += n; this.check(); }));
    ev.on('flag', mine((f) => { this.s.flags[f] = true; this.check(); }));
    ev.on('lore', mine((i) => { if (!this.s.lore.includes(i)) this.s.lore.push(i); this.check(); }));
  }
  load(s) { if (s) this.s = Object.assign(this.s, s, { c: Object.assign(this.s.c, s.c || {}) }); }
  get chapter() { return CHAPTERS[Math.min(this.s.chapter, CHAPTERS.length - 1)]; }
  check() {
    const ch = this.chapter;
    if (this.s.chapter >= CHAPTERS.length - 1) { this.game.ui.questUpdate(); return; }
    if (ch.goals.every(g => g.done(this.s))) {
      this.s.chapter++;
      const next = this.chapter;
      this.game.ui.chapterCard(next.title, next.sub);
      this.game.audio.play('chapter');
      this.game.player.addXp(10 + this.s.chapter * 5);
      if (this.s.chapter === CHAPTERS.length - 1) this.game.dawnRestored = true;
      this.check();
    }
    this.game.ui.questUpdate();
  }
  skip() { if (this.s.chapter === 3) { this.s.flags.skip4 = true; this.check(); } }
}
