// Hearthstone: the example mod of docs/MODDING.md. One of everything:
//   a block with a painted texture (hearthstone) and one from a PNG (hearth bricks), recipes, a kiln recipe,
//   a mob with its own AI and a spawn rule (the hearth sprite), a structure you can place from the editor's library
//   or with /structure hearth_shrine, the same shrine generated in the world (worldgen export), a feature
//   (ember moss on stone), a sound, a command, an event and per-mod storage.
// Edit and save while the game runs (?dev): it reloads in about two seconds.
export const meta = {
  id: 'hearthstone',
  name: 'Hearthstone',
  version: '1.0.0',
  api: 1,                                  // the modding API major version this mod is written for
  deps: { emberwild: '>=1.0.0' },          // other mods by id with a version range; 'emberwild' is the game API
  description: 'A warm stone, a shy sprite and the little shrines it guards.',
};

// the shrine, shared by the editor library (api.structure) and worldgen (w.structure): set(x, y, z, id)
function shrine(set, x, y, z, B, stone, brick) {
  for (let dx = -3; dx <= 3; dx++) for (let dz = -3; dz <= 3; dz++) {
    const r = Math.max(Math.abs(dx), Math.abs(dz));
    set(x + dx, y - 1, z + dz, r === 3 ? B.cobblestone : brick);                     // floor
    for (let dy = 0; dy < 5; dy++) set(x + dx, y + dy, z + dz, 0);                    // clear the air above
  }
  for (const [dx, dz] of [[-2, -2], [2, -2], [-2, 2], [2, 2]]) for (let dy = 0; dy < 3; dy++) set(x + dx, y + dy, z + dz, brick);   // pillars
  for (let dx = -2; dx <= 2; dx++) for (let dz = -2; dz <= 2; dz++) set(x + dx, y + 3, z + dz, Math.abs(dx) === 2 || Math.abs(dz) === 2 ? brick : B.oak_slab ?? brick);
  set(x, y, z, stone);                                                                // the hearthstone on its plinth
}

export default async function (api) {
  const { B } = api;

  // a block painted pixel by pixel: px(x, y, [r, g, b, a]) on a 16x16 tile, rng() is seeded per tile
  const stone = api.block({
    name: 'hearthstone', display: 'Hearthstone', light: 11, hardness: 1.5, tool: 'pick', sound: 'stone',
    texture: (px, rng) => {
      for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
        const d = Math.hypot(x - 7.5, y - 7.5), glow = Math.max(0, 1 - d / 7);
        px(x, y, [90 + glow * 165, 60 + glow * 120 + rng() * 20, 50 + glow * 30, 255]);
      }
    },
    onUse: ({ game }) => { api.play('hearth_hum'); return false; },   // right click: a hum; false lets the click go on (placing against it)
  });

  // a block from a PNG next to this file (mods/examples/hearthstone/textures/hearth_brick.png)
  const brick = api.block({ name: 'hearth_bricks', display: 'Hearth Bricks', hardness: 2, tool: 'pick', texture: await api.image('textures/hearth_brick.png') });

  // recipes: shaped (pattern + key), shapeless, kiln
  api.shaped(['CTC', 'TCT', 'CTC'], { C: B.cobblestone, T: B.torch }, stone, 2);
  api.shapeless([B.bricks ?? B.cobblestone, B.coal ?? B.torch], brick, 2);
  api.smelt(stone, B.glass);

  // a sound (a tiny synth) and a mob: a hearth sprite that drifts about and follows you while you hold a hearthstone
  api.sound('hearth_hum', { wave: 'triangle', freq: 220, to: 330, dur: 0.35, vol: 0.2 });
  api.mob('hearth_sprite', {
    display: 'Hearth Sprite', w: 0.5, h: 0.6, health: 6, speed: 0.05, xp: 1, dims: [0],
    drops: [[B.glowstone_dust ?? B.torch, 0, 1, 1]],
    model: () => api.models.box({ w: 6, h: 6, d: 6, color: '#ffb060', glow: true, eye: '#3a1a08' }),
    // ai(entities, e, ctx): return { mx, mz } (a direction to walk); ctx has dx, dy, dz, dist (to the player), game, face(dx, dz)
    ai: (E, e, c) => {
      const held = c.game.player?.held?.();
      if (held?.id === stone && c.dist < 12 && c.dist > 2.5) { c.face(c.dx, c.dz); return { mx: c.dx, mz: c.dz }; }
      const ai = e.ai;
      if (--ai.t <= 0) { ai.t = 40 + Math.random() * 80; const a = Math.random() * 6.283; ai.wx = Math.random() < 0.6 ? Math.sin(a) : 0; ai.wz = ai.wx ? Math.cos(a) : 0; }
      if (ai.wx || ai.wz) c.face(ai.wx, ai.wz);
      return { mx: ai.wx, mz: ai.wz };
    },
    spawn: { dim: 'overworld', cat: 'creature', w: 4, n: [1, 2] },   // rare, in groups of one or two
  });

  // a structure: /structure hearth_shrine, or the editor's library (G, then ▤)
  api.structure('hearth_shrine', (set, x, y, z) => shrine(set, x, y, z, B, stone, brick));

  // a command, an event and per-mod storage
  api.command('hearth', () => { api.give(stone, 4); api.chat('Four warm stones.'); }, 'gives four hearthstones');
  api.on('break', (x, y, z, id) => { if (id === stone) api.store.set('broken', api.store.get('broken', 0) + 1); });
  return () => { /* cleanup when the mod unloads: everything registered through api is removed for you */ };
}

// worldgen runs in every chunk worker and on the multiplayer server: no DOM here, only w (src/modgen.js)
export function worldgen(w) {
  const { B } = w;
  // a shrine in about every third 160-block cell of the overworld, on grassland
  w.structure('hearth_shrine', {
    dims: [0], spacing: 160, chance: 0.35, reach: [4, 6, 4],
    biomes: null,                                     // or a list of biome names: ['plains', 'meadow']
    build: (set, x, y, z) => shrine(set, x, y, z, B, B.hearthstone, B.hearth_bricks),
  });
  // a feature: a few glowing hearthstone seams in deep stone, one section at a time
  w.feature('hearth_seams', {
    dims: [0], chance: 0.08, y: [-64, 40],
    place(s) {
      for (let k = 0; k < 6; k++) {
        const x = s.x0 + ((s.rand() * 16) | 0), y = s.y0 + ((s.rand() * 16) | 0), z = s.z0 + ((s.rand() * 16) | 0);
        if (s.get(x, y, z) === B.stone) s.set(x, y, z, B.hearthstone);
      }
    },
  });
}
