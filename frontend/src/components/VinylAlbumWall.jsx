import React, { useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { ChevronLeft, ChevronRight, Disc3, Heart, Loader2, Pause, Play, Sparkles } from 'lucide-react';
import { api } from '../services/api';

const COVER_THEMES = {
  Happy: 'from-[#A135FF] via-[#287BFF] to-[#35D9FF]',
  Sad: 'from-[#171027] via-[#243B8A] to-[#4F46E5]',
  Relaxed: 'from-[#3B1764] via-[#287BFF] to-[#0E7490]',
  Energetic: 'from-[#A135FF] via-[#6366F1] to-[#35D9FF]',
  Romantic: 'from-[#7E22CE] via-[#A135FF] to-[#287BFF]',
  Dreamy: 'from-[#4C1D95] via-[#A135FF] to-[#35D9FF]',
  Dark: 'from-[#0D0B1A] via-[#231445] to-[#1D4ED8]',
  Cinematic: 'from-[#31105E] via-[#287BFF] to-[#0891B2]',
};

export function FuturisticCoverArt({
  track,
  isPlaying = false,
  isFocused = false,
  showTitleOverlay = true,
}) {
  const grad = COVER_THEMES[track?.mood] || 'from-[#A135FF] via-[#287BFF] to-[#171027]';
  const seed = Number(track?.id || 1);
  const patternAngle = (seed * 53) % 360;
  const coverSrc = api.getCoverUrl(track);
  const isGenerating = track?.cover_status === 'generating';
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [coverSrc]);

  const showImage = Boolean(coverSrc) && !imgFailed;

  return (
    <div
      className={`keep-light-text relative w-full h-full rounded-2xl overflow-hidden border transition-all duration-200 ${
        isFocused
          ? 'border-[#9CC98E]/80 shadow-[0_12px_34px_rgba(43,76,56,0.38)]'
          : 'border-white/15 shadow-[0_8px_20px_rgba(0,0,0,0.45)]'
      }`}
    >
      {showImage ? (
        <>
          <img
            src={coverSrc}
            alt={track?.title ? `${track.title} cover artwork` : 'Album cover artwork'}
            onError={() => setImgFailed(true)}
            className="absolute inset-0 h-full w-full object-cover"
          />
          <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#080812]/75 via-transparent to-[#080812]/20" />
        </>
      ) : (
        <>
          <div
            className={`absolute inset-0 bg-gradient-to-br ${grad}`}
            style={{ filter: `hue-rotate(${(seed * 17) % 35}deg)` }}
          />
          <div
            className="absolute inset-0 opacity-55"
            style={{
              background: `conic-gradient(from ${patternAngle}deg at 65% 35%, rgba(53,217,255,0.32), rgba(161,53,255,0.12), rgba(8,8,18,0.86), rgba(40,123,255,0.35))`,
            }}
          />

          {/* Vinyl Disc Emblem */}
          <motion.div
            animate={isPlaying ? { rotate: 360 } : { rotate: 0 }}
            transition={
              isPlaying ? { duration: 12, repeat: Infinity, ease: 'linear' } : { duration: 0.35 }
            }
            className="absolute inset-0 flex items-center justify-center pointer-events-none"
          >
            <div className="w-[70%] h-[70%] rounded-full border border-white/20 bg-[#080812]/25 flex items-center justify-center">
              <div className="w-[46%] h-[46%] rounded-full bg-[#080812]/85 border border-[#A135FF]/60 flex items-center justify-center">
                {isGenerating ? (
                  <Loader2 className="w-4 h-4 animate-spin text-[#9CC98E]" />
                ) : isFocused ? (
                  <Sparkles className="w-4 h-4 text-[#35D9FF]" />
                ) : (
                  <Disc3 className="w-3.5 h-3.5 text-[#A135FF]" />
                )}
              </div>
            </div>
          </motion.div>
        </>
      )}

      {isGenerating && (
        <div className="keep-light-text pointer-events-none absolute top-2 left-2 inline-flex items-center gap-1 rounded-full border border-white/20 bg-[#050914]/82 px-2 py-0.5 text-[9px] font-semibold text-white backdrop-blur-sm">
          <Loader2 className="w-2.5 h-2.5 animate-spin text-[#9CC98E]" />
          Art...
        </div>
      )}

      {/* Readable Bottom Title & Genre Strip */}
      {showTitleOverlay && (
        <div className="absolute inset-x-0 bottom-0 bg-[#080812]/88 border-t border-white/10 px-2 py-1.5 flex items-center justify-between gap-1 pointer-events-none">
          <span className="text-[11px] font-semibold text-[#F5F3FF] truncate">
            {track?.title || 'Untitled'}
          </span>
          {track?.is_favorite && (
            <Heart className="w-3 h-3 shrink-0 text-[#35D9FF]" fill="currentColor" />
          )}
        </div>
      )}
    </div>
  );
}

