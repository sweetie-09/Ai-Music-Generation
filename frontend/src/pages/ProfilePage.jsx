import React, { useEffect, useRef, useState } from 'react';
import {
  Activity,
  Camera,
  Check,
  Compass,
  History as HistoryIcon,
  LogOut,
  Play,
  RefreshCw,
  Save,
  Sliders,
  User,
} from 'lucide-react';
import { GENRES, INSTRUMENTS, MOODS } from '../constants/musicOptions';
import { updateProfile } from 'firebase/auth';
import { api } from '../services/api';
import { firebaseAuth } from '../services/firebase';
import {
  loadUserProfileFromFirestore,
  syncUserProfileToFirestore,
} from '../services/firestoreSync';
import { formatTime } from '../hooks/useAudioPlayer';
import UserAvatar, { AVATAR_PRESETS } from '../components/UserAvatar';

export default function ProfilePage({
  user,
  onUserUpdated,
  onLogout,
  history,
  tracks,
  onPlayTrack,
  onRegenerate,
  onNavigateExplore,
  onNavigateDna,
  onNavigateStudio,
}) {
  const fileInputRef = useRef(null);
  const [usernameInput, setUsernameInput] = useState(user?.username || '');
  const [profileSaving, setProfileSaving] = useState(false);
  const [profileMsg, setProfileMsg] = useState('');
  const [profileErr, setProfileErr] = useState('');
  const [uploadingAvatar, setUploadingAvatar] = useState(false);

  const [preferredMoods, setPreferredMoods] = useState([]);
  const [preferredGenres, setPreferredGenres] = useState([]);
  const [preferredInstruments, setPreferredInstruments] = useState([]);
  const [preferredTempo, setPreferredTempo] = useState(95);
  const [saving, setSaving] = useState(false);
  const [savedMsg, setSavedMsg] = useState('');

  useEffect(() => {
    setUsernameInput(user?.username || '');
  }, [user?.username]);

  useEffect(() => {
    api
      .getPreferences()
      .then((res) => {
        const p = res.data?.preferences;
        if (!p) return;
        setPreferredMoods(p.preferred_moods || []);
        setPreferredGenres(p.preferred_genres || []);
        setPreferredInstruments(p.preferred_instruments || []);
        setPreferredTempo(p.preferred_tempo || 95);
      })
      .catch(() => {
        if (user?.firebaseUid) {
          loadUserProfileFromFirestore(user.firebaseUid)
            .then((docData) => {
              if (!docData) return;
              setPreferredMoods(docData.preferred_moods || []);
              setPreferredGenres(docData.preferred_genres || []);
              setPreferredInstruments(docData.preferred_instruments || []);
              setPreferredTempo(docData.preferred_tempo || 95);
            })
            .catch(() => {});
        }
      });
  }, [user?.firebaseUid]);

  const syncMergedUser = (backendUser) => {
    const merged = {
      ...user,
      ...backendUser,
      firebaseUid: user?.firebaseUid || backendUser?.firebase_uid || null,
      email: user?.email || backendUser?.email || '',
      auth_provider: user?.auth_provider || backendUser?.auth_provider || 'local',
    };
    onUserUpdated?.(merged);
    if (firebaseAuth.currentUser) {
      syncUserProfileToFirestore(firebaseAuth.currentUser, merged, {
        preferred_moods: preferredMoods,
        preferred_genres: preferredGenres,
        preferred_instruments: preferredInstruments,
        preferred_tempo: Number(preferredTempo),
      }).catch(() => {});
    }
    return merged;
  };

  const handleProfileSave = async (e) => {
    e.preventDefault();
    setProfileMsg('');
    setProfileErr('');
    const cleaned = usernameInput.trim();
    if (cleaned.length < 3) {
      setProfileErr('Username must be at least 3 characters.');
      return;
    }
    setProfileSaving(true);
    try {
      const res = await api.updateProfile({ username: cleaned });
      if (firebaseAuth.currentUser) {
        updateProfile(firebaseAuth.currentUser, { displayName: cleaned }).catch(() => {});
      }
      if (res?.data?.user) {
        syncMergedUser(res.data.user);
        setProfileMsg('Username updated.');
      }
    } catch (err) {
      setProfileErr(err.message || 'Failed to update username.');
    } finally {
      setProfileSaving(false);
    }
  };

  const handleAvatarUpload = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setProfileMsg('');
    setProfileErr('');
    setUploadingAvatar(true);
    try {
      const res = await api.uploadAvatar(file);
      if (res?.data?.user) {
        syncMergedUser(res.data.user);
        setProfileMsg('Profile picture updated.');
      }
    } catch (err) {
      setProfileErr(err.message || 'Failed to upload profile picture.');
    } finally {
      setUploadingAvatar(false);
      e.target.value = '';
    }
  };

  const handleSelectPresetAvatar = async (presetKey) => {
    setProfileMsg('');
    setProfileErr('');
    try {
      const res = await api.updateProfile({ avatar_url: presetKey });
      if (res?.data?.user) {
        syncMergedUser(res.data.user);
        setProfileMsg('Avatar style updated.');
      }
    } catch (err) {
      setProfileErr(err.message || 'Failed to update avatar.');
    }
  };

  const toggleItem = (list, setter, item) => {
    setter(list.includes(item) ? list.filter((i) => i !== item) : [...list, item]);
  };

  const handleSave = async (e) => {
    e.preventDefault();
    setSaving(true);
    setSavedMsg('');
    const prefsPayload = {
      preferred_moods: preferredMoods,
      preferred_genres: preferredGenres,
      preferred_instruments: preferredInstruments,
      preferred_tempo: Number(preferredTempo),
    };
    try {
      await api.updatePreferences(prefsPayload);
      if (firebaseAuth.currentUser) {
        syncUserProfileToFirestore(firebaseAuth.currentUser, user, prefsPayload).catch(
          () => {}
        );
      }
      setSavedMsg('Preferences saved.');
    } catch (err) {
      if (firebaseAuth.currentUser) {
        try {
          await syncUserProfileToFirestore(firebaseAuth.currentUser, user, prefsPayload);
          setSavedMsg('Preferences synced.');
        } catch (syncErr) {
          setSavedMsg(syncErr.message || err.message || 'Save failed.');
        }
      } else {
        setSavedMsg(err.message || 'Save failed.');
      }
    } finally {
      setSaving(false);
    }
  };

  const trackMap = new Map(tracks.map((t) => [t.id, t]));

  return (
    <div className="space-y-8">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <span className="text-xs font-semibold uppercase tracking-[0.22em] c-text-accent">
            Studio Account
          </span>
          <h2 className="mt-1 flex items-center gap-2.5 font-display text-2xl font-bold c-text sm:text-4xl">
            <User className="h-7 w-7 c-text-accent" />
            Profile, Preferences & History
          </h2>
        </div>

        <div className="flex flex-wrap gap-2">
          <div className="flex gap-2 lg:hidden">
            <button
              type="button"
              onClick={onNavigateExplore}
              className="ns-btn-ghost text-xs"
            >
              <Compass className="h-3.5 w-3.5 c-text-accent" />
              Explore
            </button>
            <button
              type="button"
              onClick={onNavigateDna}
              className="ns-btn-ghost text-xs"
            >
              <Activity className="h-3.5 w-3.5 c-text-accent" />
              Music DNA
            </button>
            <button
              type="button"
              onClick={onNavigateStudio}
              className="ns-btn-ghost text-xs"
            >
              <Sliders className="h-3.5 w-3.5 c-text-accent" />
              Studio Mode
            </button>
          </div>
          <button
            type="button"
            onClick={onLogout}
            className="c-danger-box inline-flex items-center justify-center gap-2 rounded-full px-5 py-2.5 text-xs font-semibold transition hover:opacity-90"
          >
            <LogOut className="h-3.5 w-3.5" />
            Sign Out
          </button>
        </div>
      </div>

      {/* Account Profile: Change Username & Profile Picture */}
      <section className="ns-glass p-6 space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-display text-lg font-bold c-text">
            Account Identity
          </h3>
          {(user?.email || user?.auth_provider) && (
            <div className="c-pill inline-flex items-center gap-2 rounded-full px-3 py-1 text-xs font-medium">
              <span className="h-2 w-2 rounded-full bg-[var(--cadence-accent)]" />
              <span>
                {user?.auth_provider === 'google.com'
                  ? 'Google Sign-In'
                  : user?.auth_provider === 'password'
                  ? 'Email Account'
                  : 'Studio Account'}
                {user?.email ? ` • ${user.email}` : ''}
              </span>
            </div>
          )}
        </div>

        <div className="flex flex-col gap-6 md:flex-row md:items-center">
          {/* Avatar + Upload */}
          <div className="flex items-center gap-4">
            <div className="relative">
              <UserAvatar user={user} size="lg" />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={uploadingAvatar}
                className="ns-btn-yellow absolute -bottom-1 -right-1 flex h-8 w-8 items-center justify-center rounded-full p-0 shadow-md hover:scale-105 transition"
                title="Upload Profile Picture"
              >
                <Camera className="h-4 w-4" />
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp,image/gif"
                onChange={handleAvatarUpload}
                className="hidden"
              />
            </div>

            <div className="space-y-2">
              <p className="text-xs font-semibold c-text">
                {uploadingAvatar ? 'Uploading photo...' : 'Profile Picture'}
              </p>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={uploadingAvatar}
                  className="ns-btn-ghost px-3 py-1.5 text-xs"
                >
                  Upload Image
                </button>
                {Object.entries(AVATAR_PRESETS).map(([presetKey, grad]) => (
                  <button
                    key={presetKey}
                    type="button"
                    onClick={() => handleSelectPresetAvatar(presetKey)}
                    className={`h-7 w-7 rounded-full bg-gradient-to-br ${grad} border transition ${
                      user?.avatar_url === presetKey
                        ? 'border-[var(--cadence-accent)] ring-2 ring-[var(--cadence-accent)]/45 scale-110'
                        : 'border-[var(--cadence-border)] hover:scale-105'
                    }`}
                    title={`Select ${presetKey.replace('preset:', '')} avatar`}
                  />
                ))}
              </div>
            </div>
          </div>

          {/* Change Username Form */}
          <form onSubmit={handleProfileSave} className="flex-1 space-y-2">
            <label
              htmlFor="profile-username"
              className="block text-xs font-semibold c-text-muted"
            >
              Username
            </label>
            <div className="flex flex-col gap-2 sm:flex-row">
              <input
                id="profile-username"
                type="text"
                minLength={3}
                maxLength={32}
                value={usernameInput}
                onChange={(e) => setUsernameInput(e.target.value)}
                className="c-input flex-1 rounded-2xl px-4 py-2.5 text-sm"
              />
              <button
                type="submit"
                disabled={profileSaving}
                className="ns-btn-yellow px-5 py-2.5 text-xs shrink-0"
              >
                {profileSaving ? 'Updating...' : 'Update Username'}
              </button>
            </div>
            {profileMsg && <p className="text-xs font-medium c-text-accent">{profileMsg}</p>}
            {profileErr && <p className="c-danger-box rounded-xl px-3 py-1.5 text-xs">{profileErr}</p>}
          </form>
        </div>
      </section>

      {/* Preferences */}
      <form onSubmit={handleSave} className="ns-glass p-6 space-y-6">
        <h3 className="font-display text-lg font-bold c-text">
          Musical Preferences
        </h3>

        <div>
          <p className="mb-2 text-xs font-semibold c-text-muted">Preferred Moods</p>
          <div className="flex flex-wrap gap-2">
            {MOODS.map((m) => {
              const active = preferredMoods.includes(m.id);
              return (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => toggleItem(preferredMoods, setPreferredMoods, m.id)}
                  className={`inline-flex items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-xs font-medium transition ${
                    active ? 'c-chip' : 'c-pill'
                  }`}
                >
                  {active && <Check className="h-3 w-3" />}
                  {m.label}
                </button>
              );
            })}
          </div>
        </div>

        <div>
          <p className="mb-2 text-xs font-semibold c-text-muted">Preferred Genres</p>
          <div className="flex flex-wrap gap-2">
            {GENRES.map((g) => {
              const active = preferredGenres.includes(g.id);
              return (
                <button
                  key={g.id}
                  type="button"
                  onClick={() => toggleItem(preferredGenres, setPreferredGenres, g.id)}
                  className={`inline-flex items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-xs font-medium transition ${
                    active ? 'c-chip' : 'c-pill'
                  }`}
                >
                  {active && <Check className="h-3 w-3" />}
                  {g.label}
                </button>
              );
            })}
          </div>
        </div>

        <div>
          <p className="mb-2 text-xs font-semibold c-text-muted">
            Preferred Instruments
          </p>
          <div className="flex flex-wrap gap-2">
            {INSTRUMENTS.map((inst) => {
              const active = preferredInstruments.includes(inst);
              return (
                <button
                  key={inst}
                  type="button"
                  onClick={() =>
                    toggleItem(preferredInstruments, setPreferredInstruments, inst)
                  }
                  className={`inline-flex items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-xs font-medium transition ${
                    active ? 'c-chip' : 'c-pill'
                  }`}
                >
                  {active && <Check className="h-3 w-3" />}
                  {inst}
                </button>
              );
            })}
          </div>
        </div>

        <div className="max-w-sm space-y-2">
          <div className="flex justify-between text-xs">
            <span className="font-semibold c-text">Default Tempo</span>
            <span className="font-bold c-text-accent">{preferredTempo} BPM</span>
          </div>
          <input
            type="range"
            min={45}
            max={200}
            value={preferredTempo}
            onChange={(e) => setPreferredTempo(Number(e.target.value))}
            className="ns-range w-full"
          />
        </div>

        <div className="flex items-center gap-4">
          <button type="submit" disabled={saving} className="ns-btn-purple text-xs">
            <Save className="h-4 w-4" />
            {saving ? 'Saving...' : 'Save Preferences'}
          </button>
          {savedMsg && <span className="text-xs font-medium c-text-accent">{savedMsg}</span>}
        </div>
      </form>

      {/* Generation History */}
      <section className="ns-glass p-6 space-y-4">
        <h3 className="flex items-center gap-2 font-display text-lg font-bold c-text">
          <HistoryIcon className="h-5 w-5 c-text-accent" />
          Generation History
        </h3>

        {history.length === 0 ? (
          <p className="text-xs c-text-muted">No compositions generated yet.</p>
        ) : (
          <div className="space-y-2.5">
            {history.slice(0, 15).map((item) => {
              const linked = item.track_id ? trackMap.get(item.track_id) : null;
              const params = item.generation_parameters || {};
              return (
                <div
                  key={item.id}
                  className="c-surface-soft flex flex-col justify-between gap-3 rounded-2xl p-3.5 sm:flex-row sm:items-center"
                >
                  <div>
                    <p className="font-semibold text-sm c-text">
                      {item.track_title || 'Composition Session'}
                    </p>
                    <p className="text-xs c-text-muted">
                      {item.mood || params.mood} • {item.genre || params.genre} •{' '}
                      {item.tempo || params.tempo} BPM •{' '}
                      {formatTime(item.duration || params.duration || 0)}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    {linked && (
                      <button
                        type="button"
                        onClick={() => onPlayTrack(linked, tracks)}
                        className="ns-btn-ghost px-3 py-1.5 text-xs"
                      >
                        <Play className="h-3.5 w-3.5 c-text-accent" />
                        Play
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() =>
                        onRegenerate({
                          mode: 'studio',
                          mood: item.mood || params.mood,
                          genre: item.genre || params.genre,
                          tempo: item.tempo || params.tempo,
                          instruments: item.instruments || params.instruments || [],
                          duration: item.duration || params.duration || 30,
                          prompt: params.prompt || '',
                        })
                      }
                      className="ns-btn-ghost px-3 py-1.5 text-xs"
                    >
                      <RefreshCw className="h-3.5 w-3.5 c-text-accent" />
                      Regenerate
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
