import React from 'react';

export default function CadenceLogoBadge({
  theme = 'dark',
  size = 'md', // 'md' | 'lg'
  shape = 'rounded', // 'rounded' | 'circle'
  pulse = false,
}) {
  const isLight = theme === 'light';
  const dim = size === 'lg' ? 'h-16 w-16' : 'h-10 w-10';
  const radius =
    shape === 'circle'
      ? 'rounded-full'
      : size === 'lg'
      ? 'rounded-2xl'
      : 'rounded-2xl';

  return (
    <span
      className={`relative inline-flex shrink-0 items-center justify-center p-[2px] ${dim} ${radius} transition-all duration-300 ${
        pulse ? 'animate-pulse' : ''
      } ${
        isLight
          ? 'bg-gradient-to-br from-[#059669] via-[#10B981] to-[#84CC16] ring-2 ring-[#10B981]/40 shadow-[0_0_22px_rgba(16,185,129,0.44),0_4px_12px_rgba(6,78,59,0.24)]'
          : 'bg-gradient-to-br from-[#10B981]/50 via-[#34D399]/35 to-[#22D3EE]/30 ring-1 ring-[#34D399]/40 shadow-[0_0_20px_rgba(52,211,153,0.38)]'
      }`}
    >
      <img
        src="/cadence-logo.png?v=3"
        alt="Cadence"
        className={`h-full w-full ${radius} object-cover bg-[#060D09] ${
          isLight ? 'brightness-110 contrast-105' : ''
        }`}
      />
    </span>
  );
}
