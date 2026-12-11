import React, { useEffect, useState } from 'react';
import {
  Check,
  Download,
  Heart,
  Loader2,
  MoreHorizontal,
  Pause,
  Pencil,
  Play,
  Search,
  Sparkles,
  Trash2,
  Wand2,
  X,
} from 'lucide-react';
import {
  ALL_FILTER_GENRES,
  ALL_FILTER_MOODS,
} from '../constants/musicOptions';
import { api } from '../services/api';
import { formatTime } from '../hooks/useAudioPlayer';
import AlbumArtwork from '../components/AlbumArtwork';

export default function ExplorePage({
  user = null,
  tracks = [],
  currentTrack,
  isPlaying,
  onPlayTrack,
  onTogglePlay,
  onToggleFavorite,
  onRenameTrack,
  onDeleteTrack,
  onFindSimilar,
  onEvolveTrack,
  onNavigateLibrary,
}) {
  const [query, setQuery] = useState('');
  const [mood, setMood] = useState('All');
  const [genre, setGenre] = useState('All');
  const [searching, setSearching] = useState(false);
  const [semanticResults, setSemanticResults] = useState(null);

  // Row menu, inline rename, delete confirm state
  const [openMenuTrackId, setOpenMenuTrackId] = useState(null);
  const [renamingTrackId, setRenamingTrackId] = useState(null);
  const [draftTitle, setDraftTitle] = useState('');
  const [savingRename, setSavingRename] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState(null);

  // Close open track action popover when clicking outside
  useEffect(() => {
    if (!openMenuTrackId) return undefined;
    const handleDocClick = (e) => {
      if (!e.target.closest?.('[data-track-menu]')) {
        setOpenMenuTrackId(null);
        setConfirmDeleteId(null);
      }
    };
    window.addEventListener('mousedown', handleDocClick);
    return () => window.removeEventListener('mousedown', handleDocClick);
  }, [openMenuTrackId]);

  const handleSemanticSearch = async (e) => {
    e.preventDefault();
    setSearching(true);
    try {
      const res = await api.getRecommendations({
        prompt: query,
        mood: mood === 'All' ? '' : mood,
        genre: genre === 'All' ? '' : genre,
        limit: 12,
      });
      setSemanticResults(res.data?.recommendations || []);
    } catch {
      setSemanticResults([]);
    } finally {
      setSearching(false);
    }
  };

  const displayedTracks = semanticResults !== null ? semanticResults : tracks;

  const handlePlayOrToggle = (track, list) => {
    if (!track) return;
    if (currentTrack?.id === track.id && onTogglePlay) {
      onTogglePlay();
    } else {
      onPlayTrack(track, list, { autoAdvance: true });
    }
  };

  const submitRename = async (e, track) => {
    e.preventDefault();
    if (!onRenameTrack) return;
    const cleaned = draftTitle.trim();
    if (!cleaned || cleaned === track.title) {
      setRenamingTrackId(null);
      return;
    }
    setSavingRename(true);
    try {
      await onRenameTrack(track, cleaned);
      setRenamingTrackId(null);
    } finally {
      setSavingRename(false);
    }
  };

  const ownerLabel = (user?.username || 'You').toUpperCase();

  return (
    <div className="space-y-7">
      {/* Top Discover Header + Sleek Inline Search & Filter Strip */}
      <div className="flex flex-col gap-4 xl:flex-row xl:items-center xl:justify-between">
        <div>
          <h2 className="c-text font-display text-3xl sm:text-4xl font-bold tracking-tight">
            Discover
          </h2>
          <p className="c-text-muted mt-1 text-xs sm:text-sm">
            Search and play personalized tracks from your sonic universe.
          </p>
        </div>

        <form
          onSubmit={handleSemanticSearch}
          className="c-card flex flex-wrap items-center gap-2 rounded-2xl p-1.5"
        >
          <div className="relative flex-1 min-w-[200px] sm:w-64">
            <Search className="c-text-accent pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search vibe, scene, instrument..."
              className="c-text w-full rounded-xl bg-transparent py-2 pl-8 pr-3 text-xs sm:text-sm placeholder:text-[var(--cadence-text-muted)] focus:outline-none"
            />
          </div>

          <select
            value={mood}
            onChange={(e) => setMood(e.target.value)}
            className="c-input rounded-xl px-2.5 py-2 text-xs"
          >
            <option value="All">All Moods</option>
            {ALL_FILTER_MOODS.map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </select>

          <select
            value={genre}
            onChange={(e) => setGenre(e.target.value)}
            className="c-input rounded-xl px-2.5 py-2 text-xs"
          >
            <option value="All">All Genres</option>
            {ALL_FILTER_GENRES.map((g) => (
              <option key={g} value={g}>
                {g}
              </option>
            ))}
          </select>

          <button
            type="submit"
            disabled={searching}
            className="ns-btn-purple px-3.5 py-2 text-xs rounded-xl"
          >
            {searching ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Sparkles className="h-3.5 w-3.5" />
            )}
            Search
          </button>

          {semanticResults !== null && (
            <button
              type="button"
              onClick={() => {
                setSemanticResults(null);
                setQuery('');
                setMood('All');
                setGenre('All');
              }}
              className="c-text-accent rounded-xl px-2.5 py-2 text-xs font-medium hover:bg-[var(--cadence-hover)]"
            >
              Reset
            </button>
          )}
        </form>
      </div>

      {/* RANKED TRACKLIST (MADE FOR <USER> / MATCHING TRACKS) */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="c-text-accent text-xs font-bold uppercase tracking-[0.18em]">
            {semanticResults !== null
              ? `Matching Tracks (${displayedTracks.length})`
              : `Made For ${ownerLabel}`}
          </h3>
          <div className="flex items-center gap-3">
            <span className="c-text-muted text-xs font-mono">
              {displayedTracks.length} tracks
            </span>
            {onNavigateLibrary && (
              <button
                type="button"
                onClick={onNavigateLibrary}
                className="c-text-secondary text-xs font-medium hover:c-text-accent transition whitespace-nowrap"
              >
                View all
              </button>
            )}
          </div>
        </div>

        {displayedTracks.length === 0 ? (
          <div className="ns-glass c-text-muted p-10 text-center text-sm">
            No tracks match yet. Generate a track or reset filters to explore your catalog.
          </div>
        ) : (
          <div className="space-y-1">
            {displayedTracks.map((track, idx) => {
              const isCurrent = currentTrack?.id === track.id;
              const activePlaying = isCurrent && isPlaying;
              const isRenaming = renamingTrackId === track.id;
              const menuOpen = openMenuTrackId === track.id;

              return (
                <div
                  key={track.id}
                  onClick={() => {
                    if (!isRenaming && !menuOpen) {
                      handlePlayOrToggle(track, displayedTracks);
                    }
                  }}
                  className={`group relative flex items-center gap-3 sm:gap-4 rounded-2xl px-3 sm:px-4 py-2.5 cursor-pointer transition-all duration-150 ${
                    isCurrent
                      ? 'c-chip shadow-sm'
                      : 'border border-transparent hover:bg-[var(--cadence-card)] hover:border-[var(--cadence-border)]'
                  }`}
                >
                  {/* Rank Number */}
                  <span
                    className={`w-7 shrink-0 font-mono text-xs sm:text-sm font-semibold ${
                      isCurrent ? 'c-text-accent' : 'c-text-muted group-hover:c-text'
                    }`}
                  >
                    #{idx + 1}
                  </span>

                  {/* Thumbnail + Hover Play Overlay */}
                  <div className="relative shrink-0">
                    <AlbumArtwork track={track} size="xs" isPlaying={activePlaying} />
                    <div
                      className={`absolute inset-0 flex items-center justify-center rounded-xl bg-[#050914]/65 transition-opacity ${
                        activePlaying ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
                      }`}
                    >
                      {activePlaying ? (
                        <Pause className="h-4 w-4 text-[#B8DEB0]" />
                      ) : (
                        <Play className="h-4 w-4 text-white translate-x-[1px]" />
                      )}
                    </div>
                  </div>

                  {/* Title & Genre/Mood Subtitle */}
                  <div className="min-w-0 flex-1">
                    {isRenaming ? (
                      <form
                        onSubmit={(e) => submitRename(e, track)}
                        onClick={(e) => e.stopPropagation()}
                        className="flex items-center gap-1.5"
                      >
                        <input
                          type="text"
                          autoFocus
                          maxLength={100}
                          value={draftTitle}
                          onChange={(e) => setDraftTitle(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Escape') setRenamingTrackId(null);
                          }}
                          className="c-input min-w-0 flex-1 rounded-lg px-2.5 py-1 text-xs font-semibold"
                        />
                        <button
                          type="submit"
                          disabled={savingRename}
                          className="rounded-lg bg-[#2B4C38] dark:bg-[#9CC98E] p-1 text-white dark:text-[#050914]"
                        >
                          <Check className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setRenamingTrackId(null)}
                          className="c-pill rounded-lg p-1"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </form>
                    ) : (
                      <>
                        <p
                          className={`truncate text-sm font-semibold ${
                            isCurrent ? 'c-text-accent' : 'c-text'
                          }`}
                        >
                          {track.title}
                        </p>
                        <p className="c-text-muted truncate text-xs">
                          {track.genre} • {track.mood}
                        </p>
                      </>
                    )}
                  </div>

                  {/* Middle Metadata Column */}
                  <div className="c-text-muted hidden md:block w-52 shrink-0 truncate text-xs">
                    {(track.instruments || []).slice(0, 3).join(', ') || 'Instrumental'} •{' '}
                    <span className="font-mono">{track.tempo} BPM</span>
                  </div>

                  {/* Duration */}
                  <span className="c-text-muted w-12 shrink-0 text-right font-mono text-xs">
                    {formatTime(track.duration)}
                  </span>

                  {/* Favorite Heart Button */}
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onToggleFavorite?.(track);
                    }}
                    title={track.is_favorite ? 'Remove from Liked' : 'Save to Liked'}
                    className={`p-1.5 rounded-full transition ${
                      track.is_favorite ? 'c-text-accent' : 'c-icon-btn'
                    }`}
                  >
                    <Heart
                      className="h-4 w-4"
                      fill={track.is_favorite ? 'currentColor' : 'none'}
                    />
                  </button>

                  {/* Three-Dots Action Menu */}
                  <div className="relative shrink-0" data-track-menu>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setConfirmDeleteId(null);
                        setOpenMenuTrackId((prev) =>
                          prev === track.id ? null : track.id
                        );
                      }}
                      title="Track actions"
                      className="c-icon-btn p-1.5 rounded-full"
                    >
                      <MoreHorizontal className="h-4 w-4" />
                    </button>

                    {menuOpen && (
                      <div
                        onClick={(e) => e.stopPropagation()}
                        className="c-card absolute right-0 top-9 z-40 w-48 rounded-xl p-1.5 space-y-0.5"
                      >
                        {onFindSimilar && (
                          <button
                            type="button"
                            onClick={() => {
                              setOpenMenuTrackId(null);
                              onFindSimilar(track);
                            }}
                            className="c-text flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs hover:bg-[var(--cadence-hover)]"
                          >
                            <Sparkles className="c-text-accent h-3.5 w-3.5" />
                            Find Similar
                          </button>
                        )}
                        {onEvolveTrack && (
                          <button
                            type="button"
                            onClick={() => {
                              setOpenMenuTrackId(null);
                              onEvolveTrack(track);
                            }}
                            className="c-text flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs hover:bg-[var(--cadence-hover)]"
                          >
                            <Wand2 className="c-text-accent h-3.5 w-3.5" />
                            Evolve in Studio
                          </button>
                        )}
                        {onRenameTrack && (
                          <button
                            type="button"
                            onClick={() => {
                              setOpenMenuTrackId(null);
                              setDraftTitle(track.title);
                              setRenamingTrackId(track.id);
                            }}
                            className="c-text flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs hover:bg-[var(--cadence-hover)]"
                          >
                            <Pencil className="c-text-muted h-3.5 w-3.5" />
                            Rename Track
                          </button>
                        )}
                        <a
                          href={api.getDownloadUrl(track)}
                          download
                          onClick={() => setOpenMenuTrackId(null)}
                          className="c-text flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs hover:bg-[var(--cadence-hover)]"
                        >
                          <Download className="c-text-muted h-3.5 w-3.5" />
                          Download WAV
                        </a>
                        {onDeleteTrack && (
                          confirmDeleteId === track.id ? (
                            <div className="c-danger-box flex items-center justify-between gap-1 rounded-lg px-2.5 py-1.5 text-xs">
                              <span>Delete?</span>
                              <div className="flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setOpenMenuTrackId(null);
                                    setConfirmDeleteId(null);
                                    onDeleteTrack(track);
                                  }}
                                  className="rounded bg-rose-600 px-2 py-0.5 text-[11px] font-bold text-white"
                                >
                                  Yes
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteId(null)}
                                  className="c-pill rounded px-2 py-0.5 text-[11px]"
                                >
                                  No
                                </button>
                              </div>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(track.id)}
                              className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs text-[#B91C1C] dark:text-rose-300 hover:bg-rose-500/15"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                              Delete Track
                            </button>
                          )
                        )}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
