import { firebaseAuth } from './firebase';

const API_BASE = (import.meta.env.VITE_API_BASE_URL || '').replace(/\/$/, '');
const TOKEN_KEY = 'ns_auth_token';
let firebaseBridgePromise = null;

function buildUrl(path) {
  if (!path) return '';
  if (
    path.startsWith('http://') ||
    path.startsWith('https://') ||
    path.startsWith('data:') ||
    path.startsWith('preset:')
  ) {
    return path;
  }
  // Keep frontend public assets (e.g. /landing/*, /cadence-logo.png) on the frontend origin
  if (path.startsWith('/') && !path.startsWith('/api/') && path !== '/api') {
    return path;
  }
  return `${API_BASE}${path}`;
}

export function getStoredToken() {
  try {
    return localStorage.getItem(TOKEN_KEY) || '';
  } catch {
    return '';
  }
}

export function setStoredToken(token) {
  try {
    if (token) localStorage.setItem(TOKEN_KEY, token);
    else localStorage.removeItem(TOKEN_KEY);
  } catch {
    // ignore
  }
}

export async function refreshBackendSessionFromFirebase(forceRefreshIdToken = false) {
  const fbUser = firebaseAuth?.currentUser;
  if (!fbUser) return '';

  if (!firebaseBridgePromise) {
    firebaseBridgePromise = (async () => {
      try {
        const idToken = await fbUser.getIdToken(forceRefreshIdToken);
        const res = await fetch(buildUrl('/api/auth/firebase'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            id_token: idToken,
            display_name: fbUser.displayName || null,
            photo_url: fbUser.photoURL || null,
          }),
        });
        const payload = await res.json().catch(() => null);
        const nextToken = payload?.data?.token || '';
        if (res.ok && nextToken) {
          setStoredToken(nextToken);
          if (typeof window !== 'undefined' && payload?.data?.user) {
            window.dispatchEvent(
              new CustomEvent('cadence:user-refreshed', { detail: payload.data.user })
            );
          }
          return nextToken;
        }
        return '';
      } catch {
        return '';
      } finally {
        firebaseBridgePromise = null;
      }
    })();
  }
  return firebaseBridgePromise;
}

function isAuthBootstrapPath(path) {
  return (
    path.startsWith('/api/auth/login') ||
    path.startsWith('/api/auth/register') ||
    path.startsWith('/api/auth/firebase')
  );
}

async function request(path, options = {}) {
  const url = buildUrl(path);
  let token = getStoredToken();

  // If Firebase is signed in locally without a backend token (e.g. cold-start miss), bridge first
  if (!token && !isAuthBootstrapPath(path) && firebaseAuth?.currentUser) {
    token = await refreshBackendSessionFromFirebase(false);
  }

  const isFormData = options.body instanceof FormData;
  const buildHeaders = (activeToken) => ({
    ...(isFormData ? {} : { 'Content-Type': 'application/json' }),
    ...(activeToken ? { Authorization: `Bearer ${activeToken}` } : {}),
    ...(options.headers || {}),
  });

  const { _retriedAuth, ...fetchOptions } = options;
  let res = await fetch(url, {
    ...fetchOptions,
    headers: buildHeaders(token),
  });

  if (res.status === 401 && !_retriedAuth && !isAuthBootstrapPath(path)) {
    const recoveredToken = await refreshBackendSessionFromFirebase(true);
    if (recoveredToken) {
      res = await fetch(url, {
        ...fetchOptions,
        headers: buildHeaders(recoveredToken),
      });
    } else if (!firebaseAuth?.currentUser && token) {
      setStoredToken('');
      if (typeof window !== 'undefined') {
        window.dispatchEvent(
          new CustomEvent('cadence:auth-expired', {
            detail: 'Your session expired after a server restart. Please sign in again.',
          })
        );
      }
    }
  }

  let payload = null;
  try {
    payload = await res.json();
  } catch {
    payload = null;
  }

  if (!res.ok) {
    const detail =
      payload?.detail || payload?.message || `Request failed (${res.status})`;
    const err = new Error(detail);
    err.status = res.status;
    throw err;
  }

  return payload;
}

