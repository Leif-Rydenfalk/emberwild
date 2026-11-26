// Builder's Kit: an example Emberwild mod. Edit and save this file while the game runs; it reloads live.
export const version = 1;

export default function (api) {
  const { B } = api;

  // A glowing glass block with a painted texture.
  const prism = api.block({
    name: 'prism_glass', display: 'Prism Glass', light: 12, hardness: 0.3, sound: 'glass',
    opaque: false, cutout: true,
    texture: (px, rng) => {
      for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
        const edge = x === 0 || y === 0 || x === 15 || y === 15;
        const hue = (x + y) / 30;
        px(x, y, edge ? [255, 255, 255, 255] : [120 + 135 * hue, 80 + 100 * (1 - hue), 255, 140 + rng() * 60]);
      }
    },
  });
  api.shapeless([B.glass, B.sunshard_dust], prism, 2);

  // /structure cottage: a furnished starter house in front of you.
  api.structure('cottage', (set, x, y, z) => {
    const W = 7, D = 6, H = 4;
    for (let dx = -1; dx <= W; dx++) for (let dz = -1; dz <= D; dz++) set(x + dx, y - 1, z + dz, B.cobblestone);
    for (let dx = 0; dx < W; dx++) for (let dz = 0; dz < D; dz++) for (let dy = 0; dy < H; dy++) {
      const wall = dx === 0 || dz === 0 || dx === W - 1 || dz === D - 1;
      const corner = (dx === 0 || dx === W - 1) && (dz === 0 || dz === D - 1);
      let b = 0;
      if (wall) b = corner ? B.oak_log : (dy === 1 && (dx === 2 || dx === 4) && (dz === 0 || dz === D - 1)) ? B.glass_pane : B.oak_planks;
      set(x + dx, y + dy, z + dz, b);
    }
    // gabled roof of stairs
    for (let k = 0; k <= 3; k++) for (let dz = -1; dz <= D; dz++) {
      set(x - 1 + k, y + H + k, z + dz, B.oak_stairs_0);
      set(x + W - k, y + H + k, z + dz, B.oak_stairs_0 + 1);
      if (k === 3) for (let dx = k; dx <= W - 1 - k; dx++) set(x - 1 + dx + 1, y + H + k, z + dz, B.oak_slab);
    }
    for (let dx = 0; dx < W; dx++) for (let dz = 0; dz < D; dz++) set(x + dx, y + H, z + dz, (dx === 0 || dx === W - 1 || dz === 0 || dz === D - 1) ? B.oak_planks : B.oak_planks);
    // door, bed, table, kiln, chest, torches
    set(x + 3, y, z, B.oak_door_000); set(x + 3, y + 1, z, B.oak_door_000 + 1);
    set(x + 1, y, z + D - 2, B.bed); set(x + 5, y, z + D - 2, B.crafting_table); set(x + 5, y, z + 1, B.kiln); set(x + 1, y, z + 1, B.chest);
    set(x + 3, y + 2, z + D - 2, B.torch); set(x + 1, y + 2, z + 2, B.torch); set(x + 5, y + 2, z + 2, B.torch);
  });

  // /structure lighthouse: a tall tower crowned with prism glass.
  api.structure('lighthouse', (set, x, y, z) => {
    for (let dy = 0; dy < 22; dy++) for (let dx = -3; dx <= 3; dx++) for (let dz = -3; dz <= 3; dz++) {
      const d = dx * dx + dz * dz;
      if (d > 10) continue;
      const ring = d > 5;
      set(x + dx, y + dy, z + dz, ring ? ((Math.floor(dy / 3) % 2) ? B.white_wool : B.red_wool) : dy === 0 ? B.stone_bricks : 0);
    }
    for (let dy = 0; dy < 21; dy++) set(x, y + dy, z, B.ladder);
    for (let dx = -2; dx <= 2; dx++) for (let dz = -2; dz <= 2; dz++) { set(x + dx, y + 22, z + dz, B.stone_bricks); set(x + dx, y + 24, z + dz, B.stone_slab); }
    for (const [dx, dz] of [[-2, -2], [2, -2], [-2, 2], [2, 2]]) set(x + dx, y + 23, z + dz, B.oak_fence);
    set(x, y + 23, z, prism);
  });

  api.command('kit', (args, game) => {
    for (const [id, n] of [[B.oak_planks, 64], [B.glass, 32], [B.torch, 32], [B.oak_door, 4], [B.bed, 1], [B.oak_stairs_0, 32], [prism, 16]]) api.give(id, n);
    api.chat('Builder kit delivered.');
  }, 'give building materials');

  api.toast('Builder\'s Kit ready: /structure cottage, /structure lighthouse, /kit');
}
