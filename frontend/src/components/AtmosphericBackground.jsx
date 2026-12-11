import React from 'react';

export default function AtmosphericBackground({ theme = 'dark' }) {
  const isLight = theme === 'light';

  return (
    <div
      className={`pointer-events-none fixed inset-0 z-0 overflow-hidden transition-colors duration-300 ${
        isLight ? 'bg-[#F5F7FB]' : 'bg-[#050914]'
      }`}
      aria-hidden="true"
    >
      {/* Subtle Ambient Botanical Radial Wash */}
      <div
        className="absolute inset-0"
        style={{
          background: isLight
            ? 'radial-gradient(ellipse 75% 55% at 15% 15%, rgba(43, 76, 56, 0.08) 0%, transparent 65%), radial-gradient(ellipse 65% 55% at 88% 85%, rgba(168, 198, 159, 0.25) 0%, transparent 70%)'
            : 'radial-gradient(ellipse 80% 60% at 14% 24%, rgba(64, 122, 82, 0.22) 0%, rgba(25, 58, 37, 0.14) 42%, transparent 74%), radial-gradient(ellipse 75% 60% at 86% 80%, rgba(156, 201, 142, 0.12) 0%, rgba(28, 62, 40, 0.14) 48%, transparent 78%)',
        }}
      />

      {/* Organic Sweeping Waves + Topographic Contours (Matched to Light & Dark References) */}
      <svg
        className="absolute inset-0 h-full w-full"
        viewBox="0 0 1440 900"
        preserveAspectRatio="xMidYMid slice"
      >
        <defs>
          <linearGradient id="lightTopWave" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#1D3626" />
            <stop offset="62%" stopColor="#2A4A36" />
            <stop offset="100%" stopColor="#3B6148" />
          </linearGradient>

          <linearGradient id="lightBottomWave" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#D7E2D2" stopOpacity="0.65" />
            <stop offset="100%" stopColor="#B8CBB2" stopOpacity="0.85" />
          </linearGradient>

          <linearGradient id="darkTopWave" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#193424" />
            <stop offset="55%" stopColor="#12271B" />
            <stop offset="100%" stopColor="#0C1B12" />
          </linearGradient>

          <linearGradient id="darkBottomWave" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#1D3B28" stopOpacity="0.78" />
            <stop offset="65%" stopColor="#13291B" stopOpacity="0.92" />
            <stop offset="100%" stopColor="#0D1D13" />
          </linearGradient>

          <linearGradient id="darkWaveHighlight" x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="#BCE0B2" stopOpacity="0.52" />
            <stop offset="55%" stopColor="#7EB97A" stopOpacity="0.28" />
            <stop offset="100%" stopColor="#467351" stopOpacity="0.05" />
          </linearGradient>
        </defs>

        {/* Subtle Topographic Flowing Lines */}
        <g
          fill="none"
          stroke={isLight ? 'rgba(43, 76, 56, 0.08)' : 'rgba(156, 201, 142, 0.08)'}
          strokeWidth="1.25"
        >
          <path d="M -60 260 C 260 190, 520 340, 880 260 C 1180 195, 1340 240, 1510 180" />
          <path d="M -60 320 C 280 245, 560 390, 910 315 C 1200 250, 1360 295, 1510 235" />
          <path d="M -60 560 C 240 495, 540 620, 900 545 C 1180 485, 1340 535, 1510 475" />
          <path d="M -60 630 C 270 565, 580 685, 930 610 C 1200 555, 1360 605, 1510 545" />
          <path d="M 960 -40 C 1120 120, 1260 150, 1490 95" />
          <path d="M 1030 -40 C 1170 105, 1300 130, 1490 70" />
        </g>

        {isLight ? (
          <>
            {/* Top-left deep botanical wave (Light Reference) */}
            <path
              d="M -20 -20 L 520 -20 C 445 65, 365 110, 240 135 C 125 158, 70 215, -20 275 Z"
              fill="url(#lightTopWave)"
            />
            <path
              d="M -20 140 C 110 105, 225 60, 340 -20"
              fill="none"
              stroke="rgba(255,255,255,0.12)"
              strokeWidth="1.5"
            />
            <path
              d="M -20 220 C 125 180, 260 125, 435 25"
              fill="none"
              stroke="rgba(255,255,255,0.08)"
              strokeWidth="1.2"
            />

            {/* Bottom-right pale sage wave */}
            <path
              d="M 1460 920 L 820 920 C 930 835, 1035 815, 1140 740 C 1250 660, 1345 550, 1460 470 Z"
              fill="url(#lightBottomWave)"
            />
            <path
              d="M 940 920 C 1075 840, 1240 735, 1460 580"
              fill="none"
              stroke="rgba(43, 76, 56, 0.08)"
              strokeWidth="1.4"
            />
          </>
        ) : (
          <>
            {/* Dark Botanical Waves with Glowing Mint-Sage Edges (Dark Reference) */}
            <path
              d="M -20 -20 L 640 -20 C 500 95, 355 155, 215 210 C 105 252, 45 315, -20 385 Z"
              fill="url(#darkTopWave)"
            />
            <path
              d="M -20 385 C 45 315, 105 252, 215 210 C 355 155, 500 95, 640 -20"
              fill="none"
              stroke="url(#darkWaveHighlight)"
              strokeWidth="2"
            />
            <path
              d="M -20 430 C 180 390, 330 435, 520 500 C 310 535, 120 565, -20 530 Z"
              fill="rgba(34, 68, 46, 0.45)"
            />
            <path
              d="M -20 430 C 180 390, 330 435, 520 500"
              fill="none"
              stroke="rgba(166, 212, 152, 0.25)"
              strokeWidth="1.5"
            />

            <path
              d="M 1460 920 L 760 920 C 905 835, 1045 815, 1170 720 C 1285 632, 1365 540, 1460 465 Z"
              fill="url(#darkBottomWave)"
            />
            <path
              d="M 760 920 C 905 835, 1045 815, 1170 720 C 1285 632, 1365 540, 1460 465"
              fill="none"
              stroke="url(#darkWaveHighlight)"
              strokeWidth="2.2"
            />
          </>
        )}
      </svg>
    </div>
  );
}
