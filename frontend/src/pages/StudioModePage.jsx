import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Play,
  PlayCircle,
  Pause,
  Square,
  SkipBack,
  Repeat,
  Undo2,
  Redo2,
  ZoomIn,
  ZoomOut,
  Scissors,
  Layers,
  Download,
  Save,
  Sparkles,
  Loader2,
  Plus,
  Volume2,
  SlidersHorizontal,
  Trash2,
  Check,
  Wand2,
  PanelRightClose,
  PanelRightOpen,
  Crop,
  PlusCircle,
  Copy,
  AlertCircle,
  CheckCircle2,
  Music2,
  FilePlus2,
  Cloud,
  FolderOpen,
  X,
} from 'lucide-react';
import { api } from '../services/api';
import {
  ACTIVE_WORKSPACE_DOC_ID,
  deleteStudioProjectFromFirestore,
  loadActiveStudioWorkspaceFromFirestore,
  saveStudioProjectToFirestore,
  subscribeToStudioProjects,
} from '../services/firestoreSync';
import {
  clearStudioSession,
  loadStudioSession,
  loadStudioSessionSync,
  saveStudioSession,
  saveStudioSessionSync,
} from '../utils/studioPersistence';
import StudioDawTrackRow, { DAW_TRACK_COLORS } from '../components/StudioDawTrackRow';
import StudioTutorialModal from '../components/StudioTutorialModal';

function cloneClips(list) {
  return list.map((c) => ({
    ...c,
    peaks: Array.isArray(c.peaks) ? [...c.peaks] : [],
  }));
}

