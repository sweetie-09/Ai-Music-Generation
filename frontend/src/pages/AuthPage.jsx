import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  createUserWithEmailAndPassword,
  getRedirectResult,
  GoogleAuthProvider,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signInWithRedirect,
  updateProfile,
} from 'firebase/auth';
import { ArrowLeft, Loader2, Lock, Mail, Moon, Sun, User } from 'lucide-react';
import AtmosphericBackground from '../components/AtmosphericBackground';
import CadenceLogoBadge from '../components/CadenceLogoBadge';
import { api } from '../services/api';
import { firebaseAuth, trackFirebaseEvent } from '../services/firebase';
import {
  loadUserProfileFromFirestore,
  syncUserProfileToFirestore,
} from '../services/firestoreSync';

function mapFirebaseAuthError(err) {
  const code = err?.code || '';
  switch (code) {
    case 'auth/invalid-email':
      return 'Please enter a valid email address.';
    case 'auth/user-disabled':
      return 'This account has been disabled.';
    case 'auth/user-not-found':
    case 'auth/wrong-password':
    case 'auth/invalid-credential':
      return 'Incorrect email or password.';
    case 'auth/email-already-in-use':
      return 'An account with this email already exists. Try signing in instead.';
    case 'auth/weak-password':
      return 'Password must be at least 6 characters.';
    case 'auth/popup-closed-by-user':
      return 'Google sign-in popup was closed before completing.';
    case 'auth/popup-blocked':
      return 'Popup was blocked by your browser. Please allow popups for this site.';
    case 'auth/unauthorized-domain': {
      const host = typeof window !== 'undefined' ? window.location.hostname : 'this host';
      const port = typeof window !== 'undefined' && window.location.port ? `:${window.location.port}` : '';
      return `Domain "${host}" is not authorized for Google Sign-In. Open http://localhost${port} or add "${host}" in Firebase Console -> Authentication -> Settings -> Authorized domains.`;
    }
    case 'auth/operation-not-allowed':
      return 'Google or Email Sign-In provider is disabled in Firebase Authentication Console -> Sign-in method.';
    case 'auth/configuration-not-found':
      return 'Firebase Authentication is not enabled yet for project ai-music-generator-4361a. In Firebase Console, open Authentication -> Get started and enable Google and Email/Password (or use local username sign-in below).';
    case 'auth/too-many-requests':
      return 'Too many attempts. Please wait a moment and try again.';
    default:
      return code ? `${err?.message || 'Authentication failed.'} (${code})` : err?.message || 'Authentication failed.';
  }
}

