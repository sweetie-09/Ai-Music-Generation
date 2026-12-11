const DB_NAME = 'cadence_studio_db';
const STORE_NAME = 'sessions';
const DB_VERSION = 1;

function sessionKey(userId) {
  return `cadence_studio_session_v1_${userId || 'guest'}`;
}

function openStudioDb() {
  return new Promise((resolve, reject) => {
    if (typeof window === 'undefined' || !window.indexedDB) {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = window.indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Failed to open IndexedDB'));
  });
}

export function loadStudioSessionSync(userId) {
  try {
    const raw = localStorage.getItem(sessionKey(userId));
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

export async function loadStudioSession(userId) {
  const localSnap = loadStudioSessionSync(userId);
  try {
    const db = await openStudioDb();
    const idbSnap = await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(sessionKey(userId));
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error);
    });
    if (idbSnap && localSnap) {
      return (idbSnap.updatedAt || 0) >= (localSnap.updatedAt || 0)
        ? idbSnap
        : localSnap;
    }
    return idbSnap || localSnap;
  } catch {
    return localSnap;
  }
}

export function saveStudioSessionSync(userId, session) {
  const payload = { ...session, updatedAt: Date.now() };
  try {
    const serialized = JSON.stringify(payload);
    // Avoid blowing small localStorage quotas on massive stacks; IndexedDB handles full size
    if (serialized.length < 3_500_000) {
      localStorage.setItem(sessionKey(userId), serialized);
    }
  } catch {
    // Ignore localStorage quota/private mode errors; IndexedDB write runs alongside
  }
  return payload;
}

export async function saveStudioSession(userId, session) {
  const payload = saveStudioSessionSync(userId, session);
  try {
    const db = await openStudioDb();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const req = store.put(payload, sessionKey(userId));
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    });
  } catch {
    // Fallback already handled via localStorage
  }
}

export async function clearStudioSession(userId) {
  try {
    localStorage.removeItem(sessionKey(userId));
  } catch {
    // ignore
  }
  try {
    const db = await openStudioDb();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const req = store.delete(sessionKey(userId));
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    });
  } catch {
    // ignore
  }
}
