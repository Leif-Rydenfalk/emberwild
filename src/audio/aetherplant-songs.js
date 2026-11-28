// Synced from repo:aetherplant/web/js/songs.js (86debce, 2026-11-28: + the five Alpha Dark / Dread songs); Emberwild-only songs are appended below.
// 18 Built-In Slow Minecraft-Style Felt Piano Pieces, Grand Symphonies, Heavenly Frequency
// Compositions, Emberwild Biome Soundtracks, and Original Aetherplant Tracks.

export const SONGS = {
  elegyOfDeath: {
    name: 'Elegy of the Dead King (Deadly Sad Moll, Subterranean Moog & Endless Hall)',
    category: 'Alpha Dark',
    bpm: 48,
    preset: 'alphaPluck',
    padPreset: 'darkTapePad',
    bassPreset: 'moogBass',
    reverbIR: 0,
    reverbMix: 0.96,
    reverbDur: 14.0,
    hardBass: false,
    pianoArp: [0, 3, 7, 8], // haunting minor + Phrygian b6 death ache
    rows: [
      { name: 'G#5', midi: 80 }, { name: 'F#5', midi: 78 }, { name: 'E5', midi: 76 },
      { name: 'D5', midi: 74 }, { name: 'C#5', midi: 73 }, { name: 'B4', midi: 71 },
      { name: 'A4', midi: 69 }, { name: 'G#4', midi: 68 }, { name: 'E4', midi: 64 }, { name: 'C#4', midi: 61 },
    ],
    // Slow, deadly, weeping minor-Phrygian plucks
    lead: [
      [[9],[],[],[7],[4],[],[],[],[3],[],[],[4],[7],[],[],[]],
      [[6],[],[],[4],[2],[],[],[],[3],[],[],[4],[5],[],[],[]],
      [[8],[],[],[7],[5],[],[],[],[3],[],[],[4],[7],[],[],[]],
      [[7],[],[],[6],[7],[],[],[],[9],[],[],[],[],[],[],[]],
    ],
    chords: [
      [49, 52, 56, 59, 61], // C#m7 (funeral dark moll)
      [50, 52, 57, 61, 64], // Dmaj7/C# (Phrygian bII deadly ache)
      [47, 50, 53, 57, 61], // Bm7b5 (half-diminished death chord!)
      [44, 48, 51, 54, 57], // G#7b9 (haunting dark cadence)
    ],
    bassRoots: [37, 38, 35, 32], // C#2, D2, B1, G#1
    bassPattern: [1,0,0,0, 0,0,0,0, 1,0,0,0, 0,0,0,0],
    drums: [[],[],[],[], [],[],[],[], [],[],[],[], [],[],[],[]],
  },

  mollAbyss: {
    name: 'Dark Moll Hall (Sad Minor Chords, Dark Moog & Drenched Pluck)',
    category: 'Alpha Dark',
    bpm: 54,
    preset: 'alphaPluck',
    padPreset: 'darkTapePad',
    bassPreset: 'moogBass',
    reverbIR: 0,
    reverbMix: 0.96,
    reverbDur: 14.0,
    hardBass: false,
    pianoArp: [0, 3, 7, 10], // pure melancholic minor7 roll
    rows: [
      { name: 'G5', midi: 79 }, { name: 'F5', midi: 77 }, { name: 'Eb5', midi: 75 },
      { name: 'D5', midi: 74 }, { name: 'C5', midi: 72 }, { name: 'Bb4', midi: 70 },
      { name: 'Ab4', midi: 68 }, { name: 'G4', midi: 67 }, { name: 'F4', midi: 65 }, { name: 'Eb4', midi: 63 },
    ],
    // Sparse, aching, sad minor (moll) plucks swimming in 96%-wet 14s dark hall
    lead: [
      [[9],[],[],[7],[4],[],[],[],[2],[],[],[3],[4],[],[],[]],
      [[8],[],[],[6],[4],[],[],[],[1],[],[],[2],[4],[],[],[]],
      [[6],[],[],[7],[2],[],[],[],[3],[],[],[4],[7],[],[],[]],
      [[7],[],[],[6],[7],[],[],[],[4],[],[],[],[],[],[],[]],
    ],
    chords: [
      [48, 51, 55, 58, 62], // Cm9 (deep sad moll home)
      [41, 44, 48, 51, 55], // Fm9 (heartbreaking minor subdominant)
      [44, 48, 51, 55, 58], // Abmaj9 (dark nostalgic ache)
      [43, 46, 50, 53, 56], // Gm7(b9) -> dark unresolved moll
    ],
    bassRoots: [36, 29, 32, 31], // C2, F1, Ab1, G1 (deep subterranean dark Moog!)
    bassPattern: [1,0,0,0, 0,0,0,0, 1,0,0,0, 0,0,0,0],
    drums: [[],[],[],[], [],[],[],[], [],[],[],[], [],[],[],[]],
  },

  moogCityAlpha: {
    name: 'Ancient Moog City (Mysterious Dark Magical Pluck & Moog Bass)',
    category: 'Alpha Dark',
    bpm: 74,
    preset: 'alphaPluck',
    padPreset: 'darkTapePad',
    bassPreset: 'moogBass',
    reverbIR: 0, // Long Concert Hall (11s Liquid Velvet)
    reverbMix: 0.86,
    reverbDur: 11.0,
    hardBass: false,
    pianoArp: [0, 7, 10, 14],
    rows: [
      { name: 'C#6', midi: 85 }, { name: 'B5', midi: 83 }, { name: 'A5', midi: 81 },
      { name: 'G#5', midi: 80 }, { name: 'F#5', midi: 78 }, { name: 'E5', midi: 76 },
      { name: 'D5', midi: 74 }, { name: 'C#5', midi: 73 }, { name: 'A4', midi: 69 }, { name: 'F#4', midi: 66 },
    ],
    // Hypnotic, mysterious, dark-magical 2011 C418-style analog pluck sequence
    lead: [
      [[9],[],[7],[],[4],[],[5],[],[7],[],[],[4],[2],[],[4],[]],
      [[6],[],[4],[],[2],[],[3],[],[4],[],[],[2],[1],[],[2],[]],
      [[8],[],[6],[],[4],[],[5],[],[6],[],[],[4],[3],[],[4],[]],
      [[7],[],[5],[],[3],[],[4],[],[7],[],[],[],[9],[],[],[]],
    ],
    chords: [
      [42, 49, 54, 57, 61], // F#m9 (dark mysterious home)
      [50, 57, 61, 66, 68], // Dmaj7#11 (magical Lydian wonder)
      [47, 54, 57, 61, 66], // Bm9 (lonely nostalgic shadow)
      [49, 56, 59, 64, 68], // C#m7 (ancient unresolved tension)
    ],
    bassRoots: [30, 38, 35, 37], // F#1, D2, B1, C#2 (deep Moog bass!)
    bassPattern: [1,0,0,0, 0,0,1,0, 1,0,0,0, 0,0,1,0],
    drums: [[],[],[],[], [],[],[],[], [],[],[],[], [],[],[],[]],
  },

  oxygeneCave: {
    name: 'Oxygène Ruins (Mysterious Dark Plucks & Deep Moog Sub)',
    category: 'Alpha Dark',
    bpm: 58,
    preset: 'alphaPluck',
    padPreset: 'darkTapePad',
    bassPreset: 'moogBass',
    reverbIR: 0,
    reverbMix: 0.88,
    reverbDur: 12.0,
    hardBass: false,
    pianoArp: [0, 7, 14, 15],
    rows: [
      { name: 'G5', midi: 79 }, { name: 'F5', midi: 77 }, { name: 'Eb5', midi: 75 },
      { name: 'D5', midi: 74 }, { name: 'C5', midi: 72 }, { name: 'Bb4', midi: 70 },
      { name: 'Ab4', midi: 68 }, { name: 'G4', midi: 67 }, { name: 'Eb4', midi: 63 }, { name: 'C4', midi: 60 },
    ],
    lead: [
      [[9],[],[],[],[7],[],[],[],[4],[],[],[],[3],[],[],[]],
      [[6],[],[],[],[4],[],[],[],[2],[],[],[],[3],[],[],[]],
      [[5],[],[],[],[4],[],[],[],[1],[],[],[],[2],[],[],[]],
      [[3],[],[],[],[4],[],[],[],[7],[],[],[],[],[],[],[]],
    ],
    chords: [
      [48, 55, 60, 62, 63], // Cm(add9)
      [44, 51, 55, 60, 62], // Abmaj7#11
      [41, 48, 53, 55, 60], // Fm9
      [43, 50, 55, 58, 60], // Gm11
    ],
    bassRoots: [36, 32, 29, 31],
    bassPattern: [1,0,0,0, 0,0,0,0, 1,0,0,0, 0,0,0,0],
    drums: [[],[],[],[], [],[],[],[], [],[],[],[], [],[],[],[]],
  },

  subwooferDark: {
    name: 'Subwoofer Abyss (Deep Moog Bass & Magical Dark Plucks)',
    category: 'Alpha Dark',
    bpm: 62,
    preset: 'alphaPluck',
    padPreset: 'darkTapePad',
    bassPreset: 'moogBass',
    reverbIR: 0,
    reverbMix: 0.86,
    reverbDur: 11.5,
    hardBass: false,
    pianoArp: [0, 7, 12, 14],
    rows: [
      { name: 'B5', midi: 83 }, { name: 'A5', midi: 81 }, { name: 'G5', midi: 79 },
      { name: 'F#5', midi: 78 }, { name: 'E5', midi: 76 }, { name: 'D5', midi: 74 },
      { name: 'C5', midi: 72 }, { name: 'B4', midi: 71 }, { name: 'G4', midi: 67 }, { name: 'E4', midi: 64 },
    ],
    lead: [
      [[9],[],[],[7],[4],[],[],[3],[2],[],[],[],[4],[],[],[]],
      [[6],[],[],[4],[2],[],[],[1],[0],[],[],[],[2],[],[],[]],
      [[5],[],[],[4],[3],[],[],[2],[4],[],[],[],[7],[],[],[]],
      [[7],[],[],[6],[4],[],[],[3],[4],[],[],[],[],[],[],[]],
    ],
    chords: [
      [40, 47, 52, 54, 55], // Em(add9)
      [48, 55, 59, 62, 66], // Cmaj9#11
      [45, 52, 55, 59, 64], // Am9
      [47, 54, 57, 61, 64], // B7sus4
    ],
    bassRoots: [28, 36, 33, 35],
    bassPattern: [1,0,0,0, 0,0,1,0, 1,0,0,0, 0,0,0,0],
    drums: [[],[],[],[], [],[],[],[], [],[],[],[], [],[],[],[]],
  },

  swedenDream: {
    name: 'Quiet Meadow (Minecraft-Style Slow Felt Piano & Grand Space)',
    category: 'Minecraft',
    bpm: 56,
    preset: 'feltPiano',
    padPreset: 'symphonyStrings',
    reverbIR: 0, // Endless Cosmic Space
    reverbMix: 0.76,
    reverbDur: 9.5,
    hardBass: false,
    pianoArp: [0, 7, 14, 16],
    birds: ['robin', 'thrush'],
    rows: [
      { name: 'F#5', midi: 78 }, { name: 'E5', midi: 76 }, { name: 'D5', midi: 74 },
      { name: 'C#5', midi: 73 }, { name: 'B4', midi: 71 }, { name: 'A4', midi: 69 },
      { name: 'G4', midi: 67 }, { name: 'F#4', midi: 66 }, { name: 'E4', midi: 64 }, { name: 'D4', midi: 62 },
    ],
    // Sparse, breathing nostalgic melody with generous space for the grand reverb
    lead: [
      [[7],[],[],[],[5],[],[],[],[2],[],[],[],[1],[],[],[]],
      [[3],[],[],[],[5],[],[],[],[4],[],[],[],[],[],[],[]],
      [[4],[],[],[],[2],[],[],[],[0],[],[],[],[1],[],[],[]],
      [[2],[],[],[],[5],[],[],[],[7],[],[],[],[],[],[],[]],
    ],
    chords: [
      [50, 57, 62, 66, 69], // Dmaj7 (nostalgic sunlit warmth)
      [49, 57, 61, 64, 69], // A/C# (bittersweet step down)
      [47, 54, 59, 62, 66], // Bm7 (gentle longing)
      [43, 50, 55, 59, 66], // Gmaj7 (open sky resolution)
    ],
    bassRoots: [38, 37, 35, 31],
    bassPattern: [1,0,0,0, 0,0,0,0, 0,0,0,0, 0,0,0,0],
    drums: [[],[],[],[], [],[],[],[], [],[],[],[], [],[],[],[]],
  },

  wetHandsDrift: {
    name: 'Rain on Cobblestone (Slow Nostalgic Felt Piano)',
    category: 'Minecraft',
    bpm: 58,
    preset: 'feltPiano',
    padPreset: 'celestialChoir',
    reverbIR: 1, // Grand Cathedral
    reverbMix: 0.72,
    reverbDur: 7.5,
    hardBass: false,
    pianoArp: [0, 7, 11, 14],
    birds: ['dove', 'robin'],
    rows: [
      { name: 'E5', midi: 76 }, { name: 'C#5', midi: 73 }, { name: 'B4', midi: 71 },
      { name: 'A4', midi: 69 }, { name: 'G#4', midi: 68 }, { name: 'F#4', midi: 66 },
      { name: 'E4', midi: 64 }, { name: 'D4', midi: 62 }, { name: 'C#4', midi: 61 }, { name: 'A3', midi: 57 },
    ],
    lead: [
      [[6],[],[],[],[3],[],[],[],[2],[],[],[],[1],[],[],[]],
      [[5],[],[],[],[3],[],[],[],[2],[],[],[],[],[],[],[]],
      [[7],[],[],[],[5],[],[],[],[3],[],[],[],[2],[],[],[]],
      [[4],[],[],[],[2],[],[],[],[3],[],[],[],[],[],[],[]],
    ],
    chords: [
      [45, 52, 57, 61, 64], // Amaj7
      [42, 49, 54, 57, 61], // F#m7
      [50, 57, 62, 66, 69], // Dmaj7
      [40, 47, 52, 57, 59], // Esus4 -> E
    ],
    bassRoots: [33, 30, 38, 40],
    bassPattern: [1,0,0,0, 0,0,0,0, 0,0,0,0, 0,0,0,0],
    drums: [[],[],[],[], [],[],[],[], [],[],[],[], [],[],[],[]],
  },

  subwooferSky: {
    name: 'Cloudspire Lullaby (Slow Pad, Felt Piano & Endless Space)',
    category: 'Minecraft',
    bpm: 54,
    preset: 'heavenlyPiano',
    padPreset: 'symphonyStrings',
    reverbIR: 0,
    reverbMix: 0.80,
    reverbDur: 10.5,
    hardBass: false,
    pianoArp: [0, 7, 12, 14],
    birds: ['glimmerbird', 'warbler'],
    rows: [
      { name: 'G5', midi: 79 }, { name: 'F#5', midi: 78 }, { name: 'E5', midi: 76 },
      { name: 'D5', midi: 74 }, { name: 'B4', midi: 71 }, { name: 'A4', midi: 69 },
      { name: 'G4', midi: 67 }, { name: 'F#4', midi: 66 }, { name: 'E4', midi: 64 }, { name: 'D4', midi: 62 },
    ],
    lead: [
      [[6],[],[],[],[4],[],[],[],[3],[],[],[],[],[],[],[]],
      [[4],[],[],[],[2],[],[],[],[3],[],[],[],[5],[],[],[]],
      [[2],[],[],[],[0],[],[],[],[1],[],[],[],[3],[],[],[]],
      [[5],[],[],[],[4],[],[],[],[6],[],[],[],[],[],[],[]],
    ],
    chords: [
      [43, 50, 55, 59, 62], // Gmaj9
      [40, 47, 52, 55, 62], // Em9
      [48, 55, 60, 64, 67], // Cmaj7
      [50, 57, 62, 66, 69], // D6/9
    ],
    bassRoots: [31, 40, 36, 38],
    bassPattern: [1,0,0,0, 0,0,0,0, 0,0,0,0, 0,0,0,0],
    drums: [[],[],[],[], [],[],[],[], [],[],[],[], [],[],[],[]],
  },

  heavenlySymphony: {
    name: 'Symphony of Heavenly Frequencies (Grand Cathedral Choir & Strings)',
    category: 'Symphony',
    bpm: 62,
    preset: 'heavenlyPiano',
    padPreset: 'celestialChoir',
    reverbIR: 0,
    reverbMix: 0.78,
    reverbDur: 9.5,
    hardBass: false,
    pianoArp: [0, 7, 12, 16],
    birds: ['glimmerbird', 'nightingale'],
    rows: [
      { name: 'E6', midi: 88 }, { name: 'D6', midi: 86 }, { name: 'C6', midi: 84 },
      { name: 'B5', midi: 83 }, { name: 'A5', midi: 81 }, { name: 'G5', midi: 79 },
      { name: 'F#5', midi: 78 }, { name: 'E5', midi: 76 }, { name: 'D5', midi: 74 }, { name: 'C5', midi: 72 },
    ],
    lead: [
      [[9],[],[],[],[7],[],[],[],[5],[],[],[],[4],[],[],[]],
      [[2],[],[],[],[0],[],[],[],[1],[],[],[],[2],[],[],[]],
      [[4],[],[],[],[2],[],[],[],[3],[],[],[],[5],[],[],[]],
      [[5],[],[],[],[4],[],[],[],[2],[],[],[],[],[],[],[]],
    ],
    chords: [
      [48, 55, 60, 64, 67, 71],
      [53, 60, 65, 69, 71, 76],
      [57, 64, 67, 71, 74, 76],
      [55, 62, 67, 71, 74, 79],
    ],
    bassRoots: [36, 41, 45, 43],
    bassPattern: [1,0,0,0, 0,0,0,0, 0,0,0,0, 0,0,0,0],
    drums: [[],[],[],[], [],[],[],[], [],[],[],[], [],[],[],[]],
  },

  pianoNocturne: {
    name: 'Moonlit Concert Piano Nocturne (Slow Grand Piano & Strings)',
    category: 'Piano',
    bpm: 64,
    preset: 'grandPiano',
    padPreset: 'symphonyStrings',
    reverbIR: 1,
    reverbMix: 0.68,
    reverbDur: 7.5,
    hardBass: false,
    pianoArp: [0, 7, 12, 15],
    rows: [
      { name: 'A5', midi: 81 }, { name: 'G5', midi: 79 }, { name: 'F5', midi: 77 },
      { name: 'E5', midi: 76 }, { name: 'D5', midi: 74 }, { name: 'C5', midi: 72 },
      { name: 'Bb4', midi: 70 }, { name: 'A4', midi: 69 }, { name: 'G4', midi: 67 }, { name: 'F4', midi: 65 },
    ],
    lead: [
      [[4],[],[],[],[2],[],[],[3],[4],[],[],[],[7],[],[],[]],
      [[2],[],[],[],[0],[],[],[1],[2],[],[],[],[4],[],[],[]],
      [[0],[],[],[],[2],[],[],[3],[4],[],[],[],[5],[],[],[]],
      [[3],[],[],[],[4],[],[],[],[7],[],[],[],[],[],[],[]],
    ],
    chords: [
      [50, 57, 62, 65, 69], [46, 53, 58, 62, 65], [48, 55, 60, 64, 67], [45, 52, 57, 61, 64],
    ],
    bassRoots: [38, 34, 36, 33],
    bassPattern: [1,0,0,0, 0,0,0,0, 0,0,0,0, 0,0,0,0],
    drums: [[],[],[],[], [],[],[],[], [],[],[],[], [],[],[],[]],
  },

  cathedralLight: {
    name: 'Cathedral of Light (Pipe Organ, Choir & Grand Bells)',
    category: 'Symphony',
    bpm: 58,
    preset: 'heavenlyBell',
    padPreset: 'cathedralOrgan',
    reverbIR: 1,
    reverbMix: 0.80,
    reverbDur: 8.5,
    hardBass: false,
    pianoArp: [0, 7, 12, 16],
    rows: [
      { name: 'G6', midi: 91 }, { name: 'F#6', midi: 90 }, { name: 'E6', midi: 88 },
      { name: 'D6', midi: 86 }, { name: 'B5', midi: 83 }, { name: 'A5', midi: 81 },
      { name: 'G5', midi: 79 }, { name: 'F#5', midi: 78 }, { name: 'E5', midi: 76 }, { name: 'D5', midi: 74 },
    ],
    lead: [
      [[6],[],[],[],[4],[],[],[],[3],[],[],[],[4],[],[],[]],
      [[3],[],[],[],[0],[],[],[],[2],[],[],[],[3],[],[],[]],
      [[4],[],[],[],[2],[],[],[],[5],[],[],[],[6],[],[],[]],
      [[6],[],[],[],[3],[],[],[],[0],[],[],[],[],[],[],[]],
    ],
    chords: [
      [43, 50, 55, 59, 62], [48, 55, 60, 64, 67], [52, 59, 64, 67, 71], [50, 57, 62, 66, 69],
    ],
    bassRoots: [43, 36, 40, 38],
    bassPattern: [1,0,0,0, 0,0,0,0, 0,0,0,0, 0,0,0,0],
    drums: [[],[],[],[], [],[],[],[], [],[],[],[], [],[],[],[]],
  },

  sunflowerDawn: {
    name: 'Emberwild: Dawn Over Sunflower Plains (Harp, Felt Piano & Birds)',
    category: 'Emberwild',
    bpm: 64,
    preset: 'heavenlyHarp',
    padPreset: 'symphonyStrings',
    reverbIR: 5,
    reverbMix: 0.62,
    reverbDur: 4.5,
    hardBass: false,
    pianoArp: [0, 7, 12, 16],
    birds: ['robin', 'warbler', 'skylark', 'thrush'],
    rows: [
      { name: 'G6', midi: 91 }, { name: 'E6', midi: 88 }, { name: 'D6', midi: 86 },
      { name: 'B5', midi: 83 }, { name: 'A5', midi: 81 }, { name: 'G5', midi: 79 },
      { name: 'E5', midi: 76 }, { name: 'D5', midi: 74 }, { name: 'B4', midi: 71 }, { name: 'G4', midi: 67 },
    ],
    lead: [
      [[9],[],[],[7],[5],[],[],[4],[3],[],[],[],[5],[],[],[]],
      [[5],[],[],[4],[2],[],[],[1],[3],[],[],[],[5],[],[],[]],
      [[6],[],[],[5],[3],[],[],[2],[0],[],[],[],[3],[],[],[]],
      [[4],[],[],[5],[7],[],[],[],[8],[],[],[],[9],[],[],[]],
    ],
    chords: [
      [55, 62, 67, 71, 74], [48, 55, 60, 64, 67], [52, 59, 62, 67, 71], [50, 57, 62, 66, 69],
    ],
    bassRoots: [43, 36, 40, 38],
    bassPattern: [1,0,0,0, 0,0,0,0, 1,0,0,0, 0,0,0,0],
    drums: [[],[],[],[], [],[],[],[], [],[],[],[], [],[],[],[]],
  },

  glimmerwood: {
    name: 'Emberwild: Glimmerwood Canopy (Lydian Celesta & Sprite Birds)',
    category: 'Emberwild',
    bpm: 66,
    preset: 'glimmerCelesta',
    padPreset: 'celestialChoir',
    reverbIR: 0,
    reverbMix: 0.74,
    reverbDur: 8.5,
    hardBass: false,
    pianoArp: [0, 7, 11, 14],
    birds: ['glimmerbird', 'nightingale', 'robin'],
    rows: [
      { name: 'E6', midi: 88 }, { name: 'D#6', midi: 87 }, { name: 'C#6', midi: 85 },
      { name: 'B5', midi: 83 }, { name: 'A5', midi: 81 }, { name: 'G#5', midi: 80 },
      { name: 'F#5', midi: 78 }, { name: 'E5', midi: 76 }, { name: 'C#5', midi: 73 }, { name: 'A4', midi: 69 },
    ],
    lead: [
      [[9],[],[],[8],[7],[],[],[4],[3],[],[],[2],[1],[],[],[]],
      [[4],[],[],[2],[0],[],[],[1],[3],[],[],[4],[5],[],[],[]],
      [[8],[],[],[7],[6],[],[],[4],[2],[],[],[1],[0],[],[],[]],
      [[3],[],[],[4],[6],[],[],[7],[8],[],[],[],[9],[],[],[]],
    ],
    chords: [
      [45, 52, 57, 61, 63], [47, 54, 59, 63, 66], [42, 49, 54, 57, 61], [44, 51, 56, 59, 63],
    ],
    bassRoots: [45, 47, 42, 44],
    bassPattern: [1,0,0,0, 0,0,0,0, 0,0,0,0, 0,0,0,0],
    drums: [[],[],[],[], [],[],[],[], [],[],[],[], [],[],[],[]],
  },

  frostSpires: {
    name: 'Emberwild: Frost Spires Nocturne (Glacial Bells & Felt Piano)',
    category: 'Emberwild',
    bpm: 60,
    preset: 'heavenlyBell',
    padPreset: 'celestialChoir',
    reverbIR: 0,
    reverbMix: 0.78,
    reverbDur: 9.0,
    hardBass: false,
    pianoArp: [0, 7, 12, 14],
    birds: ['frostJay'],
    rows: [
      { name: 'C6', midi: 84 }, { name: 'B5', midi: 83 }, { name: 'A5', midi: 81 },
      { name: 'G5', midi: 79 }, { name: 'E5', midi: 76 }, { name: 'D5', midi: 74 },
      { name: 'C5', midi: 72 }, { name: 'B4', midi: 71 }, { name: 'A4', midi: 69 }, { name: 'G4', midi: 67 },
    ],
    lead: [
      [[6],[],[],[],[3],[],[],[],[2],[],[],[],[0],[],[],[]],
      [[4],[],[],[],[2],[],[],[],[3],[],[],[],[5],[],[],[]],
      [[2],[],[],[],[0],[],[],[],[3],[],[],[],[6],[],[],[]],
      [[6],[],[],[],[4],[],[],[],[2],[],[],[],[],[],[],[]],
    ],
    chords: [
      [48, 55, 60, 62, 67], [45, 52, 57, 60, 64], [41, 48, 53, 57, 60], [43, 50, 55, 59, 62],
    ],
    bassRoots: [36, 33, 41, 43],
    bassPattern: [1,0,0,0, 0,0,0,0, 0,0,0,0, 0,0,0,0],
    drums: [[],[],[],[], [],[],[],[], [],[],[],[], [],[],[],[]],
  },

  voidIsles: {
    name: 'Emberwild: Void Isles — Endless Space',
    category: 'Emberwild',
    bpm: 56,
    preset: 'voidCrystal',
    padPreset: 'celestialChoir',
    reverbIR: 7,
    reverbMix: 0.86,
    reverbDur: 11.0,
    hardBass: false,
    birds: ['voidPhoenix'],
    rows: [
      { name: 'F6', midi: 89 }, { name: 'E6', midi: 88 }, { name: 'B5', midi: 83 },
      { name: 'Bb5', midi: 82 }, { name: 'F#5', midi: 78 }, { name: 'F5', midi: 77 },
      { name: 'E5', midi: 76 }, { name: 'C5', midi: 72 }, { name: 'B4', midi: 71 }, { name: 'F#4', midi: 66 },
    ],
    lead: [
      [[8],[],[],[],[5],[],[],[],[4],[],[],[],[2],[],[],[]],
      [[4],[],[],[],[1],[],[],[],[0],[],[],[],[2],[],[],[]],
      [[2],[],[],[],[0],[],[],[],[3],[],[],[],[6],[],[],[]],
      [[5],[],[],[],[4],[],[],[],[8],[],[],[],[],[],[],[]],
    ],
    chords: [
      [47, 53, 59, 66, 70], [45, 51, 57, 64, 69], [43, 49, 55, 62, 66], [47, 54, 59, 65, 71],
    ],
    bassRoots: [35, 33, 31, 35],
    bassPattern: [1,0,0,0, 0,0,0,0, 0,0,0,0, 0,0,0,0],
    drums: [[],[],[],[], [],[],[],[], [],[],[],[], [],[],[],[]],
  },

  emberForge: {
    name: 'Emberwild: Ember Realm Forge (Phrygian Brass & Timpani)',
    category: 'Emberwild',
    bpm: 92,
    preset: 'emberBrass',
    padPreset: 'cathedralOrgan',
    reverbIR: 6,
    reverbMix: 0.62,
    reverbDur: 5.5,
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
      [37, 44, 49, 52, 56], [38, 45, 50, 54, 57], [45, 52, 57, 61, 64], [44, 51, 56, 59, 63],
    ],
    bassRoots: [37, 38, 33, 32],
    bassPattern: [1,0,0,1, 0,0,2,0, 1,0,1,0, 0,2,0,0],
    drums: [['T'],[],['H'],[], ['S'],[],['T'],[], ['T'],[],['O'],[], ['S'],[],['T'],['S']],
  },

  overdrive: {
    name: 'Aether Overdrive (Hard Bass × Celestial Aether)',
    category: 'Aetherplant',
    bpm: 132,
    preset: 'cyberCrystal',
    padPreset: 'celestialChoir',
    reverbIR: 1,
    reverbMix: 0.58,
    reverbDur: 6.0,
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
    bassPattern: [1,0,2,0, 1,1,0,2, 1,0,2,0, 1,0,2,1],
    drums: [['HK','H'],['H'],['O'],['H'], ['S','H'],['H'],['HK','H'],['H'], ['HK','H'],['HK'],['O'],['H'], ['S','H'],['H'],['HK','O'],['S']],
  },
};