export const api = {
  getAudioStreamUrl(trackOrId) {
    if (!trackOrId) return '';
    if (typeof trackOrId === 'object') {
      return buildUrl(trackOrId.audio_url || `/api/music/${trackOrId.id}/stream`);
    }
    return buildUrl(`/api/music/${trackOrId}/stream`);
  },

  getDownloadUrl(trackOrId) {
    if (!trackOrId) return '';
    if (typeof trackOrId === 'object') {
      return buildUrl(trackOrId.download_url || `/api/music/${trackOrId.id}/download`);
    }
    return buildUrl(`/api/music/${trackOrId}/download`);
  },

  getAvatarUrl(avatarUrl) {
    return buildUrl(avatarUrl);
  },

  getCoverUrl(trackOrUrl) {
    if (!trackOrUrl) return '';
    if (typeof trackOrUrl === 'string') return buildUrl(trackOrUrl);
    if (trackOrUrl.cover_url) return buildUrl(trackOrUrl.cover_url);
    return '';
  },

  // Auth & Profile
  async register(username, password) {
    const res = await request('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({ username, password }),
    });
    if (res?.data?.token) setStoredToken(res.data.token);
    return res;
  },

  async login(username, password) {
    const res = await request('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ username, password }),
    });
    if (res?.data?.token) setStoredToken(res.data.token);
    return res;
  },

  async loginWithFirebase(idToken, displayName = '', photoUrl = '') {
    const res = await request('/api/auth/firebase', {
      method: 'POST',
      body: JSON.stringify({
        id_token: idToken,
        display_name: displayName || null,
        photo_url: photoUrl || null,
      }),
    });
    if (res?.data?.token) setStoredToken(res.data.token);
    return res;
  },

  async logout() {
    try {
      await request('/api/auth/logout', { method: 'POST' });
    } catch {
      // ignore
    } finally {
      setStoredToken('');
    }
  },

  getMe() {
    return request('/api/auth/me');
  },

  updateProfile(updates) {
    return request('/api/auth/profile', {
      method: 'PATCH',
      body: JSON.stringify(updates),
    });
  },

  uploadAvatar(file) {
    const formData = new FormData();
    formData.append('file', file);
    return request('/api/auth/avatar', {
      method: 'POST',
      body: formData,
    });
  },

  // Music & Studio
  health() {
    return request('/api/health');
  },

  getDashboard() {
    return request('/api/dashboard');
  },

  generateMusic(payload) {
    return request('/api/music/generate', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  renameTrack(trackId, title) {
    return request(`/api/music/${trackId}`, {
      method: 'PATCH',
      body: JSON.stringify({ title }),
    });
  },

  getLibrary({ search = '', mood = 'All', genre = 'All', favoritesOnly = false, sort = 'newest' } = {}) {
    const params = new URLSearchParams();
    if (search.trim()) params.set('search', search.trim());
    if (mood && mood !== 'All') params.set('mood', mood);
    if (genre && genre !== 'All') params.set('genre', genre);
    if (favoritesOnly) params.set('favorites_only', 'true');
    if (sort) params.set('sort', sort);
    return request(`/api/music/library?${params.toString()}`);
  },

  toggleFavorite(trackId, isFavorite = null) {
    const body = { track_id: trackId };
    if (typeof isFavorite === 'boolean') body.is_favorite = isFavorite;
    return request('/api/music/favorite', {
      method: 'POST',
      body: JSON.stringify(body),
    });
  },

  getTrack(trackId) {
    return request(`/api/music/${trackId}`);
  },

  regenerateCover(trackId) {
    return request(`/api/music/${trackId}/cover/regenerate`, {
      method: 'POST',
    });
  },

  uploadCover(trackId, file) {
    const formData = new FormData();
    formData.append('file', file);
    return request(`/api/music/${trackId}/cover/upload`, {
      method: 'POST',
      body: formData,
    });
  },

  deleteTrack(trackId) {
    return request(`/api/music/${trackId}`, { method: 'DELETE' });
  },

  getHistory(limit = 50) {
    return request(`/api/music/history?limit=${limit}`);
  },

  getRecommendations({ trackId = null, mood = '', genre = '', prompt = '', limit = 5 } = {}) {
    const params = new URLSearchParams();
    if (trackId) params.set('track_id', String(trackId));
    if (mood) params.set('mood', mood);
    if (genre) params.set('genre', genre);
    if (prompt) params.set('prompt', prompt);
    params.set('limit', String(limit));
    return request(`/api/music/recommendations?${params.toString()}`);
  },

  getPreferences() {
    return request('/api/preferences');
  },

  updatePreferences(prefs) {
    return request('/api/preferences', {
      method: 'PUT',
      body: JSON.stringify(prefs),
    });
  },

  resolveMediaUrl(path) {
    return buildUrl(path);
  },

  getStudioWaveform(trackId) {
    return request(`/api/studio/waveform/${trackId}`);
  },

  separateStems(trackId, mode = 'stems', engine = 'auto') {
    return request(
      `/api/studio/separate/${trackId}?mode=${encodeURIComponent(mode)}&engine=${encodeURIComponent(engine)}`,
      {
        method: 'POST',
      }
    );
  },

  editTrackSection(payload) {
    return request('/api/studio/edit-section', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  generateSpeech(payload) {
    return request('/api/studio/speech', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  remixTrack(payload) {
    return request('/api/studio/remix', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  getStudioStemUrl(trackId, stemName) {
    return buildUrl(`/api/studio/stem/${trackId}/${encodeURIComponent(stemName)}`);
  },

  trimTrack(payload) {
    return request('/api/studio/trim', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  mergeTracks(payload) {
    return request('/api/studio/merge', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  extendTrack(payload) {
    return request('/api/studio/extend', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  renderStudioMix(payload) {
    return request('/api/studio/mix', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  cutStudioRange(payload) {
    return request('/api/studio/cut-range', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  splitStudioClip(payload) {
    return request('/api/studio/split-clip', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  studioAiCommand(payload) {
    return request('/api/studio/ai-command', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  getStudioExportUrl(filename) {
    return buildUrl(`/api/studio/export/${encodeURIComponent(filename)}`);
  },

  // Asynchronous AI Job Queue & Real-Time SSE Progress
  generateMusicAsync(payload, idempotencyKey = '') {
    return request('/api/jobs/music/generate', {
      method: 'POST',
      headers: idempotencyKey ? { 'X-Idempotency-Key': idempotencyKey } : {},
      body: JSON.stringify(payload),
    });
  },

  separateStemsAsync(trackId, mode = 'stems', engine = 'auto', idempotencyKey = '') {
    return request(
      `/api/jobs/studio/separate/${trackId}?mode=${encodeURIComponent(mode)}&engine=${encodeURIComponent(engine)}`,
      {
        method: 'POST',
        headers: idempotencyKey ? { 'X-Idempotency-Key': idempotencyKey } : {},
      }
    );
  },

  processStudioAsync(operation, params, idempotencyKey = '') {
    return request('/api/jobs/studio/process', {
      method: 'POST',
      headers: idempotencyKey ? { 'X-Idempotency-Key': idempotencyKey } : {},
      body: JSON.stringify({ operation, params }),
    });
  },

  regenerateCoverAsync(trackId, idempotencyKey = '') {
    return request(`/api/jobs/music/${trackId}/cover/regenerate`, {
      method: 'POST',
      headers: idempotencyKey ? { 'X-Idempotency-Key': idempotencyKey } : {},
    });
  },

  getJob(jobId) {
    return request(`/api/jobs/${encodeURIComponent(jobId)}`);
  },

  listJobs(status = '', limit = 25) {
    const params = new URLSearchParams();
    if (status) params.set('status', status);
    params.set('limit', String(limit));
    return request(`/api/jobs?${params.toString()}`);
  },

  getJobStreamUrl(jobId) {
    return buildUrl(`/api/jobs/${encodeURIComponent(jobId)}/stream`);
  },

  waitForJob(jobId, { onProgress, pollIntervalMs = 800 } = {}) {
    return new Promise((resolve, reject) => {
      let settled = false;
      let es = null;
      let pollTimer = null;

      const finishOk = (job) => {
        if (settled) return;
        settled = true;
        if (es) es.close();
        if (pollTimer) clearInterval(pollTimer);
        resolve(job);
      };

      const finishErr = (msg) => {
        if (settled) return;
        settled = true;
        if (es) es.close();
        if (pollTimer) clearInterval(pollTimer);
        reject(new Error(msg || 'Background job failed'));
      };

      const handleUpdate = (job) => {
        if (!job) return;
        onProgress?.(job);
        if (job.status === 'completed') {
          finishOk(job);
        } else if (job.status === 'failed' || job.status === 'cancelled') {
          finishErr(job.error_message || 'Background job failed');
        }
      };

      const startPolling = () => {
        if (pollTimer || settled) return;
        const pollOnce = async () => {
          try {
            const res = await request(`/api/jobs/${encodeURIComponent(jobId)}`);
            handleUpdate(res?.data?.job);
          } catch (err) {
            if (err?.status === 404 || err?.status === 403) {
              finishErr(err.message);
            }
          }
        };
        void pollOnce();
        pollTimer = setInterval(pollOnce, pollIntervalMs);
      };

      // Use native EventSource when unauthenticated or when proxy passes SSE; keep polling backup if auth header needed
      const token = getStoredToken();
      if (typeof EventSource !== 'undefined' && !token) {
        try {
          es = new EventSource(buildUrl(`/api/jobs/${encodeURIComponent(jobId)}/stream`));
          es.onmessage = (evt) => {
            try {
              const parsed = JSON.parse(evt.data);
              handleUpdate(parsed);
            } catch {
              // ignore heartbeat parse
            }
          };
          es.onerror = () => {
            if (es) {
              es.close();
              es = null;
            }
            startPolling();
          };
          return;
        } catch {
          // fallback to polling
        }
      }

      // Authenticated SSE via fetch stream + polling resilience
      if (token && typeof window !== 'undefined' && typeof ReadableStream !== 'undefined') {
        const controller = new AbortController();
        fetch(buildUrl(`/api/jobs/${encodeURIComponent(jobId)}/stream`), {
          headers: { Authorization: `Bearer ${token}` },
          signal: controller.signal,
        })
          .then(async (res) => {
            if (!res.ok || !res.body) {
              startPolling();
              return;
            }
            const reader = res.body.getReader();
            const decoder = new TextDecoder();
            let buffer = '';
            while (!settled) {
              const { value, done } = await reader.read();
              if (done) break;
              buffer += decoder.decode(value, { stream: true });
              const chunks = buffer.split('\n\n');
              buffer = chunks.pop() || '';
              for (const chunk of chunks) {
                const line = chunk.split('\n').find((l) => l.startsWith('data: '));
                if (line) {
                  try {
                    handleUpdate(JSON.parse(line.slice(6)));
                  } catch {
                    // ignore malformed SSE chunk
                  }
                }
              }
            }
            if (!settled) startPolling();
          })
          .catch(() => {
            if (!settled) startPolling();
          });
        return;
      }

      startPolling();
    });
  },

  // Admin Infrastructure & Load Balancing Telemetry
  getAdminMetrics() {
    return request('/api/admin/metrics');
  },

  getAdminJobs(limit = 30) {
    return request(`/api/admin/jobs?limit=${limit}`);
  },

  updateLoadBalancerStrategy(strategy) {
    return request('/api/admin/load-balancer/strategy', {
      method: 'POST',
      body: JSON.stringify({ strategy }),
    });
  },

  registerUpstreamNode(url) {
    return request('/api/admin/load-balancer/nodes', {
      method: 'POST',
      body: JSON.stringify({ url }),
    });
  },

  removeUpstreamNode(url) {
    return request(`/api/admin/load-balancer/nodes?url=${encodeURIComponent(url)}`, {
      method: 'DELETE',
    });
  },

  clearAdminCache() {
    return request('/api/admin/cache/clear', { method: 'POST' });
  },
};
