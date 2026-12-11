import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../services/api';

export function formatTime(seconds) {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

export function useAudioPlayer() {
  const audioRef = useRef(null);
  const audioCtxRef = useRef(null);
  const analyserRef = useRef(null);
  const sourceNodeRef = useRef(null);
  const autoAdvanceTimerRef = useRef(null);

  const clearAutoAdvanceTimer = useCallback(() => {
    if (autoAdvanceTimerRef.current) {
      clearTimeout(autoAdvanceTimerRef.current);
      autoAdvanceTimerRef.current = null;
    }
  }, []);

  const [queue, setQueue] = useState([]);
  const [autoAdvance, setAutoAdvance] = useState(false);
  const [currentTrack, setCurrentTrack] = useState(null);
  const currentTrackRef = useRef(null);
  currentTrackRef.current = currentTrack;
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolume] = useState(0.84);
  const [isMuted, setIsMuted] = useState(false);
  const [audioError, setAudioError] = useState('');

  const ensureWebAudioGraph = useCallback(() => {
    const audio = audioRef.current;
    if (!audio || typeof window === 'undefined') return;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;

    try {
      if (!audioCtxRef.current) {
        audioCtxRef.current = new AudioCtx();
      }
      if (audioCtxRef.current.state === 'suspended') {
        audioCtxRef.current.resume().catch(() => {});
      }
      if (!analyserRef.current) {
        const analyser = audioCtxRef.current.createAnalyser();
        analyser.fftSize = 128;
        analyser.smoothingTimeConstant = 0.82;
        analyserRef.current = analyser;
      }
      if (!sourceNodeRef.current) {
        const source = audioCtxRef.current.createMediaElementSource(audio);
        source.connect(analyserRef.current);
        analyserRef.current.connect(audioCtxRef.current.destination);
        sourceNodeRef.current = source;
      }
    } catch {
      // Fall back gracefully without interrupting HTML5 Audio playback
    }
  }, []);

  useEffect(() => {
    const audio = new Audio();
    audio.crossOrigin = 'anonymous';
    audio.preload = 'auto';
    audio.loop = false;
    audio.volume = 0.84;
    audioRef.current = audio;

    const onTimeUpdate = () => setCurrentTime(audio.currentTime || 0);
    const onLoadedMetadata = () => setDuration(audio.duration || 0);
    const onPlay = () => setIsPlaying(true);
    const onPause = () => setIsPlaying(false);
    const onError = () => {
      setIsPlaying(false);
      setAudioError('Unable to stream audio for this track.');
    };

    audio.addEventListener('timeupdate', onTimeUpdate);
    audio.addEventListener('loadedmetadata', onLoadedMetadata);
    audio.addEventListener('play', onPlay);
    audio.addEventListener('pause', onPause);
    audio.addEventListener('error', onError);

    return () => {
      audio.pause();
      audio.removeEventListener('timeupdate', onTimeUpdate);
      audio.removeEventListener('loadedmetadata', onLoadedMetadata);
      audio.removeEventListener('play', onPlay);
      audio.removeEventListener('pause', onPause);
      audio.removeEventListener('error', onError);
    };
  }, []);

  const playTrack = useCallback(
    (track, newQueue = null, options = {}) => {
      if (!track || !audioRef.current) return;
      clearAutoAdvanceTimer();
      setAudioError('');
      const shouldAutoAdvance = Boolean(options?.autoAdvance);
      setAutoAdvance(shouldAutoAdvance);

      if (Array.isArray(newQueue) && newQueue.length > 0) {
        setQueue(newQueue);
      } else {
        setQueue([track]);
      }

      const audio = audioRef.current;
      audio.loop = false;
      const streamUrl = api.getAudioStreamUrl(track);

      // Toggle if clicking the already-loaded track
      if (currentTrack?.id === track.id && audio.src) {
        if (audio.paused) {
          setIsPlaying(true);
          audio
            .play()
            .then(() => ensureWebAudioGraph())
            .catch(() => setIsPlaying(false));
        } else {
          audio.pause();
        }
        return;
      }

      // Immediately update UI state so the Floating Player appears synchronously
      currentTrackRef.current = track;
      setCurrentTrack(track);
      setCurrentTime(0);
      setDuration(track.duration || 0);
      setIsPlaying(true);

      audio.src = streamUrl;
      audio.load();
      audio
        .play()
        .then(() => {
          ensureWebAudioGraph();
        })
        .catch(() => {
          // If autoplay after async generation is blocked by browser policy, keep player visible in paused state
          setIsPlaying(false);
        });
    },
    [currentTrack, ensureWebAudioGraph, clearAutoAdvanceTimer]
  );

  const togglePlay = useCallback(() => {
    const audio = audioRef.current;
    if (!audio || !currentTrack) return;
    clearAutoAdvanceTimer();
    if (audio.paused) {
      setIsPlaying(true);
      audio
        .play()
        .then(() => ensureWebAudioGraph())
        .catch(() => setIsPlaying(false));
    } else {
      audio.pause();
    }
  }, [currentTrack, ensureWebAudioGraph, clearAutoAdvanceTimer]);

  const pausePlayback = useCallback(() => {
    clearAutoAdvanceTimer();
    if (audioRef.current && !audioRef.current.paused) {
      audioRef.current.pause();
    }
    setIsPlaying(false);
  }, [clearAutoAdvanceTimer]);

  const seek = useCallback(
    (timeSec) => {
      const audio = audioRef.current;
      if (!audio || !Number.isFinite(timeSec)) return;
      clearAutoAdvanceTimer();
      audio.currentTime = Math.max(0, Math.min(timeSec, audio.duration || timeSec));
      setCurrentTime(audio.currentTime);
    },
    [clearAutoAdvanceTimer]
  );

  const seekBy = useCallback(
    (deltaSec) => {
      const audio = audioRef.current;
      if (!audio || !currentTrackRef.current || !Number.isFinite(deltaSec)) return;
      clearAutoAdvanceTimer();
      const maxDur =
        Number.isFinite(audio.duration) && audio.duration > 0
          ? audio.duration
          : currentTrackRef.current.duration || Infinity;
      const nextTime = Math.max(0, Math.min((audio.currentTime || 0) + deltaSec, maxDur));
      audio.currentTime = nextTime;
      setCurrentTime(nextTime);
    },
    [clearAutoAdvanceTimer]
  );

  const nextTrack = useCallback(() => {
    if (!currentTrack || queue.length === 0) return;
    const idx = queue.findIndex((t) => t.id === currentTrack.id);
    const nextIdx = idx >= 0 ? (idx + 1) % queue.length : 0;
    const next = queue[nextIdx];
    if (next && next.id !== currentTrack.id) {
      playTrack(next, queue, { autoAdvance });
    } else if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.currentTime = 0;
      setCurrentTime(0);
      setIsPlaying(false);
    }
  }, [currentTrack, queue, playTrack, autoAdvance]);

  const prevTrack = useCallback(() => {
    if (!currentTrack || queue.length === 0) return;
    if (audioRef.current && audioRef.current.currentTime > 3) {
      seek(0);
      return;
    }
    const idx = queue.findIndex((t) => t.id === currentTrack.id);
    const prevIdx = idx > 0 ? idx - 1 : queue.length - 1;
    const prev = queue[prevIdx];
    if (prev && prev.id !== currentTrack.id) {
      playTrack(prev, queue, { autoAdvance });
    } else {
      seek(0);
    }
  }, [currentTrack, queue, playTrack, seek, autoAdvance]);

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    const handleEnded = () => {
      clearAutoAdvanceTimer();
      // Never loop a single track; wait 0.84s before advancing sequentially when started from Library
      if (autoAdvance && currentTrack && queue.length > 1) {
        const idx = queue.findIndex((t) => t.id === currentTrack.id);
        if (idx >= 0 && idx + 1 < queue.length) {
          const nextQueuedTrack = queue[idx + 1];
          setIsPlaying(false);
          autoAdvanceTimerRef.current = setTimeout(() => {
            autoAdvanceTimerRef.current = null;
            playTrack(nextQueuedTrack, queue, { autoAdvance: true });
          }, 840);
          return;
        }
      }
      audio.pause();
      audio.currentTime = 0;
      setCurrentTime(0);
      setIsPlaying(false);
    };
    audio.addEventListener('ended', handleEnded);
    return () => {
      audio.removeEventListener('ended', handleEnded);
      clearAutoAdvanceTimer();
    };
  }, [autoAdvance, currentTrack, queue, playTrack, clearAutoAdvanceTimer]);

  const setVolumeLevel = useCallback((val) => {
    const clamped = Math.max(0, Math.min(1, Number(val)));
    setVolume(clamped);
    setIsMuted(clamped === 0);
    if (audioRef.current) {
      audioRef.current.volume = clamped;
      audioRef.current.muted = clamped === 0;
    }
  }, []);

  const toggleMute = useCallback(() => {
    if (!audioRef.current) return;
    const nextMuted = !isMuted;
    setIsMuted(nextMuted);
    audioRef.current.muted = nextMuted;
  }, [isMuted]);

  const syncTrackUpdate = useCallback((updatedTrack) => {
    if (!updatedTrack) return;
    setCurrentTrack((prev) =>
      prev?.id === updatedTrack.id ? updatedTrack : prev
    );
    setQueue((prev) =>
      prev.map((t) => (t.id === updatedTrack.id ? updatedTrack : t))
    );
  }, []);

  const removeTrackFromPlayer = useCallback(
    (trackId) => {
      clearAutoAdvanceTimer();
      setQueue((prev) => prev.filter((t) => Number(t.id) !== Number(trackId)));
      const active = currentTrackRef.current;
      if (active && Number(active.id) === Number(trackId) && audioRef.current) {
        const audio = audioRef.current;
        audio.pause();
        audio.removeAttribute('src');
        audio.load();
        currentTrackRef.current = null;
        setCurrentTrack(null);
        setIsPlaying(false);
        setCurrentTime(0);
        setDuration(0);
        setAudioError('');
      }
    },
    [clearAutoAdvanceTimer]
  );

  return {
    currentTrack,
    queue,
    isPlaying,
    currentTime,
    duration,
    volume,
    isMuted,
    audioError,
    analyserNode: analyserRef.current,
    playTrack,
    togglePlay,
    pausePlayback,
    seek,
    seekBy,
    nextTrack,
    prevTrack,
    setVolumeLevel,
    toggleMute,
    syncTrackUpdate,
    removeTrackFromPlayer,
  };
}
