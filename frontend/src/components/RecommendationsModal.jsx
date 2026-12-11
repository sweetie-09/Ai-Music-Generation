import React from 'react';
import { motion } from 'framer-motion';
import { Loader2, Pause, Play, Sparkles, X } from 'lucide-react';
import AlbumArtwork from './AlbumArtwork';

export default function RecommendationsModal({
  open,
  sourceTrack,
  recommendations,
  loading,
  currentTrack,
  isPlaying,
  onPlay,
  onClose,
}) {
  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div
        className="fixed inset-0 bg-[#0F172A]/55 dark:bg-[#050914]/80 backdrop-blur-sm"
        onClick={onClose}
      />
      <motion.div
        initial={{ opacity: 0, scale: 0.96, y: 12 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        className="ns-glass relative z-10 max-h-[85vh] w-full max-w-2xl overflow-y-auto p-6"
      >
        <div className="c-divider flex items-start justify-between gap-4 border-b pb-4">
          <div>
            <div className="c-text-accent flex items-center gap-2 text-xs font-semibold uppercase tracking-wider">
              <Sparkles className="h-4 w-4" />
              Similar Music Picks
            </div>
            <h3 className="c-text mt-1 font-display text-xl font-bold">
              Tracks Resonating with “{sourceTrack?.title}”
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="c-icon-btn rounded-full p-2"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="mt-4 space-y-3">
          {loading ? (
            <div className="c-text-muted flex flex-col items-center justify-center py-12">
              <Loader2 className="c-text-accent h-7 w-7 animate-spin" />
              <p className="mt-2 text-sm">Finding similar tracks...</p>
            </div>
          ) : recommendations.length === 0 ? (
            <div className="c-divider c-text-muted rounded-2xl border border-dashed p-8 text-center text-sm">
              Create at least 2 tracks in your library to discover similar sounds.
            </div>
          ) : (
            recommendations.map((rec) => {
              const active = currentTrack?.id === rec.id && isPlaying;
              return (
                <div
                  key={rec.id}
                  className="c-surface-soft flex items-center justify-between gap-3 rounded-2xl p-3.5 transition"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <AlbumArtwork track={rec} size="xs" isPlaying={active} />
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <p className="c-text truncate font-semibold">{rec.title}</p>
                        <span className="c-chip rounded-full px-2 py-0.5 text-[10px] font-semibold">
                          {Math.round((rec.similarity_score || 0) * 100)}% match
                        </span>
                      </div>
                      <p className="c-text-muted text-xs">
                        {rec.mood} • {rec.genre} • {rec.tempo} BPM
                      </p>
                      {rec.recommendation_reason && (
                        <p className="c-text-accent mt-1 text-xs">
                          {rec.recommendation_reason}
                        </p>
                      )}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onPlay(rec, recommendations)}
                    className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#2B4C38] dark:bg-[#9CC98E] text-white dark:text-[#050914] hover:brightness-110 transition"
                  >
                    {active ? (
                      <Pause className="h-4 w-4" />
                    ) : (
                      <Play className="h-4 w-4 translate-x-[1px]" />
                    )}
                  </button>
                </div>
              );
            })
          )}
        </div>
      </motion.div>
    </div>
  );
}
