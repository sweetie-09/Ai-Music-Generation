import React, { useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import {
  Check,
  Disc3,
  Download,
  Heart,
  History,
  ImagePlus,
  Library,
  Loader2,
  Pencil,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
  Wand2,
  X,
} from 'lucide-react';
import { ALL_FILTER_GENRES, ALL_FILTER_MOODS } from '../constants/musicOptions';
import { api } from '../services/api';
import { formatTime } from '../hooks/useAudioPlayer';
import VinylAlbumWall from '../components/VinylAlbumWall';
import VinylMusicShelf from '../components/VinylMusicShelf';

const RECENT_KEY = 'ns_recently_played_ids';

function loadRecentIds() {
  try {
    const raw = JSON.parse(localStorage.getItem(RECENT_KEY) || '[]');
    return Array.isArray(raw) ? raw.map(Number) : [];
  } catch {
    return [];
  }
}

export default function LibraryPage({
  tracks = [],
  favoritesOnlyDefault = false,
  currentTrack,
  isPlaying,
  onPlayTrack,
  onTogglePlay,
  onToggleFavorite,
  onRenameTrack,
  onDeleteTrack,
  onFindSimilar,
  onEvolveTrack,
  onRegenerateCover,
  onUploadCover,
  onNavigateCreate,
}) {
  const [search, setSearch] = useState('');
  const [moodFilter, setMoodFilter] = useState('All');
  const [genreFilter, setGenreFilter] = useState('All');
  const [sortBy, setSortBy] = useState('newest');
  const [uploadingCover, setUploadingCover] = useState(false);
  const coverInputRef = useRef(null);
  const [collectionTab, setCollectionTab] = useState(
    favoritesOnlyDefault ? 'favorites' : 'all'
  ); // 'all' | 'favorites' | 'recent'
  const [recentIds, setRecentIds] = useState(() => loadRecentIds());

  const [selectedTrackId, setSelectedTrackId] = useState(
    () => currentTrack?.id || tracks[0]?.id || null
  );

  // Inline rename & 2-step delete confirmation state for selected album
  const [editingTitle, setEditingTitle] = useState(false);
  const [draftTitle, setDraftTitle] = useState('');
  const [savingTitle, setSavingTitle] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  useEffect(() => {
    setCollectionTab(favoritesOnlyDefault ? 'favorites' : 'all');
  }, [favoritesOnlyDefault]);

  // Track recently played IDs whenever currentTrack updates
  useEffect(() => {
    if (!currentTrack?.id) return;
    const tid = Number(currentTrack.id);
    setRecentIds((prev) => {
      const next = [tid, ...prev.filter((id) => id !== tid)].slice(0, 30);
      try {
        localStorage.setItem(RECENT_KEY, JSON.stringify(next));
      } catch {
        // ignore storage errors
      }
      return next;
    });
    setSelectedTrackId(tid);
  }, [currentTrack?.id]);

  const likedCount = useMemo(
    () => tracks.filter((t) => t.is_favorite).length,
    [tracks]
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = tracks.filter((t) => {
      if (collectionTab === 'favorites' && !t.is_favorite) return false;
      if (collectionTab === 'recent' && !recentIds.includes(Number(t.id))) return false;
      if (moodFilter !== 'All' && t.mood !== moodFilter) return false;
      if (genreFilter !== 'All' && t.genre !== genreFilter) return false;
      if (!q) return true;
      const haystack = [
        t.title,
        t.mood,
        t.genre,
        t.prompt,
        ...(t.instruments || []),
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });

    const sorted = [...list];
    if (collectionTab === 'recent') {
      sorted.sort(
        (a, b) => recentIds.indexOf(Number(a.id)) - recentIds.indexOf(Number(b.id))
      );
    } else if (sortBy === 'oldest') {
      sorted.sort((a, b) => a.created_at.localeCompare(b.created_at));
    } else if (sortBy === 'title') {
      sorted.sort((a, b) => a.title.localeCompare(b.title));
    } else if (sortBy === 'tempo') {
      sorted.sort((a, b) => b.tempo - a.tempo);
    } else {
      sorted.sort((a, b) => b.created_at.localeCompare(a.created_at));
    }
    return sorted;
  }, [tracks, collectionTab, recentIds, moodFilter, genreFilter, search, sortBy]);

  // Keep selectedTrack valid inside filtered view
  const selectedTrack = useMemo(() => {
    if (filtered.length === 0) return null;
    return (
      filtered.find((t) => Number(t.id) === Number(selectedTrackId)) ||
      filtered[0]
    );
  }, [filtered, selectedTrackId]);

  useEffect(() => {
    setEditingTitle(false);
    setConfirmDelete(false);
    if (selectedTrack) {
      setDraftTitle(selectedTrack.title);
    }
  }, [selectedTrack?.id]);

  const handlePlayAlbum = (track) => {
    if (!track) return;
    setSelectedTrackId(track.id);
    if (currentTrack?.id === track.id && onTogglePlay) {
      onTogglePlay();
    } else {
      onPlayTrack(track, filtered, { autoAdvance: true });
    }
  };

  const handleSaveRename = async (e) => {
    e?.preventDefault();
    if (!selectedTrack || !onRenameTrack) return;
    const cleaned = draftTitle.trim();
    if (!cleaned || cleaned === selectedTrack.title) {
      setEditingTitle(false);
      setDraftTitle(selectedTrack.title);
      return;
    }
    setSavingTitle(true);
    try {
      await onRenameTrack(selectedTrack, cleaned);
      setEditingTitle(false);
    } finally {
      setSavingTitle(false);
    }
  };

  return (
    <div className="ns-glass relative -mt-2 p-3.5 sm:p-4 overflow-hidden space-y-2">
      {/* Compact Single-Row Header: Title | Collection Pills */}
      <div className="relative z-10 flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
        <div className="flex items-center gap-2.5">
          {collectionTab === 'favorites' ? (
            <Heart className="c-text-accent h-5 w-5" fill="currentColor" />
          ) : (
            <Library className="c-text-accent h-5 w-5" />
          )}
          <h2 className="c-text font-display text-lg sm:text-xl font-bold">
            {collectionTab === 'favorites'
              ? 'Liked Songs'
              : collectionTab === 'recent'
              ? 'Recently Played'
              : 'Your Vinyl Collection'}
          </h2>
          <span className="c-chip rounded-full px-2 py-0.5 text-[11px] font-mono">
            {filtered.length}
          </span>
        </div>

        {/* All | Liked Songs | Recently Played Tabs */}
        <div className="c-surface-soft inline-flex flex-wrap items-center gap-1.5 rounded-full p-1 self-start lg:self-auto">
          <button
            type="button"
            onClick={() => setCollectionTab('all')}
            className={`rounded-full px-3.5 py-1.5 text-xs font-semibold transition ${
              collectionTab === 'all'
                ? 'bg-[#2B4C38] dark:bg-[#9CC98E] text-white dark:text-[#050914]'
                : 'c-text-muted hover:c-text'
            }`}
          >
            All ({tracks.length})
          </button>
          <button
            type="button"
            onClick={() => setCollectionTab('favorites')}
            className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold transition ${
              collectionTab === 'favorites'
                ? 'bg-[#2B4C38] dark:bg-[#9CC98E] text-white dark:text-[#050914]'
                : 'c-text-muted hover:c-text'
            }`}
          >
            <Heart
              className="h-3 w-3"
              fill={collectionTab === 'favorites' ? 'currentColor' : 'none'}
            />
            Liked ({likedCount})
          </button>
          <button
            type="button"
            onClick={() => setCollectionTab('recent')}
            className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold transition ${
              collectionTab === 'recent'
                ? 'bg-[#2B4C38] dark:bg-[#9CC98E] text-white dark:text-[#050914]'
                : 'c-text-muted hover:c-text'
            }`}
          >
            <History className="h-3 w-3" />
            Recently Played
          </button>
        </div>
      </div>

      {/* Compact Search, Filter & Selected-Album Utilities Bar */}
      <div className="c-surface-soft relative z-10 flex flex-wrap items-center gap-2 rounded-xl p-2">
        <div className="relative flex-1 min-w-[160px]">
          <Search className="c-text-accent pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search albums, moods..."
            className="c-input w-full rounded-lg py-1.5 pl-8 pr-2.5 text-xs"
          />
        </div>

        <select
          value={moodFilter}
          onChange={(e) => setMoodFilter(e.target.value)}
          className="c-input rounded-lg px-2.5 py-1.5 text-xs"
        >
          <option value="All">All Moods</option>
          {ALL_FILTER_MOODS.map((m) => (
            <option key={m} value={m}>
              {m}
            </option>
          ))}
        </select>

        <select
          value={genreFilter}
          onChange={(e) => setGenreFilter(e.target.value)}
          className="c-input rounded-lg px-2.5 py-1.5 text-xs"
        >
          <option value="All">All Genres</option>
          {ALL_FILTER_GENRES.map((g) => (
            <option key={g} value={g}>
              {g}
            </option>
          ))}
        </select>

        <select
          value={sortBy}
          onChange={(e) => setSortBy(e.target.value)}
          className="c-input rounded-lg px-2.5 py-1.5 text-xs"
        >
          <option value="newest">Recently Generated</option>
          <option value="oldest">Oldest First</option>
          <option value="title">Title (A–Z)</option>
          <option value="tempo">Tempo (High–Low)</option>
        </select>

        {selectedTrack && (
          <div className="c-divider flex items-center gap-1 border-l pl-2 ml-auto">
            <button
              type="button"
              onClick={() => onToggleFavorite?.(selectedTrack)}
              className={`p-1.5 rounded-lg border transition ${
                selectedTrack.is_favorite ? 'c-chip' : 'c-pill'
              }`}
              title="Toggle Favorite"
            >
              <Heart
                className="w-3.5 h-3.5"
                fill={selectedTrack.is_favorite ? 'currentColor' : 'none'}
              />
            </button>

            {onRenameTrack && (
              <button
                type="button"
                onClick={() => {
                  setDraftTitle(selectedTrack.title);
                  setEditingTitle(true);
                }}
                className="c-pill p-1.5 rounded-lg"
                title="Rename Album"
              >
                <Pencil className="w-3.5 h-3.5" />
              </button>
            )}

            {onFindSimilar && (
              <button
                type="button"
                onClick={() => onFindSimilar(selectedTrack)}
                className="c-pill p-1.5 rounded-lg"
                title="Find Similar Tracks"
              >
                <Sparkles className="w-3.5 h-3.5" />
              </button>
            )}

            {onEvolveTrack && (
              <button
                type="button"
                onClick={() => onEvolveTrack(selectedTrack)}
                className="c-pill p-1.5 rounded-lg"
                title="Evolve Track in Studio"
              >
                <Wand2 className="w-3.5 h-3.5" />
              </button>
            )}

            {onRegenerateCover && (
              <button
                type="button"
                onClick={() => onRegenerateCover(selectedTrack).catch(() => {})}
                disabled={selectedTrack.cover_status === 'generating' || uploadingCover}
                className="c-pill p-1.5 rounded-lg disabled:opacity-50"
                title="Regenerate Cover Artwork"
              >
                {selectedTrack.cover_status === 'generating' ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <RefreshCw className="w-3.5 h-3.5" />
                )}
              </button>
            )}

            {onUploadCover && (
              <>
                <button
                  type="button"
                  onClick={() => coverInputRef.current?.click()}
                  disabled={uploadingCover}
                  className="c-pill p-1.5 rounded-lg disabled:opacity-50"
                  title="Upload Custom Cover"
                >
                  <ImagePlus className="w-3.5 h-3.5" />
                </button>
                <input
                  ref={coverInputRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/gif"
                  className="hidden"
                  onChange={async (e) => {
                    const file = e.target.files?.[0];
                    e.target.value = '';
                    if (!file) return;
                    setUploadingCover(true);
                    try {
                      await onUploadCover(selectedTrack, file);
                    } finally {
                      setUploadingCover(false);
                    }
                  }}
                />
              </>
            )}

            <a
              href={api.getDownloadUrl(selectedTrack)}
              download
              className="c-pill p-1.5 rounded-lg"
              title="Download WAV"
            >
              <Download className="w-3.5 h-3.5" />
            </a>

            {onDeleteTrack &&
              (confirmDelete ? (
                <div className="c-danger-box flex items-center gap-1 rounded-lg px-1.5 py-0.5">
                  <button
                    type="button"
                    onClick={() => {
                      setConfirmDelete(false);
                      onDeleteTrack(selectedTrack);
                    }}
                    className="p-0.5 hover:opacity-80"
                    title="Confirm Delete"
                  >
                    <Check className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmDelete(false)}
                    className="c-icon-btn p-0.5"
                    title="Cancel"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmDelete(true)}
                  className="c-pill p-1.5 rounded-lg hover:text-[#B91C1C] dark:hover:text-rose-400"
                  title="Delete Track"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              ))}
          </div>
        )}
      </div>

      {/* Empty Collection State */}
      {filtered.length === 0 ? (
        <div className="c-surface-soft relative z-10 rounded-3xl p-12 text-center space-y-3">
          <Disc3 className="c-text-accent mx-auto h-10 w-10" />
          <p className="c-text-muted text-sm">
            {collectionTab === 'favorites'
              ? 'No liked records yet. Tap the heart icon on any album to add it to your vault.'
              : collectionTab === 'recent'
              ? 'No recently played records yet. Select any vinyl to spin it.'
              : 'No albums match your current filters.'}
          </p>
          <button
            type="button"
            onClick={
              collectionTab !== 'all' ? () => setCollectionTab('all') : onNavigateCreate
            }
            className="ns-btn-purple text-xs px-5 py-2"
          >
            {collectionTab !== 'all' ? 'Show Full Collection' : 'Create AI Track'}
          </button>
        </div>
      ) : (
        <div className="relative z-10 space-y-2">
          {/* 3D ALBUM WALL CAROUSEL */}
          <VinylAlbumWall
            tracks={filtered}
            selectedTrack={selectedTrack}
            currentTrack={currentTrack}
            isPlaying={isPlaying}
            onSelectTrack={(t) => setSelectedTrackId(t.id)}
            onPlayTrack={handlePlayAlbum}
          />

          {/* PURE CENTERED ALBUM CAPTION */}
          {selectedTrack && (
            <motion.div
              key={`details-${selectedTrack.id}`}
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ duration: 0.15 }}
              className="flex flex-col items-center justify-center text-center px-2"
            >
              {editingTitle ? (
                <form
                  onSubmit={handleSaveRename}
                  className="flex items-center justify-center gap-1.5"
                >
                  <input
                    type="text"
                    autoFocus
                    maxLength={100}
                    value={draftTitle}
                    onChange={(e) => setDraftTitle(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Escape') {
                        setEditingTitle(false);
                        setDraftTitle(selectedTrack.title);
                      }
                    }}
                    className="c-input min-w-0 max-w-xs rounded-lg px-2.5 py-0.5 text-xs font-semibold"
                  />
                  <button
                    type="submit"
                    disabled={savingTitle}
                    className="rounded-lg bg-[#2B4C38] dark:bg-[#9CC98E] p-1 text-white dark:text-[#050914]"
                  >
                    <Check className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setEditingTitle(false);
                      setDraftTitle(selectedTrack.title);
                    }}
                    className="c-pill rounded-lg p-1"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </form>
              ) : (
                <h3 className="c-text text-sm font-bold truncate max-w-md">
                  {selectedTrack.title}
                </h3>
              )}

              <p className="c-text-muted text-[11px] truncate max-w-md">
                <span className="c-text-accent font-semibold">{selectedTrack.genre}</span>
                {' · '}
                <span className="c-text-secondary font-medium">{selectedTrack.mood}</span>
                {' · '}
                <span className="font-mono">{selectedTrack.tempo} BPM</span>
                {' · '}
                <span className="font-mono">{formatTime(selectedTrack.duration)}</span>
              </p>
            </motion.div>
          )}

          {/* BOTTOM INTERACTIVE VINYL SPINE SHELF */}
          <VinylMusicShelf
            tracks={filtered}
            selectedTrack={selectedTrack}
            currentTrack={currentTrack}
            isPlaying={isPlaying}
            onSelectAndPlay={handlePlayAlbum}
          />
        </div>
      )}
    </div>
  );
}
