// 15 Full Multi-Bar Symphonies, Piano Sequences, Heavenly Frequency Compositions,
// Emberwild Biome Soundtracks, and Original Aetherplant Tracks.
// Each song specifies 4 bars x 16 steps of polyphonic lead/melody, symphonic chords,
// optional Concert Grand Piano arpeggio sequences, bassline, percussion, and optional
// live Rust/WASM parametric birdsong!

export const AETHER_SONGS = {
  heavenlySymphony: {
    name: 'Symphony of Heavenly Frequencies (528Hz Choir & Strings)',
    category: 'Symphony',
    bpm: 76,
    preset: 'heavenlyPiano',
    padPreset: 'celestialChoir',
    reverbIR: 0, // Heavenly Shimmer Cathedral
    reverbMix: 0.72,
    hardBass: false,
    pianoArp: [0, 7, 12, 16, 19, 16, 12, 7],
    birds: ['glimmerbird', 'nightingale'],
    rows: [
      { name: 'E6', midi: 88 }, { name: 'D6', midi: 86 }, { name: 'C6', midi: 84 },
      { name: 'B5', midi: 83 }, { name: 'A5', midi: 81 }, { name: 'G5', midi: 79 },
      { name: 'F#5', midi: 78 }, { name: 'E5', midi: 76 }, { name: 'D5', midi: 74 }, { name: 'C5', midi: 72 },
    ],
    lead: [
      [[9],[],[7],[],[5],[],[],[4],[2],[],[3],[],[5],[],[],[4]],
      [[2],[],[3],[],[0],[],[],[1],[2],[],[4],[],[5],[],[7],[5]],
      [[4],[],[2],[],[1],[],[],[2],[3],[],[5],[],[6],[],[5],[4]],
      [[5],[],[4],[],[2],[],[],[3],[0],[],[],[],[2],[],[],[5]],
    ],
    chords: [
      [48, 55, 60, 64, 67, 71], // CMaj9 (pure radiant tonic)
      [53, 60, 65, 69, 71, 76], // FMaj7#11 (heavenly Lydian lift)
      [57, 64, 67, 71, 74, 76], // Am11 (emotional swell)
      [55, 62, 67, 71, 74, 79], // G6/9 (angelic resolution)
    ],
    bassRoots: [36, 41, 45, 43],
    bassPattern: [1,0,0,0, 0,0,0,0, 1,0,0,0, 0,0,0,0],
    drums: [[],[],[],[], [],[],[],[], [],[],[],[], [],[],[],[]],
  },

  pianoNocturne: {
    name: 'Moonlit Concert Piano Nocturne (Grand Piano & Strings)',
    category: 'Piano',
    bpm: 84,
    preset: 'grandPiano',
    padPreset: 'symphonyStrings',
    reverbIR: 1, // Concert Symphony Hall
    reverbMix: 0.62,
    hardBass: false,
    pianoArp: [0, 7, 12, 15, 19, 15, 12, 7],
    rows: [
      { name: 'A5', midi: 81 }, { name: 'G5', midi: 79 }, { name: 'F5', midi: 77 },
      { name: 'E5', midi: 76 }, { name: 'D5', midi: 74 }, { name: 'C5', midi: 72 },
      { name: 'Bb4', midi: 70 }, { name: 'A4', midi: 69 }, { name: 'G4', midi: 67 }, { name: 'F4', midi: 65 },
    ],
    lead: [
      [[4],[],[],[2],[3],[],[4],[],[7],[],[],[4],[2],[],[3],[4]],
      [[2],[],[],[0],[1],[],[2],[],[4],[],[],[2],[1],[],[2],[3]],
      [[0],[],[1],[],[2],[],[3],[],[4],[],[5],[],[6],[],[5],[4]],
      [[3],[],[4],[],[7],[],[],[4],[3],[],[5],[],[4],[],[],[7]],
    ],
    chords: [
      [50, 57, 62, 65, 69], // Dm9
      [46, 53, 58, 62, 65], // BbMaj7
      [48, 55, 60, 64, 67], // C
      [45, 52, 57, 61, 64], // A7 (classical dominant)
    ],
    bassRoots: [38, 34, 36, 33],
    bassPattern: [1,0,0,0, 0,0,0,0, 1,0,0,0, 0,0,0,0],
    drums: [[],[],[],[], [],[],[],[], [],[],[],[], [],[],[],[]],
  },

  cathedralLight: {
    name: 'Cathedral of Light (Pipe Organ, Choir & Heavenly Bells)',
    category: 'Symphony',
    bpm: 72,
    preset: 'heavenlyBell',
    padPreset: 'cathedralOrgan',
    reverbIR: 0,
    reverbMix: 0.78,
    hardBass: false,
    pianoArp: [0, 7, 12, 16, 12, 7, 16, 19],
    rows: [
      { name: 'G6', midi: 91 }, { name: 'F#6', midi: 90 }, { name: 'E6', midi: 88 },
      { name: 'D6', midi: 86 }, { name: 'B5', midi: 83 }, { name: 'A5', midi: 81 },
      { name: 'G5', midi: 79 }, { name: 'F#5', midi: 78 }, { name: 'E5', midi: 76 }, { name: 'D5', midi: 74 },
    ],
    lead: [
      [[6],[],[],[4],[3],[],[],[4],[2],[],[],[3],[4],[],[],[6]],
      [[3],[],[],[2],[0],[],[],[1],[2],[],[],[3],[4],[],[5],[6]],
      [[4],[],[],[3],[2],[],[],[4],[5],[],[],[6],[7],[],[6],[5]],
      [[6],[],[],[4],[3],[],[],[0],[],[],[],[3],[6],[],[],[9]],
    ],
    chords: [
      [43, 50, 55, 59, 62], // G
      [48, 55, 60, 64, 67], // C
      [52, 59, 64, 67, 71], // Em7
      [50, 57, 62, 66, 69], // D
    ],
    bassRoots: [43, 36, 40, 38],
    bassPattern: [1,0,0,0, 0,0,0,0, 1,0,0,0, 0,0,0,0],
    drums: [[],[],[],[], [],[],[],[], [],[],[],[], [],[],[],[]],
  },

  sunflowerDawn: {
    name: 'Emberwild: Dawn Over Sunflower Plains (Harp, Piano & Birds)',
    category: 'Emberwild',
    bpm: 94,
    preset: 'heavenlyHarp',
    padPreset: 'symphonyStrings',
    reverbIR: 3, // Deep Forest Canopy
    reverbMix: 0.54,
    hardBass: false,
    pianoArp: [0, 7, 12, 16, 12, 7, 14, 12],
    birds: ['robin', 'warbler', 'skylark', 'thrush'],
    rows: [
      { name: 'G6', midi: 91 }, { name: 'E6', midi: 88 }, { name: 'D6', midi: 86 },
      { name: 'B5', midi: 83 }, { name: 'A5', midi: 81 }, { name: 'G5', midi: 79 },
      { name: 'E5', midi: 76 }, { name: 'D5', midi: 74 }, { name: 'B4', midi: 71 }, { name: 'G4', midi: 67 },
    ],
    lead: [
      [[9],[],[7],[],[5],[],[4],[5],[3],[],[],[4],[5],[],[7],[8]],
      [[5],[],[4],[],[2],[],[1],[2],[3],[],[4],[],[5],[],[6],[7]],
      [[6],[],[5],[],[3],[],[2],[],[0],[],[1],[2],[3],[],[4],[5]],
      [[4],[],[5],[],[7],[],[5],[4],[5],[],[],[7],[8],[],[9],[]],
    ],
    chords: [
      [55, 62, 67, 71, 74], // Gmaj9
      [48, 55, 60, 64, 67], // Cmaj7
      [52, 59, 62, 67, 71], // Em9
      [50, 57, 62, 66, 69], // Dadd9
    ],
    bassRoots: [43, 36, 40, 38],
    bassPattern: [1,0,0,0, 0,0,1,0, 1,0,0,0, 0,0,1,0],
    drums: [[],[],[],[], [],[],[],[], [],[],[],[], [],[],[],[]],
  },

  glimmerwood: {
    name: 'Emberwild: Glimmerwood Canopy (Lydian Celesta & Sprite Birds)',
    category: 'Emberwild',
    bpm: 98,
    preset: 'glimmerCelesta',
    padPreset: 'celestialChoir',
    reverbIR: 0,
    reverbMix: 0.68,
    hardBass: false,
    pianoArp: [0, 7, 11, 14, 18, 14, 11, 7],
    birds: ['glimmerbird', 'nightingale', 'robin'],
    rows: [
      { name: 'E6', midi: 88 }, { name: 'D#6', midi: 87 }, { name: 'C#6', midi: 85 },
      { name: 'B5', midi: 83 }, { name: 'A5', midi: 81 }, { name: 'G#5', midi: 80 },
      { name: 'F#5', midi: 78 }, { name: 'E5', midi: 76 }, { name: 'C#5', midi: 73 }, { name: 'A4', midi: 69 },
    ],
    lead: [
      [[9],[],[8],[],[7],[],[4],[],[3],[],[2],[],[1],[],[2],[3]],
      [[4],[],[2],[],[0],[],[1],[2],[3],[],[4],[],[5],[],[6],[7]],
      [[8],[],[7],[],[6],[],[4],[],[2],[],[1],[],[0],[],[2],[4]],
      [[3],[],[4],[],[6],[],[7],[],[8],[],[],[7],[9],[],[],[]],
    ],
    chords: [
      [45, 52, 57, 61, 63], // A Lydian
      [47, 54, 59, 63, 66], // B
      [42, 49, 54, 57, 61], // F#m7
      [44, 51, 56, 59, 63], // G#m7
    ],
    bassRoots: [45, 47, 42, 44],
    bassPattern: [1,0,0,0, 0,0,1,0, 1,0,0,0, 0,0,0,0],
    drums: [[],[],[],[], [],[],[],[], [],[],[],[], [],[],[],[]],
  },

  frostSpires: {
    name: 'Emberwild: Frost Spires Nocturne (Glacial Bells & Piano)',
    category: 'Emberwild',
    bpm: 88,
    preset: 'heavenlyBell',
    padPreset: 'celestialChoir',
    reverbIR: 0,
    reverbMix: 0.74,
    hardBass: false,
    pianoArp: [0, 7, 12, 14, 19, 14, 12, 7],
    birds: ['frostJay'],
    rows: [
      { name: 'C6', midi: 84 }, { name: 'B5', midi: 83 }, { name: 'A5', midi: 81 },
      { name: 'G5', midi: 79 }, { name: 'E5', midi: 76 }, { name: 'D5', midi: 74 },
      { name: 'C5', midi: 72 }, { name: 'B4', midi: 71 }, { name: 'A4', midi: 69 }, { name: 'G4', midi: 67 },
    ],
    lead: [
      [[6],[],[],[3],[2],[],[],[3],[0],[],[],[2],[3],[],[4],[5]],
      [[4],[],[],[2],[1],[],[],[2],[3],[],[],[4],[5],[],[6],[8]],
      [[2],[],[],[0],[1],[],[],[3],[4],[],[],[5],[6],[],[7],[8]],
      [[6],[],[],[5],[4],[],[],[3],[2],[],[],[3],[0],[],[],[]],
    ],
    chords: [
      [48, 55, 60, 62, 67], // Cadd9
      [45, 52, 57, 60, 64], // Am7
      [41, 48, 53, 57, 60], // Fmaj7
      [43, 50, 55, 59, 62], // G
    ],
    bassRoots: [36, 33, 41, 43],
    bassPattern: [1,0,0,0, 0,0,0,0, 1,0,0,0, 0,0,0,0],
    drums: [[],[],[],[], [],[],[],[], [],[],[],[], [],[],[],[]],
  },

  fallenKeep: {
    name: 'Emberwild: Lanterns of the Fallen Keep (Medieval Harp & Strings)',
    category: 'Emberwild',
    bpm: 102,
    preset: 'heavenlyHarp',
    padPreset: 'symphonyStrings',
    reverbIR: 1,
    reverbMix: 0.58,
    hardBass: false,
    pianoArp: [0, 7, 12, 15, 12, 7, 10, 7],
    rows: [
      { name: 'A5', midi: 81 }, { name: 'G5', midi: 79 }, { name: 'F5', midi: 77 },
      { name: 'E5', midi: 76 }, { name: 'D5', midi: 74 }, { name: 'C5', midi: 72 },
      { name: 'B4', midi: 71 }, { name: 'A4', midi: 69 }, { name: 'G4', midi: 67 }, { name: 'D4', midi: 62 },
    ],
    lead: [
      [[9],[],[7],[],[4],[],[2],[3],[4],[],[5],[],[7],[],[8],[7]],
      [[5],[],[4],[],[2],[],[0],[1],[2],[],[3],[],[4],[],[5],[6]],
      [[4],[],[2],[],[1],[],[0],[],[2],[],[3],[4],[5],[],[6],[7]],
      [[7],[],[5],[],[4],[],[3],[4],[5],[],[7],[],[9],[],[],[]],
    ],
    chords: [
      [50, 57, 62, 65, 69], // Dm (Dorian)
      [48, 55, 60, 64, 67], // C
      [43, 50, 55, 59, 62], // G (Dorian IV!)
      [45, 52, 57, 60, 64], // Am
    ],
    bassRoots: [38, 36, 43, 33],
    bassPattern: [1,0,0,1, 0,0,1,0, 1,0,0,0, 0,1,0,0],
    drums: [['K'],[],[],[], ['S'],[],[],[], ['K'],[],['K'],[], ['S'],[],[],[]],
  },

  deepVaults: {
    name: 'Emberwild: Deep Stone & Sealed Vaults (Cavern Piano & Organ)',
    category: 'Emberwild',
    bpm: 68,
    preset: 'grandPiano',
    padPreset: 'cathedralOrgan',
    reverbIR: 2, // Deep Stone Cavern
    reverbMix: 0.76,
    hardBass: false,
    pianoArp: [0, 7, 12, 15, 12, 7, 8, 7],
    rows: [
      { name: 'A5', midi: 81 }, { name: 'F5', midi: 77 }, { name: 'E5', midi: 76 },
      { name: 'D5', midi: 74 }, { name: 'C5', midi: 72 }, { name: 'Bb4', midi: 70 },
      { name: 'A4', midi: 69 }, { name: 'G4', midi: 67 }, { name: 'F4', midi: 65 }, { name: 'D4', midi: 62 },
    ],
    lead: [
      [[9],[],[],[6],[],[],[3],[],[5],[],[],[6],[],[],[8],[]],
      [[5],[],[],[3],[],[],[1],[],[2],[],[],[3],[],[],[6],[]],
      [[3],[],[],[2],[],[],[0],[],[1],[],[],[3],[],[],[4],[]],
      [[6],[],[],[5],[],[],[7],[],[8],[],[],[9],[],[],[],[]],
    ],
    chords: [
      [38, 45, 50, 53, 57], // Dm low
      [46, 53, 58, 62, 65], // Bb
      [43, 50, 55, 58, 62], // Gm
      [45, 52, 57, 61, 64], // A
    ],
    bassRoots: [38, 34, 43, 33],
    bassPattern: [1,0,0,0, 0,0,0,0, 0,0,0,0, 0,0,0,0],
    drums: [[],[],[],[], [],[],[],[], [],[],[],[], [],[],[],[]],
  },

  emberForge: {
    name: 'Emberwild: Ember Realm Forge (Phrygian Brass & Anvil Drums)',
    category: 'Emberwild',
    bpm: 114,
    preset: 'emberBrass',
    padPreset: 'cathedralOrgan',
    reverbIR: 4, // Ember Vault
    reverbMix: 0.56,
    hardBass: true,
    rows: [
      { name: 'G#5', midi: 80 }, { name: 'F#5', midi: 78 }, { name: 'E5', midi: 76 },
      { name: 'D5', midi: 74 }, { name: 'C#5', midi: 73 }, { name: 'B4', midi: 71 },
      { name: 'A4', midi: 69 }, { name: 'G#4', midi: 68 }, { name: 'D4', midi: 62 }, { name: 'C#4', midi: 61 },
    ],
    lead: [
      [[9],[],[8],[],[9],[],[],[7],[6],[],[7],[],[8],[],[9],[]],
      [[4],[],[3],[],[4],[],[],[2],[1],[],[2],[],[3],[],[4],[]],
      [[0],[],[1],[],[2],[],[3],[],[4],[],[5],[],[6],[],[7],[]],
      [[8],[],[7],[],[6],[],[7],[],[8],[],[],[9],[],[],[8],[]],
    ],
    chords: [
      [37, 44, 49, 52, 56], // C#m
      [38, 45, 50, 54, 57], // D (Phrygian bII!)
      [45, 52, 57, 61, 64], // A
      [44, 51, 56, 59, 63], // G#
    ],
    bassRoots: [37, 38, 33, 32],
    bassPattern: [1,0,0,1, 0,0,2,0, 1,0,1,0, 0,2,0,3],
    drums: [
      ['HK','H'],[],['H'],[], ['S','H'],[],['HK'],[],
      ['HK','H'],['HK'],['O'],[], ['S','H'],[],['HK'],['S'],
    ],
  },

  voidIsles: {
    name: 'Emberwild: Void Isles — Beyond the Veil (Ethereal Crystal)',
    category: 'Emberwild',
    bpm: 74,
    preset: 'voidCrystal',
    padPreset: 'celestialChoir',
    reverbIR: 5, // Void Spire
    reverbMix: 0.82,
    hardBass: false,
    birds: ['voidPhoenix'],
    rows: [
      { name: 'F6', midi: 89 }, { name: 'E6', midi: 88 }, { name: 'B5', midi: 83 },
      { name: 'Bb5', midi: 82 }, { name: 'F#5', midi: 78 }, { name: 'F5', midi: 77 },
      { name: 'E5', midi: 76 }, { name: 'C5', midi: 72 }, { name: 'B4', midi: 71 }, { name: 'F#4', midi: 66 },
    ],
    lead: [
      [[8],[],[],[5],[],[],[4],[],[2],[],[],[3],[],[],[5],[]],
      [[4],[],[],[1],[],[],[0],[],[2],[],[],[4],[],[],[6],[]],
      [[2],[],[],[0],[],[],[3],[],[4],[],[],[6],[],[],[7],[]],
      [[5],[],[],[4],[],[],[6],[],[8],[],[],[9],[],[],[],[]],
    ],
    chords: [
      [47, 53, 59, 66, 70], // B tritone void
      [45, 51, 57, 64, 69], // A ethereal
      [43, 49, 55, 62, 66], // G#dim/maj
      [47, 54, 59, 65, 71], // B suspended
    ],
    bassRoots: [35, 33, 31, 35],
    bassPattern: [1,0,0,0, 0,0,0,0, 0,0,0,0, 0,0,0,0],
    drums: [[],[],[],[], [],[],[],[], [],[],[],[], [],[],[],[]],
  },

  darkSiege: {
    name: 'Emberwild: Siege of the Dark Empire (Boss Symphony)',
    category: 'Emberwild',
    bpm: 136,
    preset: 'cyberCrystal',
    padPreset: 'emberBrass',
    reverbIR: 7, // Hard Warehouse
    reverbMix: 0.52,
    hardBass: true,
    rows: [
      { name: 'E6', midi: 88 }, { name: 'D6', midi: 86 }, { name: 'C6', midi: 84 },
      { name: 'B5', midi: 83 }, { name: 'A5', midi: 81 }, { name: 'G5', midi: 79 },
      { name: 'F#5', midi: 78 }, { name: 'E5', midi: 76 }, { name: 'D5', midi: 74 }, { name: 'B4', midi: 71 },
    ],
    lead: [
      [[7],[7],[5],[],[3],[],[5],[],[2],[],[3],[],[4],[],[5],[6]],
      [[0],[],[2],[],[3],[],[1],[],[4],[],[3],[],[2],[],[1],[3]],
      [[3],[],[4],[],[5],[],[6],[],[2],[],[3],[],[1],[],[0],[2]],
      [[3],[],[6],[],[3],[],[0],[],[1],[],[3],[],[6],[],[9],[7]],
    ],
    chords: [
      [40, 47, 52, 55, 59], // Em
      [48, 55, 60, 64, 67], // C
      [45, 52, 57, 60, 64], // Am
      [47, 54, 59, 63, 66], // B
    ],
    bassRoots: [40, 36, 33, 35],
    bassPattern: [1,1,2,0, 1,0,2,3, 1,1,2,0, 1,0,3,2],
    drums: [
      ['HK','H'],['H'],['HK'],['H'], ['S','H'],['H'],['HK','H'],['H'],
      ['HK','H'],['HK'],['O'],['H'], ['S','H'],['HK'],['HK','O'],['S'],
    ],
  },

  // --- Original 4 Aetherplant Signature Songs ---
  overdrive: {
    name: 'Aether Overdrive (Hard Bass × Celestial Aether)',
    category: 'Aetherplant',
    bpm: 142,
    preset: 'cyberCrystal',
    padPreset: 'celestialChoir',
    reverbIR: 0,
    reverbMix: 0.58,
    hardBass: true,
    rows: [
      { name: 'E6', midi: 88 }, { name: 'D6', midi: 86 }, { name: 'C6', midi: 84 },
      { name: 'B5', midi: 83 }, { name: 'A5', midi: 81 }, { name: 'G5', midi: 79 },
      { name: 'F#5', midi: 78 }, { name: 'E5', midi: 76 }, { name: 'D5', midi: 74 }, { name: 'B4', midi: 71 },
    ],
    lead: [
      [[7],[],[5],[],[3],[],[],[5],[2],[],[3],[],[4],[],[5],[6]],
      [[0],[],[1],[],[3],[],[2],[],[4],[],[3],[],[5],[],[6],[7]],
      [[2],[],[3],[],[4],[],[5],[],[1],[],[2],[3],[4],[],[5],[6]],
      [[3],[],[4],[],[6],[],[3],[],[0],[],[1],[],[3],[],[6],[9]],
    ],
    chords: [
      [52, 59, 62, 66, 67], [48, 55, 59, 62, 66], [45, 52, 55, 59, 64], [47, 54, 57, 61, 63],
    ],
    bassRoots: [40, 36, 33, 35],
    bassPattern: [1,0,2,0, 1,1,0,3, 1,0,2,0, 1,0,3,2],
    drums: [
      ['HK','H'],['H'],['O'],['H'], ['S','H'],['H'],['HK','H'],['H'],
      ['HK','H'],['HK'],['O'],['H'], ['S','H'],['H'],['HK','O'],['S'],
    ],
  },

  neon: {
    name: 'Neon Horizon (Cinematic Synthwave)',
    category: 'Aetherplant',
    bpm: 116,
    preset: 'crystal',
    padPreset: 'symphonyStrings',
    reverbIR: 6,
    reverbMix: 0.52,
    hardBass: false,
    rows: [
      { name: 'C6', midi: 84 }, { name: 'Bb5', midi: 82 }, { name: 'Ab5', midi: 80 },
      { name: 'G5', midi: 79 }, { name: 'F5', midi: 77 }, { name: 'Eb5', midi: 75 },
      { name: 'C5', midi: 72 }, { name: 'Bb4', midi: 70 }, { name: 'Ab4', midi: 68 }, { name: 'F4', midi: 65 },
    ],
    lead: [
      [[9],[],[6],[],[8],[],[5],[6],[4],[],[5],[6],[3],[],[4],[5]],
      [[2],[],[4],[],[5],[],[6],[4],[3],[],[4],[],[5],[],[6],[8]],
      [[0],[],[2],[],[3],[],[4],[2],[1],[],[2],[3],[4],[],[5],[6]],
      [[1],[],[3],[],[5],[],[4],[3],[4],[],[5],[],[6],[7],[8],[7]],
    ],
    chords: [
      [53, 60, 63, 67, 68], [49, 56, 60, 63, 65], [56, 60, 63, 67, 72], [51, 58, 60, 63, 67],
    ],
    bassRoots: [41, 37, 44, 39],
    bassPattern: [1,0,0,1, 0,0,1,0, 1,0,1,0, 0,1,0,0],
    drums: [
      ['K','H'],['H'],['H'],['H'], ['S','H'],['H'],['H','K'],['H'],
      ['K','H'],['H'],['K','H'],['H'], ['S','H'],['H'],['O'],['H'],
    ],
  },

  aether: {
    name: 'Aether Drift (Celestial Ambient)',
    category: 'Aetherplant',
    bpm: 96,
    preset: 'heavenlyHarp',
    padPreset: 'celestialChoir',
    reverbIR: 0,
    reverbMix: 0.68,
    hardBass: false,
    rows: [
      { name: 'A5', midi: 81 }, { name: 'G5', midi: 79 }, { name: 'F5', midi: 77 },
      { name: 'E5', midi: 76 }, { name: 'D5', midi: 74 }, { name: 'C5', midi: 72 },
      { name: 'A4', midi: 69 }, { name: 'G4', midi: 67 }, { name: 'F4', midi: 65 }, { name: 'D4', midi: 62 },
    ],
    lead: [
      [[9],[],[6],[],[4],[],[3],[4],[2],[],[],[4],[3],[],[5],[6]],
      [[8],[],[6],[],[4],[],[2],[],[0],[],[1],[2],[3],[],[4],[5]],
      [[5],[],[4],[],[2],[],[0],[],[1],[],[2],[],[4],[],[3],[4]],
      [[5],[],[7],[],[5],[],[4],[3],[4],[],[5],[],[6],[],[7],[6]],
    ],
    chords: [
      [50, 57, 60, 64, 65], [46, 53, 57, 60, 62], [53, 57, 60, 64, 67], [48, 55, 60, 62, 64],
    ],
    bassRoots: [38, 34, 41, 36],
    bassPattern: [1,0,0,0, 0,0,1,0, 1,0,0,0, 0,0,1,0],
    drums: [
      ['K'],['H'],['H'],[''], ['S','H'],[''],['H'],['K'],
      [''],['H'],['K','H'],[''], ['S','H'],[''],['O'],['H'],
    ],
  },

  quantum: {
    name: 'Quantum Pulse (Melodic Progressive)',
    category: 'Aetherplant',
    bpm: 128,
    preset: 'heavenlyBell',
    padPreset: 'symphonyStrings',
    reverbIR: 1,
    reverbMix: 0.56,
    hardBass: false,
    rows: [
      { name: 'E6', midi: 88 }, { name: 'D6', midi: 86 }, { name: 'C6', midi: 84 },
      { name: 'B5', midi: 83 }, { name: 'A5', midi: 81 }, { name: 'G5', midi: 79 },
      { name: 'E5', midi: 76 }, { name: 'D5', midi: 74 }, { name: 'C5', midi: 72 }, { name: 'A4', midi: 69 },
    ],
    lead: [
      [[9],[6],[4],[6],[8],[6],[4],[6],[2],[4],[6],[4],[3],[4],[5],[6]],
      [[8],[6],[4],[6],[2],[4],[6],[4],[1],[2],[4],[2],[0],[2],[4],[6]],
      [[8],[5],[2],[5],[0],[2],[5],[2],[1],[2],[3],[5],[2],[5],[6],[5]],
      [[7],[5],[3],[5],[1],[3],[5],[3],[2],[3],[4],[5],[6],[5],[7],[8]],
    ],
    chords: [
      [45, 52, 57, 60, 64], [41, 48, 53, 57, 64], [48, 55, 60, 64, 67], [43, 50, 55, 59, 62],
    ],
    bassRoots: [45, 41, 48, 43],
    bassPattern: [1,0,1,1, 0,1,0,1, 1,0,1,1, 0,1,1,0],
    drums: [
      ['K','H'],['H'],['O'],['H'], ['K','S','H'],['H'],['O'],['H'],
      ['K','H'],['H'],['O'],['H'], ['K','S','H'],['H'],['O'],['S'],
    ],
  },
};
