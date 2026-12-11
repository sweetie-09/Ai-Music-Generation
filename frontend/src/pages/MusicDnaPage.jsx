import React, { useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import { Activity, Disc3, Flame, Gauge, Music, Sparkles, Wand2 } from 'lucide-react';
import AlbumArtwork from '../components/AlbumArtwork';

export default function MusicDnaPage({ tracks, onEvolveTrack, onPlayTrack }) {
  const [selectedId, setSelectedId] = useState(null);

  const analytics = useMemo(() => {
    const total = tracks.length;
    if (total === 0) {
      return {
        avgBpm: 0,
        avgEnergy: 0,
        moods: [],
        genres: [],
        instruments: [],
      };
    }

    const moodCounts = {};
    const genreCounts = {};
    const instCounts = {};
    let bpmSum = 0;
    let energySum = 0;

    tracks.forEach((t) => {
      moodCounts[t.mood] = (moodCounts[t.mood] || 0) + 1;
      genreCounts[t.genre] = (genreCounts[t.genre] || 0) + 1;
      (t.instruments || []).forEach((inst) => {
        instCounts[inst] = (instCounts[inst] || 0) + 1;
      });
      bpmSum += Number(t.tempo || 90);
      energySum += Number(t.structured_prompt?.energy_level || 0.55);
    });

    const toSorted = (obj) =>
      Object.entries(obj)
        .map(([name, count]) => ({
          name,
          count,
          pct: Math.round((count / total) * 100),
        }))
        .sort((a, b) => b.count - a.count);

    return {
      avgBpm: Math.round(bpmSum / total),
      avgEnergy: Math.round((energySum / total) * 100),
      moods: toSorted(moodCounts),
      genres: toSorted(genreCounts),
      instruments: toSorted(instCounts),
    };
  }, [tracks]);

  const inspected =
    tracks.find((t) => t.id === selectedId) || tracks[0] || null;
  const inspectedEnergy = Math.round(
    Number(inspected?.structured_prompt?.energy_level || 0.58) * 100
  );

  return (
    <div className="space-y-8">
      <div>
        <span className="c-text-accent text-xs font-semibold uppercase tracking-[0.22em]">
          Sonic Telemetry
        </span>
        <h2 className="c-text mt-1 flex items-center gap-2.5 font-display text-2xl font-bold sm:text-4xl">
          <Activity className="c-text-accent h-7 w-7" />
          Music DNA
        </h2>
        <p className="c-text-muted mt-1 text-sm">
          Interactive breakdown of mood intensity, energy, BPM, genres, and instrument distribution.
        </p>
      </div>

      {tracks.length === 0 ? (
        <div className="ns-glass p-12 text-center space-y-3">
          <Disc3 className="c-text-accent mx-auto h-10 w-10" />
          <p className="c-text font-display text-lg font-bold">
            Your Music DNA profile awaits your first track
          </p>
          <p className="c-text-muted text-xs">
            Generate instrumental compositions in the studio to visualize your sonic signature.
          </p>
        </div>
      ) : (
        <>
          {/* Key DNA Metrics */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div className="ns-glass p-5">
              <div className="c-text-muted flex items-center justify-between text-xs">
                <span>Average Energy</span>
                <Flame className="c-text-accent h-4 w-4" />
              </div>
              <p className="c-text mt-2 font-display text-3xl font-bold">
                {analytics.avgEnergy}%
              </p>
              <div className="c-progress-track mt-3 h-2 w-full rounded-full overflow-hidden">
                <motion.div
                  initial={{ width: 0 }}
                  animate={{ width: `${analytics.avgEnergy}%` }}
                  className="h-full rounded-full bg-[#2B4C38] dark:bg-[#9CC98E]"
                />
              </div>
            </div>

            <div className="ns-glass p-5">
              <div className="c-text-muted flex items-center justify-between text-xs">
                <span>Average Tempo</span>
                <Gauge className="c-text-accent h-4 w-4" />
              </div>
              <p className="c-text mt-2 font-display text-3xl font-bold">
                {analytics.avgBpm} BPM
              </p>
              <p className="c-text-muted mt-2 text-xs">
                Across {tracks.length} generated compositions
              </p>
            </div>

            <div className="ns-glass p-5">
              <div className="c-text-muted flex items-center justify-between text-xs">
                <span>Dominant Vibe</span>
                <Music className="c-text-accent h-4 w-4" />
              </div>
              <p className="c-text mt-2 font-display text-2xl font-bold">
                {analytics.moods[0]?.name || '—'} • {analytics.genres[0]?.name || '—'}
              </p>
              <p className="c-text-muted mt-2 text-xs">
                Signature mood & genre pairing
              </p>
            </div>
          </div>

          {/* Mood, Genre, Instrument Distributions */}
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
            <div className="ns-glass p-5 space-y-4">
              <h3 className="c-text font-display text-base font-bold">
                Mood Intensity
              </h3>
              <div className="space-y-3">
                {analytics.moods.map((m) => (
                  <div key={m.name} className="space-y-1">
                    <div className="flex justify-between text-xs">
                      <span className="c-text font-medium">{m.name}</span>
                      <span className="c-text-accent font-semibold">{m.pct}%</span>
                    </div>
                    <div className="c-progress-track h-2 rounded-full overflow-hidden">
                      <motion.div
                        initial={{ width: 0 }}
                        animate={{ width: `${m.pct}%` }}
                        className="h-full rounded-full bg-[#2B4C38] dark:bg-[#4B7758]"
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="ns-glass p-5 space-y-4">
              <h3 className="c-text font-display text-base font-bold">
                Genre Distribution
              </h3>
              <div className="space-y-3">
                {analytics.genres.map((g) => (
                  <div key={g.name} className="space-y-1">
                    <div className="flex justify-between text-xs">
                      <span className="c-text font-medium">{g.name}</span>
                      <span className="c-text-accent font-semibold">{g.pct}%</span>
                    </div>
                    <div className="c-progress-track h-2 rounded-full overflow-hidden">
                      <motion.div
                        initial={{ width: 0 }}
                        animate={{ width: `${g.pct}%` }}
                        className="h-full rounded-full bg-[#4A7557] dark:bg-[#9CC98E]"
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="ns-glass p-5 space-y-4">
              <h3 className="c-text font-display text-base font-bold">
                Instrument Palette
              </h3>
              <div className="space-y-3">
                {analytics.instruments.map((inst) => (
                  <div key={inst.name} className="space-y-1">
                    <div className="flex justify-between text-xs">
                      <span className="c-text font-medium">{inst.name}</span>
                      <span className="c-text-muted">{inst.count} tracks</span>
                    </div>
                    <div className="c-progress-track h-2 rounded-full overflow-hidden">
                      <motion.div
                        initial={{ width: 0 }}
                        animate={{ width: `${Math.min(100, inst.pct)}%` }}
                        className="h-full rounded-full bg-[#2B4C38] dark:bg-[#9CC98E]"
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Per-Track DNA Inspector */}
          {inspected && (
            <div className="ns-glass p-6 space-y-5">
              <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
                <h3 className="c-text flex items-center gap-2 font-display text-lg font-bold">
                  <Sparkles className="c-text-accent h-5 w-5" />
                  Track DNA Inspector
                </h3>
                <select
                  value={inspected.id}
                  onChange={(e) => setSelectedId(Number(e.target.value))}
                  className="c-input rounded-xl px-3 py-2 text-sm"
                >
                  {tracks.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.title}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-1 gap-6 md:grid-cols-12 items-center">
                <div className="md:col-span-3 flex justify-center">
                  <AlbumArtwork track={inspected} size="md" />
                </div>
                <div className="md:col-span-9 space-y-4">
                  <div>
                    <h4 className="c-text font-display text-xl font-bold">
                      {inspected.title}
                    </h4>
                    <p className="c-text-muted text-xs">
                      {inspected.mood} • {inspected.genre} • {inspected.tempo} BPM •{' '}
                      Key: {inspected.structured_prompt?.musical_key || 'C Major'}
                    </p>
                  </div>

                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 text-xs">
                    <div className="c-surface-soft rounded-xl p-3">
                      <span className="c-text-muted">Energy Level</span>
                      <p className="c-text-accent mt-1 font-display text-base font-bold">
                        {inspectedEnergy}%
                      </p>
                    </div>
                    <div className="c-surface-soft rounded-xl p-3">
                      <span className="c-text-muted">Chord Map</span>
                      <p className="c-text-accent mt-1 font-semibold truncate">
                        {inspected.structured_prompt?.chord_progression || 'I - V - vi - IV'}
                      </p>
                    </div>
                    <div className="c-surface-soft rounded-xl p-3 col-span-2">
                      <span className="c-text-muted">Arrangement Structure</span>
                      <p className="c-text mt-1 font-medium truncate">
                        {(inspected.structured_prompt?.structure || ['Intro', 'Main', 'Outro']).join(' → ')}
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-2.5">
                    <button
                      type="button"
                      onClick={() => onPlayTrack(inspected, tracks)}
                      className="ns-btn-yellow px-5 py-2 text-xs"
                    >
                      Play Track
                    </button>
                    <button
                      type="button"
                      onClick={() => onEvolveTrack(inspected)}
                      className="ns-btn-purple px-5 py-2 text-xs"
                    >
                      <Wand2 className="h-3.5 w-3.5" />
                      Evolve This DNA
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