export default function VinylAlbumWall({
  tracks = [],
  selectedTrack,
  currentTrack,
  isPlaying,
  onSelectTrack,
  onPlayTrack,
}) {
  const scrollerRef = useRef(null);
  const itemRefs = useRef(new Map());

  const selectedIdx = Math.max(
    0,
    tracks.findIndex((t) => t.id === selectedTrack?.id)
  );

  useEffect(() => {
    const container = scrollerRef.current;
    const node = selectedTrack ? itemRefs.current.get(selectedTrack.id) : null;
    if (!container || !node) return;
    const targetLeft =
      node.offsetLeft - container.clientWidth / 2 + node.clientWidth / 2;
    container.scrollTo({ left: Math.max(0, targetLeft), behavior: 'smooth' });
  }, [selectedTrack?.id, tracks.length]);

  const stepSelection = (dir) => {
    if (tracks.length === 0) return;
    const nextIdx = (selectedIdx + dir + tracks.length) % tracks.length;
    onSelectTrack(tracks[nextIdx]);
  };

  return (
    <div className="relative py-1 select-none">
      {/* Subtle Ambient Aura behind centered cover */}
      <div className="pointer-events-none absolute inset-x-0 top-1/2 -translate-y-1/2 mx-auto h-36 w-56 rounded-full bg-[radial-gradient(circle,rgba(37,99,235,0.28)_0%,rgba(56,189,248,0.16)_50%,transparent_75%)] blur-2xl" />

      {tracks.length > 1 && (
        <>
          <button
            type="button"
            onClick={() => stepSelection(-1)}
            aria-label="Scroll albums left"
            className="flex absolute left-1 top-1/2 -translate-y-1/2 z-30 h-9 w-9 items-center justify-center rounded-full bg-[#FAF8F2]/95 dark:bg-[#102117]/95 border border-[#2B4C38]/25 dark:border-[#9CC98E]/40 text-[#1C2B22] dark:text-white hover:scale-105 shadow-md transition"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={() => stepSelection(1)}
            aria-label="Scroll albums right"
            className="flex absolute right-1 top-1/2 -translate-y-1/2 z-30 h-9 w-9 items-center justify-center rounded-full bg-[#FAF8F2]/95 dark:bg-[#102117]/95 border border-[#2B4C38]/25 dark:border-[#9CC98E]/40 text-[#1C2B22] dark:text-white hover:scale-105 shadow-md transition"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        </>
      )}

      {/* Smooth Horizontal 3D Carousel Supporting Both-Direction Wheel & Click Navigation */}
      <div
        ref={scrollerRef}
        onWheel={(e) => {
          const container = scrollerRef.current;
          if (!container) return;
          const delta = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
          if (Math.abs(delta) > 0) {
            e.preventDefault();
            container.scrollBy({ left: delta * 1.15, behavior: 'auto' });
          }
        }}
        className="flex items-center gap-3.5 sm:gap-5 overflow-x-auto px-[22%] sm:px-[36%] py-3 no-scrollbar"
        style={{ perspective: '1000px', scrollbarWidth: 'none' }}
      >
        {tracks.map((track, idx) => {
          const offset = idx - selectedIdx;
          const absDist = Math.abs(offset);
          const isCenter = offset === 0;
          const isCurrentPlaying = currentTrack?.id === track.id && isPlaying;

          const scale = isCenter ? 1.08 : absDist === 1 ? 0.9 : absDist === 2 ? 0.82 : 0.76;
          const rotateY = isCenter ? 0 : Math.max(-14, Math.min(14, offset * -5));
          const opacity = isCenter ? 1 : absDist === 1 ? 0.92 : absDist === 2 ? 0.78 : 0.64;

          return (
            <motion.div
              key={track.id}
              ref={(el) => {
                if (el) itemRefs.current.set(track.id, el);
                else itemRefs.current.delete(track.id);
              }}
              animate={{
                scale,
                rotateY,
                opacity,
                zIndex: 30 - absDist,
              }}
              whileHover={{ scale: isCenter ? 1.11 : scale + 0.05, opacity: 1 }}
              transition={{ type: 'spring', stiffness: 300, damping: 25 }}
              onClick={() => {
                if (isCenter) onPlayTrack(track);
                else onSelectTrack(track);
              }}
              className="group relative shrink-0 w-32 h-32 sm:w-36 sm:h-36 lg:w-40 lg:h-40 cursor-pointer"
              style={{ transformStyle: 'preserve-3d' }}
            >
              <FuturisticCoverArt
                track={track}
                isPlaying={isCurrentPlaying}
                isFocused={isCenter}
              />

              <div className="absolute inset-0 flex items-center justify-center rounded-2xl opacity-0 group-hover:opacity-100 bg-[#080812]/40 transition-opacity duration-150">
                <div className="h-10 w-10 rounded-full bg-gradient-to-r from-[#A135FF] to-[#287BFF] text-white shadow-[0_0_20px_rgba(161,53,255,0.65)] flex items-center justify-center">
                  {isCurrentPlaying ? (
                    <Pause className="w-4 h-4" />
                  ) : (
                    <Play className="w-4 h-4 translate-x-[1px]" />
                  )}
                </div>
              </div>
            </motion.div>
          );
        })}
      </div>
    </div>
  );
}
