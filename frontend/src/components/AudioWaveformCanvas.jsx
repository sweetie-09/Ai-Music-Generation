import React, { useEffect, useRef } from 'react';

export default function AudioWaveformCanvas({
  analyserNode = null,
  isPlaying = false,
  variant = 'hero', // 'hero' | 'immersive' | 'compact'
  theme = 'dark',
  className = '',
}) {
  const canvasRef = useRef(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId = 0;
    let lastDraw = 0;
    let phase = 0.6;
    const barCount = variant === 'compact' ? 20 : variant === 'immersive' ? 42 : 44;
    const bins = analyserNode ? new Uint8Array(analyserNode.frequencyBinCount) : null;

    const paintOnce = () => {
      const width = canvas.clientWidth || 320;
      const height = canvas.clientHeight || 80;
      if (canvas.width !== width || canvas.height !== height) {
        canvas.width = width;
        canvas.height = height;
      }

      ctx.clearRect(0, 0, width, height);

      let hasLiveAudio = false;
      if (analyserNode && bins && isPlaying) {
        analyserNode.getByteFrequencyData(bins);
        for (let i = 0; i < bins.length; i++) {
          if (bins[i] > 2) {
            hasLiveAudio = true;
            break;
          }
        }
      }

      const gap = variant === 'compact' ? 3 : 4;
      const barWidth = Math.max(2, (width - gap * (barCount - 1)) / barCount);

      const isLightTheme =
        theme === 'light' ||
        (typeof document !== 'undefined' &&
          document.documentElement.getAttribute('data-theme') === 'light');
      const grad = ctx.createLinearGradient(0, height, width, 0);
      if (isLightTheme) {
        grad.addColorStop(0, '#23422F');
        grad.addColorStop(0.55, '#4A7557');
        grad.addColorStop(1, '#AFCBA7');
      } else {
        grad.addColorStop(0, '#49825A');
        grad.addColorStop(0.55, '#78B57C');
        grad.addColorStop(1, '#C9E3BE');
      }
      ctx.fillStyle = grad;

      for (let i = 0; i < barCount; i++) {
        let amp = 0.25;
        if (hasLiveAudio && bins) {
          const binIdx = Math.min(
            bins.length - 1,
            Math.floor((i / barCount) * (bins.length * 0.75))
          );
          amp = 0.14 + (bins[binIdx] / 255) * 0.86;
        } else {
          const wave1 = Math.sin(phase + i * 0.34);
          const wave2 = Math.cos(phase * 0.7 - i * 0.21);
          const envelope = Math.sin((i / (barCount - 1)) * Math.PI);
          const base = isPlaying ? 0.44 : 0.32;
          const swing = isPlaying ? 0.42 : 0.24;
          amp = Math.max(
            0.12,
            Math.min(
              1,
              base + (wave1 * 0.55 + wave2 * 0.45) * swing * (0.45 + envelope * 0.65)
            )
          );
        }

        const barH = Math.max(4, amp * (height * 0.82));
        const x = i * (barWidth + gap);
        const y = variant === 'compact' ? height - barH : (height - barH) / 2;
        const r = Math.min(barWidth / 2, 3);

        ctx.beginPath();
        ctx.roundRect(x, y, barWidth, barH, r);
        ctx.fill();
      }
    };

    paintOnce();
    if (!isPlaying) return undefined;

    const tick = (now) => {
      rafId = requestAnimationFrame(tick);
      if (now - lastDraw < 40) return;
      lastDraw = now;
      phase += 0.16;
      paintOnce();
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [analyserNode, isPlaying, variant, theme]);

  return <canvas ref={canvasRef} className={`block w-full h-full ${className}`} />;
}
