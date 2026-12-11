import React, { useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import {
  Check,
  Clapperboard,
  Cpu,
  Dna,
  Download,
  Heart,
  HeartHandshake,
  ImagePlus,
  Loader2,
  Pause,
  Pencil,
  Play,
  RefreshCw,
  Sliders,
  Sparkles,
  Wand2,
  X,
} from 'lucide-react';
import {
  DURATION_OPTIONS,
  EMOTION_EXAMPLES,
  GENRES,
  INSTRUMENTS,
  MOODS,
  SCENE_EXAMPLES,
  buildSurpriseConfig,
} from '../constants/musicOptions';
import { api } from '../services/api';
import AlbumArtwork from '../components/AlbumArtwork';
import AudioWaveformCanvas from '../components/AudioWaveformCanvas';

const STUDIO_MODES = [
  { id: 'studio', label: 'Creation Studio', icon: Sliders },
  { id: 'emotion', label: 'Emotion-to-Music', icon: HeartHandshake },
  { id: 'scene', label: 'Scene-to-Music', icon: Clapperboard },
  { id: 'evolution', label: 'AI Music Evolution', icon: Dna },
];

export default function CreateMusicPage({
  tracks = [],
  prefillConfig,
  onClearPrefill,
  onGenerated,
  onStartBackgroundJob,
  activeGenJob = null,
  globalLastResult = null,
  currentTrack,
  isPlaying,
  analyserNode,
  theme = 'dark',
  onPlayTrack,
  onToggleFavorite,
  onRenameTrack,
  onRegenerateCover,
  onUploadCover,
}) {
  const [studioMode, setStudioMode] = useState('studio');
  const [uploadingCover, setUploadingCover] = useState(false);
  const coverInputRef = useRef(null);
  const [mood, setMood] = useState('Dreamy');
  const [genre, setGenre] = useState('Lo-Fi');
  const [tempo, setTempo] = useState(85);
  const [tempoManuallySet, setTempoManuallySet] = useState(false);
  const [instruments, setInstruments] = useState(['Piano', 'Drums', 'Bass']);
  const [duration, setDuration] = useState(30);
  const [prompt, setPrompt] = useState('');

  const [emotionInput, setEmotionInput] = useState(EMOTION_EXAMPLES[0]);
  const [sceneInput, setSceneInput] = useState(SCENE_EXAMPLES[0]);
  const [evolveTrackId, setEvolveTrackId] = useState('');
  const [evolveNote, setEvolveNote] = useState('Make it warmer and more atmospheric');

  const [generating, setGenerating] = useState(false);
  const [stageText, setStageText] = useState('');
  const [error, setError] = useState('');
  const [lastResult, setLastResult] = useState(null);
  const [renamingResult, setRenamingResult] = useState(false);
  const [resultDraftTitle, setResultDraftTitle] = useState('');

  useEffect(() => {
    if (globalLastResult) {
      setLastResult(globalLastResult);
    }
  }, [globalLastResult]);

  useEffect(() => {
    if (activeGenJob && ['queued', 'running'].includes(activeGenJob.status)) {
      setGenerating(true);
      const pct = Number(activeGenJob.progress || 0);
      setStageText(
        `${activeGenJob.stage || 'Composing instrumental music...'} (${pct}%)`
      );
    } else if (activeGenJob && activeGenJob.status === 'failed') {
      setGenerating(false);
      setStageText('');
      if (activeGenJob.error_message) setError(activeGenJob.error_message);
    } else if (activeGenJob && activeGenJob.status === 'completed') {
      setGenerating(false);
      setStageText('');
    }
  }, [activeGenJob]);

  useEffect(() => {
    if (!evolveTrackId && tracks.length > 0) {
      setEvolveTrackId(String(tracks[0].id));
    }
  }, [tracks, evolveTrackId]);

  useEffect(() => {
    if (!prefillConfig) return;
    if (prefillConfig.mode) setStudioMode(prefillConfig.mode);
    if (prefillConfig.evolveTrackId) setEvolveTrackId(String(prefillConfig.evolveTrackId));
    if (prefillConfig.mood) setMood(prefillConfig.mood);
    if (prefillConfig.genre) setGenre(prefillConfig.genre);
    if (prefillConfig.tempo) setTempo(Number(prefillConfig.tempo));
    if (Array.isArray(prefillConfig.instruments) && prefillConfig.instruments.length) {
      setInstruments(prefillConfig.instruments);
    }
    if (prefillConfig.duration) setDuration(Number(prefillConfig.duration));
    if (typeof prefillConfig.prompt === 'string') setPrompt(prefillConfig.prompt);
    onClearPrefill?.();
  }, [prefillConfig, onClearPrefill]);

  const toggleInstrument = (inst) => {
    setInstruments((prev) => {
      if (prev.includes(inst)) {
        return prev.length > 1 ? prev.filter((i) => i !== inst) : prev;
      }
      return [...prev, inst];
    });
  };

  const handleGenreSelect = (g) => {
    setGenre(g.id);
    if (g.defaultBpm && !tempoManuallySet) setTempo(g.defaultBpm);
  };

  const handleSelectEvolveTrack = (tid) => {
    setEvolveTrackId(tid);
    const found = tracks.find((t) => String(t.id) === String(tid));
    if (found) {
      setMood(found.mood || 'Dreamy');
      setGenre(found.genre || 'Lo-Fi');
      setTempo(found.tempo || 90);
      if (Array.isArray(found.instruments) && found.instruments.length) {
        setInstruments(found.instruments);
      }
      setDuration(Math.min(180, Math.max(15, found.duration || 30)));
    }
  };

  const runGeneration = async (payload) => {
    setError('');
    setGenerating(true);
    setStageText('Queuing AI composition job...');

    if (onStartBackgroundJob) {
      try {
        const resultData = await onStartBackgroundJob(payload);
        if (resultData) {
          setLastResult(resultData);
        }
      } catch (err) {
        setError(err.message || 'Music generation failed.');
      } finally {
        setGenerating(false);
        setStageText('');
      }
      return;
    }

    const t1 = setTimeout(() => {
      setStageText('Synthesizing multi-instrument arrangement...');
    }, 1000);
    const t2 = setTimeout(() => {
      setStageText('Finalizing your custom audio track...');
    }, 2200);

    try {
      const res = await api.generateMusic(payload);
      setLastResult(res.data);
      if (res.data?.track) {
        onGenerated?.(res.data.track);
        onPlayTrack(res.data.track, [
          res.data.track,
          ...(res.data.recommendations || []),
        ]);
      }
    } catch (err) {
      setError(err.message || 'Music generation failed.');
    } finally {
      clearTimeout(t1);
      clearTimeout(t2);
      setGenerating(false);
      setStageText('');
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (studioMode === 'emotion') {
      await runGeneration({
        duration: Number(duration),
        prompt: `Emotional feeling to translate into instrumental music: ${emotionInput}`,
        interpret_from_prompt: true,
      });
      return;
    }

    if (studioMode === 'scene') {
      await runGeneration({
        duration: Number(duration),
        prompt: `Visual scene soundtrack instrumental: ${sceneInput}`,
        interpret_from_prompt: true,
      });
      return;
    }

    if (studioMode === 'evolution') {
      const base = tracks.find((t) => String(t.id) === String(evolveTrackId));
      const basePrompt = base
        ? `Evolution of "${base.title}" (originally ${base.mood} ${base.genre} at ${base.tempo} BPM). ${evolveNote}`
        : evolveNote;
      await runGeneration({
        mood,
        genre,
        tempo: Number(tempo),
        instruments,
        duration: Number(duration),
        prompt: basePrompt,
        interpret_from_prompt: false,
      });
      return;
    }

    await runGeneration({
      mood,
      genre,
      tempo: Number(tempo),
      instruments,
      duration: Number(duration),
      prompt,
      interpret_from_prompt: false,
    });
  };

  const handleSurprise = async () => {
    const cfg = buildSurpriseConfig();
    setStudioMode('studio');
    setMood(cfg.mood);
    setGenre(cfg.genre);
    setTempo(cfg.tempo);
    setInstruments(cfg.instruments);
    setDuration(cfg.duration);
    setPrompt(cfg.prompt);
    await runGeneration({ ...cfg, interpret_from_prompt: false });
  };

  const rawGeneratedTrack = lastResult?.track;
  const generatedTrack =
    (rawGeneratedTrack?.id &&
      tracks.find((t) => Number(t.id) === Number(rawGeneratedTrack.id))) ||
    rawGeneratedTrack;
  const plan = lastResult?.composition_plan;
  const engineInfo = lastResult?.engine_info;
  const recommendations = lastResult?.recommendations || [];
  const isGeneratedPlaying =
    generatedTrack && currentTrack?.id === generatedTrack.id && isPlaying;

  return (
    <div className="space-y-8">
      {/* Header & Surprise Me */}
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <span className="text-xs font-semibold uppercase tracking-[0.22em] c-text-accent">
            Cadence Lab
          </span>
          <h2 className="mt-1 font-display text-2xl font-bold c-text sm:text-4xl">
            AI Music Creation Studio
          </h2>
          <p className="mt-1 text-sm c-text-muted">
            Craft custom instrumentals, translate emotions or scenes, or evolve existing tracks.
          </p>
        </div>
        <button
          type="button"
          onClick={handleSurprise}
          disabled={generating}
          className="ns-btn-yellow shrink-0 text-xs sm:text-sm"
        >
          <Wand2 className="h-4 w-4" />
          Surprise Me
        </button>
      </div>

      {/* Mode Switcher */}
      <div className="flex flex-wrap gap-2">
        {STUDIO_MODES.map(({ id, label, icon: Icon }) => {
          const active = studioMode === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => setStudioMode(id)}
              className={`inline-flex items-center gap-2 rounded-full border px-4 py-2 text-xs font-semibold transition ${
                active
                  ? 'c-chip shadow-md'
                  : 'c-pill c-text-secondary hover:opacity-90'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              {label}
            </button>
          );
        })}
      </div>

      <form
        onSubmit={handleSubmit}
        className="ns-glass relative overflow-hidden p-5 sm:p-7 space-y-6"
      >
        {/* Emotion-to-Music Mode */}
        {studioMode === 'emotion' && (
          <div className="space-y-4">
            <div>
              <h3 className="font-display text-lg font-bold c-text">
                Emotion-to-Music Translator
              </h3>
              <p className="text-xs c-text-muted">
                Describe how you feel—Cadence maps your feelings to key, mood, tempo, and instrumentation.
              </p>
            </div>
            <textarea
              rows={4}
              value={emotionInput}
              onChange={(e) => setEmotionInput(e.target.value)}
              placeholder="Describe your feelings..."
              className="c-input w-full rounded-2xl px-4 py-3 text-sm"
            />
            <div className="flex flex-wrap gap-2">
              {EMOTION_EXAMPLES.map((ex, idx) => (
                <button
                  key={idx}
                  type="button"
                  onClick={() => setEmotionInput(ex)}
                  className="c-pill rounded-full px-3 py-1 text-[11px] transition hover:border-[var(--cadence-border-accent)]"
                >
                  {ex.slice(0, 46)}…
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Scene-to-Music Mode */}
        {studioMode === 'scene' && (
          <div className="space-y-4">
            <div>
              <h3 className="font-display text-lg font-bold c-text">
                Scene-to-Music Director
              </h3>
              <p className="text-xs c-text-muted">
                Paint a visual environment or movie moment and let AI score the soundtrack.
              </p>
            </div>
            <textarea
              rows={4}
              value={sceneInput}
              onChange={(e) => setSceneInput(e.target.value)}
              placeholder="Describe the scene..."
              className="c-input w-full rounded-2xl px-4 py-3 text-sm"
            />
            <div className="flex flex-wrap gap-2">
              {SCENE_EXAMPLES.map((ex, idx) => (
                <button
                  key={idx}
                  type="button"
                  onClick={() => setSceneInput(ex)}
                  className="c-pill rounded-full px-3 py-1 text-[11px] transition hover:border-[var(--cadence-border-accent)]"
                >
                  {ex.slice(0, 46)}…
                </button>
              ))}
            </div>
          </div>
        )}

        {/* AI Music Evolution Mode */}
        {studioMode === 'evolution' && (
          <div className="c-surface-soft space-y-4 rounded-2xl p-4">
            <h3 className="font-display text-lg font-bold c-text">
              AI Music Evolution
            </h3>
            {tracks.length === 0 ? (
              <p className="text-xs c-text-muted">
                Generate a track first to evolve its mood, BPM, and instrumentation.
              </p>
            ) : (
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <div>
                  <label className="mb-1.5 block text-xs font-semibold c-text-muted">
                    Source Track to Evolve
                  </label>
                  <select
                    value={evolveTrackId}
                    onChange={(e) => handleSelectEvolveTrack(e.target.value)}
                    className="c-input w-full rounded-xl px-3 py-2.5 text-sm"
                  >
                    {tracks.map((t) => (
                      <option key={t.id} value={String(t.id)}>
                        {t.title} ({t.mood} • {t.genre} • {t.tempo} BPM)
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1.5 block text-xs font-semibold c-text-muted">
                    Evolution Direction
                  </label>
                  <input
                    type="text"
                    value={evolveNote}
                    onChange={(e) => setEvolveNote(e.target.value)}
                    className="c-input w-full rounded-xl px-3 py-2.5 text-sm"
                    placeholder="e.g., Shift to warmer golden energy with faster tempo"
                  />
                </div>
              </div>
            )}
          </div>
        )}

        {/* Studio / Evolution Parameter Controls */}
        {(studioMode === 'studio' || studioMode === 'evolution') && (
          <>
            {/* Mood Selection */}
            <div className="space-y-3">
              <h3 className="text-sm font-semibold c-text">Mood Selection</h3>
              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                {MOODS.map((m) => {
                  const selected = mood === m.id;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => setMood(m.id)}
                      className={`rounded-2xl border p-3 text-left transition-all ${
                        selected
                          ? 'c-chip ring-2 ring-[var(--cadence-accent)]/25'
                          : 'c-surface-soft hover:border-[var(--cadence-border-accent)]'
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-display text-sm font-bold c-text">
                          {m.label}
                        </span>
                        {selected && <Check className="h-3.5 w-3.5 c-text-accent" />}
                      </div>
                      <p className="mt-0.5 text-[11px] c-text-muted">{m.desc}</p>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Genre Selection */}
            <div className="space-y-3">
              <h3 className="text-sm font-semibold c-text">Genre Selection</h3>
              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                {GENRES.map((g) => {
                  const selected = genre === g.id;
                  return (
                    <button
                      key={g.id}
                      type="button"
                      onClick={() => handleGenreSelect(g)}
                      className={`rounded-2xl border p-3 text-left transition-all ${
                        selected
                          ? 'c-chip ring-2 ring-[var(--cadence-accent)]/25'
                          : 'c-surface-soft hover:border-[var(--cadence-border-accent)]'
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-display text-sm font-bold c-text">
                          {g.label}
                        </span>
                        <span className="text-[10px] font-semibold c-text-accent">
                          {g.defaultBpm} BPM
                        </span>
                      </div>
                      <p className="mt-0.5 text-[11px] c-text-muted line-clamp-1">
                        {g.desc}
                      </p>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Tempo & Duration */}
            <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
              <div className="c-surface-soft rounded-2xl p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-sm font-semibold c-text">
                    Interactive Tempo (BPM)
                  </span>
                  <span className="c-chip rounded-full px-3 py-0.5 font-display text-sm font-bold">
                    {tempo} BPM
                  </span>
                </div>
                <input
                  type="range"
                  min={45}
                  max={200}
                  value={tempo}
                  onChange={(e) => {
                    setTempo(Number(e.target.value));
                    setTempoManuallySet(true);
                  }}
                  className="ns-range w-full"
                />
                <div className="flex justify-between text-[11px] c-text-muted">
                  <span>45 BPM (Slow)</span>
                  <span>110 BPM (Moderate)</span>
                  <span>200 BPM (Fast)</span>
                </div>
              </div>

              <div className="c-surface-soft rounded-2xl p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-sm font-semibold c-text">Duration</span>
                  <span className="c-chip rounded-full px-3 py-0.5 font-display text-sm font-bold">
                    {duration} sec
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-2">
                  {DURATION_OPTIONS.map((d) => (
                    <button
                      key={d.seconds}
                      type="button"
                      onClick={() => setDuration(d.seconds)}
                      className={`rounded-xl border py-2 text-xs font-semibold transition ${
                        duration === d.seconds
                          ? 'c-chip'
                          : 'c-pill hover:border-[var(--cadence-border-accent)]'
                      }`}
                    >
                      {d.label}
                    </button>
                  ))}
                </div>
                <div className="flex items-center gap-3">
                  <input
                    type="range"
                    min={15}
                    max={180}
                    step={5}
                    value={duration}
                    onChange={(e) => setDuration(Number(e.target.value))}
                    className="ns-range flex-1"
                  />
                  <input
                    type="number"
                    min={10}
                    max={180}
                    value={duration}
                    onChange={(e) =>
                      setDuration(Math.max(10, Math.min(180, Number(e.target.value) || 30)))
                    }
                    className="c-input w-20 rounded-xl px-2.5 py-1.5 text-center text-xs"
                  />
                </div>
              </div>
            </div>

            {/* Instruments */}
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold c-text">Instruments</h3>
                <span className="text-xs c-text-muted">
                  {instruments.length} active
                </span>
              </div>
              <div className="flex flex-wrap gap-2">
                {INSTRUMENTS.map((inst) => {
                  const active = instruments.includes(inst);
                  return (
                    <button
                      key={inst}
                      type="button"
                      onClick={() => toggleInstrument(inst)}
                      className={`inline-flex items-center gap-1.5 rounded-full border px-4 py-2 text-xs font-semibold transition ${
                        active
                          ? 'c-chip shadow-sm'
                          : 'c-pill hover:border-[var(--cadence-border-accent)]'
                      }`}
                    >
                      {active && <Check className="h-3.5 w-3.5" />}
                      {inst}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Custom Prompt */}
            {studioMode === 'studio' && (
              <div className="space-y-2">
                <label className="text-sm font-semibold c-text">
                  Custom Creative Prompt
                </label>
                <textarea
                  rows={3}
                  value={prompt}
                  onChange={(e) => setPrompt(e.target.value)}
                  placeholder="Describe atmosphere, dynamics, or imagery (e.g., Soft late-night piano with warm golden pad textures)..."
                  className="c-input w-full rounded-2xl px-4 py-3 text-sm"
                />
              </div>
            )}
          </>
        )}

        {/* Duration selector for Emotion & Scene modes */}
        {(studioMode === 'emotion' || studioMode === 'scene') && (
          <div className="flex flex-wrap items-center gap-3">
            <span className="text-xs font-semibold c-text-muted">Track Duration:</span>
            {DURATION_OPTIONS.map((d) => (
              <button
                key={d.seconds}
                type="button"
                onClick={() => setDuration(d.seconds)}
                className={`rounded-full border px-3.5 py-1.5 text-xs font-semibold transition ${
                  duration === d.seconds
                    ? 'c-chip'
                    : 'c-pill'
                }`}
              >
                {d.label}
              </button>
            ))}
          </div>
        )}

        {error && (
          <div className="c-danger-box rounded-2xl px-4 py-3 text-sm">
            {error}
          </div>
        )}

        <div className="c-divider flex flex-col items-stretch justify-between gap-4 border-t pt-5 sm:flex-row sm:items-center">
          <div className="text-xs c-text-muted">
            {studioMode === 'emotion'
              ? 'AI will infer mood, genre, BPM & instruments from your emotion'
              : studioMode === 'scene'
              ? 'AI will compose a custom score tailored to your scene'
              : `${mood} • ${genre} • ${tempo} BPM • ${instruments.join(', ')} • ${duration}s`}
          </div>
          <button
            type="submit"
            disabled={generating || (studioMode === 'evolution' && tracks.length === 0)}
            className="ns-btn-purple px-8 py-3.5 text-sm sm:text-base"
          >
            {generating ? (
              <>
                <Loader2 className="h-5 w-5 animate-spin" />
                Composing...
              </>
            ) : (
              <>
                <Sparkles className="h-5 w-5" />
                Create My Sound
              </>
            )}
          </button>
        </div>
      </form>

      {/* Generation Loading Animation */}
      {generating && (
        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          className="ns-glass p-6 text-center space-y-4"
        >
          <div className="h-20">
            <AudioWaveformCanvas
              analyserNode={analyserNode}
              isPlaying
              variant="immersive"
              theme={theme}
            />
          </div>
          <p className="font-display text-lg font-bold c-text">{stageText}</p>
          <p className="text-xs c-text-muted">
            Crafting stereo instrumental audio for your track...
          </p>
        </motion.div>
      )}

      {/* Generated Track Showcase */}
      {generatedTrack && !generating && (
        <motion.section
          initial={{ opacity: 0, y: 14 }}
          animate={{ opacity: 1, y: 0 }}
          className="ns-glass p-6 space-y-5"
        >
          <div className="flex flex-col justify-between gap-4 md:flex-row md:items-center">
            <div className="flex items-center gap-4">
              <AlbumArtwork
                track={generatedTrack}
                size="sm"
                isPlaying={isGeneratedPlaying}
              />
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  {renamingResult ? (
                    <form
                      onSubmit={async (e) => {
                        e.preventDefault();
                        const cleaned = resultDraftTitle.trim();
                        if (cleaned && cleaned !== generatedTrack.title && onRenameTrack) {
                          const updated = await onRenameTrack(generatedTrack, cleaned);
                          if (updated) {
                            setLastResult((prev) =>
                              prev ? { ...prev, track: updated } : prev
                            );
                          }
                        }
                        setRenamingResult(false);
                      }}
                      className="flex items-center gap-1.5"
                    >
                      <input
                        type="text"
                        autoFocus
                        maxLength={100}
                        value={resultDraftTitle}
                        onChange={(e) => setResultDraftTitle(e.target.value)}
                        className="c-input rounded-xl px-3 py-1 text-base font-bold"
                      />
                      <button
                        type="submit"
                        className="ns-btn-yellow rounded-lg p-1.5"
                        title="Save Name"
                      >
                        <Check className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setRenamingResult(false)}
                        className="c-icon-btn rounded-lg p-1.5"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    </form>
                  ) : (
                    <>
                      <h3 className="font-display text-xl font-bold c-text">
                        {generatedTrack.title}
                      </h3>
                      {onRenameTrack && (
                        <button
                          type="button"
                          onClick={() => {
                            setResultDraftTitle(generatedTrack.title);
                            setRenamingResult(true);
                          }}
                          className="c-icon-btn rounded-full p-1.5"
                          title="Edit Track Name"
                        >
                          <Pencil className="h-4 w-4" />
                        </button>
                      )}
                    </>
                  )}
                  <span
                    className={`c-chip inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold`}
                  >
                    <Cpu className="h-3 w-3" />
                    {engineInfo?.is_ai_audio ? 'AI Audio' : 'Studio Synth'}
                  </span>
                </div>
                <p className="mt-1 text-xs c-text-muted">
                  {generatedTrack.mood} • {generatedTrack.genre} • {generatedTrack.tempo} BPM •{' '}
                  {generatedTrack.duration}s • Key: {plan?.musical_key}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() =>
                  onPlayTrack(generatedTrack, [generatedTrack, ...recommendations])
                }
                className="ns-btn-purple px-5 py-2 text-xs"
              >
                {isGeneratedPlaying ? (
                  <>
                    <Pause className="h-4 w-4" />
                    Pause
                  </>
                ) : (
                  <>
                    <Play className="h-4 w-4" />
                    Play Now
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={() => onToggleFavorite(generatedTrack)}
                className="ns-btn-ghost px-4 py-2 text-xs"
              >
                <Heart
                  className={`h-4 w-4 ${generatedTrack.is_favorite ? 'c-text-accent' : ''}`}
                  fill={generatedTrack.is_favorite ? 'currentColor' : 'none'}
                />
                {generatedTrack.is_favorite ? 'Liked' : 'Like'}
              </button>
              <a
                href={api.getDownloadUrl(generatedTrack)}
                download
                className="ns-btn-yellow px-4 py-2 text-xs"
              >
                <Download className="h-4 w-4" />
                Download WAV
              </a>
              {onRegenerateCover && (
                <button
                  type="button"
                  onClick={() => onRegenerateCover(generatedTrack).catch(() => {})}
                  disabled={generatedTrack.cover_status === 'generating' || uploadingCover}
                  className="ns-btn-ghost px-3.5 py-2 text-xs disabled:opacity-55"
                  title="Regenerate Cover Artwork"
                >
                  {generatedTrack.cover_status === 'generating' ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin c-text-accent" />
                  ) : (
                    <RefreshCw className="h-3.5 w-3.5 c-text-accent" />
                  )}
                  {generatedTrack.cover_status === 'generating' ? 'Art...' : 'New Cover'}
                </button>
              )}
              {onUploadCover && (
                <>
                  <button
                    type="button"
                    onClick={() => coverInputRef.current?.click()}
                    disabled={uploadingCover}
                    className="ns-btn-ghost px-3.5 py-2 text-xs disabled:opacity-55"
                    title="Upload Custom Cover"
                  >
                    <ImagePlus className="h-3.5 w-3.5 c-text-accent" />
                    {uploadingCover ? 'Uploading...' : 'Upload Cover'}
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
                        await onUploadCover(generatedTrack, file);
                      } finally {
                        setUploadingCover(false);
                      }
                    }}
                  />
                </>
              )}
            </div>
          </div>

          {plan && (
            <div className="c-surface-soft grid grid-cols-1 gap-3 rounded-2xl p-4 text-xs md:grid-cols-2">
              <div>
                <span className="font-semibold c-text-accent">Musical Key:</span>{' '}
                <span className="c-text">{plan.musical_key || 'Custom'}</span>
              </div>
              <div>
                <span className="font-semibold c-text-accent">Harmony:</span>{' '}
                <span className="c-text">{plan.chord_progression}</span>
              </div>
              <div className="md:col-span-2">
                <span className="font-semibold c-text-accent">Arrangement Overview:</span>{' '}
                <span className="c-text-secondary">{plan.atmosphere || plan.description}</span>
              </div>
            </div>
          )}
        </motion.section>
      )}
    </div>
  );
}
