import React, { useEffect, useState } from 'react';
import { api } from '../services/api';

export const AVATAR_PRESETS = {
  'preset:violet-gold': 'from-[#2563EB] to-[#FACC15]',
  'preset:royal-plum': 'from-[#1D4ED8] to-[#38BDF8]',
  'preset:amber-eclipse': 'from-[#CA8A04] to-[#1E3A8A]',
  'preset:midnight-star': 'from-[#0F172A] to-[#38BDF8]',
};

export default function UserAvatar({ user, size = 'sm', className = '' }) {
  const initial = (user?.username || 'C').trim().charAt(0).toUpperCase();
  const avatarUrl = user?.avatar_url || '';
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [avatarUrl]);

  const sizeClass =
    size === 'lg'
      ? 'h-20 w-20 text-2xl'
      : size === 'md'
      ? 'h-12 w-12 text-base'
      : 'h-8 w-8 text-xs';

  if (avatarUrl && !avatarUrl.startsWith('preset:') && !imgFailed) {
    return (
      <img
        src={api.getAvatarUrl(avatarUrl)}
        alt={user?.username || 'User avatar'}
        referrerPolicy="no-referrer"
        onError={() => setImgFailed(true)}
        className={`${sizeClass} rounded-full object-cover border border-[var(--cadence-border-accent)] bg-[var(--cadence-card-soft)] ${className}`}
      />
    );
  }

  const grad =
    AVATAR_PRESETS[avatarUrl] || 'from-[#2563EB] to-[#38BDF8]';

  return (
    <div
      className={`${sizeClass} flex shrink-0 items-center justify-center rounded-full bg-gradient-to-br ${grad} font-display font-bold text-white border border-white/20 shadow-sm ${className}`}
    >
      {initial}
    </div>
  );
}
