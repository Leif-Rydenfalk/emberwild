// Plain real-world names for things. Internal ids/names stay the same so saves never break.
import { ITEMS, BY_NAME } from './blocks.js';
import { MOBS } from './entities.js';

const N = {
  oak_log: 'Oak Wood', birch_log: 'Birch Wood', pine_log: 'Spruce Wood', oak_planks: 'Oak Planks', birch_planks: 'Birch Planks', pine_planks: 'Spruce Planks',
  pine_leaves: 'Spruce Leaves', reeds: 'Sugar Cane', reed_stalk: 'Sugar Cane', kiln: 'Furnace', kiln_lit: 'Furnace',
  azurite: 'Lapis Lazuli', azurite_ore: 'Lapis Lazuli Ore', azurite_block: 'Block of Lapis Lazuli',
  skycrystal: 'Diamond', skycrystal_ore: 'Diamond Ore', skycrystal_block: 'Block of Diamond',
  iron_block: 'Block of Iron', gold_block: 'Block of Gold', ember_quartz: 'Quartz', ember_quartz_ore: 'Quartz Ore', quartz_block: 'Block of Quartz',
  arcane_table: 'Enchanting Table', flint_striker: 'Flint and Steel', blastkeg: 'Powder Keg', spore_sac: 'Gunpowder',
  raw_meat: 'Raw Mutton', cooked_meat: 'Cooked Mutton', snowy_grass: 'Snowy Grass', glow_lamp: 'Lantern Block', sunshard: 'Sunstone', sunshard_dust: 'Sunstone Dust',
  red_flower: 'Poppy', yellow_flower: 'Dandelion', tall_grass: 'Grass', pumpkin: 'Pumpkin', jack_lantern: "Jack o'Lantern",
  wheat_seeds: 'Wheat Seeds', water_bucket: 'Water Bucket', lava_bucket: 'Lava Bucket', golden_apple: 'Golden Apple',
  lumen_shard: 'Emerald', lumen_block: 'Block of Emerald', beacon: 'Beacon', ash_skull: 'Soul Skull', ashsoil: 'Soul Silt', triad_star: 'Triad Star',
};
for (const t of ['wooden', 'stone', 'iron', 'skycrystal']) for (const k of ['pickaxe', 'axe', 'shovel', 'sword', 'hoe']) {
  N[`${t}_${k}`] = `${{ wooden: 'Wooden', stone: 'Stone', iron: 'Iron', skycrystal: 'Diamond' }[t]} ${k[0].toUpperCase() + k.slice(1)}`;
}
for (const s of ['helmet', 'chestplate', 'leggings', 'boots']) { N[`skycrystal_${s}`] = `Diamond ${s[0].toUpperCase() + s.slice(1)}`; }

const M = { woolback: 'Sheep', snoutling: 'Pig', cluckling: 'Chicken', mirewalker: 'Zombie', bone_archer: 'Skeleton', crawler: 'Spider', magma_blob: 'Magma Blob', cinder_skeleton: 'Soul Skeleton' };

export function applyNames() {
  for (const [n, d] of Object.entries(N)) { const id = BY_NAME[n]; if (id !== undefined && ITEMS[id]) ITEMS[id].display = d; }
  for (const [n, d] of Object.entries(M)) if (MOBS[n]) MOBS[n].display = d;
}
