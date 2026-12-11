import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Captions,
  CheckCircle2,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  PlayCircle,
  RotateCcw,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';

export const STUDIO_TUTORIAL_CHAPTERS = [
  {
    id: 'open-studio',
    step: 1,
    title: 'Open Studio',
    desc: 'Understand the timeline, Library, playback controls, and inspector.',
    startSec: 0,
    endSec: 4,
    timeLabel: '0:00',
  },
  {
    id: 'add-clips',
    step: 2,
    title: 'Add Music Clips',
    desc: 'Import songs from the Library onto the multitrack timeline.',
    startSec: 4,
    endSec: 12.5,
    timeLabel: '0:04',
  },
  {
    id: 'ai-stems',
    step: 3,
    title: 'AI Stem Separation',
    desc: 'Split music into Drums, Bass, Guitar, Piano, and Vocals.',
    startSec: 34,
    endSec: 45.73,
    timeLabel: '0:34',
  },
  {
    id: 'undo-redo-merge',
    step: 4,
    title: 'Undo, Redo & Merge',
    desc: 'Restore previous states with Undo/Redo and combine tracks with Merge.',
    startSec: 12.5,
    endSec: 19.5,
    timeLabel: '0:13',
  },
  {
    id: 'select-edit',
    step: 5,
    title: 'Select & Edit',
    desc: 'Select a waveform region, preview it, keep it, or delete it.',
    startSec: 19.5,
    endSec: 28,
    timeLabel: '0:20',
  },
  {
    id: 'remove-clips',
    step: 6,
    title: 'Remove Unwanted Clips',
    desc: 'Delete unnecessary audio clips or individual instrument tracks.',
    startSec: 28,
    endSec: 34,
    timeLabel: '0:28',
  },
];

const CAPTION_CUES = [
  {
    start: 0,
    end: 4,
    text: '1. Open Studio — Explore the timeline, Library rail, transport bar, and properties panel.',
  },
  {
    start: 4,
    end: 12.5,
    text: '2. Add Music Clips — Import songs from your Library onto the multitrack timeline.',
  },
  {
    start: 12.5,
    end: 19.5,
    text: '4. Undo, Redo & Merge — Combine selected tracks cleanly and undo or redo any edit.',
  },
  {
    start: 19.5,
    end: 28,
    text: '5. Select & Edit — Enable Range Selection to preview, delete, or keep only a region.',
  },
  {
    start: 28,
    end: 34,
    text: '6. Remove Unwanted Clips — Remove unneeded clips or individual instrument stems.',
  },
  {
    start: 34,
    end: 46,
    text: '3. AI Stem Separation — Separate Drums, Bass, Guitar, Piano & Vocals, then save or export.',
  },
];

const SPEED_OPTIONS = [0.75, 1, 1.25, 1.5, 2];

