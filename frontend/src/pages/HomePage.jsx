import React, { useState } from 'react';
import { motion } from 'framer-motion';
import {
  Compass,
  Disc3,
  Heart,
  Loader2,
  Play,
  Sparkles,
  Wand2,
} from 'lucide-react';
import { MOODS } from '../constants/musicOptions';
import AudioWaveformCanvas from '../components/AudioWaveformCanvas';
import TrackCard from '../components/TrackCard';

export default function HomePage({
  tracks,
  dashboard,
  currentTrack,
  isPlaying,
  analyserNode,
  theme = 'dark',
  onNavigateCreate,
  onNavigateExplore,
  onNavigateFavorites,
  onQuickPromptGenerate,
  onSelectMood,
  onPlayTrack,
  onToggleFavorite,
  onRenameTrack,
  onDeleteTrack,
  onFindSimilar,
  onEvolveTrack,
}) {
  const [heroPrompt, setHeroPrompt] = useState('');
  const [heroMood, setHeroMood] = useState('');
  const [quickGenerating, setQuickGenerating] = useState(false);

  const isLight = theme === 'light';
  const recentTracks = (dashboard?.recent_tracks || tracks || []).slice(0, 6);
  const likedTracks = (tracks || []).filter((t) => t.is_favorite);

  const handleHeroGenerate = async (e) => {
    e.preventDefault();
    const cleanedPrompt = heroPrompt.trim();
    if ((!cleanedPrompt && !heroMood) || quickGenerating) return;
    setQuickGenerating(true);
    try {
      await onQuickPromptGenerate({
        mood: heroMood || 'Dreamy',
        prompt: cleanedPrompt || `${heroMood} instrumental soundscape`,
        interpret_from_prompt: Boolean(cleanedPrompt),
        duration: 30,
      });
    } finally {
      setQuickGenerating(false);
    }
  };

  return (
    <div className="space-y-8">
      {/* Botanical Hero Panel */}
      <section
        className={`relative overflow-hidden rounded-[2rem] border backdrop-blur-md px-5 py-7 sm:px-8 sm:py-8 transition-colors duration-300 ${
          isLight
            ? 'border-[#DCE3ED] bg-[#FFFFFF]/95 shadow-[0_18px_48px_rgba(15,23,42,0.08)]'
            : 'border-[#1E293B] bg-[#0B1220]/92 shadow-[0_24px_70px_rgba(2,6,18,0.72)]'
        }`}
      >
        {/* Subtle Internal Topographic Contour Curves */}
        <svg
          className="pointer-events-none absolute inset-0 h-full w-full opacity-60"
          viewBox="0 0 1200 500"
          preserveAspectRatio="none"
          aria-hidden="true"
        >
          <g
            fill="none"
            stroke={isLight ? 'rgba(43, 76, 56, 0.06)' : 'rgba(156, 201, 142, 0.07)'}
            strokeWidth="1.2"
          >
            <path d="M -50 110 C 200 35, 390 190, 640 120 C 890 55, 1020 155, 1250 90" />
            <path d="M -50 220 C 180 140, 420 300, 680 215 C 940 130, 1060 235, 1250 185" />
            <path d="M -50 360 C 220 295, 450 420, 720 340 C 960 270, 1080 350, 1250 310" />
          </g>
        </svg>

        <div className="relative grid grid-cols-1 gap-8 lg:grid-cols-12 lg:items-center">
          {/* Left Hero Copy & CTAs */}
          <div className="lg:col-span-6 space-y-5 text-left">
            <motion.div
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              className={`inline-flex items-center gap-2 rounded-full border px-3.5 py-1 text-xs font-semibold ${
                isLight
                  ? 'border-[#2B4C38]/20 bg-[#EDF2EA] text-[#2B4C38]'
                  : 'border-[#9CC98E]/30 bg-[#1B3525]/85 text-[#B8DEB0]'
              }`}
            >
              <Sparkles className="h-3.5 w-3.5" />
              Cadence • Studio Instrumentals
            </motion.div>

            <motion.h1
              initial={{ opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.05 }}
              className="c-text font-serif text-3xl font-bold tracking-tight sm:text-5xl leading-[1.08]"
            >
              Your Emotions.{' '}
              <span className="c-text-accent">Your Music.</span>{' '}
              Your Universe.
            </motion.h1>

            <motion.p
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.1 }}
              className="c-text-secondary max-w-xl text-sm leading-relaxed sm:text-base"
            >
              Transform your feelings, imagination and creativity into unique instrumental
              music using AI.
            </motion.p>

            <motion.div
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.15 }}
              className="flex flex-wrap items-center gap-3 pt-1"
            >
              <button
                type="button"
                onClick={onNavigateCreate}
                className="ns-btn-purple px-6 py-3 text-sm"
              >
                <Wand2 className="h-4 w-4" />
                Generate Music
              </button>
              <button
                type="button"
                onClick={onNavigateExplore}
                className="ns-btn-ghost px-6 py-3 text-sm font-semibold"
              >
                <Compass className="c-text-accent h-4 w-4" />
                Explore Music
              </button>
            </motion.div>
          </div>

          {/* Right Floating Session Orbit Preview Panel */}
          <div className="lg:col-span-6">
            <motion.form
              onSubmit={handleHeroGenerate}
              initial={{ opacity: 0, y: 16 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.18 }}
              className={`relative overflow-hidden rounded-3xl border p-5 sm:p-6 transition-colors ${
                isLight
                  ? 'border-[#2B4C38]/14 bg-[#FDFCF8] shadow-[0_14px_34px_rgba(32,52,38,0.08)]'
                  : 'border-[#9CC98E]/22 bg-gradient-to-br from-[#14291C]/92 via-[#0F2016]/95 to-[#0B1710]/95 shadow-[0_18px_42px_rgba(2,10,5,0.55)]'
              }`}
            >
              <div className="flex items-center justify-between text-xs">
                <span className={`font-semibold ${isLight ? 'text-[#1C2B22]' : 'text-[#F2F6F0]'}`}>
                  Session Orbit
                </span>
                <span
                  className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${
                    isLight
                      ? 'border-[#2B4C38]/15 bg-[#EDF2EA] text-[#2B4C38]'
                      : 'border-[#9CC98E]/30 bg-[#1B3625] text-[#B8DEB0]'
                  }`}
                >
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${
                      isLight ? 'bg-[#2B4C38]' : 'bg-[#9CC98E]'
                    }`}
                  />
                  Live AI Studio
                </span>
              </div>

              {/* Central Glowing Botanical Moon & Dotted Orbital Rings */}
              <div className="relative my-2 flex h-36 w-full items-center justify-center">
                <svg
                  className="pointer-events-none absolute inset-0 h-full w-full overflow-visible"
                  viewBox="0 0 320 144"
                >
                  <defs>
                    <radialGradient id="orbitMoonGlowLight" cx="32%" cy="24%" r="75%">
                      <stop offset="0%" stopColor="#94BC96" stopOpacity="0.92" />
                      <stop offset="45%" stopColor="#4F7C5D" stopOpacity="0.96" />
                      <stop offset="85%" stopColor="#2B4D38" stopOpacity="1" />
                      <stop offset="100%" stopColor="#1F3A2A" stopOpacity="1" />
                    </radialGradient>
                    <radialGradient id="orbitMoonGlowDark" cx="30%" cy="22%" r="75%">
                      <stop offset="0%" stopColor="#9CC98E" stopOpacity="0.48" />
                      <stop offset="42%" stopColor="#3B6949" stopOpacity="0.34" />
                      <stop offset="78%" stopColor="#0E2015" stopOpacity="0.95" />
                      <stop offset="100%" stopColor="#09150E" stopOpacity="1" />
                    </radialGradient>
                    <linearGradient id="orbitRimGradBotanical" x1="12%" y1="8%" x2="88%" y2="92%">
                      <stop offset="0%" stopColor={isLight ? '#EDF6EA' : '#EBF5E6'} stopOpacity="1" />
                      <stop offset="30%" stopColor="#9CC98E" stopOpacity="0.92" />
                      <stop offset="60%" stopColor="#4B7B58" stopOpacity="0.55" />
                      <stop offset="100%" stopColor="#CBE4C2" stopOpacity="0.95" />
                    </linearGradient>
                    <filter id="orbitHaloBotanical" x="-30%" y="-30%" width="160%" height="160%">
                      <feGaussianBlur stdDeviation="5" result="b" />
                      <feMerge>
                        <feMergeNode in="b" />
                        <feMergeNode in="SourceGraphic" />
                      </feMerge>
                    </filter>
                  </defs>

                  {/* Outer tilted dotted orbit ellipse */}
                  <ellipse
                    cx="160"
                    cy="72"
                    rx="118"
                    ry="40"
                    transform="rotate(-11 160 72)"
                    fill="none"
                    stroke={isLight ? '#4A7557' : '#9CC98E'}
                    strokeOpacity={isLight ? '0.35' : '0.32'}
                    strokeWidth="1"
                    strokeDasharray="1.5 4.5"
                  />
                  {/* Inner tilted dotted orbit ellipse */}
                  <ellipse
                    cx="160"
                    cy="72"
                    rx="90"
                    ry="29"
                    transform="rotate(9 160 72)"
                    fill="none"
                    stroke={isLight ? '#6B9676' : '#B8DEB0'}
                    strokeOpacity={isLight ? '0.4' : '0.38'}
                    strokeWidth="1"
                    strokeDasharray="1.5 4"
                  />

                  {/* Orbiting tiny beads */}
                  <circle cx="72" cy="54" r="3" fill={isLight ? '#4A7557' : '#9CC98E'} filter="url(#orbitHaloBotanical)" />
                  <circle cx="52" cy="84" r="2" fill={isLight ? '#7FA688' : '#6FA872'} opacity="0.85" />
                  <circle cx="242" cy="50" r="2.6" fill={isLight ? '#3B6148' : '#BCE0B2'} filter="url(#orbitHaloBotanical)" />
                  <circle cx="268" cy="80" r="2.8" fill={isLight ? '#8AB28A' : '#E5E09E'} filter="url(#orbitHaloBotanical)" />
                  <circle cx="222" cy="108" r="3.4" fill={isLight ? '#2B4C38' : '#9CC98E'} filter="url(#orbitHaloBotanical)" />
                  <circle cx="88" cy="108" r="1.6" fill="#7CA883" opacity="0.65" />

                  {/* Center Moon Sphere */}
                  <circle
                    cx="160"
                    cy="72"
                    r="52"
                    fill={isLight ? '#8CB490' : '#4E865B'}
                    opacity={isLight ? '0.28' : '0.26'}
                    filter="url(#orbitHaloBotanical)"
                  />
                  <circle
                    cx="160"
                    cy="72"
                    r="47"
                    fill={isLight ? 'url(#orbitMoonGlowLight)' : 'url(#orbitMoonGlowDark)'}
                  />
                  <circle
                    cx="160"
                    cy="72"
                    r="47"
                    fill="none"
                    stroke="url(#orbitRimGradBotanical)"
                    strokeWidth="2.4"
                    filter="url(#orbitHaloBotanical)"
                  />
                  <path
                    d="M 122 44 A 47 47 0 0 1 178 29"
                    fill="none"
                    stroke="#F4FBF1"
                    strokeWidth="2.2"
                    strokeLinecap="round"
                    filter="url(#orbitHaloBotanical)"
                  />
                  <path
                    d="M 196 102 A 47 47 0 0 1 144 116"
                    fill="none"
                    stroke="#B8DEB0"
                    strokeWidth="2"
                    strokeLinecap="round"
                    filter="url(#orbitHaloBotanical)"
                  />
                </svg>

                {/* Crisp Center Label Inside the Moon */}
                <div className="relative z-10 flex flex-col items-center justify-center text-center px-2">
                  {heroMood ? (
                    <span className="font-display text-sm font-bold text-white keep-light-text drop-shadow-[0_2px_8px_rgba(10,24,14,0.8)]">
                      {heroMood}
                      <br />
                      Mix
                    </span>
                  ) : (
                    <Sparkles className="h-5 w-5 text-[#EBF6E8] mb-0.5 drop-shadow-[0_0_8px_rgba(156,201,142,0.7)]" />
                  )}
                  <span className="mt-0.5 text-[10px] font-semibold tracking-wide text-[#E5F2E1] keep-light-text">
                    Instant AI
                  </span>
                </div>
              </div>

              {/* Quick Style Pills */}
              <div className="mb-3 flex flex-wrap justify-center gap-1.5">
                {MOODS.slice(0, 6).map((m) => {
                  const active = heroMood === m.id;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => setHeroMood((prev) => (prev === m.id ? '' : m.id))}
                      className={`rounded-full px-3 py-1 text-[11px] font-medium transition border ${
                        active
                          ? isLight
                            ? 'bg-[#2B4C38] text-white keep-light-text border-[#2B4C38]'
                            : 'bg-[#4B7758] text-white border-[#9CC98E]/60 shadow-[0_0_14px_rgba(156,201,142,0.28)]'
                          : isLight
                          ? 'bg-[#EFECE2] text-[#35473A] border-[#2B4C38]/12 hover:bg-[#E4E0D3]'
                          : 'bg-[#0C1911]/80 text-[#A4B8A8] border-[#9CC98E]/15 hover:text-[#F2F6F0]'
                      }`}
                    >
                      {m.label}
                    </button>
                  );
                })}
              </div>

              {/* Prompt Bar + Action Pill */}
              <div
                className={`flex items-center gap-2 rounded-full border p-1.5 pl-4 ${
                  isLight
                    ? 'border-[#2B4C38]/15 bg-[#F2EFE6]'
                    : 'border-[#9CC98E]/20 bg-[#0A160F]/85'
                }`}
              >
                <input
                  type="text"
                  value={heroPrompt}
                  onChange={(e) => setHeroPrompt(e.target.value)}
                  placeholder="Describe a sound, scene, or instrument..."
                  className={`min-w-0 flex-1 bg-transparent text-xs sm:text-sm focus:outline-none ${
                    isLight
                      ? 'text-[#1C2B22] placeholder-[#6B7C6F]'
                      : 'text-[#F2F6F0] placeholder-[#7B9281]'
                  }`}
                />
                <button
                  type="submit"
                  disabled={quickGenerating}
                  className={`inline-flex items-center justify-center gap-1.5 rounded-full px-4 py-2 text-xs font-semibold shrink-0 transition active:scale-[0.98] disabled:opacity-50 ${
                    isLight
                      ? 'bg-[#2B4C38] text-white keep-light-text hover:bg-[#223D2D]'
                      : 'bg-[#DCEAD6] text-[#0F2016] hover:bg-[#E8F2E4]'
                  }`}
                >
                  {quickGenerating ? (
                    <>
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      Creating...
                    </>
                  ) : (
                    <>
                      <Play className="h-3.5 w-3.5" />
                      Create
                    </>
                  )}
                </button>
              </div>
            </motion.form>
          </div>
        </div>

        {/* Full-Width Waveform Strip */}
        <div
          className={`relative mt-5 h-12 sm:h-14 rounded-2xl border px-4 py-1.5 ${
            isLight
              ? 'border-[#2B4C38]/12 bg-[#F2EFE6]/90'
              : 'border-[#9CC98E]/15 bg-[#09140E]/85'
          }`}
        >
          <AudioWaveformCanvas
            analyserNode={analyserNode}
            isPlaying={isPlaying || quickGenerating}
            variant="hero"
            theme={theme}
          />
        </div>
      </section>

      {/* Liked Songs / Favorites Section */}
      <section className="space-y-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <Heart
              className="c-text-accent h-5 w-5"
              fill="currentColor"
            />
            <h2 className="c-text font-serif text-xl font-bold sm:text-2xl">
              Liked Songs
            </h2>
            <span className="c-chip rounded-full px-2.5 py-0.5 text-xs font-semibold">
              {likedTracks.length}
            </span>
          </div>
          <button
            type="button"
            onClick={onNavigateFavorites}
            className="c-text-accent text-xs font-semibold hover:underline"
          >
            Open Liked Songs →
          </button>
        </div>

        {likedTracks.length === 0 ? (
          <div className="ns-glass flex flex-col sm:flex-row items-center justify-between gap-4 p-6">
            <div className="flex items-center gap-3.5">
              <div className="c-chip flex h-12 w-12 items-center justify-center rounded-2xl">
                <Heart className="h-5 w-5" />
              </div>
              <div>
                <p className="c-text font-display text-base font-bold">
                  No Liked Songs yet
                </p>
                <p className="c-text-muted text-xs">
                  Tap the heart icon on any track card or in Now Playing to save your favorites here.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onNavigateFavorites}
              className="ns-btn-ghost text-xs shrink-0"
            >
              View Favorites Tab
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2 xl:grid-cols-3">
            {likedTracks.slice(0, 3).map((track) => (
              <TrackCard
                key={track.id}
                track={track}
                compact
                isCurrent={currentTrack?.id === track.id}
                isPlaying={isPlaying}
                onPlay={(t) => onPlayTrack(t, likedTracks)}
                onToggleFavorite={onToggleFavorite}
                onRenameTrack={onRenameTrack}
                onDelete={onDeleteTrack}
                onFindSimilar={onFindSimilar}
                onEvolve={onEvolveTrack}
              />
            ))}
          </div>
        )}
      </section>

      {/* Popular Moods */}
      <section className="space-y-4">
        <div>
          <h2 className="c-text font-serif text-xl font-bold sm:text-2xl">
            Popular Moods
          </h2>
          <p className="c-text-muted text-xs">
            Launch the AI Creation Studio tuned to a mood
          </p>
        </div>

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-8">
          {MOODS.map((m) => (
            <motion.button
              key={m.id}
              whileHover={{ y: -2 }}
              whileTap={{ scale: 0.98 }}
              type="button"
              onClick={() => onSelectMood(m.id)}
              className="c-card rounded-2xl p-3.5 text-left transition hover:border-[var(--cadence-border-accent)]"
            >
              <span className="c-text block font-display text-sm font-bold">
                {m.label}
              </span>
              <span className="c-text-muted mt-0.5 block text-[11px] line-clamp-1">
                {m.desc}
              </span>
            </motion.button>
          ))}
        </div>
      </section>

      {/* Recently Generated Tracks */}
      <section className="space-y-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <h2 className="c-text font-serif text-xl font-bold sm:text-2xl">
              Recently Generated Tracks
            </h2>
            <span className="c-pill rounded-full px-3 py-0.5 text-xs">
              {dashboard?.stats?.total_tracks ?? tracks.length} total
            </span>
          </div>
          <button
            type="button"
            onClick={onNavigateCreate}
            className="c-text-accent text-xs font-semibold hover:underline"
          >
            + Create New
          </button>
        </div>

        {recentTracks.length === 0 ? (
          <div className="ns-glass flex flex-col items-center justify-center gap-3 p-12 text-center">
            <Disc3 className="c-text-accent h-10 w-10" />
            <p className="c-text font-display text-lg font-bold">
              No tracks in your universe yet
            </p>
            <p className="c-text-muted max-w-md text-xs">
              Use Session Orbit above or launch the full AI Studio to compose your first
              original instrumental track.
            </p>
            <button
              type="button"
              onClick={onNavigateCreate}
              className="ns-btn-purple mt-2"
            >
              Open AI Creation Studio
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2 xl:grid-cols-3">
            {recentTracks.map((track) => (
              <TrackCard
                key={track.id}
                track={track}
                compact
                isCurrent={currentTrack?.id === track.id}
                isPlaying={isPlaying}
                onPlay={(t) => onPlayTrack(t, recentTracks)}
                onToggleFavorite={onToggleFavorite}
                onRenameTrack={onRenameTrack}
                onDelete={onDeleteTrack}
                onFindSimilar={onFindSimilar}
                onEvolve={onEvolveTrack}
              />
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