// Emberwild-only songs (reverbIR renumbered to the synced preset list)
Object.assign(SONGS, {
  "fallenKeep": {
    "name": "Emberwild: Lanterns of the Fallen Keep (Medieval Harp & Strings)",
    "category": "Emberwild",
    "bpm": 102,
    "preset": "heavenlyHarp",
    "padPreset": "symphonyStrings",
    "reverbIR": 2,
    "reverbMix": 0.58,
    "hardBass": false,
    "pianoArp": [
      0,
      7,
      12,
      15,
      12,
      7,
      10,
      7
    ],
    "rows": [
      {
        "name": "A5",
        "midi": 81
      },
      {
        "name": "G5",
        "midi": 79
      },
      {
        "name": "F5",
        "midi": 77
      },
      {
        "name": "E5",
        "midi": 76
      },
      {
        "name": "D5",
        "midi": 74
      },
      {
        "name": "C5",
        "midi": 72
      },
      {
        "name": "B4",
        "midi": 71
      },
      {
        "name": "A4",
        "midi": 69
      },
      {
        "name": "G4",
        "midi": 67
      },
      {
        "name": "D4",
        "midi": 62
      }
    ],
    "lead": [
      [
        [
          9
        ],
        [],
        [
          7
        ],
        [],
        [
          4
        ],
        [],
        [
          2
        ],
        [
          3
        ],
        [
          4
        ],
        [],
        [
          5
        ],
        [],
        [
          7
        ],
        [],
        [
          8
        ],
        [
          7
        ]
      ],
      [
        [
          5
        ],
        [],
        [
          4
        ],
        [],
        [
          2
        ],
        [],
        [
          0
        ],
        [
          1
        ],
        [
          2
        ],
        [],
        [
          3
        ],
        [],
        [
          4
        ],
        [],
        [
          5
        ],
        [
          6
        ]
      ],
      [
        [
          4
        ],
        [],
        [
          2
        ],
        [],
        [
          1
        ],
        [],
        [
          0
        ],
        [],
        [
          2
        ],
        [],
        [
          3
        ],
        [
          4
        ],
        [
          5
        ],
        [],
        [
          6
        ],
        [
          7
        ]
      ],
      [
        [
          7
        ],
        [],
        [
          5
        ],
        [],
        [
          4
        ],
        [],
        [
          3
        ],
        [
          4
        ],
        [
          5
        ],
        [],
        [
          7
        ],
        [],
        [
          9
        ],
        [],
        [],
        []
      ]
    ],
    "chords": [
      [
        50,
        57,
        62,
        65,
        69
      ],
      [
        48,
        55,
        60,
        64,
        67
      ],
      [
        43,
        50,
        55,
        59,
        62
      ],
      [
        45,
        52,
        57,
        60,
        64
      ]
    ],
    "bassRoots": [
      38,
      36,
      43,
      33
    ],
    "bassPattern": [
      1,
      0,
      0,
      1,
      0,
      0,
      1,
      0,
      1,
      0,
      0,
      0,
      0,
      1,
      0,
      0
    ],
    "drums": [
      [
        "K"
      ],
      [],
      [],
      [],
      [
        "S"
      ],
      [],
      [],
      [],
      [
        "K"
      ],
      [],
      [
        "K"
      ],
      [],
      [
        "S"
      ],
      [],
      [],
      []
    ]
  },
  "deepVaults": {
    "name": "Emberwild: Deep Stone & Sealed Vaults (Cavern Piano & Organ)",
    "category": "Emberwild",
    "bpm": 68,
    "preset": "grandPiano",
    "padPreset": "cathedralOrgan",
    "reverbIR": 4,
    "reverbMix": 0.76,
    "hardBass": false,
    "pianoArp": [
      0,
      7,
      12,
      15,
      12,
      7,
      8,
      7
    ],
    "rows": [
      {
        "name": "A5",
        "midi": 81
      },
      {
        "name": "F5",
        "midi": 77
      },
      {
        "name": "E5",
        "midi": 76
      },
      {
        "name": "D5",
        "midi": 74
      },
      {
        "name": "C5",
        "midi": 72
      },
      {
        "name": "Bb4",
        "midi": 70
      },
      {
        "name": "A4",
        "midi": 69
      },
      {
        "name": "G4",
        "midi": 67
      },
      {
        "name": "F4",
        "midi": 65
      },
      {
        "name": "D4",
        "midi": 62
      }
    ],
    "lead": [
      [
        [
          9
        ],
        [],
        [],
        [
          6
        ],
        [],
        [],
        [
          3
        ],
        [],
        [
          5
        ],
        [],
        [],
        [
          6
        ],
        [],
        [],
        [
          8
        ],
        []
      ],
      [
        [
          5
        ],
        [],
        [],
        [
          3
        ],
        [],
        [],
        [
          1
        ],
        [],
        [
          2
        ],
        [],
        [],
        [
          3
        ],
        [],
        [],
        [
          6
        ],
        []
      ],
      [
        [
          3
        ],
        [],
        [],
        [
          2
        ],
        [],
        [],
        [
          0
        ],
        [],
        [
          1
        ],
        [],
        [],
        [
          3
        ],
        [],
        [],
        [
          4
        ],
        []
      ],
      [
        [
          6
        ],
        [],
        [],
        [
          5
        ],
        [],
        [],
        [
          7
        ],
        [],
        [
          8
        ],
        [],
        [],
        [
          9
        ],
        [],
        [],
        [],
        []
      ]
    ],
    "chords": [
      [
        38,
        45,
        50,
        53,
        57
      ],
      [
        46,
        53,
        58,
        62,
        65
      ],
      [
        43,
        50,
        55,
        58,
        62
      ],
      [
        45,
        52,
        57,
        61,
        64
      ]
    ],
    "bassRoots": [
      38,
      34,
      43,
      33
    ],
    "bassPattern": [
      1,
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      0
    ],
    "drums": [
      [],
      [],
      [],
      [],
      [],
      [],
      [],
      [],
      [],
      [],
      [],
      [],
      [],
      [],
      [],
      []
    ]
  },
  "darkSiege": {
    "name": "Emberwild: Siege of the Dark Empire (Boss Symphony)",
    "category": "Emberwild",
    "bpm": 136,
    "preset": "cyberCrystal",
    "padPreset": "emberBrass",
    "reverbIR": 8,
    "reverbMix": 0.52,
    "hardBass": true,
    "rows": [
      {
        "name": "E6",
        "midi": 88
      },
      {
        "name": "D6",
        "midi": 86
      },
      {
        "name": "C6",
        "midi": 84
      },
      {
        "name": "B5",
        "midi": 83
      },
      {
        "name": "A5",
        "midi": 81
      },
      {
        "name": "G5",
        "midi": 79
      },
      {
        "name": "F#5",
        "midi": 78
      },
      {
        "name": "E5",
        "midi": 76
      },
      {
        "name": "D5",
        "midi": 74
      },
      {
        "name": "B4",
        "midi": 71
      }
    ],
    "lead": [
      [
        [
          7
        ],
        [
          7
        ],
        [
          5
        ],
        [],
        [
          3
        ],
        [],
        [
          5
        ],
        [],
        [
          2
        ],
        [],
        [
          3
        ],
        [],
        [
          4
        ],
        [],
        [
          5
        ],
        [
          6
        ]
      ],
      [
        [
          0
        ],
        [],
        [
          2
        ],
        [],
        [
          3
        ],
        [],
        [
          1
        ],
        [],
        [
          4
        ],
        [],
        [
          3
        ],
        [],
        [
          2
        ],
        [],
        [
          1
        ],
        [
          3
        ]
      ],
      [
        [
          3
        ],
        [],
        [
          4
        ],
        [],
        [
          5
        ],
        [],
        [
          6
        ],
        [],
        [
          2
        ],
        [],
        [
          3
        ],
        [],
        [
          1
        ],
        [],
        [
          0
        ],
        [
          2
        ]
      ],
      [
        [
          3
        ],
        [],
        [
          6
        ],
        [],
        [
          3
        ],
        [],
        [
          0
        ],
        [],
        [
          1
        ],
        [],
        [
          3
        ],
        [],
        [
          6
        ],
        [],
        [
          9
        ],
        [
          7
        ]
      ]
    ],
    "chords": [
      [
        40,
        47,
        52,
        55,
        59
      ],
      [
        48,
        55,
        60,
        64,
        67
      ],
      [
        45,
        52,
        57,
        60,
        64
      ],
      [
        47,
        54,
        59,
        63,
        66
      ]
    ],
    "bassRoots": [
      40,
      36,
      33,
      35
    ],
    "bassPattern": [
      1,
      1,
      2,
      0,
      1,
      0,
      2,
      3,
      1,
      1,
      2,
      0,
      1,
      0,
      3,
      2
    ],
    "drums": [
      [
        "HK",
        "H"
      ],
      [
        "H"
      ],
      [
        "HK"
      ],
      [
        "H"
      ],
      [
        "S",
        "H"
      ],
      [
        "H"
      ],
      [
        "HK",
        "H"
      ],
      [
        "H"
      ],
      [
        "HK",
        "H"
      ],
      [
        "HK"
      ],
      [
        "O"
      ],
      [
        "H"
      ],
      [
        "S",
        "H"
      ],
      [
        "HK"
      ],
      [
        "HK",
        "O"
      ],
      [
        "S"
      ]
    ]
  },
  "neon": {
    "name": "Neon Horizon (Cinematic Synthwave)",
    "category": "Aetherplant",
    "bpm": 116,
    "preset": "crystal",
    "padPreset": "symphonyStrings",
    "reverbIR": 8,
    "reverbMix": 0.52,
    "hardBass": false,
    "rows": [
      {
        "name": "C6",
        "midi": 84
      },
      {
        "name": "Bb5",
        "midi": 82
      },
      {
        "name": "Ab5",
        "midi": 80
      },
      {
        "name": "G5",
        "midi": 79
      },
      {
        "name": "F5",
        "midi": 77
      },
      {
        "name": "Eb5",
        "midi": 75
      },
      {
        "name": "C5",
        "midi": 72
      },
      {
        "name": "Bb4",
        "midi": 70
      },
      {
        "name": "Ab4",
        "midi": 68
      },
      {
        "name": "F4",
        "midi": 65
      }
    ],
    "lead": [
      [
        [
          9
        ],
        [],
        [
          6
        ],
        [],
        [
          8
        ],
        [],
        [
          5
        ],
        [
          6
        ],
        [
          4
        ],
        [],
        [
          5
        ],
        [
          6
        ],
        [
          3
        ],
        [],
        [
          4
        ],
        [
          5
        ]
      ],
      [
        [
          2
        ],
        [],
        [
          4
        ],
        [],
        [
          5
        ],
        [],
        [
          6
        ],
        [
          4
        ],
        [
          3
        ],
        [],
        [
          4
        ],
        [],
        [
          5
        ],
        [],
        [
          6
        ],
        [
          8
        ]
      ],
      [
        [
          0
        ],
        [],
        [
          2
        ],
        [],
        [
          3
        ],
        [],
        [
          4
        ],
        [
          2
        ],
        [
          1
        ],
        [],
        [
          2
        ],
        [
          3
        ],
        [
          4
        ],
        [],
        [
          5
        ],
        [
          6
        ]
      ],
      [
        [
          1
        ],
        [],
        [
          3
        ],
        [],
        [
          5
        ],
        [],
        [
          4
        ],
        [
          3
        ],
        [
          4
        ],
        [],
        [
          5
        ],
        [],
        [
          6
        ],
        [
          7
        ],
        [
          8
        ],
        [
          7
        ]
      ]
    ],
    "chords": [
      [
        53,
        60,
        63,
        67,
        68
      ],
      [
        49,
        56,
        60,
        63,
        65
      ],
      [
        56,
        60,
        63,
        67,
        72
      ],
      [
        51,
        58,
        60,
        63,
        67
      ]
    ],
    "bassRoots": [
      41,
      37,
      44,
      39
    ],
    "bassPattern": [
      1,
      0,
      0,
      1,
      0,
      0,
      1,
      0,
      1,
      0,
      1,
      0,
      0,
      1,
      0,
      0
    ],
    "drums": [
      [
        "K",
        "H"
      ],
      [
        "H"
      ],
      [
        "H"
      ],
      [
        "H"
      ],
      [
        "S",
        "H"
      ],
      [
        "H"
      ],
      [
        "H",
        "K"
      ],
      [
        "H"
      ],
      [
        "K",
        "H"
      ],
      [
        "H"
      ],
      [
        "K",
        "H"
      ],
      [
        "H"
      ],
      [
        "S",
        "H"
      ],
      [
        "H"
      ],
      [
        "O"
      ],
      [
        "H"
      ]
    ]
  },
  "aether": {
    "name": "Aether Drift (Celestial Ambient)",
    "category": "Aetherplant",
    "bpm": 96,
    "preset": "heavenlyHarp",
    "padPreset": "celestialChoir",
    "reverbIR": 1,
    "reverbMix": 0.68,
    "hardBass": false,
    "rows": [
      {
        "name": "A5",
        "midi": 81
      },
      {
        "name": "G5",
        "midi": 79
      },
      {
        "name": "F5",
        "midi": 77
      },
      {
        "name": "E5",
        "midi": 76
      },
      {
        "name": "D5",
        "midi": 74
      },
      {
        "name": "C5",
        "midi": 72
      },
      {
        "name": "A4",
        "midi": 69
      },
      {
        "name": "G4",
        "midi": 67
      },
      {
        "name": "F4",
        "midi": 65
      },
      {
        "name": "D4",
        "midi": 62
      }
    ],
    "lead": [
      [
        [
          9
        ],
        [],
        [
          6
        ],
        [],
        [
          4
        ],
        [],
        [
          3
        ],
        [
          4
        ],
        [
          2
        ],
        [],
        [],
        [
          4
        ],
        [
          3
        ],
        [],
        [
          5
        ],
        [
          6
        ]
      ],
      [
        [
          8
        ],
        [],
        [
          6
        ],
        [],
        [
          4
        ],
        [],
        [
          2
        ],
        [],
        [
          0
        ],
        [],
        [
          1
        ],
        [
          2
        ],
        [
          3
        ],
        [],
        [
          4
        ],
        [
          5
        ]
      ],
      [
        [
          5
        ],
        [],
        [
          4
        ],
        [],
        [
          2
        ],
        [],
        [
          0
        ],
        [],
        [
          1
        ],
        [],
        [
          2
        ],
        [],
        [
          4
        ],
        [],
        [
          3
        ],
        [
          4
        ]
      ],
      [
        [
          5
        ],
        [],
        [
          7
        ],
        [],
        [
          5
        ],
        [],
        [
          4
        ],
        [
          3
        ],
        [
          4
        ],
        [],
        [
          5
        ],
        [],
        [
          6
        ],
        [],
        [
          7
        ],
        [
          6
        ]
      ]
    ],
    "chords": [
      [
        50,
        57,
        60,
        64,
        65
      ],
      [
        46,
        53,
        57,
        60,
        62
      ],
      [
        53,
        57,
        60,
        64,
        67
      ],
      [
        48,
        55,
        60,
        62,
        64
      ]
    ],
    "bassRoots": [
      38,
      34,
      41,
      36
    ],
    "bassPattern": [
      1,
      0,
      0,
      0,
      0,
      0,
      1,
      0,
      1,
      0,
      0,
      0,
      0,
      0,
      1,
      0
    ],
    "drums": [
      [
        "K"
      ],
      [
        "H"
      ],
      [
        "H"
      ],
      [
        ""
      ],
      [
        "S",
        "H"
      ],
      [
        ""
      ],
      [
        "H"
      ],
      [
        "K"
      ],
      [
        ""
      ],
      [
        "H"
      ],
      [
        "K",
        "H"
      ],
      [
        ""
      ],
      [
        "S",
        "H"
      ],
      [
        ""
      ],
      [
        "O"
      ],
      [
        "H"
      ]
    ]
  },
  "quantum": {
    "name": "Quantum Pulse (Melodic Progressive)",
    "category": "Aetherplant",
    "bpm": 128,
    "preset": "heavenlyBell",
    "padPreset": "symphonyStrings",
    "reverbIR": 2,
    "reverbMix": 0.56,
    "hardBass": false,
    "rows": [
      {
        "name": "E6",
        "midi": 88
      },
      {
        "name": "D6",
        "midi": 86
      },
      {
        "name": "C6",
        "midi": 84
      },
      {
        "name": "B5",
        "midi": 83
      },
      {
        "name": "A5",
        "midi": 81
      },
      {
        "name": "G5",
        "midi": 79
      },
      {
        "name": "E5",
        "midi": 76
      },
      {
        "name": "D5",
        "midi": 74
      },
      {
        "name": "C5",
        "midi": 72
      },
      {
        "name": "A4",
        "midi": 69
      }
    ],
    "lead": [
      [
        [
          9
        ],
        [
          6
        ],
        [
          4
        ],
        [
          6
        ],
        [
          8
        ],
        [
          6
        ],
        [
          4
        ],
        [
          6
        ],
        [
          2
        ],
        [
          4
        ],
        [
          6
        ],
        [
          4
        ],
        [
          3
        ],
        [
          4
        ],
        [
          5
        ],
        [
          6
        ]
      ],
      [
        [
          8
        ],
        [
          6
        ],
        [
          4
        ],
        [
          6
        ],
        [
          2
        ],
        [
          4
        ],
        [
          6
        ],
        [
          4
        ],
        [
          1
        ],
        [
          2
        ],
        [
          4
        ],
        [
          2
        ],
        [
          0
        ],
        [
          2
        ],
        [
          4
        ],
        [
          6
        ]
      ],
      [
        [
          8
        ],
        [
          5
        ],
        [
          2
        ],
        [
          5
        ],
        [
          0
        ],
        [
          2
        ],
        [
          5
        ],
        [
          2
        ],
        [
          1
        ],
        [
          2
        ],
        [
          3
        ],
        [
          5
        ],
        [
          2
        ],
        [
          5
        ],
        [
          6
        ],
        [
          5
        ]
      ],
      [
        [
          7
        ],
        [
          5
        ],
        [
          3
        ],
        [
          5
        ],
        [
          1
        ],
        [
          3
        ],
        [
          5
        ],
        [
          3
        ],
        [
          2
        ],
        [
          3
        ],
        [
          4
        ],
        [
          5
        ],
        [
          6
        ],
        [
          5
        ],
        [
          7
        ],
        [
          8
        ]
      ]
    ],
    "chords": [
      [
        45,
        52,
        57,
        60,
        64
      ],
      [
        41,
        48,
        53,
        57,
        64
      ],
      [
        48,
        55,
        60,
        64,
        67
      ],
      [
        43,
        50,
        55,
        59,
        62
      ]
    ],
    "bassRoots": [
      45,
      41,
      48,
      43
    ],
    "bassPattern": [
      1,
      0,
      1,
      1,
      0,
      1,
      0,
      1,
      1,
      0,
      1,
      1,
      0,
      1,
      1,
      0
    ],
    "drums": [
      [
        "K",
        "H"
      ],
      [
        "H"
      ],
      [
        "O"
      ],
      [
        "H"
      ],
      [
        "K",
        "S",
        "H"
      ],
      [
        "H"
      ],
      [
        "O"
      ],
      [
        "H"
      ],
      [
        "K",
        "H"
      ],
      [
        "H"
      ],
      [
        "O"
      ],
      [
        "H"
      ],
      [
        "K",
        "S",
        "H"
      ],
      [
        "H"
      ],
      [
        "O"
      ],
      [
        "S"
      ]
    ]
  }
});

export const AETHER_SONGS = SONGS;