export default function AuthPage({
  onAuthenticated,
  onBack,
  theme = 'dark',
  onToggleTheme,
  initialNotice = '',
}) {
  const [authMethod, setAuthMethod] = useState('firebase'); // 'firebase' | 'legacy'
  const [mode, setMode] = useState('login'); // 'login' | 'register'
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [googleBusy, setGoogleBusy] = useState(false);
  const [error, setError] = useState('');
  const [infoMsg, setInfoMsg] = useState(initialNotice || '');

  useEffect(() => {
    if (initialNotice) setInfoMsg(initialNotice);
  }, [initialNotice]);

  const completeFirebaseSignIn = async (fbUser, explicitName = '') => {
    const idToken = await fbUser.getIdToken();
    const resolvedName = (explicitName || fbUser.displayName || '').trim();
    let backendUser = null;
    const bridgeCall = async () => {
      const res = await api.loginWithFirebase(
        idToken,
        resolvedName,
        fbUser.photoURL || ''
      );
      return res?.data?.user || null;
    };
    try {
      backendUser = await bridgeCall();
    } catch {
      await new Promise((r) => setTimeout(r, 1500));
      try {
        backendUser = await bridgeCall();
      } catch {
        // api.js will auto-bridge via refreshBackendSessionFromFirebase on protected calls
      }
    }

    let fsProfile = null;
    try {
      fsProfile = await loadUserProfileFromFirestore(fbUser.uid);
    } catch {
      fsProfile = null;
    }

    const providerId =
      fbUser.providerData?.[0]?.providerId || backendUser?.auth_provider || 'firebase';
    const mergedUser = {
      ...(backendUser || {}),
      id: backendUser?.id ?? fbUser.uid,
      firebaseUid: fbUser.uid,
      email: fbUser.email || backendUser?.email || fsProfile?.email || '',
      username:
        backendUser?.username ||
        fsProfile?.username ||
        resolvedName ||
        (fbUser.email ? fbUser.email.split('@')[0] : 'Creator'),
      avatar_url:
        backendUser?.avatar_url || fsProfile?.avatar_url || fbUser.photoURL || '',
      auth_provider: providerId,
    };

    syncUserProfileToFirestore(fbUser, mergedUser).catch(() => {});

    trackFirebaseEvent('login', { method: providerId });
    onAuthenticated(mergedUser);
  };

  useEffect(() => {
    let active = true;
    getRedirectResult(firebaseAuth)
      .then((result) => {
        if (active && result?.user) {
          return completeFirebaseSignIn(result.user);
        }
        return null;
      })
      .catch((err) => {
        if (active && err) setError(mapFirebaseAuthError(err));
      });
    return () => {
      active = false;
    };
  }, []);

  const handleGoogleSignIn = async () => {
    setError('');
    setInfoMsg('');
    setGoogleBusy(true);
    const provider = new GoogleAuthProvider();
    provider.setCustomParameters({ prompt: 'select_account' });
    try {
      const result = await signInWithPopup(firebaseAuth, provider);
      await completeFirebaseSignIn(result.user);
    } catch (err) {
      if (err?.code === 'auth/popup-blocked') {
        try {
          await signInWithRedirect(firebaseAuth, provider);
          return;
        } catch (redirectErr) {
          setError(mapFirebaseAuthError(redirectErr));
        }
      } else {
        setError(mapFirebaseAuthError(err));
      }
    } finally {
      setGoogleBusy(false);
    }
  };

  const handlePasswordReset = async () => {
    setError('');
    setInfoMsg('');
    const cleanedEmail = email.trim();
    if (!cleanedEmail) {
      setError('Enter your email address first to receive a password reset link.');
      return;
    }
    setSubmitting(true);
    try {
      await sendPasswordResetEmail(firebaseAuth, cleanedEmail);
      setInfoMsg(`Password reset link sent to ${cleanedEmail}.`);
    } catch (err) {
      setError(mapFirebaseAuthError(err));
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setInfoMsg('');

    if (authMethod === 'legacy') {
      if (username.trim().length < 3) {
        setError('Username must be at least 3 characters.');
        return;
      }
      if (password.length < 4) {
        setError('Password must be at least 4 characters.');
        return;
      }

      setSubmitting(true);
      try {
        const res =
          mode === 'register'
            ? await api.register(username.trim(), password)
            : await api.login(username.trim(), password);
        if (res?.data?.user) {
          trackFirebaseEvent('login', { method: 'cadence_username' });
          onAuthenticated(res.data.user);
        }
      } catch (err) {
        setError(err.message || 'Authentication failed.');
      } finally {
        setSubmitting(false);
      }
      return;
    }

    const cleanedEmail = email.trim();
    if (!cleanedEmail) {
      setError('Please enter your email address.');
      return;
    }
    if (password.length < 6) {
      setError('Password must be at least 6 characters.');
      return;
    }
    if (mode === 'register' && displayName.trim().length < 2) {
      setError('Studio display name must be at least 2 characters.');
      return;
    }

    setSubmitting(true);
    try {
      if (mode === 'register') {
        const cred = await createUserWithEmailAndPassword(
          firebaseAuth,
          cleanedEmail,
          password
        );
        const trimmedName = displayName.trim();
        if (trimmedName) {
          await updateProfile(cred.user, { displayName: trimmedName }).catch(() => {});
        }
        await completeFirebaseSignIn(cred.user, trimmedName);
      } else {
        const cred = await signInWithEmailAndPassword(
          firebaseAuth,
          cleanedEmail,
          password
        );
        await completeFirebaseSignIn(cred.user);
      }
    } catch (err) {
      setError(mapFirebaseAuthError(err));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="c-text relative flex min-h-screen items-center justify-center px-4 py-10">
      <AtmosphericBackground theme={theme} />

      {onBack && (
        <button
          type="button"
          onClick={onBack}
          className="c-card fixed left-5 top-5 z-20 inline-flex items-center gap-1.5 rounded-full px-3.5 py-2 text-xs font-semibold transition hover:border-[var(--cadence-border-accent)]"
        >
          <ArrowLeft className="h-3.5 w-3.5 c-text-accent" />
          Back
        </button>
      )}

      {onToggleTheme && (
        <button
          type="button"
          onClick={(e) => onToggleTheme(e)}
          aria-label={theme === 'light' ? 'Switch to dark mode' : 'Switch to light mode'}
          className="c-card fixed right-5 top-5 z-20 flex h-10 w-10 items-center justify-center overflow-hidden rounded-full transition-transform duration-300 hover:scale-105 active:scale-95"
        >
          <AnimatePresence mode="wait" initial={false}>
            <motion.span
              key={theme === 'light' ? 'sun' : 'moon'}
              initial={{ rotate: -65, scale: 0.6, opacity: 0 }}
              animate={{ rotate: 0, scale: 1, opacity: 1 }}
              exit={{ rotate: 65, scale: 0.6, opacity: 0 }}
              transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
              className="flex items-center justify-center"
            >
              {theme === 'light' ? (
                <Sun className="h-4 w-4 text-[#D97706]" />
              ) : (
                <Moon className="h-4 w-4 text-[#9CC98E]" />
              )}
            </motion.span>
          </AnimatePresence>
        </button>
      )}

      <motion.div
        initial={{ opacity: 0, y: 16 }}
        animate={{ opacity: 1, y: 0 }}
        className="ns-glass relative z-10 w-full max-w-md p-7 sm:p-8"
      >
        {/* Brand */}
        <div className="flex flex-col items-center text-center space-y-3">
          <CadenceLogoBadge theme={theme} size="lg" shape="rounded" />
          <div>
            <h1 className="c-text font-display text-2xl font-bold tracking-wider">
              Cadence
            </h1>
            <p className="c-text-accent mt-1 text-xs uppercase tracking-widest font-semibold">
              Feel the Music. Create Your Universe.
            </p>
          </div>
        </div>

        {/* Google Sign-In */}
        {authMethod === 'firebase' && (
          <div className="mt-6 space-y-4">
            <button
              type="button"
              disabled={googleBusy || submitting}
              onClick={handleGoogleSignIn}
              className="c-surface-soft c-text flex w-full items-center justify-center gap-3 rounded-full py-2.5 px-4 text-sm font-semibold hover:border-[var(--cadence-border-accent)] transition disabled:opacity-50"
            >
              {googleBusy ? (
                <Loader2 className="c-text-accent h-4 w-4 animate-spin" />
              ) : (
                <svg className="h-4 w-4" viewBox="0 0 24 24" aria-hidden="true">
                  <path
                    fill="#EA4335"
                    d="M12 10.2v3.9h5.5c-.2 1.3-1.5 3.9-5.5 3.9-3.3 0-6-2.7-6-6s2.7-6 6-6c1.9 0 3.1.8 3.8 1.5l2.6-2.5C16.8 3.5 14.6 2.6 12 2.6 6.8 2.6 2.6 6.8 2.6 12s4.2 9.4 9.4 9.4c5.4 0 9-3.8 9-9.1 0-.6-.1-1.1-.2-1.6H12z"
                  />
                  <path
                    fill="#34A853"
                    d="M3.7 7.3l3.2 2.4C7.8 7.5 9.7 6 12 6c1.9 0 3.1.8 3.8 1.5l2.6-2.5C16.8 3.5 14.6 2.6 12 2.6 8.3 2.6 5.1 4.6 3.7 7.3z"
                  />
                  <path
                    fill="#FBBC05"
                    d="M12 21.4c2.5 0 4.7-.8 6.3-2.3l-2.9-2.4c-.8.6-1.9 1-3.4 1-3.9 0-5.2-2.6-5.5-3.9l-3.2 2.5c1.5 2.9 4.7 5.1 8.7 5.1z"
                  />
                  <path
                    fill="#4285F4"
                    d="M21 12.3c0-.6-.1-1.1-.2-1.6H12v3.9h5.5c-.3 1.4-1.1 2.4-2.1 3.1l2.9 2.4c1.7-1.6 2.7-4 2.7-7.8z"
                  />
                </svg>
              )}
              <span>{googleBusy ? 'Connecting Google...' : 'Continue with Google'}</span>
            </button>

            <div className="c-text-muted flex items-center gap-3 text-[11px]">
              <span className="c-divider h-px flex-1 border-t" />
              <span className="uppercase tracking-wider">or with email</span>
              <span className="c-divider h-px flex-1 border-t" />
            </div>
          </div>
        )}

        {/* Mode Switcher */}
        <div className="c-surface-soft mt-4 grid grid-cols-2 rounded-full p-1">
          <button
            type="button"
            onClick={() => {
              setMode('login');
              setError('');
              setInfoMsg('');
            }}
            className={`rounded-full py-2 text-xs font-semibold transition ${
              mode === 'login'
                ? 'bg-[#2B4C38] dark:bg-[#4B7758] text-white'
                : 'c-text-muted hover:c-text'
            }`}
          >
            Sign In
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('register');
              setError('');
              setInfoMsg('');
            }}
            className={`rounded-full py-2 text-xs font-semibold transition ${
              mode === 'register'
                ? 'bg-[#BED7B0] dark:bg-[#9CC98E] text-[#111827] dark:text-[#050914]'
                : 'c-text-muted hover:c-text'
            }`}
          >
            Create Account
          </button>
        </div>

        {/* Form */}
        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          {authMethod === 'firebase' ? (
            <>
              {mode === 'register' && (
                <div className="space-y-1.5">
                  <label
                    htmlFor="auth-display-name"
                    className="c-text-secondary block text-xs font-semibold"
                  >
                    Studio Display Name
                  </label>
                  <div className="relative">
                    <User className="c-text-muted pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2" />
                    <input
                      id="auth-display-name"
                      type="text"
                      autoComplete="name"
                      required
                      value={displayName}
                      onChange={(e) => setDisplayName(e.target.value)}
                      placeholder="Your artist or studio name"
                      className="c-input w-full rounded-2xl py-3 pl-10 pr-4 text-sm"
                    />
                  </div>
                </div>
              )}

              <div className="space-y-1.5">
                <label
                  htmlFor="auth-email"
                  className="c-text-secondary block text-xs font-semibold"
                >
                  Email Address
                </label>
                <div className="relative">
                  <Mail className="c-text-muted pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2" />
                  <input
                    id="auth-email"
                    type="email"
                    autoComplete="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@example.com"
                    className="c-input w-full rounded-2xl py-3 pl-10 pr-4 text-sm"
                  />
                </div>
              </div>
            </>
          ) : (
            <div className="space-y-1.5">
              <label
                htmlFor="auth-username"
                className="c-text-secondary block text-xs font-semibold"
              >
                Username
              </label>
              <div className="relative">
                <User className="c-text-muted pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2" />
                <input
                  id="auth-username"
                  type="text"
                  autoComplete="username"
                  required
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="Enter username"
                  className="c-input w-full rounded-2xl py-3 pl-10 pr-4 text-sm"
                />
              </div>
            </div>
          )}

          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label
                htmlFor="auth-password"
                className="c-text-secondary block text-xs font-semibold"
              >
                Password
              </label>
              {authMethod === 'firebase' && mode === 'login' && (
                <button
                  type="button"
                  onClick={handlePasswordReset}
                  className="c-text-accent text-[11px] font-medium hover:underline"
                >
                  Forgot password?
                </button>
              )}
            </div>
            <div className="relative">
              <Lock className="c-text-muted pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2" />
              <input
                id="auth-password"
                type="password"
                autoComplete={
                  mode === 'register' ? 'new-password' : 'current-password'
                }
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Enter password"
                className="c-input w-full rounded-2xl py-3 pl-10 pr-4 text-sm"
              />
            </div>
          </div>

          {infoMsg && (
            <div className="c-chip rounded-2xl px-3.5 py-2.5 text-xs">
              {infoMsg}
            </div>
          )}

          {error && (
            <div className="c-danger-box rounded-2xl px-3.5 py-2.5 text-xs space-y-2">
              <p>{error}</p>
              {typeof window !== 'undefined' &&
                window.location.hostname === '127.0.0.1' &&
                error.includes('127.0.0.1') && (
                  <button
                    type="button"
                    onClick={() => {
                      const nextUrl = window.location.href.replace(
                        '://127.0.0.1',
                        '://localhost'
                      );
                      window.location.assign(nextUrl);
                    }}
                    className="inline-flex items-center justify-center rounded-full bg-[#2B4C38] dark:bg-[#9CC98E] px-3 py-1 text-[11px] font-bold text-white dark:text-[#050914] hover:brightness-105 transition"
                  >
                    Switch to localhost{window.location.port ? `:${window.location.port}` : ''}
                  </button>
                )}
            </div>
          )}

          <button
            type="submit"
            disabled={submitting || googleBusy}
            className="ns-btn-purple w-full py-3 text-sm"
          >
            {submitting ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                {mode === 'register' ? 'Creating Account...' : 'Signing In...'}
              </>
            ) : mode === 'register' ? (
              'Create Studio Account'
            ) : (
              'Enter Cadence'
            )}
          </button>
        </form>

        <div className="c-text-muted mt-5 flex flex-col items-center gap-2 text-center text-[11px]">
          <p>
            {mode === 'login'
              ? 'New to Cadence? Switch to Create Account above.'
              : 'Already have an account? Switch to Sign In above.'}
          </p>
          <button
            type="button"
            onClick={() => {
              setAuthMethod((m) => (m === 'firebase' ? 'legacy' : 'firebase'));
              setError('');
              setInfoMsg('');
            }}
            className="c-text-accent hover:underline font-medium"
          >
            {authMethod === 'firebase'
              ? 'Use local studio username instead'
              : 'Back to Google & Email Sign-In'}
          </button>
        </div>
      </motion.div>
    </div>
  );
}
