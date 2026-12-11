import React, { useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import {
  Activity,
  ArrowRight,
  ChevronDown,
  Compass,
  Layers,
  Library,
  ListMusic,
  LogOut,
  Moon,
  Music2,
  Pause,
  PenLine,
  Play,
  PlayCircle,
  SkipBack,
  SkipForward,
  Sliders,
  Sparkles,
  Sun,
  User,
  Volume2,
  VolumeX,
  Wand2,
} from 'lucide-react';
import { FEATURED_LANDING_TRACKS } from '../constants/featuredLandingTracks';
import { formatTime } from '../hooks/useAudioPlayer';
import { api } from '../services/api';
import CadenceLogoBadge from '../components/CadenceLogoBadge';
import HeroSoundSculpture from '../components/HeroSoundSculpture';
import UserAvatar from '../components/UserAvatar';

export default function LandingPage({
  user,
  theme = 'dark',
  onToggleTheme,
  onOpenAuth,
  onNavigateTab,
  onLogout,
  currentTrack,
  isPlaying,
  currentTime,
  duration,
  volume,
  isMuted,
  onPlayTrack,
  onTogglePlay,
  onSeek,
  onPrev,
  onNext,
  onVolumeChange,
  onToggleMute,
  onOpenNowPlaying,
}) {
  const isLight = theme === 'light';
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef(null);

  useEffect(() => {
    const handleOutside = (e) => {
      if (menuRef.current && !menuRef.current.contains(e.target)) {
        setMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  const scrollToSection = (sectionId) => {
    const el = document.getElementById(sectionId);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  const handleFeaturedPlay = (track) => {
    onPlayTrack?.(track, FEATURED_LANDING_TRACKS, { autoAdvance: true });
  };

  const activePlayerTrack = currentTrack || FEATURED_LANDING_TRACKS[0];
  const playerIsActiveFeatured =
    currentTrack && currentTrack.id === activePlayerTrack.id;
  const effectiveDuration = playerIsActiveFeatured
    ? duration || activePlayerTrack.duration || 24
    : activePlayerTrack.duration || 24;
  const effectiveTime = playerIsActiveFeatured ? currentTime : 0;
  const activePlaying = Boolean(playerIsActiveFeatured && isPlaying);
  const playerCoverSrc = api.getCoverUrl(activePlayerTrack);

  return (
    <div className="c-text relative z-10 min-h-screen flex flex-col pb-28">
      {/* Slim Minimal Landing Navigation Bar */}
      <header
        className={`sticky top-0 z-40 border-b backdrop-blur-md transition-colors ${
          isLight
            ? 'border-[#DCE3ED] bg-[#F8FAF9]/96 shadow-[0_2px_16px_rgba(15,23,42,0.04)]'
            : 'border-[#1E293B] bg-[#050914]/94'
        }`}
      >
        <div className="mx-auto flex w-full max-w-[1280px] items-center justify-between gap-4 px-5 py-3.5 sm:px-8">
          {/* Symbol-Only CADENCE Logo (No Text Inside or Beside) */}
          <button
            type="button"
            onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
            className="flex shrink-0 items-center justify-center rounded-full focus:outline-none transition-transform duration-200 hover:scale-105"
            aria-label="Cadence Home"
            title="Cadence"
          >
            <CadenceLogoBadge theme={theme} size="md" shape="circle" />
          </button>

          {/* Center Minimal Navigation Links */}
          <nav
            aria-label="Primary"
            className="hidden md:flex items-center gap-7 lg:gap-9 text-sm font-medium"
          >
            <button
              type="button"
              onClick={() => onNavigateTab('explore')}
              className="c-text-secondary hover:c-text transition-colors"
            >
              Explore
            </button>
            <button
              type="button"
              onClick={() => scrollToSection('features')}
              className="c-text-secondary hover:c-text transition-colors"
            >
              Features
            </button>
            <button
              type="button"
              onClick={() => onNavigateTab('studio')}
              className="c-text-secondary hover:c-text transition-colors"
            >
              Studio
            </button>
            <button
              type="button"
              onClick={() => scrollToSection('pricing')}
              className="c-text-secondary hover:c-text transition-colors"
            >
              Pricing
            </button>
          </nav>

          {/* Right Controls: Theme Toggle -> Sign In (or Profile Menu) -> Start Creating */}
          <div className="flex shrink-0 items-center gap-2.5 sm:gap-3">
            {onToggleTheme && (
              <button
                type="button"
                onClick={(e) => onToggleTheme(e)}
                aria-label={isLight ? 'Switch to dark mode' : 'Switch to light mode'}
                title={isLight ? 'Switch to dark mode' : 'Switch to light mode'}
                className="c-pill flex h-9 w-9 items-center justify-center rounded-full transition-transform hover:scale-105 active:scale-95"
              >
                {isLight ? (
                  <Sun className="h-4 w-4 text-[#D97706]" />
                ) : (
                  <Moon className="h-4 w-4 text-[#9CC98E]" />
                )}
              </button>
            )}

            {user ? (
              <div className="relative" ref={menuRef}>
                <button
                  type="button"
                  onClick={() => setMenuOpen((v) => !v)}
                  className="c-pill inline-flex items-center gap-2 rounded-full py-1 pl-1 pr-2.5 text-xs font-semibold transition hover:border-[var(--cadence-border-accent)]"
                  aria-label="Account menu"
                  aria-expanded={menuOpen}
                >
                  <UserAvatar user={user} size="sm" />
                  <span className="hidden sm:inline max-w-[96px] truncate c-text">
                    {user.username || 'Account'}
                  </span>
                  <ChevronDown className="h-3.5 w-3.5 c-text-muted" />
                </button>

                {menuOpen && (
                  <div className="c-card absolute right-0 mt-2 w-52 rounded-2xl p-1.5 shadow-xl z-50">
                    <button
                      type="button"
                      onClick={() => {
                        setMenuOpen(false);
                        onNavigateTab('profile');
                      }}
                      className="c-text flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-xs font-medium hover:bg-[var(--cadence-hover)]"
                    >
                      <User className="h-3.5 w-3.5 c-text-accent" />
                      Profile & Preferences
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setMenuOpen(false);
                        onNavigateTab('library');
                      }}
                      className="c-text flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-xs font-medium hover:bg-[var(--cadence-hover)]"
                    >
                      <Library className="h-3.5 w-3.5 c-text-accent" />
                      My Library
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setMenuOpen(false);
                        onNavigateTab('dna');
                      }}
                      className="c-text flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-xs font-medium hover:bg-[var(--cadence-hover)]"
                    >
                      <Activity className="h-3.5 w-3.5 c-text-accent" />
                      Music DNA
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setMenuOpen(false);
                        onNavigateTab('studio');
                      }}
                      className="c-text flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-xs font-medium hover:bg-[var(--cadence-hover)]"
                    >
                      <Sliders className="h-3.5 w-3.5 c-text-accent" />
                      Studio Mode
                    </button>
                    <div className="c-divider my-1 border-t" />
                    <button
                      type="button"
                      onClick={() => {
                        setMenuOpen(false);
                        onLogout?.();
                      }}
                      className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-xs font-medium text-[#B91C1C] dark:text-rose-300 hover:bg-rose-500/10"
                    >
                      <LogOut className="h-3.5 w-3.5" />
                      Sign Out
                    </button>
                  </div>
                )}
              </div>
            ) : (
              <button
                type="button"
                onClick={() => onOpenAuth?.('home')}
                className="c-pill inline-flex items-center gap-1.5 rounded-full px-3.5 py-2 text-xs sm:text-sm font-medium transition hover:border-[var(--cadence-border-accent)] whitespace-nowrap"
              >
                <User className="h-3.5 w-3.5 c-text-accent" />
                Sign In
              </button>
            )}

            <button
              type="button"
              onClick={() => onNavigateTab('create')}
              className="keep-light-text inline-flex items-center justify-center rounded-full bg-[#1F4A31] dark:bg-[#2F6846] px-4 sm:px-5 py-2 text-xs sm:text-sm font-semibold text-white shadow-[0_6px_20px_rgba(31,74,49,0.28)] hover:brightness-110 active:scale-[0.98] transition whitespace-nowrap"
            >
              Start Creating
            </button>
          </div>
        </div>

        {/* Clean Responsive Sub-Nav Strip on Mobile */}
        <div className="c-divider flex md:hidden items-center justify-center gap-6 border-t px-4 py-2 text-xs font-medium">
          <button
            type="button"
            onClick={() => onNavigateTab('explore')}
            className="c-text-secondary hover:c-text"
          >
            Explore
          </button>
          <button
            type="button"
            onClick={() => scrollToSection('features')}
            className="c-text-secondary hover:c-text"
          >
            Features
          </button>
          <button
            type="button"
            onClick={() => onNavigateTab('studio')}
            className="c-text-secondary hover:c-text"
          >
            Studio
          </button>
          <button
            type="button"
            onClick={() => scrollToSection('pricing')}
            className="c-text-secondary hover:c-text"
          >
            Pricing
          </button>
        </div>
      </header>

      {/* Main Content */}
      <main className="mx-auto w-full max-w-[1200px] flex-1 px-5 sm:px-8 space-y-12 sm:space-y-16 pt-8 sm:pt-12">
        {/* 2-Column Hero Section */}
        <section className="grid grid-cols-1 items-center gap-8 lg:grid-cols-12 lg:gap-10">
          {/* Left Hero Copy */}
          <motion.div
            initial={{ opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.45 }}
            className="lg:col-span-6 space-y-6 text-left"
          >
            <div className="c-chip inline-flex items-center rounded-full px-3.5 py-1 text-[11px] font-semibold uppercase tracking-[0.2em]">
              CADENCE | AI INSTRUMENTAL MUSIC
            </div>

            <h1 className="c-text font-serif text-4xl font-bold tracking-tight sm:text-5xl lg:text-[3.55rem] lg:leading-[1.05]">
              YOUR IMAGINATION.
              <br />
              YOUR MUSIC.
            </h1>

            <p className="c-text-secondary max-w-md text-base sm:text-lg leading-relaxed">
              Transform your ideas and emotions into beautiful instrumental music with AI.
            </p>

            <div className="flex flex-wrap items-center gap-3.5 pt-1">
              <button
                type="button"
                onClick={() => onNavigateTab('create')}
                className="keep-light-text inline-flex items-center gap-2 rounded-full bg-[#1F4A31] dark:bg-[#2F6846] px-6 py-3 text-sm font-semibold text-white shadow-[0_8px_24px_rgba(31,74,49,0.28)] hover:brightness-110 active:scale-[0.98] transition"
              >
                <Wand2 className="h-4 w-4" />
                Generate Music
              </button>

              <button
                type="button"
                onClick={() => onNavigateTab('studio')}
                className="c-card c-text inline-flex items-center gap-2 rounded-full px-6 py-3 text-sm font-semibold hover:border-[var(--cadence-border-accent)] active:scale-[0.98] transition"
              >
                <PlayCircle className="h-4 w-4 c-text-accent" />
                Explore Studio
              </button>
            </div>
          </motion.div>

          {/* Right Hero 3D Visual */}
          <motion.div
            initial={{ opacity: 0, scale: 0.97 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ duration: 0.55, delay: 0.08 }}
            className="lg:col-span-6 flex items-center justify-center"
          >
            <HeroSoundSculpture theme={theme} isPlaying={isPlaying} />
          </motion.div>
        </section>

        {/* Featured Music Section — Strictly 3 Horizontal Cards */}
        <motion.section
          initial={{ opacity: 0, y: 16 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true, amount: 0.2 }}
          transition={{ duration: 0.45 }}
          className="c-card rounded-[2rem] p-5 sm:p-7 space-y-5"
        >
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <Activity className="h-4 w-4 c-text-accent" />
              <h2 className="c-text text-xs font-bold uppercase tracking-[0.2em]">
                Featured Music
              </h2>
            </div>
            <button
              type="button"
              onClick={() => onNavigateTab('explore')}
              className="c-text-accent inline-flex items-center gap-1 text-xs font-semibold hover:underline"
            >
              View All
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="grid grid-cols-1 gap-5 md:grid-cols-3">
            {FEATURED_LANDING_TRACKS.map((track) => {
              const isCardCurrent = currentTrack?.id === track.id;
              const isCardPlaying = isCardCurrent && isPlaying;

              return (
                <div
                  key={track.id}
                  onClick={() => handleFeaturedPlay(track)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      handleFeaturedPlay(track);
                    }
                  }}
                  className={`c-surface-soft group cursor-pointer overflow-hidden rounded-2xl transition-all duration-300 hover:-translate-y-1 hover:shadow-lg ${
                    isCardCurrent
                      ? 'ring-2 ring-[#2B4C38]/40 dark:ring-[#9CC98E]/50'
                      : ''
                  }`}
                >
                  {/* Cover Artwork + Clean Centered Serif Title */}
                  <div className="relative h-44 sm:h-48 overflow-hidden">
                    <img
                      src={track.cover_url}
                      alt={track.title}
                      className="h-full w-full object-cover transition-transform duration-700 group-hover:scale-105"
                    />
                    <div
                      className={`pointer-events-none absolute inset-0 ${
                        isLight
                          ? 'bg-gradient-to-b from-[#F8FAF8]/92 via-[#F8FAF8]/58 to-transparent'
                          : 'bg-gradient-to-b from-[#050914]/88 via-[#050914]/52 to-transparent'
                      }`}
                    />
                    <div className="absolute inset-x-4 top-6 text-center pointer-events-none">
                      <h3 className="c-text font-serif text-xl sm:text-2xl font-bold tracking-tight drop-shadow-sm">
                        {track.titleTop}
                      </h3>
                      <p className="c-text-secondary text-sm font-medium mt-0.5">
                        {track.titleSub}
                      </p>
                    </div>
                  </div>

                  {/* Minimal Footer: Play Button + Waveform Preview + BPM */}
                  <div className="c-card c-divider flex items-center gap-3 border-t px-3.5 py-2.5">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleFeaturedPlay(track);
                      }}
                      aria-label={isCardPlaying ? `Pause ${track.title}` : `Play ${track.title}`}
                      className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full border transition ${
                        isCardPlaying
                          ? 'bg-[#1F4A31] dark:bg-[#9CC98E] text-white dark:text-[#050914] border-transparent'
                          : 'c-pill hover:border-[var(--cadence-border-accent)]'
                      }`}
                    >
                      {isCardPlaying ? (
                        <Pause className="h-3.5 w-3.5" />
                      ) : (
                        <Play className="h-3.5 w-3.5 translate-x-[0.5px]" />
                      )}
                    </button>

                    {/* Waveform Preview Bars */}
                    <div
                      className="flex flex-1 items-center justify-between gap-[2px] h-7"
                      aria-hidden="true"
                    >
                      {track.waveformBars.map((amp, bIdx) => (
                        <span
                          key={bIdx}
                          className={`w-[2.5px] rounded-full transition-all duration-300 ${
                            isCardPlaying
                              ? 'bg-[#1F4A31] dark:bg-[#9CC98E] animate-pulse'
                              : isLight
                              ? 'bg-[#2B4C38]/55'
                              : 'bg-[#94A3B8]/70'
                          }`}
                          style={{
                            height: `${Math.round(amp * 24)}px`,
                            animationDelay: `${(bIdx % 6) * 110}ms`,
                          }}
                        />
                      ))}
                    </div>

                    <span className="c-text-muted shrink-0 font-mono text-[11px] font-medium">
                      {track.tempo} BPM
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </motion.section>

        {/* How It Works — Minimal 3 Steps */}
        <motion.section
          id="how-it-works"
          initial={{ opacity: 0, y: 16 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true, amount: 0.2 }}
          transition={{ duration: 0.45 }}
          className="c-card rounded-[1.75rem] p-6 sm:p-8"
        >
          <div className="flex items-center gap-2">
            <Sparkles className="h-4 w-4 c-text-accent" />
            <h2 className="c-text text-xs font-bold uppercase tracking-[0.2em]">
              How It Works
            </h2>
          </div>

          <div className="mt-6 grid grid-cols-1 gap-6 md:grid-cols-3">
            {[
              {
                step: '1',
                title: 'Describe Your Idea',
                desc: 'Share your mood, scene or musical idea.',
                icon: PenLine,
              },
              {
                step: '2',
                title: 'AI Creates Music',
                desc: 'Our AI generates unique instrumental music.',
                icon: Sparkles,
              },
              {
                step: '3',
                title: 'Edit & Make It Yours',
                desc: 'Refine in Studio and bring your vision to life.',
                icon: Music2,
              },
            ].map(({ step, title, desc, icon: Icon }) => (
              <div key={step} className="flex items-start gap-3.5">
                <div className="relative shrink-0">
                  <div className="c-chip flex h-11 w-11 items-center justify-center rounded-full">
                    <Icon className="h-4 w-4" />
                  </div>
                  <span className="keep-light-text absolute -right-1 -top-1 flex h-5 w-5 items-center justify-center rounded-full bg-[#1F4A31] dark:bg-[#2F6846] text-[10px] font-bold text-white shadow-sm">
                    {step}
                  </span>
                </div>
                <div>
                  <h3 className="c-text font-display text-sm font-bold">{title}</h3>
                  <p className="c-text-muted mt-1 text-xs leading-relaxed">{desc}</p>
                </div>
              </div>
            ))}
          </div>
        </motion.section>

        {/* Built for Creators — Compact Feature Showcase */}
        <motion.section
          id="features"
          initial={{ opacity: 0, y: 16 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true, amount: 0.2 }}
          transition={{ duration: 0.45 }}
          className="c-card rounded-[1.75rem] p-6 sm:p-8"
        >
          <div className="flex items-center gap-2">
            <Sparkles className="h-4 w-4 c-text-accent" />
            <h2 className="c-text text-xs font-bold uppercase tracking-[0.2em]">
              Built for Creators
            </h2>
          </div>

          <div className="mt-5 grid grid-cols-1 gap-4 md:grid-cols-3">
            {[
              {
                title: 'AI Music Generation',
                desc: 'Create original instrumental music from any idea.',
                icon: Activity,
                target: 'create',
              },
              {
                title: 'Studio Editing',
                desc: 'Edit, trim and perfect your music with ease.',
                icon: Sliders,
                target: 'studio',
              },
              {
                title: 'AI Stem Separation',
                desc: 'Separate instruments and shape every detail.',
                icon: Layers,
                target: 'studio',
              },
            ].map(({ title, desc, icon: Icon, target }) => (
              <button
                key={title}
                type="button"
                onClick={() => onNavigateTab(target)}
                className="c-surface-soft flex items-start gap-3.5 rounded-2xl p-4 text-left transition hover:border-[var(--cadence-border-accent)] hover:-translate-y-0.5"
              >
                <div className="c-chip flex h-10 w-10 shrink-0 items-center justify-center rounded-xl">
                  <Icon className="h-4 w-4" />
                </div>
                <div>
                  <h3 className="c-text font-display text-sm font-bold">{title}</h3>
                  <p className="c-text-muted mt-1 text-xs leading-relaxed">{desc}</p>
                </div>
              </button>
            ))}
          </div>
        </motion.section>

        {/* Minimal Pricing Strip */}
        <motion.section
          id="pricing"
          initial={{ opacity: 0, y: 14 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true, amount: 0.2 }}
          transition={{ duration: 0.4 }}
          className="c-card flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 rounded-[1.75rem] px-6 py-5"
        >
          <div>
            <span className="c-text-accent text-[11px] font-bold uppercase tracking-[0.2em]">
              Pricing
            </span>
            <h2 className="c-text mt-0.5 font-display text-base font-bold">
              Creator Access — Free During Studio Preview
            </h2>
            <p className="c-text-muted text-xs mt-0.5">
              Unlimited instrumental generation, Studio timeline editing, and AI stem separation included.
            </p>
          </div>
          <div className="flex items-center gap-3 shrink-0">
            <span className="c-chip rounded-full px-3.5 py-1.5 text-xs font-semibold">
              $0 · Full Access
            </span>
            <button
              type="button"
              onClick={() => onNavigateTab('create')}
              className="c-text-accent inline-flex items-center gap-1 text-xs font-semibold hover:underline"
            >
              Try Studio
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </motion.section>

        {/* Final CTA Banner */}
        <motion.section
          initial={{ opacity: 0, y: 16 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true, amount: 0.2 }}
          transition={{ duration: 0.45 }}
          className={`relative overflow-hidden rounded-[2rem] border px-6 py-12 sm:py-14 text-center ${
            isLight
              ? 'border-[#C8DAC9] bg-gradient-to-br from-[#EDF5EC] via-[#E2EFE2] to-[#D4E7D5]'
              : 'border-[#1E3A2A] bg-gradient-to-br from-[#0B1D14] via-[#10291D] to-[#0A1811]'
          }`}
        >
          {/* Flowing Silk Waves */}
          <svg
            className="pointer-events-none absolute inset-0 h-full w-full opacity-55"
            viewBox="0 0 1000 280"
            preserveAspectRatio="none"
            aria-hidden="true"
          >
            <path
              d="M -40 180 C 200 90, 420 260, 680 150 C 840 80, 940 130, 1040 90"
              fill="none"
              stroke={isLight ? 'rgba(255,255,255,0.72)' : 'rgba(156,201,142,0.22)'}
              strokeWidth="2"
            />
            <path
              d="M -40 220 C 220 130, 460 280, 720 175 C 880 110, 960 165, 1040 135"
              fill="none"
              stroke={isLight ? 'rgba(43,76,56,0.12)' : 'rgba(52,211,153,0.14)'}
              strokeWidth="1.5"
            />
          </svg>

          <div className="relative z-10 mx-auto max-w-xl space-y-4">
            <h2 className="c-text font-serif text-3xl sm:text-4xl font-bold tracking-tight">
              Create Something{' '}
              <span className="italic font-medium c-text-accent">Extraordinary.</span>
            </h2>
            <p className="c-text-secondary text-sm">
              Your sound. Your story. Your music.
            </p>
            <div className="pt-2">
              <button
                type="button"
                onClick={() => onNavigateTab('create')}
                className="keep-light-text inline-flex items-center gap-2 rounded-full bg-[#1F4A31] dark:bg-[#2F6846] px-6 py-3 text-sm font-semibold text-white shadow-[0_8px_24px_rgba(31,74,49,0.3)] hover:brightness-110 active:scale-[0.98] transition"
              >
                <Sparkles className="h-4 w-4" />
                Start Creating for Free
              </button>
            </div>
          </div>
        </motion.section>
      </main>

      {/* Minimal Fixed Bottom Music Player */}
      <div
        role="region"
        aria-label="Music Player"
        className={`fixed bottom-0 inset-x-0 z-40 border-t backdrop-blur-xl transition-colors ${
          isLight
            ? 'border-[#DCE3ED] bg-[#FFFFFF]/97 shadow-[0_-8px_32px_rgba(15,23,42,0.07)]'
            : 'border-[#1E293B] bg-[#0B1220]/96 shadow-[0_-10px_36px_rgba(0,0,0,0.55)]'
        }`}
      >
        <div className="mx-auto flex w-full max-w-[1280px] flex-col gap-2 px-4 py-2.5 sm:px-8 md:flex-row md:items-center md:justify-between">
          {/* Left: Album Art & Track Name */}
          <div className="flex items-center gap-3 min-w-0 md:w-[28%]">
            <button
              type="button"
              onClick={() => {
                if (user && currentTrack && !String(currentTrack.id).startsWith('featured-')) {
                  onOpenNowPlaying?.();
                } else {
                  handleFeaturedPlay(activePlayerTrack);
                }
              }}
              className="h-11 w-11 shrink-0 overflow-hidden rounded-xl border border-[var(--cadence-border)]"
              title={activePlayerTrack.title}
            >
              <img
                src={playerCoverSrc || '/landing/featured-cinematic.webp'}
                alt={activePlayerTrack.title}
                className="h-full w-full object-cover"
              />
            </button>
            <div className="min-w-0">
              <p className="c-text truncate text-sm font-semibold">
                {activePlayerTrack.title}
              </p>
              <p className="c-text-muted truncate text-xs">
                {activePlayerTrack.artist || `${activePlayerTrack.mood} • ${activePlayerTrack.genre}`}
              </p>
            </div>
          </div>

          {/* Center: Controls + Progress Bar */}
          <div className="flex flex-1 flex-col items-center gap-1 md:max-w-lg">
            <div className="flex items-center gap-4">
              <button
                type="button"
                onClick={() => {
                  if (playerIsActiveFeatured) onPrev?.();
                  else handleFeaturedPlay(FEATURED_LANDING_TRACKS[2]);
                }}
                className="c-icon-btn rounded-full p-1"
                aria-label="Previous track"
              >
                <SkipBack className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => {
                  if (playerIsActiveFeatured) onTogglePlay?.();
                  else handleFeaturedPlay(activePlayerTrack);
                }}
                className="keep-light-text flex h-9 w-9 items-center justify-center rounded-full bg-[#1F4A31] dark:bg-[#9CC98E] text-white dark:text-[#050914] shadow-sm hover:scale-105 transition"
                aria-label={activePlaying ? 'Pause' : 'Play'}
              >
                {activePlaying ? (
                  <Pause className="h-4 w-4" />
                ) : (
                  <Play className="h-4 w-4 translate-x-[0.5px]" />
                )}
              </button>
              <button
                type="button"
                onClick={() => {
                  if (playerIsActiveFeatured) onNext?.();
                  else handleFeaturedPlay(FEATURED_LANDING_TRACKS[1]);
                }}
                className="c-icon-btn rounded-full p-1"
                aria-label="Next track"
              >
                <SkipForward className="h-4 w-4" />
              </button>
            </div>

            <div className="c-text-muted flex w-full items-center gap-2.5 text-[11px] tabular-nums">
              <span className="w-9 text-right">{formatTime(effectiveTime)}</span>
              <input
                type="range"
                min={0}
                max={effectiveDuration || 24}
                step={0.1}
                value={Math.min(effectiveTime, effectiveDuration || 24)}
                onChange={(e) => {
                  if (!playerIsActiveFeatured) {
                    handleFeaturedPlay(activePlayerTrack);
                  } else {
                    onSeek?.(Number(e.target.value));
                  }
                }}
                className="ns-range flex-1"
                aria-label="Playback progress"
              />
              <span className="w-9">{formatTime(effectiveDuration)}</span>
            </div>
          </div>

          {/* Right: Queue & Volume Control */}
          <div className="hidden md:flex items-center justify-end gap-2.5 md:w-[28%]">
            <button
              type="button"
              onClick={() => onNavigateTab('explore')}
              className="c-icon-btn rounded-full p-1.5"
              title="Browse Tracks"
              aria-label="Browse Tracks"
            >
              <ListMusic className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={onToggleMute}
              className="c-icon-btn rounded-full p-1.5"
              aria-label={isMuted ? 'Unmute' : 'Mute'}
            >
              {isMuted || volume === 0 ? (
                <VolumeX className="h-4 w-4" />
              ) : (
                <Volume2 className="h-4 w-4" />
              )}
            </button>
            <input
              type="range"
              min={0}
              max={1}
              step={0.02}
              value={isMuted ? 0 : volume}
              onChange={(e) => onVolumeChange?.(Number(e.target.value))}
              className="ns-range w-24"
              aria-label="Volume"
            />
          </div>
        </div>
      </div>
    </div>
  );
}
