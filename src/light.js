// Illumination: sky light (0-15) entering from above (the worker traces a per-column vertical beam
// down from the column's sky top) plus flood fill, and coloured block light propagated per RGB
// channel. Pure functions over typed arrays so the worker can run them on a section-sized region
// (the section plus a margin wide enough for light to cross section borders: 14 blocks sideways,
// one full section above and below).

// Emitter colours by block name (normalised so the brightest channel is 1). A block def may
// override with `lightColor: [r,g,b]` or `lightColor: 0xRRGGBB`.
// The values are PERCEPTUAL (sRGB-like): the light grid carries them as 0-15 levels per channel and the
// chunk shader (world.js) decodes the chroma to linear radiance with a 2.2 power, applying its falloff
// curve to the intensity only, never per channel (a per-channel power pushed every warm light to red:
// Leif 2026-11-29 "some lights are too red. Make the colors more natural, like real lights in the dark").
// Flames and lamps are given by colour temperature (kelvin): candles, torches and campfires burn at
// ~1800-2000 K (amber-orange), oil lanterns ~2500 K, incandescent lamps ~2700 K; `sat` pulls the pure
// blackbody colour toward white the way the eye white-balances to the scene (1 = the raw blackbody).
export function kelvin(k, sat = 0.8) {   // Tanner Helland's fit of the blackbody locus (sRGB, D65), 1000-40000 K
  const t = k / 100;
  const r = t <= 66 ? 255 : 329.698727446 * Math.pow(t - 60, -0.1332047592);
  const g = t <= 66 ? 99.4708025861 * Math.log(t) - 161.1195681661 : 288.1221695283 * Math.pow(t - 60, -0.0755148492);
  const b = t >= 66 ? 255 : t <= 19 ? 0 : 138.5177312231 * Math.log(t - 10) - 305.0447927307;
  const c = [r, g, b].map(v => Math.min(255, Math.max(0, v)) / 255), m = Math.max(c[0], c[1], c[2]);
  return c.map(v => Math.round((1 - sat * (1 - v / m)) * 100) / 100);
}
export const K_CAMPFIRE = kelvin(1800, 0.85), K_TORCH = kelvin(1900, 0.8), K_CANDLE = kelvin(2000, 0.8), K_COALS = kelvin(1700, 0.85);
export const K_LANTERN = kelvin(2500, 0.8), K_LAMP = kelvin(2700, 0.8), K_WARM_WHITE = kelvin(3400, 0.7);
export const K_LAVA = kelvin(1600, 0.9), K_MAGMA = kelvin(1500, 0.9), K_EMBER = kelvin(1500, 0.85);
export const LIGHT_COLORS = {
  torch: K_TORCH,
  kiln_lit: K_COALS,
  jack_lantern: K_CANDLE,                 // a candle inside
  glow_lamp: K_LAMP,
  sunshard: K_WARM_WHITE,
  lava: K_LAVA,                           // deep orange, never blood red
  magma_rock: K_MAGMA,
  ember_portal: [0.85, 0.52, 1.0],        // violet, subtle
  void_portal: [0.4, 0.95, 0.9],
  void_crystal: [0.8, 0.58, 1.0],
  riftstone: [0.72, 0.58, 1.0],
  arcane_table: [0.78, 0.62, 1.0],
  lore_tablet: [0.72, 0.9, 1.0],
  brown_mushroom: kelvin(3000, 0.6),      // faint warm white
};
export const DEFAULT_LIGHT = kelvin(2700, 0.75);   // unnamed emitters: a warm lamp
// name patterns for families of emitters (checked in order after the exact table)
export const LIGHT_RULES = [
  [/^lava/, K_LAVA],                                    // flowing lava levels, lava_fall
  [/^soul_anchor/, [0.72, 0.58, 1.0]],                  // the anchor's charge glows violet, not as a flame
  [/^pale_flame|soul_/, [0.55, 0.8, 1.0]],              // soul fire, soul torch/lantern/campfire: cool cyan-blue, soft
  [/^fire_|^campfire/, K_CAMPFIRE],                     // fire ages, campfire
  [/candle|chandelier/, K_CANDLE],                      // every lit candle, whatever its wax colour (before _lit: not coals)
  [/^side_torch$/, K_TORCH],
  [/^glimmer_lamp/, K_LAMP],                            // the glimmer-powered lamp is a warm lamp
  [/^(dusk_)?glimmer_(ore|block|torch|side_torch)$/, [1.0, 0.36, 0.26]],   // glimmer (the redstone of this world): truly red, soft
  [/_lit$|^kiln|oven|furnace/, K_COALS],                // lit kilns and ovens: glowing coals
  [/^emberlight$/, kelvin(2200, 0.8)],                  // the glowing lump in ember-forest caps: warm amber
  [/^ember_root$/, K_EMBER],
  [/^conduit$/, [0.6, 0.9, 1.0]],                       // sea-blue
  [/^sea_pickle$/, [0.75, 1.0, 0.7]],
  [/^glow_lichen$/, [0.7, 1.0, 0.85]],
  [/^weeping_obsidian$/, [0.75, 0.55, 1.0]],
  [/^void_rod$/, [0.95, 0.95, 1.0]],                    // a white rod of light
  [/^glowberry_vine$/, kelvin(2400, 0.8)],
  [/^beacon/, [0.8, 1.0, 1.0]],                         // cyan-white
  [/tide_lantern/, [0.6, 0.9, 1.0]],
  [/lantern/, K_LANTERN],
  [/glow_fungus|glowshroom|glowcap|cap_glow|fungus_cap/, [0.5, 0.95, 0.85]],
  [/violet/, [0.8, 0.58, 1.0]],
  [/^hush/, [0.65, 0.7, 1.0]],
  [/crystal|prism/, [0.78, 0.9, 1.0]],                  // crystal lights: near-neutral, a touch cool
  [/glowmoss|glow_moss|glowfern|glow_vine/, [0.6, 1.0, 0.65]],
  [/glow_fruit|lumen|sunshard/, K_WARM_WHITE],
  [/^gloam|moonpetal|moonlit|starl|wisp/, [0.72, 0.8, 1.0]],
  [/emberheart|ember_puffball|heartstone/, K_EMBER],    // embers: deep orange coals
  [/spawner/, [1.0, 0.55, 0.45]],                       // the one truly red light, dim rose-red
  [/glimmerwood|verdant|aurora/, [0.65, 1.0, 0.78]],
  [/fae_orchid/, [1.0, 0.68, 0.9]],
  [/rift|vault_seal/, [0.72, 0.58, 1.0]],
  [/hearth_bell|brewing/, K_CANDLE],
];

