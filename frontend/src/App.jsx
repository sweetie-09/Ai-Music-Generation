import React, { useCallback, useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { AnimatePresence, MotionConfig, motion } from 'framer-motion';
import { onAuthStateChanged, signOut } from 'firebase/auth';
import { Loader2 } from 'lucide-react';
import AtmosphericBackground from './components/AtmosphericBackground';
import CadenceLogoBadge from './components/CadenceLogoBadge';
import FloatingPlayer from './components/FloatingPlayer';
import JobProgressDock from './components/JobProgressDock';
import Navbar from './components/Navbar';
import NowPlayingModal from './components/NowPlayingModal';
import PageTransitionWave from './components/PageTransitionWave';
import RecommendationsModal from './components/RecommendationsModal';
import { buildSurpriseConfig } from './constants/musicOptions';
import { useAudioPlayer } from './hooks/useAudioPlayer';
import AdminMonitoringPage from './pages/AdminMonitoringPage';
import AuthPage from './pages/AuthPage';
import CreateMusicPage from './pages/CreateMusicPage';
import ExplorePage from './pages/ExplorePage';
import LandingPage from './pages/LandingPage';
import LibraryPage from './pages/LibraryPage';
import MusicDnaPage from './pages/MusicDnaPage';
import ProfilePage from './pages/ProfilePage';
import StudioModePage from './pages/StudioModePage';
import { api, getStoredToken, setStoredToken } from './services/api';
import {
  firebaseAuth,
  initFirebaseAnalytics,
  trackFirebaseEvent,
} from './services/firebase';
import {
  deleteTrackFromFirestore,
  loadUserProfileFromFirestore,
  subscribeToFirestoreLibrary,
  syncLibraryTracksToFirestore,
  syncTrackToFirestore,
  syncUserProfileToFirestore,
} from './services/firestoreSync';

const TAB_ORDER = ['home', 'create', 'explore', 'library', 'dna', 'studio', 'profile', 'monitor'];

function getTabFromLocation() {
  if (typeof window === 'undefined') return 'home';
  const rawPath = (window.location.pathname || '/').replace(/^\/+|\/+$/g, '').toLowerCase();
  if (rawPath && TAB_ORDER.includes(rawPath)) return rawPath;
  try {
    const param = new URLSearchParams(window.location.search).get('page')?.toLowerCase();
    if (param && TAB_ORDER.includes(param)) return param;
  } catch {
    // ignore URLSearchParams error
  }
  return 'home';
}

const PAGE_VARIANTS = {
  initial: (dir) => ({
    opacity: 0,
    x: dir >= 0 ? 16 : -16,
    scale: 0.996,
    filter: 'blur(2px)',
  }),
  animate: {
    opacity: 1,
    x: 0,
    scale: 1,
    filter: 'blur(0px)',
    transition: {
      duration: 0.28,
      ease: [0.22, 1, 0.36, 1],
    },
    transitionEnd: {
      filter: 'none',
    },
  },
  exit: (dir) => ({
    opacity: 0,
    x: dir >= 0 ? -12 : 12,
    scale: 0.998,
    filter: 'blur(1.5px)',
    transition: {
      duration: 0.14,
      ease: [0.4, 0, 1, 1],
    },
  }),
};

const WORKSPACE_SHELL_VARIANTS = {
  initial: { opacity: 1 },
  animate: { opacity: 1 },
  exit: (dir) => ({
    opacity: 0,
    x: dir >= 0 ? -12 : 12,
    scale: 0.998,
    filter: 'blur(1.5px)',
    transition: {
      duration: 0.14,
      ease: [0.4, 0, 1, 1],
    },
  }),
};

export default function App() {
  const [theme, setTheme] = useState(() => {
    try {
      return localStorage.getItem('cadence_theme') || 'dark';
    } catch {
      return 'dark';
    }
  });
  const [authChecking, setAuthChecking] = useState(true);
  const [user, setUser] = useState(null);
  const [authOpen, setAuthOpen] = useState(false);
  const [authNotice, setAuthNotice] = useState('');
  const [pendingTab, setPendingTab] = useState(() => getTabFromLocation());

  const [activeTab, setActiveTab] = useState(() => getTabFromLocation());
  const activeTabRef = useRef(activeTab);
  activeTabRef.current = activeTab;
  const [studioStageReady, setStudioStageReady] = useState(
    () => getTabFromLocation() === 'studio'
  );
  const [navTransition, setNavTransition] = useState({ id: 0, dir: 1 });
  const hasNavigatedRef = useRef(false);
  const lastWaveAtRef = useRef(0);
  const scrollPositionsRef = useRef({});
  const pendingScrollTopRef = useRef(null);
  const exitWaitNeededRef = useRef(false);
  const [libraryFavoritesOnly, setLibraryFavoritesOnly] = useState(false);
  const [dashboard, setDashboard] = useState(null);
  const [tracks, setTracks] = useState([]);
  const [tracksLoaded, setTracksLoaded] = useState(false);
  const [history, setHistory] = useState([]);
  const [prefillConfig, setPrefillConfig] = useState(null);

  const [nowPlayingOpen, setNowPlayingOpen] = useState(false);
  const [recModalOpen, setRecModalOpen] = useState(false);
  const [recSourceTrack, setRecSourceTrack] = useState(null);
  const [recList, setRecList] = useState([]);
  const [recLoading, setRecLoading] = useState(false);

  // Global cross-page background AI job tracker
  const [bgJobs, setBgJobs] = useState([]);
  const [lastGenerationResult, setLastGenerationResult] = useState(null);

  const player = useAudioPlayer();
  const userRef = useRef(user);
  userRef.current = user;
  const tracksRef = useRef(tracks);
  tracksRef.current = tracks;

  useEffect(() => {
    initFirebaseAnalytics();
  }, []);

  const applyThemeDom = useCallback((nextTheme) => {
    document.documentElement.setAttribute('data-theme', nextTheme);
    if (nextTheme === 'dark') document.documentElement.classList.add('dark');
    else document.documentElement.classList.remove('dark');
    try {
      localStorage.setItem('cadence_theme', nextTheme);
    } catch {
      // ignore storage failure
    }
  }, []);

  useEffect(() => {
    applyThemeDom(theme);
  }, [theme, applyThemeDom]);

  const handleToggleTheme = useCallback(
    (event) => {
      const nextTheme = theme === 'light' ? 'dark' : 'light';
      const prefersReducedMotion =
        typeof window !== 'undefined' &&
        window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;

      if (prefersReducedMotion || typeof document.startViewTransition !== 'function') {
        setTheme(nextTheme);
        return;
      }

      const targetRect = event?.currentTarget?.getBoundingClientRect?.();
      const originX = targetRect
        ? targetRect.left + targetRect.width / 2
        : typeof event?.clientX === 'number' && event.clientX > 0
        ? event.clientX
        : window.innerWidth - 72;
      const originY = targetRect
        ? targetRect.top + targetRect.height / 2
        : typeof event?.clientY === 'number' && event.clientY > 0
        ? event.clientY
        : 32;

      const endRadius = Math.hypot(
        Math.max(originX, window.innerWidth - originX),
        Math.max(originY, window.innerHeight - originY)
      );

      document.documentElement.classList.add('cadence-vt-snap');

      let transition;
      try {
        transition = document.startViewTransition(() => {
          applyThemeDom(nextTheme);
          flushSync(() => {
            setTheme(nextTheme);
          });
        });
      } catch {
        document.documentElement.classList.remove('cadence-vt-snap');
        setTheme(nextTheme);
        return;
      }

      transition.ready
        .then(() => {
          document.documentElement.classList.remove('cadence-vt-snap');
          document.documentElement.animate(
            [
              {
                clipPath: `circle(0px at ${originX}px ${originY}px)`,
                filter: 'blur(5px)',
                opacity: 0.94,
              },
              {
                clipPath: `circle(${endRadius * 0.42}px at ${originX}px ${originY}px)`,
                filter: 'blur(1.5px)',
                opacity: 1,
                offset: 0.42,
              },
              {
                clipPath: `circle(${endRadius}px at ${originX}px ${originY}px)`,
                filter: 'blur(0px)',
                opacity: 1,
              },
            ],
            {
              duration: 640,
              easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
              pseudoElement: '::view-transition-new(root)',
            }
          );
        })
        .catch(() => {
          document.documentElement.classList.remove('cadence-vt-snap');
        });
    },
    [theme, applyThemeDom]
  );

  useEffect(() => {
    if (user) {
      trackFirebaseEvent('page_view', { page_title: activeTab });
    }
  }, [user, activeTab]);

  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    const onRefreshed = (evt) => {
      const fresh = evt?.detail;
      if (!fresh) return;
      setUser((prev) => ({
        ...(prev || {}),
        ...fresh,
        firebaseUid: prev?.firebaseUid || fresh.firebase_uid || null,
        email: prev?.email || fresh.email || '',
      }));
    };
    const onExpired = (evt) => {
      setUser(null);
      setAuthNotice(
        typeof evt?.detail === 'string' && evt.detail
          ? evt.detail
          : 'Your session expired. Please sign in again.'
      );
      setAuthOpen(true);
    };
    window.addEventListener('cadence:user-refreshed', onRefreshed);
    window.addEventListener('cadence:auth-expired', onExpired);
    return () => {
      window.removeEventListener('cadence:user-refreshed', onRefreshed);
      window.removeEventListener('cadence:auth-expired', onExpired);
    };
  }, []);

  useEffect(() => {
    let mounted = true;
    const unsubscribe = onAuthStateChanged(firebaseAuth, async (fbUser) => {
      if (!mounted) return;
      if (fbUser) {
        if (userRef.current?.firebaseUid === fbUser.uid && getStoredToken()) {
          setAuthChecking(false);
          return;
        }
        try {
          let backendUser = null;
          const tryBridge = async () => {
            const idToken = await fbUser.getIdToken();
            const res = await api.loginWithFirebase(
              idToken,
              fbUser.displayName || '',
              fbUser.photoURL || ''
            );
            return res?.data?.user || null;
          };
          try {
            backendUser = await tryBridge();
          } catch {
            // Retry once after short delay in case Render was cold-starting
            await new Promise((r) => setTimeout(r, 1500));
            try {
              if (mounted) backendUser = await tryBridge();
            } catch {
              // Keep Firebase session active; api.js will auto-bridge on next request
            }
          }

          let fsProfile = null;
          try {
            fsProfile = await loadUserProfileFromFirestore(fbUser.uid);
          } catch {
            fsProfile = null;
          }

          if (!mounted) return;
          const providerId =
            fbUser.providerData?.[0]?.providerId ||
            backendUser?.auth_provider ||
            'firebase';
          const mergedUser = {
            ...(backendUser || {}),
            id: backendUser?.id ?? fbUser.uid,
            firebaseUid: fbUser.uid,
            email: fbUser.email || backendUser?.email || fsProfile?.email || '',
            username:
              backendUser?.username ||
              fsProfile?.username ||
              fbUser.displayName ||
              (fbUser.email ? fbUser.email.split('@')[0] : 'Creator'),
            avatar_url:
              backendUser?.avatar_url ||
              fsProfile?.avatar_url ||
              fbUser.photoURL ||
              '',
            auth_provider: providerId,
          };
          syncUserProfileToFirestore(fbUser, mergedUser).catch(() => {});
          setAuthNotice('');
          setUser(mergedUser);
        } finally {
          if (mounted) setAuthChecking(false);
        }
        return;
      }

      // Fallback to local session token only when no Firebase user is active
      if (userRef.current?.firebaseUid) {
        setUser(null);
        setAuthChecking(false);
        return;
      }

      const token = getStoredToken();
      if (!token) {
        setAuthChecking(false);
        return;
      }
      api
        .getMe()
        .then((res) => {
          if (!mounted) return;
          if (res?.data?.user) {
            setUser(res.data.user);
          } else {
            setStoredToken('');
          }
        })
        .catch(() => {
          setStoredToken('');
        })
        .finally(() => {
          if (mounted) setAuthChecking(false);
        });
    });

    return () => {
      mounted = false;
      unsubscribe();
    };
  }, []);

  const loadAll = useCallback(async () => {
    const [dRes, lRes, histRes] = await Promise.all([
      api.getDashboard().catch(() => null),
      api.getLibrary().catch(() => null),
      api.getHistory().catch(() => null),
    ]);
    if (dRes?.data) setDashboard(dRes.data);
    if (lRes?.data?.tracks) {
      setTracks(lRes.data.tracks);
      setTracksLoaded(true);
      const fbUid = userRef.current?.firebaseUid;
      if (fbUid) {
        syncLibraryTracksToFirestore(fbUid, lRes.data.tracks).catch(() => {});
      }
    }
    if (histRes?.data?.history) setHistory(histRes.data.history);
  }, []);

  useEffect(() => {
    if (user) {
      loadAll();
    }
  }, [user, loadAll]);

  // Real-time Cloud Firestore library metadata sync
  useEffect(() => {
    const fbUid = user?.firebaseUid;
    if (!fbUid) return undefined;

    return subscribeToFirestoreLibrary(fbUid, (cloudTracks) => {
      if (!Array.isArray(cloudTracks) || cloudTracks.length === 0) return;
      const cloudMap = new Map(cloudTracks.map((t) => [String(t.id), t]));

      setTracks((prev) => {
        if (prev.length === 0) {
          return cloudTracks;
        }
        let changed = false;
        const next = prev.map((localTrack) => {
          const remote = cloudMap.get(String(localTrack.id));
          if (!remote) return localTrack;
          if (
            remote.title !== localTrack.title ||
            Boolean(remote.is_favorite) !== Boolean(localTrack.is_favorite) ||
            (remote.cover_url || '') !== (localTrack.cover_url || '') ||
            (remote.cover_status || '') !== (localTrack.cover_status || '')
          ) {
            changed = true;
            return {
              ...localTrack,
              title: remote.title || localTrack.title,
              is_favorite: Boolean(remote.is_favorite),
              cover_url: remote.cover_url || localTrack.cover_url || '',
              cover_status: remote.cover_status || localTrack.cover_status || '',
              cover_source: remote.cover_source || localTrack.cover_source || '',
            };
          }
          return localTrack;
        });
        return changed ? next : prev;
      });
    });
  }, [user?.firebaseUid]);

  const flushPendingScroll = useCallback(() => {
    if (pendingScrollTopRef.current === null || typeof window === 'undefined') return;
    const targetTop = pendingScrollTopRef.current;
    pendingScrollTopRef.current = null;
    requestAnimationFrame(() => {
      window.scrollTo({ top: targetTop, behavior: 'auto' });
    });
  }, []);

  const handleTransitionExitComplete = useCallback(() => {
    exitWaitNeededRef.current = false;
    if (activeTabRef.current === 'studio') {
      setStudioStageReady(true);
    }
    flushPendingScroll();
  }, [flushPendingScroll]);

  const navigateToTab = useCallback(
    (nextTab, { fromPopState = false, preserveAuth = false } = {}) => {
      const target = TAB_ORDER.includes(nextTab) ? nextTab : 'home';
      const prev = activeTabRef.current;

      if (target === 'library') {
        setLibraryFavoritesOnly(false);
      }

      if (target === prev && !fromPopState) {
        return;
      }

      if (typeof window !== 'undefined') {
        scrollPositionsRef.current[prev] = window.scrollY;
        pendingScrollTopRef.current = fromPopState
          ? scrollPositionsRef.current[target] ?? 0
          : 0;
        if (!fromPopState) {
          const nextUrl = target === 'home' ? '/' : `/${target}`;
          if (window.location.pathname !== nextUrl) {
            window.history.pushState({ tab: target }, '', nextUrl);
          }
        }
      }

      const prevIdx = TAB_ORDER.indexOf(prev);
      const nextIdx = TAB_ORDER.indexOf(target);
      const dir = fromPopState
        ? nextIdx <= prevIdx
          ? -1
          : 1
        : nextIdx >= prevIdx
        ? 1
        : -1;

      const switchingBetweenWorkspaceAndStudio =
        prev === 'studio' && target !== 'home' && target !== 'studio';
      exitWaitNeededRef.current = !switchingBetweenWorkspaceAndStudio;

      if (target !== 'studio') {
        setStudioStageReady(false);
      }

      hasNavigatedRef.current = true;
      const now = Date.now();
      setNavTransition((curr) => ({
        id: now - lastWaveAtRef.current >= 220 ? curr.id + 1 : curr.id,
        dir,
      }));
      if (now - lastWaveAtRef.current >= 220) {
        lastWaveAtRef.current = now;
      }
      if (!preserveAuth) setAuthOpen(false);
      setActiveTab(target);
    },
    []
  );

  // Synchronize browser Back/Forward navigation with smooth directional transitions & scroll restoration
  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    const onPopState = (event) => {
      const target = event?.state?.tab || getTabFromLocation();
      navigateToTab(target, { fromPopState: true });
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [navigateToTab]);

  // Restore saved scroll position after exit transitions (and provide a reduced-motion/Studio safety reveal)
  useEffect(() => {
    if (!exitWaitNeededRef.current) {
      flushPendingScroll();
      return undefined;
    }
    const safetyTimer = setTimeout(() => {
      exitWaitNeededRef.current = false;
      if (activeTabRef.current === 'studio') {
        setStudioStageReady(true);
      }
      flushPendingScroll();
    }, 240);
    return () => clearTimeout(safetyTimer);
  }, [activeTab, flushPendingScroll]);

  const triggerSubtleWave = useCallback((dir = 1) => {
    hasNavigatedRef.current = true;
    const now = Date.now();
    if (now - lastWaveAtRef.current >= 220) {
      lastWaveAtRef.current = now;
      setNavTransition((curr) => ({ id: curr.id + 1, dir }));
    }
  }, []);

  const handleAuthenticated = useCallback(
    (authedUser) => {
      setUser(authedUser);
      setAuthOpen(false);
      const destination = pendingTab || 'home';
      setPendingTab('home');
      if (destination !== activeTabRef.current) {
        navigateToTab(destination);
      } else {
        triggerSubtleWave(1);
      }
      trackFirebaseEvent('login', {
        method: authedUser?.auth_provider || 'cadence_account',
      });
    },
    [pendingTab, navigateToTab, triggerSubtleWave]
  );

  const handleOpenAuth = useCallback(
    (redirectTab = 'home') => {
      setPendingTab(redirectTab || 'home');
      triggerSubtleWave(1);
      setAuthOpen(true);
    },
    [triggerSubtleWave]
  );

  const handleLandingNavigate = useCallback(
    (targetTab) => {
      if (userRef.current) {
        navigateToTab(targetTab || 'home');
      } else {
        setPendingTab(targetTab || 'home');
        triggerSubtleWave(1);
        setAuthOpen(true);
      }
    },
    [navigateToTab, triggerSubtleWave]
  );

  const handleLogout = useCallback(async () => {
    await Promise.allSettled([signOut(firebaseAuth), api.logout()]);
    setUser(null);
    setAuthOpen(false);
    setPendingTab('home');
    setTracks([]);
    setTracksLoaded(false);
    setHistory([]);
    setDashboard(null);
    setNowPlayingOpen(false);
    navigateToTab('home');
  }, [navigateToTab]);

  const handleToggleFavorite = useCallback(
    async (track) => {
      try {
        const res = await api.toggleFavorite(track.id);
        const updated = res.data?.track;
        if (!updated) return;
        setTracks((prev) => prev.map((t) => (t.id === updated.id ? updated : t)));
        player.syncTrackUpdate(updated);
        if (userRef.current?.firebaseUid) {
          syncTrackToFirestore(userRef.current.firebaseUid, updated).catch(() => {});
        }
        const dRes = await api.getDashboard().catch(() => null);
        if (dRes?.data) setDashboard(dRes.data);
      } catch {
        // ignore
      }
    },
    [player]
  );

  const applyTrackUpdate = useCallback(
    (updated) => {
      if (!updated?.id) return;
      setTracks((prev) => {
        const exists = prev.some((t) => Number(t.id) === Number(updated.id));
        return exists
          ? prev.map((t) => (Number(t.id) === Number(updated.id) ? updated : t))
          : [updated, ...prev];
      });
      setDashboard((prev) => {
        if (!prev?.recent_tracks) return prev;
        return {
          ...prev,
          recent_tracks: prev.recent_tracks.map((t) =>
            Number(t.id) === Number(updated.id) ? updated : t
          ),
        };
      });
      player.syncTrackUpdate(updated);
      if (userRef.current?.firebaseUid) {
        syncTrackToFirestore(userRef.current.firebaseUid, updated).catch(() => {});
      }
    },
    [player]
  );

  // Poll tracks whose AI cover artwork is still generating in the background
  useEffect(() => {
    const pendingMap = new Map();
    tracks.forEach((t) => {
      if (t?.id && t.cover_status === 'generating') pendingMap.set(Number(t.id), t);
    });
    if (player.currentTrack?.id && player.currentTrack.cover_status === 'generating') {
      pendingMap.set(Number(player.currentTrack.id), player.currentTrack);
    }
    const pendingIds = Array.from(pendingMap.keys());
    if (pendingIds.length === 0) return undefined;

    let cancelled = false;
    let attempts = 0;

    const pollOnce = async () => {
      attempts += 1;
      await Promise.all(
        pendingIds.map(async (tid) => {
          try {
            const res = await api.getTrack(tid);
            const fresh = res?.data?.track;
            if (!cancelled && fresh && fresh.cover_status !== 'generating') {
              applyTrackUpdate(fresh);
            }
          } catch {
            // ignore transient polling errors
          }
        })
      );
      if (attempts >= 50) {
        clearInterval(timer);
      }
    };

    const timer = setInterval(pollOnce, 1200);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [tracks, player.currentTrack, applyTrackUpdate]);

  const handleRegenerateCover = useCallback(
    async (track) => {
      if (!track?.id) return null;
      applyTrackUpdate({ ...track, cover_status: 'generating' });
      const res = await api.regenerateCover(track.id);
      const updated = res?.data?.track;
      if (updated) applyTrackUpdate(updated);
      return updated || null;
    },
    [applyTrackUpdate]
  );

  const handleUploadCover = useCallback(
    async (track, file) => {
      if (!track?.id || !file) return null;
      const res = await api.uploadCover(track.id, file);
      const updated = res?.data?.track;
      if (updated) applyTrackUpdate(updated);
      return updated || null;
    },
    [applyTrackUpdate]
  );

  const handleRenameTrack = useCallback(
    async (track, newTitle) => {
      try {
        const res = await api.renameTrack(track.id, newTitle);
        const updated = res.data?.track;
        if (!updated) return null;
        setTracks((prev) => prev.map((t) => (t.id === updated.id ? updated : t)));
        player.syncTrackUpdate(updated);
        if (userRef.current?.firebaseUid) {
          syncTrackToFirestore(userRef.current.firebaseUid, updated).catch(() => {});
        }
        const [dRes, histRes] = await Promise.all([
          api.getDashboard().catch(() => null),
          api.getHistory().catch(() => null),
        ]);
        if (dRes?.data) setDashboard(dRes.data);
        if (histRes?.data?.history) setHistory(histRes.data.history);
        return updated;
      } catch {
        return null;
      }
    },
    [player]
  );

  const handleDeleteTrack = useCallback(
    async (track) => {
      // Stop playback immediately before deleting file so audio stops instantly and file lock releases
      player.removeTrackFromPlayer(track.id);
      try {
        await api.deleteTrack(track.id);
        setTracks((prev) => prev.filter((t) => Number(t.id) !== Number(track.id)));
        if (userRef.current?.firebaseUid) {
          deleteTrackFromFirestore(userRef.current.firebaseUid, track.id).catch(() => {});
        }
        loadAll();
      } catch {
        loadAll();
      }
    },
    [player, loadAll]
  );

  const handleFindSimilar = useCallback(async (track) => {
    setRecSourceTrack(track);
    setRecModalOpen(true);
    setRecLoading(true);
    try {
      const res = await api.getRecommendations({ trackId: track.id, limit: 5 });
      setRecList(res.data?.recommendations || []);
    } catch {
      setRecList([]);
    } finally {
      setRecLoading(false);
    }
  }, []);

  const handleQuickPromptGenerate = useCallback(
    async (payload) => {
      const res = await api.generateMusic(payload);
      const track = res.data?.track;
      if (track) {
        applyTrackUpdate(track);
        player.playTrack(track, [track, ...(res.data?.recommendations || [])]);
        void loadAll();
      }
    },
    [applyTrackUpdate, loadAll, player]
  );

  const handleOpenInStudio = useCallback(
    (config) => {
      setPrefillConfig(config);
      navigateToTab('create');
    },
    [navigateToTab]
  );

  const handleEvolveTrack = useCallback(
    (track) => {
      setPrefillConfig({
        mode: 'evolution',
        evolveTrackId: track.id,
        mood: track.mood,
        genre: track.genre,
        tempo: track.tempo,
        instruments: track.instruments,
        duration: track.duration,
      });
      navigateToTab('create');
    },
    [navigateToTab]
  );

  const handleStartBackgroundMusicJob = useCallback(
    async (payload, label = 'AI Music Generation') => {
      const idemKey = `gen:${Date.now()}:${Math.random().toString(36).slice(2, 8)}`;
      const res = await api.generateMusicAsync(payload, idemKey);
      const job = res?.data?.job;
      if (!job?.job_id) {
        throw new Error('Failed to queue music generation job.');
      }

      setBgJobs((prev) => [
        { ...job, label },
        ...prev.filter((j) => j.job_id !== job.job_id),
      ].slice(0, 5));

      const completedJob = await api.waitForJob(job.job_id, {
        onProgress: (upd) => {
          setBgJobs((prev) =>
            prev.map((j) =>
              j.job_id === upd.job_id ? { ...j, ...upd } : j
            )
          );
        },
      });

      const resultData = completedJob?.result || {};
      if (resultData.track) {
        applyTrackUpdate(resultData.track);
        void loadAll();
        setLastGenerationResult(resultData);
        // Never interrupt active audio playback or active Studio editing
        if (!player.isPlaying && activeTabRef.current !== 'studio') {
          player.playTrack(resultData.track, [
            resultData.track,
            ...(resultData.recommendations || []),
          ]);
        }
      }
      return resultData;
    },
    [applyTrackUpdate, loadAll, player]
  );

  const handleDismissBgJob = useCallback((jobId) => {
    setBgJobs((prev) => prev.filter((j) => j.job_id !== jobId));
  }, []);

  const handlePlayJobResult = useCallback(
    (track, jobId) => {
      if (!track) return;
      player.playTrack(track, [track, ...tracksRef.current.filter((t) => t.id !== track.id)]);
      if (jobId) {
        setBgJobs((prev) => prev.filter((j) => j.job_id !== jobId));
      }
    },
    [player]
  );

  const handleSurpriseMe = useCallback(async () => {
    const cfg = buildSurpriseConfig();
    setPrefillConfig({ mode: 'studio', ...cfg });
    navigateToTab('create');
    try {
      await handleStartBackgroundMusicJob(
        { ...cfg, interpret_from_prompt: false },
        'Surprise Track Generation'
      );
    } catch {
      // Studio page remains open with prefilled surprise config
    }
  }, [handleStartBackgroundMusicJob, navigateToTab]);

  const handleSelectTab = useCallback(
    (tab) => {
      navigateToTab(tab);
    },
    [navigateToTab]
  );

  // Keyboard shortcuts: Spacebar = play/pause, Left/Right arrows = -5s/+5s seek (outside form fields & Studio Mode)
  useEffect(() => {
    if (!user || activeTab === 'studio') return undefined;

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
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (isTextInputTarget(e.target)) return;

      if (e.code === 'Space' || e.key === ' ') {
        if (player.currentTrack) {
          e.preventDefault();
          if (!e.repeat) {
            player.togglePlay();
          }
        } else if (activeTab === 'library' && tracks.length > 0) {
          e.preventDefault();
          if (!e.repeat) {
            player.playTrack(tracks[0], tracks, { autoAdvance: true });
          }
        }
        return;
      }

      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        if (!player.currentTrack) return;
        const isVolumeSlider =
          (e.target?.tagName || '').toLowerCase() === 'input' &&
          (e.target?.type || '').toLowerCase() === 'range' &&
          e.target?.getAttribute?.('aria-label') === 'Volume';
        if (isVolumeSlider) return;

        e.preventDefault();
        player.seekBy(e.key === 'ArrowRight' ? 5 : -5);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [user, activeTab, player, tracks]);

  if (authChecking) {
    return (
      <MotionConfig reducedMotion="user">
        <div className="c-text relative flex min-h-screen flex-col items-center justify-center gap-4">
          <AtmosphericBackground theme={theme} />
          <div className="relative z-10">
            <CadenceLogoBadge theme={theme} size="lg" shape="rounded" pulse />
          </div>
          <Loader2 className="c-text-accent relative z-10 h-6 w-6 animate-spin" />
        </div>
      </MotionConfig>
    );
  }

  if (!user) {
    return (
      <MotionConfig reducedMotion="user">
        <div className="c-text relative min-h-screen overflow-x-clip">
          <AtmosphericBackground theme={theme} />
          <PageTransitionWave
            transitionId={navTransition.id}
            direction={navTransition.dir}
            theme={theme}
          />
          <AnimatePresence mode="wait" custom={navTransition.dir} initial={false}>
            {authOpen ? (
              <motion.div
                key="auth-stage"
                custom={navTransition.dir}
                variants={PAGE_VARIANTS}
                initial="initial"
                animate="animate"
                exit="exit"
                className="cadence-page-stage"
              >
                <AuthPage
                  theme={theme}
                  initialNotice={authNotice}
                  onToggleTheme={handleToggleTheme}
                  onAuthenticated={(u) => {
                    setAuthNotice('');
                    handleAuthenticated(u);
                  }}
                  onBack={() => {
                    triggerSubtleWave(-1);
                    setAuthNotice('');
                    setAuthOpen(false);
                  }}
                />
              </motion.div>
            ) : (
              <motion.div
                key="landing-stage"
                custom={navTransition.dir}
                variants={PAGE_VARIANTS}
                initial={hasNavigatedRef.current ? 'initial' : false}
                animate="animate"
                exit="exit"
                className={hasNavigatedRef.current ? 'cadence-page-stage' : ''}
              >
                <LandingPage
                  user={null}
                  theme={theme}
                  onToggleTheme={handleToggleTheme}
                  onOpenAuth={handleOpenAuth}
                  onNavigateTab={handleLandingNavigate}
                  onLogout={handleLogout}
                  currentTrack={player.currentTrack}
                  isPlaying={player.isPlaying}
                  currentTime={player.currentTime}
                  duration={player.duration}
                  volume={player.volume}
                  isMuted={player.isMuted}
                  onPlayTrack={player.playTrack}
                  onTogglePlay={player.togglePlay}
                  onSeek={player.seek}
                  onPrev={player.prevTrack}
                  onNext={player.nextTrack}
                  onVolumeChange={player.setVolumeLevel}
                  onToggleMute={player.toggleMute}
                  onOpenNowPlaying={() => setNowPlayingOpen(true)}
                />
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </MotionConfig>
    );
  }

  return (
    <MotionConfig reducedMotion="user">
      <div className="c-text relative min-h-screen overflow-x-clip">
      <AtmosphericBackground theme={theme} />
      <PageTransitionWave
        transitionId={navTransition.id}
        direction={navTransition.dir}
        theme={theme}
      />

      <div className="relative z-10 flex min-h-screen flex-col">
        <AnimatePresence
          mode="wait"
          custom={navTransition.dir}
          initial={false}
          onExitComplete={handleTransitionExitComplete}
        >
          {activeTab === 'home' ? (
            <motion.div
              key="shell-home"
              custom={navTransition.dir}
              variants={PAGE_VARIANTS}
              initial={hasNavigatedRef.current ? 'initial' : false}
              animate="animate"
              exit="exit"
              className={hasNavigatedRef.current ? 'cadence-page-stage' : ''}
            >
              <LandingPage
                user={user}
                theme={theme}
                onToggleTheme={handleToggleTheme}
                onOpenAuth={handleOpenAuth}
                onNavigateTab={handleSelectTab}
                onLogout={handleLogout}
                currentTrack={player.currentTrack}
                isPlaying={player.isPlaying}
                currentTime={player.currentTime}
                duration={player.duration}
                volume={player.volume}
                isMuted={player.isMuted}
                onPlayTrack={player.playTrack}
                onTogglePlay={player.togglePlay}
                onSeek={player.seek}
                onPrev={player.prevTrack}
                onNext={player.nextTrack}
                onVolumeChange={player.setVolumeLevel}
                onToggleMute={player.toggleMute}
                onOpenNowPlaying={() => setNowPlayingOpen(true)}
              />
            </motion.div>
          ) : (
            <motion.div
              key="shell-workspace"
              custom={navTransition.dir}
              variants={WORKSPACE_SHELL_VARIANTS}
              initial={hasNavigatedRef.current ? 'initial' : false}
              animate="animate"
              exit="exit"
              className={activeTab === 'studio' && studioStageReady ? 'flex-none' : 'flex flex-1 flex-col'}
            >
              <motion.div
                initial={hasNavigatedRef.current ? { opacity: 0, y: -6 } : false}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
                className="sticky top-0 z-30"
              >
                <Navbar
                  user={user}
                  activeTab={activeTab}
                  onSelectTab={handleSelectTab}
                  onSurpriseMe={handleSurpriseMe}
                  hasTrackInPlayer={Boolean(player.currentTrack)}
                  theme={theme}
                  onToggleTheme={handleToggleTheme}
                />
              </motion.div>

              {(activeTab !== 'studio' || !studioStageReady) && (
                <main
                  className={`mx-auto w-full max-w-7xl flex-1 px-4 py-6 sm:px-6 sm:py-8 lg:px-8 ${
                    player.currentTrack ? 'pb-48 lg:pb-32' : 'pb-28 lg:pb-12'
                  }`}
                >
                  <AnimatePresence
                    mode="wait"
                    custom={navTransition.dir}
                    initial={false}
                    onExitComplete={handleTransitionExitComplete}
                  >
                    {activeTab !== 'studio' && (
                      <motion.div
                        key={`page-${activeTab}`}
                        custom={navTransition.dir}
                        variants={PAGE_VARIANTS}
                        initial={hasNavigatedRef.current ? 'initial' : false}
                        animate="animate"
                        exit="exit"
                        className={hasNavigatedRef.current ? 'cadence-page-stage' : ''}
                      >
                        {activeTab === 'create' && (
                          <CreateMusicPage
                            tracks={tracks}
                            prefillConfig={prefillConfig}
                            onClearPrefill={() => setPrefillConfig(null)}
                            onStartBackgroundJob={handleStartBackgroundMusicJob}
                            activeGenJob={
                              bgJobs.find((j) => j.task_type === 'music_generation') || null
                            }
                            globalLastResult={lastGenerationResult}
                            onGenerated={(newTrack) => {
                              if (newTrack) applyTrackUpdate(newTrack);
                              void loadAll();
                            }}
                            currentTrack={player.currentTrack}
                            isPlaying={player.isPlaying}
                            analyserNode={player.analyserNode}
                            theme={theme}
                            onPlayTrack={player.playTrack}
                            onToggleFavorite={handleToggleFavorite}
                            onRenameTrack={handleRenameTrack}
                            onRegenerateCover={handleRegenerateCover}
                            onUploadCover={handleUploadCover}
                          />
                        )}

                        {activeTab === 'explore' && (
                          <ExplorePage
                            user={user}
                            tracks={tracks}
                            currentTrack={player.currentTrack}
                            isPlaying={player.isPlaying}
                            onSelectCollection={(col) =>
                              handleOpenInStudio({
                                mode: 'studio',
                                mood: col.mood,
                                genre: col.genre,
                                tempo: col.tempo,
                                instruments: col.instruments,
                                duration: col.duration,
                                prompt: col.prompt,
                              })
                            }
                            onPlayTrack={player.playTrack}
                            onTogglePlay={player.togglePlay}
                            onToggleFavorite={handleToggleFavorite}
                            onRenameTrack={handleRenameTrack}
                            onDeleteTrack={handleDeleteTrack}
                            onFindSimilar={handleFindSimilar}
                            onEvolveTrack={handleEvolveTrack}
                            onNavigateLibrary={() => handleSelectTab('library')}
                          />
                        )}

                        {activeTab === 'library' && (
                          <LibraryPage
                            tracks={tracks}
                            favoritesOnlyDefault={libraryFavoritesOnly}
                            currentTrack={player.currentTrack}
                            isPlaying={player.isPlaying}
                            onPlayTrack={player.playTrack}
                            onTogglePlay={player.togglePlay}
                            onToggleFavorite={handleToggleFavorite}
                            onRenameTrack={handleRenameTrack}
                            onDeleteTrack={handleDeleteTrack}
                            onFindSimilar={handleFindSimilar}
                            onEvolveTrack={handleEvolveTrack}
                            onRegenerateCover={handleRegenerateCover}
                            onUploadCover={handleUploadCover}
                            onNavigateCreate={() => handleSelectTab('create')}
                          />
                        )}

                        {activeTab === 'dna' && (
                          <MusicDnaPage
                            tracks={tracks}
                            onEvolveTrack={handleEvolveTrack}
                            onPlayTrack={player.playTrack}
                          />
                        )}

                        {activeTab === 'profile' && (
                          <ProfilePage
                            user={user}
                            onUserUpdated={setUser}
                            onLogout={handleLogout}
                            history={history}
                            tracks={tracks}
                            onPlayTrack={player.playTrack}
                            onRegenerate={handleOpenInStudio}
                            onNavigateExplore={() => handleSelectTab('explore')}
                            onNavigateDna={() => handleSelectTab('dna')}
                            onNavigateStudio={() => handleSelectTab('studio')}
                          />
                        )}

                        {activeTab === 'monitor' &&
                          (user?.is_admin || user?.role === 'admin' ? (
                            <AdminMonitoringPage />
                          ) : (
                            <div className="ns-glass p-8 text-center text-sm c-text-muted">
                              Administrator privileges are required to view system monitoring.
                            </div>
                          ))}
                      </motion.div>
                    )}
                  </AnimatePresence>
                </main>
              )}

              <FloatingPlayer
                currentTrack={player.currentTrack}
                isPlaying={player.isPlaying}
                currentTime={player.currentTime}
                duration={player.duration}
                volume={player.volume}
                isMuted={player.isMuted}
                audioError={player.audioError}
                analyserNode={player.analyserNode}
                theme={theme}
                onTogglePlay={player.togglePlay}
                onSeek={player.seek}
                onPrev={player.prevTrack}
                onNext={player.nextTrack}
                onVolumeChange={player.setVolumeLevel}
                onToggleMute={player.toggleMute}
                onToggleFavorite={handleToggleFavorite}
                onOpenNowPlaying={() => setNowPlayingOpen(true)}
              />
            </motion.div>
          )}
        </AnimatePresence>

        {/* Keep StudioModePage mounted across all routes without layout jumps */}
        <main
          className={
            activeTab === 'studio' && studioStageReady
              ? `mx-auto w-full max-w-7xl flex-1 px-4 py-6 sm:px-6 sm:py-8 lg:px-8 ${
                  player.currentTrack ? 'pb-48 lg:pb-32' : 'pb-28 lg:pb-12'
                }${
                  hasNavigatedRef.current
                    ? ` cadence-page-stage ${
                        navTransition.dir >= 0
                          ? 'cadence-studio-enter-fwd'
                          : 'cadence-studio-enter-bwd'
                      }`
                    : ''
                }`
              : 'hidden'
          }
        >
          <StudioModePage
            isActive={activeTab === 'studio'}
            userId={user?.id}
            firebaseUid={user?.firebaseUid || null}
            tracks={tracks}
            tracksLoaded={tracksLoaded}
            onLibraryUpdated={loadAll}
            onPlayTrack={player.playTrack}
            onPauseGlobalPlayer={player.pausePlayback}
          />
        </main>

        <JobProgressDock
          jobs={bgJobs}
          hasFloatingPlayer={Boolean(player.currentTrack) || activeTab === 'home'}
          onPlayResultTrack={handlePlayJobResult}
          onDismissJob={handleDismissBgJob}
        />
      </div>

      <NowPlayingModal
        open={nowPlayingOpen}
        track={player.currentTrack}
        isPlaying={player.isPlaying}
        currentTime={player.currentTime}
        duration={player.duration}
        volume={player.volume}
        isMuted={player.isMuted}
        analyserNode={player.analyserNode}
        theme={theme}
        onClose={() => setNowPlayingOpen(false)}
        onTogglePlay={player.togglePlay}
        onSeek={player.seek}
        onPrev={player.prevTrack}
        onNext={player.nextTrack}
        onVolumeChange={player.setVolumeLevel}
        onToggleMute={player.toggleMute}
        onToggleFavorite={handleToggleFavorite}
        onRenameTrack={handleRenameTrack}
        onRegenerateCover={handleRegenerateCover}
        onUploadCover={handleUploadCover}
        onEvolve={handleEvolveTrack}
        onFindSimilar={handleFindSimilar}
      />

      <RecommendationsModal
        open={recModalOpen}
        sourceTrack={recSourceTrack}
        recommendations={recList}
        loading={recLoading}
        currentTrack={player.currentTrack}
        isPlaying={player.isPlaying}
        onPlay={player.playTrack}
        onClose={() => setRecModalOpen(false)}
      />
      </div>
    </MotionConfig>
  );
}
