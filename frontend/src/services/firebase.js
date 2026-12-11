import { getApp, getApps, initializeApp } from 'firebase/app';
import { getAnalytics, isSupported, logEvent } from 'firebase/analytics';
import { getAuth } from 'firebase/auth';
import { getFirestore } from 'firebase/firestore';

const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY || 'AIzaSyAKjMj78K5NLWwwXJLumJmZiWgoQKvZty8',
  authDomain:
    import.meta.env.VITE_FIREBASE_AUTH_DOMAIN || 'ai-music-generator-4361a.firebaseapp.com',
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID || 'ai-music-generator-4361a',
  storageBucket:
    import.meta.env.VITE_FIREBASE_STORAGE_BUCKET || 'ai-music-generator-4361a.firebasestorage.app',
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID || '440168793003',
  appId:
    import.meta.env.VITE_FIREBASE_APP_ID || '1:440168793003:web:2693aa2b8086ba308e88ee',
  measurementId: import.meta.env.VITE_FIREBASE_MEASUREMENT_ID || 'G-VFBRXYD4V9',
};

// Guard against duplicate app initialization during Vite HMR reloads
export const firebaseApp = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);
export const firebaseAuth = getAuth(firebaseApp);
export const firestoreDb = getFirestore(firebaseApp);

let analyticsInstance = null;
let analyticsInitPromise = null;

export function initFirebaseAnalytics() {
  if (analyticsInstance) return Promise.resolve(analyticsInstance);
  if (!analyticsInitPromise) {
    analyticsInitPromise = isSupported()
      .then((supported) => {
        if (!supported) return null;
        analyticsInstance = getAnalytics(firebaseApp);
        return analyticsInstance;
      })
      .catch(() => null);
  }
  return analyticsInitPromise;
}

export function trackFirebaseEvent(eventName, params = {}) {
  if (!eventName) return;
  initFirebaseAnalytics()
    .then((analytics) => {
      if (analytics) {
        logEvent(analytics, eventName, params);
      }
    })
    .catch(() => {
      // Non-blocking telemetry
    });
}