function formatSec(sec) {
  if (!Number.isFinite(sec) || sec < 0) return '0:00';
  const mins = Math.floor(sec / 60);
  const secs = Math.floor(sec % 60);
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

export default function StudioTutorialModal({ open, onClose, onCompleted }) {
  const containerRef = useRef(null);
  const videoRef = useRef(null);

  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(45.73);
  const [volume, setVolume] = useState(0.85);
  const [muted, setMuted] = useState(false);
  const [playbackRate, setPlaybackRate] = useState(1);
  const [captionsEnabled, setCaptionsEnabled] = useState(true);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [hasEnded, setHasEnded] = useState(false);

  // Sync Escape key & fullscreen change cleanly
  useEffect(() => {
    if (!open) return undefined;
    const onKeyDown = (e) => {
      if (e.key === 'Escape' && !document.fullscreenElement) {
        onClose?.();
      }
    };
    const onFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    window.addEventListener('keydown', onKeyDown);
    document.addEventListener('fullscreenchange', onFsChange);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('fullscreenchange', onFsChange);
    };
  }, [open, onClose]);

  // Reset playback cleanly when modal closes (without autoplaying on open)
  useEffect(() => {
    const vid = videoRef.current;
    if (!open && vid) {
      vid.pause();
      setIsPlaying(false);
    }
  }, [open]);

  // Keep native textTrack aligned with captionsEnabled toggle
  useEffect(() => {
    const vid = videoRef.current;
    if (!vid || !vid.textTracks || vid.textTracks.length === 0) return;
    vid.textTracks[0].mode = 'hidden'; // rendered via custom high-contrast subtitle pill
  }, [open, captionsEnabled]);

  const activeChapter = useMemo(() => {
    return (
      STUDIO_TUTORIAL_CHAPTERS.find(
        (ch) => currentTime >= ch.startSec && currentTime < ch.endSec
      ) || STUDIO_TUTORIAL_CHAPTERS[0]
    );
  }, [currentTime]);

  const activeCaption = useMemo(() => {
    if (!captionsEnabled) return '';
    const cue = CAPTION_CUES.find(
      (c) => currentTime >= c.start && currentTime < c.end
    );
    return cue?.text || '';
  }, [captionsEnabled, currentTime]);

  const togglePlay = useCallback(() => {
    const vid = videoRef.current;
    if (!vid) return;
    if (vid.paused || vid.ended) {
      if (vid.ended) {
        vid.currentTime = 0;
        setHasEnded(false);
      }
      vid.playbackRate = playbackRate;
      vid.volume = volume;
      vid.muted = muted;
      vid.play().catch(() => {});
    } else {
      vid.pause();
    }
  }, [playbackRate, volume, muted]);

  const handleReplay = useCallback(() => {
    const vid = videoRef.current;
    if (!vid) return;
    vid.currentTime = 0;
    setCurrentTime(0);
    setHasEnded(false);
    vid.playbackRate = playbackRate;
    vid.play().catch(() => {});
  }, [playbackRate]);

  const handleSeek = useCallback((sec) => {
    const vid = videoRef.current;
    if (!vid || !Number.isFinite(sec)) return;
    const clamped = Math.max(0, Math.min(sec, vid.duration || 45.73));
    vid.currentTime = clamped;
    setCurrentTime(clamped);
    setHasEnded(false);
  }, []);

  const handleJumpChapter = useCallback((ch) => {
    const vid = videoRef.current;
    if (!vid) return;
    vid.currentTime = ch.startSec;
    setCurrentTime(ch.startSec);
    setHasEnded(false);
    vid.playbackRate = playbackRate;
    vid.play().catch(() => {});
  }, [playbackRate]);

  const handleVolumeChange = useCallback((val) => {
    const clamped = Math.max(0, Math.min(1, Number(val)));
    setVolume(clamped);
    setMuted(clamped === 0);
    if (videoRef.current) {
      videoRef.current.volume = clamped;
      videoRef.current.muted = clamped === 0;
    }
  }, []);

  const toggleMute = useCallback(() => {
    const next = !muted;
    setMuted(next);
    if (videoRef.current) {
      videoRef.current.muted = next;
    }
  }, [muted]);

  const cycleSpeed = useCallback(() => {
    const idx = SPEED_OPTIONS.indexOf(playbackRate);
    const nextSpeed = SPEED_OPTIONS[(idx + 1) % SPEED_OPTIONS.length];
    setPlaybackRate(nextSpeed);
    if (videoRef.current) {
      videoRef.current.playbackRate = nextSpeed;
    }
  }, [playbackRate]);

  const toggleFullscreen = useCallback(async () => {
    const el = containerRef.current;
    if (!el) return;
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
      } else {
        await el.requestFullscreen();
      }
    } catch {
      // ignore fullscreen denial
    }
  }, []);

  if (!open) return null;

  return (
    <AnimatePresence>
      <div
        className="daw-dark-scope fixed inset-0 z-[70] flex items-center justify-center p-3 sm:p-6 overflow-y-auto"
        role="dialog"
        aria-modal="true"
        aria-label="CADENCE Studio Video Tutorial"
      >
        {/* Dark Glass Backdrop */}
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={onClose}
          className="fixed inset-0 bg-[#050811]/85 backdrop-blur-md"
        />

        <motion.div
          initial={{ opacity: 0, scale: 0.96, y: 12 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.96, y: 12 }}
          transition={{ duration: 0.22 }}
          className="relative z-10 w-full max-w-5xl rounded-2xl border border-[#262D40] bg-[#0E121B]/95 backdrop-blur-xl shadow-[0_28px_80px_rgba(0,0,0,0.85)] overflow-hidden text-[#F3F4F6] my-auto"
        >
          {/* Modal Header */}
          <div className="flex items-center justify-between gap-3 border-b border-[#1E2434] bg-[#121622]/90 px-4 sm:px-6 py-3.5">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[#34D399]/15 border border-[#34D399]/35">
                <PlayCircle className="h-4 w-4 text-[#34D399]" />
              </div>
              <div className="min-w-0">
                <h2 className="truncate font-display text-sm sm:text-base font-bold text-white">
                  CADENCE Studio Tutorial
                </h2>
                <p className="truncate text-[11px] text-[#9CA3AF]">
                  Step-by-step walkthrough • Click any chapter below to jump directly
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={onClose}
              className="rounded-full border border-[#262D40] bg-[#171C2A] p-2 text-[#9CA3AF] hover:text-white hover:border-[#34D399]/50 transition"
              aria-label="Close Studio Tutorial"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          {/* Main Grid: Video Player + Interactive Chapters */}
          <div className="grid grid-cols-1 lg:grid-cols-12">
            {/* Left Video Stage + Controls */}
            <div
              ref={containerRef}
              className="lg:col-span-8 flex flex-col bg-[#080A0F] border-b lg:border-b-0 lg:border-r border-[#1E2434]"
            >
              <div className="relative aspect-video w-full bg-black flex items-center justify-center overflow-hidden">
                <video
                  ref={videoRef}
                  src="/studio-tutorial.mp4"
                  preload="metadata"
                  playsInline
                  autoPlay={false}
                  onClick={togglePlay}
                  onLoadedMetadata={(e) => {
                    const dur = e.currentTarget.duration;
                    if (Number.isFinite(dur) && dur > 0) setDuration(dur);
                  }}
                  onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
                  onPlay={() => {
                    setIsPlaying(true);
                    setHasEnded(false);
                  }}
                  onPause={() => setIsPlaying(false)}
                  onEnded={() => {
                    setIsPlaying(false);
                    setHasEnded(true);
                    onCompleted?.();
                  }}
                  className="h-full w-full cursor-pointer object-contain"
                >
                  <track
                    kind="captions"
                    src="/studio-tutorial.vtt"
                    srcLang="en"
                    label="English"
                    default
                  />
                </video>

                {/* Centered Play / Replay Overlay when paused */}
                {!isPlaying && (
                  <button
                    type="button"
                    onClick={hasEnded ? handleReplay : togglePlay}
                    className="group absolute inset-0 flex flex-col items-center justify-center gap-2 bg-black/35 backdrop-blur-[1px] transition hover:bg-black/25"
                    aria-label={hasEnded ? 'Replay Tutorial' : 'Play Tutorial'}
                  >
                    <span className="flex h-16 w-16 items-center justify-center rounded-full bg-[#34D399] text-[#050914] shadow-[0_0_28px_rgba(52,211,153,0.55)] transition group-hover:scale-105">
                      {hasEnded ? (
                        <RotateCcw className="h-7 w-7" />
                      ) : (
                        <Play className="h-7 w-7 translate-x-[2px]" />
                      )}
                    </span>
                    <span className="rounded-full border border-white/15 bg-[#0B0D12]/85 px-3 py-1 text-xs font-semibold text-white">
                      {hasEnded ? 'Replay Tutorial' : `Play • ${activeChapter.title}`}
                    </span>
                  </button>
                )}

                {/* High-Contrast Synchronized Subtitles Pill */}
                {captionsEnabled && activeCaption && (
                  <div className="pointer-events-none absolute inset-x-4 bottom-3 flex justify-center">
                    <div className="max-w-xl rounded-xl border border-white/15 bg-[#050914]/88 px-3.5 py-1.5 text-center text-xs sm:text-sm font-medium text-white shadow-lg backdrop-blur-md">
                      {activeCaption}
                    </div>
                  </div>
                )}
              </div>

              {/* Video Player Transport Controls */}
              <div className="space-y-2.5 bg-[#0E121B] px-4 py-3 border-t border-[#1E2434]">
                {/* Progress Bar with Clickable Chapter Ticks */}
                <div className="relative flex items-center gap-3">
                  <span className="w-9 text-right font-mono text-[11px] text-[#9CA3AF] tabular-nums">
                    {formatSec(currentTime)}
                  </span>
                  <div className="relative flex-1 flex items-center">
                    <input
                      type="range"
                      min={0}
                      max={duration || 45.73}
                      step={0.1}
                      value={Math.min(currentTime, duration || 45.73)}
                      onChange={(e) => handleSeek(Number(e.target.value))}
                      aria-label="Tutorial video progress"
                      className="w-full h-1.5 accent-[#34D399] bg-[#23293A] rounded-full cursor-pointer"
                    />
                  </div>
                  <span className="w-9 font-mono text-[11px] text-[#9CA3AF] tabular-nums">
                    {formatSec(duration)}
                  </span>
                </div>

                {/* Buttons Row */}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={togglePlay}
                      className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-[#34D399] text-[#050914] hover:brightness-110 transition"
                      aria-label={isPlaying ? 'Pause' : 'Play'}
                      title={isPlaying ? 'Pause' : 'Play'}
                    >
                      {isPlaying ? (
                        <Pause className="h-4 w-4" />
                      ) : (
                        <Play className="h-4 w-4 translate-x-[1px]" />
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={handleReplay}
                      className="inline-flex items-center gap-1 rounded-lg border border-[#262D40] bg-[#171C2A] px-2.5 py-1.5 text-xs font-medium text-[#D1D5DB] hover:text-white transition"
                      title="Replay from beginning"
                    >
                      <RotateCcw className="h-3.5 w-3.5 text-[#34D399]" />
                      <span className="hidden sm:inline">Replay</span>
                    </button>

                    <div className="flex items-center gap-1.5 pl-1">
                      <button
                        type="button"
                        onClick={toggleMute}
                        className="p-1.5 rounded-lg text-[#9CA3AF] hover:text-white transition"
                        aria-label={muted ? 'Unmute' : 'Mute'}
                      >
                        {muted || volume === 0 ? (
                          <VolumeX className="h-4 w-4" />
                        ) : (
                          <Volume2 className="h-4 w-4" />
                        )}
                      </button>
                      <input
                        type="range"
                        min={0}
                        max={1}
                        step={0.05}
                        value={muted ? 0 : volume}
                        onChange={(e) => handleVolumeChange(e.target.value)}
                        aria-label="Tutorial video volume"
                        className="w-16 sm:w-20 h-1 accent-[#34D399] bg-[#23293A] rounded-full cursor-pointer"
                      />
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={cycleSpeed}
                      className="rounded-lg border border-[#262D40] bg-[#171C2A] px-2.5 py-1 text-xs font-mono font-semibold text-[#D1D5DB] hover:text-white transition"
                      title="Playback Speed"
                    >
                      {playbackRate}x
                    </button>

                    <button
                      type="button"
                      onClick={() => setCaptionsEnabled((v) => !v)}
                      className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-semibold transition ${
                        captionsEnabled
                          ? 'border-[#34D399]/50 bg-[#34D399]/15 text-[#6EE7B7]'
                          : 'border-[#262D40] bg-[#171C2A] text-[#9CA3AF] hover:text-white'
                      }`}
                      title="Toggle Subtitles / Captions"
                    >
                      <Captions className="h-3.5 w-3.5" />
                      CC
                    </button>

                    <button
                      type="button"
                      onClick={toggleFullscreen}
                      className="rounded-lg border border-[#262D40] bg-[#171C2A] p-1.5 text-[#D1D5DB] hover:text-white transition"
                      aria-label={isFullscreen ? 'Exit Fullscreen' : 'Enter Fullscreen'}
                      title={isFullscreen ? 'Exit Fullscreen' : 'Fullscreen'}
                    >
                      {isFullscreen ? (
                        <Minimize2 className="h-3.5 w-3.5" />
                      ) : (
                        <Maximize2 className="h-3.5 w-3.5" />
                      )}
                    </button>
                  </div>
                </div>
              </div>
            </div>

            {/* Right Clickable Chapters List (6 Sequential Steps) */}
            <aside className="lg:col-span-4 flex flex-col bg-[#10141F]/90 p-4 max-h-[420px] lg:max-h-[540px] overflow-y-auto">
              <div className="flex items-center justify-between pb-3 border-b border-[#1E2434]">
                <span className="text-[11px] font-bold uppercase tracking-wider text-[#34D399]">
                  Tutorial Chapters
                </span>
                <span className="text-[11px] font-mono text-[#9CA3AF]">
                  6 steps
                </span>
              </div>

              <div className="mt-3 space-y-2">
                {STUDIO_TUTORIAL_CHAPTERS.map((ch) => {
                  const isCurrent = activeChapter.id === ch.id;
                  const isPassed = currentTime >= ch.endSec;

                  return (
                    <button
                      key={ch.id}
                      type="button"
                      onClick={() => handleJumpChapter(ch)}
                      className={`w-full rounded-xl border p-3 text-left transition ${
                        isCurrent
                          ? 'border-[#34D399]/60 bg-[#34D399]/12 shadow-[0_4px_16px_rgba(52,211,153,0.12)]'
                          : 'border-[#1E2434] bg-[#151A28]/70 hover:border-[#34D399]/35 hover:bg-[#192032]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <span
                            className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[10px] font-bold ${
                              isCurrent
                                ? 'bg-[#34D399] text-[#050914]'
                                : isPassed
                                ? 'bg-[#22D3EE]/20 text-[#22D3EE]'
                                : 'bg-[#1F2638] text-[#9CA3AF]'
                            }`}
                          >
                            {isPassed ? <CheckCircle2 className="h-3 w-3" /> : ch.step}
                          </span>
                          <span className="truncate text-xs font-bold text-white">
                            {ch.title}
                          </span>
                        </div>
                        <span className="shrink-0 rounded-md bg-[#0B0D12] px-1.5 py-0.5 font-mono text-[10px] text-[#6EE7B7]">
                          {ch.timeLabel}
                        </span>
                      </div>
                      <p className="mt-1.5 pl-7 text-[11px] leading-relaxed text-[#9CA3AF]">
                        {ch.desc}
                      </p>
                    </button>
                  );
                })}
              </div>
            </aside>
          </div>
        </motion.div>
      </div>
    </AnimatePresence>
  );
}
