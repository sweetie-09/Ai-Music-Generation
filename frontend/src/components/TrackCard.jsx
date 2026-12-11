import React, { useState } from 'react';
import { motion } from 'framer-motion';
import {
  Check,
  Clock,
  Download,
  Heart,
  Pause,
  Pencil,
  Play,
  Sparkles,
  Trash2,
  Wand2,
  X,
} from 'lucide-react';
import { api } from '../services/api';
import { formatTime } from '../hooks/useAudioPlayer';
import AlbumArtwork from './AlbumArtwork';

export default function TrackCard({
  track,
  isCurrent,
  isPlaying,
  compact = false,
  variant = 'default', // 'default' | 'compact' | 'mini'
  isFocused = false,
  isDimmed = false,
  onHoverChange,
  onPlay,
  onToggleFavorite,
  onRenameTrack,
  onDelete,
  onFindSimilar,
  onEvolve,
}) {
  const isMini = variant === 'mini';
  const isCompact = compact || variant === 'compact';
  const activePlaying = isCurrent && isPlaying;
  const [editing, setEditing] = useState(false);
  const [draftTitle, setDraftTitle] = useState(track.title);
  const [savingTitle, setSavingTitle] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const handleSaveRename = async (e) => {
    e?.preventDefault();
    const cleaned = draftTitle.trim();
    if (!cleaned || !onRenameTrack) {
      setEditing(false);
      setDraftTitle(track.title);
      return;
    }
    if (cleaned === track.title) {
      setEditing(false);
      return;
    }
    setSavingTitle(true);
    try {
      await onRenameTrack(track, cleaned);
      setEditing(false);
    } finally {
      setSavingTitle(false);
    }
  };

  const renameForm = (
    <form onSubmit={handleSaveRename} className="flex items-center gap-1.5">
      <input
        type="text"
        autoFocus
        maxLength={100}
        value={draftTitle}
        onChange={(e) => setDraftTitle(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            setEditing(false);
            setDraftTitle(track.title);
          }
        }}
        className={`c-input min-w-0 flex-1 rounded-xl px-2.5 py-1 font-semibold ${
          isCompact || isMini ? 'text-xs' : 'text-sm'
        }`}
        aria-label="Edit track name"
      />
      <button
        type="submit"
        disabled={savingTitle}
        className="rounded-lg bg-[#2B4C38] dark:bg-[#9CC98E] p-1.5 text-white dark:text-[#050914] hover:brightness-105"
        title="Save Track Name"
      >
        <Check className="h-3.5 w-3.5" />
      </button>
      <button
        type="button"
        onClick={() => {
          setEditing(false);
          setDraftTitle(track.title);
        }}
        className="c-pill rounded-lg p-1.5"
        title="Cancel Rename"
      >
        <X className="h-3.5 w-3.5" />
      </button>
    </form>
  );

  const iconCls = isCompact || isMini ? 'h-3.5 w-3.5' : 'h-4 w-4';
  const btnPad = isCompact || isMini ? 'p-1' : 'p-1.5';

  const footerBar = (
    <div
      className={`c-divider flex items-center justify-between border-t ${
        isCompact || isMini ? 'mt-2.5 pt-2' : 'mt-4 pt-3'
      }`}
    >
      <span
        className={`rounded-full font-semibold ${
          isMini ? 'px-2 py-0.5 text-[9px]' : 'px-2.5 py-0.5 text-[10px]'
        } ${
          track.is_ai_audio ? 'c-chip' : 'c-pill'
        }`}
      >
        {track.is_ai_audio ? 'AI Audio' : 'Studio Synth'}
      </span>

      <div className="flex items-center gap-1">
        {onEvolve && (
          <button
            type="button"
            onClick={() => onEvolve(track)}
            className={`c-icon-btn rounded-full ${btnPad}`}
            title="Evolve Track with AI"
          >
            <Wand2 className={iconCls} />
          </button>
        )}
        {onFindSimilar && (
          <button
            type="button"
            onClick={() => onFindSimilar(track)}
            className={`c-icon-btn rounded-full ${btnPad}`}
            title="Find Similar Tracks"
          >
            <Sparkles className={iconCls} />
          </button>
        )}
        <a
          href={api.getDownloadUrl(track)}
          download
          className={`c-icon-btn rounded-full ${btnPad}`}
          title="Download WAV"
        >
          <Download className={iconCls} />
        </a>
        {onDelete &&
          (confirmDelete ? (
            <div className="c-danger-box flex items-center gap-1 rounded-full px-1.5 py-0.5">
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setConfirmDelete(false);
                  onDelete(track);
                }}
                className="rounded-full p-0.5 font-bold hover:opacity-80"
                title="Confirm Delete"
              >
                <Check className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setConfirmDelete(false);
                }}
                className="c-icon-btn rounded-full p-0.5"
                title="Cancel Delete"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setConfirmDelete(true);
              }}
              className={`rounded-full ${btnPad} text-[#64748B] dark:text-[#94A3B8] hover:bg-rose-500/15 hover:text-[#B91C1C] dark:hover:text-rose-300`}
              title="Delete Track"
            >
              <Trash2 className={iconCls} />
            </button>
          ))}
      </div>
    </div>
  );

  if (isCompact) {
    return (
      <motion.div
        whileHover={{ y: -2 }}
        transition={{ duration: 0.16 }}
        className={`ns-glass group relative flex flex-col justify-between overflow-hidden p-3.5 transition-all ${
          isCurrent ? 'ring-2 ring-[#2B4C38]/35 dark:ring-[#9CC98E]/45' : ''
        }`}
      >
        <div className="flex items-start gap-3">
          {/* Compact 56x56 Artwork with Quick Play Trigger */}
          <button
            type="button"
            onClick={() => onPlay(track)}
            className="relative shrink-0 group/art"
            aria-label={activePlaying ? `Pause ${track.title}` : `Play ${track.title}`}
          >
            <AlbumArtwork track={track} size="sm" isPlaying={activePlaying} />
            <span
              className={`absolute inset-0 flex items-center justify-center rounded-2xl transition ${
                activePlaying
                  ? 'bg-[#050914]/60 opacity-100'
                  : 'bg-[#050914]/55 opacity-0 group-hover/art:opacity-100'
              }`}
            >
              {activePlaying ? (
                <Pause className="h-4 w-4 text-[#B8DEB0]" />
              ) : (
                <Play className="h-4 w-4 text-white translate-x-[1px]" />
              )}
            </span>
          </button>

          {/* Readable Title & Metadata */}
          <div className="min-w-0 flex-1 space-y-1">
            {editing ? (
              renameForm
            ) : (
              <div className="flex items-center gap-1 min-w-0">
                <h3 className="c-text truncate font-display text-sm font-bold">
                  {track.title}
                </h3>
                {onRenameTrack && (
                  <button
                    type="button"
                    onClick={() => {
                      setDraftTitle(track.title);
                      setEditing(true);
                    }}
                    className="c-icon-btn shrink-0 rounded-full p-0.5"
                    title="Edit Track Name"
                  >
                    <Pencil className="h-3 w-3" />
                  </button>
                )}
              </div>
            )}

            <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
              <span className="c-chip rounded-full px-2 py-0.5 font-medium">
                {track.mood}
              </span>
              <span className="c-pill rounded-full px-2 py-0.5 font-medium">
                {track.genre}
              </span>
              <span className="c-text-muted font-mono">
                {track.tempo} BPM · {formatTime(track.duration)}
              </span>
            </div>

            <p className="c-text-muted line-clamp-1 text-[11px]">
              {track.prompt ||
                track.structured_prompt?.description ||
                `Instrumental ${track.genre} soundscape in a ${track.mood.toLowerCase()} atmosphere.`}
            </p>
          </div>

          {/* Primary Play & Favorite Controls */}
          <div className="flex shrink-0 items-center gap-1">
            <button
              type="button"
              onClick={() => onToggleFavorite(track)}
              className={`flex h-8 w-8 items-center justify-center rounded-full border transition ${
                track.is_favorite ? 'c-chip' : 'c-pill'
              }`}
              title={track.is_favorite ? 'Remove from Liked Songs' : 'Add to Liked Songs'}
            >
              <Heart
                className="h-3.5 w-3.5"
                fill={track.is_favorite ? 'currentColor' : 'none'}
              />
            </button>
            <button
              type="button"
              onClick={() => onPlay(track)}
              className={`flex h-8 w-8 items-center justify-center rounded-full transition ${
                activePlaying
                  ? 'bg-[#BED7B0] dark:bg-[#9CC98E] text-[#111827] dark:text-[#050914] shadow-sm'
                  : 'bg-[#2B4C38] dark:bg-[#4B7758] text-white hover:brightness-110'
              }`}
              aria-label={activePlaying ? `Pause ${track.title}` : `Play ${track.title}`}
            >
              {activePlaying ? (
                <Pause className="h-3.5 w-3.5" />
              ) : (
                <Play className="h-3.5 w-3.5 translate-x-[1px]" />
              )}
            </button>
          </div>
        </div>

        {footerBar}
      </motion.div>
    );
  }

  return (
    <motion.div
      onMouseMove={
        isMini
          ? () => {
              if (!isFocused) onHoverChange?.(track.id);
            }
          : undefined
      }
      onMouseLeave={
        isMini
          ? () => onHoverChange?.((prev) => (prev === track.id ? null : prev))
          : undefined
      }
      animate={
        isMini
          ? {
              scale: isFocused ? 1.04 : isDimmed ? 0.985 : 1,
              y: isFocused ? -4 : 0,
              opacity: isDimmed ? 0.8 : 1,
            }
          : undefined
      }
      whileHover={isMini ? undefined : { y: -3 }}
      transition={{ duration: 0.16 }}
      className={`ns-glass group relative flex flex-col justify-between overflow-hidden transition-all ${
        isMini ? `p-3 rounded-2xl ${isFocused ? 'z-20' : ''}` : 'p-4'
      } ${
        isMini && isFocused
          ? 'ring-2 ring-[#2B4C38]/40 dark:ring-[#9CC98E]/50'
          : isCurrent
          ? 'ring-2 ring-[#2B4C38]/30 dark:ring-[#9CC98E]/40'
          : ''
      }`}
    >
      <div>
        {/* Rich Album Artwork with Floating Circular Play Button */}
        <div className="relative overflow-hidden rounded-2xl">
          <AlbumArtwork
            track={track}
            size="md"
            isPlaying={activePlaying}
            className={`transition-transform duration-200 ${
              isMini && isFocused ? 'scale-[1.03]' : ''
            }`}
          />

          <button
            type="button"
            onClick={() => onPlay(track)}
            className={`absolute flex items-center justify-center rounded-full transition-all ${
              isMini ? 'bottom-2 right-2 h-9 w-9' : 'bottom-3 right-3 h-11 w-11'
            } ${
              activePlaying
                ? 'bg-[#BED7B0] dark:bg-[#9CC98E] text-[#111827] dark:text-[#050914] shadow-md scale-105'
                : `bg-[#2B4C38] dark:bg-[#4B7758] text-white shadow-md ${
                    isMini
                      ? isFocused
                        ? 'scale-110 brightness-110'
                        : ''
                      : 'group-hover:scale-110 group-hover:brightness-110'
                  }`
            }`}
            aria-label={activePlaying ? `Pause ${track.title}` : `Play ${track.title}`}
          >
            {activePlaying ? (
              <Pause className={isMini ? 'h-4 w-4' : 'h-5 w-5'} />
            ) : (
              <Play className={`${isMini ? 'h-4 w-4' : 'h-5 w-5'} translate-x-[1px]`} />
            )}
          </button>

          <button
            type="button"
            onClick={() => onToggleFavorite(track)}
            className={`absolute flex items-center justify-center rounded-full border transition ${
              isMini ? 'right-2 top-2 h-8 w-8' : 'right-3 top-3 h-9 w-9'
            } ${
              track.is_favorite
                ? 'border-[#9CC98E] bg-[#2B4C38]/90 text-[#FACC15]'
                : 'border-white/25 bg-[#050914]/75 text-white hover:text-[#9CC98E]'
            }`}
            title={track.is_favorite ? 'Remove from Liked Songs' : 'Add to Liked Songs'}
          >
            <Heart
              className={isMini ? 'h-3.5 w-3.5' : 'h-4 w-4'}
              fill={track.is_favorite ? 'currentColor' : 'none'}
            />
          </button>
        </div>

        {/* Metadata & Inline Rename */}
        <div className={isMini ? 'mt-2.5 space-y-1' : 'mt-4 space-y-1.5'}>
          {editing ? (
            renameForm
          ) : isMini ? (
            <div className="flex items-center justify-between gap-1">
              <h3 className="c-text truncate font-display text-sm font-bold">
                {track.title}
              </h3>
              {onRenameTrack && (
                <button
                  type="button"
                  onClick={() => {
                    setDraftTitle(track.title);
                    setEditing(true);
                  }}
                  className="c-icon-btn shrink-0 rounded-full p-0.5"
                  title="Edit Track Name"
                >
                  <Pencil className="h-3 w-3" />
                </button>
              )}
            </div>
          ) : (
            <div className="flex items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-1.5">
                <h3 className="c-text truncate font-display text-base font-bold">
                  {track.title}
                </h3>
                {onRenameTrack && (
                  <button
                    type="button"
                    onClick={() => {
                      setDraftTitle(track.title);
                      setEditing(true);
                    }}
                    className="c-icon-btn shrink-0 rounded-full p-1"
                    title="Edit Track Name"
                  >
                    <Pencil className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
              <span className="c-text-accent shrink-0 text-[11px] font-semibold">
                {track.tempo} BPM
              </span>
            </div>
          )}

          {isMini ? (
            <>
              <div className="flex flex-wrap items-center gap-1 text-[10px]">
                <span className="c-chip rounded-full px-2 py-0.5 font-medium">
                  {track.mood}
                </span>
                <span className="c-pill rounded-full px-2 py-0.5 font-medium">
                  {track.genre}
                </span>
              </div>
              <div className="c-text-muted flex items-center justify-between text-[10px]">
                <span className="c-text-accent font-semibold">{track.tempo} BPM</span>
                <span className="inline-flex items-center gap-1 font-mono">
                  <Clock className="h-2.5 w-2.5" />
                  {formatTime(track.duration)}
                </span>
              </div>
              <p className="c-text-muted line-clamp-1 text-[11px]">
                {track.prompt ||
                  track.structured_prompt?.description ||
                  `Instrumental ${track.genre} soundscape in a ${track.mood.toLowerCase()} atmosphere.`}
              </p>
            </>
          ) : (
            <>
              <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                <span className="c-chip rounded-full px-2.5 py-0.5 font-medium">
                  {track.mood}
                </span>
                <span className="c-pill rounded-full px-2.5 py-0.5 font-medium">
                  {track.genre}
                </span>
                <span className="c-text-muted inline-flex items-center gap-1 ml-auto">
                  <Clock className="h-3 w-3" />
                  {formatTime(track.duration)}
                </span>
              </div>

              <p className="c-text-secondary line-clamp-2 pt-1 text-xs leading-relaxed">
                {track.prompt ||
                  track.structured_prompt?.description ||
                  `Instrumental ${track.genre} soundscape in a ${track.mood.toLowerCase()} atmosphere.`}
              </p>
            </>
          )}
        </div>
      </div>

      {footerBar}
    </motion.div>
  );
}
