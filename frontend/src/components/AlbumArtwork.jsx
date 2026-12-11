import React, { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { Disc3, Loader2, Sparkles } from 'lucide-react';
import { api } from '../services/api';

const PALETTES = {
  Happy: ['#2563EB', '#EAB308', '#0F2B63'],
  Sad: ['#1E3A8A', '#071229', '#3B82F6'],
  Relaxed: ['#0284C7', '#1E3A8A', '#FACC15'],
  Energetic: ['#2563EB', '#38BDF8', '#0C1F4A'],
  Romantic: ['#1D4ED8', '#FDE047', '#091534'],
  Dreamy: ['#2563EB', '#38BDF8', '#0A193B'],
  Dark: ['#0F172A', '#040712', '#1D4ED8'],
  Motivational: ['#0F766E', '#EAB308', '#0A193B'],
  Peaceful: ['#15803D', '#0EA5E9', '#0B1710'],
  Cinematic: ['#1E3A8A', '#CA8A04', '#06122B'],
};

export default function AlbumArtwork({
  track,
  size = 'md',
  isPlaying = false,
  className = '',
}) {
  const mood = track?.mood || 'Dreamy';
  const [c1, c2, c3] = PALETTES[mood] || ['#2563EB', '#0A193B', '#38BDF8'];
  const seed = Number(track?.id || 7);
  const angle = (seed * 47) % 360;

  const coverSrc = api.getCoverUrl(track);
  const isGeneratingCover = track?.cover_status === 'generating';
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [coverSrc]);

  const showImage = Boolean(coverSrc) && !imgFailed;

  const sizeMap = {
    xs: 'h-11 w-11 rounded-xl',
    sm: 'h-14 w-14 rounded-2xl',
    md: 'w-full aspect-square rounded-2xl',
    lg: 'h-60 w-60 sm:h-72 sm:w-72 rounded-[2rem]',
  };

  return (
    <div
      className={`relative overflow-hidden border border-white/15 shadow-[0_10px_28px_rgba(0,0,0,0.45)] ${sizeMap[size] || sizeMap.md} ${
        isPlaying && showImage ? 'ring-2 ring-[var(--cadence-accent)]/70' : ''
      } ${className}`}
      style={{
        background: `linear-gradient(${angle}deg, ${c1} 0%, ${c2} 55%, ${c3} 100%)`,
      }}
    >
      {showImage ? (
        <>
          <img
            src={coverSrc}
            alt={track?.title ? `${track.title} cover artwork` : 'Track cover artwork'}
            onError={() => setImgFailed(true)}
            className={`h-full w-full object-cover transition-transform duration-700 ${
              isPlaying && (size === 'md' || size === 'lg') ? 'scale-[1.04]' : ''
            }`}
          />
          <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#050914]/55 via-transparent to-[#050914]/15" />
        </>
      ) : (
        <>
          <div className="absolute inset-0 bg-[radial-gradient(circle_at_30%_25%,rgba(255,255,255,0.16),transparent_55%),radial-gradient(circle_at_75%_85%,rgba(8,7,17,0.72),transparent_60%)]" />
          <motion.div
            animate={isPlaying ? { rotate: 360 } : { rotate: 0 }}
            transition={
              isPlaying
                ? { duration: 16, repeat: Infinity, ease: 'linear' }
                : { duration: 0.3 }
            }
            className="absolute inset-0 flex items-center justify-center"
          >
            <div className="h-[74%] w-[74%] rounded-full border border-white/15" />
            <div className="absolute h-[46%] w-[46%] rounded-full border border-[#FACC15]/35 bg-[#080711]/65 flex items-center justify-center">
              {isGeneratingCover ? (
                <Loader2 className="h-4 w-4 animate-spin text-[#FACC15]" />
              ) : size === 'xs' || size === 'sm' ? (
                <Disc3 className="h-4 w-4 text-[#FACC15]" />
              ) : (
                <Sparkles className="h-6 w-6 text-[#FACC15]" />
              )}
            </div>
          </motion.div>
        </>
      )}

      {isGeneratingCover && (size === 'md' || size === 'lg') && (
        <div className="keep-light-text pointer-events-none absolute left-2.5 top-2.5 inline-flex items-center gap-1.5 rounded-full border border-white/20 bg-[#050914]/82 px-2.5 py-0.5 text-[10px] font-semibold text-white backdrop-blur-sm">
          <Loader2 className="h-3 w-3 animate-spin text-[#9CC98E]" />
          Crafting Artwork...
        </div>
      )}

      {(size === 'md' || size === 'lg') && track?.genre && (
        <div className="keep-light-text pointer-events-none absolute bottom-2.5 left-2.5 rounded-full border border-white/20 bg-[#050914]/82 px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-white backdrop-blur-sm">
          {track.genre}
        </div>
      )}
    </div>
  );
}
