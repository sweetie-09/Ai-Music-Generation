import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  writeBatch,
} from 'firebase/firestore';
import { firestoreDb } from './firebase';

export const ACTIVE_WORKSPACE_DOC_ID = 'active_workspace';
const createdAtMsCache = new Map();

function sanitizeStringArray(arr, maxItems = 20, maxLen = 50) {
  if (!Array.isArray(arr)) return [];
  return arr
    .filter((item) => item !== null && item !== undefined && String(item).trim() !== '')
    .slice(0, maxItems)
    .map((item) => String(item).trim().slice(0, maxLen));
}

export async function syncUserProfileToFirestore(fbUser, backendUser = null, prefs = null) {
  if (!fbUser?.uid) return null;
  const uid = String(fbUser.uid);
  const userRef = doc(firestoreDb, 'users', uid);

  let existing = null;
  try {
    const snap = await getDoc(userRef);
    if (snap.exists()) existing = snap.data();
  } catch {
    // Proceed cleanly even if initial read fails (e.g. offline)
  }

  const payload = {
    uid,
    username: String(
      backendUser?.username || existing?.username || fbUser.displayName || 'Creator'
    ).slice(0, 64),
    email: String(fbUser.email || backendUser?.email || existing?.email || '').slice(0, 254),
    avatar_url: String(
      backendUser?.avatar_url || existing?.avatar_url || fbUser.photoURL || ''
    ).slice(0, 1024),
    auth_provider: String(
      fbUser.providerData?.[0]?.providerId ||
        backendUser?.auth_provider ||
        existing?.auth_provider ||
        'firebase'
    ).slice(0, 40),
    preferred_moods: sanitizeStringArray(
      prefs?.preferred_moods ?? existing?.preferred_moods ?? [],
      20,
      40
    ),
    preferred_genres: sanitizeStringArray(
      prefs?.preferred_genres ?? existing?.preferred_genres ?? [],
      20,
      40
    ),
    preferred_instruments: sanitizeStringArray(
      prefs?.preferred_instruments ?? existing?.preferred_instruments ?? [],
      30,
      40
    ),
    preferred_tempo: Math.max(
      40,
      Math.min(220, Number(prefs?.preferred_tempo ?? existing?.preferred_tempo ?? 95))
    ),
    createdAt: existing?.createdAt || serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  await setDoc(userRef, payload);
  return payload;
}

export async function loadUserProfileFromFirestore(uid) {
  if (!uid) return null;
  const snap = await getDoc(doc(firestoreDb, 'users', String(uid)));
  return snap.exists() ? snap.data() : null;
}

export function serializeTrackForFirestore(uid, track) {
  const trackId = track?.id;
  return {
    id: Number(trackId),
    uid: String(uid),
    title: String(track?.title || 'Untitled Track').slice(0, 120),
    mood: String(track?.mood || 'Relaxed').slice(0, 60),
    genre: String(track?.genre || 'Lo-Fi').slice(0, 60),
    tempo: Math.max(30, Math.min(260, Number(track?.tempo || 95))),
    instruments: sanitizeStringArray(track?.instruments, 20, 50),
    duration: Math.max(0, Math.min(3600, Number(track?.duration || 0))),
    prompt: String(track?.prompt || '').slice(0, 2000),
    audio_url: String(track?.audio_url || `/api/music/${trackId}/stream`).slice(0, 500),
    download_url: String(track?.download_url || `/api/music/${trackId}/download`).slice(0, 500),
    cover_url: String(track?.cover_url || '').slice(0, 500),
    cover_status: String(track?.cover_status || '').slice(0, 32),
    cover_source: String(track?.cover_source || '').slice(0, 32),
    generation_engine: String(track?.generation_engine || '').slice(0, 100),
    is_ai_audio: Boolean(track?.is_ai_audio),
    is_favorite: Boolean(track?.is_favorite),
    created_at: String(track?.created_at || new Date().toISOString()).slice(0, 64),
    updatedAtMs: Date.now(),
    updatedAt: serverTimestamp(),
  };
}

export async function syncTrackToFirestore(uid, track) {
  if (!uid || !track?.id) return;
  const ref = doc(firestoreDb, 'users', String(uid), 'tracks', String(track.id));
  await setDoc(ref, serializeTrackForFirestore(uid, track));
}

export async function syncLibraryTracksToFirestore(uid, tracks = []) {
  if (!uid || !Array.isArray(tracks) || tracks.length === 0) return;
  const validTracks = tracks.filter((t) => t && t.id !== undefined && t.id !== null);
  for (let i = 0; i < validTracks.length; i += 400) {
    const chunk = validTracks.slice(i, i + 400);
    const batch = writeBatch(firestoreDb);
    chunk.forEach((track) => {
      const ref = doc(firestoreDb, 'users', String(uid), 'tracks', String(track.id));
      batch.set(ref, serializeTrackForFirestore(uid, track));
    });
    await batch.commit();
  }
}

export async function deleteTrackFromFirestore(uid, trackId) {
  if (!uid || trackId === undefined || trackId === null) return;
  await deleteDoc(doc(firestoreDb, 'users', String(uid), 'tracks', String(trackId)));
}

export function subscribeToFirestoreLibrary(uid, onTracksChange, onError) {
  if (!uid) return () => {};
  const q = query(
    collection(firestoreDb, 'users', String(uid), 'tracks'),
    orderBy('updatedAtMs', 'desc')
  );
  return onSnapshot(
    q,
    (snapshot) => {
      const docs = snapshot.docs.map((d) => ({ ...d.data(), firestoreDocId: d.id }));
      onTracksChange?.(docs);
    },
    (err) => {
      onError?.(err);
    }
  );
}

function sanitizeClipForFirestore(clip) {
  const peaks = Array.isArray(clip?.peaks)
    ? clip.peaks.slice(0, 160).map((n) => Math.max(0, Math.min(1, Number(n) || 0)))
    : [];
  return {
    id: String(clip?.id || '').slice(0, 120),
    trackId: Number(clip?.trackId || 0),
    title: String(clip?.title || 'Track').slice(0, 120),
    filename: String(clip?.filename || '').slice(0, 260),
    stemName: String(clip?.stemName || 'full').slice(0, 60),
    sourceFilename: clip?.sourceFilename ? String(clip.sourceFilename).slice(0, 260) : null,
    isStem: Boolean(clip?.isStem),
    audioUrl: String(clip?.audioUrl || '').slice(0, 500),
    peaks,
    durationMs: Math.max(0, Number(clip?.durationMs || 0)),
    startMs: Math.max(0, Number(clip?.startMs || 0)),
    volume: Math.max(0, Math.min(2, Number(clip?.volume ?? 1))),
    pan: Math.max(-1, Math.min(1, Number(clip?.pan ?? 0))),
    speed: Math.max(0.25, Math.min(4, Number(clip?.speed ?? 1))),
    transpose: Math.max(-24, Math.min(24, Number(clip?.transpose ?? 0))),
    muted: Boolean(clip?.muted),
    solo: Boolean(clip?.solo),
    colorIndex: Math.max(0, Number(clip?.colorIndex ?? 0)),
  };
}

function sanitizeClipRangesForFirestore(clipRanges) {
  if (!clipRanges || typeof clipRanges !== 'object') return {};
  const out = {};
  Object.entries(clipRanges)
    .slice(0, 64)
    .forEach(([clipId, range]) => {
      if (range && typeof range === 'object') {
        out[String(clipId).slice(0, 120)] = {
          startMs: Math.max(0, Number(range.startMs || 0)),
          endMs: Math.max(0, Number(range.endMs || 0)),
        };
      }
    });
  return out;
}

async function resolveProjectCreatedAtMs(uid, projectId, fallbackCreatedAtMs) {
  const cacheKey = `${uid}:${projectId}`;
  if (createdAtMsCache.has(cacheKey)) {
    return createdAtMsCache.get(cacheKey);
  }
  try {
    const snap = await getDoc(
      doc(firestoreDb, 'users', String(uid), 'studio_projects', String(projectId))
    );
    if (snap.exists() && typeof snap.data()?.createdAtMs === 'number') {
      const existingMs = snap.data().createdAtMs;
      createdAtMsCache.set(cacheKey, existingMs);
      return existingMs;
    }
  } catch {
    // ignore read error; fallback timestamp will be used
  }
  const initialMs = Number(fallbackCreatedAtMs || Date.now());
  createdAtMsCache.set(cacheKey, initialMs);
  return initialMs;
}

export async function saveStudioProjectToFirestore(
  uid,
  projectId,
  session,
  { isActiveWorkspace = false } = {}
) {
  if (!uid || !projectId || !session) return null;
  const safeUid = String(uid);
  const safeProjectId = String(projectId).slice(0, 100);
  const createdAtMs = await resolveProjectCreatedAtMs(
    safeUid,
    safeProjectId,
    session.createdAtMs
  );

  const sanitizedClips = Array.isArray(session.clips)
    ? session.clips.slice(0, 64).map(sanitizeClipForFirestore)
    : [];

  const nowMs = Date.now();
  const payload = {
    id: safeProjectId,
    uid: safeUid,
    projectTitle: String(session.projectTitle || 'Untitled Project').slice(0, 120) || 'Untitled Project',
    projectBpm: Math.max(30, Math.min(260, Number(session.projectBpm || 120))),
    isActiveWorkspace: Boolean(isActiveWorkspace),
    clips: sanitizedClips,
    selectedClipId: session.selectedClipId
      ? String(session.selectedClipId).slice(0, 120)
      : null,
    clipRanges: sanitizeClipRangesForFirestore(session.clipRanges),
    rangeToolActive: Boolean(session.rangeToolActive),
    pxPerSecond: Math.max(8, Math.min(200, Number(session.pxPerSecond || 32))),
    rightPanelOpen:
      session.rightPanelOpen !== undefined ? Boolean(session.rightPanelOpen) : true,
    splitMode: String(session.splitMode || 'stems').slice(0, 40),
    splitEnginePref: String(session.splitEnginePref || 'fast').slice(0, 40),
    exportFormat: String(session.exportFormat || 'wav').slice(0, 20),
    aiPrompt: String(session.aiPrompt || '').slice(0, 1000),
    hasUnsavedChanges: isActiveWorkspace ? Boolean(session.hasUnsavedChanges) : false,
    playheadMs: Math.max(0, Number(session.playheadMs || 0)),
    masterVolume: Math.max(0, Math.min(2, Number(session.masterVolume ?? 0.9))),
    isLooping: Boolean(session.isLooping),
    clipCount: sanitizedClips.length,
    createdAtMs,
    updatedAtMs: nowMs,
    updatedAt: serverTimestamp(),
  };

  await setDoc(
    doc(firestoreDb, 'users', safeUid, 'studio_projects', safeProjectId),
    payload
  );
  return payload;
}

export async function loadActiveStudioWorkspaceFromFirestore(uid) {
  if (!uid) return null;
  const snap = await getDoc(
    doc(firestoreDb, 'users', String(uid), 'studio_projects', ACTIVE_WORKSPACE_DOC_ID)
  );
  if (!snap.exists()) return null;
  const data = snap.data();
  if (typeof data?.createdAtMs === 'number') {
    createdAtMsCache.set(`${uid}:${ACTIVE_WORKSPACE_DOC_ID}`, data.createdAtMs);
  }
  return data;
}

export async function deleteStudioProjectFromFirestore(uid, projectId) {
  if (!uid || !projectId) return;
  const safeUid = String(uid);
  const safeId = String(projectId);
  createdAtMsCache.delete(`${safeUid}:${safeId}`);
  await deleteDoc(doc(firestoreDb, 'users', safeUid, 'studio_projects', safeId));
}

export function subscribeToStudioProjects(uid, onProjectsChange, onError) {
  if (!uid) return () => {};
  const q = query(
    collection(firestoreDb, 'users', String(uid), 'studio_projects'),
    orderBy('updatedAtMs', 'desc')
  );
  return onSnapshot(
    q,
    (snapshot) => {
      const projects = snapshot.docs.map((d) => {
        const data = d.data();
        if (typeof data?.createdAtMs === 'number') {
          createdAtMsCache.set(`${uid}:${d.id}`, data.createdAtMs);
        }
        return { ...data, id: d.id };
      });
      onProjectsChange?.(projects);
    },
    (err) => {
      onError?.(err);
    }
  );
}
