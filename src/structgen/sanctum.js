// The Keeper sanctum (our stronghold): a gigantic multi-layer ancient civilisation under the sea floor.
// Layer A (y .. y+9): the portal hall FIRST (twelve frames over a lava pit, built before anything else),
// four great wings (throne room, library, great hall, war room) and four corner rooms (kitchen, barracks,
// chapel, armoury) all linked by corridors. Layer B (12 below): a pillared undercroft with vault cells,
// a sealed cistern, bone remains and a spawner cell. Lit with chained medieval lanterns, braziers and candles.
// K = { B, hash3, seed, chest(cv,x,y,z,p), tablet(cv,x,y,z,p), bed, ground(x,z), wet(x,z) }
export function buildSanctum(cv, s, K) {
  const { B, hash3 } = K, X = s.x, Z = s.z, yA = s.y, yB = s.layers > 1 ? yA - 12 : null, H = 9;
  if (!cv.touches(X - 44, Z - 44, X + 44, Z + 44)) return;
  const W = (x, y, z) => { const r = hash3(x, y, z, K.seed + s.id); return r < 0.18 ? B.mossy_stone_bricks : r < 0.34 ? B.cracked_stone_bricks : y < 40 && r < 0.5 ? B.duskstone_bricks : B.stone_bricks; };
  const put = (x, y, z, b) => { if (b !== undefined && b !== null) cv.set(x, y, z, b); };
  const hit = (x0, z0, x1, z1) => cv.touches(x0 - 1, z0 - 1, x1 + 1, z1 + 1);
  const rr = (x, z, k) => hash3(x, k, z, K.seed + s.id);
  // a sealed room; interior y0..y0+h-1, floor y0-1, ceiling y0+h
  const room = (cx, cz, hx, hz, y0, h, floor) => {
    if (!hit(X + cx - hx, Z + cz - hz, X + cx + hx, Z + cz + hz)) return;
    cv.box(X + cx - hx, y0 - 1, Z + cz - hz, X + cx + hx, y0 + h, Z + cz + hz, (x, y, z) => {
      const e = Math.abs(x - X - cx) === hx || Math.abs(z - Z - cz) === hz;
      if (y === y0 - 1) return floor ? floor(x, z) : W(x, y, z);
      if (e || y === y0 + h) return W(x, y, z);
      return 0;
    });
  };
  // a straight 3-wide corridor from (ax,az) to (bx,bz) (axis aligned), lit every 6 blocks
  const link = (ax, az, bx, bz, y0, w = 1) => {
    const dx = Math.sign(bx - ax), dz = Math.sign(bz - az), n = Math.max(Math.abs(bx - ax), Math.abs(bz - az));
    if (!hit(X + Math.min(ax, bx) - 3, Z + Math.min(az, bz) - 3, X + Math.max(ax, bx) + 3, Z + Math.max(az, bz) + 3)) return;
    for (let t = 0; t <= n; t++) for (let o = -w - 1; o <= w + 1; o++) {
      const x = X + ax + dx * t + (dz ? o : 0), z = Z + az + dz * t + (dx ? o : 0);
      for (let k = -1; k <= 5; k++) {
        const edge = Math.abs(o) === w + 1 || k === -1 || k === 5;
        if (edge) put(x, y0 + k, z, W(x, y0 + k, z)); else put(x, y0 + k, z, k === 0 && o === 0 ? B.red_carpet : 0);
      }
    }
    for (let t = 3; t < n; t += 6) { const x = X + ax + dx * t, z = Z + az + dz * t; put(x, y0 + 4, z, B.iron_chain); put(x, y0 + 3, z, B.old_lantern); }
  };
  // a chained lantern hanging from a ceiling block at height yc
  const hang = (x, yc, z, len = 2) => { for (let i = 1; i <= len; i++) put(x, yc - i, z, B.iron_chain); put(x, yc - len - 1, z, B.old_lantern); };
  const brazier = (x, y, z) => { put(x, y, z, B.campfire); for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) put(x + a, y, z + b, B.iron_bars); };
  const banner = (x, y, z, face, col = 'crimson') => put(x, y, z, B['banner_' + col + '_' + face] ?? B.banner);
  const lx = (cx) => X + cx, lz = (cz) => Z + cz;
  const frame = (cx, cz, y0) => { for (let a = -1; a <= 1; a++) for (const [px, pz] of [[a, -2], [a, 2], [-2, a], [2, a]]) put(lx(cx + px), y0, lz(cz + pz), rr(px + cx, pz + cz, 5) < 0.12 ? B.rift_frame_eyed : B.rift_frame); };

  // ---------- 1. the portal hall first: it is the heart and is always there ----------
  const hubH = 11;
  room(0, 0, 7, 7, yA, hubH, (x, z) => ((x + z) & 1) ? B.duskstone_bricks : B.stone_bricks);
  if (hit(X - 8, Z - 8, X + 8, Z + 8)) {
    for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) { put(X + dx, yA, Z + dz, B.lava); put(X + dx, yA - 1, Z + dz, B.obsidian || B.stone_bricks); }
    frame(0, 0, yA);
    for (const [a, b] of [[-4, -4], [4, -4], [-4, 4], [4, 4]]) { for (let y = yA; y < yA + hubH; y++) put(X + a, y, Z + b, y === yA || y === yA + hubH - 1 ? B.duskstone_bricks : B.lumen_pillar || B.stone_bricks); brazier(X + a, yA + 0, Z + b); }
    for (const [a, b] of [[-6, 0], [6, 0], [0, -6], [0, 6]]) { hang(X + a, yA + hubH, Z + b, 2); }
    hang(X, yA + hubH, Z - 3, 3); hang(X, yA + hubH, Z + 3, 3);
    for (const a of [-5, 5]) { banner(X + a, yA + 3, Z - 6, 'z'); banner(X + a, yA + 3, Z + 6, 'z', 'azure'); }
    K.tablet(cv, X - 3, yA, Z + 6, 1);
    // round dais steps around the ring
    for (let a = -3; a <= 3; a++) for (let b = -3; b <= 3; b++) if (Math.max(Math.abs(a), Math.abs(b)) === 3 && !(Math.abs(a) === 4)) put(X + a, yA, Z + b, B.gold_block && ((a + b) & 1) ? B.stone_bricks : B.cracked_stone_bricks);
    put(X, yA, Z - 3 + 0, B.cracked_stone_bricks);
    // a ladder shaft down to the undercroft in the south-east corner
    if (yB !== null) for (let y = yB; y < yA; y++) { put(X + 6, y, Z + 6, 0); put(X + 6, y, Z + 6, B.ladder); put(X + 5, y, Z + 6, y % 4 === 0 ? B.torch : 0); }
  }

  // ---------- 2. the wings ----------
  // links first (so rooms' walls are opened by the corridors' carved interiors afterwards)
  const rooms = [
    [0, -24, 8, 8, 'throne'], [24, 0, 8, 8, 'library'], [0, 24, 8, 8, 'hall'], [-24, 0, 8, 8, 'war'],
  ];
  const corners = [[-26, -26, 'kitchen'], [26, -26, 'chapel'], [26, 26, 'armoury'], [-26, 26, 'barracks']];
  for (const [cx, cz, hx, hz] of rooms) room(cx, cz, hx, hz, yA, H, (x, z) => (x + z) % 7 === 0 ? B.cracked_stone_bricks : B.stone_bricks);
  for (const [cx, cz] of corners) room(cx, cz, 6, 6, yA, 7);
  // hub to wings
  link(0, -7, 0, -16, yA, 2); link(7, 0, 16, 0, yA, 2); link(0, 7, 0, 16, yA, 2); link(-7, 0, -16, 0, yA, 2);
  // wings to corners
  link(-8, -25, -20, -25, yA, 1); link(8, -25, 20, -25, yA, 1); link(8, 25, 20, 25, yA, 1); link(-8, 25, -20, 25, yA, 1);
  link(-25, -8, -25, -20, yA, 1); link(25, -8, 25, -20, yA, 1); link(25, 8, 25, 20, yA, 1); link(-25, 8, -25, 20, yA, 1);
  // the hub itself is re-opened where corridors enter (the hall's walls were drawn before)
  const t = (cx, cz, fn) => { if (hit(X + cx - 9, Z + cz - 9, X + cx + 9, Z + cz + 9)) fn(); };

  // throne room (north): carpet, dais, gilded throne, banners, pillars with chained lanterns
  t(0, -24, () => {
    const cx = 0, cz = -24;
    for (let z = cz + 7; z >= cz - 3; z--) for (let x = -1; x <= 1; x++) put(lx(x), yA, lz(z), x === 0 ? B.red_carpet : B.purple_carpet);
    for (let x = -4; x <= 4; x++) for (let z = cz - 7; z <= cz - 4; z++) put(lx(x), yA, lz(z), B.stone_bricks);
    for (let x = -2; x <= 2; x++) put(lx(x), yA + 1, lz(cz - 7), B.stone_bricks);
    put(lx(0), yA + 1, lz(cz - 6), B.gold_block); put(lx(0), yA + 2, lz(cz - 6), B.oak_stairs_0 ?? B.gold_block);
    for (const x of [-3, 3]) { put(lx(x), yA + 1, lz(cz - 6), B.gold_block); put(lx(x), yA + 2, lz(cz - 6), B.torch); }
    for (let z = cz - 2; z <= cz + 6; z += 3) for (const x of [-4, 4]) { for (let y = yA; y < yA + H; y++) put(lx(x), y, lz(z), B.lumen_pillar || B.stone_bricks); hang(lx(x + (x > 0 ? -1 : 1)), yA + H, lz(z), 2); }
    for (const x of [-5, -2, 2, 5]) banner(lx(x), yA + 4, lz(cz - 7), 'z', x < 0 ? 'crimson' : 'gold');
    K.chest(cv, lx(-6), yA, lz(cz - 6), 1); K.chest(cv, lx(6), yA, lz(cz - 6), 1);
    put(lx(-6), yA, lz(cz - 5), B.weapon_rack); put(lx(6), yA, lz(cz - 5), B.weapon_rack);
    brazier(lx(-6), yA, lz(cz + 5)); brazier(lx(6), yA, lz(cz + 5));
    hang(lx(0), yA + H, lz(cz - 4), 3); hang(lx(0), yA + H, lz(cz + 2), 3);
  });
  // library (east): two storeys of shelves, lecterns, reading desks, an arcane table
  t(24, 0, () => {
    const cx = 24, cz = 0;
    for (let x = cx - 7; x <= cx + 7; x++) for (let z = cz - 7; z <= cz + 7; z++) {
      const edge = Math.abs(x - cx) === 7 || Math.abs(z - cz) === 7;
      if (edge && (x + z) % 5 !== 0) for (let y = yA; y <= yA + 3; y++) put(lx(x), y, lz(z), B.bookshelf);
      if (Math.abs(x - cx) >= 5 || Math.abs(z - cz) >= 5) put(lx(x), yA + 4, lz(z), (x + z) % 3 ? B.oak_planks : B.oak_log);   // gallery
      if (edge && (x + z) % 4 !== 0) for (let y = yA + 5; y <= yA + 7; y++) put(lx(x), y, lz(z), B.bookshelf);
    }
    for (let k = -4; k <= 4; k += 2) { put(lx(cx - 4), yA + 5, lz(cz + k), B.lectern || B.reading_stand); }
    put(lx(cx), yA, lz(cz), B.arcane_table || B.crafting_table);
    for (const [a, b] of [[-3, -3], [3, -3], [-3, 3], [3, 3]]) { put(lx(cx + a), yA, lz(cz + b), B.lectern || B.reading_stand); put(lx(cx + a), yA + 1, lz(cz + b), B.candle); }
    for (let x = cx - 3; x <= cx + 3; x++) for (let z = cz - 3; z <= cz + 3; z++) if (Math.abs(x - cx) > 1 || Math.abs(z - cz) > 1) put(lx(x), yA - 0, lz(z), (x + z) & 1 ? B.blue_carpet : B.purple_carpet);
    put(lx(cx), yA, lz(cz), B.arcane_table || B.crafting_table);
    K.chest(cv, lx(cx + 2), yA, lz(cz), 1); K.chest(cv, lx(cx - 2), yA, lz(cz), 0.8); put(lx(cx + 1), yA, lz(cz + 3), B.reading_stand);
    hang(lx(cx), yA + H, lz(cz), 3); hang(lx(cx + 4), yA + H, lz(cz - 4), 2); hang(lx(cx - 4), yA + H, lz(cz + 4), 2);
    // ladder from floor to gallery
    for (let y = yA; y <= yA + 4; y++) put(lx(cx - 6), y, lz(cz + 6), B.ladder);
  });
  // great hall (south): two long tables, a hearth, chandeliers, banners; a stairwell to the surface when dry land lies above
  t(0, 24, () => {
    const cx = 0, cz = 24;
    for (const x of [-3, 3]) for (let z = cz - 5; z <= cz + 5; z++) { put(lx(x), yA, lz(z), B.oak_planks); put(lx(x), yA + 1, lz(z), z % 3 === 0 ? B.candle : 0); put(lx(x + (x > 0 ? 1 : -1)), yA, lz(z), z % 2 ? B.oak_stairs_1 ?? B.oak_slab : B.oak_slab); }
    for (let x = -1; x <= 1; x++) for (let z = cz - 7; z <= cz + 7; z++) put(lx(x), yA, lz(z), B.red_carpet);
    put(lx(0), yA, lz(cz + 6), B.gold_block); put(lx(0), yA, lz(cz + 5), B.oak_planks); put(lx(0), yA + 1, lz(cz + 5), B.candle);
    for (let x = -3; x <= 3; x++) put(lx(x), yA, lz(cz + 7), x % 2 ? B.stone_bricks : B.campfire);   // hearth wall
    for (let x = -5; x <= 5; x += 2) { for (let y = yA + 4; y < yA + H; y++) put(lx(x), y, lz(cz - 7), 0); banner(lx(x), yA + 5, lz(cz - 7), 'z', ['crimson', 'azure', 'gold'][((x + 5) / 2) % 3]); }
    for (let x = -4; x <= 4; x += 4) for (let z = cz - 4; z <= cz + 4; z += 4) hang(lx(x), yA + H, lz(z), 2);
    K.chest(cv, lx(-6), yA, lz(cz + 6), 0.9); put(lx(6), yA, lz(cz + 6), B.barrel); put(lx(6), yA, lz(cz + 5), B.barrel);
    // stairwell to the surface (only if the column above is dry land)
    const gx = X + 7, gz = Z + cz + 5, gy = K.ground(gx, gz);
    if (gy > yA + 6 && !K.wet(gx, gz) && hit(gx, gz, gx, gz)) {
      for (let y = yA; y <= gy; y++) { put(gx, y, gz, B.ladder); put(gx - 1, y, gz, 0); put(gx + 1, y, gz, W(gx + 1, y, gz)); put(gx, y, gz + 1, W(gx, y, gz + 1)); put(gx, y, gz - 1, W(gx, y, gz - 1)); }
      put(gx, gy + 1, gz, B.torch);
    }
  });
  // war room (west): the map table, weapon racks, anvil and banners, a barracks door beyond
  t(-24, 0, () => {
    const cx = -24, cz = 0;
    for (let x = cx - 3; x <= cx + 3; x++) for (let z = cz - 2; z <= cz + 2; z++) put(lx(x), yA, lz(z), B.oak_planks);
    for (let x = cx - 2; x <= cx + 2; x++) for (let z = cz - 1; z <= cz + 1; z++) put(lx(x), yA + 1, lz(z), B.cartography_table ?? B.oak_slab);
    put(lx(cx), yA + 2, lz(cz), B.banner_crimson_z ?? B.torch);
    for (let k = -5; k <= 5; k += 2) { put(lx(cx - 7), yA, lz(cz + k), B.weapon_rack); put(lx(cx - 7), yA + 1, lz(cz + k), B.weapon_rack); put(lx(cx + 6), yA, lz(cz + k), k % 4 ? B.weapon_rack : B.barrel); }
    put(lx(cx - 5), yA, lz(cz - 6), B.anvil); put(lx(cx - 3), yA, lz(cz - 6), B.grindstone); put(lx(cx - 1), yA, lz(cz - 6), B.smithing_table);
    for (const x of [-5, -1, 3]) banner(lx(cx + x), yA + 4, lz(cz + 7), 'z', 'sable');
    for (const [a, b] of [[-5, -4], [5, -4], [-5, 4], [5, 4]]) brazier(lx(cx + a), yA, lz(cz + b));
    for (let x = cx - 5; x <= cx + 5; x++) put(lx(x), yA, lz(cz + 6), B.black_carpet);
    K.chest(cv, lx(cx - 6), yA, lz(cz + 5), 1); K.chest(cv, lx(cx + 6), yA, lz(cz - 5), 0.8);
    hang(lx(cx), yA + H, lz(cz), 2); hang(lx(cx - 4), yA + H, lz(cz - 4), 2); hang(lx(cx + 4), yA + H, lz(cz + 4), 2);
  });
  // corner rooms
  const dec = {
    kitchen: (cx, cz) => {
      put(lx(cx - 4), yA, lz(cz - 4), B.smoke_oven); put(lx(cx - 3), yA, lz(cz - 4), B.kiln); put(lx(cx - 2), yA, lz(cz - 4), B.blast_kiln); put(lx(cx - 4), yA, lz(cz - 3), B.cauldron); put(lx(cx - 4), yA, lz(cz - 2), B.brewing_stand);
      for (let k = 0; k < 4; k++) put(lx(cx + 4), yA, lz(cz - 4 + k), B.barrel); put(lx(cx + 3), yA, lz(cz + 4), B.crafting_table); put(lx(cx + 4), yA, lz(cz + 4), B.composter);
      for (let x = cx - 1; x <= cx + 1; x++) for (let z = cz - 1; z <= cz + 1; z++) put(lx(x), yA, lz(z), B.oak_planks); put(lx(cx), yA + 1, lz(cz), B.candle);
      brazier(lx(cx), yA, lz(cz + 4)); K.chest(cv, lx(cx + 4), yA, lz(cz + 3), 1); hang(lx(cx - 3), yA + 7, lz(cz + 3), 2); hang(lx(cx + 3), yA + 7, lz(cz - 3), 2);
    },
    chapel: (cx, cz) => {
      for (let z = cz + 4; z >= cz - 3; z--) put(lx(cx), yA, lz(z), B.purple_carpet);
      put(lx(cx), yA, lz(cz - 4), B.gold_block); put(lx(cx - 1), yA, lz(cz - 4), B.stone_bricks); put(lx(cx + 1), yA, lz(cz - 4), B.stone_bricks); put(lx(cx), yA + 1, lz(cz - 4), B.candle); put(lx(cx - 1), yA + 1, lz(cz - 4), B.candle); put(lx(cx + 1), yA + 1, lz(cz - 4), B.candle);
      for (const x of [-4, 4]) for (let z = cz - 2; z <= cz + 3; z += 2) { put(lx(cx + x), yA, lz(z), B.oak_slab); put(lx(cx + x), yA + 1, lz(z), B.candle); }
      for (const x of [-2, 2]) banner(lx(cx + x), yA + 3, lz(cz - 5), 'z', 'azure');
      put(lx(cx - 4), yA, lz(cz - 4), B.flower_pot); put(lx(cx + 4), yA, lz(cz - 4), B.flower_pot); put(lx(cx + 3), yA, lz(cz + 4), B.bone_pile); K.chest(cv, lx(cx - 4), yA, lz(cz + 4), 0.8);
      hang(lx(cx), yA + 7, lz(cz), 3);
    },
    armoury: (cx, cz) => {
      for (let k = -4; k <= 4; k += 2) { put(lx(cx - 5), yA, lz(cz + k), B.weapon_rack); put(lx(cx + 5), yA, lz(cz + k), B.weapon_rack); }
      put(lx(cx - 2), yA, lz(cz - 4), B.anvil); put(lx(cx), yA, lz(cz - 4), B.blast_kiln); put(lx(cx + 2), yA, lz(cz - 4), B.smithing_table);
      K.chest(cv, lx(cx - 3), yA, lz(cz + 4), 1); K.chest(cv, lx(cx + 3), yA, lz(cz + 4), 1); brazier(lx(cx), yA, lz(cz + 3));
      for (let x = cx - 2; x <= cx + 2; x++) put(lx(x), yA, lz(cz), B.red_carpet);
      hang(lx(cx - 3), yA + 7, lz(cz), 2); hang(lx(cx + 3), yA + 7, lz(cz), 2);
    },
    barracks: (cx, cz) => {
      for (let k = -4; k <= 4; k += 2) { put(lx(cx - 5), yA, lz(cz + k), K.bed ? K.bed[0][0] : B.bed); put(lx(cx - 4), yA, lz(cz + k), K.bed ? K.bed[1][0] : 0); put(lx(cx + 5), yA, lz(cz + k), B.barrel); }
      put(lx(cx + 3), yA, lz(cz + 4), B.weapon_rack); put(lx(cx + 2), yA, lz(cz + 4), B.weapon_rack);
      K.chest(cv, lx(cx + 4), yA, lz(cz - 4), 0.9); put(lx(cx), yA, lz(cz + 4), B.spawner_cage); hang(lx(cx), yA + 7, lz(cz), 2);
      for (let z = cz - 4; z <= cz + 4; z++) put(lx(cx + 1), yA, lz(z), B.gray_carpet);
    },
  };
  for (const [cx, cz, kind] of corners) t(cx, cz, () => dec[kind](cx, cz));

  // ---------- 3. layer B: undercroft, vault cells, cistern, bones ----------
  if (yB !== null) {
    const bh = 8;
    room(0, 0, 20, 20, yB, bh, (x, z) => (x + z) % 5 === 0 ? B.duskstone_bricks : B.stone_bricks);
    if (hit(X - 21, Z - 21, X + 21, Z + 21)) {
      // pillars every 5 blocks, each lit
      for (let a = -15; a <= 15; a += 5) for (let b = -15; b <= 15; b += 5) {
        if (Math.abs(a) < 8 && Math.abs(b) < 8 && !(Math.abs(a) === 5 && Math.abs(b) === 5)) { if (!(a === 0 && b === 0)) continue; }
        for (let y = yB; y < yB + bh; y++) put(X + a, y, Z + b, y === yB || y === yB + bh - 1 ? B.duskstone_bricks : B.stone_bricks);
        put(X + a + 1, yB + 3, Z + b, B.torch);
      }
      // vault cells in the four corners (iron bars), chests and a cage
      for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
        for (let k = 11; k <= 18; k++) { put(X + sx * k, yB, Z + sz * 11, B.iron_bars); put(X + sx * k, yB + 1, Z + sz * 11, B.iron_bars); put(X + sx * 11, yB, Z + sz * k, B.iron_bars); put(X + sx * 11, yB + 1, Z + sz * k, B.iron_bars); }
        put(X + sx * 11, yB, Z + sz * 15, 0); put(X + sx * 11, yB + 1, Z + sz * 15, 0);   // cell gates
        K.chest(cv, X + sx * 17, yB, Z + sz * 17, 1); K.chest(cv, X + sx * 16, yB, Z + sz * 18, 0.7);
        put(X + sx * 14, yB, Z + sz * 14, rr(sx, sz, 9) < 0.5 ? B.spawner_cage : B.bone_pile);
      }
      // the cistern (water kept in a stone rim, never open to the world)
      for (let a = -3; a <= 3; a++) for (let b = 7; b <= 13; b++) { const rim = Math.abs(a) === 3 || b === 7 || b === 13; put(X + a, yB - 1, Z + b, B.stone_bricks); put(X + a, yB, Z + b, rim ? B.stone_bricks : B.water); }
      // bone remains of the great dead
      for (let i = 0; i < 14; i++) { const a = Math.floor((rr(i, 1, 21) - 0.5) * 34), b = Math.floor((rr(i, 2, 21) - 0.5) * 34); if (Math.abs(a) < 10 && Math.abs(b) < 10) continue; put(X + a, yB, Z + b, i % 3 ? B.bone_pile : B.ancient_bone_block); if (i % 4 === 0) put(X + a, yB + 1, Z + b, B.ancient_bone_block); }
      for (let a = -19; a <= 19; a += 3) { put(X + a, yB + bh - 1, Z - 19, B.silk_web); put(X + a, yB + bh - 1, Z + 19, B.silk_web); }
      hang(X - 8, yB + bh, Z, 2); hang(X + 8, yB + bh, Z, 2); hang(X, yB + bh, Z - 8, 2); hang(X, yB + bh, Z + 8, 2);
      K.tablet(cv, X + 9, yB, Z - 3, 1);
    }
  }
}
