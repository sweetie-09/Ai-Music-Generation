import React from 'react';
import {
  Download,
  Heart,
  Maximize2,
  Pause,
  Play,
  SkipBack,
  SkipForward,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { api } from '../services/api';
import { formatTime } from '../hooks/useAudioPlayer';
import AlbumArtwork from './AlbumArtwork';
import AudioWaveformCanvas from './AudioWaveformCanvas';

export default function FloatingPlayer({
  currentTrack,
  isPlaying,
  currentTime,
  duration,
  volume,
  isMuted,
  audioError,
  analyserNode,
  theme = 'dark',
  onTogglePlay,
  onSeek,
  onPrev,
  onNext,
  onVolumeChange,
  onToggleMute,
  onToggleFavorite,
  onOpenNowPlaying,
}) {
  if (!currentTrack) return null;
  const effectiveDuration = duration || currentTrack.duration || 0;

  return (
    <div
      role="region"
      aria-label="Music Player"
      className="fixed bottom-[78px] left-3 right-3 z-50 lg:bottom-4 lg:left-6 lg:right-6"
    >
      <div className="c-card mx-auto max-w-6xl rounded-3xl backdrop-blur-md px-4 py-3">
        <div className="flex flex-col gap-2.5 md:flex-row md:items-center md:justify-between">
          {/* Track + Expand Trigger */}
          <div className="flex min-w-0 items-center gap-3 md:w-[30%]">
            <button
              type="button"
              onClick={onOpenNowPlaying}
              className="group relative shrink-0"
              title="Open Immersive Now Playing Screen"
            >
              <AlbumArtwork track={currentTrack} size="xs" isPlaying={isPlaying} />
            </button>
            <div
              className="min-w-0 flex-1 cursor-pointer"
              onClick={onOpenNowPlaying}
            >
              <p className="c-text truncate font-display text-sm font-bold">
                {currentTrack.title}
              </p>
              <p className="c-text-muted truncate text-xs">
                {currentTrack.mood} • {currentTrack.genre} • {currentTrack.tempo} BPM
              </p>
              {audioError && (
                <p className="truncate text-[11px] text-[#B91C1C] dark:text-rose-400">{audioError}</p>
              )}
            </div>
            <div className="hidden sm:block w-20 h-7">
              <AudioWaveformCanvas
                analyserNode={analyserNode}
                isPlaying={isPlaying}
                variant="compact"
                theme={theme}
              />
            </div>
            {/* Mobile quick actions */}
            <div className="flex items-center gap-1 md:hidden">
              <button
                type="button"
                onClick={() => onToggleFavorite(currentTrack)}
                className={`rounded-full p-1.5 transition ${
                  currentTrack.is_favorite ? 'c-text-accent' : 'c-icon-btn'
                }`}
                aria-label="Toggle Liked"
              >
                <Heart
                  className="h-4 w-4"
                  fill={currentTrack.is_favorite ? 'currentColor' : 'none'}
                />
              </button>
              <button
                type="button"
                onClick={onOpenNowPlaying}
                className="c-pill rounded-full p-1.5"
                aria-label="Expand Now Playing"
              >
                <Maximize2 className="h-4 w-4" />
              </button>
            </div>
          </div>

          {/* Center Playback & Seek */}
          <div className="flex flex-1 flex-col items-center gap-1.5 md:max-w-lg">
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={onPrev}
                className="c-icon-btn rounded-full p-1.5"
                aria-label="Previous track"
              >
                <SkipBack className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={onTogglePlay}
                className="flex h-10 w-10 items-center justify-center rounded-full bg-[#2B4C38] dark:bg-[#9CC98E] text-white dark:text-[#050914] shadow-[0_4px_18px_rgba(43,76,56,0.35)] hover:scale-105 transition"
                aria-label={isPlaying ? 'Pause' : 'Play'}
              >
                {isPlaying ? (
                  <Pause className="h-4 w-4" />
                ) : (
                  <Play className="h-4 w-4 translate-x-[1px]" />
                )}
              </button>
              <button
                type="button"
                onClick={onNext}
                className="c-icon-btn rounded-full p-1.5"
                aria-label="Next track"
              >
                <SkipForward className="h-4 w-4" />
              </button>
            </div>

            <div className="c-text-muted flex w-full items-center gap-2 text-[11px] tabular-nums">
              <span className="w-9 text-right">{formatTime(currentTime)}</span>
              <input
                type="range"
                min={0}
                max={effectiveDuration || 100}
                step={0.1}
                value={Math.min(currentTime, effectiveDuration || 100)}
                onChange={(e) => onSeek(Number(e.target.value))}
                className="ns-range flex-1"
                aria-label="Playback progress"
              />
              <span className="w-9">{formatTime(effectiveDuration)}</span>
            </div>
          </div>

          {/* Desktop Right Controls */}
          <div className="hidden md:flex items-center justify-end gap-2 md:w-[28%]">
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
              onChange={(e) => onVolumeChange(Number(e.target.value))}
              className="ns-range w-20"
              aria-label="Volume"
            />
            <button
              type="button"
              onClick={() => onToggleFavorite(currentTrack)}
              className={`rounded-full p-2 transition ${
                currentTrack.is_favorite ? 'c-chip' : 'c-icon-btn'
              }`}
              title="Liked Songs"
            >
              <Heart
                className="h-4 w-4"
                fill={currentTrack.is_favorite ? 'currentColor' : 'none'}
              />
            </button>
            <a
              href={api.getDownloadUrl(currentTrack)}
              download
              className="c-icon-btn rounded-full p-2"
              title="Download Track"
            >
              <Download className="h-4 w-4" />
            </a>
            <button
              type="button"
              onClick={onOpenNowPlaying}
              className="c-pill rounded-full p-2"
              title="Expand Now Playing"
            >
              <Maximize2 className="h-4 w-4" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