// Per-channel extra attenuation for light filters (water soaks up red first, ice is bluish).
export const FILTER_RGB = {
  water: [2, 1, 1],   // light carries across and through water (red still fades first)
  ice: [2, 1, 1],
};

export function lightColor(d) {
  let c = d.lightColor ?? LIGHT_COLORS[d.name];
  if (c === undefined) { const r = LIGHT_RULES.find(([re]) => re.test(d.name)); c = r ? r[1] : DEFAULT_LIGHT; }
  if (typeof c === 'number') c = [((c >> 16) & 255) / 255, ((c >> 8) & 255) / 255, (c & 255) / 255];
  const m = Math.max(c[0], c[1], c[2], 1e-6);
  return [c[0] / m, c[1] / m, c[2] / m];
}
export function emitRGB(d) {
  if (!d || !d.light) return [0, 0, 0];
  const c = lightColor(d);
  return c.map(v => Math.round(d.light * v));
}
// only full cubes block light completely; partial opaque shapes (farmland, slabs, paths) let it through
export const filterOf = (d) => !d ? 15 : d.opaque && d.shape === 'cube' ? 15 : d.opaque ? 1 : d.filter;
export function filterRGB(d) {
  const f = filterOf(d);
  if (f >= 15) return [15, 15, 15];
  return FILTER_RGB[d.name] || [f, f, f];
}

// Lookup tables indexed by block id, rebuilt whenever blocks are registered.
export function lightTables(BLOCKS, n = 1024) {
  const T = { FILT: new Uint8Array(n), FR: new Uint8Array(n), FG: new Uint8Array(n), FB: new Uint8Array(n), ER: new Uint8Array(n), EG: new Uint8Array(n), EB: new Uint8Array(n), EMIT: new Uint8Array(n) };
  for (let i = 0; i < n; i++) T.FILT[i] = T.FR[i] = T.FG[i] = T.FB[i] = 15;   // unknown ids block light
  for (const d of BLOCKS) {
    if (!d) continue;
    T.FILT[d.id] = filterOf(d);
    [T.FR[d.id], T.FG[d.id], T.FB[d.id]] = filterRGB(d);
    [T.ER[d.id], T.EG[d.id], T.EB[d.id]] = emitRGB(d);
    T.EMIT[d.id] = d.light || 0;
  }
  return T;
}

