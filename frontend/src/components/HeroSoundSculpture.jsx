import React from 'react';
import { motion } from 'framer-motion';

const HARP_STRINGS = Array.from({ length: 16 }, (_, idx) => {
  const t = idx / 15;
  const x = 194 + t * 144;
  const topY = 94 + t * 74 + Math.sin(t * Math.PI) * 14;
  const bottomY = 408 - t * 224;
  return { x, topY, bottomY, delay: idx * 0.14 };
});

const FLOATING_PARTICLES = [
  { cx: 118, cy: 195, r: 4.8, dur: 4.8, delay: 0.2 },
  { cx: 146, cy: 295, r: 3.6, dur: 5.4, delay: 0.8 },
  { cx: 392, cy: 156, r: 5.0, dur: 5.1, delay: 0.4 },
  { cx: 416, cy: 268, r: 3.8, dur: 4.4, delay: 1.1 },
  { cx: 368, cy: 332, r: 5.4, dur: 5.8, delay: 0.6 },
  { cx: 162, cy: 132, r: 3.4, dur: 6.0, delay: 1.4 },
];

export default function HeroSoundSculpture({ theme = 'dark', isPlaying = false }) {
  const isLight = theme === 'light';
  const suffix = isLight ? 'light' : 'dark';

  return (
    <div className="relative flex w-full items-center justify-center py-2 select-none">
      {/* Ambient Emerald & Cyan Backlight */}
      <div
        className="pointer-events-none absolute h-[84%] w-[84%] rounded-full blur-3xl transition-opacity duration-500"
        style={{
          background: isLight
            ? 'radial-gradient(circle at 52% 48%, rgba(5, 150, 105, 0.22) 0%, rgba(14, 116, 144, 0.12) 45%, transparent 74%)'
            : 'radial-gradient(circle at 52% 48%, rgba(16, 185, 129, 0.34) 0%, rgba(56, 189, 248, 0.16) 46%, transparent 74%)',
        }}
      />

      <motion.div
        animate={{ y: [0, -8, 0] }}
        transition={{ duration: 6.2, repeat: Infinity, ease: 'easeInOut' }}
        className="relative w-full max-w-[440px] lg:max-w-[490px]"
      >
        <svg
          key={suffix}
          viewBox="0 0 520 500"
          className={`h-auto w-full ${
            isLight
              ? 'drop-shadow-[0_24px_42px_rgba(4,47,30,0.26)]'
              : 'drop-shadow-[0_24px_48px_rgba(6,44,24,0.35)]'
          }`}
          role="img"
          aria-label="Futuristic emerald 3D sound harp sculpture"
        >
          <defs>
            {/* Outer Orbital Halo */}
            <linearGradient id={`cadenceOrbital-${suffix}`} x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor={isLight ? '#047857' : '#34D399'} stopOpacity={isLight ? '0.6' : '0.45'} />
              <stop offset="50%" stopColor={isLight ? '#0E7490' : '#22D3EE'} stopOpacity={isLight ? '0.42' : '0.28'} />
              <stop offset="100%" stopColor="#059669" stopOpacity={isLight ? '0.2' : '0.06'} />
            </linearGradient>

            {/* Anodized Emerald & Chrome Harp Neck */}
            <linearGradient id={`cadenceNeck-${suffix}`} x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#022C22" />
              <stop offset="28%" stopColor="#065F46" />
              <stop offset="56%" stopColor={isLight ? '#10B981' : '#34D399'} />
              <stop offset="80%" stopColor="#059669" />
              <stop offset="100%" stopColor="#022C22" />
            </linearGradient>

            {/* Brushed Metallic Rim Highlight */}
            <linearGradient id={`cadenceSpec-${suffix}`} x1="0%" y1="0%" x2="100%" y2="0%">
              <stop offset="0%" stopColor={isLight ? '#064E3B' : '#ECFDF5'} stopOpacity="0.95" />
              <stop offset="48%" stopColor={isLight ? '#10B981' : '#6EE7B7'} stopOpacity="0.9" />
              <stop offset="100%" stopColor={isLight ? '#022C22' : '#22D3EE'} stopOpacity="0.85" />
            </linearGradient>

            {/* Forearm Pillar: High-Contrast Emerald Glass in Light Mode */}
            <linearGradient id={`cadencePillar-${suffix}`} x1="0%" y1="0%" x2="100%" y2="0%">
              <stop offset="0%" stopColor="#022C22" />
              <stop offset="26%" stopColor={isLight ? '#047857' : '#6EE7B7'} stopOpacity="0.92" />
              <stop offset="50%" stopColor={isLight ? '#A7F3D0' : '#FFFFFF'} stopOpacity="0.94" />
              <stop offset="76%" stopColor="#059669" stopOpacity="0.9" />
              <stop offset="100%" stopColor="#022C22" />
            </linearGradient>

            {/* Diagonal Soundboard Body */}
            <linearGradient id={`cadenceSoundboard-${suffix}`} x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#022C22" />
              <stop offset="48%" stopColor="#065F46" />
              <stop offset="78%" stopColor="#16A34A" />
              <stop offset="100%" stopColor="#022C22" />
            </linearGradient>

            {/* Pedestal Disc */}
            <linearGradient id={`cadencePedestal-${suffix}`} x1="0%" y1="0%" x2="100%" y2="0%">
              <stop offset="0%" stopColor={isLight ? '#0F172A' : '#1E293B'} />
              <stop offset="30%" stopColor={isLight ? '#334155' : '#64748B'} />
              <stop offset="50%" stopColor={isLight ? '#10B981' : '#6EE7B7'} />
              <stop offset="75%" stopColor={isLight ? '#1E293B' : '#475569'} />
              <stop offset="100%" stopColor={isLight ? '#0F172A' : '#1E293B'} />
            </linearGradient>

            <radialGradient id={`cadencePedestalGlow-${suffix}`} cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor="#10B981" stopOpacity={isLight ? '0.52' : '0.88'} />
              <stop offset="48%" stopColor="#059669" stopOpacity={isLight ? '0.25' : '0.42'} />
              <stop offset="100%" stopColor="#22D3EE" stopOpacity="0" />
            </radialGradient>

            <radialGradient id={`cadenceGem-${suffix}`} cx="35%" cy="30%" r="70%">
              <stop offset="0%" stopColor="#D1FAE5" />
              <stop offset="45%" stopColor={isLight ? '#059669' : '#34D399'} />
              <stop offset="100%" stopColor="#022C22" />
            </radialGradient>

            <filter id={`cadenceGlow-${suffix}`} x="-25%" y="-25%" width="150%" height="150%">
              <feGaussianBlur stdDeviation={isLight ? '2.5' : '4.5'} result="blur" />
              <feMerge>
                <feMergeNode in="blur" />
                <feMergeNode in="SourceGraphic" />
              </feMerge>
            </filter>
          </defs>

          {/* Subtle Concentric Acoustic Aura Circles */}
          <circle
            cx="264"
            cy="245"
            r="196"
            fill="none"
            stroke={`url(#cadenceOrbital-${suffix})`}
            strokeWidth={isLight ? '1.5' : '1.2'}
            strokeDasharray="4 8"
          />
          <circle
            cx="264"
            cy="245"
            r="152"
            fill="none"
            stroke={`url(#cadenceOrbital-${suffix})`}
            strokeWidth={isLight ? '1.2' : '1'}
          />

          {/* Pedestal Floor Ripple Rings & Luminous Glow */}
          <ellipse
            cx="260"
            cy="444"
            rx="185"
            ry="24"
            fill="none"
            stroke={isLight ? 'rgba(6, 78, 59, 0.32)' : 'rgba(52, 211, 153, 0.28)'}
            strokeWidth="1.4"
          />
          <ellipse
            cx="260"
            cy="444"
            rx="142"
            ry="18"
            fill={`url(#cadencePedestalGlow-${suffix})`}
          />

          {/* Floating Vertical Frequency Filaments */}
          {[148, 224, 304, 344, 380].map((fx, idx) => (
            <motion.line
              key={fx}
              x1={fx}
              x2={fx}
              y1={idx % 2 === 0 ? 155 : 185}
              y2={idx % 2 === 0 ? 355 : 378}
              stroke={
                isLight
                  ? idx % 2 === 0
                    ? '#047857'
                    : '#0E7490'
                  : idx % 2 === 0
                  ? '#34D399'
                  : '#22D3EE'
              }
              strokeWidth={isLight ? '1.6' : '1.25'}
              strokeLinecap="round"
              animate={{
                opacity: isPlaying
                  ? isLight
                    ? [0.42, 0.85, 0.42]
                    : [0.24, 0.78, 0.24]
                  : isLight
                  ? [0.35, 0.62, 0.35]
                  : [0.18, 0.38, 0.18],
              }}
              transition={{ duration: 2.6 + idx * 0.4, repeat: Infinity, ease: 'easeInOut' }}
            />
          ))}

          {/* Sleek Pedestal Base */}
          <ellipse cx="260" cy="436" rx="92" ry="16" fill={`url(#cadencePedestal-${suffix})`} />
          <ellipse
            cx="260"
            cy="431"
            rx="84"
            ry="13"
            fill={isLight ? '#0F291E' : '#0F172A'}
            stroke={isLight ? '#10B981' : '#6EE7B7'}
            strokeOpacity="0.85"
            strokeWidth="1.6"
          />
          <ellipse
            cx="260"
            cy="428"
            rx="54"
            ry="8"
            fill="#10B981"
            fillOpacity={isLight ? '0.62' : '0.48'}
            filter={`url(#cadenceGlow-${suffix})`}
          />

          {/* Vertical Resonant Harp Strings — Bold Contrast in Light Mode & Luminous in Dark Mode */}
          {HARP_STRINGS.map((st, idx) => {
            const lightStroke =
              idx % 3 === 0 ? '#022C22' : idx % 2 === 0 ? '#064E3B' : '#0F172A';
            const darkStroke =
              idx % 3 === 0 ? '#A7F3D0' : idx % 2 === 0 ? '#5EEAD4' : '#E2E8F0';
            const strokeColor = isLight ? lightStroke : darkStroke;

            return (
              <g key={idx}>
                <motion.line
                  x1={st.x}
                  y1={st.topY}
                  x2={st.x}
                  y2={st.bottomY}
                  stroke={strokeColor}
                  strokeWidth={isLight ? (idx % 4 === 0 ? '2.4' : '1.9') : idx % 4 === 0 ? '1.6' : '1.2'}
                  strokeOpacity={isLight ? 0.96 : isPlaying ? 0.96 : 0.84}
                  strokeLinecap="round"
                  animate={
                    isPlaying
                      ? { strokeOpacity: isLight ? [0.75, 1, 0.75] : [0.58, 1, 0.58] }
                      : undefined
                  }
                  transition={{ duration: 1.4, delay: st.delay * 0.4, repeat: Infinity }}
                />
                {/* Crisp metallic tuning peg anchors */}
                <circle
                  cx={st.x}
                  cy={st.topY + 2}
                  r={isLight ? '2.3' : '1.8'}
                  fill={isLight ? '#022C22' : '#A7F3D0'}
                />
                <circle
                  cx={st.x}
                  cy={st.bottomY - 2}
                  r={isLight ? '2.3' : '1.8'}
                  fill={isLight ? '#022C22' : '#6EE7B7'}
                />
              </g>
            );
          })}

          {/* Diagonal Anodized Soundboard Column */}
          <path
            d="M 186 420 L 348 164 L 372 178 L 222 426 Z"
            fill={`url(#cadenceSoundboard-${suffix})`}
            stroke={`url(#cadenceSpec-${suffix})`}
            strokeWidth="1.8"
          />
          <path
            d="M 206 418 L 354 176"
            fill="none"
            stroke="#6EE7B7"
            strokeOpacity="0.68"
            strokeWidth="2.1"
          />

          {/* Sculpted Harmonic Curve Neck (S-Curve Crest) */}
          <path
            d="M 164 78 C 218 68, 256 128, 306 138 C 344 146, 376 134, 386 158 C 392 172, 374 190, 356 184 C 318 172, 276 168, 232 132 C 204 110, 184 96, 162 94 Z"
            fill={`url(#cadenceNeck-${suffix})`}
            stroke={`url(#cadenceSpec-${suffix})`}
            strokeWidth="2"
            filter={`url(#cadenceGlow-${suffix})`}
          />
          {/* Specular Edge Ribbon along Top Curve */}
          <path
            d="M 168 82 C 222 74, 256 130, 308 140 C 342 146, 372 138, 380 156"
            fill="none"
            stroke="#ECFDF5"
            strokeOpacity="0.88"
            strokeWidth="2.4"
            strokeLinecap="round"
          />

          {/* Crystal Forearm Pillar */}
          <path
            d="M 160 88 L 194 88 L 204 426 L 172 426 Z"
            fill={`url(#cadencePillar-${suffix})`}
            stroke={isLight ? '#022C22' : '#A7F3D0'}
            strokeOpacity="0.85"
            strokeWidth="1.8"
          />
          <line
            x1="175"
            y1="96"
            x2="184"
            y2="418"
            stroke="#FFFFFF"
            strokeOpacity={isLight ? '0.82' : '0.72'}
            strokeWidth="2.2"
          />

          {/* Top Crown Cap */}
          <ellipse
            cx="177"
            cy="82"
            rx="24"
            ry="9"
            fill={`url(#cadenceNeck-${suffix})`}
            stroke={isLight ? '#022C22' : '#A7F3D0'}
            strokeWidth="1.8"
          />

          {/* Base Collar Join */}
          <path
            d="M 162 418 C 185 410, 238 412, 260 426 L 166 432 Z"
            fill={`url(#cadenceNeck-${suffix})`}
            stroke={isLight ? '#022C22' : '#6EE7B7'}
            strokeWidth="1.6"
          />

          {/* Floating Luminous Emerald Particles */}
          {FLOATING_PARTICLES.map((pt, idx) => (
            <motion.circle
              key={idx}
              cx={pt.cx}
              cy={pt.cy}
              r={pt.r}
              fill={`url(#cadenceGem-${suffix})`}
              filter={`url(#cadenceGlow-${suffix})`}
              animate={{
                y: [0, -10, 0],
                opacity: [0.75, 1, 0.75],
              }}
              transition={{
                duration: pt.dur,
                delay: pt.delay,
                repeat: Infinity,
                ease: 'easeInOut',
              }}
            />
          ))}
        </svg>
      </motion.div>
    </div>
  );
}
