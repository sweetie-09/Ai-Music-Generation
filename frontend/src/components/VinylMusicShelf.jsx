import React, { useEffect, useRef } from 'react';
import { motion } from 'framer-motion';
import { ChevronLeft, ChevronRight, Disc3, Heart } from 'lucide-react';

const SPINE_PALETTE = [
  { bg: 'from-[#2563EB] to-[#1E3A8A]', border: 'border-[#38BDF8]/70' },
  { bg: 'from-[#0284C7] to-[#0F172A]', border: 'border-[#38BDF8]/65' },
  { bg: 'from-[#6366F1] to-[#312E81]', border: 'border-[#818CF8]/70' },
  { bg: 'from-[#0E7490] to-[#164E63]', border: 'border-[#35D9FF]/70' },
  { bg: 'from-[#7C3AED] to-[#3B0764]', border: 'border-[#A78BFA]/70' },
  { bg: 'from-[#1D4ED8] to-[#0B1736]', border: 'border-[#60A5FA]/70' },
  { bg: 'from-[#0369A1] to-[#082F49]', border: 'border-[#7DD3FC]/65' },
  { bg: 'from-[#4F46E5] to-[#171027]', border: 'border-[#818CF8]/70' },
];

export default function VinylMusicShelf({
  tracks = [],
  selectedTrack,
  currentTrack,
  isPlaying,
  onSelectAndPlay,
}) {
  const scrollerRef = useRef(null);
  const spineRefs = useRef(new Map());

  useEffect(() => {
    const node = selectedTrack ? spineRefs.current.get(selectedTrack.id) : null;
    if (node) {
      node.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
    }
  }, [selectedTrack?.id]);

  const scrollShelf = (dir) => {
    const container = scrollerRef.current;
    if (!container) return;
    container.scrollBy({
      left: dir * Math.max(200, Math.round(container.clientWidth * 0.6)),
      behavior: 'smooth',
    });
  };

  return (
    <div className="relative pt-1">
      <div className="flex items-center justify-center gap-2 mb-1">
        <span className="c-text-muted text-[10px] font-semibold uppercase tracking-[0.24em]">
          Pull, Scroll, or Click a Record from the Shelf
        </span>
      </div>

      {/* Smooth Left / Right Shelf Scroll Buttons */}
      {tracks.length > 4 && (
        <>
          <button
            type="button"
            onClick={() => scrollShelf(-1)}
            aria-label="Scroll shelf left"
            className="flex absolute left-0 top-1/2 -translate-y-1/2 z-30 h-8 w-8 items-center justify-center rounded-full bg-[#FAF8F2]/95 dark:bg-[#102117]/95 border border-[#2B4C38]/25 dark:border-[#9CC98E]/40 text-[#1C2B22] dark:text-white hover:scale-105 shadow-md transition"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => scrollShelf(1)}
            aria-label="Scroll shelf right"
            className="flex absolute right-0 top-1/2 -translate-y-1/2 z-30 h-8 w-8 items-center justify-center rounded-full bg-[#FAF8F2]/95 dark:bg-[#102117]/95 border border-[#2B4C38]/25 dark:border-[#9CC98E]/40 text-[#1C2B22] dark:text-white hover:scale-105 shadow-md transition"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        </>
      )}

      {/* Unclipped Horizontal Scroller Supporting All Books in Both Directions */}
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
        className="relative px-10 pt-4 pb-1.5 overflow-x-auto no-scrollbar"
        style={{ scrollbarWidth: 'none' }}
      >
        <div className="mx-auto w-max min-w-full flex items-end justify-center gap-1.5">
          {tracks.map((track, idx) => {
            const spine = SPINE_PALETTE[(Number(track.id) + idx) % SPINE_PALETTE.length];
            const isSelected = selectedTrack?.id === track.id;
            const isPlayingThis = currentTrack?.id === track.id && isPlaying;

            return (
              <motion.button
                key={track.id}
                ref={(el) => {
                  if (el) spineRefs.current.set(track.id, el);
                  else spineRefs.current.delete(track.id);
                }}
                type="button"
                drag="y"
                dragConstraints={{ top: -28, bottom: 0 }}
                dragElastic={0.2}
                onDragEnd={(_e, info) => {
                  if (info.offset.y < -14) {
                    onSelectAndPlay(track);
                  }
                }}
                animate={{
                  y: isPlayingThis ? -14 : isSelected ? -10 : 0,
                }}
                whileHover={{
                  y: -12,
                  scale: 1.04,
                  transition: { type: 'spring', stiffness: 360, damping: 22 },
                }}
                whileTap={{ scale: 0.97 }}
                transition={{ type: 'spring', stiffness: 320, damping: 24 }}
                onClick={() => onSelectAndPlay(track)}
                title={`${track.title} • ${track.genre} (${track.mood})`}
                className={`keep-light-text group relative shrink-0 w-9 sm:w-10 h-28 sm:h-32 rounded-t-md rounded-b-[3px] bg-gradient-to-b ${spine.bg} border ${
                  isSelected || isPlayingThis
                    ? 'border-[#9CC98E] shadow-[0_0_16px_rgba(43,76,56,0.55)]'
                    : `${spine.border} shadow-[0_6px_14px_rgba(0,0,0,0.45)]`
                } flex flex-col items-center justify-between py-1.5 px-0.5 cursor-grab active:cursor-grabbing overflow-hidden`}
              >
                {/* Crisp Spine Edge Highlight */}
                <div className="pointer-events-none absolute inset-y-0 left-0 w-1 bg-white/15" />

                {/* Top Indicator */}
                <div className="relative z-10 flex items-center gap-0.5 shrink-0">
                  {isPlayingThis ? (
                    <Disc3 className="w-3 h-3 text-[#38BDF8] animate-spin" />
                  ) : track.is_favorite ? (
                    <Heart className="w-2.5 h-2.5 text-[#FACC15]" fill="currentColor" />
                  ) : (
                    <span className="w-1.5 h-1.5 rounded-full bg-white/60" />
                  )}
                </div>

                {/* Clean, Legible Vertical Title */}
                <div className="relative z-10 flex-1 w-full flex items-center justify-center overflow-hidden py-0.5">
                  <span
                    className="text-[10px] font-bold tracking-wide text-white whitespace-nowrap truncate drop-shadow"
                    style={{
                      writingMode: 'vertical-rl',
                      transform: 'rotate(180deg)',
                      maxHeight: '78px',
                    }}
                  >
                    {track.title}
                  </span>
                </div>

                {/* Catalog Number */}
                <span className="relative z-10 text-[8px] font-mono text-white/75 shrink-0">
                  {String(track.id).padStart(2, '0')}
                </span>
              </motion.button>
            );
          })}
        </div>
      </div>

      {/* Shelf Rail Ledge */}
      <div className="mx-auto max-w-5xl h-2 rounded-full bg-gradient-to-r from-transparent via-[#0B1E47] to-transparent border-t border-[#38BDF8]/45 shadow-[0_6px_18px_rgba(37,99,235,0.28)]" />
    </div>
  );
}