function makeClipId(prefix = 'clip') {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

function formatTimecode(ms) {
  const safeMs = Math.max(0, Math.round(ms || 0));
  const mins = Math.floor(safeMs / 60000);
  const secs = Math.floor((safeMs % 60000) / 1000);
  const millis = safeMs % 1000;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${String(millis).padStart(3, '0')}`;
}

function formatBarBeat(ms, bpm = 120) {
  const beatMs = 60000 / Math.max(40, bpm || 120);
  const totalBeats = Math.max(0, ms / beatMs);
  const bar = Math.floor(totalBeats / 4) + 1;
  const beat = Math.floor(totalBeats % 4) + 1;
  const sub = Math.floor((totalBeats * 4) % 4) + 1;
  return `${String(bar).padStart(3, '0')}.${beat}.${sub}`;
}

function artworkGradientForTrack(track, idx = 0) {
  const palette = [
    'from-lime-500 to-emerald-700',
    'from-cyan-500 to-blue-700',
    'from-violet-500 to-fuchsia-700',
    'from-amber-400 to-purple-700',
    'from-indigo-500 to-cyan-600',
    'from-pink-500 to-indigo-700',
  ];
  return palette[(track?.id || idx) % palette.length];
}

export default function StudioModePage({
  isActive = true,
  userId = null,
  firebaseUid = null,
  tracks = [],
  tracksLoaded = false,
  onLibraryUpdated,
  onPlayTrack,
  onPauseGlobalPlayer,
}) {
  const initialSessionRef = useRef(undefined);
  if (initialSessionRef.current === undefined) {
    initialSessionRef.current = loadStudioSessionSync(userId);
  }
  const saved = initialSessionRef.current;

  const [projectTitle, setProjectTitle] = useState(saved?.projectTitle || 'Untitled Project');
  const [projectBpm, setProjectBpm] = useState(saved?.projectBpm ?? 120);
  const [clips, setClips] = useState(Array.isArray(saved?.clips) ? saved.clips : []);
  const [selectedClipId, setSelectedClipId] = useState(saved?.selectedClipId ?? null);
  const [clipRanges, setClipRanges] = useState(
    saved?.clipRanges && typeof saved.clipRanges === 'object' ? saved.clipRanges : {}
  ); // { [clipId]: { startMs, endMs } }

  // Tools & View State
  const [rangeToolActive, setRangeToolActive] = useState(Boolean(saved?.rangeToolActive));
  const [pxPerSecond, setPxPerSecond] = useState(saved?.pxPerSecond ?? 32);
  const [rightPanelOpen, setRightPanelOpen] = useState(
    saved?.rightPanelOpen !== undefined ? Boolean(saved.rightPanelOpen) : true
  );
  const [libraryPickerOpen, setLibraryPickerOpen] = useState(false);
  const [splitMode, setSplitMode] = useState(saved?.splitMode || 'stems');
  const [splitEnginePref, setSplitEnginePref] = useState(saved?.splitEnginePref || 'fast');
  const [exportFormat, setExportFormat] = useState(saved?.exportFormat || 'wav');
  const [exportMenuOpen, setExportMenuOpen] = useState(false);
  const [aiPrompt, setAiPrompt] = useState(saved?.aiPrompt || '');
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(Boolean(saved?.hasUnsavedChanges));
  const [confirmNewProject, setConfirmNewProject] = useState(false);
  const [cloudProjectId, setCloudProjectId] = useState(saved?.cloudProjectId || null);
  const [cloudProjects, setCloudProjects] = useState([]);
  const [cloudDrawerOpen, setCloudDrawerOpen] = useState(false);
  const [cloudSyncState, setCloudSyncState] = useState('idle'); // 'idle' | 'syncing' | 'synced' | 'error'

  // Status / Busy
  const [busyAction, setBusyAction] = useState('');
  const [statusMsg, setStatusMsg] = useState(null);

  // Studio Tutorial & First-Time User Onboarding State
  const tutorialStorageKey = `cadence_studio_tutorial_seen_${userId || 'guest'}`;
  const [tutorialOpen, setTutorialOpen] = useState(false);
  const [showTutorialWelcome, setShowTutorialWelcome] = useState(() => {
    try {
      return !localStorage.getItem(`cadence_studio_tutorial_seen_${userId || 'guest'}`);
    } catch {
      return false;
    }
  });

  useEffect(() => {
    try {
      const seen = localStorage.getItem(tutorialStorageKey);
      setShowTutorialWelcome(!seen);
    } catch {
      setShowTutorialWelcome(false);
    }
  }, [tutorialStorageKey]);

  const markTutorialState = useCallback(
    (status) => {
      setShowTutorialWelcome(false);
      try {
        localStorage.setItem(tutorialStorageKey, status);
      } catch {
        // ignore storage errors
      }
    },
    [tutorialStorageKey]
  );

  const handleOpenTutorial = useCallback(() => {
    setTutorialOpen(true);
  }, []);

  // Undo / Redo History Stacks
  const [undoStack, setUndoStack] = useState(
    Array.isArray(saved?.undoStack) ? saved.undoStack : []
  );
  const [redoStack, setRedoStack] = useState(
    Array.isArray(saved?.redoStack) ? saved.redoStack : []
  );
  const clipsRef = useRef(clips);
  clipsRef.current = clips;
  const selectedClipIdRef = useRef(selectedClipId);
  selectedClipIdRef.current = selectedClipId;
  const clipRangesRef = useRef(clipRanges);
  clipRangesRef.current = clipRanges;
  const dragLaneIdxRef = useRef(null);
  const idbHydratedRef = useRef(false);
  const cloudHydratedForUidRef = useRef(null);
  const lastCloudDigestRef = useRef('');

  // Web Audio API Synchronized Multitrack Engine
  const [isPlaying, setIsPlaying] = useState(false);
  const [isLooping, setIsLooping] = useState(Boolean(saved?.isLooping));
  const [isRangePreviewPlaying, setIsRangePreviewPlaying] = useState(false);
  const [playheadMs, setPlayheadMs] = useState(Number(saved?.playheadMs || 0));
  const [masterVolume, setMasterVolume] = useState(saved?.masterVolume ?? 0.9);
  const playheadMsRef = useRef(Number(saved?.playheadMs || 0));
  const isLoopingRef = useRef(isLooping);
  isLoopingRef.current = isLooping;

  const audioCtxRef = useRef(null);
  const masterGainRef = useRef(null);
  const bufferCacheRef = useRef(new Map());
  const activeSourcesRef = useRef([]);
  const trackNodesRef = useRef(new Map()); // clipId -> { gainNode, panNode, source }
  const rangePreviewSourceRef = useRef(null);
  const playbackStartCtxTimeRef = useRef(0);
  const playbackOffsetMsRef = useRef(0);
  const rafRef = useRef(null);

  const masterVolumeRef = useRef(masterVolume);
  masterVolumeRef.current = masterVolume;

  // --- Undo / Redo Helpers ---
  const captureSnapshot = useCallback(
    () => ({
      clips: cloneClips(clipsRef.current),
      selectedClipId: selectedClipIdRef.current,
      clipRanges: JSON.parse(JSON.stringify(clipRangesRef.current || {})),
    }),
    []
  );

  const pushSnapshot = useCallback(
    (snap) => {
      setUndoStack((u) => [...u.slice(-29), snap]);
      setRedoStack([]);
    },
    []
  );

  const commitChange = useCallback(
    (updaterFn) => {
      const snap = captureSnapshot();
      pushSnapshot(snap);
      updaterFn();
      setHasUnsavedChanges(true);
    },
    [captureSnapshot, pushSnapshot]
  );

  const gestureSnapshotRef = useRef(null);
  const ensureGestureSnapshot = useCallback(() => {
    if (!gestureSnapshotRef.current) {
      gestureSnapshotRef.current = captureSnapshot();
    }
  }, [captureSnapshot]);

  const commitGestureSnapshot = useCallback(() => {
    if (gestureSnapshotRef.current) {
      pushSnapshot(gestureSnapshotRef.current);
      gestureSnapshotRef.current = null;
      setHasUnsavedChanges(true);
    }
  }, [pushSnapshot]);

  const handleUndo = useCallback(() => {
    if (undoStack.length === 0) return;
    const prev = undoStack[undoStack.length - 1];
    const current = captureSnapshot();
    setUndoStack((u) => u.slice(0, -1));
    setRedoStack((r) => [...r, current]);
    setClips(prev.clips);
    setSelectedClipId(prev.selectedClipId);
    setClipRanges(prev.clipRanges || {});
    setHasUnsavedChanges(true);
  }, [undoStack, captureSnapshot]);

  const handleRedo = useCallback(() => {
    if (redoStack.length === 0) return;
    const next = redoStack[redoStack.length - 1];
    const current = captureSnapshot();
    setRedoStack((r) => r.slice(0, -1));
    setUndoStack((u) => [...u, current]);
    setClips(next.clips);
    setSelectedClipId(next.selectedClipId);
    setClipRanges(next.clipRanges || {});
    setHasUnsavedChanges(true);
  }, [redoStack, captureSnapshot]);

  // Computed Timeline Metrics
  const selectedClip = useMemo(
    () => clips.find((c) => c.id === selectedClipId) || clips[0] || null,
    [clips, selectedClipId]
  );

  const timelineDurationMs = useMemo(() => {
    if (clips.length === 0) return 36000;
    const maxEnd = clips.reduce((acc, c) => {
      const spd = Math.max(0.5, Math.min(1.5, c.speed ?? 1.0));
      const dur = (c.durationMs || 0) / spd;
      return Math.max(acc, (c.startMs || 0) + dur);
    }, 0);
    return Math.max(maxEnd + 4000, 36000);
  }, [clips]);

  const timelineWidthPx = useMemo(
    () => Math.max(960, Math.round((timelineDurationMs / 1000) * pxPerSecond)),
    [timelineDurationMs, pxPerSecond]
  );

  const anySolo = useMemo(() => clips.some((c) => c.solo), [clips]);
  const isClipEffectivelyMuted = useCallback(
    (clip) => Boolean(clip.muted) || (anySolo && !clip.solo),
    [anySolo]
  );

  // --- Audio Cleanup & Real-Time Mixer Sync ---
  const stopRangePreview = useCallback(() => {
    if (rangePreviewSourceRef.current) {
      try {
        rangePreviewSourceRef.current.stop();
        rangePreviewSourceRef.current.disconnect();
      } catch {
        // ignore
      }
      rangePreviewSourceRef.current = null;
    }
    setIsRangePreviewPlaying(false);
  }, []);

  const stopPlayback = useCallback(() => {
    if (rafRef.current) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    activeSourcesRef.current.forEach((src) => {
      try {
        src.stop();
        src.disconnect();
      } catch {
        // ignore
      }
    });
    activeSourcesRef.current = [];
    trackNodesRef.current.clear();
    stopRangePreview();
    setIsPlaying(false);
  }, [stopRangePreview]);

  const applyWorkspaceSnapshot = useCallback((snap, { resetUndo = false } = {}) => {
    if (!snap) return;
    setProjectTitle(snap.projectTitle || 'Untitled Project');
    setProjectBpm(snap.projectBpm ?? 120);
    setClips(Array.isArray(snap.clips) ? snap.clips : []);
    setSelectedClipId(snap.selectedClipId ?? null);
    setClipRanges(
      snap.clipRanges && typeof snap.clipRanges === 'object' ? snap.clipRanges : {}
    );
    setRangeToolActive(Boolean(snap.rangeToolActive));
    setPxPerSecond(snap.pxPerSecond ?? 32);
    setRightPanelOpen(
      snap.rightPanelOpen !== undefined ? Boolean(snap.rightPanelOpen) : true
    );
    setSplitMode(snap.splitMode || 'stems');
    setSplitEnginePref(snap.splitEnginePref || 'fast');
    setExportFormat(snap.exportFormat || 'wav');
    setAiPrompt(snap.aiPrompt || '');
    setHasUnsavedChanges(Boolean(snap.hasUnsavedChanges));
    if (resetUndo) {
      setUndoStack([]);
      setRedoStack([]);
    } else {
      setUndoStack(Array.isArray(snap.undoStack) ? snap.undoStack : []);
      setRedoStack(Array.isArray(snap.redoStack) ? snap.redoStack : []);
    }
    setIsLooping(Boolean(snap.isLooping));
    const restoredMs = Number(snap.playheadMs || 0);
    playheadMsRef.current = restoredMs;
    setPlayheadMs(restoredMs);
    setMasterVolume(snap.masterVolume ?? 0.9);
  }, []);

  // Hydrate larger session snapshots from IndexedDB if newer than sync localStorage snapshot
  useEffect(() => {
    let cancelled = false;
    loadStudioSession(userId).then((idbSnap) => {
      if (cancelled || idbHydratedRef.current) return;
      idbHydratedRef.current = true;
      if (!idbSnap) return;
      const syncUpdatedAt = initialSessionRef.current?.updatedAt || 0;
      if ((idbSnap.updatedAt || 0) > syncUpdatedAt) {
        if (idbSnap.cloudProjectId) setCloudProjectId(idbSnap.cloudProjectId);
        applyWorkspaceSnapshot(idbSnap);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [userId, applyWorkspaceSnapshot]);

  // Subscribe & hydrate active Cloud Firestore Studio projects when signed in with Firebase
  useEffect(() => {
    if (!firebaseUid) {
      setCloudProjects([]);
      setCloudSyncState('idle');
      return undefined;
    }

    const unsubscribe = subscribeToStudioProjects(
      firebaseUid,
      (projects) => {
        setCloudProjects(projects);
      },
      () => {
        setCloudSyncState('error');
      }
    );

    if (cloudHydratedForUidRef.current !== firebaseUid) {
      cloudHydratedForUidRef.current = firebaseUid;
      loadActiveStudioWorkspaceFromFirestore(firebaseUid)
        .then((remoteSnap) => {
          if (!remoteSnap) return;
          const localHasWork =
            clipsRef.current.length > 0 || (initialSessionRef.current?.clips?.length || 0) > 0;
          const localUpdatedAt = Number(initialSessionRef.current?.updatedAt || 0);
          const remoteUpdatedAt = Number(remoteSnap.updatedAtMs || 0);
          if ((!localHasWork && remoteSnap.clips?.length > 0) || remoteUpdatedAt > localUpdatedAt + 2000) {
            stopPlayback();
            bufferCacheRef.current.clear();
            applyWorkspaceSnapshot(remoteSnap, { resetUndo: true });
            setCloudSyncState('synced');
          }
        })
        .catch(() => {});
    }

    return () => {
      unsubscribe();
    };
  }, [firebaseUid, applyWorkspaceSnapshot, stopPlayback]);

  const buildPersistSnapshot = useCallback(
    () => ({
      cloudProjectId,
      projectTitle,
      projectBpm,
      clips,
      selectedClipId,
      clipRanges,
      rangeToolActive,
      pxPerSecond,
      rightPanelOpen,
      splitMode,
      splitEnginePref,
      exportFormat,
      aiPrompt,
      hasUnsavedChanges,
      undoStack,
      redoStack,
      playheadMs: playheadMsRef.current,
      masterVolume,
      isLooping,
    }),
    [
      cloudProjectId,
      projectTitle,
      projectBpm,
      clips,
      selectedClipId,
      clipRanges,
      rangeToolActive,
      pxPerSecond,
      rightPanelOpen,
      splitMode,
      splitEnginePref,
      exportFormat,
      aiPrompt,
      hasUnsavedChanges,
      undoStack,
      redoStack,
      masterVolume,
      isLooping,
    ]
  );

  // Auto-persist Studio session continuously across edits, tab switches, and reloads
  useEffect(() => {
    const snap = buildPersistSnapshot();
    const timer = setTimeout(() => {
      saveStudioSession(userId, snap);
    }, 150);
    return () => clearTimeout(timer);
  }, [userId, buildPersistSnapshot, playheadMs]);

  // Continuous Cloud Firestore sync for active Studio workspace (debounced)
  useEffect(() => {
    if (!firebaseUid) return undefined;
    const hasContent =
      clips.length > 0 || hasUnsavedChanges || projectTitle !== 'Untitled Project';
    if (!hasContent) return undefined;

    const digest = JSON.stringify({
      projectTitle,
      projectBpm,
      clips,
      selectedClipId,
      clipRanges,
      rangeToolActive,
      pxPerSecond,
      rightPanelOpen,
      splitMode,
      splitEnginePref,
      exportFormat,
      aiPrompt,
      hasUnsavedChanges,
      masterVolume,
      isLooping,
    });
    if (digest === lastCloudDigestRef.current) return undefined;

    setCloudSyncState('syncing');
    const timer = setTimeout(() => {
      const snap = buildPersistSnapshot();
      saveStudioProjectToFirestore(firebaseUid, ACTIVE_WORKSPACE_DOC_ID, snap, {
        isActiveWorkspace: true,
      })
        .then(() => {
          lastCloudDigestRef.current = digest;
          setCloudSyncState('synced');
        })
        .catch(() => {
          setCloudSyncState('error');
        });
    }, 1200);

    return () => clearTimeout(timer);
  }, [
    firebaseUid,
    clips,
    projectTitle,
    projectBpm,
    selectedClipId,
    clipRanges,
    rangeToolActive,
    pxPerSecond,
    rightPanelOpen,
    splitMode,
    splitEnginePref,
    exportFormat,
    aiPrompt,
    hasUnsavedChanges,
    masterVolume,
    isLooping,
    buildPersistSnapshot,
  ]);

  const handleSaveCloudProject = async () => {
    if (!firebaseUid) return;
    setBusyAction('cloud-save');
    setCloudSyncState('syncing');
    setStatusMsg(null);
    try {
      const targetId =
        cloudProjectId && cloudProjectId !== ACTIVE_WORKSPACE_DOC_ID
          ? cloudProjectId
          : `proj-${Date.now()}`;
      const snap = { ...buildPersistSnapshot(), hasUnsavedChanges: false };
      await saveStudioProjectToFirestore(firebaseUid, targetId, snap, {
        isActiveWorkspace: false,
      });
      await saveStudioProjectToFirestore(firebaseUid, ACTIVE_WORKSPACE_DOC_ID, snap, {
        isActiveWorkspace: true,
      });
      setCloudProjectId(targetId);
      setHasUnsavedChanges(false);
      setCloudSyncState('synced');
      setStatusMsg({
        type: 'ok',
        text: `Saved "${snap.projectTitle}" to Cloud Studio.`,
      });
    } catch (err) {
      setCloudSyncState('error');
      setStatusMsg({
        type: 'err',
        text: err?.message || 'Could not save Studio project to cloud.',
      });
    } finally {
      setBusyAction('');
    }
  };

  const handleLoadCloudProject = (proj) => {
    if (!proj) return;
    stopPlayback();
    bufferCacheRef.current.clear();
    applyWorkspaceSnapshot(proj, { resetUndo: true });
    setCloudProjectId(proj.isActiveWorkspace ? null : proj.id);
    setHasUnsavedChanges(false);
    setCloudDrawerOpen(false);
    setStatusMsg({
      type: 'ok',
      text: `Loaded "${proj.projectTitle || 'Studio Project'}" from cloud.`,
    });
  };

  const handleDeleteCloudProject = async (projId) => {
    if (!firebaseUid || !projId) return;
    try {
      await deleteStudioProjectFromFirestore(firebaseUid, projId);
      if (cloudProjectId === projId) setCloudProjectId(null);
    } catch (err) {
      setStatusMsg({
        type: 'err',
        text: err?.message || 'Failed to delete cloud project.',
      });
    }
  };

  useEffect(() => {
    const flushSync = () => {
      saveStudioSessionSync(userId, buildPersistSnapshot());
    };
    window.addEventListener('pagehide', flushSync);
    window.addEventListener('beforeunload', flushSync);
    return () => {
      flushSync();
      window.removeEventListener('pagehide', flushSync);
      window.removeEventListener('beforeunload', flushSync);
    };
  }, [userId, buildPersistSnapshot]);

  // Pause Studio playback cleanly when user navigates to another page without losing playheadMs or state
  useEffect(() => {
    if (!isActive) {
      stopPlayback();
      saveStudioSession(userId, buildPersistSnapshot());
    }
  }, [isActive, stopPlayback, userId, buildPersistSnapshot]);

  useEffect(() => {
    return () => {
      stopPlayback();
      if (audioCtxRef.current && audioCtxRef.current.state !== 'closed') {
        audioCtxRef.current.close().catch(() => {});
      }
    };
  }, [stopPlayback]);

  // Purge clips only after Library tracks have finished loading and a track was explicitly deleted
  useEffect(() => {
    if (!tracksLoaded) return;
    const validIds = new Set(tracks.map((t) => Number(t.id)));
    if (clipsRef.current.some((c) => !validIds.has(Number(c.trackId)))) {
      stopPlayback();
      setClips((prev) => prev.filter((c) => validIds.has(Number(c.trackId))));
    }
  }, [tracks, tracksLoaded, stopPlayback]);

  // Update live Web Audio nodes whenever Volume, Mute, Solo, Pan, Speed, Transpose, Master Volume change
  useEffect(() => {
    const ctx = audioCtxRef.current;
    if (!ctx) return;
    if (masterGainRef.current) {
      masterGainRef.current.gain.setTargetAtTime(masterVolume, ctx.currentTime, 0.015);
    }
    clips.forEach((clip) => {
      const node = trackNodesRef.current.get(clip.id);
      if (!node) return;
      const effMuted = isClipEffectivelyMuted(clip);
      const targetGain = effMuted ? 0 : Math.max(0, Math.min(1.5, clip.volume ?? 1.0));
      node.gainNode.gain.setTargetAtTime(targetGain, ctx.currentTime, 0.015);
      if (node.panNode) {
        node.panNode.pan.setTargetAtTime(
          Math.max(-1, Math.min(1, clip.pan ?? 0)),
          ctx.currentTime,
          0.015
        );
      }
      if (node.source) {
        try {
          node.source.playbackRate.setTargetAtTime(
            Math.max(0.5, Math.min(1.5, clip.speed ?? 1.0)),
            ctx.currentTime,
            0.02
          );
          if (node.source.detune) {
            node.source.detune.setTargetAtTime(
              Math.max(-1200, Math.min(1200, (clip.transpose ?? 0) * 100)),
              ctx.currentTime,
              0.02
            );
          }
        } catch {
          // ignore stopped source
        }
      }
    });
  }, [clips, masterVolume, isClipEffectivelyMuted]);

  const ensureAudioContext = useCallback(async () => {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!audioCtxRef.current || audioCtxRef.current.state === 'closed') {
      audioCtxRef.current = new AudioCtx();
    }
    const ctx = audioCtxRef.current;
    if (ctx.state === 'suspended') await ctx.resume();
    if (!masterGainRef.current || masterGainRef.current.context !== ctx) {
      const master = ctx.createGain();
      master.gain.value = masterVolumeRef.current;
      master.connect(ctx.destination);
      masterGainRef.current = master;
    }
    return ctx;
  }, []);

  const decodeClipAudio = useCallback(async (ctx, url) => {
    if (bufferCacheRef.current.has(url)) {
      return bufferCacheRef.current.get(url);
    }
    const resp = await fetch(url);
    if (!resp.ok) throw new Error(`Audio fetch failed (${resp.status})`);
    const decoded = await ctx.decodeAudioData(await resp.arrayBuffer());
    bufferCacheRef.current.set(url, decoded);
    return decoded;
  }, []);

  const startPlayback = useCallback(
    async (fromMs = playheadMsRef.current) => {
      if (clipsRef.current.length === 0) return;
      onPauseGlobalPlayer?.();
      stopPlayback();
      setBusyAction('audio-decode');

      try {
        const ctx = await ensureAudioContext();
        const currentClips = clipsRef.current;
        const decodedList = await Promise.all(
          currentClips.map(async (clip) => {
            try {
              const buffer = await decodeClipAudio(ctx, clip.audioUrl);
              return { clip, buffer };
            } catch {
              return { clip, buffer: null };
            }
          })
        );

        const baseTime = ctx.currentTime + 0.04;
        const contentEndMs = currentClips.reduce((acc, c) => {
          const spd = Math.max(0.5, Math.min(1.5, c.speed ?? 1.0));
          return Math.max(acc, (c.startMs || 0) + (c.durationMs || 0) / spd);
        }, 0);
        const clampedStartMs = Math.max(0, Math.min(fromMs, Math.max(contentEndMs - 50, 0)));

        decodedList.forEach(({ clip, buffer }) => {
          if (!buffer) return;
          const speed = Math.max(0.5, Math.min(1.5, clip.speed ?? 1.0));
          const transpose = Math.max(-12, Math.min(12, clip.transpose ?? 0));
          const clipStartMs = clip.startMs || 0;
          const clipTimelineDurMs = (buffer.duration * 1000) / speed;
          const clipEndMs = clipStartMs + clipTimelineDurMs;

          if (clampedStartMs >= clipEndMs) return;

          const source = ctx.createBufferSource();
          source.buffer = buffer;
          source.playbackRate.value = speed;
          if (source.detune) source.detune.value = transpose * 100;

          const gainNode = ctx.createGain();
          const effMuted = isClipEffectivelyMuted(clip);
          gainNode.gain.value = effMuted ? 0 : Math.max(0, Math.min(1.5, clip.volume ?? 1.0));

          const panNode = ctx.createStereoPanner();
          panNode.pan.value = Math.max(-1, Math.min(1, clip.pan ?? 0));

          source.connect(gainNode);
          gainNode.connect(panNode);
          panNode.connect(masterGainRef.current);

          const delaySec = Math.max(0, (clipStartMs - clampedStartMs) / 1000);
          const alreadyTimelineSec = Math.max(0, (clampedStartMs - clipStartMs) / 1000);
          const bufferOffsetSec = Math.min(buffer.duration - 0.02, alreadyTimelineSec * speed);

          source.start(baseTime + delaySec, Math.max(0, bufferOffsetSec));
          activeSourcesRef.current.push(source);
          trackNodesRef.current.set(clip.id, { gainNode, panNode, source });
        });

        playbackStartCtxTimeRef.current = baseTime;
        playbackOffsetMsRef.current = clampedStartMs;
        playheadMsRef.current = clampedStartMs;
        setPlayheadMs(clampedStartMs);
        setIsPlaying(true);

        const tick = () => {
          const elapsedMs = Math.max(0, (ctx.currentTime - playbackStartCtxTimeRef.current) * 1000);
          const nextPos = playbackOffsetMsRef.current + elapsedMs;
          if (nextPos >= contentEndMs) {
            if (isLoopingRef.current && contentEndMs > 500) {
              startPlayback(0);
              return;
            }
            stopPlayback();
            playheadMsRef.current = 0;
            setPlayheadMs(0);
            return;
          }
          playheadMsRef.current = nextPos;
          setPlayheadMs(nextPos);
          rafRef.current = requestAnimationFrame(tick);
        };
        rafRef.current = requestAnimationFrame(tick);
      } catch (err) {
        setStatusMsg({ type: 'err', text: err.message || 'Playback error' });
      } finally {
        setBusyAction('');
      }
    },
    [decodeClipAudio, ensureAudioContext, isClipEffectivelyMuted, onPauseGlobalPlayer, stopPlayback]
  );

  const handleTogglePlay = useCallback(() => {
    if (isPlaying) {
      stopPlayback();
    } else {
      startPlayback(playheadMsRef.current);
    }
  }, [isPlaying, stopPlayback, startPlayback]);

  const handleSeekByMs = useCallback(
    (deltaMs) => {
      if (clips.length === 0) return;
      const maxEndMs = Math.max(
        36000,
        ...clips.map((c) => (c.startMs || 0) + (c.durationMs || 0))
      );
      const targetMs = Math.max(
        0,
        Math.min(maxEndMs, Math.round(playheadMsRef.current + deltaMs))
      );
      playheadMsRef.current = targetMs;
      setPlayheadMs(targetMs);
      if (isPlaying) startPlayback(targetMs);
    },
    [clips, isPlaying, startPlayback]
  );

  // Keyboard shortcuts (Space = Play/Pause, Left/Right = -5s/+5s, Ctrl+Z = Undo, Ctrl+Y / Ctrl+Shift+Z = Redo)
  useEffect(() => {
    const isTextInputTarget = (target) => {
      if (!target) return false;
      if (target.isContentEditable) return true;
      const tag = (target.tagName || '').toLowerCase();
      if (tag === 'textarea' || tag === 'select') return true;
      if (tag === 'input') {
        const type = (target.type || 'text').toLowerCase();
        return !['range', 'button', 'checkbox', 'radio', 'submit', 'reset'].includes(type);
      }
      return false;
    };

    const onKeyDown = (e) => {
      if (!isActive) return;
      if (isTextInputTarget(e.target)) return;
      if ((e.code === 'Space' || e.key === ' ') && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault();
        if (!e.repeat) handleTogglePlay();
        return;
      }
      if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && !e.ctrlKey && !e.metaKey && !e.altKey) {
        const isRangeSlider =
          (e.target?.tagName || '').toLowerCase() === 'input' &&
          (e.target?.type || '').toLowerCase() === 'range';
        if (isRangeSlider) return;
        e.preventDefault();
        handleSeekByMs(e.key === 'ArrowRight' ? 5000 : -5000);
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        handleRedo();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isActive, handleTogglePlay, handleSeekByMs, handleUndo, handleRedo]);

  const handleStop = () => {
    stopPlayback();
    playheadMsRef.current = 0;
    setPlayheadMs(0);
  };

  const handleRewind = () => {
    playheadMsRef.current = 0;
    setPlayheadMs(0);
    if (isPlaying) startPlayback(0);
  };

  const handleRulerSeek = (e) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const clickX = Math.max(0, e.clientX - rect.left);
    const targetMs = Math.max(0, Math.round((clickX / Math.max(10, pxPerSecond)) * 1000));
    playheadMsRef.current = targetMs;
    setPlayheadMs(targetMs);
    if (isPlaying) startPlayback(targetMs);
  };

  // --- Track Import / Stem Separation ---
  const handleImportTrack = async (track, asNewLane = true) => {
    if (!track) return;
    setBusyAction('import');
    setStatusMsg(null);
    setLibraryPickerOpen(false);
    try {
      const wfRes = await api.getStudioWaveform(track.id);
      const wf = wfRes?.data || {};
      const durMs = wf.duration_ms || Math.round((track.duration || 30) * 1000);
      const colorIndex = clipsRef.current.length % DAW_TRACK_COLORS.length;
      const newClip = {
        id: makeClipId('track'),
        trackId: track.id,
        title: track.title,
        filename: `${track.title}.wav`,
        stemName: 'full',
        sourceFilename: null,
        isStem: false,
        audioUrl: `${api.resolveMediaUrl(track.stream_url || `/api/music/${track.id}/stream`)}?t=${Date.now()}`,
        peaks: wf.peaks || [],
        durationMs: durMs,
        startMs: 0,
        volume: 1.0,
        pan: 0.0,
        speed: 1.0,
        transpose: 0,
        muted: false,
        solo: false,
        colorIndex,
      };
      commitChange(() => {
        setClips((prev) => (asNewLane ? [...prev, newClip] : [newClip]));
        setSelectedClipId(newClip.id);
        setClipRanges((prev) => ({
          ...prev,
          [newClip.id]: { startMs: 0, endMs: Math.min(durMs, Math.max(2000, Math.round(durMs * 0.4))) },
        }));
      });
      if (clipsRef.current.length === 0) {
        setProjectBpm(track.tempo || 120);
        setProjectTitle(track.title);
      }
      setStatusMsg({ type: 'ok', text: `Imported "${track.title}" onto timeline.` });
    } catch (err) {
      setStatusMsg({ type: 'err', text: err.message });
    } finally {
      setBusyAction('');
    }
  };

  const handleSeparateStems = async (trackId, mode = splitMode) => {
    const tid = trackId || selectedClip?.trackId || tracks[0]?.id;
    const srcTrack = tracks.find((t) => Number(t.id) === Number(tid));
    if (!tid) return;

    stopPlayback();
    setBusyAction('separate');
    setStatusMsg(null);

    for (const key of Array.from(bufferCacheRef.current.keys())) {
      if (key.includes(`/stem/${tid}/`)) bufferCacheRef.current.delete(key);
    }

    try {
      let data = null;
      try {
        const enqueueRes = await api.separateStemsAsync(
          tid,
          mode,
          splitEnginePref,
          `stem:${tid}:${mode}:${splitEnginePref}:${Math.floor(Date.now() / 4000)}`
        );
        const jobId = enqueueRes?.data?.job?.job_id;
        if (jobId) {
          const completedJob = await api.waitForJob(jobId, {
            onProgress: (j) => {
              if (j.stage) {
                setStatusMsg({
                  type: 'ok',
                  text: `${j.stage} (${Number(j.progress || 0)}%)`,
                });
              }
            },
          });
          data = completedJob?.result;
        }
      } catch (asyncErr) {
        // Fallback to direct endpoint only if async route isn't reachable
        if (asyncErr?.status === 404) {
          const syncRes = await api.separateStems(tid, mode, splitEnginePref);
          data = syncRes?.data;
        } else {
          throw asyncErr;
        }
      }
      const cacheBust = Date.now();
      const newClips = (data?.stems || []).map((stem, i) => ({
        id: makeClipId(stem.stem_name),
        trackId: Number(tid),
        title: srcTrack?.title || `Track ${tid}`,
        filename: stem.filename,
        stemName: stem.stem_name,
        sourceFilename: null,
        isStem: true,
        audioUrl: `${api.resolveMediaUrl(stem.stream_url)}?v=${cacheBust}`,
        peaks: stem.peaks || [],
        durationMs: stem.duration_ms || 10000,
        startMs: 0,
        volume: 1.0,
        pan: 0.0,
        speed: 1.0,
        transpose: 0,
        muted: false,
        solo: false,
        colorIndex: i % DAW_TRACK_COLORS.length,
      }));

      if (newClips.length > 0) {
        commitChange(() => {
          setClips((prev) => {
            const withoutSource = prev.filter((c) => !(Number(c.trackId) === Number(tid) && !c.isStem));
            return [...withoutSource, ...newClips];
          });
          setSelectedClipId(newClips[0].id);
        });
      }
      setStatusMsg({
        type: 'ok',
        text: `Separated into ${newClips.length} instrument lanes (${
          data?.separation_engine?.startsWith('demucs') ? 'AI Split' : 'Fast Split'
        }).`,
      });
    } catch (err) {
      setStatusMsg({ type: 'err', text: err.message || 'Stem separation failed' });
    } finally {
      setBusyAction('');
    }
  };

  // --- Range Selection Tool Actions ---
  const activeRange = useMemo(() => {
    if (!selectedClip) return null;
    const r = clipRanges[selectedClip.id];
    if (r) return r;
    const dur = selectedClip.durationMs || 10000;
    return { startMs: 0, endMs: Math.min(dur, Math.max(1500, Math.round(dur * 0.35))) };
  }, [selectedClip, clipRanges]);

  const handleClipRangeChange = useCallback((clipId, nextRange) => {
    setClipRanges((prev) => ({ ...prev, [clipId]: nextRange }));
    setHasUnsavedChanges(true);
  }, []);

  const handlePreviewRange = async () => {
    if (!selectedClip || !activeRange) return;
    if (isRangePreviewPlaying) {
      stopRangePreview();
      return;
    }
    onPauseGlobalPlayer?.();
    stopPlayback();

    try {
      const ctx = await ensureAudioContext();
      const buffer = await decodeClipAudio(ctx, selectedClip.audioUrl);
      const speed = Math.max(0.5, Math.min(1.5, selectedClip.speed ?? 1.0));
      const transpose = Math.max(-12, Math.min(12, selectedClip.transpose ?? 0));

      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.playbackRate.value = speed;
      if (source.detune) source.detune.value = transpose * 100;

      const gainNode = ctx.createGain();
      gainNode.gain.value = Math.max(0, Math.min(1.5, selectedClip.volume ?? 1.0));
      source.connect(gainNode);
      gainNode.connect(masterGainRef.current);

      const startSec = Math.max(0, activeRange.startMs / 1000);
      const durSec = Math.max(0.25, (activeRange.endMs - activeRange.startMs) / 1000);
      source.onended = () => setIsRangePreviewPlaying(false);
      source.start(0, startSec, Math.min(buffer.duration - startSec, durSec));
      rangePreviewSourceRef.current = source;
      setIsRangePreviewPlaying(true);
    } catch (err) {
      setStatusMsg({ type: 'err', text: err.message });
    }
  };

  const handleCutRange = async (mode) => {
    if (!selectedClip || !activeRange) return;
    stopPlayback();
    setBusyAction(mode);
    setStatusMsg(null);
    try {
      const res = await api.cutStudioRange({
        track_id: selectedClip.trackId,
        stem_name: selectedClip.isStem ? selectedClip.stemName : null,
        source_filename: selectedClip.sourceFilename || null,
        start_ms: Math.round(activeRange.startMs),
        end_ms: Math.round(activeRange.endMs),
        mode,
      });
      const data = res?.data;
      const newUrl = api.resolveMediaUrl(data.stream_url);
      commitChange(() => {
        setClips((prev) =>
          prev.map((c) =>
            c.id === selectedClip.id
              ? {
                  ...c,
                  filename: data.filename,
                  sourceFilename: data.filename,
                  isStem: false,
                  audioUrl: newUrl,
                  peaks: data.peaks || [],
                  durationMs: data.duration_ms,
                }
              : c
          )
        );
        setClipRanges((prev) => ({
          ...prev,
          [selectedClip.id]: {
            startMs: 0,
            endMs: Math.min(data.duration_ms, Math.max(1000, Math.round(data.duration_ms * 0.4))),
          },
        }));
      });
      setStatusMsg({
        type: 'ok',
        text:
          mode === 'delete_selection'
            ? `Deleted ${(activeRange.startMs / 1000).toFixed(1)}s–${(activeRange.endMs / 1000).toFixed(1)}s cleanly from audio file.`
            : `Kept only ${(activeRange.startMs / 1000).toFixed(1)}s–${(activeRange.endMs / 1000).toFixed(1)}s and removed the rest.`,
      });
    } catch (err) {
      setStatusMsg({ type: 'err', text: err.message });
    } finally {
      setBusyAction('');
    }
  };

  // --- Split Clip at Playhead ---
  const handleSplitAtPlayhead = async () => {
    if (!selectedClip) return;
    const speed = Math.max(0.5, Math.min(1.5, selectedClip.speed ?? 1.0));
    const localTimelineMs = playheadMsRef.current - (selectedClip.startMs || 0);
    const clipSplitMs = Math.round(localTimelineMs * speed);
    if (clipSplitMs <= 250 || clipSplitMs >= (selectedClip.durationMs || 0) - 250) {
      setStatusMsg({
        type: 'err',
        text: 'Move the white playhead inside the selected clip before splitting at playhead.',
      });
      return;
    }

    stopPlayback();
    setBusyAction('split-clip');
    setStatusMsg(null);
    try {
      const res = await api.splitStudioClip({
        track_id: selectedClip.trackId,
        stem_name: selectedClip.isStem ? selectedClip.stemName : null,
        source_filename: selectedClip.sourceFilename || null,
        split_ms: clipSplitMs,
      });
      const { left, right } = res?.data || {};
      const leftClip = {
        ...selectedClip,
        id: makeClipId('splitL'),
        filename: left.filename,
        sourceFilename: left.filename,
        isStem: false,
        audioUrl: api.resolveMediaUrl(left.stream_url),
        peaks: left.peaks,
        durationMs: left.duration_ms,
      };
      const rightClip = {
        ...selectedClip,
        id: makeClipId('splitR'),
        filename: right.filename,
        sourceFilename: right.filename,
        isStem: false,
        audioUrl: api.resolveMediaUrl(right.stream_url),
        peaks: right.peaks,
        durationMs: right.duration_ms,
        startMs: (selectedClip.startMs || 0) + Math.round(left.duration_ms / speed),
        colorIndex: ((selectedClip.colorIndex ?? 0) + 1) % DAW_TRACK_COLORS.length,
      };

      commitChange(() => {
        setClips((prev) => {
          const idx = prev.findIndex((c) => c.id === selectedClip.id);
          if (idx < 0) return prev;
          const copy = [...prev];
          copy.splice(idx, 1, leftClip, rightClip);
          return copy;
        });
        setSelectedClipId(rightClip.id);
      });
      setStatusMsg({
        type: 'ok',
        text: `Split clip into two editable audio tracks at ${(clipSplitMs / 1000).toFixed(1)}s.`,
      });
    } catch (err) {
      setStatusMsg({ type: 'err', text: err.message });
    } finally {
      setBusyAction('');
    }
  };

  // --- Merge Timeline / Library Tracks ---
  const handleMergeTimeline = async () => {
    const distinctIds = Array.from(new Set(clips.map((c) => Number(c.trackId))));
    if (clips.length < 2) {
      setStatusMsg({ type: 'err', text: 'Add at least 2 tracks or clips on the timeline to merge.' });
      return;
    }
    stopPlayback();
    setBusyAction('merge');
    setStatusMsg(null);
    try {
      let data;
      if (distinctIds.length >= 2) {
        const res = await api.mergeTracks({
          track_ids: distinctIds,
          crossfade_ms: 600,
          save_as_track: false,
          title: `${projectTitle} (Merged)`,
        });
        data = res?.data;
      } else {
        const res = await api.renderStudioMix({
          clips: clips.map((c) => ({
            track_id: c.trackId,
            stem_name: c.isStem ? c.stemName : null,
            source_filename: c.sourceFilename || null,
            start_ms: Math.round(c.startMs || 0),
            volume: Number(c.volume ?? 1),
            pan: Number(c.pan ?? 0),
            speed: Number(c.speed ?? 1),
            transpose: Number(c.transpose ?? 0),
            muted: Boolean(c.muted),
            solo: Boolean(c.solo),
          })),
          export_format: 'wav',
          save_as_track: false,
          title: `${projectTitle} (Merged)`,
        });
        data = res?.data;
      }

      const mergedClip = {
        id: makeClipId('merged'),
        trackId: distinctIds[0],
        title: `${projectTitle} (Merged)`,
        filename: data.filename,
        stemName: 'full',
        sourceFilename: data.filename,
        isStem: false,
        audioUrl: api.resolveMediaUrl(data.stream_url || data.download_url),
        peaks: data.peaks || [],
        durationMs: data.duration_ms,
        startMs: 0,
        volume: 1.0,
        pan: 0.0,
        speed: 1.0,
        transpose: 0,
        muted: false,
        solo: false,
        colorIndex: 2,
      };
      commitChange(() => {
        setClips([mergedClip]);
        setSelectedClipId(mergedClip.id);
      });
      setStatusMsg({
        type: 'ok',
        text: `Merged ${clips.length} tracks into "${data.filename}" cleanly.`,
      });
    } catch (err) {
      setStatusMsg({ type: 'err', text: err.message });
    } finally {
      setBusyAction('');
    }
  };

  // --- Extend Selected Track ---
  const handleExtendSelected = async (extraSec = 15) => {
    if (!selectedClip) return;
    stopPlayback();
    setBusyAction('extend');
    setStatusMsg(null);
    try {
      const res = await api.extendTrack({
        track_id: selectedClip.trackId,
        extra_seconds: extraSec,
        extend_mode: 'ai_continuation',
        fade_out_sec: 1.5,
        save_as_track: false,
      });
      const data = res?.data;
      commitChange(() => {
        setClips((prev) =>
          prev.map((c) =>
            c.id === selectedClip.id
              ? {
                  ...c,
                  filename: data.filename,
                  sourceFilename: data.filename,
                  isStem: false,
                  audioUrl: api.resolveMediaUrl(data.stream_url),
                  peaks: data.peaks || [],
                  durationMs: data.duration_ms,
                }
              : c
          )
        );
      });
      setStatusMsg({ type: 'ok', text: `Extended clip by +${extraSec}s cleanly.` });
    } catch (err) {
      setStatusMsg({ type: 'err', text: err.message });
    } finally {
      setBusyAction('');
    }
  };

  // --- Render / Save / Export Final Mix ---
  const handleExportOrSave = async ({ format = exportFormat, saveAsTrack = false, download = true }) => {
    if (clips.length === 0) {
      setStatusMsg({ type: 'err', text: 'Import at least one track before exporting.' });
      return;
    }
    stopPlayback();
    setExportMenuOpen(false);
    setBusyAction(saveAsTrack ? 'save' : 'export');
    setStatusMsg(null);
    try {
      const res = await api.renderStudioMix({
        clips: clips.map((c) => ({
          track_id: c.trackId,
          stem_name: c.isStem ? c.stemName : null,
          source_filename: c.sourceFilename || null,
          start_ms: Math.round(c.startMs || 0),
          volume: Number(c.volume ?? 1),
          pan: Number(c.pan ?? 0),
          speed: Number(c.speed ?? 1),
          transpose: Number(c.transpose ?? 0),
          muted: Boolean(c.muted),
          solo: Boolean(c.solo),
        })),
        export_format: format,
        save_as_track: saveAsTrack,
        title: projectTitle.trim() || 'Cadence Studio Mix',
      });
      const data = res?.data;
      if (saveAsTrack) {
        await onLibraryUpdated?.();
        setHasUnsavedChanges(false);
      }
      if (download && data?.download_url) {
        const a = document.createElement('a');
        a.href = api.resolveMediaUrl(data.download_url);
        a.download = data.filename || `studio_mix.${format}`;
        document.body.appendChild(a);
        a.click();
        a.remove();
      }
      setStatusMsg({
        type: 'ok',
        text: saveAsTrack
          ? `Saved "${data?.track?.title}" to Library (${format.toUpperCase()}).`
          : `Exported ${format.toUpperCase()} (${((data?.duration_ms || 0) / 1000).toFixed(1)}s).`,
      });
    } catch (err) {
      setStatusMsg({ type: 'err', text: err.message });
    } finally {
      setBusyAction('');
    }
  };

  // --- Groq AI Timeline Command ---
  const handleRunAiCommand = async () => {
    const instruction = aiPrompt.trim();
    if (!instruction) return;
    setBusyAction('ai');
    setStatusMsg(null);
    try {
      const stems = Array.from(new Set(clips.map((c) => (c.stemName || 'full').toLowerCase())));
      const res = await api.studioAiCommand({
        instruction,
        stems: stems.length ? stems : ['piano', 'drums', 'bass', 'guitar', 'other'],
        duration_sec: Math.round(timelineDurationMs / 1000),
      });
      const { actions = [], summary } = res?.data || {};
      const laneActions = actions.filter((a) =>
        ['mute', 'unmute', 'solo', 'unsolo', 'volume'].includes(a.type)
      );
      if (laneActions.length > 0 && clips.length > 0) {
        commitChange(() => {
          setClips((prev) =>
            prev.map((clip) => {
              let next = { ...clip };
              laneActions.forEach((act) => {
                const tgt = act.stem ? String(act.stem).toLowerCase() : null;
                const match = !tgt || tgt === 'all' || (next.stemName || '').toLowerCase() === tgt;
                if (!match) return;
                if (act.type === 'mute') next.muted = true;
                if (act.type === 'unmute') next.muted = false;
                if (act.type === 'solo') next.solo = true;
                if (act.type === 'unsolo') next.solo = false;
                if (act.type === 'volume' && act.volume != null) {
                  next.volume = Math.max(0, Math.min(1.5, Number(act.volume)));
                }
              });
              return next;
            })
          );
        });
      }
      if (actions.some((a) => a.type === 'separate')) {
        await handleSeparateStems();
      }
      setAiPrompt('');
      setStatusMsg({ type: 'ok', text: summary || 'Applied AI studio edit.' });
    } catch (err) {
      setStatusMsg({ type: 'err', text: err.message });
    } finally {
      setBusyAction('');
    }
  };

  // Update selected clip property helper
  const updateSelectedProp = (prop, val, commitImmediately = false) => {
    if (!selectedClip) return;
    if (commitImmediately) {
      commitChange(() =>
        setClips((prev) => prev.map((c) => (c.id === selectedClip.id ? { ...c, [prop]: val } : c)))
      );
    } else {
      ensureGestureSnapshot();
      setClips((prev) => prev.map((c) => (c.id === selectedClip.id ? { ...c, [prop]: val } : c)));
    }
  };

  // Timeline ruler tick marks every 4 seconds
  const rulerTicks = useMemo(() => {
    const totalSecs = Math.ceil(timelineDurationMs / 1000);
    const step = pxPerSecond < 24 ? 8 : pxPerSecond < 45 ? 4 : 2;
    const out = [];
    for (let s = 0; s <= totalSecs; s += step) {
      out.push({ sec: s, leftPx: s * pxPerSecond, barLabel: Math.floor((s * (projectBpm / 60)) / 4) + 1 });
    }
    return out;
  }, [timelineDurationMs, pxPerSecond, projectBpm]);

  const selectedColor = selectedClip
    ? DAW_TRACK_COLORS[(selectedClip.colorIndex ?? 0) % DAW_TRACK_COLORS.length]
    : DAW_TRACK_COLORS[0];

  return (
    <div className="daw-dark-scope -mx-4 sm:-mx-6 lg:-mx-8 -mt-4 bg-[#0B0D12] border border-[#1E2230] rounded-2xl overflow-hidden shadow-[0_24px_64px_rgba(0,0,0,0.65)] text-[#E5E7EB]">
      {/* 1. TOP DAW TRANSPORT HEADER */}
      <div className="bg-[#101219] border-b border-[#1E2230] px-4 py-2.5 flex flex-wrap items-center justify-between gap-3">
        {/* Left: Studio Name & Project Input */}
        <div className="flex items-center gap-3 min-w-0">
          <span className="text-sm font-bold tracking-wide text-white whitespace-nowrap">
            Cadence Studio
          </span>
          <span className="text-[#2D3348]">|</span>
          <div className="flex items-center gap-2 bg-[#171A24] border border-[#262B3A] rounded-lg px-2.5 py-1">
            <span className="text-[10px] font-semibold uppercase tracking-wider text-[#22D3EE]">
              Project
            </span>
            <input
              type="text"
              value={projectTitle}
              onChange={(e) => {
                setProjectTitle(e.target.value);
                if (clips.length > 0) setHasUnsavedChanges(true);
              }}
              className="bg-transparent text-xs font-medium text-white focus:outline-none w-32 sm:w-40 truncate"
            />
            {hasUnsavedChanges && (
              <span
                className="text-[10px] font-semibold text-amber-300 bg-amber-500/15 border border-amber-400/35 rounded px-1.5 py-0.5 whitespace-nowrap"
                title="Active edits are automatically preserved in this workspace"
              >
                Unsaved
              </span>
            )}
          </div>
          <div className="hidden xl:flex items-center gap-1.5 text-xs font-mono text-[#9CA3AF] bg-[#151821] border border-[#232736] rounded-lg px-2.5 py-1">
            <span>{projectBpm} BPM</span>
          </div>
          {confirmNewProject ? (
            <div className="flex items-center gap-1 rounded-lg bg-rose-500/15 border border-rose-400/40 px-2 py-1 text-[11px]">
              <span className="text-rose-200 font-medium whitespace-nowrap">Start new?</span>
              <button
                type="button"
                onClick={() => {
                  stopPlayback();
                  setClips([]);
                  setSelectedClipId(null);
                  setClipRanges({});
                  setUndoStack([]);
                  setRedoStack([]);
                  playheadMsRef.current = 0;
                  setPlayheadMs(0);
                  setProjectTitle('Untitled Project');
                  setProjectBpm(120);
                  setAiPrompt('');
                  setHasUnsavedChanges(false);
                  setCloudProjectId(null);
                  setConfirmNewProject(false);
                  setStatusMsg(null);
                  bufferCacheRef.current.clear();
                  clearStudioSession(userId);
                }}
                className="px-1.5 py-0.5 rounded bg-rose-500/30 text-white font-semibold hover:bg-rose-500/50"
              >
                Reset
              </button>
              <button
                type="button"
                onClick={() => setConfirmNewProject(false)}
                className="p-0.5 text-[#9CA3AF] hover:text-white"
                title="Cancel"
              >
                <X className="w-3 h-3" />
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => {
                if (clips.length === 0 && !hasUnsavedChanges && projectTitle === 'Untitled Project') return;
                setConfirmNewProject(true);
              }}
              disabled={clips.length === 0 && !hasUnsavedChanges && projectTitle === 'Untitled Project'}
              title="Start a brand-new empty Studio project"
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#171A24] border border-[#262B3A] px-2.5 py-1 text-xs font-medium text-[#D1D5DB] hover:text-white hover:border-[#38BDF8]/50 disabled:opacity-35"
            >
              <FilePlus2 className="w-3.5 h-3.5 text-[#22D3EE]" />
              <span className="hidden sm:inline">New Project</span>
            </button>
          )}
        </div>

        {/* Center: Transport Controls + Timecode + Master Gain */}
        <div className="flex items-center gap-3">
          <div className="flex items-center gap-1.5 bg-[#151821] border border-[#232736] rounded-full px-3 py-1">
            <button
              type="button"
              onClick={handleRewind}
              disabled={clips.length === 0}
              title="Rewind to 0:00"
              className="p-1.5 text-[#9CA3AF] hover:text-white disabled:opacity-35"
            >
              <SkipBack className="w-3.5 h-3.5" />
            </button>

            <button
              type="button"
              onClick={handleTogglePlay}
              disabled={clips.length === 0 || busyAction === 'audio-decode'}
              title={isPlaying ? 'Pause' : 'Play Multitrack'}
              className="w-8 h-8 rounded-full bg-white text-[#0B0D12] hover:scale-105 transition flex items-center justify-center disabled:opacity-35"
            >
              {busyAction === 'audio-decode' ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : isPlaying ? (
                <Pause className="w-4 h-4" />
              ) : (
                <Play className="w-4 h-4 translate-x-[1px]" />
              )}
            </button>

            <button
              type="button"
              onClick={handleStop}
              disabled={clips.length === 0}
              title="Stop"
              className="p-1.5 text-[#9CA3AF] hover:text-white disabled:opacity-35"
            >
              <Square className="w-3.5 h-3.5" />
            </button>

            <button
              type="button"
              onClick={() => setIsLooping((v) => !v)}
              title="Toggle Loop Playback"
              className={`p-1.5 rounded-full transition ${
                isLooping ? 'text-[#22D3EE] bg-[#22D3EE]/15' : 'text-[#9CA3AF] hover:text-white'
              }`}
            >
              <Repeat className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="hidden md:flex items-center gap-3 font-mono text-xs bg-[#151821] border border-[#232736] rounded-lg px-3 py-1.5">
            <span className="text-white">{formatTimecode(playheadMs)}</span>
            <span className="text-[#4B5563]">|</span>
            <span className="text-[#9CA3AF]">{formatBarBeat(playheadMs, projectBpm)}</span>
          </div>

          <div className="hidden lg:flex items-center gap-2 text-[#9CA3AF]">
            <Volume2 className="w-3.5 h-3.5" />
            <input
              type="range"
              min={0}
              max={100}
              value={Math.round(masterVolume * 100)}
              onChange={(e) => setMasterVolume(Number(e.target.value) / 100)}
              title={`Master Volume: ${Math.round(masterVolume * 100)}%`}
              className="w-20 h-1 accent-white bg-[#262B3A] rounded-full cursor-pointer"
            />
          </div>
        </div>

        {/* Right: Undo, Redo, Zoom, Export, Inspector Toggle */}
        <div className="flex items-center gap-1.5 relative">
          <button
            type="button"
            onClick={handleUndo}
            disabled={undoStack.length === 0}
            title="Undo (Ctrl+Z)"
            className="p-2 rounded-lg bg-[#171A24] border border-[#262B3A] text-[#D1D5DB] hover:text-white disabled:opacity-30"
          >
            <Undo2 className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={handleRedo}
            disabled={redoStack.length === 0}
            title="Redo (Ctrl+Y)"
            className="p-2 rounded-lg bg-[#171A24] border border-[#262B3A] text-[#D1D5DB] hover:text-white disabled:opacity-30"
          >
            <Redo2 className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={() => setPxPerSecond((z) => Math.max(16, z - 8))}
            title="Zoom Out Timeline"
            className="p-2 rounded-lg bg-[#171A24] border border-[#262B3A] text-[#D1D5DB] hover:text-white"
          >
            <ZoomOut className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setPxPerSecond((z) => Math.min(110, z + 8))}
            title="Zoom In Timeline"
            className="p-2 rounded-lg bg-[#171A24] border border-[#262B3A] text-[#D1D5DB] hover:text-white"
          >
            <ZoomIn className="w-3.5 h-3.5" />
          </button>

          {/* Cloud Sync & Saved Projects */}
          {firebaseUid && (
            <div className="relative">
              <button
                type="button"
                onClick={() => setCloudDrawerOpen((v) => !v)}
                title="Cloud Studio Projects"
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#171A24] border border-[#262B3A] px-2.5 py-1.5 text-xs font-medium text-[#D1D5DB] hover:text-white hover:border-[#38BDF8]/50"
              >
                <Cloud
                  className={`w-3.5 h-3.5 ${
                    cloudSyncState === 'syncing'
                      ? 'text-[#FACC15] animate-pulse'
                      : cloudSyncState === 'error'
                      ? 'text-rose-400'
                      : 'text-[#38BDF8]'
                  }`}
                />
                <span className="hidden sm:inline">
                  {cloudSyncState === 'syncing' ? 'Syncing' : 'Cloud'}
                </span>
              </button>

              {cloudDrawerOpen && (
                <div className="absolute right-0 mt-2 w-72 rounded-xl bg-[#161923] border border-[#2A2F42] shadow-2xl p-3 z-50 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-white flex items-center gap-1.5">
                      <FolderOpen className="w-3.5 h-3.5 text-[#38BDF8]" />
                      Cloud Studio Projects
                    </span>
                    <button
                      type="button"
                      onClick={() => setCloudDrawerOpen(false)}
                      className="text-[#9CA3AF] hover:text-white"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  <button
                    type="button"
                    disabled={Boolean(busyAction)}
                    onClick={handleSaveCloudProject}
                    className="w-full py-2 px-3 rounded-lg bg-gradient-to-r from-[#2563EB] to-[#0EA5E9] text-white text-xs font-bold hover:brightness-110 disabled:opacity-45 flex items-center justify-center gap-1.5"
                  >
                    {busyAction === 'cloud-save' ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Save className="w-3.5 h-3.5" />
                    )}
                    Save "{projectTitle || 'Untitled Project'}" to Cloud
                  </button>

                  <div className="max-h-52 overflow-y-auto space-y-1.5 pt-1 border-t border-[#232736]">
                    {cloudProjects.length === 0 ? (
                      <p className="text-[11px] text-[#9CA3AF] text-center py-3">
                        No cloud studio projects saved yet.
                      </p>
                    ) : (
                      cloudProjects.map((proj) => (
                        <div
                          key={proj.id}
                          className="flex items-center justify-between gap-2 rounded-lg bg-[#0F121A] border border-[#232736] px-2.5 py-2"
                        >
                          <button
                            type="button"
                            onClick={() => handleLoadCloudProject(proj)}
                            className="flex-1 min-w-0 text-left"
                          >
                            <div className="text-xs font-semibold text-white truncate flex items-center gap-1.5">
                              <span className="truncate">
                                {proj.projectTitle || 'Untitled Project'}
                              </span>
                              {proj.isActiveWorkspace && (
                                <span className="text-[9px] px-1.5 py-0.5 rounded bg-[#38BDF8]/15 text-[#38BDF8] shrink-0">
                                  Auto
                                </span>
                              )}
                            </div>
                            <div className="text-[10px] text-[#9CA3AF]">
                              {proj.clipCount ?? proj.clips?.length ?? 0} tracks • {proj.projectBpm || 120} BPM
                            </div>
                          </button>
                          {!proj.isActiveWorkspace && (
                            <button
                              type="button"
                              onClick={() => handleDeleteCloudProject(proj.id)}
                              title="Delete cloud project"
                              className="p-1 text-[#9CA3AF] hover:text-rose-400 shrink-0"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Export Dropdown */}
          <div className="relative">
            <button
              type="button"
              disabled={clips.length === 0 || Boolean(busyAction)}
              onClick={() => setExportMenuOpen((v) => !v)}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-white text-[#0B0D12] text-xs font-bold hover:bg-gray-100 disabled:opacity-40"
            >
              {busyAction === 'export' || busyAction === 'save' ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Download className="w-3.5 h-3.5" />
              )}
              Export
            </button>

            {exportMenuOpen && (
              <div className="absolute right-0 mt-2 w-52 rounded-xl bg-[#161923] border border-[#2A2F42] shadow-2xl p-1.5 z-40 space-y-1">
                <button
                  type="button"
                  onClick={() => handleExportOrSave({ format: 'wav', saveAsTrack: true, download: false })}
                  className="w-full text-left px-3 py-2 rounded-lg text-xs text-white hover:bg-[#232838] flex items-center gap-2"
                >
                  <Save className="w-3.5 h-3.5 text-[#22D3EE]" />
                  Save to Music Library
                </button>
                <button
                  type="button"
                  onClick={() => handleExportOrSave({ format: 'wav', saveAsTrack: false, download: true })}
                  className="w-full text-left px-3 py-2 rounded-lg text-xs text-white hover:bg-[#232838] flex items-center gap-2"
                >
                  <Download className="w-3.5 h-3.5 text-[#84CC16]" />
                  Download WAV (Lossless)
                </button>
                <button
                  type="button"
                  onClick={() => handleExportOrSave({ format: 'mp3', saveAsTrack: false, download: true })}
                  className="w-full text-left px-3 py-2 rounded-lg text-xs text-white hover:bg-[#232838] flex items-center gap-2"
                >
                  <Download className="w-3.5 h-3.5 text-[#A855F7]" />
                  Download MP3 (320k)
                </button>
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={handleOpenTutorial}
            title="Watch CADENCE Studio Tutorial"
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#171A24] border border-[#34D399]/35 px-2.5 py-1.5 text-xs font-semibold text-[#6EE7B7] hover:bg-[#1D2832] hover:border-[#34D399]/65 transition whitespace-nowrap"
          >
            <PlayCircle className="w-3.5 h-3.5 text-[#34D399]" />
            <span className="hidden sm:inline">Studio Tutorial</span>
          </button>

          <button
            type="button"
            onClick={() => setRightPanelOpen((v) => !v)}
            title="Toggle Properties Inspector"
            className="p-2 rounded-lg bg-[#171A24] border border-[#262B3A] text-[#D1D5DB] hover:text-white"
          >
            {rightPanelOpen ? (
              <PanelRightClose className="w-3.5 h-3.5" />
            ) : (
              <PanelRightOpen className="w-3.5 h-3.5" />
            )}
          </button>
        </div>
      </div>

      {/* 2. DAW EDITING TOOLBAR (Range Tool, Split, Trim, Merge, Status) */}
      <div className="bg-[#12151E] border-b border-[#1E2230] px-4 py-2 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setRangeToolActive((v) => !v)}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border transition ${
              rangeToolActive
                ? 'bg-[#FACC15] text-[#0B0D12] border-[#FACC15]'
                : 'bg-[#171A24] text-[#D1D5DB] border-[#262B3A] hover:text-white'
            }`}
            title="Enable Range Selection Tool to highlight and cut/keep portions of a clip"
          >
            <Crop className="w-3.5 h-3.5" />
            Range Selection {rangeToolActive ? 'ON' : ''}
          </button>

          {selectedClip && activeRange && (
            <>
              <button
                type="button"
                onClick={handlePreviewRange}
                className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs border transition ${
                  isRangePreviewPlaying
                    ? 'bg-[#22D3EE] text-[#0B0D12] border-[#22D3EE] font-semibold'
                    : 'bg-[#171A24] text-[#D1D5DB] border-[#262B3A] hover:text-white'
                }`}
              >
                {isRangePreviewPlaying ? <Square className="w-3 h-3" /> : <Play className="w-3 h-3" />}
                Preview ({(activeRange.startMs / 1000).toFixed(1)}s–{(activeRange.endMs / 1000).toFixed(1)}s)
              </button>

              <button
                type="button"
                disabled={Boolean(busyAction)}
                onClick={() => handleCutRange('delete_selection')}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs bg-rose-500/15 text-rose-300 border border-rose-500/35 hover:bg-rose-500/25"
                title="Delete the selected portion while retaining the rest of the clip"
              >
                <Trash2 className="w-3 h-3" />
                Delete Selection
              </button>

              <button
                type="button"
                disabled={Boolean(busyAction)}
                onClick={() => handleCutRange('keep_selection')}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs bg-[#22D3EE]/15 text-[#22D3EE] border border-[#22D3EE]/35 hover:bg-[#22D3EE]/25"
                title="Keep only the selected portion and delete everything outside it"
              >
                <Check className="w-3 h-3" />
                Trim / Keep Selection
              </button>
            </>
          )}

          <span className="text-[#2D3348] mx-1">|</span>

          <button
            type="button"
            disabled={!selectedClip || Boolean(busyAction)}
            onClick={handleSplitAtPlayhead}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs bg-[#171A24] text-[#D1D5DB] border border-[#262B3A] hover:text-white disabled:opacity-35"
            title="Split selected clip into two files at the playhead"
          >
            <Scissors className="w-3.5 h-3.5 text-[#22D3EE]" />
            Split Clip
          </button>

          <button
            type="button"
            disabled={clips.length < 2 || Boolean(busyAction)}
            onClick={handleMergeTimeline}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs bg-[#171A24] text-[#D1D5DB] border border-[#262B3A] hover:text-white disabled:opacity-35"
            title="Merge tracks into one unified audio track"
          >
            <Layers className="w-3.5 h-3.5 text-[#84CC16]" />
            Merge
          </button>
        </div>

        {/* Inline Status Indicator */}
        {statusMsg && (
          <div
            className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs border ${
              statusMsg.type === 'err'
                ? 'bg-rose-500/15 border-rose-500/40 text-rose-200'
                : 'bg-[#22D3EE]/10 border-[#22D3EE]/35 text-[#E0F2FE]'
            }`}
          >
            {statusMsg.type === 'err' ? (
              <AlertCircle className="w-3.5 h-3.5 text-rose-400" />
            ) : (
              <CheckCircle2 className="w-3.5 h-3.5 text-[#22D3EE]" />
            )}
            <span className="max-w-md truncate">{statusMsg.text}</span>
          </div>
        )}
      </div>

      {/* Subtle First-Time Studio Welcome Banner */}
      {isActive && showTutorialWelcome && (
        <div className="bg-[#111924] border-b border-[#34D399]/25 px-4 py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-2 text-[#D1FAE5]">
            <PlayCircle className="w-4 h-4 text-[#34D399] shrink-0" />
            <span>
              <strong className="text-white">New here? Watch tutorial</strong>{' '}
              <span className="text-[#9CA3AF]">
                — Learn timeline clips, AI stems, range editing, and exporting in under a minute.
              </span>
            </span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                markTutorialState('started');
                handleOpenTutorial();
              }}
              className="rounded-lg bg-[#34D399] px-3 py-1 text-[11px] font-bold text-[#050914] hover:brightness-110 transition"
            >
              Watch Tutorial
            </button>
            <button
              type="button"
              onClick={() => markTutorialState('skipped')}
              className="rounded-lg border border-[#2A3244] bg-[#171C28] px-3 py-1 text-[11px] font-medium text-[#9CA3AF] hover:text-white transition"
            >
              Skip for Now
            </button>
          </div>
        </div>
      )}

      {/* 3. MAIN 3-PANE DAW BODY */}
      <div className="flex min-h-[540px] max-h-[72vh]">
        {/* FAR-LEFT VERTICAL LIBRARY ARTWORK IMPORT STRIP (Reference Image Left Rail) */}
        <aside className="w-[74px] shrink-0 bg-[#0D0F15] border-r border-[#1E2230] flex flex-col items-center py-2.5 gap-2 overflow-y-auto">
          <div className="text-[9px] font-bold uppercase tracking-wider text-[#6B7280] mb-0.5">
            Library
          </div>
          {tracks.map((t, idx) => {
            const isLoaded = clips.some((c) => Number(c.trackId) === Number(t.id));
            return (
              <button
                key={t.id}
                type="button"
                disabled={Boolean(busyAction)}
                onClick={() => handleImportTrack(t, true)}
                title={`Import "${t.title}" (${t.tempo} BPM, ${Math.round(t.duration)}s)`}
                className={`group relative w-12 h-12 rounded-xl bg-gradient-to-br ${artworkGradientForTrack(
                  t,
                  idx
                )} p-1.5 flex flex-col justify-end text-left transition hover:scale-105 shrink-0 ${
                  isLoaded ? 'ring-2 ring-[#22D3EE]' : 'opacity-85 hover:opacity-100'
                }`}
              >
                <span className="absolute inset-0 bg-black/25 rounded-xl group-hover:bg-black/10 transition" />
                <span className="relative z-10 text-[9px] font-bold text-white leading-tight line-clamp-2 drop-shadow">
                  {t.title}
                </span>
                <span className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-[#22D3EE] text-[#0B0D12] opacity-0 group-hover:opacity-100 transition flex items-center justify-center shadow">
                  <Plus className="w-2.5 h-2.5" />
                </span>
              </button>
            );
          })}
          {tracks.length === 0 && (
            <span className="text-[10px] text-[#6B7280] text-center px-1">Empty</span>
          )}
        </aside>

        {/* CENTER UNIFIED TRACK HEADERS + SCROLLABLE MEASURE TIMELINE */}
        <div className="flex-1 min-w-0 flex flex-col bg-[#0B0D12]">
          {/* Scrollable Track Rows Area */}
          <div className="flex-1 overflow-auto relative">
            {/* Timeline Sticky Top Ruler Bar */}
            <div className="sticky top-0 z-30 flex bg-[#11131B] border-b border-[#232736]">
              {/* Track List Toolbar Header */}
              <div className="sticky left-0 z-30 w-[248px] shrink-0 bg-[#14161F] border-r border-[#232736] px-3 py-2 flex items-center justify-between">
                <button
                  type="button"
                  onClick={() => setLibraryPickerOpen((v) => !v)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-[#1E2230] hover:bg-[#272D40] text-[11px] font-semibold text-white"
                >
                  <Plus className="w-3.5 h-3.5 text-[#22D3EE]" />
                  Add Track
                </button>

                <button
                  type="button"
                  disabled={!selectedClip && tracks.length === 0}
                  onClick={() => handleSeparateStems()}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded bg-[#1E2230] hover:bg-[#272D40] text-[11px] font-medium text-[#22D3EE]"
                  title="Separate selected track into individual instrument stems"
                >
                  {busyAction === 'separate' ? (
                    <Loader2 className="w-3 h-3 animate-spin" />
                  ) : (
                    <Sparkles className="w-3 h-3" />
                  )}
                  AI Stems
                </button>
              </div>

              {/* Measure / Seconds Timeline Ruler */}
              <div
                onClick={handleRulerSeek}
                style={{ width: `${timelineWidthPx}px` }}
                title="Click ruler to seek playhead position"
                className="relative shrink-0 h-9 cursor-pointer select-none bg-[#0F1118]"
              >
                {rulerTicks.map((tk) => (
                  <div
                    key={tk.sec}
                    style={{ left: `${tk.leftPx}px` }}
                    className="absolute top-0 bottom-0 border-l border-[#232736] pl-1.5 flex flex-col justify-center"
                  >
                    <span className="text-[10px] font-mono text-[#9CA3AF] leading-none">
                      {tk.barLabel}
                    </span>
                    <span className="text-[9px] font-mono text-[#4B5563] leading-none mt-0.5">
                      {tk.sec}s
                    </span>
                  </div>
                ))}

                {/* Playhead Cap */}
                <div
                  style={{ left: `${Math.max(0, (playheadMs / 1000) * pxPerSecond)}px` }}
                  className="absolute top-0 bottom-0 w-[1.5px] bg-white z-20"
                >
                  <div className="w-2.5 h-2.5 rounded-full bg-white -ml-[4px] mt-0.5 shadow" />
                </div>
              </div>
            </div>

            {/* Quick Add-Track Dropdown Picker */}
            {libraryPickerOpen && (
              <div className="sticky left-2 z-30 m-2 w-72 rounded-xl bg-[#161924] border border-[#2B3145] p-2.5 shadow-2xl space-y-1.5">
                <div className="text-[11px] font-semibold text-[#9CA3AF] px-1">
                  Import from Music Library
                </div>
                <div className="max-h-44 overflow-y-auto space-y-1">
                  {tracks.map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => handleImportTrack(t, true)}
                      className="w-full text-left px-2.5 py-1.5 rounded-lg text-xs text-white hover:bg-[#23283A] flex items-center justify-between gap-2"
                    >
                      <span className="truncate">{t.title}</span>
                      <span className="text-[10px] text-[#9CA3AF] shrink-0">
                        {Math.round(t.duration || 0)}s
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Background Grid + Stacked Colored Track Rows */}
            <div className="relative min-h-[380px]">
              {clips.length === 0 ? (
                <div className="flex flex-col items-center justify-center py-20 px-6 text-center space-y-3">
                  <div className="w-12 h-12 rounded-2xl bg-[#171A24] border border-[#262B3A] flex items-center justify-center">
                    <Music2 className="w-6 h-6 text-[#22D3EE]" />
                  </div>
                  <h3 className="text-base font-semibold text-white">
                    Import a Track to Start Editing
                  </h3>
                  <p className="text-xs text-[#9CA3AF] max-w-md">
                    Click any album tile in the left <strong>Library</strong> rail or click{' '}
                    <strong>+ Add Track</strong> to drop audio onto the multitrack timeline, split
                    instrument stems, and edit ranges precisely.
                  </p>
                  <button
                    type="button"
                    onClick={handleOpenTutorial}
                    className="inline-flex items-center gap-1.5 rounded-full border border-[#34D399]/35 bg-[#121D1A] px-3.5 py-1.5 text-xs font-medium text-[#6EE7B7] hover:border-[#34D399]/70 transition"
                  >
                    <PlayCircle className="w-3.5 h-3.5 text-[#34D399]" />
                    New here? Watch tutorial
                  </button>
                </div>
              ) : (
                clips.map((clip, idx) => (
                  <StudioDawTrackRow
                    key={clip.id}
                    clip={clip}
                    index={idx}
                    timelineWidthPx={timelineWidthPx}
                    pxPerSecond={pxPerSecond}
                    playheadMs={playheadMs}
                    isSelected={selectedClip?.id === clip.id}
                    isEffectivelyMuted={isClipEffectivelyMuted(clip)}
                    rangeToolActive={rangeToolActive}
                    clipRange={
                      clipRanges[clip.id] || {
                        startMs: 0,
                        endMs: Math.min(clip.durationMs || 10000, 4000),
                      }
                    }
                    onSelect={setSelectedClipId}
                    onToggleMute={(id) =>
                      commitChange(() =>
                        setClips((prev) =>
                          prev.map((c) => (c.id === id ? { ...c, muted: !c.muted } : c))
                        )
                      )
                    }
                    onToggleSolo={(id) =>
                      commitChange(() =>
                        setClips((prev) =>
                          prev.map((c) => (c.id === id ? { ...c, solo: !c.solo } : c))
                        )
                      )
                    }
                    onVolumeChange={(id, vol) => {
                      ensureGestureSnapshot();
                      setClips((prev) =>
                        prev.map((c) => (c.id === id ? { ...c, volume: vol } : c))
                      );
                    }}
                    onVolumeCommit={commitGestureSnapshot}
                    onPanChange={(id, pan) => {
                      ensureGestureSnapshot();
                      setClips((prev) =>
                        prev.map((c) => (c.id === id ? { ...c, pan } : c))
                      );
                    }}
                    onPanCommit={commitGestureSnapshot}
                    onOffsetChange={(id, startMs) => {
                      ensureGestureSnapshot();
                      setClips((prev) =>
                        prev.map((c) => (c.id === id ? { ...c, startMs } : c))
                      );
                    }}
                    onOffsetCommit={commitGestureSnapshot}
                    onRangeChange={handleClipRangeChange}
                    onRemove={(id) =>
                      commitChange(() => setClips((prev) => prev.filter((c) => c.id !== id)))
                    }
                    onSeparateStems={(tid) => handleSeparateStems(tid, splitMode)}
                    onLaneDragStart={(_e, i) => {
                      dragLaneIdxRef.current = i;
                    }}
                    onLaneDrop={(e, dropIdx) => {
                      e.preventDefault();
                      const fromIdx = dragLaneIdxRef.current;
                      dragLaneIdxRef.current = null;
                      if (fromIdx == null || fromIdx === dropIdx) return;
                      commitChange(() =>
                        setClips((prev) => {
                          const copy = [...prev];
                          const [moved] = copy.splice(fromIdx, 1);
                          copy.splice(dropIdx, 0, moved);
                          return copy;
                        })
                      );
                    }}
                  />
                ))
              )}
            </div>
          </div>

          {/* Bottom Floating Studio Prompt Pill (Matches Bottom Center Pill in Reference Image) */}
          <div className="bg-[#0F1118] border-t border-[#1E2230] px-4 py-2.5 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-[11px] text-[#9CA3AF]">
              <button
                type="button"
                onClick={() => setLibraryPickerOpen((v) => !v)}
                className="px-2.5 py-1 rounded-lg bg-[#171A24] border border-[#262B3A] text-white hover:bg-[#1F2433]"
              >
                + Add Track
              </button>
              <span className="font-mono">{clips.length} tracks</span>
            </div>

            <div className="flex-1 max-w-xl flex items-center gap-2 bg-[#161923] border border-[#262B3A] rounded-full px-3 py-1">
              <Wand2 className="w-3.5 h-3.5 text-[#22D3EE] shrink-0" />
              <input
                type="text"
                value={aiPrompt}
                onChange={(e) => setAiPrompt(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') handleRunAiCommand();
                }}
                placeholder='AI Command: e.g., "Mute drums, boost piano to 130%"...'
                className="flex-1 bg-transparent text-xs text-white placeholder-[#6B7280] focus:outline-none"
              />
              <button
                type="button"
                disabled={!aiPrompt.trim() || Boolean(busyAction)}
                onClick={handleRunAiCommand}
                className="px-3.5 py-1 rounded-full bg-[#22D3EE] text-[#0B0D12] text-xs font-bold hover:brightness-105 disabled:opacity-40"
              >
                {busyAction === 'ai' ? 'Applying...' : 'Apply'}
              </button>
            </div>

            <div className="hidden sm:flex items-center gap-2 text-[11px] font-mono text-[#6B7280]">
              <span>Zoom: {pxPerSecond}px/s</span>
            </div>
          </div>
        </div>

        {/* 4. RIGHT PROPERTIES INSPECTOR PANEL (Exact Reference Right Panel) */}
        {rightPanelOpen && (
          <aside className="w-[290px] xl:w-[310px] shrink-0 bg-[#12141C] border-l border-[#1E2230] p-4 overflow-y-auto space-y-5">
            {selectedClip ? (
              <>
                {/* Inspector Header */}
                <div className="flex items-center justify-between gap-2 pb-3 border-b border-[#232736]">
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className="w-3 h-3 rounded-full shrink-0"
                      style={{ backgroundColor: selectedColor.accent }}
                    />
                    <span className="text-xs font-bold text-white truncate">
                      {selectedClip.stemName && selectedClip.stemName !== 'full'
                        ? `${selectedClip.title} (${selectedClip.stemName})`
                        : selectedClip.title}
                    </span>
                  </div>
                  <span className="text-[10px] font-mono text-[#9CA3AF] shrink-0">
                    {((selectedClip.durationMs || 0) / 1000).toFixed(1)}s
                  </span>
                </div>

                {/* Audio Controls: Transpose, Speed, Volume, Pan */}
                <div className="space-y-3.5">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-[#6B7280]">
                    Clip Properties
                  </div>

                  <div className="space-y-1">
                    <div className="flex justify-between text-xs">
                      <span className="text-[#9CA3AF]">Transpose</span>
                      <span className="font-mono text-white">
                        {(selectedClip.transpose ?? 0) > 0
                          ? `+${selectedClip.transpose}`
                          : selectedClip.transpose ?? 0}{' '}
                        st
                      </span>
                    </div>
                    <input
                      type="range"
                      min={-12}
                      max={12}
                      step={1}
                      value={selectedClip.transpose ?? 0}
                      onChange={(e) => updateSelectedProp('transpose', Number(e.target.value))}
                      onMouseUp={commitGestureSnapshot}
                      className="w-full h-1.5 accent-[#22D3EE] bg-[#262B3A] rounded-full cursor-pointer"
                    />
                  </div>

                  <div className="space-y-1">
                    <div className="flex justify-between text-xs">
                      <span className="text-[#9CA3AF]">Speed</span>
                      <span className="font-mono text-white">
                        {(selectedClip.speed ?? 1).toFixed(2)}x
                      </span>
                    </div>
                    <input
                      type="range"
                      min={50}
                      max={150}
                      step={5}
                      value={Math.round((selectedClip.speed ?? 1) * 100)}
                      onChange={(e) => updateSelectedProp('speed', Number(e.target.value) / 100)}
                      onMouseUp={commitGestureSnapshot}
                      className="w-full h-1.5 accent-[#22D3EE] bg-[#262B3A] rounded-full cursor-pointer"
                    />
                  </div>

                  <div className="space-y-1">
                    <div className="flex justify-between text-xs">
                      <span className="text-[#9CA3AF]">Clip Volume</span>
                      <span className="font-mono text-white">
                        {Math.round((selectedClip.volume ?? 1) * 100)}%
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={150}
                      step={5}
                      value={Math.round((selectedClip.volume ?? 1) * 100)}
                      onChange={(e) => updateSelectedProp('volume', Number(e.target.value) / 100)}
                      onMouseUp={commitGestureSnapshot}
                      className="w-full h-1.5 accent-white bg-[#262B3A] rounded-full cursor-pointer"
                    />
                  </div>

                  <div className="space-y-1">
                    <div className="flex justify-between text-xs">
                      <span className="text-[#9CA3AF]">Stereo Pan</span>
                      <span className="font-mono text-white">
                        {(selectedClip.pan ?? 0) === 0
                          ? 'Center'
                          : (selectedClip.pan ?? 0) < 0
                          ? `L ${Math.abs(Math.round((selectedClip.pan ?? 0) * 100))}%`
                          : `R ${Math.round((selectedClip.pan ?? 0) * 100)}%`}
                      </span>
                    </div>
                    <input
                      type="range"
                      min={-100}
                      max={100}
                      step={10}
                      value={Math.round((selectedClip.pan ?? 0) * 100)}
                      onChange={(e) => updateSelectedProp('pan', Number(e.target.value) / 100)}
                      onMouseUp={commitGestureSnapshot}
                      className="w-full h-1.5 accent-[#22D3EE] bg-[#262B3A] rounded-full cursor-pointer"
                    />
                  </div>
                </div>

                {/* Range Selection Tool Inspector */}
                {activeRange && (
                  <div className="pt-3 border-t border-[#232736] space-y-2.5">
                    <div className="flex items-center justify-between">
                      <span className="text-[10px] font-bold uppercase tracking-wider text-[#FACC15]">
                        Range Selection Tool
                      </span>
                      <button
                        type="button"
                        onClick={() => setRangeToolActive((v) => !v)}
                        className="text-[10px] text-[#22D3EE] hover:underline"
                      >
                        {rangeToolActive ? 'Switch to Move' : 'Enable Brush'}
                      </button>
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                      <label className="block space-y-1">
                        <span className="text-[10px] text-[#9CA3AF]">Start (s)</span>
                        <input
                          type="number"
                          min={0}
                          max={Math.max(0.2, (selectedClip.durationMs - 250) / 1000)}
                          step={0.1}
                          value={Number((activeRange.startMs / 1000).toFixed(1))}
                          onChange={(e) => {
                            const sMs = Math.max(0, Math.round(Number(e.target.value) * 1000));
                            handleClipRangeChange(selectedClip.id, {
                              startMs: Math.min(sMs, activeRange.endMs - 250),
                              endMs: activeRange.endMs,
                            });
                          }}
                          className="w-full rounded-lg bg-[#0B0D12] border border-[#262B3A] px-2.5 py-1.5 text-xs text-white font-mono"
                        />
                      </label>
                      <label className="block space-y-1">
                        <span className="text-[10px] text-[#9CA3AF]">End (s)</span>
                        <input
                          type="number"
                          min={0.3}
                          max={Number((selectedClip.durationMs / 1000).toFixed(1))}
                          step={0.1}
                          value={Number((activeRange.endMs / 1000).toFixed(1))}
                          onChange={(e) => {
                            const eMs = Math.min(
                              selectedClip.durationMs,
                              Math.round(Number(e.target.value) * 1000)
                            );
                            handleClipRangeChange(selectedClip.id, {
                              startMs: activeRange.startMs,
                              endMs: Math.max(activeRange.startMs + 250, eMs),
                            });
                          }}
                          className="w-full rounded-lg bg-[#0B0D12] border border-[#262B3A] px-2.5 py-1.5 text-xs text-white font-mono"
                        />
                      </label>
                    </div>

                    <button
                      type="button"
                      onClick={handlePreviewRange}
                      className="w-full py-1.5 rounded-lg bg-[#1A1E2B] border border-[#2B3145] text-xs font-medium text-white hover:bg-[#23293A] flex items-center justify-center gap-1.5"
                    >
                      {isRangePreviewPlaying ? <Square className="w-3 h-3" /> : <Play className="w-3 h-3 text-[#FACC15]" />}
                      {isRangePreviewPlaying ? 'Stop Preview' : 'Preview Selection'}
                    </button>

                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        disabled={Boolean(busyAction)}
                        onClick={() => handleCutRange('delete_selection')}
                        className="py-1.5 rounded-lg bg-rose-500/15 border border-rose-500/35 text-[11px] font-semibold text-rose-200 hover:bg-rose-500/25"
                      >
                        Delete Selected
                      </button>
                      <button
                        type="button"
                        disabled={Boolean(busyAction)}
                        onClick={() => handleCutRange('keep_selection')}
                        className="py-1.5 rounded-lg bg-[#22D3EE]/15 border border-[#22D3EE]/35 text-[11px] font-semibold text-[#22D3EE] hover:bg-[#22D3EE]/25"
                      >
                        Keep Selected
                      </button>
                    </div>
                  </div>
                )}

                {/* Stems & Track Editing Actions */}
                <div className="pt-3 border-t border-[#232736] space-y-2.5">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-[#6B7280]">
                    Stems & Track Processing
                  </div>

                  <div className="grid grid-cols-2 gap-1.5">
                    <select
                      value={splitMode}
                      onChange={(e) => setSplitMode(e.target.value)}
                      className="rounded-lg bg-[#0B0D12] border border-[#262B3A] px-2 py-1.5 text-[11px] text-white"
                    >
                      <option value="stems">5 Instrument Stems</option>
                      <option value="vocals_instrumental">Vocals + Inst</option>
                    </select>
                    <select
                      value={splitEnginePref}
                      onChange={(e) => setSplitEnginePref(e.target.value)}
                      className="rounded-lg bg-[#0B0D12] border border-[#262B3A] px-2 py-1.5 text-[11px] text-white"
                    >
                      <option value="fast">Fast Split</option>
                      <option value="auto">Deep AI Split</option>
                    </select>
                  </div>

                  <button
                    type="button"
                    disabled={Boolean(busyAction)}
                    onClick={() => handleSeparateStems(selectedClip.trackId, splitMode)}
                    className="w-full py-2 rounded-lg bg-[#22D3EE]/15 border border-[#22D3EE]/40 text-xs font-semibold text-[#22D3EE] hover:bg-[#22D3EE]/25 flex items-center justify-center gap-1.5"
                  >
                    {busyAction === 'separate' ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Sparkles className="w-3.5 h-3.5" />
                    )}
                    Separate Instrument Stems
                  </button>

                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      disabled={Boolean(busyAction)}
                      onClick={() => handleExtendSelected(15)}
                      className="py-1.5 rounded-lg bg-[#1A1E2B] border border-[#2B3145] text-[11px] text-white hover:bg-[#23293A] flex items-center justify-center gap-1"
                    >
                      <PlusCircle className="w-3 h-3 text-[#22D3EE]" />
                      Extend +15s
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        commitChange(() => {
                          const dup = {
                            ...selectedClip,
                            id: makeClipId('dup'),
                            colorIndex: ((selectedClip.colorIndex ?? 0) + 1) % DAW_TRACK_COLORS.length,
                          };
                          setClips((prev) => [...prev, dup]);
                          setSelectedClipId(dup.id);
                        })
                      }
                      className="py-1.5 rounded-lg bg-[#1A1E2B] border border-[#2B3145] text-[11px] text-white hover:bg-[#23293A] flex items-center justify-center gap-1"
                    >
                      <Copy className="w-3 h-3 text-[#A855F7]" />
                      Duplicate
                    </button>
                  </div>
                </div>
              </>
            ) : (
              <div className="py-12 text-center space-y-2 text-xs text-[#6B7280]">
                <SlidersHorizontal className="w-6 h-6 mx-auto text-[#22D3EE] opacity-70" />
                <p>Select a track on the timeline to inspect Volume, Pan, Speed, Pitch, Stems, and Range Selection.</p>
              </div>
            )}

            {/* Export / Save Quick Bar in Inspector */}
            <div className="pt-3 border-t border-[#232736] space-y-2">
              <div className="text-[10px] font-bold uppercase tracking-wider text-[#6B7280]">
                Save & Export
              </div>
              <div className="flex gap-2">
                <select
                  value={exportFormat}
                  onChange={(e) => setExportFormat(e.target.value)}
                  className="rounded-lg bg-[#0B0D12] border border-[#262B3A] px-2.5 py-1.5 text-xs text-white"
                >
                  <option value="wav">WAV</option>
                  <option value="mp3">MP3</option>
                </select>
                <button
                  type="button"
                  disabled={clips.length === 0 || Boolean(busyAction)}
                  onClick={() => handleExportOrSave({ format: exportFormat, saveAsTrack: true, download: false })}
                  className="flex-1 py-1.5 rounded-lg bg-[#1F2433] border border-[#2D344A] text-xs font-semibold text-white hover:bg-[#2A3044]"
                >
                  Save Mix
                </button>
                <button
                  type="button"
                  disabled={clips.length === 0 || Boolean(busyAction)}
                  onClick={() => handleExportOrSave({ format: exportFormat, saveAsTrack: false, download: true })}
                  className="flex-1 py-1.5 rounded-lg bg-[#22D3EE] text-[#0B0D12] text-xs font-bold hover:brightness-105"
                >
                  Download
                </button>
              </div>
            </div>
          </aside>
        )}
      </div>

      <StudioTutorialModal
        open={tutorialOpen}
        onClose={() => setTutorialOpen(false)}
        onCompleted={() => markTutorialState('completed')}
      />
    </div>
  );
}
