import React, { useEffect, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Check,
  ChevronDown,
  Download,
  Heart,
  ImagePlus,
  Loader2,
  Pause,
  Pencil,
  Play,
  RefreshCw,
  SkipBack,
  SkipForward,
  Sparkles,
  Volume2,
  VolumeX,
  Wand2,
  X,
} from 'lucide-react';
import { api } from '../services/api';
import { formatTime } from '../hooks/useAudioPlayer';
import AlbumArtwork from './AlbumArtwork';
import AudioWaveformCanvas from './AudioWaveformCanvas';

export default function NowPlayingModal({
  open,
  track,
  isPlaying,
  currentTime,
  duration,
  volume,
  isMuted,
  analyserNode,
  theme = 'dark',
  onClose,
  onTogglePlay,
  onSeek,
  onPrev,
  onNext,
  onVolumeChange,
  onToggleMute,
  onToggleFavorite,
  onRenameTrack,
  onRegenerateCover,
  onUploadCover,
  onEvolve,
  onFindSimilar,
}) {
  const [editing, setEditing] = useState(false);
  const [draftTitle, setDraftTitle] = useState(track?.title || '');
  const [uploadingCover, setUploadingCover] = useState(false);
  const [coverError, setCoverError] = useState('');
  const coverInputRef = useRef(null);

  useEffect(() => {
    setEditing(false);
    setCoverError('');
    setDraftTitle(track?.title || '');
  }, [track?.id, track?.title]);

  const handleCoverFileChange = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !onUploadCover || !track) return;
    setCoverError('');
    setUploadingCover(true);
    try {
      await onUploadCover(track, file);
    } catch (err) {
      setCoverError(err.message || 'Could not upload cover image.');
    } finally {
      setUploadingCover(false);
    }
  };

  const handleCoverRegenerate = async () => {
    if (!onRegenerateCover || !track) return;
    setCoverError('');
    try {
      await onRegenerateCover(track);
    } catch (err) {
      setCoverError(err.message || 'Could not regenerate artwork.');
    }
  };

  if (!open || !track) return null;
  const effectiveDuration = duration || track.duration || 0;

  const handleRenameSubmit = async (e) => {
    e.preventDefault();
    const cleaned = draftTitle.trim();
    if (cleaned && cleaned !== track.title && onRenameTrack) {
      await onRenameTrack(track, cleaned);
    }
    setEditing(false);
  };

  const isLight = theme === 'light';

  return (
    <AnimatePresence>
      <motion.div
        initial={{ opacity: 0, y: 36 }}
        animate={{ opacity: 1, y: 0 }}
        exit={{ opacity: 0, y: 36 }}
        transition={{ duration: 0.25 }}
        className="fixed inset-0 z-50 flex flex-col overflow-y-auto px-4 py-6 sm:px-8"
        style={{
          background: isLight
            ? 'radial-gradient(circle at 20% 15%, rgba(43, 76, 56, 0.1), transparent 55%), radial-gradient(circle at 82% 85%, rgba(167, 201, 150, 0.25), transparent 55%), #F5F7FB'
            : 'radial-gradient(circle at 25% 15%, rgba(64, 122, 82, 0.28), transparent 55%), radial-gradient(circle at 80% 82%, rgba(156, 201, 142, 0.14), transparent 55%), #050914',
        }}
      >
        <div className="mx-auto flex w-full max-w-3xl flex-1 flex-col justify-between gap-6">
          {/* Header */}
          <div className="flex items-center justify-between">
            <button
              type="button"
              onClick={onClose}
              className="c-pill flex h-10 w-10 items-center justify-center rounded-full"
              aria-label="Minimize Now Playing"
            >
              <ChevronDown className="h-5 w-5" />
            </button>
            <div className="text-center">
              <p className="c-text-accent text-[11px] font-semibold uppercase tracking-[0.25em]">
                Now Playing
              </p>
              <p className="c-text-muted text-xs">
                {track.is_ai_audio ? 'AI Studio Audio' : 'Cadence Studio Synth'}
              </p>
            </div>
            <button
              type="button"
              onClick={() => onToggleFavorite(track)}
              className={`flex h-10 w-10 items-center justify-center rounded-full border transition ${
                track.is_favorite ? 'c-chip' : 'c-pill'
              }`}
              title="Add to Liked Songs"
            >
              <Heart
                className="h-5 w-5"
                fill={track.is_favorite ? 'currentColor' : 'none'}
              />
            </button>
          </div>

          {/* Center Artwork & Info */}
          <div className="flex flex-col items-center text-center space-y-5">
            <div className="flex flex-col items-center gap-3">
              <AlbumArtwork track={track} size="lg" isPlaying={isPlaying} />
              {(onRegenerateCover || onUploadCover) && (
                <div className="flex flex-wrap items-center justify-center gap-2">
                  {onRegenerateCover && (
                    <button
                      type="button"
                      onClick={handleCoverRegenerate}
                      disabled={track.cover_status === 'generating' || uploadingCover}
                      className="c-pill inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium transition disabled:opacity-55"
                      title="Generate new cover artwork"
                    >
                      {track.cover_status === 'generating' ? (
                        <Loader2 className="c-text-accent h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <RefreshCw className="c-text-accent h-3.5 w-3.5" />
                      )}
                      {track.cover_status === 'generating' ? 'Generating Cover...' : 'Regenerate Cover'}
                    </button>
                  )}
                  {onUploadCover && (
                    <>
                      <button
                        type="button"
                        onClick={() => coverInputRef.current?.click()}
                        disabled={uploadingCover}
                        className="c-pill inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium transition disabled:opacity-55"
                        title="Upload custom cover image"
                      >
                        <ImagePlus className="c-text-accent h-3.5 w-3.5" />
                        {uploadingCover ? 'Uploading...' : 'Upload Cover'}
                      </button>
                      <input
                        ref={coverInputRef}
                        type="file"
                        accept="image/png,image/jpeg,image/webp,image/gif"
                        onChange={handleCoverFileChange}
                        className="hidden"
                      />
                    </>
                  )}
                </div>
              )}
              {coverError && (
                <p className="c-danger-box rounded-xl px-3 py-1 text-xs">{coverError}</p>
              )}
            </div>

            <div className="space-y-2 max-w-xl w-full">
              {editing ? (
                <form
                  onSubmit={handleRenameSubmit}
                  className="mx-auto flex max-w-md items-center gap-2"
                >
                  <input
                    type="text"
                    autoFocus
                    maxLength={100}
                    value={draftTitle}
                    onChange={(e) => setDraftTitle(e.target.value)}
                    className="c-input flex-1 rounded-2xl px-4 py-2 text-center font-display text-lg font-bold"
                  />
                  <button
                    type="submit"
                    className="rounded-full bg-[#2B4C38] dark:bg-[#9CC98E] p-2 text-white dark:text-[#050914]"
                    title="Save"
                  >
                    <Check className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setEditing(false);
                      setDraftTitle(track.title);
                    }}
                    className="c-pill rounded-full p-2"
                    title="Cancel"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </form>
              ) : (
                <div className="flex items-center justify-center gap-2">
                  <h2 className="c-text font-display text-2xl font-bold tracking-tight sm:text-4xl">
                    {track.title}
                  </h2>
                  {onRenameTrack && (
                    <button
                      type="button"
                      onClick={() => {
                        setDraftTitle(track.title);
                        setEditing(true);
                      }}
                      className="c-icon-btn rounded-full p-2"
                      title="Edit Track Name"
                    >
                      <Pencil className="h-4 w-4" />
                    </button>
                  )}
                </div>
              )}
              <div className="flex flex-wrap items-center justify-center gap-2 text-xs">
                <span className="c-chip rounded-full px-3 py-1 font-semibold">
                  {track.mood}
                </span>
                <span className="c-pill rounded-full px-3 py-1 font-semibold">
                  {track.genre}
                </span>
                <span className="c-pill rounded-full px-3 py-1 font-medium">
                  {track.tempo} BPM
                </span>
              </div>
            </div>

            {/* Clean Vertical Bar Waveform */}
            <div className="c-surface-soft w-full max-w-xl h-20 rounded-2xl px-4 py-2">
              <AudioWaveformCanvas
                analyserNode={analyserNode}
                isPlaying={isPlaying}
                variant="immersive"
                theme={theme}
              />
            </div>
          </div>

          {/* Controls */}
          <div className="space-y-5 pb-2">
            {/* Progress */}
            <div className="space-y-1.5">
              <input
                type="range"
                min={0}
                max={effectiveDuration || 100}
                step={0.1}
                value={Math.min(currentTime, effectiveDuration || 100)}
                onChange={(e) => onSeek(Number(e.target.value))}
                className="ns-range w-full"
              />
              <div className="c-text-muted flex justify-between text-xs tabular-nums">
                <span>{formatTime(currentTime)}</span>
                <span>{formatTime(effectiveDuration)}</span>
              </div>
            </div>

            {/* Circular Transport */}
            <div className="flex items-center justify-center gap-6">
              <button
                type="button"
                onClick={onPrev}
                className="c-pill flex h-12 w-12 items-center justify-center rounded-full"
                aria-label="Previous"
              >
                <SkipBack className="h-5 w-5" />
              </button>
              <button
                type="button"
                onClick={onTogglePlay}
                className="flex h-16 w-16 items-center justify-center rounded-full bg-[#2B4C38] dark:bg-[#9CC98E] text-white dark:text-[#050914] shadow-[0_8px_28px_rgba(43,76,56,0.35)] hover:scale-105 active:scale-95 transition"
                aria-label={isPlaying ? 'Pause' : 'Play'}
              >
                {isPlaying ? (
                  <Pause className="h-7 w-7" />
                ) : (
                  <Play className="h-7 w-7 translate-x-[2px]" />
                )}
              </button>
              <button
                type="button"
                onClick={onNext}
                className="c-pill flex h-12 w-12 items-center justify-center rounded-full"
                aria-label="Next"
              >
                <SkipForward className="h-5 w-5" />
              </button>
            </div>

            {/* Volume + Actions */}
            <div className="c-card flex flex-wrap items-center justify-between gap-4 rounded-2xl px-4 py-3">
              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={onToggleMute}
                  className="c-icon-btn rounded-full p-1"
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
                  onChange={(e) => onVolumeChange(Number(e.target.value))}
                  className="ns-range w-24 sm:w-32"
                />
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {onEvolve && (
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onEvolve(track);
                    }}
                    className="ns-btn-ghost px-3.5 py-1.5 text-xs"
                  >
                    <Wand2 className="c-text-accent h-3.5 w-3.5" />
                    Evolve
                  </button>
                )}
                {onFindSimilar && (
                  <button
                    type="button"
                    onClick={() => onFindSimilar(track)}
                    className="ns-btn-ghost px-3.5 py-1.5 text-xs"
                  >
                    <Sparkles className="c-text-accent h-3.5 w-3.5" />
                    Similar
                  </button>
                )}
                <a
                  href={api.getDownloadUrl(track)}
                  download
                  className="ns-btn-yellow px-4 py-1.5 text-xs"
                >
                  <Download className="h-3.5 w-3.5" />
                  Download
                </a>
              </div>
            </div>
          </div>
        </div>
      </motion.div>
    </AnimatePresence>
  );
}