// Breadth-first light spread over a region of RX*RZ*RY cells (index x + z*RX + y*RX*RZ).
// L holds levels, F the per-id filter for this channel, queue holds qn seed cells.
export function flood(L, F, region, queue, qn, RX, RZ, RY) {
  const RA = RX * RZ;
  let head = 0;
  while (head < qn) {
    const i = queue[head++];
    const l = L[i];
    if (l <= 1) continue;
    const x = i % RX, t = (i - x) / RX, z = t % RZ, y = (t - z) / RZ;
    let j, f, nl;
    if (x > 0) { j = i - 1; f = F[region[j]]; if (f < 15) { nl = l - 1 - f; if (nl > L[j]) { L[j] = nl; queue[qn++] = j; } } }
    if (x < RX - 1) { j = i + 1; f = F[region[j]]; if (f < 15) { nl = l - 1 - f; if (nl > L[j]) { L[j] = nl; queue[qn++] = j; } } }
    if (z > 0) { j = i - RX; f = F[region[j]]; if (f < 15) { nl = l - 1 - f; if (nl > L[j]) { L[j] = nl; queue[qn++] = j; } } }
    if (z < RZ - 1) { j = i + RX; f = F[region[j]]; if (f < 15) { nl = l - 1 - f; if (nl > L[j]) { L[j] = nl; queue[qn++] = j; } } }
    if (y > 0) { j = i - RA; f = F[region[j]]; if (f < 15) { nl = l - 1 - f; if (nl > L[j]) { L[j] = nl; queue[qn++] = j; } } }
    if (y < RY - 1) { j = i + RA; f = F[region[j]]; if (f < 15) { nl = l - 1 - f; if (nl > L[j]) { L[j] = nl; queue[qn++] = j; } } }
  }
}

// Sky light: top[x + z*RX] = beam value entering the region's top row; then a vertical pass
// (layer by layer, cache friendly) and a flood seeded from every lit cell with a darker,
// light-passing horizontal neighbour. Vertical neighbours never need seeding: the beam already
// gives the cell below at least what one flood step would.
let cur = null;
export function skyLight(sky, region, top, T, queue, RX, RZ, RY) {
  const RA = RX * RZ, FILT = T.FILT;
  if (!cur || cur.length !== RA) cur = new Uint8Array(RA);
  cur.set(top);
  let yLit = -1;                       // lowest layer that still has light
  for (let y = RY - 1; y >= 0; y--) {
    const base = y * RA;
    let any = 0;
    for (let c = 0; c < RA; c++) {
      let l = cur[c];
      if (l) { const f = FILT[region[base + c]]; l = f >= 15 ? 0 : l > f ? l - f : 0; cur[c] = l; any |= l; }
      sky[base + c] = l;
    }
    if (!any) { sky.fill(0, 0, base); break; }
    yLit = y;
  }
  if (yLit < 0) return;
  let qn = 0;
  for (let y = yLit; y < RY; y++) for (let z = 0; z < RZ; z++) {
    let i = z * RX + y * RA;
    for (let x = 0; x < RX; x++, i++) {
      const l = sky[i];
      if (l < 2) continue;
      const m = l - 1;
      if ((x > 0 && sky[i - 1] < m && FILT[region[i - 1]] < 15) || (x < RX - 1 && sky[i + 1] < m && FILT[region[i + 1]] < 15) ||
          (z > 0 && sky[i - RX] < m && FILT[region[i - RX]] < 15) || (z < RZ - 1 && sky[i + RX] < m && FILT[region[i + RX]] < 15)) queue[qn++] = i;
    }
  }
  flood(sky, FILT, region, queue, qn, RX, RZ, RY);
}

// Coloured block light: seeds every emitter cell with its RGB levels, floods each channel.
// Returns false when the region holds no emitter (arrays are zeroed either way).
export function blockLight(R, G, Bl, region, T, queue, seeds, RX, RZ, RY) {
  R.fill(0); G.fill(0); Bl.fill(0);
  const n = RX * RZ * RY, EMIT = T.EMIT;
  let sn = 0;
  for (let i = 0; i < n; i++) if (EMIT[region[i]]) seeds[sn++] = i;
  if (!sn) return false;
  const chans = [[R, T.ER, T.FR], [G, T.EG, T.FG], [Bl, T.EB, T.FB]];
  for (const [L, E, F] of chans) {
    let qn = 0;
    for (let k = 0; k < sn; k++) { const i = seeds[k], e = E[region[i]]; if (e) { L[i] = e; queue[qn++] = i; } }
    if (qn) flood(L, F, region, queue, qn, RX, RZ, RY);
  }
  return true;
}
