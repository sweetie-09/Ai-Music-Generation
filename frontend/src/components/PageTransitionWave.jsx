import React from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';

const WAVE_PARTICLES = [
  { top: '24%', left: '30%', size: 4, delay: 0.02, drift: 34 },
  { top: '44%', left: '54%', size: 5, delay: 0.05, drift: 40 },
  { top: '62%', left: '38%', size: 4, delay: 0.04, drift: 32 },
  { top: '74%', left: '64%', size: 4, delay: 0.07, drift: 36 },
];

export default function PageTransitionWave({
  transitionId = 0,
  direction = 1,
  theme = 'dark',
}) {
  const prefersReduced = useReducedMotion();
  const isLight = theme === 'light';
  const startX = direction >= 0 ? '-65%' : '95%';
  const endX = direction >= 0 ? '95%' : '-65%';

  return (
    <AnimatePresence>
      {transitionId > 0 && !prefersReduced && (
        <motion.div
          key={`wave-${transitionId}`}
          initial={{ opacity: 0 }}
          animate={{ opacity: [0, 1, 0] }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.4, ease: [0.22, 1, 0.36, 1] }}
          className="pointer-events-none fixed inset-0 z-50 overflow-hidden"
          aria-hidden="true"
        >
          {/* Whisper-subtle emerald gradient glide */}
          <motion.div
            initial={{ x: startX }}
            animate={{ x: endX }}
            transition={{ duration: 0.4, ease: [0.22, 1, 0.36, 1] }}
            className="absolute inset-y-0 w-[55%] will-change-transform"
            style={{
              background: isLight
                ? 'linear-gradient(90deg, transparent 0%, rgba(16, 185, 129, 0.04) 30%, rgba(5, 150, 105, 0.08) 50%, rgba(132, 204, 22, 0.04) 70%, transparent 100%)'
                : 'linear-gradient(90deg, transparent 0%, rgba(16, 185, 129, 0.04) 30%, rgba(52, 211, 153, 0.09) 50%, rgba(34, 211, 238, 0.04) 70%, transparent 100%)',
            }}
          />

          {/* Faint drifting emerald particles */}
          {WAVE_PARTICLES.map((pt, idx) => (
            <motion.span
              key={idx}
              initial={{
                x: direction >= 0 ? -pt.drift : pt.drift,
                opacity: 0,
                scale: 0.8,
              }}
              animate={{
                x: direction >= 0 ? pt.drift : -pt.drift,
                opacity: [0, 0.36, 0],
                scale: [0.8, 1, 0.85],
              }}
              transition={{
                duration: 0.36,
                delay: pt.delay,
                ease: [0.22, 1, 0.36, 1],
              }}
              className="absolute rounded-full will-change-transform"
              style={{
                top: pt.top,
                left: pt.left,
                width: `${pt.size}px`,
                height: `${pt.size}px`,
                background: isLight ? '#059669' : '#6EE7B7',
                boxShadow: isLight
                  ? '0 0 8px rgba(16, 185, 129, 0.3)'
                  : '0 0 10px rgba(52, 211, 153, 0.4)',
              }}
            />
          ))}
        </motion.div>
      )}
    </AnimatePresence>
  );
}
