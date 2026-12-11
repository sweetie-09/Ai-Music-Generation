export const MOODS = [
  { id: 'Happy', label: 'Happy', desc: 'Bright & uplifting', glow: 'from-[#FACC15]/20 to-[#2563EB]/20 border-[#FACC15]/35', color: '#FACC15' },
  { id: 'Sad', label: 'Sad', desc: 'Deep & reflective', glow: 'from-[#1D4ED8]/30 to-[#071229] border-[#3B82F6]/40', color: '#60A5FA' },
  { id: 'Relaxed', label: 'Relaxed', desc: 'Warm & mellow', glow: 'from-[#0EA5E9]/25 to-[#071229] border-[#38BDF8]/40', color: '#38BDF8' },
  { id: 'Energetic', label: 'Energetic', desc: 'Electric pulse drive', glow: 'from-[#2563EB]/30 to-[#0284C7]/25 border-[#38BDF8]/45', color: '#38BDF8' },
  { id: 'Romantic', label: 'Romantic', desc: 'Velvet & intimate', glow: 'from-[#1E40AF]/30 to-[#FACC15]/10 border-[#60A5FA]/40', color: '#93C5FD' },
  { id: 'Dreamy', label: 'Dreamy', desc: 'Ethereal & floating', glow: 'from-[#2563EB]/30 to-[#0EA5E9]/20 border-[#38BDF8]/50', color: '#7DD3FC' },
  { id: 'Dark', label: 'Dark', desc: 'Noir & atmospheric', glow: 'from-[#0F172A]/60 to-[#040712] border-[#1D4ED8]/45', color: '#3B82F6' },
  { id: 'Cinematic', label: 'Cinematic', desc: 'Widescreen drama', glow: 'from-[#CA8A04]/20 to-[#1D4ED8]/30 border-[#FACC15]/35', color: '#FACC15' },
];

export const GENRES = [
  { id: 'Lo-Fi', label: 'Lo-Fi', defaultBpm: 82, desc: 'Warm tape beats & soft chords' },
  { id: 'Classical', label: 'Classical', defaultBpm: 84, desc: 'Chamber strings & grand piano' },
  { id: 'Jazz', label: 'Jazz', defaultBpm: 105, desc: 'Velvet swing & 7th harmonies' },
  { id: 'EDM', label: 'EDM', defaultBpm: 128, desc: 'Euphoric pulse & club drive' },
  { id: 'Hip-Hop', label: 'Hip-Hop', defaultBpm: 92, desc: 'Deep sub-bass & pocket groove' },
  { id: 'Rock', label: 'Rock', defaultBpm: 122, desc: 'Driven guitars & live drums' },
  { id: 'Ambient', label: 'Ambient', defaultBpm: 68, desc: 'Cosmic pads & drifting space' },
  { id: 'Orchestral', label: 'Orchestral', defaultBpm: 88, desc: 'Symphonic swells & drama' },
];

export const ALL_FILTER_GENRES = [
  ...GENRES.map((g) => g.id),
  'Synthwave',
  'Pop',
];

export const ALL_FILTER_MOODS = [
  ...MOODS.map((m) => m.id),
  'Motivational',
  'Peaceful',
];

export const INSTRUMENTS = [
  'Piano',
  'Guitar',
  'Violin',
  'Drums',
  'Flute',
  'Synthesizer',
  'Bass',
];

export const DURATION_OPTIONS = [
  { label: '30 sec', seconds: 30 },
  { label: '1 min', seconds: 60 },
  { label: '2 min', seconds: 120 },
];

export const FEATURED_COLLECTIONS = [
  {
    id: 'quantum-lofi',
    title: 'Night Drive Lo-Fi',
    subtitle: '85 BPM • Warm Rhodes piano & dusty drums',
    mood: 'Relaxed',
    genre: 'Lo-Fi',
    tempo: 85,
    instruments: ['Piano', 'Drums', 'Bass'],
    duration: 30,
    prompt: 'Late-night cobalt city streets with warm Rhodes piano and soft drums.',
    gradient: 'from-[#1E40AF] via-[#0B2252] to-[#050E24]',
  },
  {
    id: 'nebula-cinema',
    title: 'Stellar Score',
    subtitle: '90 BPM • Symphonic strings & brass depth',
    mood: 'Cinematic',
    genre: 'Orchestral',
    tempo: 90,
    instruments: ['Violin', 'Piano', 'Bass'],
    duration: 45,
    prompt: 'Sweeping cosmic horizon score with lush violin swells and grand piano.',
    gradient: 'from-[#2563EB] via-[#0F2B63] to-[#06122B]',
  },
  {
    id: 'astral-dream',
    title: 'Midnight Dreamscape',
    subtitle: '72 BPM • Floating synth pads & airy flute',
    mood: 'Dreamy',
    genre: 'Ambient',
    tempo: 72,
    instruments: ['Synthesizer', 'Flute', 'Piano'],
    duration: 45,
    prompt: 'Ethereal midnight cosmos with soft flute melodies and deep ocean synth pads.',
    gradient: 'from-[#0284C7] via-[#1D4ED8] to-[#071533]',
  },
  {
    id: 'velvet-jazz',
    title: 'Deep Space Lounge',
    subtitle: '105 BPM • Intimate lounge piano & upright bass',
    mood: 'Romantic',
    genre: 'Jazz',
    tempo: 105,
    instruments: ['Piano', 'Bass', 'Drums'],
    duration: 30,
    prompt: 'Candlelit midnight lounge overlooking blue city lights with brushed drums.',
    gradient: 'from-[#1E3A8A] via-[#0C214E] to-[#040B1E]',
  },
];

export const EMOTION_EXAMPLES = [
  'I feel quietly hopeful after a long week, watching warm golden city lights at dusk.',
  'Bittersweet nostalgia for autumn evenings and slow quiet conversations.',
  'Focused determination and calm momentum before creating something meaningful.',
  'Deep peaceful stillness like floating beneath a violet twilight sky.',
];

export const SCENE_EXAMPLES = [
  'A lone traveler walking along a rain-washed street lit by warm amber streetlamps.',
  'Sunrise over misty mountains as golden light breaks across a quiet valley.',
  'A cozy vintage jazz cafe at twilight with warm candlelight and soft rain outside.',
  'Slow-motion night drive across an empty bridge overlooking city lights.',
];

export function buildSurpriseConfig() {
  const moodObj = MOODS[Math.floor(Math.random() * MOODS.length)];
  const genreObj = GENRES[Math.floor(Math.random() * GENRES.length)];
  const shuffled = [...INSTRUMENTS].sort(() => Math.random() - 0.5);
  const pickedInstruments = shuffled.slice(0, 3 + Math.floor(Math.random() * 2));
  const bpmJitter = Math.floor(Math.random() * 24) - 12;
  const tempo = Math.max(55, Math.min(165, genreObj.defaultBpm + bpmJitter));
  const twists = [
    'with warm spatial reverb and unexpected harmonic turns',
    'blending organic acoustic warmth with subtle synth atmosphere',
    'evolving from a delicate minimalist opening into a radiant climax',
    'with hypnotic rhythmic counterpoint and stereo depth',
  ];
  const twist = twists[Math.floor(Math.random() * twists.length)];

  return {
    mood: moodObj.id,
    genre: genreObj.id,
    tempo,
    instruments: pickedInstruments,
    duration: 30,
    prompt: `Surprise fusion: ${moodObj.id} ${genreObj.id} instrumental featuring ${pickedInstruments.join(', ')} ${twist}.`,
  };
}
