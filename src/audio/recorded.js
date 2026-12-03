// The recorded Aetherplant tracks (github.com/Leif-Rydenfalk/aetherplant, Leif 2026-11-29 "FINAL MERGE ORDER" step 2):
// the orchestra, realm, full-length and jazz-moll songs rendered ONCE offline by the Rust/WASM synth with the real
// studio samples and real recorded impulse responses (scripts/render-orchestra.mjs, 44.1 kHz), encoded Opus 112k
// and streamed here. Nothing is synthesised at play time: no render stalls, no "sampling causes distosion because
// its slow to compute" (Leif 11-27), no CPU taken from the game. One media source + one gain per track (2 nodes).
// The director (director.js SETS) mixes them with the live songs (aetherplant-songs.js); a missing file is skipped.
export const RECORDED = {
  dreamingInMoll: { name: "Dreaming in Moll", file: "song-01-overworld-dreaming-in-moll", biome: "overworld" },
  autumnCathedral: { name: "Autumn Cathedral", file: "song-02-overworld-autumn-cathedral", biome: "overworld" },
  vastFurnace: { name: "Vast Furnace", file: "song-03-nether-obsidian-dirge", biome: "nether" },
  starlightVoid: { name: "Starlight Void", file: "song-04-end-starlight-void", biome: "end" },
  midnightNoir: { name: "Midnight Noir in C Moll", file: "song-05-jazz-midnight-noir-moll", biome: "overworld" },
  velvetTritone: { name: "Velvet Tritone", file: "song-06-jazz-velvet-tritone-moll", biome: "overworld" },
  bohrenAbyss: { name: "Bohren Abyss", file: "song-07-jazz-bohren-abyss-moll", biome: "cave" },
  astrumMoll: { name: "Astrum Moll", file: "realm-01-overworld-astrum-moll-space", biome: "overworld" },
  velvetAbyss: { name: "Velvet Abyss", file: "realm-02-cave-velvet-abyss-moll", biome: "cave" },
  nordicRequiem: { name: "Nordic Requiem", file: "realm-03-overworld-nordic-requiem", biome: "overworld" },
  ashAndIron: { name: "Ash & Iron", file: "realm-04-nether-ash-and-iron", biome: "nether" },
  obsidianCathedral: { name: "Obsidian Cathedral", file: "realm-05-nether-obsidian-cathedral", biome: "nether" },
  voidHorizon: { name: "Void Horizon", file: "realm-06-end-void-horizon-space", biome: "end" },
  shatteredCathedral: { name: "Shattered Cathedral", file: "orchestra-00-shattered-cathedral-piano-strings", biome: "overworld" },
  northernElegy: { name: "Northern Elegy", file: "orchestra-01-northern-elegy-violin", biome: "overworld" },
  cathedralOfEmbers: { name: "Cathedral of Embers", file: "orchestra-02-cathedral-of-embers-symphony", biome: "overworld" },
  winterValse: { name: "Winter Valse", file: "orchestra-03-winter-valse-pizzicato", biome: "overworld" },
  abyssalAdagio: { name: "Abyssal Adagio", file: "orchestra-04-abyssal-adagio-cello", biome: "cave" },
  dawnOverTheFjord: { name: "Dawn Over the Fjord", file: "orchestra-05-dawn-over-the-fjord-overture", biome: "overworld" },
};
// situation -> recorded tracks, merged into director.js SETS
export const RECORDED_SETS = {
  day: ["dreamingInMoll", "autumnCathedral", "dawnOverTheFjord", "shatteredCathedral"],
  rain: ["nordicRequiem", "northernElegy", "dreamingInMoll"],
  night: ["astrumMoll", "midnightNoir", "velvetTritone", "nordicRequiem"],
  snow: ["winterValse", "northernElegy"],
  forest: ["dreamingInMoll", "autumnCathedral", "dawnOverTheFjord"],
  cave: ["velvetAbyss", "bohrenAbyss", "abyssalAdagio"],
  deep: ["bohrenAbyss", "velvetAbyss"],
  village: ["winterValse", "dawnOverTheFjord"],
  home: ["dreamingInMoll", "astrumMoll"],
  castle: ["cathedralOfEmbers", "shatteredCathedral"],
  ruins: ["abyssalAdagio", "nordicRequiem"],
  holy: ["cathedralOfEmbers", "autumnCathedral"],
  evil: ["obsidianCathedral", "ashAndIron"],
  nether: ["vastFurnace", "ashAndIron", "obsidianCathedral"],
  nether_ash: ["ashAndIron", "vastFurnace"], nether_glimmer: ["vastFurnace", "obsidianCathedral"], nether_cinder: ["ashAndIron", "obsidianCathedral"],
  end: ["starlightVoid", "voidHorizon"],
  water_ocean: ["voidHorizon", "astrumMoll"], water_deep: ["bohrenAbyss"],
};
export const MUSIC_DIR = "/assets/music/";   // from the root, like SAMPLE_BASE: the live page is /emberwild/, where a relative path is 404
export const urlOf = (key) => RECORDED[key] ? MUSIC_DIR + RECORDED[key].file + ".opus" : null;
